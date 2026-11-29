const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../usa-core.js');
const at = '2026-11-29T14:00:00.000Z';
const row = {sku:'AB1234-001', currentUsd:67.97, originalUsd:99, verifiedAt:at,
  promotion:{code:'EXTRA', percent:25, startsAt:at, endsAt:'2026-11-29T15:00:00Z'}};
test('precio publicado, redondeo en USD, tasas sobre la misma base, dólar global', () => {
  assert.deepEqual(U.quote(row,U.defaults,at),{ars:219298,effectiveUsd:50.98});
  assert.deepEqual(U.quote(row,{dollar:1800},at),{ars:225564,effectiveUsd:50.98});
  assert.equal(U.quote({...row,currentUsd:1.34},U.defaults,at).effectiveUsd,1.01);
});
test('cupón vencido, no iniciado, excluido y verificación vencida', () => {
  for (const promotion of [null,{...row.promotion,endsAt:at},{...row.promotion,startsAt:'2026-12-01T10:00:00Z'}])
    assert.equal(U.quote({...row,promotion},U.defaults,at).effectiveUsd,67.97);
  assert.equal(U.quote(row,U.defaults,'2026-11-30T14:00:00Z').ars,null);
  for (const value of [null,0,-1,NaN,'67.97']) assert.equal(U.quote({...row,currentUsd:value},U.defaults,at).ars,null);
});
test('calendario argentino, medianoche, año bisiesto y plazo configurable', () => {
  assert.equal(U.arrival(U.defaults,'2026-12-02T02:59:59Z').iso,'2026-12-31');
  assert.equal(U.arrival(U.defaults,'2026-12-02T03:00:00Z').iso,'2027-01-01');
  assert.deepEqual(U.arrival({days:1},'2028-02-28T15:00Z'),{iso:'2028-02-29',label:'29 de febrero',days:1});
});
test('se conserva la última verificación por SKU y por tipo de dato',()=>{
  const newer={...row,currentUsd:80,stockVerifiedAt:null,availability:'unknown',sizes:[]};
  const older={...row,verifiedAt:'2026-11-28T20:00Z',stockVerifiedAt:at,availability:'available',sizes:['US 10']};
  const [merged,other]=U.mergeProducts([older,{...older,sku:'AB1234-002'}],[newer]);
  assert.equal(merged.currentUsd,80);assert.deepEqual(merged.sizes,['US 10']);
  assert.equal(other.currentUsd,67.97);assert.equal(merged.stockVerifiedAt,at);
});
