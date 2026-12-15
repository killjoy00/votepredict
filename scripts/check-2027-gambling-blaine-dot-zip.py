#!/usr/bin/env python3
"""Keyless exact-byte comparison of a frozen uploaded archive with reviewed PDF pins.

No network, extraction, database, source admission, or changes to the archive.
Do not treat unmatched PDF bytes as equivalent to the independently reviewed PDF.
"""
import hashlib
import json
import pathlib
import sys
import zipfile

SHA = "295efda55b03494a75db9822aa77545403fd8067f11b85f302769e2aa81de6a8"
BYTES = 18570514
MAX_INNER = 64 * 1024 * 1024
MAX_TOTAL = 200 * 1024 * 1024
PINS = pathlib.Path("docs/evaluation/source-proof/2027-gambling-blaine-ford-candidate-20261214.json")
PROOF = pathlib.Path("docs/evaluation/source-proof/2027-gambling-blaine-ford-reviewed-20261214.json")

def verify(path):
    pins = json.loads(PINS.read_text())["originals"]
    proof = json.loads(PROOF.read_text())
    assert len(pins) == 4 and sum(p["bytes"] for p in pins) == 20368020
    assert proof["researchSemanticVerified"] and not proof["productionAdmissionVerified"]
    for p in pins:
        assert sum(x["id"] == p["id"] and x["sha256"] == p["sha256"] and
                   x["bytes"] == p["bytes"] and x["localHashRecomputed"]
                   for x in proof["sourceCapture"]["originals"]) == 1
    assert path.stat().st_size == BYTES
    assert hashlib.sha256(path.read_bytes()).hexdigest() == SHA
    actual = []
    with zipfile.ZipFile(path) as archive:
        entries = [i for i in archive.infolist() if not i.is_dir()]
        assert len(entries) <= 128 and len({i.filename for i in entries}) == len(entries)
        assert sum(i.file_size for i in entries) <= MAX_TOTAL
        for entry in entries:
            assert 0 <= entry.file_size <= MAX_INNER
            assert not entry.flag_bits & 1
            # Never extract archive paths; read bounded bytes directly.
            with archive.open(entry) as stream:
                raw = stream.read(entry.file_size + 1)
            assert len(raw) == entry.file_size
            if raw.startswith(b"%PDF-"):
                assert b"%%EOF" in raw[-4096:]
                actual.append({"sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw)})
    result = []
    for p in pins:
        matches = [x for x in actual if x["sha256"] == p["sha256"] and x["bytes"] == p["bytes"]]
        result.append({"id": p["id"], "expectedSha256": p["sha256"], "expectedBytes": p["bytes"], "exactCopies": len(matches)})
    # A duplicate exact file is reported but not counted twice.
    matched = sum(x["exactCopies"] > 0 for x in result)
    report = {"archiveSha256": SHA, "archiveBytes": BYTES, "archiveEntries": len(entries),
              "pdfEntries": len(actual), "exactReviewedOriginals": matched,
              "expectedReviewedOriginals": len(pins), "pins": result,
              "pdfFingerprints": actual,
              "semanticReviewReusedOnlyForExactMatches": True,
              "originalRetentionVerified": False, "productionAdmissionVerified": False}
    print(json.dumps(report, indent=2))
    if matched != len(pins):
        raise SystemExit(2)

if __name__ == "__main__":
    verify(pathlib.Path(sys.argv[1]))
