#!/usr/bin/env python3
"""Keyless staging of the exact previously reviewed Blaine archive.
No network or database access. The resulting stage is NOT an archive approval.
Never extract archive-provided paths; write only fixed candidate-pinned filenames.
"""
import hashlib
import json
import pathlib
import tempfile
import zipfile
import sys

ROOT = pathlib.Path("docs/evaluation/source-proof")
CANDIDATE = "2027-gambling-blaine-ford-candidate-20261214.json"
REVIEW = "2027-gambling-blaine-ford-reviewed-20261214.json"
CANDIDATE_BLOB = "ac2b22ead1f329eedb21b8106689969aa4f5dc26"
REVIEW_BLOB = "0b7a515aefc8743bcf7aecbc2987f0645b13efd5"
ZIP_BLOB = "b348cd0c55f30e093dfc1e2b55002b3024bba5b5"
ZIP_SHA = "295efda55b03494a75db9822aa77545403fd8067f11b85f302769e2aa81de6a8"
ZIP_BYTES = 18570514
TOTAL = 20368020
MAX_TOTAL = 32 * 1024 * 1024

def require(ok, error):
    if not ok:
        raise ValueError(error)

def git_blob(raw):
    return hashlib.sha1(b"blob " + str(len(raw)).encode("ascii") + b"\0" + raw).hexdigest()

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def read_pinned_json(name, blob):
    raw = (ROOT / name).read_bytes()
    require(git_blob(raw) == blob, "review manifest blob drift")
    return json.loads(raw)

def stage(archive_path, dest):
    candidate = read_pinned_json(CANDIDATE, CANDIDATE_BLOB)
    review = read_pinned_json(REVIEW, REVIEW_BLOB)
    pins = candidate["originals"]
    require(candidate["member"]["lrlId"] == "15691" and candidate["member"]["seat"] == "senate:32" and review["member"] == candidate["member"], "member scope")
    require(review["candidateBlob"] == CANDIDATE_BLOB and review["researchSemanticVerified"] is True and review["productionAdmissionVerified"] is False, "review scope")
    require(len(pins) == 4 and sum(p["bytes"] for p in pins) == TOTAL and len({p["sha256"] for p in pins}) == 4 and len({p["name"] for p in pins}) == 4, "original inventory")
    for p in pins:
        require(p["name"] == pathlib.Path(p["name"]).name and p["name"].endswith(".pdf"), "fixed filename")
        require(p["url"] == f"https://blainemn.api.civicclerk.com/v1/Meetings/GetMeetingFileStream(fileId={p['fileId']},plainText=false)", "source scope")
        require(sum(x["id"] == p["id"] and x["sha256"] == p["sha256"] and x["bytes"] == p["bytes"] and x["localHashRecomputed"] is True for x in review["sourceCapture"]["originals"]) == 1, "review pin")
    require(archive_path.is_file() and archive_path.stat().st_size == ZIP_BYTES, "ZIP length")
    raw_zip = archive_path.read_bytes()
    require(sha(raw_zip) == ZIP_SHA and git_blob(raw_zip) == ZIP_BLOB, "ZIP fingerprint")
    require(not dest.exists() and dest.parent.is_dir(), "stage destination must be new")
    by_digest = {p["sha256"]: p for p in pins}
    bodies = {}
    with zipfile.ZipFile(archive_path) as archive:
        files = [i for i in archive.infolist() if not i.is_dir()]
        require(len(files) == 5 and len({i.filename for i in files}) == 5, "archive inventory")
        require(sum(i.file_size for i in files) <= MAX_TOTAL, "decompression budget")
        for i in files:
            require(0 <= i.file_size <= MAX_TOTAL and not (i.flag_bits & 1), "entry limits")
            with archive.open(i) as f:
                body = f.read(i.file_size + 1)
            require(len(body) == i.file_size, "entry length")
            if not body.startswith(b"%PDF-"):
                continue
            digest = sha(body)
            p = by_digest.get(digest)
            require(p is not None and len(body) == p["bytes"] and digest not in bodies and b"%%EOF" in body[-4096:], "unexpected/duplicate PDF")
            bodies[digest] = body
    require(set(bodies) == set(by_digest) and sum(map(len, bodies.values())) == TOTAL, "incomplete originals")
    manifest = {
        "schema": "2027-gambling-blaine-keyless-staging-v1",
        "issue": 1696,
        "member": candidate["member"],
        "sourceCandidateBlob": CANDIDATE_BLOB,
        "sourceReviewBlob": REVIEW_BLOB,
        "archiveCommit": "31fb33f1a12d16f71e1e92f123587b8278826011",
        "archiveBlob": ZIP_BLOB,
        "archiveSha256": ZIP_SHA,
        "sourceCapture": {"run": 49448484209, "artifact": 16837321743, "artifactCreatedAt": "2026-12-15T02:39:37Z", "observedAt": None, "observationPrecision": "artifact creation timestamp only"},
        "originals": [{**p, "contentType": "application/pdf"} for p in pins],
        "totalBytes": TOTAL,
        "originalRetentionVerified": False,
        "productionAdmissionVerified": False,
        "servingEligible": False,
        "canonicalWriteAllowed": False,
        "modelWeight": 0
    }
    with tempfile.TemporaryDirectory(prefix=".blaine-stage-", dir=dest.parent) as temp:
        staged = pathlib.Path(temp) / "files"
        staged.mkdir()
        for p in pins:
            (staged / p["name"]).write_bytes(bodies[p["sha256"]])
        (staged / "capture-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        require(not dest.exists(), "destination changed")
        staged.rename(dest)
    print(json.dumps({"status": "verified_keyless_stage", "originals": len(pins), "totalBytes": TOTAL, "archiveSha256": ZIP_SHA, "originalRetentionVerified": False, "productionAdmissionVerified": False}))

if __name__ == "__main__":
    require(len(sys.argv) == 3, "expected ZIP and new staging directory")
    stage(pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]))
