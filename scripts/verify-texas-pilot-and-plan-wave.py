#!/usr/bin/env python3
"""Verify the exact pilot and create nonoverlapping, bounded full-universe work units."""
import argparse
import collections
import hashlib
import importlib.util
import json
import pathlib
import re

spec = importlib.util.spec_from_file_location("collector", pathlib.Path(__file__).with_name("collect-texas-historical-bills.py"))
collector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(collector)

PILOT_SHA = "49848c806aa8f767f7b7779019a657f6e9467533"
PILOT_RUN = 49435708871
BATCH_SIZE = 100
PILOT_SIZE = 25
FIRST_WAVE_SHARDS_PER_CHAMBER = 4

def sha(data):
    return hashlib.sha256(data).hexdigest()

def verify(prior, plan_dir, pilot_dir, output):
    raw = (plan_dir / "bill-plan.json").read_bytes()
    reconciliation = json.loads((plan_dir / "reconciliation.json").read_text())
    if sha(raw) != reconciliation["planSha256"] or reconciliation["allBills"] != 23692:
        raise ValueError("plan fingerprint mismatch")
    # Independently reconstruct the plan from the original six filed reports.
    collector.reconcile(prior, output / "reconstructed")
    if raw != (output / "reconstructed" / "bill-plan.json").read_bytes():
        raise ValueError("reconstructed filed universe differs")
    plan = json.loads(raw)
    by_shard = {(session, chamber): [row for row in plan if (row["session"], row["chamber"]) == (session, chamber)]
                for session, chamber in collector.COUNTS}
    if any(len(by_shard[key]) != expected for key, expected in collector.COUNTS.items()):
        raise ValueError("incorrect shard denominator")
    total = collections.Counter()
    holds = []
    all_keys = set()
    for (session, chamber), rows in by_shard.items():
        directory = pilot_dir / f"texas-bill-batch-{session}-{chamber}-0000-{PILOT_SHA}"
        manifest = json.loads((directory / "manifest.json").read_text())
        summary = manifest["summary"]
        if (manifest["planSha256"] != sha(raw) or summary["session"] != session or
                summary["chamber"] != chamber or summary["offset"] != 0 or summary["targetBills"] != 25):
            raise ValueError("pilot scope mismatch")
        receipt_by_url = {}
        for receipt in manifest["receipts"]:
            p = receipt["path"]
            if not re.fullmatch(r"originals/[a-f0-9]{64}\.(xml|html|pdf)", p):
                raise ValueError("unexpected receipt path")
            data = (directory / p).read_bytes()
            if sha(data) != receipt["sha256"] or len(data) != receipt["bytes"] or receipt["sourceUrl"] in receipt_by_url:
                raise ValueError("pilot source receipt mismatch")
            receipt_by_url[receipt["sourceUrl"]] = receipt
        if [b["bill"] for b in manifest["bills"]] != [r["bill"] for r in rows[:25]]:
            raise ValueError("pilot exact bill list mismatch")
        for b, row in zip(manifest["bills"], rows[:25]):
            key = (session, b["bill"])
            if key in all_keys or b["session"] != session or b["filedReportSha256"] != row["filedReportSha256"]:
                raise ValueError("duplicate or wrong pilot key")
            all_keys.add(key)
            total["targetBills"] += 1
            if b["status"] != "history_parsed_review_only":
                holds.append({"session": session, "bill": b["bill"], "type": "history", "reason": b.get("reason")})
                continue
            h = receipt_by_url[row["historySourceUrl"]]
            if h["sha256"] != b["historySha256"]:
                raise ValueError("pilot history receipt mismatch")
            replay = collector.history((directory / h["path"]).read_bytes(), row)
            if replay["actions"] != b["actions"]:
                raise ValueError("pilot history replay action mismatch")
            total["histories"] += 1
            total["actionRows"] += len(b["actions"])
            complete = True
            if len(replay["versions"]) != len(b["versions"]):
                raise ValueError("pilot version pointer count mismatch")
            for expected_version, v in zip(replay["versions"], b["versions"]):
                if any(v.get(k) != expected_version[k] for k in expected_version):
                    raise ValueError("pilot version source pointer mismatch")
                total["versions"] += 1
                if v["status"].endswith("_retained_review_only"):
                    attempts = [a for a in v["attempts"] if a["status"] == v["status"]]
                    if len(attempts) != 1 or receipt_by_url[attempts[0]["url"]]["sha256"] != attempts[0]["sha256"]:
                        raise ValueError("pilot retained version has no matching receipt")
                    total["retainedVersions"] += 1
                else:
                    complete = False
                    holds.append({"session": session, "bill": b["bill"], "type": "version", "description": v["versionDescription"], "attempts": v["attempts"]})
            total["completeTextBills"] += int(complete)
    if len(all_keys) != 150 or total["histories"] < 140 or total["retainedVersions"] * 100 < total["versions"] * 95:
        raise ValueError("pilot quality below scale-up threshold")
    shards = []
    first = []
    for (session, chamber), rows in by_shard.items():
        for offset in range(PILOT_SIZE, len(rows), BATCH_SIZE):
            unit = {"session": session, "chamber": chamber, "offset": offset, "limit": min(BATCH_SIZE, len(rows)-offset)}
            shards.append(unit)
            if offset < PILOT_SIZE + FIRST_WAVE_SHARDS_PER_CHAMBER * BATCH_SIZE:
                first.append(unit)
    if sum(s["limit"] for s in shards) != 23542 or len(first) != 24 or sum(s["limit"] for s in first) != 2400:
        raise ValueError("nonoverlapping full plan invariant failed")
    collector.dump(output / "pilot-verification.json", {"pilotRun": PILOT_RUN, "planSha256": sha(raw), "counts": dict(total), "holds": holds})
    collector.dump(output / "remaining-shards.json", {"billPlanSha256": sha(raw), "allRemaining": shards, "firstWave": first, "pilotHolds": holds})
    print(json.dumps({"pilot": dict(total), "pilotHolds": len(holds), "remainingShards": len(shards), "firstWaveBills": 2400}))
    matrix = json.dumps({"include": first}, separators=(",", ":"))
    if len(matrix) > 10000:
        raise ValueError("oversized matrix")
    return matrix

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    for flag in ("prior", "plan", "pilot", "output"):
        ap.add_argument("--" + flag, required=True, type=pathlib.Path)
    ap.add_argument("--github-output", type=pathlib.Path, required=True)
    args = ap.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    matrix = verify(args.prior, args.plan, args.pilot, args.output)
    with args.github_output.open("a", encoding="utf-8") as out:
        out.write("matrix=" + matrix + "\n")
