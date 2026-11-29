import importlib.util
import pathlib
import unittest
from urllib.error import URLError

spec = importlib.util.spec_from_file_location('nike_sync', pathlib.Path(__file__).resolve().parents[1]/'scripts'/'nike_sync.py')
nike = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nike)

class SyncTests(unittest.TestCase):
    def test_failure_keeps_previous_success_and_records(self):
        old = {'lastSuccessAt':'2026-10-01T10:00:00Z','products':[{'sku':'ABC123-001','availability':'available'}]}
        def fail(url):
            raise URLError('network offline')
        result = nike.refresh(old, fail)
        self.assertFalse(result['complete'])
        self.assertEqual(old['lastSuccessAt'], result['lastSuccessAt'])
        self.assertEqual(old['products'], result['products'])

    def test_coupon_applies_only_to_color_and_before_end(self):
        start,end='2026-11-28T00:00:00Z','2026-11-30T00:00:00Z'
        row={'prices':{'currency':'USD','currentPrice':67.97,'initialPrice':90},
             'promotions':{'visibilities':[{'title':'Extra 25% off w/ code CYBER','visibilityStartDate':start,'visibilityEndDate':end}]}}
        self.assertEqual(nike.prices(row,{},start)[2]['percent'],25)
        self.assertIsNone(nike.prices(row,{},end)[2])
        self.assertIsNone(nike.prices({**row,'featuredAttributes':['PROMOS_EXCLUDED']},{},start)[2])
        self.assertIsNone(nike.prices(row,{'prices':{'currency':'USD','currentPrice':80}},start)[1])
