"""Replay public CFB snapshots without retaining donor or vendor identities.

Pass a directory containing YYYYMMDDHHMMSS.csv files, named by UTC capture.
Missing files are read from the exact archived URLs and checked before use.
No later version may be applied to these snapshots.
"""
import csv
import datetime as dt
import hashlib
import io
import json
from decimal import Decimal
from pathlib import Path
import sys
import urllib.request
from email.utils import parsedate_to_datetime

ROOT = Path(__file__).resolve().parents[1]
IDS = {str(c['registrationNumber']) for c in json.loads(
    (ROOT / 'data/cfb-2025-2026-snapshot.json').read_text())['candidates']}
SOURCES = [
    ('contributions', '20220606102411', '2113865252', 'd106497ce096ac15f28505cc8762ef905e81c56f76adf282594b82c82b4a0054',
     'Recipient reg num', 'Receipt date'),
    ('contributions', '20230612002907', '2113865252', 'ba09b4ee46f2564368c069936020e9e2d66c5478613f5b45460b72c1bec4247e',
     'Recipient reg num', 'Receipt date'),
    ('expenditures', '20250220182006', '1315784544', 'b1a9b3f4788f8e3576fb53e64da02e30d8f26b054bd8fd8b86320e6ca99995ee',
     'Committee reg num', 'Date'),
    ('independentExpenditures', '20230612043206', '617535497', '03aaa6009fa5f7643da22d8100cb00e1453d618b64dfc416d19926d4653b1691',
     'Affected Cmte Reg Num', 'Date'),
]


def summarize(kind, timestamp, download, sha, reg_col, date_col):
    archive = (f'https://web.archive.org/web/{timestamp}id_/https://cfb.mn.gov/'
               f'reports-and-data/self-help/data-downloads/campaign-finance/?download=-{download}')
    observed = dt.datetime.strptime(timestamp, '%Y%m%d%H%M%S').replace(tzinfo=dt.timezone.utc)
    path = Path(sys.argv[1]) / (timestamp + '.csv')
    if path.exists():
        raw = path.read_bytes()
    else:
        with urllib.request.urlopen(archive, timeout=150) as response:
            if parsedate_to_datetime(response.headers['memento-datetime']) != observed:
                raise ValueError('Archive date changed')
            raw = response.read()
    if hashlib.sha256(raw).hexdigest() != sha or not raw.endswith(b'\n'):
        raise ValueError('Incomplete or changed CFB source')
    rows = {}
    for r in csv.DictReader(io.StringIO(raw.decode('latin1'))):
        reg, year = r[reg_col], r['Year']
        if reg not in IDS or not ('2021' <= year < str(observed.year)):
            continue
        if kind == 'expenditures' and r['Type'].replace(' ', '') != 'CampaignExpenditure':
            continue
        if kind == 'independentExpenditures' and r['Type'] != 'Independent Expenditure':
            continue
        day = dt.datetime.strptime(r[date_col], '%Y-%m-%d' if '-' in r[date_col] else '%m/%d/%Y').date().isoformat()
        if day >= observed.date().isoformat():
            raise ValueError('Future transaction')
        amount = Decimal(r['Amount']) * 100
        if int(amount) != amount:
            raise ValueError('Fractional cent')
        key = (reg, year)
        row = rows.setdefault(key, {'registrationNumber': reg, 'year': int(year), 'count': 0, 'cents': 0, 'through': day})
        row['count'] += 1
        row['cents'] += int(amount)
        row['through'] = max(day, row['through'])
    return {'kind': kind, 'url': archive, 'sha256': sha, 'bytes': len(raw),
            'publicBy': observed.isoformat().replace('+00:00', 'Z'),
            'rows': [rows[key] for key in sorted(rows)]}


if __name__ == '__main__':
    snapshots = [summarize(*args) for args in SOURCES]
    (ROOT / 'data/evidence/mn-cfb-public-snapshots.json').write_text(
        json.dumps(snapshots, indent=2) + '\n')
