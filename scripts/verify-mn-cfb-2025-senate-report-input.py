#!/usr/bin/env python3
"""Verify original 2025 PCC aggregates without reading contribution schedules."""
from datetime import datetime
from decimal import Decimal
from hashlib import sha256
from html import unescape
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
BATCH = ROOT / "data/evidence/mn-cfb-report-input-senate-batch-20261216.json"
PRINCIPALS = {
    "11880": ("10403", "Marty, John J"),
    "15667": ("10142", "Dibble, D Scott"),
    "17919": ("15481", "Frentz, Nick Andrew"),
    "18457": ("15556", "Coleman, Julia"),
    "18466": ("15557", "Port, Lindsey"),
    "18500": ("15466", "Kunesh, Mary"),
    "18706": ("15583", "Pha, Susan"),
    "18724": ("15473", "Maye Quade, Erin"),
    "18730": ("15588", "Mohamed, Zaynab"),
}
MONEY = r"\(?-?(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\.[0-9]{2}\)?"


def cents(value):
    return int(100 * Decimal(value.replace(",", "").replace("(", "-").replace(")", "")))


def expr(pattern, text):
    m = re.search(pattern, text, flags=re.M)
    if not m:
        raise ValueError("Required field missing: " + pattern)
    return m.group(1).strip()


def original(path, url, pages):
    body = path.read_bytes()
    return dict(url=url, sha256=sha256(body).hexdigest(), bytes=len(body), pages=pages)


def verify(directory, principals=PRINCIPALS):
    inventory = ROOT / "docs/evaluation/source-proof/cfb-2021-25-388-report-level-summary-and-date-review-v42.psv"
    projected = ROOT / "docs/evaluation/source-proof/2027-gambling-research-replay-20261214.json"
    roster = {r["id"]: r for r in json.loads(projected.read_text())["members"]}
    matching = {}
    for line in inventory.read_text().splitlines():
        r = line.split("|")
        if r[0] in {f"{reg}:25:pcc:YE:0:0" for reg in principals}:
            if r[3] in matching:
                raise ValueError("Competing earlier report receipt")
            matching[r[3]] = r
    results = []
    for reg, (member, candidate) in principals.items():
        pinned = matching[reg]
        pdf = directory / f"{reg}.pdf"
        source = original(pdf, "https://cfb.mn.gov/rptViewer/Main.php?do=viewPDF&downloadpdf=false&year=25&type=pcc&period=YE&se=0&regnum="+reg+"&amend=0", [1, 2])
        if source["sha256"] != pinned[8] or source["bytes"] != int(pinned[9]):
            raise ValueError("Original official report differs from earlier retained receipt")
        pages = subprocess.check_output(["pdftotext", "-f", "1", "-l", "2", "-layout", str(pdf), "-"], text=True).split("\f")
        cover, summary = pages[:2]
        district = int(expr(r"^Office and District:\s+Senator District (\d+)\s*$", cover))
        period = expr(r"^\s*Period Covered:\s*([^\n]+)", cover)
        received = datetime.strptime(expr(r"^\s*Received by the Board\s+([^\n]+)", cover), "%B %d, %Y").date().isoformat()
        if (
            expr(r"^Registration Number:\s+(\d+)\s*$", cover) != reg
            or expr(r"^Candidate Name:\s+([^\n]+)", cover) != candidate
            or "Principal Campaign Committee" not in cover
            or period != "01/01/2025 through 12/31/2025"
            or received != pinned[17]
            or roster[member]["seat"] != f"senate:{district}"
            or roster[member]["name"] != pinned[1]
        ):
            raise ValueError("Report principal, period, date or seat did not match")
        identity_file = directory / f"lrl-{member}.html"
        identity = original(identity_file, f"https://www.lrl.mn.gov/legdb/fulldetail?ID={member}", [])
        identity_page = identity_file.read_text()
        term = identity_page.split("94th Legislative Session (2025-2026)", 1)[1].split("Legislative Session", 1)[0]
        label_text = unescape(expr(r'Label_displayname">([^<]+)', identity_page))
        plain_name = re.sub(r'\s+"[^"]+"', "", label_text)
        if (
            f'fulldetail?id={member}"' not in identity_page
            or plain_name != pinned[1]
            or not re.search(r"Label_body\">Senate<", term)
            or not re.search(r"District:\s*</b>\s*<[^>]+>\s*"+"0*"+str(district)+r"\s*<", term)
        ):
            raise ValueError("Official LRL member and historical Senate seat did not match")

        def row(number, width):
            [line] = re.findall(r"^\s*"+number+r"(?:\s+[^\n]*)$", summary, flags=re.M)
            values = [cents(x) for x in re.findall(MONEY, line)]
            if len(values) != width:
                raise ValueError("Unexpected integer-cent column layout")
            return values

        receipts = row("10", 3)
        spend = row("19", 4)
        begin = cents(expr(r"Beginning cash balance[^\n]*?("+MONEY+r")\s*$", summary))
        end = row("20", 1)[0]
        if (
            receipts[2] != sum(receipts[:2]) or spend[3] != sum(spend[:3])
            or receipts[2] != int(pinned[22]) or end != begin + receipts[0] - spend[0]
        ):
            raise ValueError("Summary arithmetic or independently retained receipts differ")
        results.append(dict(lrlId=member, name=pinned[1], senateDistrict=district, filerRegistrationNumber=reg,
            versionKey=pinned[0], periodStart="2025-01-01", periodEnd="2025-12-31", receivedOn=received,
            source=source, identity=identity, totals=dict(receiptsCents=receipts[2],
                expendituresAndDisbursementsCents=spend[3], endingCashCents=end, loansOutstandingCents=row("21C", 1)[0],
                unpaidObligationsCents=row("22C", 1)[0])))
    return results


if __name__ == "__main__":
    rows = verify(Path(sys.argv[1]))
    if BATCH.exists() and rows != json.loads(BATCH.read_text())["records"]:
        raise ValueError("Replayed official reports differ from their pinned input receipts")
    print(json.dumps(rows, indent=2))
