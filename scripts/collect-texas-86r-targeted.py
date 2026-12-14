#!/usr/bin/env python3
"""86R targeted discovery for #1812; bounded, public and keyless."""
import argparse
import ftplib
import hashlib
import importlib.util
import json
import pathlib
import re
from html.parser import HTMLParser
from urllib.parse import urlsplit, parse_qs
import unicodedata

spec = importlib.util.spec_from_file_location("foundation", pathlib.Path(__file__).with_name("collect-texas-public-foundation.py"))
foundation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(foundation)

ROLES = ("author", "coauthor", "sponsor", "cosponsor")
BASE = "/bills/86r/reports/"
MEMBERS = "https://www.lrl.texas.gov/legeLeaders/members/partyListSession.cfm?leg=86"

class Links(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links = []
        self.href = None
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.href = dict(attrs).get("href")
            self.parts = []

    def handle_data(self, data):
        if self.href is not None:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self.href is not None:
            self.links.append((self.href, " ".join("".join(self.parts).split())))
            self.href = None
            self.parts = []

def links(data):
    parser = Links()
    parser.feed(data.decode("utf-8-sig", errors="replace"))
    return parser.links


# Frozen provisional full-name matches: 86R session membership (excluding terms
# that start after sine die), 89R stable LRL person ID, and exact 90R candidate name.
# Verified against source originals from artifacts 16819119623 and 16825215071.
# An index label is bound only within the correct historical chamber and uniquely
# identified 86R member; never use a 2027 district as the 2019 identity.
COHORT_TSV = """h4|5823|3695|Keith Bell|Bell, Keith|H
h5|5813|3505|Cole Hefner|Hefner|H
h7|5818|3515|Jay Dean|Dean|H
h8|5825|3580|Cody Harris|Harris|H
h16|5789|2900|Will Metcalf|Metcalf|H
h20|5811|3525|Terry M. Wilson|Wilson|H
h24|5731|2875|Greg Bonnen|Bonnen, Greg|H
h27|5686|2040|Ron Reynolds|Reynolds|H
h31|5552|3045|Ryan Guillen|Guillen|H
h32|158|3365|Todd Hunter|Hunter|H
h35|5735|2485|Oscar Longoria|Longoria|H
h36|5691|2060|Sergio Muñoz, Jr.|Muñoz, Jr.|H
h40|5736|2340|Terry Canales|Canales|H
h42|228|4215|Richard Peña Raymond|Raymond|H
h43|5692|2065|J.M. Lozano|Lozano|H
h45|5828|3710|Erin Zwiener|Zwiener|H
h46|5829|3625|Sheryl Cole|Cole|H
h48|5618|3310|Donna Howard|Howard|H
h54|5832|3585|Brad Buckley|Buckley|H
h66|5775|2995|Matt Shaheen|Shaheen|H
h67|5722|2475|Jeff Leach|Leach|H
h69|5739|2385|James B. Frank|Frank|H
h72|5642|2645|Drew Darby|Darby|H
h75|5742|2410|Mary E. González|González, Mary|H
h78|5660|3850|Joe Moody|Moody|H
h81|5777|3040|Brooks Landgraf|Landgraf|H
h82|109|2610|Tom Craddick|Craddick|H
h83|5778|3055|Dustin Burrows|Burrows|H
h88|5744|2455|Ken King|King, Ken|H
h90|5779|3060|Ramon Romero, Jr.|Romero, Jr.|H
h95|5748|2360|Nicole Collier|Collier|H
h99|176|2945|Charlie Geren|Geren|H
h102|5836|3735|Ana-María Rodríguez Ramos|Ramos|H
h103|5608|2150|Rafael Anchía|Anchia|H
h104|5837|3335|Jessica González|González, Jessica|H
h105|5838|3455|Terry Meza|Meza|H
h106|5839|3655|Jared Patterson|Patterson|H
h108|5782|3075|Morgan Meyer|Meyer|H
h110|5752|2555|Toni Rose|Rose|H
h111|116|2625|Yvonne Davis|Davis, Yvonne|H
h113|5841|3565|Rhetta Andrews Bowers|Bowers|H
h116|205|2835|Trey Martinez Fischer|Martinez Fischer|H
h117|5755|2365|Philip Cortez|Cortez|H
h120|5806|3445|Barbara Gervin-Hawkins|Gervin-Hawkins|H
h123|5790|3110|Diego Bernal|Bernal|H
h130|5812|3535|Tom Oliverson|Oliverson|H
h136|5851|3595|John H. Bucy III|Bucy|H
h137|5759|2865|Gene Wu|Wu|H
h141|243|4630|Senfronia Thompson|Thompson, Senfronia|H
h142|123|2650|Harold V. Dutton, Jr.|Dutton|H
h143|5616|3155|Ana Hernandez|Hernandez|H
h144|5758|2535|Mary Ann Perez|Perez|H
h145|5853|3910|Christina Morales|Morales|H
s1|5544|1135|Bryan Hughes|Hughes|S
s2|5763|1050|Bob Hall|Hall|S
s3|5737|2330|Trent Ashby|Ashby|H
s5|5685|1025|Charles Schwertner|Schwertner|S
s6|5670|1315|Carol Alvarado|Alvarado|S
s7|5764|1055|Paul Bettencourt|Bettencourt|S
s8|5847|1285|Angela Paxton|Paxton|S
s10|192|3470|Phil King|King, Phil|H
s11|5785|3090|Dennis Paul|Paul|H
s12|5630|4090|Tan Parker|Parker|H
s13|5632|1115|Borris L. Miles|Miles|S
s16|5842|1265|Nathan Johnson|Johnson|S
s17|5673|1260|Joan Huffman|Huffman|S
s18|195|1105|Lois W. Kolkhorst|Kolkhorst|S
s19|5651|3025|Roland Gutierrez|Gutierrez|H
s20|179|1250|Juan "Chuy" Hinojosa|Hinojosa|S
s21|43|1700|Judith Zaffirini|Zaffirini|S
s23|45|1625|Royce West|West|S
s24|5822|1195|Pete Flores|Flores|S
s25|5720|1010|Donna Campbell|Campbell|S
s26|210|1110|José Menéndez|Menéndez|S
s28|5705|1045|Charles Perry|Perry|S
s29|5776|3015|César Blanco|Blanco|H"""
PINS = {
    "membership": "59b4fe3776c24559ec1002a43f92f21e421a950d8c220a1c880752af7088e3f6",
    "author": "deeca7c90467141c16bb89057d72479a2908f73d057b9fb70bc1b23a2670aede",
    "coauthor": "00427dc576e68957d38b1325f59aa3ba4069e9dedbb484af9dd50175b0d896bd",
    "sponsor": "8784ab4cdf814c695b2057d3ffe2781077f59bbc7614aa2b32eb0f1caa772028",
    "cosponsor": "d45d680e527b8b73e9a967ace9acf3f360ef11e4ff42ede772c17154e0103c12",
}

def normalize(value):
    return " ".join(re.findall("[a-z0-9]+", unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode().lower()))

def cohort():
    result = []
    for line in COHORT_TSV.splitlines():
        seat, lrl, code, name, label, chamber = line.split("|")
        if not re.fullmatch(r"[hs][1-9]\d{0,2}", seat) or not re.fullmatch(r"\d{4}", code):
            raise ValueError("invalid frozen member scope")
        result.append({"seatKey": "us-tx:90r:" + ("house:" if seat[0] == "h" else "senate:") + seat[1:],
                       "lrlId": int(lrl), "historicalName": name, "historicalChamber": chamber,
                       "filename": "A" + code + ".htm", "label": label + " (" + chamber + "-A" + code + ")"})
    if len(result) != 76 or len({x["lrlId"] for x in result}) != 76 or len({x["filename"] for x in result}) != 76:
        raise ValueError("cohort cardinality or uniqueness failure")
    return result

class ReportText(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
    def handle_data(self, data):
        self.parts.append(data)

def parse_report(data, member, role):
    # Match explicit official bill history links, including resolutions for
    # denominator reconciliation. Filter HB/SB only after validating the count.
    parser = ReportText()
    parser.feed(data.decode("utf-8-sig", errors="replace"))
    plain = " ".join(" ".join(parser.parts).split())
    if not re.search(r"86th Legislature Regular Session", plain, re.I):
        raise ValueError("report lacks exact regular session heading")
    if not re.search(r"\bBills by " + role + r"\b", plain, re.I):
        raise ValueError("unexpected report role heading")
    heading = plain.split("Number of Bills:", 1)[0][:1000]
    historical_label = member["label"].split(" (", 1)[0]
    if normalize(historical_label) not in normalize(heading) and normalize(member["historicalName"]) not in normalize(heading):
        raise ValueError("report member heading not matched")
    count = re.search(r"Number of Bills:\s*([\d,]+)", plain, re.I)
    if not count:
        raise ValueError("report count missing")
    declared = int(count[1].replace(",", ""))
    found = set()
    for href, label in links(data):
        u = urlsplit(href)
        if u.hostname not in ("capitol.texas.gov", "www.capitol.texas.gov", "www.capitol.state.tx.us", "capitol.state.tx.us") or u.path.lower() != "/billlookup/history.aspx":
            continue
        q = parse_qs(u.query)
        if q.get("LegSess", [""])[0].upper() != "86R":
            raise ValueError("cross-session bill link")
        ident = q.get("Bill", [""])[0].upper()
        m = re.fullmatch(r"(HB|SB|HJR|SJR|HCR|SCR|HR|SR)0*(\d+)", ident)
        if not m or normalize(label).replace(" ", "") != (m[1] + str(int(m[2]))).lower():
            raise ValueError("bill link/label mismatch")
        found.add(m[1] + str(int(m[2])))
    if len(found) != declared:
        raise ValueError(f"report count {declared} versus unique linked measures {len(found)}")
    bills = sorted(x for x in found if re.fullmatch(r"(HB|SB)\d+", x))
    expected_chamber = member["historicalChamber"]
    if role in ("sponsor", "cosponsor"):
        expected_chamber = "S" if expected_chamber == "H" else "H"
    if any(not x.startswith(expected_chamber) for x in bills):
        raise ValueError("role/chamber mismatch")
    return declared, bills

def membership_content_sha(data):
    # Two independently retained originals differed only in HTML script nonces
    # and the injected trailing Cloudflare challenge script. Never ignore actual
    # legislative text, member links, dates or other HTML content.
    pattern = rb'<script nonce="[A-Za-z0-9+/=]+">\(function\(\)\{function c\(\)\{var b=a\.contentDocument.*?window\.__CF\$cv\$params=.*?</script>(?=</body>)'
    data, scripts = re.subn(pattern, b'', data, flags=re.S)
    if scripts > 1:
        raise ValueError("unexpected dynamic script count")
    data = re.sub(rb'( nonce=")[A-Za-z0-9+/=]+(")', rb'\1[NONCE]\2', data)
    return hashlib.sha256(data).hexdigest()


def collect_reports(collector, inventories):
    members = cohort()
    # Fail closed if source evidence has changed since this cohort was reviewed.
    for key, sha in PINS.items():
        if key not in inventories:
            raise ValueError("reviewed 86R source unavailable: " + key)
        receipt = inventories[key]["receipt"]
        if key == "membership":
            # Keep every raw receipt; separately verify the stable content pin.
            body = (collector.output / receipt["path"]).read_bytes()
            if membership_content_sha(body) != "d7035a0541a139a0f224678dd67c33b6e4dd1c902cc468fb76854cfbd57c2873":
                raise ValueError("reviewed 86R membership content changed")
        elif receipt["sha256"] != sha:
            raise ValueError("reviewed 86R source changed: " + key)
    id_names = {(int(re.search(r"\d+$", url)[0]), name) for url, name in inventories["membership"]["links"]}
    for member in members:
        if (member["lrlId"], member["historicalName"]) not in id_names:
            raise ValueError("historical person ID mismatch")
        for role in ROLES:
            if (member["filename"], member["label"]) not in {tuple(x) for x in inventories[role]["links"]}:
                raise ValueError("report index binding mismatch")
    statuses = []
    edges = []
    for role in ROLES:
        ftp = None
        try:
            for member in members:
                label = role + "-" + member["filename"]
                status = {"lrlId": member["lrlId"], "role": role, "file": member["filename"], "status": "unresolved"}
                statuses.append(status)
                try:
                    if ftp is None:
                        ftp = ftplib.FTP(foundation.FTP_HOST, timeout=15)
                        ftp.login()
                    receipt, path = collector.ftp_file(ftp, label, BASE + role + "/" + member["filename"],
                                                       2 * foundation.MIB, ".html")
                    status["sourceSha256"] = receipt["sha256"]
                    count, bills = parse_report(path.read_bytes(), member, role)
                    status.update({"status": "report_parsed_review_only", "allMeasures": count, "hbSb": len(bills)})
                    for bill in bills:
                        edges.append({"bill": bill, "role": role, "lrlId": member["lrlId"],
                                      "seatKey": member["seatKey"], "sourceSha256": receipt["sha256"]})
                except Exception as exc:
                    status["reason"] = str(exc)[:300]
                    collector.fail(label, exc)
                    if ftp is not None:
                        ftp.close()
                        ftp = None
        finally:
            if ftp is not None:
                ftp.close()
    union = sorted({x["bill"] for x in edges}, key=lambda x: (x[:2], int(x[2:])))
    report = {"status": "provisional_review_only", "scope": "86R HB/SB, exact-name provisional 90R cohort only",
              "priorFoundationArtifact": 16819119623, "priorIndexArtifact": 16825215071,
              "remainingSeatsUnreviewed": 105, "members": members, "reports": statuses, "edges": edges,
              "billUnion": union}
    (collector.output / "86r-targeted-report-review.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps({"members": len(members), "reports": len(statuses), "parsed": sum(x["status"] == "report_parsed_review_only" for x in statuses),
                      "uniqueBills": len(union), "edges": len(edges), "holds": sum(x["status"] == "unresolved" for x in statuses)}))

def discover(output):
    collector = foundation.Collector(output)
    inventories = {}
    try:
        receipt, path = collector.http("86r-lrl-membership", MEMBERS)
        members = [(url, name) for url, name in links(path.read_bytes())
                   if re.fullmatch(r"memberDisplay\.cfm\?memberID=\s*\d+", url, re.I)]
        inventories["membership"] = {"receipt": receipt, "links": members}
        print(json.dumps({"membership": len(members), "examples": members[:12]}))
        for role in ROLES:
            try:
                with ftplib.FTP(foundation.FTP_HOST, timeout=15) as ftp:
                    ftp.login()
                    receipt, path = collector.ftp_file(ftp, "86r-" + role + "-index",
                                                       BASE + role + "/index.htm", 2 * foundation.MIB, ".html")
                entries = links(path.read_bytes())
                inventories[role] = {"receipt": receipt, "links": entries}
                print(json.dumps({"role": role, "links": len(entries), "examples": entries[:12]}))
            except Exception as exc:
                collector.fail(role, exc)
        collect_reports(collector, inventories)
    finally:
        (output / "86r-source-indexes.json").write_text(json.dumps(inventories, indent=2, ensure_ascii=False) + "\n")
        collector.write_manifest()

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--output", type=pathlib.Path, required=True)
    args = ap.parse_args()
    discover(args.output)
