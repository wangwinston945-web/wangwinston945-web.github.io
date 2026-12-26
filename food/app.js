/* 美食打卡地圖 — 主程式
   資料：towns/index.json（鄉鎮清單）＋ towns/<id>/stores.json（店家）
   紀錄：存在瀏覽器 localStorage（在 Claude 預覽裡另外同步到帳號）
   編輯模式：網址加 ?edit=1，可標位置、新增店家、匯出 stores.json */
{
const VERSION='1.3.1';
const CFG=window.FOODMAP_CONFIG||{};
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LS='foodmap.v1';
const inClaude=!!window.claude?.use;
const EDIT=/[?&]edit=1/.test(location.search);
let towns=[],town=null,type='全部',filt='全部',sortBy='def',cur=null,rating=4,photoBlob=null,editing=null,here=null;
let pickType='全部',picked=null,map=null,mapLayer=null,mapType='全部',meMarker=null,placing=null;
let S={checkins:{},wants:{}};
let db=null,assets=null,uid=null,migrated=false;

function loadLocal(){try{const d=JSON.parse(localStorage.getItem(LS)||'null');if(d){S.checkins=d.checkins||{};S.wants=d.wants||{}}}catch(e){}}
function saveLocal(){try{localStorage.setItem(LS,JSON.stringify(S))}catch(e){toast('裝置空間不足，可能是照片太多')}}
const lsGet=k=>{try{return localStorage.getItem(k)}catch(e){return null}};
const lsSet=(k,v)=>{try{v==null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch(e){}};
loadLocal();

function toast(t){const e=$('toast');e.textContent=t;e.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove('on'),2400)}
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const ckOf=sid=>Object.values(S.checkins).filter(c=>c.store===sid).sort((a,b)=>b.date.localeCompare(a.date)||b.ts-a.ts);
const BYID={};const wk=sid=>(BYID[sid]?.town||town.id)+':'+sid;
const isWant=sid=>!!S.wants[wk(sid)];
const ALL=town=>town?.id==='all';
const photoUrl=p=>p?(p.startsWith('data:')?p:'/_blob/'+encodeURIComponent(p)):'';
const hasXY=s=>s.lat!=null&&s.lng!=null;
const place=s=>'台中市'+(s.dname||town.name)+' '+s.name;
const gq=s=>hasXY(s)?s.lat+','+s.lng:place(s);
const navUrl=s=>'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(place(s));
const dirUrl=s=>'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(s.addr?s.name+' '+s.addr:place(s));
const routeUrl=list=>{const d=list.at(-1),mid=list.slice(0,-1),g=list.filter(hasXY),far=g.some(a=>g.some(b=>dist(a,b)>2500));return 'https://www.google.com/maps/dir/?api=1&travelmode='+(far?'driving':'walking')+'&destination='+encodeURIComponent(gq(d))+(mid.length?'&waypoints='+encodeURIComponent(mid.map(gq).join('|')):'')};
const issueUrl=(title,body)=>CFG.feedbackRepo?`https://github.com/${CFG.feedbackRepo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`:'';
const shareUrl=s=>location.origin+location.pathname+'#s-'+s.id;
function dist(a,b){const R=6371e3,r=x=>x*Math.PI/180,dl=r(b.lat-a.lat),dn=r(b.lng-a.lng);const h=Math.sin(dl/2)**2+Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(dn/2)**2;return 2*R*Math.asin(Math.sqrt(h))}
const fmtD=m=>m<1000?Math.round(m/10)*10+' 公尺':(m/1000).toFixed(1)+' 公里';
async function copy(t,msg){try{await navigator.clipboard.writeText(t);toast(msg||'已複製')}catch(e){toast('無法複製，請長按選取')}}
function download(name,text,mime){try{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:mime||'application/json'}));a.download=name;document.body.append(a);a.click();a.remove();return true}catch(e){return false}}
function orderRoute(list){const geo=list.filter(hasXY),rest=list.filter(s=>!hasXY(s));if(geo.length<2)return list;const out=[geo.shift()];while(geo.length){const l=out.at(-1);geo.sort((a,b)=>dist(l,a)-dist(l,b));out.push(geo.shift())}return out.concat(rest)}

/* ---------- 鄉鎮 ---------- */
async function init(){
  try{towns=await (await fetch('towns/index.json',{cache:'no-cache'})).json()}catch(e){towns=[{id:'qingshui',name:'清水區',area:'海線',count:1}]}
  const areas=[...new Set(towns.map(t=>t.area||'其他'))],total=towns.reduce((a,t)=>a+(t.count||0),0);
  $('town').innerHTML=(EDIT?'':`<option value="all">全台中（${total} 家）</option>`)+areas.map(a=>`<optgroup label="${esc(a)}">`+towns.filter(t=>(t.area||'其他')===a).map(t=>`<option value="${esc(t.id)}"${t.count?'':' disabled'}>${esc(t.name)}${t.count?`（${t.count}）`:'（準備中）'}</option>`).join('')+'</optgroup>').join('');
  const saved=lsGet(LS+'.town')||'';
  await pickTown(towns.some(t=>t.id===saved&&t.count)||(saved==='all'&&!EDIT)?saved:(EDIT?towns.find(t=>t.count).id:'all'));
  $('ver').textContent='版本 '+VERSION;
  const fb=issueUrl('意見回饋','請寫下你的建議：\n');$('aboutFb').href=fb||'#';$('aboutFb').hidden=!fb;
  connect();setupInstall();route();addEventListener('hashchange',route);
  if(EDIT)setupEdit();
}
async function pickTown(id){
  $('town').value=id;lsSet(LS+'.town',id);
  $('list').innerHTML='<div class="empty">載入中…</div>';
  const load=async t=>{const d=await (await fetch('towns/'+t.id+'/stores.json',{cache:'no-cache'})).json();if(EDIT&&id!=='all'){const x=lsGet(LS+'.edit.'+t.id);if(x)try{d.stores=JSON.parse(x)}catch(e){}}d.stores.forEach(s=>{s.town=t.id;s.dname=t.name});return d};
  if(id==='all'){const parts=await Promise.all(towns.filter(t=>t.count).map(t=>load(t).catch(()=>null)));const ok=parts.filter(Boolean);
    town={id:'all',name:'台中',center:[24.16,120.66],zoom:12,stores:ok.flatMap(d=>d.stores),typeOrder:[...new Set(ok.flatMap(d=>d.typeOrder||[]))],source:'店家名單整理自各大美食媒體、米其林必比登與在地推薦',note:'店家資訊可能變動，出發前請先確認營業時間',attribution:'部分店家位置 © OpenStreetMap 貢獻者（ODbL）'}}
  else{const t=towns.find(x=>x.id===id);town=await load(t);town.zoom=town.zoom||15}
  for(const k in BYID)delete BYID[k];town.stores.forEach(s=>BYID[s.id]=s);
  buildTypes();
  $('title').textContent=(ALL(town)?'台中':town.name)+'美食打卡';document.title=(ALL(town)?'台中':town.name)+'美食打卡地圖';
  $('mapnote').textContent=[town.source,town.note].filter(Boolean).join('。');
  $('aboutSrc').textContent=[town.source,town.attribution,'地圖底圖 © OpenStreetMap 貢獻者'].filter(Boolean).join('。')+'。';
  type=pickType=mapType='全部';
  if(map){map.remove();map=null}
  const sb=$('suggestBtn'),u=issueUrl(`[${town.name}] 推薦店家 / 回報問題`,'店名：\n地址或位置：\n想說的話：\n');sb.href=u||'#';sb.closest('.suggest').hidden=!u;
  renderAll();
}
function buildTypes(){const ts=new Set(town.stores.map(s=>s.type)),o=town.typeOrder||[];town.types=['全部',...o.filter(t=>ts.has(t)),...[...ts].filter(t=>!o.includes(t))]}
$('town').addEventListener('change',e=>pickTown(e.target.value));

function renderAll(){renderProg();renderChips();renderList();renderMe();renderRoute();renderThemes();if(!$('v-map').hidden)renderMap()}
function renderProg(){
  const done=town.stores.filter(s=>ckOf(s.id).length).length,n=town.stores.length;
  $('pnum').textContent=done+' / '+n;$('pbar').style.width=(n?done/n*100:0)+'%';
}

/* ---------- 清單 ---------- */
const FILTERS=['全部','未打卡','已打卡','想去'];
const ICO={'米糕':'🍚','肉圓':'🥟','小吃':'🍢','麵食':'🍜','飯類':'🍛','包子饅頭':'🥯','炸物點心':'🍗','早餐早午餐':'🍳','甜點冰品':'🍧','飲料':'🧋','咖啡':'☕','素食':'🥬','火鍋鍋物':'🍲','燒肉':'🥩','日式':'🍣','異國料理':'🌮','餐廳':'🍽️','伴手禮':'🎁','夜市市場':'🏮','特色小店':'🏪'};
const ico=t=>ICO[t]||'🍴';
const chipHtml=(arr,on,key,ic)=>arr.map(c=>`<button class="chip" aria-pressed="${c===on}" data-${key}="${esc(c)}">${ic&&c!=='全部'?ico(c)+' ':''}${esc(c)}</button>`).join('');
const tagHtml=t=>t?t.split('｜').map(x=>`<span class="tag${x.includes('必比登')?' bib':x.includes('IG')?' ig':x.includes('購物節')?' fest':''}">${esc(x)}</span>`).join(''):'';
function renderChips(){
  $('types').innerHTML=chipHtml(town.types,type,'t',1);
  $('filters').innerHTML=chipHtml(FILTERS,filt,'f');
  $('pickTypes').innerHTML=chipHtml(town.types,pickType,'p',1);
  $('mapcats').innerHTML=chipHtml(town.types,mapType,'m',1);
}
$('types').addEventListener('click',e=>{const b=e.target.closest('[data-t]');if(b){type=b.dataset.t;renderChips();renderList()}});
$('filters').addEventListener('click',e=>{const b=e.target.closest('[data-f]');if(b){filt=b.dataset.f;renderChips();renderList()}});
$('pickTypes').addEventListener('click',e=>{const b=e.target.closest('[data-p]');if(b){pickType=b.dataset.p;renderChips()}});
$('mapcats').addEventListener('click',e=>{const b=e.target.closest('[data-m]');if(b){mapType=b.dataset.m;renderChips();renderMap()}});
$('q').addEventListener('input',renderList);
$('sort').addEventListener('change',e=>{sortBy=e.target.value;if(sortBy==='near')locate(()=>renderList());else renderList()});
function locate(cb){
  if(!navigator.geolocation){toast('這個裝置不能定位');return}
  navigator.geolocation.getCurrentPosition(p=>{here={lat:p.coords.latitude,lng:p.coords.longitude};cb(here)},()=>{toast(inClaude?'預覽裡不能定位，網站版就可以':'沒有拿到定位，請允許位置權限');if(sortBy==='near'){$('sort').value=sortBy='def'}cb(null)},{enableHighAccuracy:true,timeout:10000,maximumAge:60000});
}
const myRate=sid=>{const c=ckOf(sid).filter(x=>x.rating);return c.length?c.reduce((a,x)=>a+x.rating,0)/c.length:0};
function renderList(){
  const q=$('q').value.trim().toLowerCase();
  let rows=town.stores.filter(s=>{
    const n=ckOf(s.id).length;
    if(type!=='全部'&&s.type!==type)return false;
    if(q&&![s.name,s.type,s.tag,s.dname].join(' ').toLowerCase().includes(q))return false;
    return filt==='全部'||filt==='未打卡'&&!n||filt==='已打卡'&&n||filt==='想去'&&isWant(s.id);
  });
  if(sortBy==='name')rows.sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant'));
  if(sortBy==='rate')rows.sort((a,b)=>myRate(b.id)-myRate(a.id));
  if(sortBy==='near'&&here)rows.sort((a,b)=>(hasXY(a)?dist(here,a):1e9)-(hasXY(b)?dist(here,b):1e9));
  $('list').innerHTML=rows.length?rows.map(s=>{const n=ckOf(s.id).length,r=myRate(s.id);
    const meta=[ALL(town)?s.dname:'',s.type,n?'打卡 '+n+' 次':'',r?'我的 ★'+r.toFixed(1):'',isWant(s.id)?'想去':'',here&&hasXY(s)?fmtD(dist(here,s)):'',EDIT&&!hasXY(s)?'未標位置':''].filter(Boolean).join(' · ');
    return `<div class="store${n?' is-done':''}"><span class="sico" aria-hidden="true">${ico(s.type)}</span><div class="info" data-id="${s.id}" role="button" tabindex="0"><div class="nm">${esc(s.name)}</div>${s.tag?`<div class="tags">${tagHtml(s.tag)}</div>`:''}<div class="meta">${esc(meta)}</div></div><button class="ck${n?' done':''}" data-ck="${s.id}">${n?'✓ 再打卡':'打卡'}</button></div>`}).join(''):'<div class="empty">沒有符合的店家</div>';
}
$('list').addEventListener('click',e=>{const i=e.target.closest('[data-id]'),c=e.target.closest('[data-ck]');if(c)openCheck(c.dataset.ck);else if(i)openStore(i.dataset.id)});
$('list').addEventListener('keydown',e=>{if(e.key==='Enter'){const i=e.target.closest('[data-id]');if(i)openStore(i.dataset.id)}});

/* ---------- 地圖 ---------- */
function renderMap(){
  const slot=$('mapslot'),pts=town.stores.filter(hasXY),miss=town.stores.filter(s=>!hasXY(s));
  $('unplaced').hidden=!miss.length;
  $('unplacedSum').textContent=`還有 ${miss.length} 家店尚未標上位置，點這裡看清單`;
  $('unplacedList').innerHTML=miss.map(s=>`<span class="upi"><button class="linkbtn" data-id="${s.id}">${esc(s.name)}</button> <a class="gmini" target="_blank" rel="noopener" href="${esc(navUrl(s))}" aria-label="在 Google 地圖找${esc(s.name)}">Google 地圖</a></span>`).join('');
  if(!window.L){slot.innerHTML='<div class="mapempty">地圖載入失敗，請檢查網路後重新整理。</div>';return}
  if(!map){
    slot.innerHTML='<div id="mapbox"></div>';
    map=L.map('mapbox',{zoomControl:true}).setView(town.center||[24.16,120.66],town.zoom||15);
    const tiles=L.tileLayer(CFG.tileUrl||'https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:CFG.tileAttribution||'© OpenStreetMap'});
    let bad=0;tiles.on('tileerror',()=>{if(++bad===3)toast(inClaude?'預覽看不到街道底圖，網站版就有':'街道底圖載入失敗，請檢查網路')});
    tiles.addTo(map);
    const Loc=L.Control.extend({onAdd(){const b=L.DomUtil.create('button','locbtn');b.type='button';b.title='我的位置';b.setAttribute('aria-label','我的位置');b.textContent='◎';L.DomEvent.on(b,'click',e=>{L.DomEvent.stop(e);locate(p=>{if(!p)return;if(meMarker)meMarker.remove();meMarker=L.circleMarker([p.lat,p.lng],{radius:8,color:'#fff',weight:3,fillColor:'#2a7de1',fillOpacity:1}).addTo(map).bindTooltip('你在這裡');map.setView([p.lat,p.lng],17)})});return b}});
    new Loc({position:'topright'}).addTo(map);
    if(pts.length>1)map.fitBounds(L.latLngBounds(pts.map(s=>[s.lat,s.lng])).pad(.1));
    map.on('popupopen',e=>{const b=e.popup.getElement().querySelector('[data-pop]');if(b)b.addEventListener('click',()=>openStore(b.dataset.pop))});
    map.on('click',e=>{if(EDIT&&placing){setXY(placing,e.latlng.lat,e.latlng.lng);placing=null;$('mapbox').classList.remove('placing')}});
  }
  if(mapLayer)mapLayer.remove();
  const group=(L.markerClusterGroup&&!EDIT)?L.markerClusterGroup({maxClusterRadius:36,showCoverageOnHover:false}):L.layerGroup();
  pts.filter(s=>mapType==='全部'||s.type===mapType).forEach(s=>{
    const done=ckOf(s.id).length,w=isWant(s.id);
    const icon=L.divIcon({className:'pinic',html:`<span class="pn${done?' d':w?' w':''}${s.approx?' ap':''}">${done?'✓':ico(s.type)}</span>`,iconSize:[34,34],iconAnchor:[17,17]});
    const m=L.marker([s.lat,s.lng],{icon,title:s.name,draggable:EDIT,keyboard:true})
      .bindPopup(`<b>${esc(s.name)}</b><br><span style="color:#6b665d">${esc(s.type)}${done?' · 已打卡 '+done+' 次':''}${s.approx?'<br>📍 約略位置，以現場為準':''}</span><button class="popbtn" data-pop="${s.id}">${done?'看紀錄 / 再打卡':'打卡'}</button><a class="poplink" target="_blank" rel="noopener" href="${esc(navUrl(s))}">★ Google 評分與評論</a>`);
    m._sid=s.id;
    if(EDIT)m.on('dragend',e=>{const p=e.target.getLatLng();setXY(s.id,p.lat,p.lng)});
    group.addLayer(m);
  });
  mapLayer=group.addTo(map);
  setTimeout(()=>map&&map.invalidateSize(),50);
}
$('unplacedList').addEventListener('click',e=>{const b=e.target.closest('[data-id]');if(b)openStore(b.dataset.id)});
function focusOnMap(s){show('map');setTimeout(()=>{if(!map)return;let mk=null;mapLayer.eachLayer(m=>{if(m._sid===s.id)mk=m});if(mk&&mapLayer.zoomToShowLayer)mapLayer.zoomToShowLayer(mk,()=>mk.openPopup());else{map.setView([s.lat,s.lng],18);mk&&mk.openPopup()}},150)}

/* ---------- 店家卡 ---------- */
function openStore(id){
  cur=town.stores.find(s=>s.id===id);if(!cur)return;
  if(map)map.closePopup();
  $('sName').textContent=cur.name;
  $('sMeta').textContent=[cur.dname||town.name,cur.type,cur.tag,cur.addr,cur.approx?'約略位置':''].filter(Boolean).join(' · ');
  const h=ckOf(id);$('sHist').textContent=h.length?`已打卡 ${h.length} 次，最近一次 ${h[0].date}`+(h[0].order?`，點了 ${h[0].order}`:'')+(h[0].note?`：「${h[0].note}」`:''):'還沒來過這家';
  $('sCheck').textContent=h.length?'再打卡一次':'打卡';
  $('sWant').textContent=isWant(id)?'取消想去':'加入想去';
  $('sG').href=navUrl(cur);$('sNav').href=dirUrl(cur);
  $('sOnMap').hidden=!hasXY(cur);
  const rp=issueUrl(`[${town.name}] 資訊有誤：${cur.name}`,`店家：${cur.name}（${cur.id}）\n哪裡有誤：\n`);$('sReport').href=rp||'#';$('sReport').hidden=!rp;
  $('sEdit').hidden=!EDIT;$('sPlace').textContent=hasXY(cur)?'重新標位置':'在地圖上標位置';
  if(!$('dStore').open)$('dStore').showModal();
}
$('sClose').addEventListener('click',()=>{$('dStore').close();if(location.hash.startsWith('#s-'))history.replaceState(null,'',location.pathname+location.search)});
$('sCheck').addEventListener('click',()=>{$('dStore').close();openCheck(cur.id)});
$('sWant').addEventListener('click',()=>{toggleWant(cur.id);$('sWant').textContent=isWant(cur.id)?'取消想去':'加入想去'});
$('sOnMap').addEventListener('click',()=>{$('dStore').close();focusOnMap(cur)});
$('sShare').addEventListener('click',async()=>{const u=shareUrl(cur),t=`${town.name}美食：${cur.name}`;if(navigator.share&&!inClaude){try{await navigator.share({title:t,url:u});return}catch(e){if(e.name==='AbortError')return}}copy(t+'\n'+u,'連結已複製')});
for(const d of['dStore','dCheck','dEdit'])$(d).addEventListener('click',e=>{if(e.target===$(d))$(d).close()});
function toggleWant(id){const k=wk(id);if(S.wants[k])delete S.wants[k];else S.wants[k]=true;persistWants();renderAll();toast(S.wants[k]?'已加入想去清單':'已從想去移除')}
function route(){const h=location.hash.slice(1);if(['list','map','pick','me'].includes(h)){show(h);return}const m=h.match(/^s-([\w-]+)$/);if(m&&town)openStore(m[1])}

/* ---------- 打卡 ---------- */
function drawStars(){$('stars').innerHTML=[1,2,3,4,5].map(i=>`<button type="button" class="${i<=rating?'on':''}" data-s="${i}" aria-label="${i} 顆星">★</button>`).join('')}
$('stars').addEventListener('click',e=>{const b=e.target.closest('[data-s]');if(b){rating=+b.dataset.s;drawStars()}});
function openCheck(id,existing){
  cur=town.stores.find(s=>s.id===id);if(!cur)return;editing=existing||null;
  $('cName').textContent=(existing?'編輯：':'打卡：')+cur.name;
  rating=existing?existing.rating||0:4;drawStars();
  $('cDate').value=existing?existing.date:today();$('cNote').value=existing?.note||'';$('cOrder').value=existing?.order||'';
  $('cPhoto').value='';photoBlob=null;
  const pv=$('cPrev');if(existing?.photo){pv.src=photoUrl(existing.photo);pv.style.display='block'}else{pv.removeAttribute('src');pv.style.display='none'}
  $('dCheck').showModal();
}
$('cCancel').addEventListener('click',()=>$('dCheck').close());
$('cPhoto').addEventListener('change',async e=>{
  const f=e.target.files[0];if(!f)return;
  try{photoBlob=await shrink(f,1200,.8);const pv=$('cPrev');pv.src=URL.createObjectURL(photoBlob);pv.style.display='block'}catch(err){toast('照片讀取失敗')}
});
function shrink(file,max,q){return new Promise((res,rej)=>{const img=new Image();img.onload=()=>{const s=Math.min(1,max/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.round(img.width*s);c.height=Math.round(img.height*s);c.getContext('2d').drawImage(img,0,0,c.width,c.height);c.toBlob(b=>b?res(b):rej(),'image/jpeg',q)};img.onerror=rej;img.src=URL.createObjectURL(file)})}
function blobToData(b){return new Promise(r=>{const fr=new FileReader();fr.onload=()=>r(fr.result);fr.readAsDataURL(b)})}
$('fCheck').addEventListener('submit',async e=>{
  e.preventDefault();const btn=$('cSave');btn.disabled=true;btn.textContent='儲存中…';
  try{
    const before=earned();
    let photo=editing?.photo||'';
    if(photoBlob){
      photo='';
      if(assets){try{photo=(await assets.upload(photoBlob)).id}catch(err){}}
      if(!photo)photo=await blobToData(await shrink(new File([photoBlob],'p.jpg'),640,.72));
    }
    const id=editing?editing.id:'c'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
    const c={id,town:cur.town||town.id,store:cur.id,name:cur.name,date:$('cDate').value||today(),ts:editing?editing.ts:Date.now(),rating,order:$('cOrder').value.trim(),note:$('cNote').value.trim(),photo};
    S.checkins[id]=c;
    const k=wk(cur.id);if(!editing&&S.wants[k]){delete S.wants[k];persistWants()}
    saveLocal();
    if(db&&uid){try{await db.doc(`data/users/${uid}/checkins/${id}`).set(c)}catch(err){toast('雲端同步失敗，已先存在這台裝置')}}
    $('dCheck').close();renderAll();
    const newB=earned().filter(b=>!before.includes(b));
    toast(newB.length?'解鎖徽章：'+newB.join('、'):editing?'已更新':'打卡成功！'+cur.name);
  }finally{btn.disabled=false;btn.textContent='完成打卡'}
});
async function removeCheck(id){
  delete S.checkins[id];saveLocal();renderAll();toast('已刪除');
  if(db&&uid){try{await db.doc(`data/users/${uid}/checkins/${id}`).delete()}catch(e){}}
}
async function persistWants(){saveLocal();if(db&&uid){try{await db.doc(`data/users/${uid}/prefs/wants`).set({w:S.wants})}catch(e){}}}

/* ---------- 吃什麼、路線 ---------- */
$('pickGo').addEventListener('click',()=>{
  let pool=town.stores.filter(s=>pickType==='全部'||s.type===pickType);
  if($('pickNew').checked){const fresh=pool.filter(s=>!ckOf(s.id).length);if(fresh.length)pool=fresh;else toast('這類你全吃過了，改從全部挑')}
  if(!pool.length){toast('沒有可以挑的店');return}
  const final=pool[Math.floor(Math.random()*pool.length)];
  const still=matchMedia('(prefers-reduced-motion: reduce)').matches;let i=0;$('pickGo').disabled=true;
  const tick=()=>{ if(still||i>=14){picked=final;$('pickRes').textContent=final.name;$('pickSub').textContent=final.type+(ckOf(final.id).length?' · 你來過':' · 還沒吃過');$('pickOpen').hidden=false;$('pickGo').disabled=false;$('pickGo').textContent='再選一次';return}
    $('pickRes').textContent=pool[Math.floor(Math.random()*pool.length)].name;i++;setTimeout(tick,50+i*12)};
  tick();
});
$('pickOpen').addEventListener('click',()=>picked&&openStore(picked.id));
const THEMES=[
  ['米其林必比登','台中入選必比登的平價好味道',s=>(s.tag||'').includes('必比登')],
  ['米糕巡禮','海線最有名的筒仔米糕，一家一家比',['米糕']],
  ['肉圓之旅','在地肉圓，一次吃遍比比看',['肉圓']],
  ['古早味小吃','炸粿、包子、麻糬，老街邊走邊吃',['小吃','炸物點心','包子饅頭']],
  ['麵食控','擀麵、牛肉麵、餛飩麵',['麵食']],
  ['甜點咖啡下午茶','吃飽了來杯咖啡和甜點',['咖啡','甜點冰品']],
  ['素食一日','整天都吃素也很滿足',['素食']],
];
function renderThemes(){
  $('themes').innerHTML=THEMES.map(([n,d,ts])=>{const all=town.stores.filter(typeof ts==='function'?ts:s=>ts.includes(s.type));if(all.length<2)return '';const done=all.filter(s=>ckOf(s.id).length).length;const list=orderRoute(all.filter(s=>!ckOf(s.id).length)).slice(0,6);
    return `<div class="theme"><div class="th"><b>${esc(n)}</b><span>${done}/${all.length}</span></div><p class="small">${esc(d)}</p><div class="bar"><i style="width:${done/all.length*100}%"></i></div><p class="tl">${list.length?list.map(s=>`<button class="linkbtn" data-id="${s.id}">${esc(s.name)}</button>`).join(' → '):'全部吃過了！'}</p>${list.length?`<a class="btn" target="_blank" rel="noopener" href="${esc(routeUrl(list))}">導航這條路線（${list.length} 站）</a>`:''}</div>`}).join('');
}
$('themes').addEventListener('click',e=>{const b=e.target.closest('[data-id]');if(b)openStore(b.dataset.id)});
function renderRoute(){
  const w=orderRoute(town.stores.filter(s=>isWant(s.id))).slice(0,10);
  $('route').innerHTML=w.length?w.map(s=>`<li>${esc(s.name)} <button data-rm="${s.id}" aria-label="從路線移除">移除</button></li>`).join(''):'<li class="small" style="list-style:none;margin-left:-1.4em">還沒有想去的店。在店家頁按「加入想去」。</li>';
  const go=$('routeGo');
  if(w.length){go.href=routeUrl(w);go.removeAttribute('aria-disabled');go.style.opacity=1}
  else{go.removeAttribute('href');go.setAttribute('aria-disabled','true');go.style.opacity=.5}
}
$('route').addEventListener('click',e=>{const b=e.target.closest('[data-rm]');if(b)toggleWant(b.dataset.rm)});

/* ---------- 我的 ---------- */
const BADGES=[
  ['初次打卡','第一次打卡',(sh,ck)=>ck.length>=1],
  ['小吃新手','吃過 5 家',sh=>sh.size>=5],
  ['在地吃貨','吃過 20 家',sh=>sh.size>=20],
  ['美食達人','吃過 50 家',sh=>sh.size>=50],
  ['米糕達人','所有米糕店',sh=>allOf('米糕',sh)],
  ['肉圓控','所有肉圓店',sh=>allOf('肉圓',sh)],
  ['素食探險家','3 家素食',sh=>cnt('素食',sh)>=3],
  ['咖啡巡禮','3 家咖啡',sh=>cnt('咖啡',sh)>=3],
  ['甜點胃','3 家甜點冰品',sh=>cnt('甜點冰品',sh)>=3],
  ['回頭客','同一家來 3 次',(sh,ck)=>Object.values(ck.reduce((a,c)=>(a[c.store]=(a[c.store]||0)+1,a),{})).some(n=>n>=3)],
  ['美食評論家','寫 10 篇心得',(sh,ck)=>ck.filter(c=>c.note).length>=10],
  ['跨區美食家','吃過 5 個行政區',sh=>new Set([...sh].map(i=>BYID[i]?.town).filter(Boolean)).size>=5],
  ['必比登收集者','吃過 5 家米其林必比登',sh=>[...sh].filter(i=>(BYID[i]?.tag||'').includes('必比登')).length>=5],
  ['全區制霸','這一區每一家都吃過',sh=>!ALL(town)&&town.stores.every(s=>sh.has(s.id))],
];
const cnt=(t,sh)=>town.stores.filter(s=>s.type===t&&sh.has(s.id)).length;
const allOf=(t,sh)=>{const a=town.stores.filter(s=>s.type===t);return a.length>0&&a.every(s=>sh.has(s.id))};
const mine=()=>Object.values(S.checkins).filter(c=>ALL(town)||c.town===town.id);
function earned(){const ck=mine(),sh=new Set(ck.map(c=>c.store));return BADGES.filter(b=>b[2](sh,ck)).map(b=>b[0])}
function renderMe(){
  const ck=mine().sort((a,b)=>b.date.localeCompare(a.date)||b.ts-a.ts);
  const sh=new Set(ck.map(c=>c.store)),n=town.stores.length;
  const rated=ck.filter(c=>c.rating);const avg=rated.length?(rated.reduce((a,c)=>a+c.rating,0)/rated.length).toFixed(1):'–';
  $('stats').innerHTML=[[sh.size+' 家','已吃過的店'],[Math.round(n?sh.size/n*100:0)+'%',(ALL(town)?'全台中':town.name)+'制霸進度'],[ck.length+' 次','打卡總次數'],[avg,'平均評分']].map(([b,s])=>`<div class="stat"><b>${b}</b><span>${s}</span></div>`).join('');
  const got=earned();
  const BI={'初次打卡':'🎉','小吃新手':'🥢','在地吃貨':'😋','美食達人':'🏆','米糕達人':'🍚','肉圓控':'🥟','素食探險家':'🥬','咖啡巡禮':'☕','甜點胃':'🍰','回頭客':'🔁','美食評論家':'✍️','跨區美食家':'🗺️','必比登收集者':'⭐','全區制霸':'👑'};
  $('badges').innerHTML=BADGES.map(b=>`<div class="badge${got.includes(b[0])?' on':''}"><span class="bi">${BI[b[0]]||'🏅'}</span><b>${b[0]}</b><small>${b[1]}</small></div>`).join('');
  $('catbar').innerHTML=town.types.slice(1).map(c=>{const all=town.stores.filter(s=>s.type===c),d=all.filter(s=>sh.has(s.id)).length;return `<div><span>${esc(c)}</span><span class="bar"><i style="width:${d/all.length*100}%"></i></span><span>${d}/${all.length}</span></div>`}).join('');
  $('log').innerHTML=ck.length?ck.map(c=>{const p=c.photo,sp=p?'':' style="grid-column:span 2"';return `<div class="entry">${p?`<img src="${esc(photoUrl(p))}" alt="" loading="lazy">`:''}<div class="b"${sp}><div class="t">${esc(c.name)}</div><div class="small">${esc(c.date)} ${c.rating?`<span class="stars">${'★'.repeat(c.rating)}</span>`:''}</div>${c.order?`<div class="small">點了：${esc(c.order)}</div>`:''}${c.note?`<div>${esc(c.note)}</div>`:''}</div><div class="acts"${sp}><button data-sh="${esc(c.id)}">分享</button><button data-ed="${esc(c.id)}">編輯</button><button data-del="${esc(c.id)}">刪除</button></div></div>`}).join(''):'<div class="empty">還沒有打卡紀錄。到「店家」選一間，吃完按打卡！</div>';
}
let pendingDel=null;
$('log').addEventListener('click',e=>{
  const d=e.target.closest('[data-del]'),ed=e.target.closest('[data-ed]'),sh=e.target.closest('[data-sh]');
  if(d){if(pendingDel===d.dataset.del){removeCheck(d.dataset.del);pendingDel=null}else{pendingDel=d.dataset.del;d.textContent='確定刪除？';setTimeout(()=>{if(pendingDel===d.dataset.del){pendingDel=null;d.textContent='刪除'}},3000)}}
  if(ed){const c=S.checkins[ed.dataset.ed];if(c)openCheck(c.store,c)}
  if(sh){const c=S.checkins[sh.dataset.sh];if(c){const s=town.stores.find(x=>x.id===c.store);copy(`我在${s?.dname||town.name}吃了「${c.name}」${c.rating?' '+'★'.repeat(c.rating):''}\n${c.order?'點了：'+c.order+'\n':''}${c.note?c.note+'\n':''}${s?shareUrl(s):''}`,'打卡內容已複製，可以貼到 LINE 或 IG')}}
});
const backup=()=>JSON.stringify({v:1,app:'foodmap',at:new Date().toISOString(),checkins:S.checkins,wants:S.wants});
$('bkCopy').addEventListener('click',()=>copy(btoa(unescape(encodeURIComponent(backup()))),'備份碼已複製，請存到記事本或傳給自己'));
$('bkFile').addEventListener('click',()=>{if(!download('美食打卡備份-'+today()+'.json',backup()))toast('這裡不能下載，請改用複製備份碼')});
$('bkShow').addEventListener('click',()=>{$('bkBox').hidden=!$('bkBox').hidden});
$('bkDo').addEventListener('click',()=>{
  try{const raw=$('bkText').value.trim();const d=JSON.parse(raw.startsWith('{')?raw:decodeURIComponent(escape(atob(raw))));
    const n=Object.keys(d.checkins||{}).filter(k=>!S.checkins[k]).length;
    Object.assign(S.checkins,d.checkins||{});Object.assign(S.wants,d.wants||{});saveLocal();
    if(db&&uid){Object.values(d.checkins||{}).forEach(c=>db.doc(`data/users/${uid}/checkins/${c.id}`).set(c).catch(()=>{}));persistWants()}
    $('bkText').value='';$('bkBox').hidden=true;renderAll();toast('還原完成，新增 '+n+' 筆紀錄')}
  catch(e){toast('備份內容看起來不完整，請重新複製')}
});

/* ---------- 編輯模式（?edit=1） ---------- */
function setupEdit(){
  $('editbar').hidden=false;updEditInfo();
  $('typeList').innerHTML=town.types.slice(1).map(t=>`<option value="${esc(t)}">`).join('');
  $('edAdd').addEventListener('click',()=>{cur=null;$('eTitle').textContent='新增店家';$('eName').value='';$('eType').value='';$('eHint').hidden=false;$('dEdit').showModal()});
  $('sRename').addEventListener('click',()=>{$('dStore').close();$('eTitle').textContent='修改店家';$('eName').value=cur.name;$('eType').value=cur.type;$('eHint').hidden=true;$('dEdit').showModal()});
  $('eCancel').addEventListener('click',()=>$('dEdit').close());
  $('fEdit').addEventListener('submit',e=>{e.preventDefault();const name=$('eName').value.trim(),ty=$('eType').value.trim()||'小吃';if(!name)return;
    if(cur&&$('eTitle').textContent==='修改店家'){cur.name=name;cur.type=ty}
    else{const pre=(town.stores[0]?.id||'xx').replace(/\d+$/,'');const max=Math.max(0,...town.stores.map(s=>+(s.id.match(/\d+$/)||[0])[0]));const s={id:pre+String(max+1).padStart(3,'0'),name,cat:'新增店家',type:ty};town.stores.push(s);cur=s;startPlace(s.id)}
    saveDraft();$('dEdit').close();buildTypes();renderAll()});
  $('sPlace').addEventListener('click',()=>{$('dStore').close();startPlace(cur.id)});
  $('edExport').addEventListener('click',()=>{const out={...town};delete out.types;out.stores=town.stores.map(({town:_t,dname:_d,...x})=>x);delete out.zoom;const txt=JSON.stringify(out,null,1);copy(txt,'stores.json 已複製');download('stores.json',txt)});
  $('edReset').addEventListener('click',()=>{if($('edReset').dataset.sure){lsSet(LS+'.edit.'+town.id,null);location.reload()}else{$('edReset').dataset.sure=1;$('edReset').textContent='確定放棄？';setTimeout(()=>{delete $('edReset').dataset.sure;$('edReset').textContent='放棄修改'},3000)}});
}
function startPlace(id){placing=id;show('map');setTimeout(()=>{$('mapbox')?.classList.add('placing');const s=town.stores.find(x=>x.id===id);toast('在地圖上點一下「'+(s?.name||'')+'」的位置')},200)}
function setXY(id,lat,lng){const s=town.stores.find(x=>x.id===id);if(!s)return;s.lat=+lat.toFixed(6);s.lng=+lng.toFixed(6);s.src='manual';saveDraft();renderAll();toast('已標好：'+s.name)}
function saveDraft(){lsSet(LS+'.edit.'+town.id,JSON.stringify(town.stores));updEditInfo()}
function updEditInfo(){if(!town)return;const n=town.stores.filter(hasXY).length;$('editInfo').textContent=` 已標位置 ${n} / ${town.stores.length}。改完按「匯出資料」，把 stores.json 交給 Claude 上線。`}

/* ---------- 分頁 ---------- */
function show(v){document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-selected',b.dataset.v===v));['list','map','pick','me'].forEach(x=>$('v-'+x).hidden=x!==v);scrollTo(0,0);if(v==='map')renderMap()}
document.querySelector('nav').addEventListener('click',e=>{const b=e.target.closest('[data-v]');if(b)show(b.dataset.v)});

/* ---------- 雲端同步（只在 Claude 預覽裡） ---------- */
async function connect(){
  const sync=$('sync');sync.textContent=navigator.onLine===false?'離線中，紀錄照常儲存':'紀錄存在這台裝置';
  addEventListener('offline',()=>sync.textContent='離線中，紀錄照常儲存');addEventListener('online',()=>sync.textContent='紀錄存在這台裝置');
  if(!inClaude)return;
  try{
    const [d,u,a]=await Promise.all([claude.use('db'),claude.use('user'),claude.use('assets')]);
    assets=a;if(!d||!u)return;
    uid=await u.id();if(!uid)return;db=d;
    $('bkNote').textContent='打卡紀錄已同步到你的帳號。備份碼可以帶到網站版使用。';
    const timer=setTimeout(()=>{sync.textContent='雲端連線較慢，先用本機資料'},10000);
    db.collection(`data/users/${uid}/checkins`).onSnapshot(snap=>{
      clearTimeout(timer);
      const remote={};snap.docs.forEach(x=>{const v=x.data();if(v&&v.id)remote[v.id]={...v}});
      if(snap.metadata?.fromCache){S.checkins={...S.checkins,...remote}}
      else{
        if(!migrated){migrated=true;Object.values(S.checkins).forEach(c=>{if(!remote[c.id]){remote[c.id]=c;db.doc(`data/users/${uid}/checkins/${c.id}`).set(c).catch(()=>{})}})}
        S.checkins=remote;sync.textContent='已同步到雲端';
      }
      saveLocal();renderAll();
    },()=>{clearTimeout(timer);sync.textContent='雲端無法連線，存在這台裝置'});
    db.doc(`data/users/${uid}/prefs/wants`).onSnapshot(s=>{if(s.exists){S.wants={...S.wants,...(s.data().w||{})};saveLocal();renderAll()}},()=>{});
  }catch(e){}
}

/* ---------- 安裝到主畫面（PWA） ---------- */
let deferred=null;
function setupInstall(){
  if(inClaude)return;
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
  const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
  if(standalone||lsGet(LS+'.noinstall'))return;
  addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;$('install').classList.add('on')});
  if(/iphone|ipad|ipod/i.test(navigator.userAgent)){$('installTxt').textContent='iPhone：按 Safari 下方的「分享」，再選「加入主畫面」';$('installBtn').textContent='知道了';$('install').classList.add('on')}
}
$('installBtn').addEventListener('click',async()=>{if(deferred){deferred.prompt();await deferred.userChoice;deferred=null}$('install').classList.remove('on');lsSet(LS+'.noinstall','1')});
$('installX').addEventListener('click',()=>{$('install').classList.remove('on');lsSet(LS+'.noinstall','1')});

init().catch(()=>{$('list').innerHTML='<div class="empty">店家資料載入失敗，請重新整理</div>'});
addEventListener('claude:export',e=>e.detail.setRows('#list',town?town.stores.map(s=>({店名:s.name,類型:s.type,打卡次數:String(ckOf(s.id).length),想去:isWant(s.id)?'是':''})):[]));
}
