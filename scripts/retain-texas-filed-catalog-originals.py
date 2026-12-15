#!/usr/bin/env python3
"""One-time public-source archive; no database, private ledger or credential access."""
import argparse
import collections
import hashlib
import json
import pathlib
import zipfile

RUN=49435708871
ARTIFACT=16831245940
PLAN="959075949d66bcc3e3e379e2254c8064ca6aa04d78763482ba7a1a862b2e71c3"
REPORTS=[
 ("87R","HB",4671,"3a5e71a3da8cb15c9169c02f39d907500ca6b6d365a5a75460c46e52d7df0255",4703588),
 ("87R","SB",2256,"d42815b5d070f898f7ef437d1fc4a45227d5e7ca542dfc2fee4f43f8a9306b94",1945618),
 ("88R","HB",5413,"03dad7af07620da5dcb309d47f52f5e40b7f820fef5864212065ecdbc86d1ee0",5534776),
 ("88R","SB",2633,"920cc9ab1e2e417c136107aed0f9e03f4b9169558f2febbaa80a5506d1e929be",2316319),
 ("89R","HB",5644,"bc6a5c3c6c69b2ef85406492dd65808e565550eca8a664b777e7d1da9407f95c",5100483),
 ("89R","SB",3075,"ec9bdc3bd89d9f08fbc4415ca9cdc3e373a804239135838ed5159284ef9ca2c2",2613596),
]
ARCHIVE="Texas 87R-89R Filed Bill Catalog Originals.zip"
def sha(body):return hashlib.sha256(body).hexdigest()
def check(read):
    plan=read("bill-plan.json")
    if sha(plan)!=PLAN:raise ValueError("plan digest")
    rows=json.loads(plan)
    if len(rows)!=23692 or len({(r["session"],r["bill"]) for r in rows})!=23692:
        raise ValueError("exact catalog denominator")
    by=collections.Counter((r["session"],r["chamber"]) for r in rows)
    if by!={(s,c):n for s,c,n,_,_ in REPORTS}:raise ValueError("chamber denominator")
    bodies={"bill-plan.json":plan}
    for s,c,n,h,size in REPORTS:
        name="filed-originals/"+h+".html"
        body=read(name)
        if len(body)!=size or sha(body)!=h:raise ValueError("filed original fingerprint")
        scope=[r for r in rows if (r["session"],r["chamber"])==(s,c)]
        if any(r["filedReportSha256"]!=h or r["bill"]!=c+str(r["number"]) for r in scope):
            raise ValueError("source binding")
        bodies[name]=body
    return bodies
def receipt(bodies):
    return {"schema":"texas-filed-catalog-archive-v1","sourceRun":RUN,"sourceArtifact":ARTIFACT,
            "sourceArtifactSha256":"5545169499bcff4dd3567ebebb10bfdddba8501b6d75507055ef92122ba2505b",
            "catalogPlanSha256":PLAN,"bills":23692,"originalReports":6,
            "members":[{"path":n,"bytes":len(b),"sha256":sha(b)} for n,b in sorted(bodies.items())],
            "scope":"public filed-report metadata only; no member or campaign finance ledger; no outcome or model admission"}
def verify(directory):
    archive=directory/ARCHIVE
    with zipfile.ZipFile(archive) as z:
        expected={"bill-plan.json","manifest.json"}|{"filed-originals/"+h+".html" for _,_,_,h,_ in REPORTS}
        if len(z.namelist())!=8 or set(z.namelist())!=expected or sum(i.file_size for i in z.infolist())>80000000:
            raise ValueError("unexpected archive members")
        if z.testzip() is not None:raise ValueError("CRC failure")
        bodies=check(z.read)
        if json.loads(z.read("manifest.json"))!=receipt(bodies):raise ValueError("archive manifest mismatch")
    digest=sha(archive.read_bytes())
    if (directory/"SHA256SUMS.txt").read_text()!=digest+"  "+ARCHIVE+"\n":
        raise ValueError("outer checksum mismatch")
    print(json.dumps({"verified":True,"archive":ARCHIVE,"sha256":digest,"zipBytes":archive.stat().st_size,
                      "originalBytes":sum(len(x) for x in bodies.values()),"catalogBills":23692,"originalReports":6,"production":False}))
def make(source,directory):
    bodies=check(lambda name:(source/name).read_bytes())
    directory.mkdir(parents=True,exist_ok=False)
    archive=directory/ARCHIVE
    payload=dict(bodies)
    payload["manifest.json"]=(json.dumps(receipt(bodies),indent=2,sort_keys=True)+"\n").encode()
    with zipfile.ZipFile(archive,"x",compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for name,body in sorted(payload.items()):
            i=zipfile.ZipInfo(name,date_time=(2026,12,14,0,0,0))
            i.create_system=3
            i.external_attr=0o100644<<16
            i.compress_type=zipfile.ZIP_DEFLATED
            z.writestr(i,body,compresslevel=9)
    (directory/"SHA256SUMS.txt").write_text(sha(archive.read_bytes())+"  "+ARCHIVE+"\n")
    (directory/"README.md").write_text(
        "# Texas historical filed-bill catalog originals\n\n"
        "Exact verified 87R/88R/89R public filed-report metadata, not full bill text, voting outcomes, "
        "private identity/finance research or forecasting features. The seven bodies (six official HTML "
        "reports and the catalog JSON) are pinned to Actions run 49435708871, artifact 16831245940. "
        "The archive manifest retains their individual byte lengths and SHA-256 values. "
        "Retained on this archive-only branch; no main merge or database write.\n")
    verify(directory)
if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--source",type=pathlib.Path)
    p.add_argument("--directory",type=pathlib.Path,required=True)
    a=p.parse_args()
    if a.source:make(a.source,a.directory)
    else:verify(a.directory)
