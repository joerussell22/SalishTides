"""Offline contracts. Run python3 scripts/test_audit_recon_coverage.py."""
import json
import tempfile
import unittest
from pathlib import Path

if __package__:
    from .audit_recon_coverage import audit, markdown
else:
    from audit_recon_coverage import audit, markdown


class CoverageTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.site = self.root / 'site/data'
        self.site.mkdir(parents=True)
        self.cfg = self.root / 'data'
        self.cfg.mkdir()
        (self.cfg / 'lake_buoys.csv').write_text('water_id,buoy\nsmall,North\n')
        (self.cfg / 'river_gauges.csv').write_text('water_id,site_id\ncreek,001\nunknown,002\n')
        (self.cfg / 'marine_areas.csv').write_text('area_id,regs_url,emergency_rules_url\n2,https://example.org/r,\n')
        self.inland = [dict(id='small', name='Small | Pond', type='lake', lat=None, lon=None, runs=[]),
                       dict(id='creek', name='Creek', type='river', lat=47, lon=-122, runs=[],
                            coords={'point': 'stream mouth', 'source': 'USGS GNIS'})]
        self.put('waters.json', waters=self.inland)
        self.put('marine_areas.geojson', simplified=True, features=[
            dict(properties=dict(area=a, name='Area ' + a, wdfw_url='https://wdfw.wa.gov/'),
                 geometry=dict(type='Polygon', coordinates=[[[0, 0], [1, 0], [1, 1], [0, 0]]])) for a in ('2', '2-1')])
        self.put('runs.json', runs=[
            dict(id='fish', units=['ma:2-1', 'ma:2/inlet'], months=[dict(m=8), dict(m=14)], sources=[]),
            dict(id='trout', units=['water:small'], months=[], sources=[dict(url='https://example.org/')])])
        self.put('places.geojson', features=[dict(properties={'marine_area': '2-1'}), dict(properties={})])
        self.put('hotspots.json', spots=[dict(marine_area='2')])

    def put(self, name, **data):
        (self.site / name).write_text(json.dumps(data), encoding='utf-8')

    def test_preserve_subareas_and_never_infer_parent_runs(self):
        data = audit(self.root)
        _, _, coast, bay = data['records']
        self.assertEqual((coast['timed_records'], coast['hotspots'], coast['places']), (0, 1, 0))
        self.assertEqual(bay['runs'][0]['months'], [8])
        self.assertEqual(data['summary']['no_source_runs'], ['fish'])
        self.assertEqual(data['summary']['area_page_only'], ['ma:2-1'])
        self.assertEqual(data['unmatched'], dict(places=1, hotspots=0, runs=['ma:2/inlet'], sensors=['unknown']))

    def test_sensors_do_not_establish_geometry_or_access(self):
        data = audit(self.root)
        lake, river = data['records'][:2]
        self.assertEqual((lake['buoy_ids'], lake['geometry'], lake['timed_records']), (['North'], 'missing', 0))
        self.assertEqual((river['gauge_ids'], river['geometry']), (['001'], 'GNIS mouth only'))
        self.assertIn(r'Small \| Pond', '\n'.join(markdown(data)))

    def test_duplicate_water_rejected(self):
        self.put('waters.json', waters=self.inland * 2)
        with self.assertRaisesRegex(ValueError, 'Duplicate'):
            audit(self.root)

    def test_missing_export_is_not_zero_coverage(self):
        (self.site / 'runs.json').unlink()
        with self.assertRaises(FileNotFoundError):
            audit(self.root)


if __name__ == '__main__':
    unittest.main()
