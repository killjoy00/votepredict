#!/usr/bin/env python3
"""Replay the next Minnesota Senate CFB original-report batch."""
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import sys
spec = spec_from_file_location("cfb_report_verifier", Path(__file__).with_name("verify-mn-cfb-2025-senate-report-input.py"))
verifier = module_from_spec(spec)
spec.loader.exec_module(verifier)
PRINCIPALS = {
    '16553': ('10772', 'Latz, Ronald S'),
    '16964': ('15382', 'Housley, Karin'),
    '17316': ('15317', 'Champion, Bobby Joe'),
    '17319': ('15381', 'Hoffman, John A'),
    '17481': ('15380', 'Hawj, Foung'),
    '17876': ('15491', 'Mathews, Andrew'),
    '17893': ('15487', 'Koran, Mark'),
    '17964': ('15483', 'Jasinski, John R'),
    '17994': ('15489', 'Lang, Andrew R'),
    '18011': ('15485', 'Johnson, Mark Timothy'),
    '18058': ('15560', 'Dornink, Gene'),
    '18406': ('15445', 'Rarick, Jason'),
    '18430': ('15564', 'Putnam, Aric'),
    '18443': ('15284', 'Murphy, Erin'),
    '18488': ('15559', 'Fateh, Omar'),
    '18509': ('15558', 'Duckworth, Zach'),
    '18581': ('15537', 'McEwen, Jen'),
    '18749': ('15541', 'Rasmusson, Jordan'),
    '18766': ('15589', 'Verbeten, Clare Oumou'),
    '18777': ('15438', 'Lucero, Eric'),
    '18778': ('15580', 'Wesenberg, Nathanial L'),
    '18781': ('15582', 'Gustafson, Heather'),
    '18792': ('15395', 'Green, Steve'),
    '18845': ('15584', 'Seeberger, Judy'),
    '18864': ('15455', 'Bahr, Calvin (Cal) K'),
    '18873': ('15577', 'Hauschild, Grant'),
    '18901': ('15545', 'Boldon, Liz'),
}

if __name__ == "__main__":
    records = verifier.verify(Path(sys.argv[1]), PRINCIPALS)
    proof = verifier.ROOT / "data/evidence/mn-cfb-report-input-senate-dec17.json"
    if proof.exists() and records != json.loads(proof.read_text())["records"]:
        raise ValueError("Batch differs from its pinned original-source receipts")
    print(json.dumps(records, indent=2))
