"""Synthetic tests. No private sources or data ever enter CI."""
from copy import deepcopy
import importlib.util
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

spec = importlib.util.spec_from_file_location('texas_stage', Path(__file__).with_name('stage-texas-research-private.py'))
stage = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stage)

BASE_SHA = 'a' * 64
FILE_RECEIPT = {'url': 'https://capitol.texas.gov/fixture', 'status': 200, 'bytes': 1, 'sha256': 'c' * 64}
JOURNAL_RECEIPT = {**FILE_RECEIPT, 'url': 'https://journals.house.texas.gov/fictional-fixture'}
TERM = {'session': '89R', 'regularSessionStart': '2025-01-14', 'regularSessionEnd': '2025-06-02',
        'servedDuringRegularSession': True, 'chamber': 'house', 'district': 1,
        'legislatorIdentifier': {'memberIdentifier': 'FIXTURE'},
        'exactOverlappingTermsFromOfficialProfile': [{'startDate':'2025-01-14','endDate':'2027-01-12'}]}


def fixture():
    synthetic = {'privateResearchOnly': True, 'seats': [
        {'seatKey': key, 'permanentLrlId': str(90000+n), 'rosterStatus': stage.HELD.get(key, 'provisional_signed_canvass_leader'),
         'regularSessions': [deepcopy(TERM)] if key == 'us-tx:90r:house:1' else [],
         'texasLegislature90RIdentifier': {'memberIdentifier': f'TEST{n}'}, 'previousPublicOffices': []}
        for n, key in enumerate(sorted(stage.SEATS))
    ]}
    final = deepcopy(synthetic)
    person = next(r for r in final['seats'] if r['seatKey'] == 'us-tx:90r:house:1')
    person['previousPublicOffices'] = [{'office': 'Synthetic trustee', 'start': '2019-05', 'end': None,
                                        'dateQualification': 'Start is month precision only.',
                                        'source': 'https://example.test/non-real-trustee'}]
    final['researchPasses'] = [{'type':'final_bounded_alternate_official_prior_office_pass',
                                'newlyDocumentedSeatKeys': [person['seatKey']], 'officeRecords': 1}]
    ident = {'seatKey': person['seatKey'], 'permanentLrlId': person['permanentLrlId'],
             'projectedRosterStatus': person['rosterStatus'],
             'tlo90RIdentifier': person['texasLegislature90RIdentifier']['memberIdentifier']}
    historical = {'recordedVote': 'yea', 'bindingStatus': 'bound_via_exact_historical_chamber_active_date_and_stable_id',
                  'printedName': 'Fictional', 'identity': ident, 'historicalDistrict': 1,
                  'historicalTloIdentifier': 'FIXTURE', 'historicalTermEvidence': TERM['exactOverlappingTermsFromOfficialProfile']}
    prefile = {'session': '90R', 'chamber': 'house', 'measure': 'HJR9999', 'filedOn': '2026-11-09',
               'filedNotPassedNotEnacted': True, 'officialActionStatus': '11/09/2026 H Filed',
               'caption': 'Synthetic caption', 'historySource': 'bill', 'versionIndexSource': 'bill',
               'policy': {'topic': 'synthetic', 'exactProposal': 'Not a real proposal', 'printedPagesInclusive': [[1,1]]},
               'versionsAtCapture': [{'officialVersionLabel':'Introduced','versionCode':'I','source':'bill','publicPostingTimestamp': None}],
               'roles': [{'identity': ident, 'role': 'primary_author', 'roleFiledOn': '2026-11-09',
                           'displayLabel': 'Fictional', 'source': 'bill'}]}
    register = {
      'identityLedger': {'sha256': BASE_SHA}, 'captureWindowCentral': {'start':'synthetic','completed':'synthetic'},
      'sources': {'bill': FILE_RECEIPT, 'journal': JOURNAL_RECEIPT}, 'prefiles': [prefile],
      'historicalNamedVotes': [
       {'session':'89R','recordNumber':9999,'chamber':'house','eventId':'89R-H-record-9999','date':'2025-05-30',
        'measure':'HB9999', 'actionType':'amendment_adoption_not_bill_passage','exactTextAtVote':'Synthetic amendment',
        'journalSource':'journal','pdfSource':JOURNAL_RECEIPT['url'],'journalPrintedPage':1,'printedCounts':{'yea':1,'absent':1},
        'printedNamedRows':2,'bound90RIdentities':1,'namedResults':[historical,{'printedName':'Unjoined',
            'recordedVote':'absent','bindingStatus':'not_an_exact_active_90R_roster_identity_match'}]}],
      'historicalSenateWithoutPublishedNamedRollAtEventInThisBatch': [
       {'date':'2025-05-30','measure':'SB9999','session':'89R','event':'synthetic_aggregate','printedTotals':{'yea':31,'nay':0},
        'source':'https://journals.senate.texas.gov/synthetic','namedAttributionsEmitted':0}]}
    return synthetic, final, register


class StageTest(unittest.TestCase):
    def setUp(self):
        self.base, self.final, self.reg = fixture()

    def stage(self):
        return stage.stage(self.base, self.final, self.reg, BASE_SHA)

    def test_project_only_supported_evidence(self):
        result = self.stage()
        self.assertEqual(result['counts'], {'prefileVersions':1,'authorRoles':1,'historicalEvents':1,
            'historicalBallots':1,'priorOfficeAdditions':1,'priorOfficePeople':1,'projectedNamedYeasOrNays':1})
        self.assertEqual(result['historicalEvents'][0]['eventType'], 'amendment_adoption_not_bill_passage')
        self.assertEqual(result['historicalAggregateOnly'][0]['namedAttributionsEmitted'], 0)
        self.assertEqual(result['priorOfficeAdditions'][0]['startPrecision'], 'month')
        self.assertIsNone(result['priorOfficeAdditions'][0]['end'])
        self.assertEqual(set(result['protectedSeatExceptions']), set(stage.HELD))
        self.assertFalse(result['productionEligible'])
        self.assertFalse(result['forecastEligible'])

    def test_deterministic_identical_replay_and_no_conflicting_overwrite(self):
        body = stage.dumps(self.stage())
        self.assertEqual(body, stage.dumps(self.stage()))
        with TemporaryDirectory() as ext:
            out = Path(ext) / 'stage.json'
            self.assertTrue(stage.write_private(out, body))
            self.assertFalse(stage.write_private(out, body))
            self.assertEqual(out.stat().st_mode & 0o777, 0o600)
            with self.assertRaisesRegex(ValueError, 'Conflicting'):
                stage.write_private(out, b'other')
            self.assertEqual(out.read_bytes(), body)
            os.chmod(out, 0o644)
            with self.assertRaisesRegex(ValueError, 'not owner-only'):
                stage.write_private(out, body)

    def test_repo_input_output_paths_and_symlinks_are_rejected(self):
        with TemporaryDirectory() as dst:
            root = Path(dst)
            repo = root / 'checkout'
            repo.mkdir()
            inside = repo / 'data.json'
            inside.touch()
            link = root / 'linked'
            link.symlink_to(inside)
            for v in [inside, link]:
                with self.assertRaisesRegex(ValueError, 'outside'):
                    stage.private_path(v, repo)
                with self.assertRaisesRegex(ValueError, 'outside'):
                    stage.write_private(v, b'no', repo)
            unrelated_checkout = root / 'other'
            (unrelated_checkout / '.git').mkdir(parents=True)
            (unrelated_checkout / '.git' / 'HEAD').touch()
            with self.assertRaisesRegex(ValueError, 'outside every'):
                stage.write_private(unrelated_checkout / 'stage.json', b'no', repo)

    def test_exact_base_fingerprint_and_roster_hold(self):
        self.reg['identityLedger']['sha256'] = 'b' * 64
        with self.assertRaisesRegex(ValueError, 'not derived'):
            self.stage()
        self.reg['identityLedger']['sha256'] = BASE_SHA
        self.final['seats'][next(i for i,r in enumerate(self.final['seats']) if r['seatKey'] == 'us-tx:90r:house:61')]['rosterStatus'] = 'provisional_signed_canvass_leader'
        with self.assertRaisesRegex(ValueError, 'seat status'):
            self.stage()

    def test_no_source_version_or_record_substitution(self):
        self.reg['prefiles'][0]['versionsAtCapture'][0]['versionCode'] = 'E'
        with self.assertRaisesRegex(ValueError, 'Introduced'):
            self.stage()
        self.reg['prefiles'][0]['versionsAtCapture'][0]['versionCode'] = 'I'
        self.reg['historicalNamedVotes'][0]['printedCounts']['yea'] = 2
        with self.assertRaisesRegex(ValueError, 'reconcile'):
            self.stage()

    def test_duplicate_event_and_cross_chamber_identity(self):
        self.reg['historicalNamedVotes'] *= 2
        with self.assertRaisesRegex(ValueError, 'Duplicate historicalEvents key'):
            self.stage()
        self.reg['historicalNamedVotes'].pop()
        self.reg['historicalNamedVotes'][0]['namedResults'][0]['historicalDistrict'] = 9
        with self.assertRaisesRegex(ValueError, 'regular-session identity'):
            self.stage()

    def test_office_removal_or_input_term_mutation_is_not_an_append(self):
        self.final['seats'][0]['regularSessions'][0]['district'] = 3
        with self.assertRaisesRegex(ValueError, 'changes a seat'):
            self.stage()


if __name__ == '__main__':
    unittest.main()
