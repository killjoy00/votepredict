#!/usr/bin/env python3
"""
Collect live HTTP SHA-256 receipts for all official Minnesota government source
URLs cited in `data/evidence/gambling-curated-v1.json` and
`data/evidence/legislator-context-v1.json` without mutating either curated
manifest's existing schema.

Output:
  data/evidence/mn-curated-source-receipts-20261225.json
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import hashlib
import json
import ssl
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = REPO_ROOT / "data" / "evidence" / "mn-curated-source-receipts-20261225.json"
USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"


def fetch_receipt(url: str, timeout: int = 20) -> dict[str, object]:
    ctx = ssl.create_default_context()
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
        raw = resp.read()
        return {
            "sourceUrl": url,
            "finalUrl": resp.geturl(),
            "status": resp.status,
            "contentType": resp.headers.get("Content-Type"),
            "bytes": len(raw),
            "sha256": hashlib.sha256(raw).hexdigest(),
        }


def main() -> int:
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    urls: set[str] = set()
    for rel in ("data/evidence/gambling-curated-v1.json", "data/evidence/legislator-context-v1.json"):
        data = json.loads((REPO_ROOT / rel).read_text(encoding="utf-8"))
        for rec in data["records"]:
            urls.add(rec["source"]["sourceUrl"])

    receipts: dict[str, dict[str, object]] = {}
    failures: list[dict[str, str]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        futs = {ex.submit(fetch_receipt, u): u for u in sorted(urls)}
        for fut in concurrent.futures.as_completed(futs):
            u = futs[fut]
            try:
                rec = fut.result()
                rec["capturedAtUtc"] = fetched_at
                receipts[u] = rec
            except Exception as err:
                failures.append({"sourceUrl": u, "error": str(err)})

    payload = {
        "schemaVersion": "mn-curated-source-receipts-v1",
        "jurisdiction": "us-mn",
        "collectedAtUtc": fetched_at,
        "totalUrls": len(urls),
        "verifiedCount": len(receipts),
        "failedCount": len(failures),
        "receiptsByUrl": dict(sorted(receipts.items())),
        "failures": sorted(failures, key=lambda x: x["sourceUrl"]),
    }
    OUT_PATH.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {OUT_PATH}: {len(receipts)}/{len(urls)} verified, {len(failures)} failed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
