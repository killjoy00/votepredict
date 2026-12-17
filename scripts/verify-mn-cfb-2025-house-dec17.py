#!/usr/bin/env python3
"""Replay reviewed year-end House report receipts from exact archived PDF and LRL bytes."""
from datetime import datetime
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import re
import subprocess
import sys
from html import unescape

spec = spec_from_file_location("cfb_report_verifier", Path(__file__).with_name("verify-mn-cfb-2025-senate-report-input.py"))
v = module_from_spec(spec)
spec.loader.exec_module(v)
ROOT = v.ROOT
PROOF = ROOT / "data/evidence/mn-cfb-report-input-house-dec17.json"
# Exact report and LRL display aliases, individually checked against the prior
# independently corroborated CFB registration / projected LRL pairing.
ALIASES = {
    '19052': ('Gander, Steven', 'Steve Gander'),
    '19043': ('Duran, Bidal', 'Bidal Duran, Jr.'),
    '18918': ('Skraba, Roger Joseph', 'Roger J Skraba'),
    '18785': ('Knudsen, Krista L', 'Krista Knudsen'),
    '18886': ('Kozlowski, Alicia', 'Liish Kozlowski'),
    '17735': ('Backer, Jeff W', 'Jeff Backer'),
    '18412': ('Nelson, Nathan D', 'Nathan Nelson'),
    '16986': ('Franson, Mary D', 'Mary Franson'),
    '17700': ('Baker, David (Dave)', 'Dave Baker'),
    '19096': ('Sexton, Thomas James', 'Thomas J. "Tom" Sexton'),
    '18760': ('Altendorf, Pamela', 'Pam Altendorf'),
    '18826': ('Fogelman, Marj', 'Marj J. Fogelman'),
    '18497': ('Olson, Christian Bjorn', 'Bjorn Olson'),
    '19039': ('Stier, Terry', 'Terry M. Stier'),
    '17093': ('Quam, Duane R', 'Duane Quam, II'),
    '18519': ('Hicks, Kimberly (Kim)', 'Kimberly C "Kim" Hicks'),
    '18171': ('Mekeland, Shane D', 'Shane Mekeland'),
    '18005': ('Rymer, Maxwell (Max)', 'Max Rymer'),
    '17167': ('McDonald, Joseph (Joe)', 'Joe McDonald'),
    '17357': ('Rarick, Marion Olivia', 'Marion Rarick'),
    '16703': ('Scott, Peggy Sue', 'Peggy Scott'),
    '18129': ('Stephenson, Zachary', 'Zack Stephenson'),
    '19040': ('Momanyi Hiltsley, Huldah', 'Huldah Momanyi-Hiltsley'),
    '17950': ('Klevorn, Virginia (Ginny)', 'Ginny Klevorn'),
    '16132': ('Lillie, Leon', 'Leon M. Lillie'),
    '18794': ('Rehm, Lucy', 'Lucille "Lucy" Rehm'),
    '16189': ('Hansen, Richard (Rick) J', 'Rick Hansen'),
    '17962': ('Huot, John Duffy', 'John Huot'),
    '18165': ('Long, James (Jamie)', 'Jamie Long'),
    '17675': ('Pinto, David P', 'Dave Pinto'),
    '18701': ('Lee, Kaozouapa Elizabeth', 'Liz Lee'),
}


def verify(directory):
    reviewed = json.loads((ROOT / "docs/evaluation/source-proof/2027-cfb-returning-registration-review-20261202.json").read_text())
    projected = json.loads((ROOT / "docs/evaluation/source-proof/2027-gambling-research-replay-20261214.json").read_text())
    pairs = {r["registrationNumber"]: r for r in reviewed["records"]}
    roster = {r["id"]: r for r in projected["members"]}
    if len(pairs) != len(reviewed["records"]):
        raise ValueError("Ambiguous CFB registration review")
    results = []
    for reg, (filed_name, label) in ALIASES.items():
        r = pairs[reg]
        member, seat = r["lrlId"], r["seat"]
        district = seat.removeprefix("house:")
        name = roster[member]["name"]
        if seat != roster[member]["seat"] or not re.fullmatch(r"house:[1-9][0-9]?[AB]", seat) or r["rosterName"] != name:
            raise ValueError("Not the same projected House seat and LRL identity")
        if r["independentEvidence"]["octoberBulk"]["sameCurrentRegistration"] is not True:
            raise ValueError("Prior official attribution not corroborated")
        pdf = directory / f"{reg}.pdf"
        source = v.original(pdf, "https://cfb.mn.gov/rptViewer/Main.php?do=viewPDF&downloadpdf=false&year=25&type=pcc&period=YE&se=0&regnum="+reg+"&amend=0", [1, 2])
        cover, summary = subprocess.check_output(["pdftotext", "-f", "1", "-l", "2", "-layout", str(pdf), "-"], text=True).split("\f")[:2]
        if not (
            v.expr(r"^Registration Number:\s+(\d+)\s*$", cover) == reg
            and v.expr(r"^Candidate Name:\s+([^\n]+)", cover) == filed_name
            and v.expr(r"^Office and District:\s+House of Representatives District (\d+[AB])\s*$", cover) == district
            and v.expr(r"^\s*Period Covered:\s*([^\n]+)", cover) == "01/01/2025 through 12/31/2025"
            and "Principal Campaign Committee" in cover
            and re.search(r"^\s*❏ Amendment\s", cover, re.M)
        ):
            raise ValueError(f"Wrong original year-end report for {reg}")
        received = datetime.strptime(v.expr(r"^\s*Received by the Board\s+([^\n]+)", cover), "%B %d, %Y").date().isoformat()
        if received <= "2025-12-31":
            raise ValueError("Impossible receipt date")
        identity_file = directory / f"lrl-{member}.html"
        identity = v.original(identity_file, f"https://www.lrl.mn.gov/legdb/fulldetail?ID={member}", [])
        body = identity_file.read_text()
        term = body.split("94th Legislative Session (2025-2026)", 1)[1].split("Legislative Session", 1)[0]
        if (f'fulldetail?id={member}"' not in body
            or unescape(v.expr(r'Label_displayname">([^<]+)', body)) != label
            or not re.search(r'Label_body">House<', term)
            or not re.search(r"District:\s*</b>\s*<[^>]+>\s*0*"+district+r"\s*<", term)):
            raise ValueError(f"Exact historical House identity or district not verified for {reg}")

        def row(number, width):
            [line] = re.findall(r"^\s*"+number+r"(?:\s+[^\n]*)$", summary, flags=re.M)
            values = [v.cents(x) for x in re.findall(v.MONEY, line)]
            if len(values) != width:
                raise ValueError(f"Unexpected summary layout for {reg}")
            return values

        receipts, spend = row("10", 3), row("19", 4)
        begin = v.cents(v.expr(r"Beginning cash balance[^\n]*?("+v.MONEY+r")\s*$", summary))
        end = row("20", 1)[0]
        if receipts[2] != sum(receipts[:2]) or spend[3] != sum(spend[:3]) or end != begin + receipts[0] - spend[0]:
            raise ValueError(f"Summary arithmetic mismatch for {reg}")
        results.append(dict(lrlId=member, name=name, houseDistrict=district, filerRegistrationNumber=reg,
            versionKey=f"{reg}:25:pcc:YE:0:0", periodStart="2025-01-01", periodEnd="2025-12-31",
            receivedOn=received, source=source, identity=identity,
            totals=dict(receiptsCents=receipts[2], expendituresAndDisbursementsCents=spend[3],
                endingCashCents=end, loansOutstandingCents=row("21C", 1)[0], unpaidObligationsCents=row("22C", 1)[0])))
    return results


if __name__ == "__main__":
    rows = verify(Path(sys.argv[1]))
    if PROOF.exists() and rows != json.loads(PROOF.read_text())["records"]:
        raise ValueError("Replayed originals differ from the pinned proof receipts")
    print(json.dumps(rows, indent=2))
