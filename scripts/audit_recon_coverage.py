#!/usr/bin/env python3
"""Inventory the shipped water registry and its supporting configuration, offline.

Run python3 scripts/audit_recon_coverage.py [--root REPO] [--format json|md].
Output goes to stdout. Missing required exports fail the audit. No network or writes.
"""
import argparse
import csv
import json
import math
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

SCOPE = ("Only records in waters.json and marine_areas.geojson are counted as waters. "
         "Runs use embedded records plus exact unit matches from runs.json. "
         "Sources count distinct run URLs, without checking their contents. "
         "A river record may represent a creek. Points and simplified polygons are for reference. "
         "Area links come from the GeoJSON, regs and emergency from marine_areas.csv. "
         "An area page or configured rule link cannot establish an opening. "
         "Buoys and gauges indicate configuration only. No freshness or access is inferred. "
         "Places and hotspot groups use exact marine_area tags only. "
         "Zero means absent from these inputs. It does not establish absence in the field.")


def link(value):
    try:
        url = urlsplit(value or '')
        return value if url.scheme in ('http', 'https') and url.hostname else None
    except ValueError:
        return None


def geometry(w):
    lat, lon = w.get('lat'), w.get('lon')
    if not all(type(n) in (int, float) and math.isfinite(n) for n in (lat, lon)):
        return 'missing'
    if not (-90 <= lat <= 90 and -180 <= lon <= 180) or (lat == lon == 0):
        return 'invalid'
    meta = w.get('coords') or {}
    if meta.get('point') == 'stream mouth' and 'GNIS' in meta.get('source', ''):
        return 'GNIS mouth only'
    return 'lake reference point' if meta.get('point') == 'lake point' else 'other point'


def audit(root):
    def static(file):
        return json.loads((root / 'site/data' / file).read_text(encoding='utf-8'))

    def config(file):
        with (root / 'data' / file).open(newline='', encoding='utf-8-sig') as f:
            return list(csv.DictReader(f))

    waters, marine, runs = static('waters.json'), static('marine_areas.geojson'), static('runs.json')
    places = Counter(f['properties'].get('marine_area') for f in static('places.geojson')['features'])
    spots = Counter(s.get('marine_area') for s in static('hotspots.json')['spots'])
    buoys, gauges = config('lake_buoys.csv'), config('river_gauges.csv')
    policy = {a['area_id']: a for a in config('marine_areas.csv')}
    records = {}

    def add(key, ident, name, kind, shape, source, embedded, links):
        if key in records:
            raise ValueError(f'Duplicate registry ID {key}')
        matches = [r for r in runs['runs'] if key in r['units']]
        timing = []
        for r in embedded + matches:
            months = sorted({m for m in (p.get('m') for p in r.get('months', [])) if type(m) is int and 1 <= m <= 12})
            refs = sorted({s['url'] for s in r.get('sources', []) if link(s.get('url'))})
            timing.append(dict(id=r['id'], months=months, parity=r.get('year_parity'), urls=refs))
        area = key.startswith('ma:')
        records[key] = dict(unit=key, id=ident, name=name, type=kind, geometry=shape,
                            geometry_url=link(source), embedded_runs=len(embedded), runs=timing,
                            timed_records=sum(bool(t['months']) for t in timing),
                            run_sources=len({url for t in timing for url in t['urls']}),
                            rule_links={k: v for k, v in links.items() if link(v)},
                            buoy_ids=[b['buoy'] for b in buoys if not area and b['water_id'] == ident],
                            gauge_ids=[g['site_id'] for g in gauges if not area and g['water_id'] == ident],
                            places=places[ident] if area else None, hotspots=spots[ident] if area else None)

    for w in waters['waters']:
        url = w.get('rules_url')
        tag = 'general' if url and url.rstrip('/') == 'https://wdfw.wa.gov/fishing/regulations' else 'other'
        add('water:' + w['id'], w['id'], w['name'], w['type'], geometry(w),
            (w.get('coords') or {}).get('url'), w['runs'], {tag: url})
    for f in marine['features']:
        p, g = f['properties'], f.get('geometry') or {}
        area = str(p['area'])
        shape = 'missing'
        if g.get('type') in ('Polygon', 'MultiPolygon') and g.get('coordinates'):
            shape = 'simplified polygon' if marine.get('simplified') else 'polygon'
        row = policy.get(area, {})
        add('ma:' + area, area, p['name'], 'marine', shape, marine.get('source_url'), [],
            {'area': p.get('wdfw_url'), 'regs': row.get('regs_url'), 'emergency': row.get('emergency_rules_url')})
    if not waters['waters'] or not marine['features']:
        raise ValueError('Empty water registry or marine area export')
    all_rows = list(records.values())
    extra = {u for r in runs['runs'] for u in r['units']} - records.keys()
    unmatched = {'runs': sorted(extra),
                 'sensors': sorted({r['water_id'] for r in buoys + gauges if 'water:' + r['water_id'] not in records}),
                 'places': sum(n for area, n in places.items() if 'ma:' + str(area) not in records),
                 'hotspots': sum(n for area, n in spots.items() if 'ma:' + str(area) not in records)}
    summary = dict(total=len(records), types=Counter(r['type'] for r in all_rows),
                   geometry=Counter(r['geometry'] for r in all_rows),
                   with_buoy=sum(bool(r['buoy_ids']) for r in all_rows),
                   with_gauge=sum(bool(r['gauge_ids']) for r in all_rows),
                   no_geometry=[r['unit'] for r in all_rows if r['geometry'] in ('missing', 'invalid')],
                   area_page_only=[r['unit'] for r in all_rows if set(r['rule_links']) == {'area'}],
                   no_timing=[r['unit'] for r in all_rows if not r['timed_records']],
                   no_source_runs=sorted({t['id'] for r in all_rows for t in r['runs'] if not t['urls']}))
    as_of = dict(waters=waters.get('generated_utc'), marine_areas=marine.get('generated_utc'), runs=runs.get('updated'))
    return dict(scope=SCOPE, exports=as_of, summary=summary, unmatched=unmatched, records=all_rows)


def markdown(report):
    s, u = report['summary'], report['unmatched']
    yield '# SalishTides water coverage\n'
    yield f"{s['total']} registry entries · {s['with_buoy']} with buoy configuration · {s['with_gauge']} with gauge configuration.\n"
    yield ' · '.join(f"{tag} ({n})" for tag, n in s['geometry'].items()) + '\n'
    yield 'Export dates · ' + ' · '.join(f"{k} {v or 'unknown'}" for k, v in report['exports'].items()) + '\n'
    yield SCOPE + '\n'
    yield f"Unmatched or untagged records include {u['places']} places and {u['hotspots']} hotspot groups.\n"
    for label, ids in [('Unmatched run units', u['runs']), ('Unmatched sensor IDs', u['sensors']),
                       ('Missing or invalid location', s['no_geometry']), ('Area page only', s['area_page_only']),
                       ('Missing timing', s['no_timing']), ('Runs without source URLs', s['no_source_runs'])]:
        if ids:
            yield f"- {label} · {', '.join(ids)}"
    yield '\n| Unit | Name | Type | Geometry | Timed / records | Sources | Rule links | Buoy or gauge | Places / groups |'
    yield '|---|---|---|---|---:|---:|---|---|---:|'
    for r in report['records']:
        regional = '—' if r['places'] is None else f"{r['places']} / {r['hotspots']}"
        cells = [r['unit'], r['name'], r['type'], r['geometry'], f"{r['timed_records']} / {len(r['runs'])}",
                 str(r['run_sources']), ', '.join(r['rule_links']), ', '.join(r['buoy_ids'] + r['gauge_ids']), regional]
        yield '| ' + ' | '.join((v or '—').replace('|', '\\|').replace('\n', ' ') for v in cells) + ' |'


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    cli.add_argument('--format', choices=('json', 'md'), default='md')
    args = cli.parse_args()
    try:
        result = audit(args.root)
    except (OSError, KeyError, TypeError, ValueError, csv.Error) as exc:
        cli.error(f'Cannot complete water audit ({exc})')
    print(json.dumps(result, indent=2, ensure_ascii=False) if args.format == 'json' else '\n'.join(markdown(result)))
