#!/usr/bin/env python3
"""Bounded public-only capture of the four existing Blaine original pins.
No secrets, no database, no outreach, no raw source text in logs."""
import hashlib
import json
import pathlib
import re
import subprocess
import sys
import urllib.request
import urllib.parse

PIN_PATH = pathlib.Path("docs/evaluation/source-proof/2027-gambling-blaine-ford-candidate-20261214.json")
HOST = "blainemn.api.civicclerk.com"
MAX_BYTES = 20 * 1024 * 1024
MAX_TOTAL = 21 * 1024 * 1024

class SameHostRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parsed = urllib.parse.urlsplit(newurl)
        if parsed.scheme != "https" or parsed.hostname != HOST or parsed.username or parsed.password or parsed.port:
            raise ValueError("redirect outside exact source host")
        return super().redirect_request(req, fp, code, msg, headers, newurl)

def main():
    pins = json.loads(PIN_PATH.read_text())["originals"]
    if [p["fileId"] for p in pins] != [4437,2727,2693,2752] or sum(p["bytes"] for p in pins) > MAX_TOTAL:
        raise ValueError("unexpected pin inventory")
    dest = pathlib.Path(sys.argv[1])
    dest.mkdir(parents=True,exist_ok=False)
    opener = urllib.request.build_opener(SameHostRedirect())
    reports = []
    for p in pins:
        if p["url"] != f"https://{HOST}/v1/Meetings/GetMeetingFileStream(fileId={p['fileId']},plainText=false)" or not re.fullmatch(r"blaine-\d{8}-(?:minutes|packet)\.pdf",p["name"]) or not re.fullmatch(r"[0-9a-f]{64}",p["sha256"]) or not 0 < p["bytes"] <= MAX_BYTES:
            raise ValueError("unexpected exact source pin")
        req = urllib.request.Request(p["url"],headers={"User-Agent":"VotePredict public document verification/1.0","Accept":"application/pdf","Accept-Encoding":"identity"})
        try:
            with opener.open(req,timeout=45) as response:
                status = response.status
                raw = response.read(p["bytes"]+1)
            if status != 200 or len(raw) != p["bytes"] or hashlib.sha256(raw).hexdigest() != p["sha256"] or not raw.startswith(b"%PDF-") or b"%%EOF" not in raw[-4096:]:
                raise ValueError("source fingerprint mismatch")
            pdf = dest / p["name"]
            pdf.write_bytes(raw)
            for page in p["pages"]:
                prefix=dest / f"{pdf.stem}-page-{page}"
                subprocess.run(["pdftoppm","-f",str(page),"-l",str(page),"-r","125","-png",str(pdf),str(prefix)],check=True,timeout=35,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
                text=subprocess.check_output(["pdftotext","-f",str(page),"-l",str(page),"-layout",str(pdf),"-"],timeout=20)
                (dest / f"{prefix.name}.txt").write_bytes(text)
            reports.append({"id":p["id"],"sha256":p["sha256"],"bytes":p["bytes"],"verified":True,"pages":p["pages"]})
            print(f"Verified exact PDF: {p['id']} {p['sha256']} {p['bytes']} bytes",flush=True)
        except Exception as exc:
            reports.append({"id":p["id"],"verified":False,"error":type(exc).__name__})
            print(f"Source not verified: {p['id']} ({type(exc).__name__})",flush=True)
    report={"originals":reports,"allExact":all(r["verified"] for r in reports),"semanticVerification":False,"productionAdmissionVerified":False}
    (dest/"verification.json").write_text(json.dumps(report,indent=2)+"\n")
    if not report["allExact"]:
        raise SystemExit(1)
if __name__ == "__main__":
    main()
