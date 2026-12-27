"""Rebuild the gambling hearing subset from official TLO captions and witness HTML."""
import argparse
import datetime as dt
import gzip
import hashlib
import html
import json
import re
import runpy
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data/texas"
OUTPUT = DATA / "gambling-witness-lists-87r-89r-20261225.json"


def parse_witness_html(raw, session, bill, chamber, source_url, sha256, fetched_at):
    if hashlib.sha256(raw).hexdigest() != sha256:
        raise ValueError(f"Source digest mismatch for {source_url}")
    paras = re.findall(r"<p\b[^>]*>(.*?)</p>", raw.decode("cp1252", "replace"), re.I | re.S)
    lines = [line for p in paras if (line := " ".join(html.unescape(re.sub("<[^>]+>", " ", p)).split()))]
    date_index = next(i for i, line in enumerate(lines) if re.match(r"^[A-Za-z]+ \d{1,2}, \d{4}", line))
    if bill not in [s.upper().replace(" ", "") for s in lines[:date_index]]:
        raise ValueError(f"Bill mismatch on {source_url}")
    committee = lines[date_index - 1]
    hearing_date = lines[date_index]
    mode, position = "testified", None
    witnesses = []
    for line in lines[date_index + 1:]:
        # Word exports repeat the title, bill, report and committee at page breaks.
        if (line.isdigit() or line in (committee, hearing_date)
                or line.upper().replace(" ", "") == bill
                or re.fullmatch(r"WITNESS LIST|(?:HOUSE|SENATE) COMMITTEE REPORT", line, re.I)):
            continue
        if re.match(r"Registering,? but not testifying", line, re.I):
            mode, position = "registered_not_testifying", None
            continue
        if re.match(r"Providing written testimony", line, re.I):
            mode, position = "written_testimony", None
            continue
        heading = re.match(r"^(FOR|AGAINST|ON)\s*:\s*(.*)$", line, re.I)
        if heading:
            position = heading[1].upper()
            line = heading[2]
            if not line:
                continue
        if not position:
            raise ValueError(f"Unclassified witness section at {source_url}: {line}")
        # A new entry starts with surname, given name. Wrapped affiliations,
        # locations and parentheticals belong to the preceding entry.
        if re.match(r"^[^(),]+,\s*[^()]+.*\(", line):
            witnesses.append(dict(mode=mode, position=position, entry=line))
        elif witnesses and (witnesses[-1]["mode"], witnesses[-1]["position"]) == (mode, position):
            witnesses[-1]["entry"] += " " + line
        else:
            raise ValueError(f"Unattached witness fragment at {source_url}: {line}")
    if not witnesses:
        raise ValueError(f"Empty witness list at {source_url}")
    for w in witnesses:
        w["organizations"] = [o.strip() for o in re.findall(r"\(([^()]+)\)", w["entry"])
                              if "also providing" not in o.lower() and o.strip().lower() != "self"]
    counts = {key: sum(w["position"] == key for w in witnesses) for key in ("FOR", "AGAINST", "ON")}
    for key, value in (("testified", "testified"), ("registeredNotTestifying", "registered_not_testifying"),
                       ("writtenTestimony", "written_testimony")):
        counts[key] = sum(w["mode"] == value for w in witnesses)
    return dict(key=f"{session}:{bill}:{chamber}", session=session, billIdentifier=bill, chamber=chamber,
                committee=committee, hearingDate=hearing_date, counts=counts, totalWitnesses=len(witnesses),
                sourceUrl=source_url, sourceSha256=sha256, sourceBytes=len(raw), fetchedAtUtc=fetched_at,
                witnesses=witnesses)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache-dir", type=Path, help="Replay retained originals named by session and TLO filename")
    ap.add_argument("--output", type=Path, default=OUTPUT)
    args = ap.parse_args()
    votes = runpy.run_path(str(ROOT / "scripts/collect-texas-stage1-votes.py"))
    verified = votes["KNOWN_GAMBLING_BILLS"]
    catalog = json.loads(gzip.decompress((DATA / "witness-lists-catalog-87r-89r-20261225.json.gz").read_bytes()))
    previous = {r["sourceUrl"]: r for r in json.loads(OUTPUT.read_text())["hearings"]} if OUTPUT.exists() else {}
    records = []
    for row in catalog["records"]:
        session, bill = row["session"], row["billId"].replace(" ", "").upper()
        if (session, bill) not in verified:
            continue
        url = row["tloUrl"]
        if url != f"https://capitol.texas.gov/tlodocs/{session}/witlistbill/html/{row['fileName']}":
            raise ValueError(f"Invalid catalog URL {url}")
        if args.cache_dir:
            raw = (args.cache_dir / (session + row["fileName"])).read_bytes()
            sha = hashlib.sha256(raw).hexdigest()
            fetched = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
        else:
            raw, sha, fetched = votes["fetch_bytes"](url)
        if previous.get(url, {}).get("sourceSha256") == sha:
            fetched = previous[url]["fetchedAtUtc"]
        records.append(parse_witness_html(raw, session, bill, row["hearingChamber"], url, sha, fetched))
    if not records or len({r["key"] for r in records}) != len(records):
        raise ValueError("No caption matches or duplicate hearing keys")
    records.sort(key=lambda r: r["key"])
    bills = sorted({r["session"] + ":" + r["billIdentifier"] for r in records})
    summary = dict(witnessListFilesCollected=len(records), distinctBillsWithHearings=len(bills),
                   totalWitnessEntries=sum(r["totalWitnesses"] for r in records),
                   totalFor=sum(r["counts"]["FOR"] for r in records),
                   totalAgainst=sum(r["counts"]["AGAINST"] for r in records),
                   totalOn=sum(r["counts"]["ON"] for r in records))
    out = dict(schemaVersion="texas-stage1-gambling-witness-lists-v1", jurisdiction="us-tx",
               sessions=["87R", "88R", "89R"], collectedAtUtc=max(r["fetchedAtUtc"] for r in records),
               stage="stage_1_evidence_collection", summary=summary, distinctBills=bills, hearings=records)
    temp = args.output.with_suffix(".json.tmp")
    temp.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n")
    temp.replace(args.output)
    print(summary)


if __name__ == "__main__":
    main()
