"""Publish a small date index. A calendar entry alone can never certify a trip."""
import datetime as dt
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'site/data/finder.json'


def build():
    rows, ids = [], set()
    for path in sorted((ROOT / 'data/rules').glob('*.json')):
        data = json.loads(path.read_text(encoding='utf8'))
        for source in data if isinstance(data, list) else data['rows']:
            if (source['jurisdiction'] != 'WA' or source['id'] in ids
                    or source['status'] not in ('open', 'closed')
                    or dt.date.fromisoformat(source['start']) > dt.date.fromisoformat(source['end'])):
                raise ValueError(f'Inconsistent schedule in {path.name}')
            ids.add(source['id'])
            keys = ('id', 'unit', 'species', 'start', 'end', 'weekdays', 'status',
                    'start_time', 'end_time', 'checked_on', 'source_url', 'place_type')
            rows.append({k: source[k] for k in keys if source.get(k) is not None})
    # No inferred review, no emergency override by keyword, no approval by omission.
    evidence = ROOT / 'data/finder_checks.json'
    checks = json.loads(evidence.read_text(encoding='utf8')) if evidence.exists() else []
    if not rows or not isinstance(checks, list):
        raise ValueError('Missing schedule or invalid evidence')
    return {'schema': 1, 'rules': rows, 'checks': checks}


if __name__ == '__main__':
    # Only the site/ tree is published. Validate the offline index before copying.
    places = (ROOT / 'data/wa_places_index.json').read_bytes()
    if len(places) >= 4096 or json.loads(places).get('v') != 1:
        raise ValueError('Invalid or oversized WA lookup')
    OUT.with_name('wa_places_index.json').write_bytes(places)
    output = build()
    OUT.write_text(json.dumps(output, ensure_ascii=False, separators=(',', ':')) + '\n',
                   encoding='utf8')
    print(len(output['rules']), 'calendar entries,', len(output['checks']), 'reviewed trips')
