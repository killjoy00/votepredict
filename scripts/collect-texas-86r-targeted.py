#!/usr/bin/env python3
"""86R targeted discovery for #1812; bounded, public and keyless."""
import argparse
import ftplib
import importlib.util
import json
import pathlib
import re
from html.parser import HTMLParser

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
    finally:
        (output / "86r-source-indexes.json").write_text(json.dumps(inventories, indent=2, ensure_ascii=False) + "\n")
        collector.write_manifest()

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--output", type=pathlib.Path, required=True)
    args = ap.parse_args()
    discover(args.output)
