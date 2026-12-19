#!/usr/bin/env python3
"""Exact journal-parser regression fixtures. No connection or database required."""
import importlib.util
from pathlib import Path
import unittest

script = Path(__file__).with_name("verify-mn-senate-journal-passage-overlay.py")
spec = importlib.util.spec_from_file_location("mn_journal", script)
journal = importlib.util.module_from_spec(spec)
spec.loader.exec_module(journal)

JOURNAL = """72ND DAY]  MONDAY, MAY 11, 2026  1000

S.F. No. 888 was read the third time, as amended by the House, and placed on its repassage.
The question was taken on the repassage of the bill, as amended.
The roll was called, and there were yeas 2 and nays 1, as follows:
Those who voted in the affirmative were:
Boldon       Klein
Pursuant to Rule 40, Senator Rasmusson cast the affirmative vote on behalf of the following
Senators: Boldon and Klein.
Those who voted in the negative were:
Rasmusson
So the bill, as amended, was repassed and its title was agreed to.
"""

class RollReplayTest(unittest.TestCase):
    def test_carrier_can_cast_for_opposite_side_without_changing_own_vote(self):
        row, = journal.parse(JOURNAL, "2026-05-11", 72)
        self.assertEqual(row["names"], [["Boldon","yea"],["Klein","yea"],["Rasmusson","nay"]])
        self.assertEqual(row["billIdentifier"],"SF888")
        self.assertEqual(row["printedPages"],[1000])

    def test_plain_passed_result_matches_only_a_plain_passage_question(self):
        plain = JOURNAL.replace(
            "was read the third time, as amended by the House, and placed on its repassage.",
            "was read the third time and placed on its final passage.",
        ).replace(
            "The question was taken on the repassage of the bill, as amended.",
            "The question was taken on the passage of the bill.",
        ).replace(
            "So the bill, as amended, was repassed and its title was agreed to.",
            "So the bill passed and its title was agreed to.",
        )
        row, = journal.parse(plain, "2026-05-11", 72)
        self.assertEqual(row["question"], "The question was taken on the passage of the bill.")
        self.assertEqual(row["outcome"], journal.PLAIN_PASSAGE)
        self.assertEqual(journal.parse(JOURNAL.replace(
            "So the bill, as amended, was repassed and its title was agreed to.",
            journal.PLAIN_PASSAGE,
        ), "2026-05-11", 72), [])
        self.assertEqual(journal.parse(plain.replace(
            journal.PLAIN_PASSAGE, "So the bill was called up for later business.",
        ), "2026-05-11", 72), [])

    def test_proxy_does_not_supply_a_missing_or_contradictory_name(self):
        for bad in (JOURNAL.replace("Senator Rasmusson cast","Senator Murphy cast"),
                    JOURNAL.replace("Senators: Boldon and Klein.","Senators: Boldon and Rasmusson."),
                    JOURNAL.replace("Boldon       Klein","Boldon       Boldon")):
            with self.subTest(bad=bad):
                self.assertEqual(journal.parse(bad, "2026-05-11", 72),[])

if __name__ == "__main__":
    unittest.main()
