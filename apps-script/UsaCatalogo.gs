/** Public data comes only from these allowlisted catalog fields. Never expose order rows. */
const USA_TABLES = {
  USA_CONFIG: ['Version', 'Fecha', 'Dolar', 'Dias'],
  USA_MANUAL: ['Importado', 'SKU', 'Producto_JSON'],
  USA_CONFIRMADOS: ['Referencia', 'Fecha', 'Pedido_JSON']
};
const USA_FEED_URL = 'https://raw.githubusercontent.com/pedrosantiagonievas14/showtime-sport-store/main/data/nike-usa.json';


function usaTable_(name, create) {
  const book = commerceBook_();
  const columns = USA_TABLES[name];
  let sheet = book.getSheetByName(name);
  if (!sheet && create) {
    sheet = book.insertSheet(name);
    sheet.getRange(1, 1, 1, columns.length).setValues([columns]);
    sheet.setFrozenRows(1);
  }
  if (sheet && sheet.getRange(1, 1, 1, columns.length).getValues()[0].join('|') !== columns.join('|')) {
    throw new Error('Revisá los encabezados de '+name+'.');
  }
  return sheet;
}

function usaRows_(name) {
  const s = usaTable_(name, false);
  if (!s || s.getLastRow() < 2) return [];
  return s.getRange(2, 1, s.getLastRow()-1, USA_TABLES[name].length).getValues();
}

function usaAppend_(name, rows) {
  if (!rows.length) return;
  const sheet = usaTable_(name, true);
  const end = sheet.getLastRow()+rows.length;
  if (end > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), end-sheet.getMaxRows());
  sheet.getRange(sheet.getLastRow()+1, 1, rows.length, USA_TABLES[name].length).setValues(rows);
  SpreadsheetApp.flush();
}

function usaSettings_(history) {
  const rows = history || usaRows_('USA_CONFIG');
  if (!rows.length) return {...UsaCore.defaults,version:1};
  const r = rows[rows.length-1];
  return {version:Number(r[0]),dollar:Number(r[2]),days:Number(r[3])};
}

function usaManualState_() {
  const products = new Map();
  let lastManualImportAt = null;
  for (const [date,sku,data] of usaRows_('USA_MANUAL')) {
    products.set(String(sku), JSON.parse(data));
    lastManualImportAt = new Date(date).toISOString();
  }
  return {products, lastManualImportAt};
}

function usaPublic_(e) {
  const manualSheet=usaTable_('USA_MANUAL',false);
  const revision=(manualSheet?manualSheet.getLastRow():0)+'-'+(commerceProps_().getProperty('USA_LAST_NIKE_FILE')||'');
  const base={ok:true,schema:1,settings:usaSettings_(),revision:commerceHash_(revision)};
  if (e?.parameter?.revision===base.revision) return {...base,unchanged:true};
  const manual=usaManualState_(), automatic=usaNikeState_();
  return {...base,products:UsaCore.mergeProducts(automatic.products,manual.products.values()),
    lastManualImportAt:manual.lastManualImportAt,lastSuccessAt:automatic.lastSuccessAt,lastAttemptAt:automatic.lastAttemptAt,
    complete:automatic.complete};
}
function usaRoute_(e) {
  if (e?.parameter?.action==='usa') return json_(usaPublic_(e));
  if (e?.parameter?.action==='usa-admin') return HtmlService.createHtmlOutputFromFile('UsaAdmin').setTitle('Pedidos USA · Showtime');
  return null;
}

function usaAdminSettings(token, input) {
  auth_(token);
  return locked_(() => {
    const rows = usaRows_('USA_CONFIG');
    const old = usaSettings_(rows);
    if (input.version !== old.version) throw new Error('La configuración cambió. Recargá el panel.');
    const dollar = Number(input.dollar), days = Number(input.days);
    if (!Number.isSafeInteger(Math.round(dollar*100)) || dollar <= 0 || Number(dollar.toFixed(2)) !== dollar) {
      throw new Error('Ingresá un dólar positivo con hasta dos decimales.');
    }
    if (!Number.isSafeInteger(days) || days < 1 || days > 3650) throw new Error('Ingresá un plazo entre 1 y 3650 días.');
    if (old.dollar === dollar && old.days === days) return old;
    const now = new Date().toISOString();
    const next = {version:old.version+1,dollar,days};
    const changes = rows.length ? [] : [[old.version,now,old.dollar,old.days]];
    changes.push([next.version,now,dollar,days]);
    usaAppend_('USA_CONFIG',changes);
    return next;
  });
}

function usaDate_(s, futureAllowed) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/i.test(s) ||
      !Number.isFinite(Date.parse(s)) || (!futureAllowed && Date.parse(s)>Date.now())) {
    throw new Error('Usá fecha, hora y zona horaria válidas. La verificación debe ser presente o pasada.');
  }
  return new Date(s).toISOString();
}

function usaString_(value, required) {
  const text = String(value ?? '').trim();
  if ((required && !text) || /[\u0000-\u001f]/.test(text)) throw new Error('Revisá los campos de texto obligatorios.');
  return text;
}

function usaUsd_(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n<=0 || Number(n.toFixed(2))!==n) throw new Error('Precio USD inválido.');
  return n;
}

function usaProduct_(r) {
  if (!r || typeof r !== 'object') throw new Error('Producto inválido.');
  const sku = usaString_(r.sku,true).toUpperCase();
  if (!/^[A-Z0-9]{5,9}-[0-9]{3}$/.test(sku)) throw new Error('Revisá el código de modelo y color Nike.');
  const url = usaString_(r.url,true);
  if (!/^https:\/\/www\.nike\.com\/t\/[^\s?#<>]+$/i.test(url) || url.split('/').pop().toUpperCase()!==sku) {
    throw new Error('La URL de Nike USA debe terminar con el código de este color.');
  }
  const images = r.images || [], sizes = r.sizes || [];
  if (!Array.isArray(images) || !Array.isArray(sizes)) throw new Error('Fotos y talles deben ser listas.');
  if (!images.every(u=>typeof u==='string' && /^https:\/\/(?:static|images)\.nike\.com\/[^\s<>]+$/i.test(u))) throw new Error('Usá fotos oficiales de Nike del color indicado.');
  const originalUsd = usaUsd_(r.originalUsd), currentUsd = usaUsd_(r.currentUsd);
  if (originalUsd && currentUsd && currentUsd>originalUsd) throw new Error('El precio publicado supera el original.');
  const verifiedAt = usaDate_(r.verifiedAt,false);
  let promotion = null;
  if (r.promotion) {
    const p = r.promotion;
    const percent = Number(p.percent);
    if (!Number.isFinite(percent) || percent<=0 || percent>=100 || Number(percent.toFixed(2))!==percent || !currentUsd) throw new Error('Revisá el cupón y el precio publicado.');
    const startsAt = p.startsAt ? usaDate_(p.startsAt,true) : null;
    const endsAt = p.endsAt ? usaDate_(p.endsAt,true) : null;
    if (startsAt && endsAt && Date.parse(startsAt)>=Date.parse(endsAt)) throw new Error('El cupón debe vencer después de comenzar.');
    promotion = {code:usaString_(p.code,true),percent,startsAt,endsAt};
  }
  const availability = r.availability || 'unknown';
  if (!['available','sold_out','coming_soon','unknown'].includes(availability)) throw new Error('Disponibilidad inválida.');
  const stockVerifiedAt = r.stockVerifiedAt ? usaDate_(r.stockVerifiedAt,false) : null;
  if ((availability!=='unknown' || sizes.length) && !stockVerifiedAt) throw new Error('Falta la verificación de disponibilidad o talles.');
  if (availability==='sold_out' && sizes.length) throw new Error('Un producto agotado no puede tener talles disponibles.');
  const product = {
    sku,name:usaString_(r.name,true),line:usaString_(r.line,false),color:usaString_(r.color,true),
    category:usaString_(r.category,true),subtitle:usaString_(r.subtitle,false),images:[...new Set(images)],url,
    originalUsd,currentUsd,promotion,sizes:[...new Set(sizes.map(s=>usaString_(s,true)))],
    availability,verifiedAt,stockVerifiedAt
  };
  if (JSON.stringify(product).length>=50000) throw new Error('Esta ficha supera el tamaño admitido por Google Sheets.');
  return product;
}

function usaAdminImport(token, input) {
  auth_(token);
  if (!Array.isArray(input) || !input.length) throw new Error('Elegí uno o más productos verificados.');
  const products = input.map((r,i)=>{
    try { return usaProduct_(r); } catch (e) { throw new Error('Fila '+(i+1)+': '+e.message); }
  });
  if (new Set(products.map(r=>r.sku)).size!==products.length) throw new Error('El archivo repite un código de modelo y color.');
  return locked_(()=>{
    const existing = usaManualState_().products;
    const now = new Date().toISOString(), rows = [];
    for (const product of products) {
      const prior = existing.get(product.sku);
      const merged = prior ? UsaCore.mergeProducts([prior],[product])[0] : product;
      if (JSON.stringify(prior)!==JSON.stringify(merged)) rows.push([now,product.sku,JSON.stringify(merged)]);
    }
    // One batch write: a rejected or interrupted validation cannot leave a half-import.
    usaAppend_('USA_MANUAL',rows);
    return {saved:rows.length,unchanged:products.length-rows.length};
  });
}

function usaSnapshot_() {
  const response = UrlFetchApp.fetch(USA_FEED_URL,{muteHttpExceptions:true,headers:{'Cache-Control':'no-cache'}});
  if (response.getResponseCode()!==200) throw new Error('No se pudo leer la última revisión automática.');
  const feed = JSON.parse(response.getContentText());
  if (!Array.isArray(feed.products)) throw new Error('Catálogo automático inválido.');
  return feed;
}

function usaAdminSync(token) {
  auth_(token);
  return usaNikeSyncOfficial_();
}

function usaAdminState(token) {
  auth_(token);
  const history = usaRows_('USA_CONFIG'), manual = usaManualState_();
  let automatic = {};
  try {
    const feed = usaSnapshot_(), live=usaNikeState_();
    const latest=live.lastAttemptAt>feed.lastAttemptAt?live:feed;
    automatic = {count:UsaCore.mergeProducts(feed.products,live.products).length,complete:latest.complete,lastAttemptAt:latest.lastAttemptAt,lastSuccessAt:[feed.lastSuccessAt,live.lastSuccessAt].filter(Boolean).sort().pop() || null};
  } catch (e) { automatic.error='No se pudo leer el catálogo automático.'; }
  return {
    settings:usaSettings_(history),history:history.map(r=>({version:r[0],at:new Date(r[1]).toISOString(),dollar:r[2],days:r[3]})).reverse(),
    manualCount:manual.products.size,lastManualImportAt:manual.lastManualImportAt,automatic,
    orders:usaRows_('USA_CONFIRMADOS').map(r=>JSON.parse(r[2])).reverse()
  };
}

function usaOrderInput_(p) {
  const reference = String(p.reference||'').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._-]{1,79}$/.test(reference)) throw new Error('Ingresá una referencia única, sin espacios.');
  if (!Array.isArray(p.items) || !p.items.length) throw new Error('Agregá al menos un producto.');
  const items = p.items.map(item=>{
    const sku = usaString_(item.sku,true).toUpperCase(), qty = Number(item.qty), size = usaString_(item.size,true);
    if (!Number.isSafeInteger(qty) || qty<1) throw new Error('Revisá la cantidad.');
    return {sku,size,qty};
  });
  return {reference,items};
}

function usaBuildOrder_(input,feed,now) {
  const config = usaSettings_(), manual = usaManualState_().products;
  const records = new Map(UsaCore.mergeProducts(feed.products,usaNikeState_().products,manual.values()).map(r=>[r.sku,r]));
  const items = input.items.map(i=>{
    const r = records.get(i.sku);
    if (!r) throw new Error('No hay ficha para '+i.sku+'. Cargá la variante verificada en la importación manual.');
    const quote = UsaCore.quote(r,config,now);
    if (!quote.ars) throw new Error('Verificá el precio en USD de '+i.sku+' y actualizá su ficha.');
    if (!UsaCore.fresh(r.stockVerifiedAt,now) || r.availability!=='available') {
      throw new Error('Verificá la disponibilidad de '+i.sku+' y actualizá su ficha antes de confirmar.');
    }
    if (r.sizes.length && !r.sizes.includes(i.size)) throw new Error('El talle elegido para '+i.sku+' no está disponible.');
    return {...i,name:r.name,color:r.color,unitArs:quote.ars,effectiveUsd:quote.effectiveUsd};
  });
  const arrival = UsaCore.arrival(config,now), total = items.reduce((sum,i)=>sum+i.qty*i.unitArs,0);
  if (!Number.isSafeInteger(total)) throw new Error('Importe fuera de rango.');
  return {reference:input.reference,confirmedAt:now.toISOString(),estimatedArrival:arrival.iso,dollar:config.dollar,
    days:config.days,version:config.version,items,total};
}

function usaExistingOrder_(input) {
  const found = usaRows_('USA_CONFIRMADOS').find(r=>r[0]===input.reference);
  if (!found) return null;
  const prior = JSON.parse(found[2]);
  const same = prior.items.map(i=>({sku:i.sku,size:i.size,qty:i.qty}));
  if (JSON.stringify(same)!==JSON.stringify(input.items)) throw new Error('Esta referencia ya corresponde a otro pedido confirmado.');
  return prior;
}

function usaPreviewSignature_(order) {
  const {confirmedAt,...terms} = order;
  return commerceHash_(JSON.stringify(terms));
}

function usaOrderSnapshot_() {
  let auto=[],manual=[];
  try { auto=usaSnapshot_().products; } catch(e) {}
  try {
    const response=UrlFetchApp.fetch(USA_FEED_URL.replace('nike-usa.json','usa-manual.json'),{muteHttpExceptions:true});
    if(response.getResponseCode()===200) manual=JSON.parse(response.getContentText()).products || [];
  } catch(e) {}
  return {products:UsaCore.mergeProducts(auto,manual)};
}

function usaAdminPreviewOrder(token, p) {
  auth_(token);
  const input = usaOrderInput_(p);
  const prior = usaExistingOrder_(input);
  if (prior) return {confirmed:true,order:prior};
  const order = usaBuildOrder_(input,usaOrderSnapshot_(),new Date());
  return {order,signature:usaPreviewSignature_(order)};
}

function usaAdminConfirmOrder(token,p) {
  auth_(token);
  const input = usaOrderInput_(p);
  const existing = usaExistingOrder_(input);
  if (existing) return existing;
  const feed = usaOrderSnapshot_();
  return locked_(()=>{
    const prior = usaExistingOrder_(input);
    if (prior) return prior;
    const order = usaBuildOrder_(input,feed,new Date());
    if (!p.signature || p.signature!==usaPreviewSignature_(order)) throw new Error('El precio, la disponibilidad o la fecha cambiaron. Revisá nuevamente el pedido.');
    usaAppend_('USA_CONFIRMADOS',[[order.reference,order.confirmedAt,JSON.stringify(order)]]);
    return order;
  });
}
