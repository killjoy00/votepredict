"""Build a private Texas review handoff. No network, database, deployment or app writes."""
import argparse
from collections import Counter
from datetime import date, datetime
import hashlib
import json
import os
from pathlib import Path
import re
from urllib.parse import urlsplit

REPO = Path(__file__).resolve().parent.parent
HELD = {
    'us-tx:90r:house:61': 'provisional_recount_hold',
    'us-tx:90r:house:93': 'named_canvass_leader_not_a_provisional_officeholder_eligibility_hold',
    'us-tx:90r:senate:14': 'vacant_awaiting_special_election_former_incumbent_reference_only',
    'us-tx:90r:senate:16': 'vacant_awaiting_special_election_former_incumbent_reference_only',
}
PROVISIONAL = {'provisional_signed_canvass_leader', 'provisional_senate_carryover'}
SEATS = {f'us-tx:90r:{chamber}:{n}' for chamber, end in [('house', 150), ('senate', 31)]
         for n in range(1, end + 1)}
CATEGORIES = {'yea', 'nay', 'present_not_voting', 'absent', 'absent_excused', 'absent_excused_committee'}
EVENT_TYPES = {
    'third_reading_final_house_adoption', 'third_reading_final_house_passage',
    'second_reading_passage_to_engrossment', 'amendment_adoption_not_bill_passage',
}
BOUND = {
    'bound_via_exact_historical_chamber_active_date_and_stable_id',
    'bound_via_official_house_election_and_role_at_event',
}
UNBOUND = {'not_an_exact_active_90R_roster_identity_match', 'ambiguous'}
HISTORICAL_ONLY = {'historical_only_no_current_90R_occupant', 'historical_only_90R_recount_hold'}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(body):
    return hashlib.sha256(body).hexdigest()


def dumps(value):
    return (json.dumps(value, sort_keys=True, ensure_ascii=False, indent=2, allow_nan=False) + '\n').encode()


def private_path(path, repository=REPO):
    filepath = Path(path).resolve()
    require(not filepath.is_relative_to(repository.resolve()), 'Private paths must be outside the Git checkout.')
    require(not any((ancestor / '.git').is_file() or (ancestor / '.git' / 'HEAD').is_file()
                    for ancestor in filepath.parents),
            'Private paths must be outside every Git checkout.')
    return filepath


def date_iso(value):
    require(isinstance(value, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', value), 'Expected ISO date.')
    return date.fromisoformat(value)


def verified_term_covers(term, when):
    ranges = term['exactOverlappingTermsFromOfficialProfile'] + term.get('verifiedDateRangesFromSessionExceptions', [])
    for row in ranges:
        low, high = row.get('startDate'), row.get('endDate')
        if low and high and date_iso(low) <= when <= date_iso(high):
            return True
        labels = re.findall(r'[A-Za-z]+ \d{1,2}, \d{4}', row.get('exactDatesAsPublished', ''))
        if len(labels) == 2:
            for fmt in ('%b %d, %Y', '%B %d, %Y'):
                try:
                    low_date, high_date = [datetime.strptime(v, fmt).date() for v in labels]
                except ValueError:
                    continue
                if low_date <= when <= high_date:
                    return True
    return False


def date_precision(value):
    if value is None:
        return None
    require(isinstance(value, str) and re.fullmatch(r'\d{4}(?:-\d{2}(?:-\d{2})?)?', value), 'Bad prior-office date precision.')
    date.fromisoformat(value + {4: '-01-01', 7: '-01', 10: ''}[len(value)])
    return {4: 'year', 7: 'month', 10: 'day'}[len(value)]


def source_url(value, allowed=None):
    require(isinstance(value, str) and value, 'Missing source URL.')
    u = urlsplit(value)
    require(u.scheme == 'https' and u.hostname and not u.username and not u.password and not u.port,
            'A public HTTPS source URL is required.')
    if allowed:
        require(u.hostname in allowed, 'Source does not match the official host.')
    return value


def project_office(row):
    start, end = row.get('start'), row.get('end')
    precision = [date_precision(start), date_precision(end)]
    if start and end:
        require(start[:min(len(start), len(end))] <= end[:min(len(start), len(end))],
                'Prior-office dates are reversed.')
    require(isinstance(row['office'], str) and row['office'].strip(), 'Missing office name.')
    return {'office': row['office'], 'start': start, 'end': end, 'startPrecision': precision[0],
            'endPrecision': precision[1], 'dateQualification': row.get('dateQualification'),
            'officeType': row.get('officeType'), 'source': source_url(row['source']),
            'supportingSources': sorted({source_url(s) for s in row.get('supportingSources', [])}),
            'conflictingDateSource': source_url(row['conflictingDateSource']) if row.get('conflictingDateSource') else None}


def index_rows(rows, key, label):
    idx = {}
    for row in rows:
        k = key(row)
        require(k not in idx, f'Duplicate {label} key.')
        idx[k] = row
    return idx


def membership(ledger):
    require(ledger.get('privateResearchOnly') is True, 'Expected private identity ledger.')
    result = index_rows(ledger['seats'], lambda r: r['seatKey'], 'seat')
    require(set(result) == SEATS, 'Wrong Texas seat universe.')
    index_rows(result.values(), lambda r: r['permanentLrlId'], 'LRL identity')
    for k, r in result.items():
        require(re.fullmatch(r'[1-9]\d*', str(r['permanentLrlId'])), 'Missing stable identity.')
        require(r['rosterStatus'] == HELD[k] if k in HELD else r['rosterStatus'] in PROVISIONAL,
                'Protected Texas seat status mismatch.')
    return result


def identity_binding(row):
    return {k: row.get(k) for k in
            ('seatKey', 'permanentLrlId', 'rosterStatus', 'texasLegislature90RIdentifier', 'regularSessions')}


def bind(ident, roster, allow_held=False):
    require(ident['seatKey'] in roster, 'Unknown projected seat.')
    pinned = roster[ident['seatKey']]
    require(str(ident['permanentLrlId']) == str(pinned['permanentLrlId'])
            and ident['projectedRosterStatus'] == pinned['rosterStatus'], 'Evidence identity drift.')
    official = (pinned['texasLegislature90RIdentifier'] or {}).get('memberIdentifier')
    require(ident.get('tlo90RIdentifier') == official, '90R directory identifier mismatch.')
    require(allow_held or ident['seatKey'] not in HELD, 'Held seat cannot emit 90R binding.')
    return pinned


def record_name(measure, chamber=None):
    require(isinstance(measure, str) and re.fullmatch(r'(?:HB|SB|HJR|SJR)[1-9]\d*', measure), 'Invalid measure.')
    if chamber:
        require(measure[0] == chamber[0].upper() and chamber in ('house', 'senate'), 'Origin chamber mismatch.')
    return measure


def stage(base, final, register, base_digest):
    old, updated = membership(base), membership(final)
    require(register['identityLedger']['sha256'] == base_digest, 'Prefile register was not derived from the given identity ledger.')
    require(all(identity_binding(r) == identity_binding(updated[k]) for k, r in old.items()),
            'Finalized identity ledger changes a seat, term or identifier binding.')
    office_delta = []
    office_seats = set()
    for key, person in updated.items():
        def records(p):
            return index_rows([project_office(o) for o in p['previousPublicOffices']],
                              lambda o: ' '.join(o['office'].lower().split()), 'prior-office')
        before, after = records(old[key]), records(person)
        require(all(after.get(label) == prior for label, prior in before.items()),
                'Later pass removed or replaced a previously reviewed office.')
        for label, o in after.items():
            if label not in before:
                require(key not in HELD, 'Prior-office delta is not meant to update held seats.')
                office_seats.add(key)
                office_delta.append({'key': f'tx:lrl:{person["permanentLrlId"]}:office:{sha(label.encode())}',
                    'identityLrlId': person['permanentLrlId'], 'projectedSeatKey': key, **o})
    final_pass = final['researchPasses'][-1]
    require(final_pass['type'] == 'final_bounded_alternate_official_prior_office_pass'
            and set(final_pass['newlyDocumentedSeatKeys']) == office_seats
            and final_pass['officeRecords'] == len(office_delta), 'Prior-office delta does not match signed-off pass.')

    source = register['sources']
    capitol = {'capitol.texas.gov'}
    journal = {'journals.house.texas.gov', 'journals.senate.texas.gov'}
    def receipt(ref, host):
        r = source[ref]
        require(r['status'] == 200 and isinstance(r['bytes'], int) and r['bytes'] > 0
                and re.fullmatch(r'[a-f0-9]{64}', r['sha256']), 'Invalid source receipt.')
        return {'url': source_url(r['url'], host), 'sha256': r['sha256'], 'bytes': r['bytes']}

    proposals, roles = [], []
    for p in register['prefiles']:
        session, chamber, measure = p['session'], p['chamber'], record_name(p['measure'], p['chamber'])
        filed = date_iso(p['filedOn'])
        require(session == '90R' and p['filedNotPassedNotEnacted'] is True
                and p['officialActionStatus'] == f'{filed:%m/%d/%Y} {chamber[0].upper()} Filed',
                'This research contract only stages prefiles.')
        [version] = p['versionsAtCapture']
        require(version['officialVersionLabel'] == 'Introduced' and version['versionCode'] == 'I'
                and not version['publicPostingTimestamp'], 'Not the exact Introduced source version.')
        version_key = f'tx:{session.lower()}:{measure}:I'
        proposals.append({'key': version_key, 'measureKey': f'tx:{session.lower()}:{measure}',
                          'caption': p['caption'], 'filedOn': p['filedOn'],
                          'actionStatus': 'prefiled_not_enacted', 'versionLabel': 'Introduced',
                          'publicPostingTimestamp': None, 'policy': {k:p['policy'][k] for k in
                          ('topic', 'exactProposal', 'printedPagesInclusive')},
                          'historySource': receipt(p['historySource'], capitol),
                          'versionIndexSource': receipt(p['versionIndexSource'], capitol),
                          'source': receipt(version['source'], capitol)})
        for edge in p['roles']:
            person = bind(edge['identity'], updated)
            require(edge['role'] in {'primary_author', 'joint_author', 'coauthor'}
                    and person['seatKey'].split(':')[2] == chamber, 'Unsupported or cross-chamber recorded role.')
            if edge['roleFiledOn'] is not None:
                require(date_iso(edge['roleFiledOn']) >= filed, 'Role predates prefile.')
            roles.append({'key': f'{version_key}:{edge["role"]}:{person["permanentLrlId"]}',
                          'versionKey': version_key, 'role': edge['role'],
                          'roleFiledOn': edge['roleFiledOn'], 'displayLabel': edge['displayLabel'],
                          'identityLrlId': person['permanentLrlId'], 'projectedSeatKey': person['seatKey'],
                          'source': receipt(edge['source'], capitol)})

    events, ballots = [], []
    for event in register['historicalNamedVotes']:
        sess, chamber, number = event['session'], event['chamber'], event['recordNumber']
        when = date_iso(event['date'])
        rtype = event['actionType']
        require(sess in {'88R', '89R'} and chamber == 'house' and type(number) is int and number > 0
                and when.year == {'88R': 2023, '89R': 2025}[sess] and rtype in EVENT_TYPES,
                'Unsupported historical journal event.')
        event_key = f'tx:{sess.lower()}:{chamber}:journal-record:{number}'
        require(event['eventId'] == f'{sess}-H-record-{number}', 'Historical event reference drift.')
        counts = Counter(r['recordedVote'] for r in event['namedResults'])
        require(set(counts) <= CATEGORIES and dict(counts) == event['printedCounts']
                and counts.total() == event['printedNamedRows'], 'Named rows do not reconcile to the original roll call.')
        events.append({
            'key': event_key, 'measureKey': f'tx:{sess.lower()}:{record_name(event["measure"])}',
            'date': event['date'], 'eventType': rtype, 'exactProposalAtEvent': event['exactTextAtVote'],
            'source': receipt(event['journalSource'], journal), 'sourcePageUrl': source_url(event['pdfSource'], journal),
            'sourcePrintedPage': event['journalPrintedPage'], 'printedCounts': dict(counts),
            'supplementalStatementsAreNotVotes': True,
        })
        index_rows(event['namedResults'], lambda b: b['printedName'], 'printed vote label')
        bound = 0
        for ballot in event['namedResults']:
            binding = ballot['bindingStatus']
            require(binding in BOUND | UNBOUND | HISTORICAL_ONLY, 'Unexpected historical identity binding.')
            if binding in UNBOUND:
                require('identity' not in ballot, 'Unresolved identity leaked into a person-level signal.')
                continue
            person = bind(ballot['identity'], updated, allow_held=binding in HISTORICAL_ONLY)
            require((person['seatKey'] in HELD) == (binding in HISTORICAL_ONLY), 'Roster hold leaked into a current projection.')
            [term] = [r for r in person['regularSessions'] if r['session'] == sess]
            require(term['servedDuringRegularSession'] is True and term['chamber'] == chamber
                    and term['district'] == ballot['historicalDistrict']
                    and term['legislatorIdentifier']['memberIdentifier'] == ballot['historicalTloIdentifier']
                    and date_iso(term['regularSessionStart']) <= when <= date_iso(term['regularSessionEnd'])
                    and verified_term_covers(term, when),
                    'Historical event lacks an official regular-session identity.')
            require(ballot['historicalTermEvidence'] == term['exactOverlappingTermsFromOfficialProfile'],
                    'Historical term evidence changed during projection.')
            if binding in BOUND:
                bound += 1
            ballots.append({'key': f'{event_key}:lrl:{person["permanentLrlId"]}', 'eventKey': event_key,
                            'identityLrlId': person['permanentLrlId'],
                            'projectedSeatKey': person['seatKey'] if binding in BOUND else None,
                            'historicalDistrict': ballot['historicalDistrict'],
                            'historicalTloIdentifier': ballot['historicalTloIdentifier'],
                            'recordedVote': ballot['recordedVote'], 'printedName': ballot['printedName'],
                            'bindingStatus': binding})
        require(bound == event['bound90RIdentities'], 'Historical projected-binding count changed.')
    out = {'schemaVersion': 'texas-private-research-stage-v1', 'jurisdiction': 'us-tx', 'productionEligible': False,
           'forecastEligible': False, 'rosterStatus': 'provisional_not_sworn',
           'protectedSeatExceptions': HELD,
           'sourceCaptureWindow': register['captureWindowCentral'],
           'mergePolicy': 'Reconcile existing events by session, chamber and journal record number, and named ballots by event and LRL ID. Treat matching repeats as references and conflicting payloads as review holds. Keep attendance separate and never infer a current stance.',
           'historicalAggregateOnly': [{'date': r['date'], 'measure': record_name(r['measure']),
                                         'session': r['session'], 'event': r['event'],
                                         'printedTotals': r['printedTotals'],
                                         'source': source_url(r['source'], journal | capitol),
                                         'namedAttributionsEmitted': 0}
                                        for r in register['historicalSenateWithoutPublishedNamedRollAtEventInThisBatch']]}
    for field, rows in [('prefileVersions', proposals), ('authorRoles', roles), ('historicalEvents', events),
                        ('historicalBallots', ballots), ('priorOfficeAdditions', office_delta)]:
        out[field] = sorted(index_rows(rows, lambda r: r['key'], field).values(), key=lambda r:r['key'])
    out['counts'] = {key: len(out[key]) for key in
                     ('prefileVersions','authorRoles','historicalEvents','historicalBallots','priorOfficeAdditions')}
    out['counts'].update(priorOfficePeople=len(office_seats),
        projectedNamedYeasOrNays=sum(r['projectedSeatKey'] is not None and r['recordedVote'] in {'yea','nay'}
                                    for r in out['historicalBallots']))
    return out


def write_private(path, contents, repository=REPO):
    path = private_path(path, repository)
    try:
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as handle:
            handle.write(contents)
    except FileExistsError:
        require(path.stat().st_mode & 0o077 == 0, 'Existing staged output is not owner-only.')
        require(path.read_bytes() == contents, 'Conflicting existing staged output; refusing to overwrite.')
        return False
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('base-identity', 'final-identity', 'proposal-register', 'output'):
        parser.add_argument('--' + name, required=True)
    args = parser.parse_args()
    require(not os.environ.get('CI') and not os.environ.get('GITHUB_ACTIONS'),
            'Real private inputs must never run in CI.')
    try:
        files = [private_path(getattr(args, k)).read_bytes() for k in ('base_identity','final_identity','proposal_register')]
        a, b, register = [json.loads(f) for f in files]
        result = stage(a, b, register, sha(files[0]))
        result['privateInputFingerprints'] = dict(zip(('baseIdentity','finalIdentity','proposalRegister'), map(sha, files)))
        body = dumps(result)
        created = write_private(args.output, body)
    except (KeyError, ValueError, TypeError, OSError) as problem:
        parser.exit(1, f'Private staging stopped ({type(problem).__name__}); no private record printed.\n')
    print(json.dumps({'created': created, 'sha256': sha(body), 'counts': result['counts']}, sort_keys=True))


if __name__ == '__main__':
    main()
