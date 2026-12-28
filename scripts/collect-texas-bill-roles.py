"""Rebuild the role supplement from the pinned TLO XML ZIPs (research tree f5c1b647).

Run with the extracted research/source-archives directory as the sole argument.
Only use bytes whose actual digest matches the published bill index. The report
is a distinct source for records without XML. Do not backdate those rows.
"""
import gzip
import hashlib
import json
import re
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta
from pathlib import Path
from zipfile import ZipFile
from zoneinfo import ZoneInfo

DATA = Path(__file__).resolve().parents[1] / 'data/texas'
bindings = json.loads((DATA / 'bill-role-bindings.json').read_text())['aliases']
with gzip.open(DATA / 'bill-histories-index-86r-89r-20261225.json.gz') as stream:
    indexed = {b['session'] + b['billCode']: b for b in json.load(stream)['bills'] if b.get('xmlSha256')}


def ids(b, role, names):
    chamber = b['chamber'] if role == 'authors' else ('house' if b['chamber'] == 'senate' else 'senate')
    return [bindings[f"{b['session']}:{chamber}:{n}"] for n in names if n != 'et al.']


out = {}
for path in sorted(Path(sys.argv[1]).rglob('*.zip')):
    with ZipFile(path) as archive:
        for name in archive.namelist():
            if not name.lower().endswith('.xml'):
                continue
            raw = archive.read(name)
            root = ET.fromstring(raw)
            if root.tag != 'billhistory':
                continue
            key = re.sub(r'[() ]', '', root.attrib['bill'])
            b = indexed.get(key)
            if not b or hashlib.sha256(raw).hexdigest() != b['xmlSha256']:
                continue
            roles = {role: [n.strip() for n in (root.findtext(role) or '').split('|') if n.strip()]
                     for role in ('authors', 'sponsors', 'coauthors', 'cosponsors')}
            updated = datetime.strptime(root.attrib['lastUpdate'], '%m/%d/%Y %I:%M:%S %p')
            after = datetime.combine(updated.date() + timedelta(days=1), datetime.min.time(),
                                     ZoneInfo('America/Chicago'))
            item = {'usableAfter': after.astimezone(ZoneInfo('UTC')).isoformat()}
            # A later filed report can have a different caption. Use only the
            # version present in these exact bytes when filtering by topic.
            caption = ' '.join((root.findtext('caption') or '').split())
            if caption != ' '.join((b.get('caption') or '').split()):
                item['caption'] = caption
            for role, names in roles.items():
                if role in ('authors', 'sponsors') and ids(b, role, names) == ids(b, role, b[role]):
                    continue
                if names or b.get(role):
                    item[role] = names
            out[key] = item
if out.keys() != indexed.keys():
    raise ValueError(f'Incomplete XML archive, missing {len(indexed.keys() - out.keys())} originals')
raw = json.dumps(out, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()
(DATA / 'bill-role-supplement.json.gz').write_bytes(gzip.compress(raw, mtime=0))
print(len(out), 'verified XML bill histories')
