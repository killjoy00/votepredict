#!/usr/bin/env python3
"""Check archived original Senate hearing sources against the input receipt."""
from hashlib import sha256
from html import unescape
import json
from pathlib import Path
import re
import subprocess
import sys


def verify():
    directory = Path(sys.argv[1])
    root = Path(__file__).resolve().parent.parent
    receipt = json.loads((root / "data/evidence/mn-sf757-hearing-statement-original-20261216.json").read_text())
    originals = ["captions.html", "media.html", "official.pdf", "profile.html"]
    for name, expected in zip(originals, [receipt["captions"], *receipt["support"]], strict=True):
        body = (directory / name).read_bytes()
        if len(body) != expected["bytes"] or sha256(body).hexdigest() != expected["sha256"]:
            raise ValueError(f"Wrong original: {name}")
    captions = (directory / "captions.html").read_text()
    cues = {
        int(key): (int(seconds), " ".join(unescape(line).split()).casefold())
        for key, line, seconds in re.findall(
            r'<tr id="(\d+)".*?<td>(.*?)</td>.*?data-time="(\d+)"', captions
        )
    }

    def window(first, last):
        return " ".join(cues[i][1] for i in range(first, last + 1))

    if (
        receipt["excerpt"].casefold() not in window(44809323, 44809326)
        or not all(word in window(44809289, 44809343) for word in ("maye quade", "sen. klein", "sale of private data", "sports betting"))
        or not 44807092 < 44809323 < 44809660 < 44809676
        or "757" not in cues[44807092][1]
        or "757" not in cues[44809660][1]
        or "978" not in cues[44809676][1]
        or [cues[i][0] for i in [44809323, 44809326, 44809342, 44809343]] != [4531, 4537, 4564, 4565]
    ):
        raise ValueError("Verbatim caption, named speaker exchange or agenda boundary did not match")
    page = (directory / "media.html").read_text()
    profile = (directory / "profile.html").read_text()
    minutes = subprocess.check_output(
        ["pdftotext", "-f", "1", "-l", "1", "-layout", str(directory / "official.pdf"), "-"],
        text=True,
    )
    if not (
        "cmte_finstlocalgov_021325.mp4" in page
        and "Erin K. Maye Quade" in profile
        and "2025-2026" in profile
        and "Erin K. Maye Quade" in minutes
        and "February 13, 2025" in minutes
        and "S.F. 757:" in minutes
        and "The amendment was adopted." in minutes
    ):
        raise ValueError("Official meeting, bill scope or identity did not match")
    print("Verified 4 original records, caption literal, named exchange and SF757 agenda boundary.")


if __name__ == "__main__":
    verify()
