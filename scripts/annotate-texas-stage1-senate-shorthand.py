#!/usr/bin/env python3
"""
Texas Stage 1 Gap #4: Explicitly tag Texas Senate shorthand dissent-only roll calls
(`dissentOnlyPrinted: true`) in data/texas/votes/{87r,88r,89r}-senate-votes.json.gz
and update manifest-87r-89r-20261225.json with exact effectiveTallyVerificationRate.

Zero-fabrication rule preserved:
  When the Texas Senate Journal prints "Yeas 29, Nays 1" and prints ONLY the 1 Nay name,
  we NEVER synthesize the 29 unprinted Yea names; we mark `dissentOnlyPrinted: true` so
  downstream Stage 2/3 consumers distinguish official Senate shorthand from parser errors.
"""

from __future__ import annotations

import gzip
import hashlib
import json
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
VOTES_DIR = REPO_ROOT / "data" / "texas" / "votes"
MANIFEST_PATH = VOTES_DIR / "manifest-87r-89r-20261225.json"


def main() -> int:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    total_dissent_only = 0
    total_effective_verified = 0
    total_named = 0

    for shard in manifest["shards"]:
        shard_path = REPO_ROOT / shard["shardFile"]
        with gzip.open(shard_path, "rt", encoding="utf-8") as f:
            data = json.load(f)

        dissent_only = 0
        strict_verified = 0
        named = 0

        for v in data["votes"]:
            is_named = bool(v.get("namedVotesPrinted"))
            if is_named:
                named += 1
            if v.get("tallyVerified"):
                strict_verified += 1
                v["dissentOnlyPrinted"] = False
            elif (
                shard["chamber"] == "senate"
                and is_named
                and len(v.get("yeas") or []) == 0
                and (v.get("printedYeas") or 0) > 0
                and len(v.get("nays") or []) == (v.get("printedNays") or 0)
                and len(v.get("presentNotVoting") or []) == (v.get("printedPresentNotVoting") or 0)
            ):
                v["dissentOnlyPrinted"] = True
                dissent_only += 1
            else:
                v["dissentOnlyPrinted"] = False

        raw_json = (json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8")
        with gzip.open(shard_path, "wb", compresslevel=9) as gz:
            gz.write(raw_json)
        new_sha = hashlib.sha256(shard_path.read_bytes()).hexdigest()

        eff_verified = strict_verified + dissent_only
        shard["shardSha256"] = new_sha
        shard["compressedBytes"] = shard_path.stat().st_size
        shard["dissentOnlyPrintedRolls"] = dissent_only
        shard["effectiveTallyVerifiedRollCalls"] = eff_verified
        shard["effectiveTallyVerificationRate"] = round(eff_verified / named, 6) if named else 1.0

        total_dissent_only += dissent_only
        total_effective_verified += eff_verified
        total_named += named
        print(
            f"  {shard['session']} {shard['chamber']:6s}: named={named:4d} "
            f"strict={strict_verified:4d} dissentOnly={dissent_only:3d} "
            f"effectiveRate={shard['effectiveTallyVerificationRate']:.6f}"
        )

    manifest["totals"]["dissentOnlyPrintedRolls"] = total_dissent_only
    manifest["totals"]["effectiveTallyVerifiedRollCalls"] = total_effective_verified
    manifest["totals"]["effectiveTallyVerificationRate"] = round(
        total_effective_verified / total_named, 6
    ) if total_named else 1.0

    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(
        f"Updated {MANIFEST_PATH.relative_to(REPO_ROOT)}: "
        f"dissentOnlyPrintedRolls={total_dissent_only}, "
        f"effectiveTallyVerificationRate={manifest['totals']['effectiveTallyVerificationRate']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
