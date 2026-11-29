/** Manual server refresh: Nike's US wall provides its own pagination links.
 * Published GitHub snapshots and these manual refreshes have independent clocks.
 */
const USA_WALL_ = 'https://www.nike.com/w/basketball-shoes-3glsmzy7ok';
function usaNikeRequest_(url) {
  return {url, muteHttpExceptions:true, followRedirects:false,
    headers:url.startsWith('https://api.nike.com/')?{'nike-api-caller-id':'showtimesportstore.com.ar'}:{}};
}
function usaNikeRead_(response, html) {
  if (response.getResponseCode()!==200) throw new Error('Nike respondió HTTP '+response.getResponseCode()+'.');
  const headers=response.getAllHeaders(), now=Date.now();
  const date=Date.parse(headers.Date || headers.date), age=Number(headers.Age || headers.age || 0);
  const stamp=new Date(Math.min(now,Number.isFinite(date)?date:now,now-1000*Math.max(0,age))).toISOString();
  if (!UsaCore.fresh(stamp)) throw new Error('Nike entregó datos vencidos.');
  let text=response.getContentText();
  if (html) {
    const state=/<script[^>]+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i.exec(text);
    if (!state) throw new Error('Nike cambió el formato de la página.');
    return {data:JSON.parse(state[1]).props.pageProps,stamp};
  }
  return {data:JSON.parse(text),stamp};
}
function usaNikeListing_() {
  let url=USA_WALL_, total=null, count=0, declaredPages=0;
  let switched=false;
  const seen=new Set(), rows=new Map();
  do {
    if (seen.has(url)) throw new Error('Nike repitió una página.');
    seen.add(url);
    const first=url===USA_WALL_;
    const {data,stamp}=usaNikeRead_(UrlFetchApp.fetch(url,usaNikeRequest_(url)),first);
    const market=first?data.initialState.localization.country:data.marketplace;
    if (String(market).toUpperCase()!=='US' || (first?data.initialState.localization.currency!=='USD':data.language!=='en')) throw new Error('Mercado Nike distinto de USA.');
    const wall=first?data.initialState.Wall:data;
    const info=first?wall.pageData:wall.pages;
    if (first && info.next && !switched) {
      switched=true;
      const api='https://api.nike.com';
      const next=info.next.replace(/^https:\/\/api\.nike\.com/,'');
      if (/^\/discover\/product_wall\/v1\/marketplace\/US\/language\/en\//.test(next)) {
        const second=usaNikeRead_(UrlFetchApp.fetch(api+next,usaNikeRequest_(api+next)),false);
        const prev=String(second.data.pages.prev||'').replace(/^https:\/\/api\.nike\.com/,'');
        if (/^\/discover\/product_wall\/v1\/marketplace\/US\/language\/en\//.test(prev)) {
          url=api+prev;seen.clear();continue;
        }
      }
    }
    if (total===null) total=info.totalResources;
    if (!total || total!==info.totalResources) throw new Error('El catálogo cambió durante la revisión.');
    declaredPages=info.totalPages;
    for (const group of wall.productGroupings) {
      if (!group.products?.length) continue;
      count++;
      for (const p of group.products) rows.set(p.productCode,{p,stamp});
    }
    url=info.next;
    if (url) {
      url=url.replace(/^https:\/\/api\.nike\.com/,'');
      if (!/^\/discover\/product_wall\/v1\/marketplace\/US\/language\/en\//.test(url)) throw new Error('Paginación Nike inválida.');
      url='https://api.nike.com'+url;
    }
  } while (url);
  if (!rows.size || count!==total || seen.size!==declaredPages) throw new Error('Nike devolvió un catálogo parcial.');
  return rows;
}
function usaNikeDetail_(response) {
  const {data,stamp}=usaNikeRead_(response,true);
  if (data.marketPlace!=='US') throw new Error('Ficha fuera de Nike USA.');
  const products=new Map();
  for (const group of data.productGroups)
    for (const [sku,p] of Object.entries(group.products))
      if (p.styleColor===sku) products.set(sku,{p,stamp});
  if (!products.size) throw new Error('Ficha Nike incompleta.');
  return products;
}
function usaNikeRecord_(p,stamp,d,stockVerifiedAt) {
  const sku=p.productCode, url=p.pdpUrl?.url || '';
  if (!/^[A-Z0-9]{5,9}-\d{3}$/.test(sku) || p.productType!=='FOOTWEAR' || p.productSubType!=='STANDARD') return null;
  if (!(url.startsWith('https://www.nike.com/t/') && url.endsWith('/'+sku) || url.startsWith('https://www.nike.com/launch/t/'))) return null;
  const name=p.copy.title, subtitle=p.copy.subTitle;
  if (/\b(mules?|slides?|hyperboot)\b/i.test(name+' '+subtitle)) return null;
  if (d.sportTags?.length && !d.sportTags.includes('Basketball') && !/basketball/i.test(subtitle)) return null;
  const price=p.prices || {};
  const usd=n=>typeof n==='number' && n>0?n:null;
  const originalUsd=price.currency==='USD'?usd(price.initialPrice):null;
  let currentUsd=price.currency==='USD'?usd(price.currentPrice):null;
  if (d.styleColor && (d.prices?.currency!=='USD' || d.prices.currentPrice!==currentUsd)) currentUsd=null;
  const promos=[], notices=[];
  for (const v of p.promotions?.visibilities || []) {
    const startsAt=v.visibilityStartDate, endsAt=v.visibilityEndDate, title=String(v.title||'').trim();
    if (!(Date.parse(startsAt)<=Date.parse(stamp) && Date.parse(stamp)<Date.parse(endsAt))) continue;
    notices.push({title,startsAt,endsAt});
    const m=/^extra (\d{1,2}(?:\.\d+)?)% off (?:w\/|with) code ([a-z0-9_-]+)$/i.exec(title);
    if (m) promos.push({percent:Number(m[1]),code:m[2].toUpperCase(),startsAt,endsAt});
    else if (/price in (?:bag|cart)|extra\s+[\d.]+%/i.test(title)) currentUsd=null;
  }
  const excluded=p.featuredAttributes?.includes('PROMOS_EXCLUDED') || d.isPromoExclusion===true;
  const promotion=!excluded && promos.length===1?promos[0]:null;
  const states={BUYABLE_BUY:'available',OUT_OF_STOCK:'sold_out',SOLD_OUT:'sold_out',NOTIFY_ME:'coming_soon',COMING_SOON:'coming_soon'};
  let availability=states[d.statusModifier] || 'unknown';
  if (availability==='unknown' && p.featuredAttributes?.some(x=>['COMING_SOON','SNKRS_COMING_SOON'].includes(x))) { availability='coming_soon';stockVerifiedAt=stamp; }
  if (d.isRestrictedAccess || d.isMemberProduct) availability='unknown';
  const sizes=availability==='available'?(d.sizes||[]).filter(s=>s.status==='ACTIVE').map(s=>s.localizedLabel || s.label).filter(Boolean):[];
  const group=[subtitle,d.groupLabel,...(d.genders||[])].join(' ');
  const category=/kid|child|baby|toddler|boys|girls|infant/i.test(group)?'Niños':/adult|\b(?:men|women|unisex)\b/i.test(group)?'Adultos':'Sin especificar';
  const photos=[p.colorwayImages?.squarishURL,p.colorwayImages?.portraitURL];
  for (const m of d.contentImages || []) if (m.cardType==='image') photos.push((m.properties?.squarish || m.properties?.portrait)?.url);
  return {sku,name,line:name.split(/\s+["“]/)[0],color:p.displayColors.colorDescription,category,subtitle,
    images:[...new Set(photos.filter(u=>typeof u==='string' && u.startsWith('https://static.nike.com/')))],url,originalUsd,currentUsd,
    promotion,promotionNotices:notices,sizes:[...new Set(sizes)],availability,verifiedAt:stamp,stockVerifiedAt:stockVerifiedAt || null};
}
function usaNikeState_() {
  const id=commerceProps_().getProperty('USA_LAST_NIKE_FILE');
  return id?JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString()):{products:[],lastSuccessAt:null};
}
function usaNikeSyncOfficial_() {
  const started=new Date().toISOString(), wall=usaNikeListing_(), groups=new Map(), detail=new Map();
  for (const {p} of wall.values()) {
    const url=p.pdpUrl?.url || '';
    if (p.productSubType==='STANDARD' && url.startsWith('https://www.nike.com/t/')) groups.set(p.groupKey,url);
  }
  const urls=[...groups.values()];
  let complete=true;
  for (let i=0;i<urls.length;i+=6) {
    if (Date.now()-Date.parse(started)>235000) { complete=false;break; }
    try {
      const responses=UrlFetchApp.fetchAll(urls.slice(i,i+6).map(usaNikeRequest_));
      for (const response of responses) {
        try { for (const [sku,r] of usaNikeDetail_(response)) detail.set(sku,r); }
        catch (e) { complete=false; }
      }
    } catch (e) { complete=false; }
  }
  const records=[];
  for (const [sku,{p,stamp}] of wall) {
    const d=detail.get(sku), record=usaNikeRecord_(p,stamp,d?.p||{},d?.stamp);
    if (record) records.push(record);
  }
  if (!records.length) throw new Error('Nike no devolvió variantes verificables.');
  return locked_(()=>{
    const previous=usaNikeState_(), props=commerceProps_();
    if (previous.lastAttemptAt && previous.lastAttemptAt>started) return {complete:previous.complete,count:previous.products.length};
    const state={products:UsaCore.mergeProducts(previous.products,records),lastAttemptAt:started,
      lastSuccessAt:complete?new Date().toISOString():previous.lastSuccessAt,complete};
    const file=DriveApp.createFile('Showtime Nike USA '+started+'.json',JSON.stringify(state),MimeType.PLAIN_TEXT);
    const oldId=props.getProperty('USA_LAST_NIKE_FILE');
    props.setProperty('USA_LAST_NIKE_FILE',file.getId());
    if (oldId) { try { DriveApp.getFileById(oldId).setTrashed(true); } catch (e) {} }
    return {complete,count:records.length};
  });
}
