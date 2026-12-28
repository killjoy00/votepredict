"""Replay pinned chamber publications, exact bytes, posted bounds and House tallies.

Run with an optional directory of unmodified originals. Cached files are named
by the first 16 hex digits of SHA256(URL), plus a .json sibling containing
'url' and 'lm' (the official Last-Modified header in ISO format). A URL digest
is only a cache key. Absent entries are fetched from the public journal sites.
"""
import datetime as dt
from email.utils import parsedate_to_datetime
import hashlib
import html
import json
from pathlib import Path
import re
import sys
import urllib.request
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]


def get(url):
    key = hashlib.sha256(url.encode()).hexdigest()[:16]
    if not url.startswith(('https://www.house.mn.gov/cco/journals/', 'https://www.senate.mn/journals/')):
        raise ValueError(url)
    if len(sys.argv) > 1 and (Path(sys.argv[1]) / key).exists():
        meta = json.loads((Path(sys.argv[1]) / (key + '.json')).read_text())
        if meta['url'] != url:
            raise ValueError('Cache identity conflict')
        return (Path(sys.argv[1]) / key).read_bytes(), dt.datetime.fromisoformat(meta['lm'])
    with urllib.request.urlopen(url, timeout=60) as response:
        return response.read(), parsedate_to_datetime(response.headers['Last-Modified'])


def extract(raw):
    text = raw.decode('utf8', errors='ignore')
    text = re.sub(r'<a\s+name\s*=\s*["\']?(\d+)["\']?\s*>', r' [PAGE=\1] ', text, flags=re.I)
    text = re.sub(r'\s+', ' ', html.unescape(re.sub('<[^>]*>', '', text)))
    page = None
    result = set()
    for token in re.finditer(r'\[PAGE=(\d+)\]|(\d+) yeas? and (\d+) nays?', text, re.I):
        if token.group(1):
            page = token.group(1)
        elif page is not None:
            result.add(':'.join((page, token.group(2), token.group(3))))
    return sorted(result)


def verify(d):
    day = dt.date.fromisoformat(d['day'])
    next_day = dt.date.fromisoformat(d['nextObservedDay'])
    raw, modified = get(d['url'])
    if hashlib.sha256(raw).hexdigest() != d['sha'] or modified != dt.datetime.fromisoformat(d['modifiedAt']):
        raise ValueError('Original or revision changed')
    if not day < next_day or not day <= modified.date() <= dt.datetime.fromisoformat(d['observedAt']).date():
        raise ValueError('Invalid journal dates')
    if d['chamber'] == 'house':
        if extract(raw) != d['rolls'] or '/J' + day.strftime('%m%d') not in d['url']:
            raise ValueError('House roll mismatch')
    elif not raw.startswith(b'%PDF-') or not d['url'].split('/')[-1].startswith(day.strftime('%Y%m%d')):
        raise ValueError('Senate journal mismatch')
    bound = dt.datetime.combine(next_day + dt.timedelta(days=1), dt.time(), ZoneInfo('America/Chicago'))
    if max(bound, modified) != dt.datetime.fromisoformat(d['publicBy']):
        raise ValueError('Incorrect public availability')


if __name__ == '__main__':
    data = json.loads((ROOT / 'data/evidence/mn-daily-journal-availability.json').read_text())
    docs = data['documents']
    dates = {(d['chamber'], d['day']): d['url'] for d in docs + data['witnessDays']}
    if len(dates) != len(docs) + len(data['witnessDays']):
        raise ValueError('Repeated chamber/day')
    for witness in data['witnessDays']:
        if hashlib.sha256(get(witness['url'])[0]).hexdigest() != witness['sha']:
            raise ValueError('Subsequent journal changed')
    for d in docs:
        if dates.get((d['chamber'], d['nextObservedDay'])) != d['nextJournal']:
            raise ValueError('Missing subsequent sitting')
        verify(d)
    print(len(docs), 'public journal receipts verified')
