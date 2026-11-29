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

    def test_html_and_pagination_can_be_different_versions(self):
        import json
        stem='/discover/product_wall/v1/marketplace/US/language/en/shop?anchor='
        def group(sku):
            return {'products':[{'productCode':sku}]}
        def meta(total,nxt,prev):
            return {'totalResources':total,'totalPages':2,'next':nxt,'prev':prev}
        first={'initialState':{'localization':{'country':'US','currency':'USD'},'Wall':{
            'productGroupings':[group('HTML-001')],'pageData':meta(3,stem+'1','')}}}
        html='<script id="__NEXT_DATA__">'+json.dumps({'props':{'pageProps':first}})+'</script>'
        def fetch(url):
            if url==nike.WALL: return html,'2026-11-29T10:00:00Z'
            second=url.endswith('1')
            info=meta(2,'' if second else stem+'1',stem+'0' if second else '')
            body={'marketplace':'US','language':'en','pages':info,'productGroupings':[group('SKU-00'+('2' if second else '1'))]}
            return json.dumps(body),'2026-11-29T10:00:00Z'
        rows,pages,issues=nike.listing(fetch)
        self.assertEqual(set(rows),{'SKU-001','SKU-002'})
        self.assertEqual(pages,2)
        self.assertEqual(issues,[])
