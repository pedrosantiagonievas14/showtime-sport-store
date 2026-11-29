const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const core=require('../usa-core');
function fixture(){
 const tables={}, now=new Date().toISOString(),row={
   sku:'AB1234-100',name:'Variante prueba',color:'Blanco',sizes:['US 9'],availability:'available',
   currentUsd:67.97,promotion:{code:'EXTRA',percent:25},verifiedAt:now,stockVerifiedAt:now};
 const env=vm.createContext({UsaCore:core,auth_:t=>{if(t!=='staff')throw Error('Acceso');},
   locked_:fn=>fn(),commerceHash_:s=>require('crypto').createHash('sha256').update(s).digest('hex')});
 vm.runInContext(fs.readFileSync(require.resolve('../apps-script/UsaCatalogo.gs'),'utf8'),env);
 Object.assign(env,{usaRows_:name=>tables[name]||[],usaAppend_:(name,rows)=>(tables[name]||=[]).push(...rows),
   usaNikeState_:()=>({products:[]}),usaSnapshot_:()=>({products:[row]})});
 return {env,tables};
}
test('solo admin, historial de dólar y confirmación idempotente con precio y llegada fijos',()=>{
 const {env:e,tables}=fixture(),input={reference:'PED-101',items:[{sku:'AB1234-100',size:'US 9',qty:1}]};
 assert.throws(()=>e.usaAdminSettings('anon',{version:1,dollar:1800,days:35}),/Acceso/);
 const first=e.usaAdminPreviewOrder('staff',input);
 assert.equal(first.order.total,219298);
 const terms={...input,signature:first.signature};
 const confirmed=e.usaAdminConfirmOrder('staff',terms);
 e.usaAdminSettings('staff',{version:1,dollar:1800,days:35});
 assert.equal(e.usaAdminConfirmOrder('staff',terms).estimatedArrival,confirmed.estimatedArrival);
 assert.equal(e.usaAdminConfirmOrder('staff',terms).total,219298);
 const later=e.usaAdminPreviewOrder('staff',{...input,reference:'PED-102'});
 assert.equal(later.order.total,225564);
 assert.notEqual(later.order.estimatedArrival,confirmed.estimatedArrival);
 assert.equal(tables.USA_CONFIG.length,2); assert.equal(tables.USA_CONFIRMADOS.length,1);
 assert.throws(()=>e.usaAdminSettings('staff',{version:1,dollar:1777,days:31}),/cambió/);
 assert.throws(()=>e.usaAdminConfirmOrder('staff',{...input,reference:'PED-102',signature:first.signature}),/cambiaron/);
});
