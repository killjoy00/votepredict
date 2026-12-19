#!/usr/bin/env python3
"""Replay exact Senate passage placement, roll and result from official layout PDFs."""
from datetime import datetime
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import sys

Q = re.compile(r"The question was taken on the (?:final passage|passage|repassage) of (?:the bill|[HS]\.\s*F\.\s*No\.\s*\d+)(?:, as amended(?: by the Conference Committee)?)?\.")
PLACE = re.compile(r"([HS])\.\s*F\.\s*No\.\s*(\d+) was read the third time(?:(?:, as amended(?: by the (?:Conference Committee|House))?,)|(?:,))? and placed on its (?:final passage|repassage)\.$")
TALLY = re.compile(r"The roll was called, and there were yeas (\d+) and nays (\d+), as follows:")
PLAIN_PASSAGE = "So the bill passed and its title was agreed to."
OUTCOME = re.compile(r"(?:" + re.escape(PLAIN_PASSAGE) + r"|"
                     r"So the bill(?:, as amended(?: by the Conference Committee)?,)? was (?:passed|repassed) and its title was agreed to\.)")
ODD = re.compile(r"^(\d+)(?:ST|ND|RD|TH) DAY\]\s+([A-Z]+, [A-Z]+ \d+, \d{4})\s+(\d+)$")
EVEN = re.compile(r"^(\d+)\s+JOURNAL OF THE SENATE\s+\[(\d+)(?:ST|ND|RD|TH) DAY$")
PROOF = Path(__file__).resolve().parent.parent / "data/evidence/mn-senate-journal-passage-batch-20261217.json"


def norm(s):
    return " ".join(s.replace("\u200b", "").split())


def digest(rows):
    return sha256(json.dumps(sorted(rows), separators=(",",":"), ensure_ascii=False).encode()).hexdigest()


def parse(layout, day, legislative_day, *, amendment=False):
    lines = []
    for pdf_page, page in enumerate(layout.replace("\u200b", "").split("\f"), 1):
        clean = [s for s in page.splitlines() if s.strip()]
        if not clean:
            continue
        odd, even = ODD.fullmatch(norm(clean[0])), EVEN.fullmatch(norm(clean[0]))
        if odd and int(odd[1]) == legislative_day and odd[2] == datetime.fromisoformat(day).strftime("%A, %B %d, %Y").replace(" 0", " ").upper():
            printed = int(odd[3])
        elif even and int(even[2]) == legislative_day:
            printed = int(even[1])
        else:
            # A detached insert or damaged page cannot provide any part of a ballot.
            lines.append(("<<PAGE BREAK UNPROVED>>", pdf_page, 0))
            continue
        lines.extend((l.strip(), pdf_page, printed) for l in clean[1:])

    def at(n):
        return norm(lines[n][0]) if n < len(lines) else "<<EOF>>"

    def read_side(cursor, count, category):
        heading = "Those who voted in the " + category + " were:"
        if count == 0 and at(cursor) != heading:
            return [], [], cursor
        if at(cursor) != heading:
            raise ValueError("missing exact heading")
        cursor += 1
        names = []
        while len(names) < count:
            row = lines[cursor]
            if re.match(r"^(?:Pursuant|Those who|So |So,|<<)", norm(row[0])):
                raise ValueError("named count does not match before next paragraph")
            if not re.fullmatch("[A-Za-zÀ-ſ .’'–-]+", row[0]):
                raise ValueError("unexpected name row character")
            names.extend(norm(n) for n in re.split(r"\s{2,}", row[0]) if n.strip())
            cursor += 1
        if len(names) != count or len(set(names)) != count:
            raise ValueError("unexpected named count or duplicate")
        proxy_actors = []
        while at(cursor).startswith("Pursuant to Rule 40,"):
            statement = at(cursor)
            cursor += 1
            while not statement.endswith("."):
                statement += " " + at(cursor)
                cursor += 1
                if len(statement) > 1000 or "<<EOF>>" in statement:
                    raise ValueError("proxy paragraph not bounded")
            m = re.fullmatch(r"Pursuant to Rule 40, Senator (.+?) cast the (affirmative|negative) vote on behalf of the following Senators?: (.+)\.", statement)
            if not m or m[2] != category:
                raise ValueError("unbound proxy attribution")
            proxy_actors.append(m[1])
            for label in re.split(r",\s*(?:and\s+)?|\s+and\s+",m[3]):
                if label not in names:
                    raise ValueError("unbound proxy recipient")
        return names, proxy_actors, cursor

    if amendment:
        out=[]
        for i,(_,pdf,printed) in enumerate(lines):
            question=at(i)
            end=i
            if question.startswith('The question was taken on the adoption of the ') and not question.endswith('.') and lines[i+1][2]:
                question+=' '+at(i+1)
                end+=1
            q=re.fullmatch(r'The question was taken on the adoption of the ([A-Z][A-Za-z’.-]*(?: [A-Z][A-Za-z’.-]*)?) amendment\.',question)
            child=re.fullmatch(r'The question was taken on the adoption of the ([A-Z][A-Za-z’.-]*) amendment to the ((?:(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) )?[A-Z][A-Za-z’.-]* amendment)\.',question)
            if not printed or not(q or child): continue
            # Nearest direct assignment, with no intervening question, motion, vote result, or unproved page.
            for j in range(i-1,max(-1,i-66),-1):
                start=at(j)
                if start.startswith(('The question','The motion','<<','So the')): break
                if not start.startswith('Senator ') or ' moved ' not in start: continue
                span=' '.join(at(x) for x in range(j,min(i,j+3)))
                label=child[1] if child else q[1]
                parent='the '+re.escape(child[2])+' to ' if child else ''
                anchor=re.match(r'Senator '+re.escape(label)+r' moved to amend '+parent+r'([HS])\.\s*F\.\s*No\. (\d+)(?:, as amended pursuant to Rule 45, adopted by the Senate [A-Z][a-z]+ \d+, \d{4},)? as follows:',span)
                if not anchor: break
                match=TALLY.fullmatch(at(end+1))
                if not match: break
                y,n=map(int,match.groups())
                try:
                    yes,ya,p=read_side(end+2,y,'affirmative')
                    no,na,p=read_side(p,n,'negative')
                    if not set(ya+na)<=set(yes+no) or set(yes)&set(no) or not(1<=y+n<=67): break
                    result=at(p)
                    subject='amendment to the amendment' if child else 'amendment'
                    outcomes={'The motion prevailed. So the '+subject+' was adopted.':True,'The motion did not prevail. So the '+subject+' was not adopted.':False,'The motion prevailed.':True,'The motion did not prevail.':False}
                    if result not in outcomes: break
                    pages=lines[j:p+1]
                    if any(not pp for _,_,pp in pages) or any(pp-pg!=printed-pdf for _,pg,pp in pages): break
                    out.append(dict(identifier=anchor[1]+'F'+anchor[2],anchor=anchor[0],motion_text=question,yea_count=y,nay_count=n,passed=outcomes[result],
                          question_page=pdf,question_printed=printed,anchor_page=lines[j][1],anchor_printed=lines[j][2],
                          result_page=lines[p][1],result_printed=lines[p][2],result=result,
                          digest=digest([[s,'yea'] for s in yes]+[[s,'nay'] for s in no])))
                except (IndexError,ValueError): pass
                break
        return out

    out = []
    for i, (_, pdf_page, printed) in enumerate(lines):
        question = at(i)
        if not printed or not Q.fullmatch(question):
            continue
        placement = PLACE.search(" ".join(at(x) for x in range(max(0,i-3),i)))
        if not placement:
            continue
        bill = placement[1]+"F"+placement[2]
        explicit = re.search(r"of ([HS])\.\s*F\.\s*No\.\s*(\d+)",question)
        if explicit and bill != explicit[1]+"F"+explicit[2]:
            continue
        tally = TALLY.fullmatch(at(i+1))
        if not tally:
            continue
        y,n=map(int,tally.groups())
        try:
            yeas,yea_actors,cursor=read_side(i+2,y,"affirmative")
            nays,nay_actors,cursor=read_side(cursor,n,"negative")
            # A proxy carrier can personally vote on either side. Recipients remain side-bound.
            if not set(yea_actors+nay_actors).issubset(set(yeas+nays)):
                raise ValueError("proxy carrier not present in the named roll")
            result=at(cursor)
            outcome=OUTCOME.fullmatch(result)
            if not outcome:
                result += " "+at(cursor+1)
                outcome=OUTCOME.fullmatch(result)
            assert outcome and 1 <= y+n <= 67 and not set(yeas)&set(nays)
            if result == PLAIN_PASSAGE and ("repassage" in question or ", as amended" in question):
                raise ValueError("plain passage result does not identify an amended or repassage action")
            assert lines[cursor][1]-pdf_page<=2
        except (AssertionError, IndexError, ValueError):
            continue
        names=[[x,"yea"] for x in yeas]+[[x,"nay"] for x in nays]
        out.append(dict(billIdentifier=bill,question=question,yeaCount=y,nayCount=n,printedPages=list(dict.fromkeys((printed,lines[cursor][2]))),
                        pdfPages=list(range(pdf_page,lines[cursor][1]+1)),outcome=result,printedBallotSha256=digest(names),names=names))
    return out


def sources(directory):
    for day,url in (line.split() for line in (directory/"targets.txt").read_text().splitlines()):
        path=directory/(day+".pdf")
        body=path.read_bytes()
        assert re.fullmatch(r"https://www\.mnsenate\.gov/journals/\d{4}-\d{4}/"+day.replace("-","")+r"\d{2,3}\.pdf",url)
        assert body.startswith(b"%PDF-")
        layout=subprocess.check_output(["pdftotext","-layout",str(path),"-"],text=True)
        yield day,dict(url=url,sha256=sha256(body).hexdigest(),bytes=len(body)),parse(layout,day,int(url.split("/")[-1][8:-4]))


def build(directory):
    records,holds=[],[]
    for day,original,parsed in sources(directory):
        old=json.loads((directory/("db-"+day+".json")).read_text())
        for r in old:
            choices=r["ballot"] or []
            identifiers=[row[2] for row in choices]
            paper_names=[[n,c] for n,c,_ in choices]
            candidates=[e for e in parsed if e["billIdentifier"]==r["identifier"] and e["question"]==r["motion_text"] and
                        e["yeaCount"]==r["yea_count"] and e["nayCount"]==r["nay_count"] and
                        e["printedBallotSha256"]==digest(paper_names)]
            if (len(candidates)!=1 or r["passed"] is not True or len(choices)!=r["yea_count"]+r["nay_count"] or
                len(set(identifiers))!=len(choices) or not all(isinstance(k,str) and re.fullmatch(r"lrl:[1-9][0-9]*",k) for k in identifiers)):
                holds.append(dict(day=day,bill=r["identifier"],eventId=r["id"],reason="original_question_tally_named_roll_identity_or_outcome_not_unique"))
                continue
            e={k:v for k,v in candidates[0].items() if k!="names"}
            records.append(dict(**e,eventId=r["id"],day=day,session=r["session"],legacyUrl=r["source_url"],
                                source=original,stableBallotSha256=digest([[k,c] for n,c,k in choices])))
    # The same official printed roll can never promote two legacy events.
    keys=[(r["source"]["url"],r["billIdentifier"],tuple(r["printedPages"]),r["printedBallotSha256"]) for r in records]
    for i in reversed(range(len(records))):
        if keys.count(keys[i])!=1:
            hold=records.pop(i)
            holds.append(dict(day=hold["day"],bill=hold["billIdentifier"],eventId=hold["eventId"],reason="duplicate_legacy_event_for_same_official_roll"))
    return records,holds


if __name__ == "__main__":
    directory=Path(sys.argv[1])
    if len(sys.argv)>2 and sys.argv[2]=="--build-from-readonly":
        records,holds=build(directory)
        print(json.dumps(dict(records=records,holds=holds),indent=2))
    else:
        proof=json.loads((Path(sys.argv[2]) if len(sys.argv)>2 else PROOF).read_text())
        parsed={day:(source,events) for day,source,events in sources(directory)}
        for r in proof["records"]:
            source,events=parsed[r["day"]]
            assert source==r["source"]
            relevant=["billIdentifier","question","yeaCount","nayCount","printedPages","pdfPages","outcome","printedBallotSha256"]
            matches=[e for e in events if all(r[k]==e[k] for k in relevant)]
            assert len(matches)==1
        print(json.dumps({"verifiedEvents":len(proof["records"]),"sourceHolds":len(proof["holds"])}))
