"""Validate the public-source-only Texas research artifact, without network or DB writes."""
from collections import Counter
from datetime import date
import hashlib
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
FILE = ROOT / 'research/texas-public-source-evidence-20261216.json'
CAPITOL = {'capitol.texas.gov'}
JOURNALS = {'journals.house.texas.gov', 'journals.senate.texas.gov'}
LRL = {'lrl.texas.gov', 'www.lrl.texas.gov'}
HASH = re.compile(r'[a-f0-9]{64}')
PUBLIC_LRL = re.compile(r'[1-9][0-9]*')
VOTES = {'yea','nay','present_not_voting','absent','absent_excused','absent_excused_committee'}
FORBIDDEN = {'rosterStatus','projectedSeatKey','permanentLrlId','privateInputFingerprints','captureWindowCentral',
             'visibility','identityLedger','sourceCaptureWindow','bindingStatus','sourceProvenance','tlo90RIdentifier'}


def url(v, hosts=None):
    u = urlsplit(v)
    assert u.scheme == 'https' and u.hostname and not u.username and not u.password and not u.port
    assert not hosts or u.hostname.lower() in hosts


def receipt(r, hosts):
    assert set(r) == {'url', 'sha256', 'bytes'} and HASH.fullmatch(r['sha256']) and r['bytes'] > 0
    url(r['url'], hosts)


def unique(rows, key):
    values = [key(r) for r in rows]
    assert len(values) == len(set(values)), 'Duplicate public-source key'
    return set(values)


def public_only(item):
    if isinstance(item, dict):
        assert not (set(item) & FORBIDDEN), 'Private ledger metadata is not allowed'
        for k, v in item.items():
            assert not any(word in k.lower() for word in ('filer','filerid','donor','finance','expenditure','contribution','cashonhand'))
            public_only(v)
    elif isinstance(item, list):
        for v in item:
            public_only(v)
    elif isinstance(item, str):
        assert not any(mark in item for mark in ('libfile_', '/workspace/', '/tmp/', 'sandbox:'))


def verify(p):
    public_only(p)
    assert p['schemaVersion'] == 'texas-public-source-evidence-v1' and p['jurisdiction'] == 'us-tx'
    assert p['scope'] == 'isolated_research_only' and p['basedOnPublicOfficialSources'] is True
    assert p['productionEligible'] is False and p['forecastEligible'] is False and p['qualificationClaim'] is None
    assert date.fromisoformat(p['sourceSnapshotDate']).year == 2026
    prefiles = unique(p['prefileVersions'], lambda r:r['key'])
    for r in p['prefileVersions']:
        assert re.fullmatch(r'tx:90r:(?:HB|SB|HJR|SJR)\d+:I', r['key'])
        assert r['key'] == r['measureKey'] + ':I'
        assert r['actionStatus'] == 'prefiled_not_enacted' and r['versionLabel'] == 'Introduced'
        assert r['publicPostingTimestamp'] is None and date.fromisoformat(r['filedOn']).year == 2026
        for k in ('historySource','versionIndexSource','source'):
            receipt(r[k], CAPITOL)
        assert re.fullmatch(r'/tlodocs/90R/billtext/pdf/[HS][BJ][0-9]{5}I\.PDF', urlsplit(r['source']['url']).path, re.I)
    unique(p['authorRoles'], lambda r:r['key'])
    for a in p['authorRoles']:
        assert a['versionKey'] in prefiles and a['role'] in {'primary_author','joint_author','coauthor'}
        assert PUBLIC_LRL.fullmatch(str(a['identityLrlId'])) and re.fullmatch(r'[A-Z]\d{4}',a['tloSessionMemberId'])
        receipt(a['source'], CAPITOL)
        url(a['memberPublicSource'], LRL)
    assert 'tx:90r:HB598:I' in prefiles
    hb598 = next(r for r in p['prefileVersions'] if r['key'] == 'tx:90r:HB598:I')
    assert hb598['policy']['topic'] == 'prediction_market_event_contract_operator_restrictions'
    assert hb598['filedOn'] == '2026-11-09'
    author598 = [a for a in p['authorRoles'] if a['versionKey'] == hb598['key']]
    assert len(author598) == 1 and (author598[0]['role'], author598[0]['identityLrlId'],
                                  author598[0]['tloSessionMemberId'], author598[0]['roleFiledOn']) == (
                                      'primary_author', 5894, 'A4115', hb598['filedOn'])
    # Reconcile the dated filed-caption screen against the complete public prefile set.
    screen = p['prefileCaptionScreen20261223']
    assert screen['checkedOn'] == '2026-12-23' and screen['captionKeywordPattern']
    assert [(r['chamber'], r['filedMeasureCount'], len(r['matchingVersionKeys']))
            for r in screen['reports']] == [('house', 1630, 10), ('senate', 613, 11)]
    matched = [k for r in screen['reports'] for k in r['matchingVersionKeys']]
    assert len(matched) == len(set(matched)) == 21 and set(matched) == prefiles
    for report in screen['reports']:
        receipt(report['source'], CAPITOL)
        assert ('ID=' + report['chamber'] + 'filed') in report['source']['url']
    for bill, day, topic, lrl, code in [
        ('SB194', '2026-11-09', 'student_athlete_own_competition_betting_restriction', 5763, 'A1050'),
        ('SB615', '2026-12-18', 'charitable_bingo_fund_use_and_reporting', 5763, 'A1050'),
        ('HB1596', '2026-12-21', 'charitable_bingo_operations_raffles_and_progressive_games', 5616, 'A3155'),
    ]:
        key = f'tx:90r:{bill}:I'
        version = next(r for r in p['prefileVersions'] if r['key'] == key)
        assert version['filedOn'] == day and version['policy']['topic'] == topic
        authors = [a for a in p['authorRoles'] if a['versionKey'] == key]
        assert len(authors) == 1
        a = authors[0]
        assert (a['role'], a['identityLrlId'], a['tloSessionMemberId'], a['roleFiledOn']) == (
            'primary_author', lrl, code, day)
        receipt(a['authorReportSource'], CAPITOL)
        assert 'Code=' + code in a['authorReportSource']['url']
        assert not any(e['measureKey'] == version['measureKey'] for e in p['historicalEvents'])
    # Bounded official author-report screen for the five unresolved campaign-source seats.
    candidates = p['candidateGamblingEvidence']
    gap = candidates['campaignGapHistoricalAuthorScreen']
    assert gap['reviewedOn'] == '2026-12-23' and gap['captionKeywordPattern'] == screen['captionKeywordPattern']
    expected_sessions = {(i, f'{y}R') for i in (5691, 116, 123, 179) for y in range(86, 90)}
    expected_sessions |= {(5882, '88R'), (5882, '89R')}
    reports = {(r['identityLrlId'], r['session']): r for r in gap['reports']}
    assert len(reports) == len(gap['reports']) == 18 and set(reports) == expected_sessions
    prior_roles = {(r['identityLrlId'], r['measureKey'])
                   for r in candidates['campaignLeadGapFollowUp']['historicalAuthorship']}
    matched_roles = {}
    for (lrl, session), report in reports.items():
        receipt(report['source'], CAPITOL)
        assert 'Code=' + report['tloSessionMemberId'] in report['source']['url']
        assert 'LegSess=' + session in report['source']['url'] and report['reportEntryCount'] > 0
        assert report['reportMemberName']
        for match in report['matchingMeasures']:
            key = (lrl, match['measureKey'])
            assert key not in matched_roles and match['measureKey'].startswith(f'tx:{session.lower()}:')
            assert match['disposition'] == ('already_in_ledger' if key in prior_roles else 'new_verified_authorship')
            matched_roles[key] = match['disposition']
    assert sum(r['reportEntryCount'] for r in reports.values()) == 1838
    assert len(matched_roles) == 12 and len(set(matched_roles) & prior_roles) == 8
    expected_roles = {
        (123, 'tx:86r:HJR49'): ('2019-01-22', '2019-02-25', 'limited_casino_authorization', 'referred_to_licensing_and_administrative_procedures'),
        (179, 'tx:87r:SB736'): ('2021-02-23', '2021-03-11', 'mobile_and_retail_sports_wagering_implementation', 'referred_to_business_and_commerce'),
        (179, 'tx:87r:SJR39'): ('2021-02-23', '2021-03-11', 'sports_wagering_constitutional_authorization', 'referred_to_business_and_commerce'),
        (179, 'tx:88r:SB2633'): ('2023-05-16', '2023-05-18', 'horse_and_greyhound_racing_regulation', 'left_pending_in_state_affairs'),
    }
    assert unique(gap['historicalAuthorship'], lambda r:(r['identityLrlId'], r['measureKey'])) == set(expected_roles)
    assert set(matched_roles) - prior_roles == set(expected_roles)
    for role in gap['historicalAuthorship']:
        key = (role['identityLrlId'], role['measureKey'])
        assert (role['documentedDate'], role['lastActionOn'], role['topic'], role['lastAction']) == expected_roles[key]
        assert role['role'] == 'primary_author' and role['kind'] == 'authorship_not_vote'
        assert role['versionKey'] == role['measureKey'] + ':I'
        report = reports[(role['identityLrlId'], role['measureKey'].split(':')[1].upper())]
        assert role['authorReportSource'] == report['source'] and role['tloSessionMemberId'] == report['tloSessionMemberId']
        for k in ('authorSource', 'historySource', 'versionIndexSource', 'billPdfSource'):
            receipt(role[k], CAPITOL)
        assert role['sourceUrl'] == role['authorSource']['url'] and role['billTextUrl'] == role['billPdfSource']['url']
        assert not any(e['measureKey'] == role['measureKey'] for e in p['historicalEvents'])
    assert gap['counts'] == dict(memberCount=5, reportCount=18, reportEntryCount=1838, matchingMeasureRoles=12,
                                 previouslyRecordedRoles=8, newHistoricalAuthorRoles=4, campaignSourcesRecovered=0)
    assert {r['identityLrlId'] for r in gap['campaignSourceRecheck']} == {5882, 179}
    assert all(r['disposition'] == 'campaign_pages_not_verified' for r in gap['campaignSourceRecheck'])
    # Targeted follow-up is a bounded research conclusion, not a claim that missing sites were recovered.
    final_review = candidates['campaignSourceFinalReview20261226']
    assert final_review['reviewedOn'] == '2026-12-26'
    assert final_review['reviewStatus'] == 'complete_with_unavailable_source_exceptions'
    assert unique(final_review['seats'], lambda r:r['identityLrlId']) == {5882, 5691, 116, 123, 179}
    for seat in final_review['seats']:
        assert seat['campaignDisposition'] in {'original_policy_pages_unavailable', 'no_usable_original_policy_page'}
        assert seat['reviewedSources'] and seat['priorEvidenceKeys']
        for source in seat['reviewedSources']:
            url(source['url'])
    statements = final_review['reportedPositionEvidence']
    assert unique(statements, lambda r:r['key']) == {
        'tx:2022:hd22:5882:reported-casino-education-funding',
        'tx:2002:hd40:179:tribal-casino-reopening',
    }
    assert {r['identityLrlId'] for r in statements} == {5882, 179}
    for statement in statements:
        url(statement['sourceUrl'])
        assert date.fromisoformat(statement['publishedOn']) <= date.fromisoformat(final_review['reviewedOn'])
        assert statement['limitation'] and statement['locator']
    older_authorship = final_review['historicalTargetedAuthorship']
    assert len(older_authorship) == 1
    assert (older_authorship[0]['identityLrlId'], older_authorship[0]['historicalDistrict'],
            older_authorship[0]['measureKey'], older_authorship[0]['role']) == (179, 40, 'tx:77r:HB514', 'primary_author')
    url(older_authorship[0]['sourceUrl'], CAPITOL)
    url(older_authorship[0]['corroborationUrl'], LRL)
    older_votes = final_review['historicalTargetedVoteEvidence']
    assert unique(older_votes, lambda r:r['eventKey']) == {
        'tx:77r:house:journal-record:199', 'tx:77r:house:journal-record:209'}
    expected = [(116, 111, 'Davis, Y.', 'yea'), (123, 142, 'Dutton', 'yea'), (179, 40, 'Hinojosa', 'yea')]
    for vote in older_votes:
        assert vote['measureKey'] == 'tx:77r:HB514'
        assert [tuple(row) for row in vote['namedVotes']] == expected
        url(vote['sourceUrl'], JOURNALS)
        assert not any(e['key'] == vote['eventKey'] for e in p['historicalEvents'])
    assert final_review['counts'] == dict(reviewedSeats=5, originalCampaignPolicyPagesRecovered=0,
        boundedScreensConcludedWithSourceExceptions=5, newAttributedPolicyReports=2,
        newHistoricalAuthorRoles=1, newHistoricalTargetedVoteEvents=2, newHistoricalTargetedNamedVotes=6)
    evt = unique(p['historicalEvents'], lambda r:r['key'])
    assert len(evt) == 31
    historical = Counter()
    amendment_and_second_reading = {
        'tx:88r:house:journal-record:1440': ('tx:88r:HJR155', 'amendment_failed_not_bill_passage',
            3772, {'yea':50, 'nay':92, 'present_not_voting':1, 'absent_excused':1, 'absent':5}, 9,
            '2c3c8151d755151cdc2abb368b17b001b19ce4ba9de56fc5388a964960213dd5'),
        'tx:88r:house:journal-record:1441': ('tx:88r:HJR155', 'amendment_adoption_not_bill_passage',
            3777, {'yea':104, 'nay':35, 'present_not_voting':1, 'absent_excused':1, 'absent':8}, 4,
            '25a1ba35c82ba7a3bdf6f3b8a183b3715d538d5bec9f953b74b03232f88c40f8'),
        'tx:88r:house:journal-record:1539': ('tx:88r:HB2843', 'amendment_adoption_not_bill_passage',
            3939, {'yea':88, 'nay':42, 'present_not_voting':1, 'absent_excused':4, 'absent_excused_committee':1, 'absent':13}, 6,
            '98f41f01980c88a9328d113de0050548d870ac7badd595a213d78daa141d66e1'),
        'tx:88r:house:journal-record:1540': ('tx:88r:HB2843', 'amendment_adoption_not_bill_passage',
            3959, {'yea':100, 'nay':31, 'present_not_voting':1, 'absent_excused':4, 'absent_excused_committee':1, 'absent':12}, 3,
            '7be8b652a4de282d13ba4925a5eba6eaae813a1aa3e38fc7d164f41ac8272899'),
        'tx:88r:house:journal-record:1444': ('tx:88r:HJR102', 'amendment_failed_not_bill_passage',
            3781, {'yea': 63, 'nay': 71, 'present_not_voting': 2, 'absent_excused': 1, 'absent_excused_committee': 5, 'absent': 7}, 1,
            '2af27ece34812737f803e90bc55eee225ce0824c1f9f6cc0ea1d7714caea1ef9'),
        'tx:88r:house:journal-record:1445': ('tx:88r:HJR102', 'amendment_adoption_not_bill_passage',
            3782, {'yea': 103, 'nay': 29, 'present_not_voting': 2, 'absent_excused': 1, 'absent_excused_committee': 5, 'absent': 9}, 6,
            'b721d93eb3c590363b5b026c2d30ef9c60f3d57cd7bf05e5f1d9f9bd1c8efccf'),
        'tx:88r:house:journal-record:1446': ('tx:88r:HJR102', 'amendment_adoption_not_bill_passage',
            3783, {'yea': 113, 'nay': 17, 'present_not_voting': 1, 'absent_excused': 1, 'absent_excused_committee': 5, 'absent': 12}, 4,
            'a38bce1bed4cf6798151afe513afd00fa067e8e8d1a143c040472f109bc93864'),
        'tx:88r:house:journal-record:1447': ('tx:88r:HJR102', 'second_reading_passage_to_engrossment',
            3785, {'yea': 97, 'nay': 44, 'present_not_voting': 1, 'absent_excused': 1, 'absent': 6}, 5,
            '56b64c62bbdfe415b839e094897301f5b1a202a1190e298d30cf450d2c36fc02'),
        'tx:88r:house:journal-record:1448': ('tx:88r:HB1942', 'amendment_adoption_not_bill_passage',
            3787, {'yea': 98, 'nay': 30, 'present_not_voting': 1, 'absent_excused': 1, 'absent': 19}, 4,
            '1b53bc95658a437534c563018451ae493ec8f83e7c569518d64ae6f331fb982b'),
        'tx:88r:house:journal-record:1449': ('tx:88r:HB1942', 'amendment_adoption_not_bill_passage',
            3789, {'yea': 97, 'nay': 37, 'present_not_voting': 1, 'absent_excused': 1, 'absent': 13}, 4,
            'd7374e7145a238ccb49e07c2b267fc154e8666dd5f3b164e9bac3f71190ee200'),
        'tx:88r:house:journal-record:1450': ('tx:88r:HB1942', 'amendment_adoption_not_bill_passage',
            3790, {'yea': 99, 'nay': 42, 'present_not_voting': 1, 'absent_excused': 1, 'absent': 6}, 4,
            '87845aed3691df03f66ac71d0adeae0f049d0f5bff32ae1eaa0acaf19aac290c'),
        'tx:88r:house:journal-record:1451': ('tx:88r:HB1942', 'second_reading_passage_to_engrossment',
            3791, {'yea': 84, 'nay': 52, 'present_not_voting': 1, 'absent_excused': 1, 'absent': 11}, 4,
            '6f619377c026114a3fd018ce8a8560ed33633646e63a6c44210ac45653d317a9'),
    }
    assert set(amendment_and_second_reading) <= evt
    complete_roll_keys = {
        'tx:88r:house:journal-record:1442',
        'tx:88r:house:journal-record:1443',
        'tx:88r:house:journal-record:1537',
        'tx:88r:house:journal-record:1538',
    }
    identity_roll = next(
        r for r in p['candidateGamblingEvidence']['campaignLeadGapFollowUp']['historicalFloorEvidence']
        if r['eventKey'] == 'tx:88r:house:journal-record:1541'
    )
    historical_roster = {r[2]: tuple(r[:3]) for r in identity_roll['namedVotes']}
    assert set(historical_roster) == set(range(1, 151)) - {2}
    # SB643: recover the previously archived official House votes; preserve the separately
    # recorded intentions and the complete historical roster, without treating them as new votes.
    charitable_bingo_rolls = {
        'tx:88r:house:journal-record:1962': (
            '2023-05-22', 'second_reading_passage_to_engrossment', 4934, 68, 98,
            {'yea':100,'nay':40,'present_not_voting':1,'absent_excused':2,'absent':6},
            2, '252e9582c0498b5887072f706f03a25028ea3fc417abff77be773b8205966236'),
        'tx:88r:house:journal-record:1987': (
            '2023-05-23', 'third_reading_final_house_passage', 5048, 69, 48,
            {'yea':96,'nay':41,'present_not_voting':2,'absent_excused':1,'absent_excused_committee':5,'absent':4},
            4, '11c897635139d0f6c59fd7fd6562cf2683ae510aa2937e8368afe24248576af7'),
    }
    assert set(charitable_bingo_rolls) <= evt
    for e in p['historicalEvents']:
        assert re.fullmatch(r'tx:(?:(?:88r|89r):house:journal-record:\d+|89r:senate:journal:2025-05-15:SB3070:floor-amendment-[24]|89r:senate:journal:2025-02-27:SB28:floor-amendment-1|88r:senate:journal:2023-03-16:SB643:(?:engrossment|final-passage)|88r:senate:journal:2023-05-25:SB643:concurrence)', e['key'])
        assert re.fullmatch(r'tx:(?:88r|89r):(?:HB|SB|HJR|SJR)\d+', e['measureKey'])
        assert e['eventType'] in {'third_reading_final_house_adoption', 'third_reading_final_house_passage',
                                  'second_reading_passage_to_engrossment','amendment_adoption_not_bill_passage',
                                  'motion_to_table_amendment_not_bill_passage',
                                  'senate_viva_voce_amendment_adopted_with_named_dissent',
                                  'senate_floor_amendment_failed_on_record_vote','amendment_failed_not_bill_passage',
                                  'senate_viva_voce_engrossment_with_named_dissent',
                                  'senate_final_passage_with_named_exceptions','senate_concurrence_in_house_amendments'}
        assert e['namedRowsLimitedToVerifiedHistoricalIdentities'] is True
        assert e['namedVoteColumns'] == ['publicLrlId','historicalTloMemberId','historicalDistrict','printedJournalName','recordedVote']
        receipt(e['source'], JOURNALS)
        url(e['sourcePageUrl'], JOURNALS)
        url(e['historicalActionsUrl'], CAPITOL)
        if e['historicalProposalTextUrl']:
            url(e['historicalProposalTextUrl'], CAPITOL)
        unique(e['namedVotes'], lambda r:r[0])
        c = Counter()
        for lrl, tlo, district, name, vote in e['namedVotes']:
            assert PUBLIC_LRL.fullmatch(str(lrl)) and re.fullmatch(r'[A-Z]\d{4}',tlo)
            assert type(district) is int and 0 < district <= 150 and name and vote in VOTES
            c[vote] += 1
        assert all(n <= e['printedCounts'][position] for position, n in c.items())
        if e['key'] in charitable_bingo_rolls:
            day, kind, page, journal_day, pdf_page, counts, n_intents, digest = charitable_bingo_rolls[e['key']]
            assert (e['measureKey'], e['date'], e['eventType'], e['sourcePrintedPage']) == (
                'tx:88r:SB643', day, kind, page)
            assert dict(c) == e['printedCounts'] == counts
            assert e['totalNamedRows'] == len(e['namedVotes']) == 149
            assert e['historicalRosterSeatCount'] == 150 and e['vacantHistoricalDistricts'] == [2]
            assert {r[2]: tuple(r[:3]) for r in e['namedVotes']} == historical_roster
            assert e['identityVerificationEventKey'] == identity_roll['eventKey']
            assert e['source']['url'] == f'https://journals.house.texas.gov/HJRNL/88R/HTML/88RDAY{journal_day}FINAL.HTM'
            receipt(e['independentJournalEdition'], JOURNALS)
            assert e['independentJournalEdition']['url'] == f'https://journals.house.texas.gov/HJRNL/88R/PDF/88RDAY{journal_day}FINAL.PDF'
            assert e['sourcePageUrl'] == e['independentJournalEdition']['url'] + f'#page={pdf_page}'
            assert e['separateStatementsOfVotePageUrl'] == e['independentJournalEdition']['url'] + f'#page={pdf_page+1}'
            receipt(e['underlyingCommitteeReport'], CAPITOL)
            receipt(e['historySource'], CAPITOL)
            assert e['historicalProposalTextUrl'] == e['underlyingCommitteeReport']['url']
            assert e['historicalActionsUrl'] == e['historySource']['url']
            intent = e['separateStatementsOfVote']
            assert len(intent) == n_intents
            unique(intent, lambda r:r[0])
            assert e['separateStatementsOfVoteColumns'] == ['publicLrlId','historicalDistrict','speakerNameFromJournal','statedIntent']
            actual = {r[0]:(r[2],r[-1]) for r in e['namedVotes']}
            for lrl, district, speaker, tag in intent:
                allowed = {'intended_nay':{'yea'},'intended_yea':{'nay'},
                           'would_have_voted_nay':{'absent_excused_committee'},'would_have_voted_yea':{'absent'}}
                assert speaker and actual[lrl][0] == district and actual[lrl][1] in allowed[tag]
            assert hashlib.sha256(json.dumps([e['namedVotes'], intent], ensure_ascii=False,
                                            separators=(',',':')).encode()).hexdigest() == digest
        if e['key'] in amendment_and_second_reading:
            measure, kind, page, counts, intent_count, roll_digest = amendment_and_second_reading[e['key']]
            assert (e['measureKey'], e['eventType'], e['sourcePrintedPage']) == (measure, kind, page)
            day61 = page >= 3939
            assert e['date'] == ('2023-05-11' if day61 else '2023-05-10')
            assert dict(c) == e['printedCounts'] == counts
            assert e['totalNamedRows'] == len(e['namedVotes']) == 149
            assert e['historicalRosterSeatCount'] == 150 and e['vacantHistoricalDistricts'] == [2]
            assert {r[2]: tuple(r[:3]) for r in e['namedVotes']} == historical_roster
            assert e['identityVerificationEventKey'] == identity_roll['eventKey']
            anchor_key = ':1538' if day61 else ':1443'
            anchor_event = next(x for x in p['historicalEvents'] if x['key'].endswith(anchor_key))
            assert e['source'] == anchor_event['source']
            assert e['independentJournalEdition'] == anchor_event['independentJournalEdition']
            assert e['sourcePageUrl'] == e['independentJournalEdition']['url'] + '#page=' + str(page-(3860 if day61 else 3714))
            receipt(e['independentJournalEdition'], JOURNALS)
            intent = e['separateStatementsOfVote']
            assert len(intent) == intent_count
            unique(intent, lambda r:r[0])
            assert e['separateStatementsOfVoteColumns'] == [
                'publicLrlId', 'historicalDistrict', 'speakerNameFromJournal', 'statedIntent'
            ]
            actual = {r[0]: (r[2], r[-1]) for r in e['namedVotes']}
            expected = {'would_have_voted_yea':'absent','would_have_voted_nay':'absent',
                        'intended_yea':'nay','intended_nay':'yea','intended_present_not_voting':'yea'}
            assert all(actual[i] == (district, expected[tag]) and name for i,district,name,tag in intent)
            url(e['separateStatementsOfVotePageUrl'], JOURNALS)
            # Freeze the jointly reconciled HTML/PDF named roll and statements, not just aggregate totals.
            assert hashlib.sha256(json.dumps([e['namedVotes'],intent], ensure_ascii=False,
                                             separators=(',',':')).encode()).hexdigest() == roll_digest
            if e['key'].endswith((':1450', ':1539')):
                receipt(e['underlyingCommitteeReport'], CAPITOL)
        if e['key'] in complete_roll_keys:
            assert dict(c) == e['printedCounts']
            assert e['totalNamedRows'] == len(e['namedVotes']) == 149
            assert e['historicalRosterSeatCount'] == 150 and e['vacantHistoricalDistricts'] == [2]
            assert {r[2]: tuple(r[:3]) for r in e['namedVotes']} == historical_roster
            assert e['identityVerificationEventKey'] == identity_roll['eventKey']
            receipt(e['independentJournalEdition'], JOURNALS)
            intent = e.get('separateStatementsOfVote', [])
            intent_count = {'tx:88r:house:journal-record:1442': 2,
                            'tx:88r:house:journal-record:1443': 2,
                            'tx:88r:house:journal-record:1538': 9}.get(e['key'], 0)
            assert len(intent) == intent_count
            if intent_count:
                unique(intent, lambda r:r[0])
                assert e['separateStatementsOfVoteColumns'] == [
                    'publicLrlId', 'historicalDistrict', 'speakerNameFromJournal', 'statedIntent'
                ]
                actual = {r[0]: (r[2], r[-1]) for r in e['namedVotes']}
                expected = {'would_have_voted_yea':'absent', 'would_have_voted_nay':'absent',
                            'intended_yea':'nay', 'intended_nay':'yea'}
                assert all(actual[i] == (district, expected[tag]) and name for i,district,name,tag in intent)
            if e['key'].endswith(':1442'):
                assert e['eventType'] == 'amendment_adoption_not_bill_passage'
                assert e['printedCounts'] == {'yea':124, 'nay':19, 'present_not_voting':1, 'absent_excused':1, 'absent':4}
                assert [(r[2], r[3]) for r in intent] == [
                    ('Jetton', 'would_have_voted_yea'), ('Morales Shaw', 'would_have_voted_yea')
                ]
                url(e['separateStatementsOfVotePageUrl'], JOURNALS)
            if e['key'].endswith(':1443'):
                assert e['eventType'] == 'second_reading_passage_to_engrossment'
                url(e['thirdReadingJournalPageUrl'], JOURNALS)
        if e['key'] == 'tx:89r:house:journal-record:3544':
            assert e['eventType'] == 'third_reading_final_house_passage'
            assert e['measureKey'] == 'tx:89r:SB3070'
            assert e['totalNamedRows'] == len(e['namedVotes']) == e['historicalRosterSeatCount'] == 150
            assert e['vacantHistoricalDistricts'] == []
            assert unique(e['namedVotes'], lambda r:r[2]) == set(range(1,151))
            unique(e['namedVotes'], lambda r:r[1])
            assert dict(c) == e['printedCounts'] == {
                'yea':112, 'nay':27, 'present_not_voting':1, 'absent_excused':1, 'absent':9
            }
            receipt(e['independentJournalEdition'], JOURNALS)
            sources = e['identityRosterSources']
            assert set(sources) == {'openingJournal', 'lrlSessionRoster', 'tloSessionDirectory'}
            receipt(sources['openingJournal'], JOURNALS)
            receipt(sources['lrlSessionRoster'], LRL)
            receipt(sources['tloSessionDirectory'], CAPITOL)
            by_id = {i: (d, v) for i, _, d, _, v in e['namedVotes']}
            position = {name: (i,d,v) for i, _, d, name, v in e['namedVotes']}
            identity = {r['lrlId']: r for r in p['identityReferences']}
            for i, code, d, _, _ in e['namedVotes']:
                assert any(
                    ref['session'] == '89R' and ref['historicalChamber'] == 'house'
                    and ref['historicalDistrict'] == d
                    and ref['officialMemberPage'].endswith(f'Leg=89&Chamber=H&Code={code}')
                    for ref in identity[i]['historicalMemberPages']
                )
            assert e['separateStatementsOfVoteColumns'] == [
                'publicLrlId', 'historicalDistrict', 'speakerNameFromJournal', 'statedIntent'
            ]
            expected_intent = [('Gates','yea'), ('J. Lopez','yea'), ('Muñoz','yea'), ('Rodríguez Ramos','nay')]
            assert [(n, tag) for _, _, n, tag in e['separateStatementsOfVote']] == [
                (name, f'would_have_voted_{vote}') for name,vote in expected_intent
            ]
            for i,d,name,_ in e['separateStatementsOfVote']:
                assert by_id[i] == (d,'absent')
                assert position['Lopez, J.' if name == 'J. Lopez' else name] == (i,d,'absent')
            reasons = e['separateReasonsForVote']
            assert [(r['speakerNameFromJournal'], r['recordedVote'], r['statedIntent']) for r in reasons] == [
                ('Leo Wilson','nay',None), ('Little','nay',None), ('Virdell','absent','would_have_voted_nay')
            ]
            for reason in reasons:
                assert position[reason['speakerNameFromJournal']] == (
                    reason['publicLrlId'], reason['historicalDistrict'], reason['recordedVote']
                )
                assert reason['summary']
                url(reason['sourcePageUrl'], JOURNALS)
        if e['key'] in {'tx:89r:house:journal-record:3536', 'tx:89r:house:journal-record:3537'}:
            bingo = e['key'].endswith(':3536')
            assert e['measureKey'] == 'tx:89r:SB3070'
            assert e['eventType'] == ('amendment_adoption_not_bill_passage' if bingo
                                      else 'motion_to_table_amendment_not_bill_passage')
            assert e['totalNamedRows'] == len(e['namedVotes']) == e['historicalRosterSeatCount'] == 150
            assert e['vacantHistoricalDistricts'] == []
            expected = {
                'yea':104, 'nay':33, 'present_not_voting':1, 'absent_excused':7,
                'absent_excused_committee':1, 'absent':4
            } if bingo else {
                'yea':71, 'nay':58, 'present_not_voting':1, 'absent_excused':7, 'absent':13
            }
            assert dict(c) == e['printedCounts'] == expected
            if bingo:
                assert [(row[3], row[4]) for row in e['namedVotes'] if row[4] == 'absent_excused_committee'] == [
                    ('Lopez, J.', 'absent_excused_committee')
                ]
            key = e['identityVerificationEventKey']
            assert key == 'tx:89r:house:journal-record:3544'
            anchor = next(event for event in p['historicalEvents'] if event['key'] == key)
            assert {tuple(r[:4]) for r in e['namedVotes']} == {tuple(r[:4]) for r in anchor['namedVotes']}
            assert e['identityRosterSources'] == anchor['identityRosterSources']
            receipt(e['independentJournalEdition'], JOURNALS)
        if e['key'] in {'tx:89r:house:journal-record:3538', 'tx:89r:house:journal-record:3539'}:
            substitute = e['key'].endswith(':3538')
            assert e['measureKey'] == 'tx:89r:SB3070'
            assert e['eventType'] == ('amendment_adoption_not_bill_passage' if substitute
                                      else 'second_reading_passage_to_engrossment')
            assert e['totalNamedRows'] == len(e['namedVotes']) == e['historicalRosterSeatCount'] == 150
            assert e['vacantHistoricalDistricts'] == []
            assert dict(c) == e['printedCounts'] == {
                'yea':91 if substitute else 110, 'nay':44 if substitute else 29,
                'present_not_voting':1, 'absent_excused':7, 'absent':7 if substitute else 3
            }
            key = e['identityVerificationEventKey']
            assert key == 'tx:89r:house:journal-record:3544'
            anchor = next(event for event in p['historicalEvents'] if event['key'] == key)
            assert {tuple(r[:4]) for r in e['namedVotes']} == {tuple(r[:4]) for r in anchor['namedVotes']}
            assert e['identityRosterSources'] == anchor['identityRosterSources']
            receipt(e['independentJournalEdition'], JOURNALS)
            url(e['separateStatementsOfVotePageUrl'], JOURNALS)
            assert e['separateStatementsOfVoteColumns'] == anchor['separateStatementsOfVoteColumns']
            intent = e['separateStatementsOfVote']
            unique(intent, lambda r:r[0])
            expected = [
                ('Bhojani', 'would_have_voted_yea', 'absent'), ('Harris Davila', 'intended_yea', 'nay'),
                ('Manuel', 'would_have_voted_yea', 'absent')
            ] if substitute else [
                ('Dean', 'intended_nay', 'yea'), ('Dorazio', 'intended_yea', 'nay'),
                ('Kerwin', 'would_have_voted_nay', 'absent_excused'),
                ('Rodríguez Ramos', 'intended_nay', 'yea'), ('Vasut', 'intended_nay', 'yea'),
                ('Virdell', 'would_have_voted_nay', 'absent')
            ]
            assert [(name, tag) for _, _, name, tag in intent] == [(n,t) for n,t,_ in expected]
            positions = {name: (i,d,v) for i,_,d,name,v in e['namedVotes']}
            assert all(positions[name] == (i,d,recorded)
                       for (i,d,name,_), (_,_,recorded) in zip(intent,expected,strict=True))
            if not substitute:
                assert e['thirdReadingJournalPageUrl'] == anchor['sourcePageUrl']
        if e['key'] in {'tx:89r:house:journal-record:3632', 'tx:89r:house:journal-record:3679'}:
            second = e['key'].endswith(':3632')
            assert e['measureKey'] == 'tx:89r:SB1346'
            assert (e['date'], e['sourcePrintedPage'], e['eventType']) == (
                ('2025-05-26', 6358, 'second_reading_passage_to_engrossment') if second else
                ('2025-05-27', 6440, 'third_reading_final_house_passage')
            )
            counts = {'yea':127,'nay':1,'present_not_voting':1,'absent_excused':1,'absent':20} if second else {
                'yea':138,'present_not_voting':2,'absent_excused':3,'absent':7
            }
            assert dict(c) == e['printedCounts'] == counts
            anchor = next(r for r in p['historicalEvents'] if r['key'] == 'tx:89r:house:journal-record:3544')
            assert {r[2]:r[:3] for r in e['namedVotes']} == {r[2]:r[:3] for r in anchor['namedVotes']}
            assert e['totalNamedRows'] == len(e['namedVotes']) == 150
            assert [r[3] for r in e['namedVotes'] if r[-1] == 'nay'] == (['Gervin-Hawkins'] if second else [])
            receipt(e['independentJournalEdition'], JOURNALS)
            assert e['sourcePageUrl'].split('#')[0] == e['independentJournalEdition']['url']
            url(e['separateStatementsOfVotePageUrl'], JOURNALS)
            expected = [('Louderback','would_have_voted_yea','absent'),
                        ('Schoolcraft','would_have_voted_yea','absent'),
                        ('Spiller','would_have_voted_yea','absent')] if second else [
                        ('Campos','would_have_voted_yea','absent'),
                        ('Vasut','intended_yea','present_not_voting'),
                        ('Virdell','would_have_voted_yea','absent')]
            intent = e['separateStatementsOfVote']
            assert [(r[2],r[3]) for r in intent] == [(n,t) for n,t,_ in expected]
            positions = {name.removesuffix('(C)'): (i,d,v) for i,_,d,name,v in e['namedVotes']}
            assert all(positions[name] == (i,d,recorded)
                       for (i,d,name,_), (_,_,recorded) in zip(intent,expected,strict=True))
        if ':senate:' in e['key'] and e['measureKey'] == 'tx:89r:SB3070':
            assert e['measureKey'] == 'tx:89r:SB3070'
            assert e['date'] == '2025-05-15' and e['votingMethod'] == 'viva_voce'
            assert e['eventType'] == 'senate_viva_voce_amendment_adopted_with_named_dissent'
            assert e['otherMembersDeemedYeaByJournal'] is True and e['namedAttributionLimit']
            assert dict(c) == e['printedCounts'] == {'nay':1}
            name, code, district, lrl, page = (
                ('Cook','A1365',15,5907,2173) if e['key'].endswith('-2') else ('Eckhardt','A1325',14,5858,2175)
            )
            assert e['sourcePrintedPage'] == page and e['namedVotes'] == [[lrl,code,district,name,'nay']]
            ref = next(r for r in p['identityReferences'] if r['lrlId'] == lrl)
            assert ref['seatReference90R'] is None
            assert any(m['session'] == '89R' and m['historicalDistrict'] == district
                       and m['historicalChamber'] == 'senate'
                       and m['officialMemberPage'].endswith(f'Leg=89&Chamber=S&Code={code}')
                       for m in ref['historicalMemberPages'])
            receipt(e['independentJournalEdition'], JOURNALS)
        if e['measureKey'] == 'tx:89r:SB28':
            assert e['key'] == 'tx:89r:senate:journal:2025-02-27:SB28:floor-amendment-1'
            assert e['eventType'] == 'senate_floor_amendment_failed_on_record_vote'
            assert e['date'] == '2025-02-27' and e['sourcePrintedPage'] == 364
            assert dict(c) == e['printedCounts'] == {'yea':11,'nay':20}
            assert e['totalNamedRows'] == len(e['namedVotes']) == 31
            assert {r[2] for r in e['namedVotes']} == set(range(1,32))
            refs = {r['lrlId']:r for r in p['identityReferences']}
            for lrl, code, district, _, _ in e['namedVotes']:
                assert any(m['session'] == '89R' and m['historicalChamber'] == 'senate'
                           and m['historicalDistrict'] == district
                           and m['officialMemberPage'].endswith(f'Leg=89&Chamber=S&Code={code}')
                           for m in refs[lrl]['historicalMemberPages'])
            assert e['proposerIdentityLrlId'] == 5651
            receipt(e['independentJournalEdition'], JOURNALS)
            receipt(e['identityRosterSources']['tloSessionDirectory'], CAPITOL)
            receipt(e['identityRosterSources']['lrlSessionRoster'], LRL)
            for doc in e['identityRosterSources']['lrlHistoricalDistrictFallbacks'].values():
                receipt(doc, LRL)
            assert e['engrossmentDisposition'] == {'votingMethod':'viva_voce',
                'otherMembersDeemedYeaByJournal':True,'namedAttributionsEmitted':0}
            house = e['houseDisposition']
            assert house['date'] == '2025-05-06' and house['disposition'] == 'left_pending_without_objection'
            assert house['recordedPolicyVote'] is False and house['noHouseFloorVoteInOfficialHistory'] is True
            for k in ('history','minutesHtml','minutesPdf'):
                receipt(house[k], CAPITOL)
            assert house['sourcePageUrl'] == house['minutesPdf']['url']+'#page=6'
        if e['measureKey'] == 'tx:88r:SB643' and ':senate:' in e['key']:
            concur_key = 'tx:88r:senate:journal:2023-05-25:SB643:concurrence'
            assert e['historicalRosterSeatCount'] == 31 and e['vacantHistoricalDistricts'] == []
            assert e['totalNamedRows'] == len(e['namedVotes'])
            receipt(e['independentJournalEdition'], JOURNALS)
            receipt(e['underlyingCommitteeReport'], CAPITOL)
            receipt(e['historySource'], CAPITOL)
            assert e['historicalProposalTextUrl'] == e['underlyingCommitteeReport']['url']
            assert e['historicalActionsUrl'] == e['historySource']['url']
            refs = {r['lrlId']:r for r in p['identityReferences']}
            for lrl, code, district, _, _ in e['namedVotes']:
                assert 1 <= district <= 31
                assert any(m['session'] == '88R' and m['historicalChamber'] == 'senate'
                           and m['historicalDistrict'] == district
                           and m['officialMemberPage'].endswith(f'Leg=88&Chamber=S&Code={code}')
                           for m in refs[lrl]['historicalMemberPages'])
            digest = hashlib.sha256(json.dumps(e['namedVotes'], ensure_ascii=False,
                                               separators=(',',':')).encode()).hexdigest()
            if e['key'] == concur_key:
                assert e['eventType'] == 'senate_concurrence_in_house_amendments'
                assert e['votingMethod'] == 'named_record_vote'
                assert e['date'] == '2023-05-25' and e['sourcePrintedPage'] == 2784
                assert e['sourcePageUrl'] == e['independentJournalEdition']['url']+'#page=26'
                assert e['independentJournalEdition']['url'].endswith('/88RSJ05-25-F.PDF')
                assert dict(c) == e['printedCounts'] == {'yea':29,'nay':2}
                assert len(e['namedVotes']) == 31 and {r[2] for r in e['namedVotes']} == set(range(1,32))
                assert {r[0] for r in e['namedVotes'] if r[-1] == 'nay'} == {5763,5826}
                assert digest == '47e5eb21bc305a0a04201b8bd18c6f34106a6ce8aa34523767cb506da960035b'
                assert e['underlyingCommitteeReport']['url'].endswith('/SB00643H.htm')
                roster = e['identityRosterSources']
                receipt(roster['lrlSessionRoster'], LRL)
                receipt(roster['tloSessionAuthorDirectory'], CAPITOL)
                assert roster['lrlSessionRoster']['url'].endswith('partyListSession.cfm?leg=88')
                assert roster['tloSessionSelection']
                assert set(roster['individualMemberProfiles']) == {str(r[0]) for r in e['namedVotes']}
                for lrl, code, _, _, _ in e['namedVotes']:
                    profile = roster['individualMemberProfiles'][str(lrl)]
                    receipt(profile['lrl'], LRL)
                    receipt(profile['tlo88R'], CAPITOL)
                    assert profile['lrl']['url'].endswith(f'memberID={lrl}')
                    assert profile['tlo88R']['url'].endswith(f'Leg=88&Chamber=S&Code={code}')
            else:
                assert e['date'] == '2023-03-16' and e['sourcePrintedPage'] == 431
                assert e['sourcePageUrl'] == e['independentJournalEdition']['url']+'#page=7'
                assert e['independentJournalEdition']['url'].endswith('/88RSJ03-16-F.PDF')
                assert e['identityVerificationEventKey'] == concur_key
                assert e['underlyingCommitteeReport']['url'].endswith('/SB00643S.htm')
                assert dict(c) == {'nay':1,'absent_excused':1}
                assert e['namedVotes'] == [[5763,'A1050',2,'Hall','nay'],[192,'A1345',10,'King','absent_excused']]
                assert digest == '6caf098ce377dd338ea7ff399e9c168f6d25c81033a9cea5ffd915fe3b2ba576'
                assert e['namedAttributionLimit']
                if e['key'].endswith(':engrossment'):
                    assert e['eventType'] == 'senate_viva_voce_engrossment_with_named_dissent'
                    assert e['votingMethod'] == 'viva_voce' and e['otherMembersDeemedYeaByJournal'] is True
                    assert e['printedCounts'] == dict(c)
                else:
                    assert e['eventType'] == 'senate_final_passage_with_named_exceptions'
                    assert e['votingMethod'] == 'record_vote_with_named_exceptions'
                    assert e['printedCounts'] == {'yea':29,'nay':1,'absent_excused':1}
                    assert e['absencePageUrl'] == e['independentJournalEdition']['url']+'#page=8'
                    assert e['absencePrintedPage'] == 432
        historical.update(c)
    for r in p['historicalAggregateOnly']:
        assert r['namedAttributionsEmitted'] == 0 and 'namedVotes' not in r
        url(r['source'], JOURNALS | CAPITOL)
        if r['session'] == '89R' and r['measure'] == 'SB3070':
            assert r['printedTotals'] == {'yea':31,'nay':0}
            assert r['sourcePrintedPage'] == {
                'senate_third_reading_final_passage':2175, 'concurrence_in_house_amendments':3440
            }[r['event']]
            receipt(r['officialJournalHtml'], JOURNALS)
            receipt(r['officialJournalPdf'], JOURNALS)
            assert r['source'].split('#')[0] == r['officialJournalPdf']['url'] and r['attributionLimit']
        if r['session'] == '89R' and r['measure'] == 'SB1346':
            assert r['printedTotals'] == {'yea':30,'nay':0}
            assert r['date'] == '2025-04-10' and r['sourcePrintedPage'] == 1089
            receipt(r['officialJournalHtml'], JOURNALS)
            receipt(r['officialJournalPdf'], JOURNALS)
            assert r['source'].split('#')[0] == r['officialJournalPdf']['url'] and r['attributionLimit']
    assert sorted(r['event'] for r in p['historicalAggregateOnly'] if r['measure'] == 'SB1346') == [
        'senate_second_reading_passage_to_engrossment', 'senate_third_reading_final_passage'
    ]
    sb28_aggregate = [r for r in p['historicalAggregateOnly'] if r['measure'] == 'SB28']
    assert {r['event'] for r in sb28_aggregate} == {
        'senate_rules_suspension_for_third_reading','senate_third_reading_final_passage'
    } and len(sb28_aggregate) == 2
    for r in sb28_aggregate:
        assert r['printedTotals'] == {'yea':31,'nay':0}
        assert r['date'] == '2025-02-27' and r['sourcePrintedPage'] == 364
        receipt(r['officialJournalHtml'], JOURNALS)
        receipt(r['officialJournalPdf'], JOURNALS)
        assert r['source'] == r['officialJournalPdf']['url']+'#page=6'
    proposals = p['historicalProposalEvidence']
    assert unique(proposals, lambda x:x['measureKey']) == {'tx:89r:HB3201','tx:89r:HB389'}
    refs = {r['lrlId']: r for r in p['identityReferences']}
    for e in proposals:
        assert e['key'] == e['measureKey'] + ':introduced-and-house-disposition'
        assert e['proposalVersion'] == 'introduced' and e['explicitPolicy']
        assert e['recordedHouseFloorVote'] is False and e['enacted'] is False
        for k in ('text','authorsSource','actionsSource'):
            receipt(e[k], CAPITOL)
        referral = e['referral']
        receipt(referral['pdf'], JOURNALS)
        receipt(referral['journalHtml'], JOURNALS)
        if e['measureKey'] == 'tx:89r:HB3201':
            assert referral['date'] == '2025-03-20' and referral['printedPage'] == 707
            assert referral['sourcePageUrl'] == referral['pdf']['url']+'#page=27'
            assert e['finalAction'] == 'left_pending_without_objection_after_withdrawal_of_committee_substitute'
            assert [(a['publicLrlId'],a['recordedOn']) for a in e['authors']] == [(5851,'2025-02-21'),(5939,'2025-03-04')]
            hearing = e['hearing']
            assert hearing['date'] == '2025-05-06' and hearing['namedPolicyVotes'] == 0
            receipt(hearing['minutesHtml'], CAPITOL)
            receipt(hearing['minutesPdf'], CAPITOL)
            assert hearing['sourcePageUrl'] == hearing['minutesPdf']['url']+'#page=5'
        else:
            assert referral['date'] == '2025-02-28' and referral['printedPage'] == 348
            assert referral['sourcePageUrl'] == referral['pdf']['url']+'#page=28'
            assert e['finalAction'] == 'referred_no_public_hearing_recorded'
            assert [(a['publicLrlId'],a['recordedOn']) for a in e['authors']] == [(5775,'2024-11-12'),(5868,'2025-03-12')]
            assert e['tloIdenticalCompanions'] == ['tx:89r:SB28','tx:89r:SB79'] and 'hearing' not in e
        assert [a['role'] for a in e['authors']] == ['primary_author','joint_author']
        for a in e['authors']:
            assert any(m['session']=='89R' and m['historicalChamber']=='house'
                       and m['historicalDistrict']==a['historicalDistrict']
                       and m['officialMemberPage'].endswith('&Code='+a['tloSessionMemberId'])
                       for m in refs[a['publicLrlId']]['historicalMemberPages'])
    fantasy = p['historicalFantasySourceRecovery']
    assert fantasy['measureKey'] == 'tx:86r:HB2303'
    assert fantasy['scope'] == 'fantasy_sports_only_not_mobile_sports_betting'
    assert fantasy['reenqueuesFloorVotes'] is False
    assert [v['version'] for v in fantasy['versions']] == ['house_committee_report','house_engrossed']
    for v, suffix in zip(fantasy['versions'], ('H','E'), strict=True):
        receipt(v['source'], CAPITOL)
        assert v['source']['url'].endswith(f'/HB02303{suffix}.PDF')
    receipt(fantasy['history'], CAPITOL)
    senate = fantasy['finalSenateAction']
    assert senate['date'] == '2019-05-10' and senate['action'] == 'referred_to_business_and_commerce'
    assert senate['noSenateFloorVoteRecorded'] is True
    receipt(senate['source'], JOURNALS)
    assert senate['sourcePageUrl'] == senate['source']['url']+'#page=11'
    committee = fantasy['committee']
    assert committee['date'] == '2019-04-04' and committee['event'] == 'reported_favorably_without_amendments'
    receipt(committee['identityRoster'], LRL)
    receipt(committee['minutesHtml'], CAPITOL)
    receipt(committee['minutesPdf'], CAPITOL)
    assert committee['sourcePageUrl'] == committee['minutesPdf']['url']+'#page=2'
    rows = committee['namedDispositions']
    assert len(unique(rows, lambda r:r['publicLrlId'])) == len(unique(rows, lambda r:r['historicalDistrict'])) == 11
    assert committee['printedCounts'] == {'yea':7,'nay':0,'present_not_voting':0,'absent':4}
    assert Counter(r['disposition'] for r in rows) == {'yea':7,'absent':4}
    assert {r['publicLrlId'] for r in rows if r['disposition']=='yea'} == {193,5749,176,5552,5848,5616,243}
    assert {r['publicLrlId'] for r in rows if r['disposition']=='absent'} == {5612,5744,5714,5726}
    for r in rows:
        receipt(r['memberProfile'], LRL)
        assert r['memberProfile']['url'].endswith(f"memberID={r['publicLrlId']}")
    unique(p['priorOfficeEvidence'], lambda r:r['key'])
    for r in p['priorOfficeEvidence']:
        assert PUBLIC_LRL.fullmatch(str(r['identityLrlId'])) and r['office']
        for v in [r['source'],*r['supportingSources']]:
            url(v)
        if r['conflictingDateSource']:
            url(r['conflictingDateSource'])
        url(r['memberPublicSource'], LRL)
        for k in ('start','end'):
            v = r[k]
            if v is None:
                assert r[k+'Precision'] is None
            else:
                assert re.fullmatch(r'\d{4}(?:-\d{2}(?:-\d{2})?)?', v)
                assert r[k+'Precision'] == {4:'year',7:'month',10:'day'}[len(v)]
    identities = unique(p['identityReferences'], lambda r:r['lrlId'])
    for r in p['identityReferences']:
        url(r['officialLrlProfile'], LRL)
        if r['seatReference90R']:
            seat = r['seatReference90R']
            assert seat['status'] in {'provisional_signed_canvass_leader','provisional_senate_carryover'}
            assert re.fullmatch(r'us-tx:90r:(?:house|senate):[1-9]\d*',seat['seatKey'])
            assert seat['swornClaim'] is None and seat['qualificationClaim'] is None
            url(seat['officialRosterSource']['url'], {'www.sos.texas.gov','senate.texas.gov'})
            url(seat['officialMemberPage'], CAPITOL)
        for h in r['historicalMemberPages']:
            assert h['session'] in {'88R','89R'} and h['historicalChamber'] in {'house','senate'}
            url(h['officialMemberPage'], CAPITOL)
    holds = {'us-tx:90r:house:61','us-tx:90r:house:93','us-tx:90r:senate:14','us-tx:90r:senate:16'}
    assert unique(p['seatExceptions'], lambda r:r['seatKey']) == holds
    assert not ({r['seatReference90R']['seatKey'] for r in p['identityReferences'] if r['seatReference90R']} & holds)
    for h in p['seatExceptions']:
        assert h['districtOccupantLrlId'] is None and h['qualificationClaim'] is None and h['swornClaim'] is None
        for src in h['officialSources']:
            url(src['url'], {'www.sos.texas.gov','senate.texas.gov','www.txcourts.gov'})
    assert set(a['identityLrlId'] for a in p['authorRoles']) <= identities
    assert set(a['identityLrlId'] for a in p['priorOfficeEvidence']) <= identities
    assert set(a[0] for evt_row in p['historicalEvents'] for a in evt_row['namedVotes']) <= identities
    assert (len(prefiles),len(p['authorRoles']),historical.total(),
            len(p['priorOfficeEvidence'])) == (21,23,3800,18)
    return {'versions':len(prefiles),'authorRoles':len(p['authorRoles']),'journalEvents':len(evt),
            'historicalNamedBallots':historical.total(),'historicalRecordedYeasOrNays':historical['yea']+historical['nay'],
            'historicalAttendanceOnly':historical.total()-historical['yea']-historical['nay'],
            'priorOfficeEvidence':len(p['priorOfficeEvidence']),'publicIdentityReferences':len(identities),'holdExceptions':len(holds)}


if __name__ == '__main__':
    print(json.dumps(verify(json.loads(FILE.read_bytes())),sort_keys=True))
