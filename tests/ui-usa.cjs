// Browser integration check. Run with Playwright and Chromium installed.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..');
const now=new Date('2026-11-29T02:50:00Z');
const product={sku:'TESTAA-100',name:'KD Prueba',color:'Blanco',line:'KD',category:'Adultos',subtitle:'',images:[],
  url:'https://www.nike.com/t/test/TESTAA-100',currentUsd:67.97,originalUsd:100,
  verifiedAt:now.toISOString(),stockVerifiedAt:now.toISOString(),sizes:['US M 8 / W 9.5','US M 9 / W 10.5'],availability:'available',
  promotion:{code:'TEST',percent:25,endsAt:'2026-11-29T03:05:00Z'}};
let settings={dollar:1750,days:30,version:'v1'},manual=[],offline=false;
const shoes=[{ID:'local-1',Nombre:'KD Prueba',Marca:'Nike',Talle:'8 US',Categoria:'stock',SKU:product.sku,Precio_Original:150000,Stock:1,Visible:true},
  {ID:'old-9',Nombre:'Modelo anterior',Categoria:'pedido',SKU:product.sku,Precio_Original:200000,Talle:'44',Visible:true}];
const second={...product,sku:'TESTBB-002',name:'Otro par',category:'Niños',currentUsd:90,promotion:null,color:'Negro'};
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'America/Los_Angeles'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.clock.install({time:now});
  await page.addInitScript(()=>window.SHOWTIME_TEST_API='https://store.test/api');
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname==='raw.githubusercontent.com' && url.pathname.endsWith('usa-settings.json'))return route.fulfill({json:{source:'apps-script'}});
   if(url.origin!=='https://store.test')return route.abort();
   if(url.pathname==='/api'){
    const action=url.searchParams.get('action');
    if(action==='usa'&&offline)return route.abort();
    const body=action==='usa'?{ok:true,settings,products:manual}:action==='catalog'?{schemaVersion:3,LOCAL:[],ZAPATILLAS:shoes,CONFECCION:[],BANNER:[],GALERIA:[]}:{};
    return route.fulfill({json:body});
   }
   if(url.pathname==='/data/nike-usa.json')return route.fulfill({json:{products:[product,second],complete:true,lastSuccessAt:now.toISOString()}});
   const file=path.join(root,url.pathname==='/'?'index.html':url.pathname);
   return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.abort();
  });
  await page.goto('https://store.test/?vista=zapas&seccion=pedido');
  const cards=page.locator('#gridZapas .shoe-card');
  const prices=()=>cards.locator('.product-price').allTextContents();
  await page.waitForFunction(()=>document.querySelector('#gridZapas')?.textContent.includes('$219.298'));
  assert.deepEqual(await prices(),['$219.298','$293.388']);
  assert.equal(await cards.count(),2);
  assert.match(await cards.first().innerText(),/28 de diciembre/);
  await page.locator('#searchZapas').fill('Kevin Durant');
  await page.waitForFunction(()=>document.querySelectorAll('#gridZapas .shoe-card').length===1);
  await cards.first().locator('button').click();
  await page.selectOption('#cartSize','US M 9 / W 10.5');
  await page.locator('#cartAdd').click();
  assert.match(await page.locator('#cartItems').innerText(),/\$219\.298/);
  await page.locator('.cart-close').click();
  await cards.first().locator('button').click();
  await page.selectOption('#cartSize','US M 9 / W 10.5');
  settings={dollar:1800,days:35,version:'v2'};
  await page.evaluate(()=>usaCatalog.refresh(true));
  assert.equal(await page.locator('#mPrice').textContent(),'$225.564');
  assert.equal(await page.locator('#cartSize').inputValue(),'US M 9 / W 10.5');
  assert.match(await page.locator('#mDelivery').textContent(),/2 de enero/);
  assert.match(await page.locator('#cartItems').textContent(),/\$225\.564/);
  assert.match(await page.locator('#cartItems').textContent(),/2 de enero/);
  await page.locator('#modalBg .modal-close').click();
  await page.locator('#searchZapas').fill('');
  await page.waitForFunction(()=>document.querySelectorAll('#gridZapas .shoe-card').length===2);
  assert.deepEqual(await prices(),['$225.564','$301.770']);
  await page.clock.fastForward(16*60000);
  await page.waitForFunction(()=>document.querySelector('#gridZapas')?.textContent.includes('3 de enero'));
  assert.match((await prices())[0],/^\$258\.745$/);
  assert.match(await page.locator('#cartItems').textContent(),/3 de enero/);
  await page.locator('[data-shoe-mode=stock]').click();
  assert.deepEqual(await prices(),['$150.000']);
  assert.equal(await cards.locator('.usa-delivery').count(),0);
  await page.locator('[data-shoe-mode=pedido]').click();
  manual=[{...product,stockVerifiedAt:'2026-11-29T03:05:00Z',availability:'sold_out',sizes:[]}];
  await page.evaluate(()=>usaCatalog.refresh(true));
  await cards.first().locator('button').click();
  assert.equal(await page.locator('#cartAdd').isDisabled(),true);
  await page.locator('#modalBg .modal-close').click();
  offline=true;
  await page.evaluate(()=>usaCatalog.refresh(true));
  assert.deepEqual(await prices(),['Consultar precio','Consultar precio']);
  assert.equal(await cards.count(),2);
  assert.deepEqual(errors,[]);
  console.log('OK · stock separado, variantes, búsqueda por jugador, tarjeta/ficha/carrito, cambio de dólar y plazo, cambio de día argentino, cupón, agotado y falla de actualización.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
