// The storefront reads Showtime's saved catalog. Nike is contacted by the server job.
const usaCatalog = (() => {
 const cacheKey='showtime-usa-public-v1';
 const stamp=value=>Date.parse(value)||0;
 const validSettings=s=>s&&Number.isFinite(s.dollar)&&s.dollar>0&&Number.isInteger(s.days)&&s.days>0&&s.version!=null;
 let settings=UsaCore.defaults,publicData=null,official=null,repositoryManual=[],canQuote=false,repositoryMode=false;
 let pending=null,lastFeedRead=0,timer=null;
 const dateTime=new Intl.DateTimeFormat('es-AR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Argentina/Buenos_Aires'});
 try{
  const cached=JSON.parse(localStorage.getItem(cacheKey));
  if(cached&&validSettings(cached.settings)&&Array.isArray(cached.products)){
   publicData=cached;settings=cached.settings;
  }
 }catch(e){}

 function legacy(p){
  if(p.section!=='pedido')return p;
  const confirmed=Boolean(p.cotizado&&p.revisado);
  const record={sku:String(p.sku||'').trim().toUpperCase(),name:p.nombre,color:p.color||'',currentUsd:confirmed?Number(p.usd):null,
   verifiedAt:confirmed?p.revisado:null,stockVerifiedAt:confirmed&&!p.sinTalle?p.revisado:null,
   sizes:confirmed&&!p.sinTalle?(p.us||[]).map(s=>'US '+s):[],
   availability:({agotado:'sold_out',proximamente:'coming_soon',disponible:'available'})[p.estado]||'unknown'};
  return {...p,usa:record,oferta:false};
 }
 function display(record){
  return {id:'usa:'+record.sku,nombre:record.name,linea:record.line||'',modelo:record.name,marca:record.brand||'Nike',
   color:record.color||'',sku:record.sku,genero:[record.category,record.subtitle].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(' · '),
   img:record.images?.[0]||'',imagenes:record.images||[],nike:record.url||'',revisado:record.verifiedAt,
   section:'pedido',visible:true,caja:false,oferta:false,usa:record};
 }
 function combine(store){
  const rows=UsaCore.mergeProducts(official?.products||[],repositoryManual,publicData?.products||[]);
  const bySku=new Map(rows.map(r=>[r.sku,display(r)]));
  const base=store.map(legacy).filter(p=>{
   if(p.section!=='pedido')return true;
   const canonical=bySku.get(p.usa.sku);
   if(!canonical)return true;
   (canonical.previousIds||=[]).push(String(p.id||p.slug||p.nombre));
   return false;
  });
  return [...base.filter(p=>p.section!=='pedido'),...bySku.values(),...base.filter(p=>p.section==='pedido')];
 }
 function quote(p){return canQuote&&p.usa?UsaCore.quote(p.usa,settings).ars:null;}
 function status(p){
  if(p.section!=='pedido')return p.stock!==''&&p.stock!=null&&Number(p.stock)===0?'sold_out':'available';
  return p.usa&&UsaCore.fresh(p.usa.stockVerifiedAt)?p.usa.availability:'unknown';
 }
 function sizes(p){
  return p.usa&&status(p)==='available'&&Array.isArray(p.usa.sizes)?p.usa.sizes:[];
 }
 function arrival(){return UsaCore.arrival(settings);}
 function delivery(){
  const {label,days}=arrival();
  return '<div class="usa-delivery"><strong>Pedilas hoy · llegada estimada: '+label+'</strong><small>Aproximadamente '+days+' '+(days===1?'día':'días')+' desde la confirmación del pedido.</small></div>';
 }
 function syncLabel(){
  const stampLatest=[publicData?.lastSuccessAt,official?.lastSuccessAt].filter(Boolean).sort().at(-1);
  const latest=stamp(stampLatest)?dateTime.format(new Date(stampLatest)):'pendiente';
  const last=stamp(publicData?.lastAttemptAt)>stamp(official?.lastAttemptAt)?publicData:official;
  const partial=last?.complete===false?' · Revisión parcial':'';
  return 'Última actualización completa de Nike: '+latest+partial+'. Precios y talles sujetos a disponibilidad.';
 }
 async function getJson(url){
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),18000);
  try{
   const r=await fetch(url,{cache:'no-store',signal:controller.signal,credentials:'omit'});
   if(!r.ok)throw new Error('Lectura no disponible');
   return await r.json();
  }finally{clearTimeout(timeout);}
 }
 function refresh(force=false){
  if(pending)return pending;
  const loadFeed=force||Date.now()-lastFeedRead>300000;
  const upstream='https://raw.githubusercontent.com/pedrosantiagonievas14/showtime-sport-store/main/data/nike-usa.json';
  const feed=loadFeed?getJson(upstream).catch(()=>getJson('data/nike-usa.json')).then(data=>{
   if(!Array.isArray(data.products))throw new Error('Catálogo USA inválido');
   official=data;lastFeedRead=Date.now();
   update();
  }):Promise.resolve();
  const manual=loadFeed?getJson('https://raw.githubusercontent.com/pedrosantiagonievas14/showtime-sport-store/main/data/usa-manual.json')
   .then(data=>{if(Array.isArray(data.products))repositoryManual=data.products;}).catch(()=>{}):Promise.resolve();
  const settingsURL='https://raw.githubusercontent.com/pedrosantiagonievas14/showtime-sport-store/main/data/usa-settings.json';
  const admin=getJson(settingsURL+'?v='+Math.floor(Date.now()/15000)).then(async routing=>{
   if(routing.source==='repository' && validSettings(routing)){
    settings=routing;publicData=null;canQuote=true;repositoryMode=true;return;
   }
   if(routing.source!=='apps-script')throw new Error('Configuración no disponible');
   repositoryMode=false;
   let data=await getJson(ADMIN_APP_URL+'?action=usa'+(publicData?.revision?'&revision='+encodeURIComponent(publicData.revision):''));
   if(data.unchanged && publicData && data.revision===publicData.revision)data={...publicData,settings:data.settings};
   if(!validSettings(data?.settings)||!Array.isArray(data.products))throw new Error('Configuración pendiente');
   publicData=data;settings=data.settings;canQuote=true;
   try{localStorage.setItem(cacheKey,JSON.stringify(data));}catch(e){}
  }).catch(()=>{canQuote=false;});
  pending=Promise.allSettled([feed,admin,manual]).then(()=>update()).finally(()=>{pending=null;});
  return pending;
 }
 function update(){
  zapas=combine(storeShoes);
  shop.filters();shop.grid();shop.refreshModal();shop.linked();renderCart();renderPromos();
  updateUsaAdminLinks();
  scheduleClock();
 }
 // Re-render at the next Argentine midnight, coupon boundary or verification expiry.
 function scheduleClock(){
  clearTimeout(timer);
  const now=Date.now();
  const today=UsaCore.arrival({...settings,days:1},new Date(now)).iso;
  let next=Date.parse(today+'T00:00:00-03:00');
  for(const p of zapas){
   const r=p.usa;
   if(!r)continue;
   for(const when of [stamp(r.verifiedAt)+86400000,stamp(r.stockVerifiedAt)+86400000,stamp(r.promotion?.startsAt),stamp(r.promotion?.endsAt)]){
    if(when>now)next=Math.min(next,when);
   }
  }
  timer=setTimeout(update,Math.max(100,next-now+20));
 }
 function start(){
  refresh();setInterval(()=>{if(!document.hidden)refresh();},60000);
  window.addEventListener('focus',()=>refresh());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){update();refresh();}});
  window.addEventListener('storage',e=>{if(e.key===cacheKey)refresh();});
 }
 return {combine,quote,status,sizes,delivery,arrival,syncLabel,refresh,start,repositoryMode:()=>repositoryMode};
})();

const shop = (() => {
 const $=id=>document.getElementById(id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const key=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const split=v=>String(v||'').split(/[|;,]/).map(s=>s.trim()).filter(Boolean);
 const parseUS=value=>{
  const match=/^\s*(\d{1,2}(?:[.,]5)?)([CY])?\s*(?:US)?\s*(?:[-–]\s*\d{2}(?:[.,]\d+)?\s*CM)?$/i.exec(value);
  if(!match)return '';
  const n=Number(match[1].replace(',','.'));
  return n>0&&n<=22?String(n)+(match[2]||'').toUpperCase():'';
 };
 const fresh=p=>!p.cotizado||Date.parse(p.vence)>=Date.now();
 const us=p=>fresh(p)?[...new Set((p.us?.length?p.us:(p.talles||[]).filter(s=>/US|^[\d.]+[CY]$/i.test(s))).map(parseUS).filter(Boolean))]:[];
 const labels=p=>p.section==='pedido'?usaCatalog.sizes(p):!fresh(p)||p.sinTalle?[]:(p.us?.length?us(p).map(s=>'US '+s):(p.talles||[]).filter(t=>t&&t!=='-'));
 const brand=p=>({nike:'Nike',adidas:'Adidas',puma:'Puma',jordan:'Jordan','under armour':'Under Armour'})[key(/^(nike|adidas|puma|jordan|under armour)\b/i.exec(p.nombre||'')?.[1]||p.marca)]||p.marca||'';
 const lines=[['G.T. Cut',/\bg\s*t\s*cut/],['G.T. Hustle',/\bg\s*t\s*hustle/],['LeBron',/\blebron/],['Giannis',/\b(giannis|freak|immortality|inmortality)/],['Ja',/\bja\s*(?:morant|\d)/],['KD',/\b(kd\s*\d|kevin durant)/],['Kobe',/\bkobe/],['Sabrina',/\bsabrina/],['Jordan',/\b(jordan|luka|tatum|heir|zion)/],['Book',/\bbook\s*\d/],['Curry',/\bcurry/]];
 const line=p=>p.linea||lines.find(([,re])=>re.test(key([p.nombre,p.modelo].join(' '))))?.[0]||'';
 const states={available:'Disponible',sold_out:'Agotado',coming_soon:'Próximamente',unknown:'Consultar disponibilidad'};
 const available=p=>p.section==='pedido'?'A pedido USA':(usaCatalog.status(p)==='sold_out'?'Agotado':'En stock · Bahía Blanca');
 const athletes=[['Kevin Durant',/\b(kd|kevin durant)\s*\d*/],['LeBron James',/lebron/],['Sabrina Ionescu',/sabrina/],['Kobe Bryant',/kobe/],['Ja Morant',/\bja\s*(?:morant|twelve|\d)/],['Giannis Antetokounmpo',/giannis|freak|immortality/],['A’ja Wilson',/a (?:one|two|ja)\b/],['Devin Booker',/\bbook\s*\d/],['Luka Dončić',/luka/],['Jayson Tatum',/tatum/],['Caitlin Clark',/caitlin/],['Zion Williamson',/zion/]];
 const player=p=>p.usa?.player||athletes.find(([,pattern])=>pattern.test(key(p.nombre)))?.[0]||'';
 function cdn(url,w){
  const match=/^(https:\/\/res\.cloudinary\.com\/[\w-]+\/image\/upload\/)(v\d+\/[^?#]+)$/.exec(url);
  return match?match[1]+'c_limit,w_'+w+'/q_auto/f_auto/'+match[2]:url;
 }
 function picture(url,alt,w=640,eager=false,cls=''){
  if(!url)return '';
  const options=w>640?[480,800,1200]:w<=160?[80,160]:[320,640,960];
  const responsive=cdn(url,w)!==url?' srcset="'+esc(options.map(n=>cdn(url,n)+' '+n+'w').join(', '))+'" sizes="'+(w<=160?'60px':w>640?'(max-width: 760px) 95vw, 50vw':'(max-width: 580px) 50vw, 320px')+'"':'';
  return '<img class="'+cls+'" src="'+esc(cdn(url,w))+'"'+responsive+' alt="'+esc(alt)+'" decoding="async" '+(eager?'fetchpriority="high"':'loading="lazy"')+'>';
 }
 function images(root){
  root.querySelectorAll('img:not([data-photo])').forEach(img=>{
   img.dataset.photo='';const fail=()=>{img.hidden=true;};
   img.addEventListener('error',fail,{once:true});if(img.complete&&!img.naturalWidth)fail();
  });
 }
 let mode=new URLSearchParams(location.search).get('seccion')==='pedido'?'pedido':'stock',limit=24,openProduct=null,returnTo=null,initial=new URLSearchParams(location.search).get('producto');
 const filterIDs=['Brand','Line','Player','Size','State','Min','Max','Sort'];
 const control=name=>$('shoe'+name);
 function options(name,values,label){
  const field=control(name),previous=field.value;
  const choices=[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es',{numeric:true}));
  field.replaceChildren(new Option(label,''),...choices.map(v=>new Option(v,v)));field.value=choices.includes(previous)?previous:'';
 }
 function filters(){
  const visible=zapas.filter(p=>p.visible!==false);
  $('catRowZapas').innerHTML=[['stock','En stock'],['pedido','A pedido USA']].map(([id,label])=>'<button type="button" class="cat-btn'+(id===mode?' active':'')+'" data-shoe-mode="'+id+'" aria-pressed="'+(id===mode)+'">'+label+' <span class="count">'+visible.filter(p=>p.section===id).length+'</span></button>').join('');
  const items=visible.filter(p=>p.section===mode);
  options('Brand',items.map(brand),'Todas');
  options('Line',items.map(line),'Todas');
  options('Player',items.map(player),'Todos');
  options('Size',items.flatMap(labels),'Todos');
  $('nikeStatus').hidden=mode!=='pedido';$('nikeStatus').textContent=usaCatalog.syncLabel();
 }
 function grid(){
  const query=key($('searchZapas').value).split(' ').filter(Boolean),min=control('Min').valueAsNumber,max=control('Max').valueAsNumber;
  const selectedBrand=control('Brand').value,selectedLine=control('Line').value,selectedSize=control('Size').value,sort=control('Sort').value;
  const items=zapas.filter(p=>{
   if(p.visible===false||p.section!==mode||selectedBrand&&brand(p)!==selectedBrand||selectedLine&&line(p)!==selectedLine||selectedSize&&!labels(p).includes(selectedSize)||control('State').value&&usaCatalog.status(p)!==control('State').value||control('Player').value&&player(p)!==control('Player').value)return false;
   const price=productPrices(p).actual;
   if(Number.isFinite(min)&&(!price||price<min)||Number.isFinite(max)&&(!price||price>max))return false;
   const value=key([p.nombre,p.modelo,p.color,p.sku,brand(p),line(p),player(p),p.genero].join(' '));
   return query.every(term=>value.includes(term));
  });
  items.sort((a,b)=>{
   if(!sort)return Number(!!b.usa?.url)-Number(!!a.usa?.url);
   const x=productPrices(a).actual,y=productPrices(b).actual;
   return !x||!y?Number(!x)-Number(!y):sort==='asc'?x-y:y-x;
  });
  $('resultsZapas').textContent=items.length+' zapatilla'+(items.length===1?'':'s');
  $('shoeMore').hidden=items.length<=limit;
  $('gridZapas').innerHTML=items.slice(0,limit).map(p=>{
   const media=picture(productImages(p)[0],p.nombre,640,false,'card-img');
   const details=[brand(p),p.color,p.genero,p.section==='pedido'?states[usaCatalog.status(p)]:''].filter(Boolean).map(esc).join(' · ');
   const sizes=labels(p).slice(0,4).map(s=>'<span class="size-pill">'+esc(s)+'</span>').join('');
   return '<article class="card shoe-card"><div class="card-img-wrap"><span class="card-cat-badge">'+available(p)+'</span><span class="shoe-empty">Foto en preparación</span>'+media+'</div><div class="card-body"><h2 class="card-title"><button data-shoe="'+zapas.indexOf(p)+'" type="button">'+esc(p.nombre)+'</button></h2><div class="card-meta">'+details+'</div>'+productPriceHtml(p)+(p.section==='pedido'?usaCatalog.delivery():'')+(p.caja!==false?'<p class="shoe-box">Incluye caja original</p>':'')+'<div class="card-sizes">'+sizes+'</div></div></article>';
  }).join('')||'<p class="empty-state">No encontramos zapatillas con esos filtros.</p>';
  images($('gridZapas'));
 }
 function browse(next){
  mode=next;limit=24;setView('zapas');const url=new URL(location.href);url.searchParams.set('seccion',mode);history.replaceState(null,'',url);filters();grid();
 }
 function boot(){
  $('catRowZapas').addEventListener('click',e=>{
   const button=e.target.closest('[data-shoe-mode]');if(!button)return;
   browse(button.dataset.shoeMode);
   $('catRowZapas').querySelector('[data-shoe-mode="'+mode+'"]').focus();
  });
  $('gridZapas').addEventListener('click',e=>{
   const button=e.target.closest('.shoe-card')?.querySelector('[data-shoe]');if(button)openModal('zapas',Number(button.dataset.shoe));
  });
  filterIDs.forEach(name=>control(name).addEventListener('input',()=>{limit=24;grid();}));
  $('shoeReset').onclick=()=>{filterIDs.forEach(name=>control(name).value='');$('searchZapas').value='';$('clearZapas').classList.remove('show');limit=24;filters();grid();$('searchZapas').focus();};
  $('shoeMore').onclick=()=>{const before=limit;limit+=24;grid();$('gridZapas').querySelectorAll('[data-shoe]')[before]?.focus();};
  $('shoeWhatsApp').onclick=()=>{
   if(!openProduct)return;
   const size=$('cartSize').value;
   if(!size){showToast('Elegí un talle');$('cartSize').focus();return;}
   const p=cartProduct(modalCartProduct);if(!p)return;
   const price=productPrices(p).actual;
   track('whatsapp_consult',p);
   openWhatsAppChooser(['Hola, quiero consultar por estas zapatillas.', 'Modelo: '+p.nombre,'Color: '+(p.color||'a confirmar'),p.sku?'SKU: '+p.sku:'','Talle: '+(size==='Sin talle'?'a confirmar':size),'Precio: '+(price?fmtPrecio(price):'a confirmar'),p.section==='pedido'?'Modalidad: A pedido USA':'Modalidad: stock local',p.section==='pedido'?'Llegada estimada si confirmo hoy: '+usaCatalog.arrival().label:''].filter(Boolean).join('\n'));
   $('waPedro').focus();
  };
  $('modalBg').addEventListener('keydown',e=>{
   if(e.key!=='Tab'||document.querySelector('#waChooser.show,#shoeZoom[open]'))return;
   const nodes=[...$('modalBg').querySelectorAll('button:not(:disabled),a[href],select,summary')].filter(el=>el.getClientRects().length);
   if(e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes.at(-1)?.focus();}
   if(!e.shiftKey&&document.activeElement===nodes.at(-1)){e.preventDefault();nodes[0]?.focus();}
  });
  $('shoeZoom').addEventListener('close',()=>$('shoeZoom').querySelector('img').removeAttribute('src'));
 }
 function gallery(p){
  const root=$('mIcon'),items=productImages(p);let index=0,start=null,swiped=false;
  root.innerHTML=items.length?'<button type="button" class="shoe-zoom" aria-label="Ampliar foto"></button><div class="shoe-thumbs" role="group" aria-label="Fotos del producto"></div>':'<div class="shoe-no-image">Foto en preparación</div>';
  if(!items.length)return;
  const zoom=root.querySelector('.shoe-zoom'),thumbs=root.querySelector('.shoe-thumbs');
  function show(next){
   index=(next+items.length)%items.length;
   zoom.innerHTML='<span class="shoe-empty">Foto en preparación</span>'+picture(items[index],p.nombre+' · foto '+(index+1),960,true);
   [...thumbs.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));images(zoom);
  }
  if(items.length>1)items.forEach((url,i)=>{
   const b=document.createElement('button');b.type='button';b.setAttribute('aria-label','Ver foto '+(i+1));b.innerHTML=picture(url,'',120);b.onclick=()=>show(i);thumbs.append(b);
  });
  zoom.onpointerdown=e=>{if(e.pointerType==='touch'){start=e.clientX;swiped=false;}};
  zoom.onpointercancel=()=>{start=null;};
  zoom.onpointerup=e=>{if(start!==null&&items.length>1&&Math.abs(e.clientX-start)>42){swiped=true;show(index+(e.clientX<start?1:-1));}start=null;};
  zoom.onkeydown=e=>{if(items.length>1&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();show(index+(e.key==='ArrowRight'?1:-1));}};
  zoom.onclick=()=>{if(swiped){swiped=false;return;}if(zoom.querySelector('img')?.hidden)return;const dialog=$('shoeZoom');const img=dialog.querySelector('img');img.src=cdn(items[index],1600);img.alt=p.nombre;dialog.showModal();};
  show(0);images(thumbs);
 }
 const charts=[['Nike hombre','calzado-de-hombre'],['Nike mujer','calzado-de-mujer'],['Nike niños','calzado-para-ninos']];
 function sizeGuide(value){
  const raw=String(value||'').trim();
  if(!raw)return '';
  const rows=raw.split(/\r?\n/).map(row=>row.split('|').map(cell=>cell.trim()));
  if(!rows.every(row=>row.length===3&&row.every(Boolean)))return '<p>'+esc(raw)+'</p>';
  return '<table class="shoe-size-table"><thead><tr><th scope="col">US</th><th scope="col">AR</th><th scope="col">Largo del pie (cm)</th></tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+esc(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 }
 function details(p){
  const order=p.section==='pedido';
  const date=String(p.revisado||'').slice(0,10);
  const nike=/^https:\/\/(?:www\.)?nike\.com\/t\/[^\s"'<>]+$/i.test(p.nike||'')?'<a target="_blank" rel="noopener" href="'+esc(p.nike)+'">Ver en Nike US</a>':'';
  const source=[p.usa&&UsaCore.fresh(p.usa.verifiedAt)&&Number(p.usa.currentUsd)>0?'Precio publicado por Nike US: USD '+Number(p.usa.currentUsd).toLocaleString('es-AR',{minimumFractionDigits:2}):'',/^\d{4}-\d{2}-\d{2}$/.test(date)?'Revisado el '+date.split('-').reverse().join('/'):'',nike].filter(Boolean).join(' · ');
  return (p.caja!==false?'<p><strong>Incluye caja original</strong></p>':'')+
   (order?'<p>Señás el 50% cuando confirmamos el pedido y pagás el saldo al llegar.</p>':'')+
   (order&&(p.sinTalle||!fresh(p)||!productPrices(p).actual)?'<p>Confirmá talle, disponibilidad y precio por WhatsApp.</p>':'')+
   (order&&source?'<p>'+source+'</p>':'')+
   (order&&usaCatalog.sizes(p).length?'<p>Talles Nike US publicados para este color. Confirmamos la disponibilidad de tu talle antes de tomar la seña.</p>':'')+
   '<details><summary>Guía de talles</summary><p>Medí el pie del talón al dedo más largo. Si tu talle figura en AR, pasanos los centímetros para confirmar la equivalencia del modelo.</p>'+
   sizeGuide(p.guia)+(['Nike','Jordan'].includes(brand(p))?'<p>'+charts.map(([label,link])=>'<a target="_blank" rel="noopener" href="https://www.nike.com/us/es/size-fit/'+link+'">'+label+'</a>').join(' · ')+'</p>':'')+'</details>'+
   (p.materiales?'<details><summary>Materiales</summary><p>'+esc(p.materiales)+'</p></details>':'')+
   '<details><summary>Envíos y cambios</summary><p>Hacemos envíos a todo el país. Pasanos tu código postal para cotizar. Consultanos las condiciones de cambio antes de comprar.</p></details>';
 }
 function track(event,p){
  const item={item_id:String(p.id||p.nombre),item_name:p.nombre};
  if(typeof window.gtag==='function')window.gtag('event',event,event==='view_item'?{items:[item]}:item);
  if(typeof window.fbq==='function')window.fbq('trackCustom',event,item);
 }
 const titles={home:'Showtime Sport Store',zapas:'Zapatillas de básquet',local:'Indumentaria deportiva',etnia:'ETNIA',promos:'Promociones',confeccion:'Confección para clubes',mayorista:'Venta mayorista'};
 function meta(view){
  const title=(titles[view]||titles.home)+' · Bahía Blanca';
  const desc=view==='home'?'Zapatillas de básquet, indumentaria y confección en Bahía Blanca.':(titles[view]||titles.home)+' en Showtime Sport Store, Bahía Blanca.';
  document.title=title;document.querySelector('meta[name="description"]').content=desc;
  document.querySelector('meta[property="og:title"]').content=title;document.querySelector('meta[property="og:description"]').content=desc;
  const url='https://showtimesportstore.com.ar/'+(view==='home'?'':'?vista='+view);
  document.querySelector('link[rel="canonical"]').href=url;document.querySelector('meta[property="og:url"]').content=url;
 }
 function modal(p,type,refresh=false){
  if(!refresh)returnTo=document.activeElement;
  const newGallery=!refresh||JSON.stringify(productImages(openProduct||{}))!==JSON.stringify(productImages(p));
  openProduct=type==='zapas'?p:null;
  $('modalBg').dataset.shoe=String(Boolean(openProduct));if(newGallery)gallery(p);$('shoeWhatsApp').hidden=!openProduct;$('shoeDetails').innerHTML=openProduct?details(p):'';
  if(!openProduct)return;
  $('mMeta').textContent=[brand(p),p.color,p.genero,p.sku,available(p),p.section==='pedido'?states[usaCatalog.status(p)]:''].filter(Boolean).join(' · ');
  const url=new URL(location.href);url.searchParams.set('vista','zapas');url.searchParams.set('seccion',p.section);url.searchParams.set('producto',p.id||p.slug||p.nombre);
  history.replaceState(null,'',url);document.title=p.nombre+' · Showtime Bahía Blanca';
  const offer=productPrices(p).actual;
  const schema={'@context':'https://schema.org','@type':'Product',name:p.nombre};
  if(p.descripcion)schema.description=p.descripcion;
  if(brand(p))schema.brand={'@type':'Brand',name:brand(p)};
  if(p.sku)schema.sku=p.sku;
  if(productImages(p).length)schema.image=productImages(p).filter(x=>/^https:/.test(x));
  if(offer>0&&(p.section!=='pedido'||usaCatalog.status(p)!=='unknown'))schema.offers={'@type':'Offer',price:offer,priceCurrency:'ARS',url:'https://showtimesportstore.com.ar/'+url.search,availability:'https://schema.org/'+(usaCatalog.status(p)==='sold_out'?'OutOfStock':p.section==='pedido'?'PreOrder':'InStock')};
  $('shoeSchema').textContent=JSON.stringify(schema);
  if(!refresh)track('view_item',p);
 }
 function refreshModal(){
  if(!openProduct||openProduct.section!=='pedido'||!$('modalBg').classList.contains('show'))return;
  const product=cartProduct(modalCartProduct);
  if(!product){closeModal();return;}
  openModal('zapas',zapas.indexOf(product),true);
 }
 function closed(){
  if(openProduct){
   const url=new URL(location.href);url.searchParams.delete('producto');history.replaceState(null,'',url);meta(url.searchParams.get('vista')||'home');
  }
  openProduct=null;$('shoeSchema').textContent='';returnTo?.focus();returnTo=null;
 }
 function linked(){
  if(!initial)return;
  const idx=zapas.findIndex(p=>p.visible!==false&&[p.id,p.slug,p.nombre].some(x=>String(x||'')===initial));
  if(idx>=0){initial=null;browse(zapas[idx].section);openModal('zapas',idx);}
 }
 function home(){
  const options=zapas.filter(p=>p.section==='stock'&&p.visible!==false&&available(p)!=='Agotado'&&productImages(p).length);
  const featured=options.filter(p=>p.destacado);
  const chosen=featured[0]||options.find(p=>productPrices(p).actual)||options[0];
  const button=$('shoeHeroPhoto'),url=chosen?productImages(chosen)[0]:'';
  if(button.dataset.url!==url||button.dataset.name!==chosen?.nombre){
   button.dataset.url=url;button.dataset.name=chosen?.nombre||'';button.hidden=!chosen;
   button.innerHTML=chosen?'<span class="shoe-empty">Foto en preparación</span>'+picture(url,chosen.nombre,960,true)+'<span class="shoe-hero-caption">'+esc(chosen.nombre)+'</span>':'';
   images(button);
  }
  button.onclick=()=>{if(chosen){browse('stock');openModal('zapas',zapas.indexOf(chosen));}};
  const now=Date.now();
  const recent=options.filter(p=>{const t=Date.parse(p.ingreso);return t<=now&&now-t<=30*86400000;}).sort((a,b)=>Date.parse(b.ingreso)-Date.parse(a.ingreso));
  [['shoeFeatured',featured],['shoeRecent',recent]].forEach(([id,list])=>{
   const section=$(id);section.hidden=!list.length;
   const root=section.querySelector('.shoe-feature-list');
   root.innerHTML=list.slice(0,4).map(p=>'<button type="button" data-item="'+zapas.indexOf(p)+'">'+picture(productImages(p)[0],p.nombre,640)+'<strong>'+esc(p.nombre)+'</strong></button>').join('');
   root.onclick=e=>{const item=e.target.closest('[data-item]');if(item){browse('stock');openModal('zapas',Number(item.dataset.item));}};
   images(root);
  });
 }
 return {boot,grid,filters,browse,section:()=>mode,labels,split,fresh,modal,refreshModal,closed,linked,home,meta};
})();
