#!/usr/bin/env python3
"""Verify the HF778 committee re-referral statement and exact named categories."""
import hashlib
from html import unescape
import json
from pathlib import Path
import re
import subprocess
import sys

PROOF = Path(__file__).resolve().parent.parent / "data/evidence/mn-hf778-referral-20261217.json"
QUESTION = "Chair Becker-Finn renewed the motion that HF 778, as amended, be recommended to be re-referred to the Tax Committee."


def check(directory):
    files = {
        "minutes": ("HF778-committee.html", "https://www.house.mn.gov/Committees/minutes/92021/89810"),
        "roster": ("HF778-committee-roster.html", "https://www.lrl.mn.gov/timecapsule/commmembers?body=h&comtecode=20582&sess=92&subcomtecode=0"),
        "amendment": ("HF778-DE4.pdf", "https://www.house.leg.state.mn.us/comm/docs/84GvtrdmgU_WEwQOTNr61Q.pdf"),
    }
    bodies = {kind: (directory / filename).read_bytes() for kind, (filename, _) in files.items()}
    receipts = {kind: dict(url=files[kind][1], sha256=hashlib.sha256(body).hexdigest(), bytes=len(body))
                for kind, body in bodies.items()}
    minutes = bodies["minutes"].decode()
    flat = " ".join(unescape(re.sub("<[^>]*>", " ", minutes)).split())
    assert "March 24, 2022" in flat and "JUDICIARY FINANCE AND CIVIL LAW MINUTES" in flat
    chair = flat.split("Representative Stephenson moved the HF 778DE4 amendment be adopted.", 1)[1].split(QUESTION, 1)[0]
    assert "THE AMENDMENT WAS ADOPTED." in chair and files["amendment"][1] in minutes
    ballot = flat.split(QUESTION, 1)[1].split("There being 9 ayes and 6 nays", 1)[0]
    assert "requested a roll call vote on HF 778, as amended." in ballot
    assert "THE MOTION PREVAILED" in flat.split("There being 9 ayes and 6 nays", 1)[1][:150]
    names = {}
    for marker, next_marker, value in [("AYES", "NAYS", "yea"), ("NAYS", "ABSTAIN", "nay"), ("ABSTAIN", "", "abstain")]:
        parts = ballot.split(marker+" ", 1)[1]
        if next_marker:
            parts = parts.split(next_marker+" ", 1)[0]
        names[value] = parts.split()
    assert [len(names[k]) for k in ("yea", "nay", "abstain")] == [9, 6, 2]
    roster = bodies["roster"].decode()
    officials = re.findall(r'<a\b[^>]*href="[^"]*ID=(\d+)"[^>]*>([^<]+)</a>', roster, flags=re.I)
    assert len(officials) == 17
    links = {unescape(full).split()[-1]: i for i, full in officials}
    assert len(links) == 17
    result = [dict(lrlId=links[name], printedName=name, recordedChoice=choice) for choice, group in names.items() for name in group]
    assert len({r["lrlId"] for r in result}) == 17
    amendment = subprocess.check_output(["pdftotext", "-f", "1", "-l", "1", "-layout", str(directory / files["amendment"][0]), "-"],text=True)
    assert "H0778DE4" in amendment and re.search(r"H\.\s*F\.\s*No\.\s*778", amendment)
    return dict(schema="mn-hf778-committee-referral-v1", occurredOn="2022-03-24", session="2021-2022",
                document="HF778", action="committee_referral_to_taxes", question=QUESTION,
                sources=receipts, choices=result)


if __name__ == "__main__":
    d = check(Path(sys.argv[1]))
    if PROOF.exists():
        pinned = json.loads(PROOF.read_text())
        assert pinned.pop("historicalPublicBy") is None
        assert isinstance(pinned.pop("verifiedBy"), str)
        assert d == pinned
    print(json.dumps(d,indent=2))
