#!/usr/bin/env python3
import importlib.util
import json
import pathlib
import unittest
from collections import Counter

spec = importlib.util.spec_from_file_location("collector", pathlib.Path(__file__).with_name("collect-texas-public-foundation.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class FoundationTests(unittest.TestCase):
    def test_seed_coverage_and_holds(self):
        seed = json.loads(m.SEED.read_text())
        seats = seed["seats"]
        self.assertEqual(len(seats), 181)
        self.assertEqual(len({x["seatKey"] for x in seats}), 181)
        self.assertEqual(Counter(x["chamber"] for x in seats), {"house": 150, "senate": 31})
        self.assertEqual(Counter(x["status"] for x in seats),
                         {"canvass_leader": 35, "carryover_candidate": 15, "recount_hold": 1, "unresolved": 130})
        self.assertTrue(all(x["personId"] is None and x["swornOn"] is None for x in seats))
        hold = next(x for x in seats if x["chamber"] == "house" and x["district"] == 61)
        self.assertEqual(hold["status"], "recount_hold")
        self.assertEqual(hold["sourceName"], "KERESA RICHARDSON")
        self.assertEqual(hold["certificateStatus"], "withheld_pending_recount")
        self.assertIsNone(hold["certifiedOn"])
        self.assertIsNone(hold["swornOn"])

    def test_layout_page_break_and_totals(self):
        sample = ("STATE SENATOR, DISTRICT 1        19,041,684       1.69 %\n"
                  "LATICIA AMBROZ      DEM   91,260    28.41 %\n"
                  "\fTexas Secretary of State\n"
                  "BRYAN HUGHES (I)    REP   229,994   71.59 %\n"
                  "                  Total   321,254\n"
                  "STATE REPRESENTATIVE DISTRICT 61      19,041,684\n"
                  "BRITTANY BLACK      DEM 44,929 49.07 %\n"
                  "ANISSA CHILMERAN    GRE 1,704 1.86 %\n"
                  "KERESA RICHARDSON (I)    REP 44,936 49.07 %\n"
                  "                  Total 91,569\n"
                  "STATE REPRESENTATIVE DISTRICT 62      19,041,684\n"
                  "ONLY ONE EXTRACTED    REP 50 50.00 %\n"
                  "                  Total 100\n")
        races = m.parse_canvass(sample)
        self.assertEqual(races["senate:1"]["leader"]["sourceName"], "BRYAN HUGHES")
        self.assertEqual(races["senate:1"]["leader"]["pdfPage"], 2)
        self.assertEqual(races["house:61"]["leader"]["votes"], 44936)
        self.assertIsNone(races["house:62"]["leader"])
        out = m.reconcile_seed(json.loads(m.SEED.read_text()), races, "test")
        hold = next(x for x in out["seats"] if x["chamber"] == "house" and x["district"] == 61)
        self.assertEqual(hold["status"], "recount_hold")
        self.assertEqual(hold["sourceName"], "KERESA RICHARDSON")
        self.assertEqual(hold["certificateStatus"], "withheld_pending_recount")
        self.assertIsNone(hold["certifiedOn"])
        self.assertIsNone(hold["swornOn"])
        self.assertIn("house:1", out["anchorFailures"])
        self.assertNotIn("house:61", out["anchorFailures"])
        # A conflicting later source must flag the provisional anchor, never certify it.
        changed = m.parse_canvass(sample.replace("44,929", "44,946").replace("44,936", "44,919"))
        revised = m.reconcile_seed(json.loads(m.SEED.read_text()), changed, "changed-source")
        self.assertIn("house:61", revised["anchorFailures"])
        held = next(x for x in revised["seats"] if x["seatKey"] == "us-tx:90r:house:61")
        self.assertEqual(held["sourceName"], "KERESA RICHARDSON")
        self.assertEqual(held["status"], "recount_hold")
        self.assertIsNone(held["certifiedOn"])

    def test_actual_ftp_naming_and_wrapped_name(self):
        for filename, number in (("HB 1.xml", 1), ("SB 247.xml", 247)):
            self.assertEqual(int(m.BILL_XML.fullmatch(filename)[2]), number)
        self.assertEqual(m.BILL_GROUP.fullmatch("HB00001_HB00099").groups(), ("HB", "00001", "00099"))
        self.assertIsNone(m.BILL_GROUP.fullmatch("HB00001_SB00099"))
        sample = ("STATE REPRESENTATIVE DISTRICT 97    19,041,684\n"
                  "BETH LLEWELLYN                   DEM                 41,097         50.91 %\n"
                  "MCLAUGHLIN\n"
                  "OTHER CANDIDATE                 REP                 39,624         49.09 %\n"
                  "                  Total 80,721\n")
        races = m.parse_canvass(sample)
        self.assertEqual(races["house:97"]["leader"]["sourceName"], "BETH LLEWELLYN MCLAUGHLIN")

    def test_duplicate_and_out_of_range_are_rejected(self):
        with self.assertRaises(ValueError):
            m.parse_canvass("STATE SENATOR, DISTRICT 1\nSTATE SENATOR, DISTRICT 1\n")
        with self.assertRaises(ValueError):
            m.parse_canvass("STATE REPRESENTATIVE DISTRICT 151\n")

    def test_historical_denominators(self):
        data = json.loads(m.DENOMINATORS.read_text())
        self.assertEqual([x["session"] for x in data["sessions"]], ["87R", "88R", "89R"])
        self.assertEqual(sum(x["HB"] + x["SB"] for x in data["sessions"]), 23692)
        for x in data["sessions"]:
            self.assertEqual(sum(x[k] for k in ("HB", "SB", "HJR", "SJR", "HCR", "SCR", "HR", "SR")), x["total"])


if __name__ == "__main__":
    unittest.main()
