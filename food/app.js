{
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LS='foodmap.v1';
const inClaude=!!window.claude?.use;
let towns=[],town=null,type='全部',filt='全部',sortBy='def',cur=null,rating=4,photoBlob=null,editing=null,here=null;
let pickType='全部',picked=null,map=null,mapLayer=null,mapType='全部';
// S.checkins {id:{id,town,store,name,date,ts,rating,order,note,photo}}  S.wants {"town:store":true}
let S={checkins:{},wants:{}};
let db=null,assets=null,uid=null,migrated=false;

function loadLocal(){try{const d=JSON.parse(localStorage.getItem(LS)||'null');if(d){S.checkins=d.checkins||{};S.wants=d.wants||{}}}catch(e){}}
function saveLocal(){try{localStorage.setItem(LS,JSON.stringify(S))}catch(e){toast('裝置空間不足，照片太多了嗎？')}}
loadLocal();

function toast(t){const e=$('toast');e.textContent=t;e.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove('on'),2200)}
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const ckOf=sid=>Object.values(S.checkins).filter(c=>c.town===town.id&&c.store===sid).sort((a,b)=>b.date.localeCompare(a.date)||b.ts-a.ts);
const isWant=sid=>!!S.wants[town.id+':'+sid];
const photoUrl=p=>p?(p.startsWith('data:')?p:'/_blob/'+encodeURIComponent(p)):'';
const place=s=>(town.county||'')+town.name+'區 '+s.name;
const gq=s=>s.lat!=null?s.lat+','+s.lng:place(s);
const navUrl=s=>{if(s.cid){try{return 'https://www.google.com/maps?cid='+BigInt('0x'+s.cid).toString()}catch(e){}}return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(place(s))};
const gStar=s=>s.g?'Google ★'+s.g.toFixed(1)+(s.gn?' ('+s.gn.toLocaleString()+')':''):'';
function dist(a,b){const R=6371e3,r=x=>x*Math.PI/180,dl=r(b.lat-a.lat),dn=r(b.lng-a.lng);const h=Math.sin(dl/2)**2+Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(dn/2)**2;return 2*R*Math.asin(Math.sqrt(h))}
const fmtD=m=>m<1000?Math.round(m/10)*10+' 公尺':(m/1000).toFixed(1)+' 公里';
async function copy(t,msg){try{await navigator.clipboard.writeText(t);toast(msg||'已複製')}catch(e){toast('無法複製，請長按選取')}}

/* ---------- towns ---------- */
async function init(){
  try{towns=await (await fetch('towns/index.json')).json()}catch(e){towns=[{id:'qingshui',name:'清水'}]}
  $('town').innerHTML=towns.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')+'<option disabled>更多鄉鎮準備中…</option>';
  let saved='';try{saved=localStorage.getItem(LS+'.town')||''}catch(e){}
  await pickTown(towns.some(t=>t.id===saved)?saved:towns[0].id);
  connect();setupInstall();
}
async function pickTown(id){
  $('town').value=id;try{localStorage.setItem(LS+'.town',id)}catch(e){}
  town=await (await fetch('towns/'+id+'/stores.json')).json();
  const ts=new Set(town.stores.map(s=>s.type));town.types=['全部',...(town.typeOrder||[]).filter(t=>ts.has(t)),...[...ts].filter(t=>!(town.typeOrder||[]).includes(t))];
  $('title').textContent=town.name+'美食打卡';document.title=town.name+'美食打卡地圖';
  $('mapnote').textContent=[town.source,town.note,'地圖資料 © OpenStreetMap 貢獻者'].filter(Boolean).join('。');
  type=pickType=mapType='全部';town.roads=null;
  try{const r=await fetch('towns/'+id+'/roads.json');if(r.ok)town.roads=await r.json()}catch(e){}
  if(map){map.remove();map=null}
  renderAll();
}
$('town').addEventListener('change',e=>pickTown(e.target.value));

function renderAll(){renderProg();renderChips();renderList();renderMe();renderRoute();if(!$('v-map').hidden)renderMap()}
function renderProg(){
  const done=town.stores.filter(s=>ckOf(s.id).length).length,n=town.stores.length;
  $('pnum').textContent=done+' / '+n;$('pbar').style.width=(n?done/n*100:0)+'%';
}

/* ---------- list ---------- */
const FILTERS=['全部','未打卡','已打卡','想去'];
const chipHtml=(arr,on,key)=>arr.map(c=>`<button class="chip" aria-pressed="${c===on}" data-${key}="${esc(c)}">${esc(c)}</button>`).join('');
function renderChips(){
  $('types').innerHTML=chipHtml(town.types,type,'t');
  $('filters').innerHTML=chipHtml(FILTERS,filt,'f');
  $('pickTypes').innerHTML=chipHtml(town.types,pickType,'p');
  $('mapcats').innerHTML=chipHtml(town.types,mapType,'m');
}
$('types').addEventListener('click',e=>{const b=e.target.closest('[data-t]');if(b){type=b.dataset.t;renderChips();renderList()}});
$('filters').addEventListener('click',e=>{const b=e.target.closest('[data-f]');if(b){filt=b.dataset.f;renderChips();renderList()}});
$('pickTypes').addEventListener('click',e=>{const b=e.target.closest('[data-p]');if(b){pickType=b.dataset.p;renderChips()}});
$('mapcats').addEventListener('click',e=>{const b=e.target.closest('[data-m]');if(b){mapType=b.dataset.m;renderChips();renderMap()}});
$('q').addEventListener('input',renderList);
$('sort').addEventListener('change',e=>{sortBy=e.target.value;if(sortBy==='near')locate(renderList);else renderList()});
function locate(cb){
  if(!navigator.geolocation){toast('這個裝置不能定位');return}
  navigator.geolocation.getCurrentPosition(p=>{here={lat:p.coords.latitude,lng:p.coords.longitude};cb()},()=>{toast(inClaude?'在這個預覽裡不能定位，安裝成App後就可以':'沒有拿到定位，請允許位置權限');$('sort').value=sortBy='def';cb()},{enableHighAccuracy:true,timeout:10000});
}
const myRate=sid=>{const c=ckOf(sid).filter(x=>x.rating);return c.length?c.reduce((a,x)=>a+x.rating,0)/c.length:0};
function renderList(){
  const q=$('q').value.trim().toLowerCase();
  let rows=town.stores.filter(s=>{
    const n=ckOf(s.id).length;
    if(type!=='全部'&&s.type!==type)return false;
    if(q&&!(s.name.toLowerCase().includes(q)||s.type.includes(q)))return false;
    return filt==='全部'||filt==='未打卡'&&!n||filt==='已打卡'&&n||filt==='想去'&&isWant(s.id);
  });
  if(sortBy==='name')rows.sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant'));
  if(sortBy==='rate')rows.sort((a,b)=>myRate(b.id)-myRate(a.id));
  if(sortBy==='g')rows.sort((a,b)=>(b.g||0)-(a.g||0)||(b.gn||0)-(a.gn||0));
  if(sortBy==='pop')rows.sort((a,b)=>(b.gn||0)-(a.gn||0));
  if(sortBy==='near'&&here)rows.sort((a,b)=>(a.lat!=null?dist(here,a):1e9)-(b.lat!=null?dist(here,b):1e9));
  $('list').innerHTML=rows.length?rows.map(s=>{const n=ckOf(s.id).length,r=myRate(s.id);
    const meta=[s.type,gStar(s),n?'打卡 '+n+' 次':'',r?'我的 ★'+r.toFixed(1):'',isWant(s.id)?'想去':'',here&&s.lat!=null?fmtD(dist(here,s)):''].filter(Boolean).join(' · ');
    return `<div class="store"><div class="info" data-id="${s.id}" role="button" tabindex="0"><div class="nm">${esc(s.name)}${s.tag?`<span class="tag">${esc(s.tag)}</span>`:''}</div><div class="meta">${esc(meta)}</div></div><button class="ck${n?' done':''}" data-ck="${s.id}">${n?'✓ 再打卡':'打卡'}</button></div>`}).join(''):'<div class="empty">沒有符合的店家</div>';
}
$('list').addEventListener('click',e=>{const i=e.target.closest('[data-id]'),c=e.target.closest('[data-ck]');if(c)openCheck(c.dataset.ck);else if(i)openStore(i.dataset.id)});
$('list').addEventListener('keydown',e=>{if(e.key==='Enter'){const i=e.target.closest('[data-id]');if(i)openStore(i.dataset.id)}});

/* ---------- map ---------- */
function renderMap(){
  const slot=$('mapslot');const pts=town.stores.filter(s=>s.lat!=null);
  if(!window.L||!pts.length){if(map){map.remove();map=null}slot.innerHTML=`<div class="mapempty"><div><b>真實地圖位置整理中</b><br>先用「店家」清單，每家店都可以直接開 Google 地圖導航。</div></div>`;return}
  if(!map){
    slot.innerHTML='<div id="mapbox"></div>';
    map=L.map('mapbox',{zoomControl:true,attributionControl:true}).setView(town.center||[pts[0].lat,pts[0].lng],16);
    if(town.roads)L.geoJSON(town.roads,{style:f=>({color:f.properties?.major?'#f6c11b':'#c9c2b2',weight:f.properties?.major?6:3,opacity:.95})}).addTo(map);
    const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'});
    let bad=0;tiles.on('tileerror',()=>{if(++bad===3)toast(inClaude?'這個預覽看不到街道底圖，網站版就有':'街道底圖載入失敗，請檢查網路')});
    tiles.addTo(map);
    map.fitBounds(L.latLngBounds(pts.map(s=>[s.lat,s.lng])).pad(.08));
    map.on('popupopen',e=>{const b=e.popup.getElement().querySelector('[data-pop]');if(b)b.addEventListener('click',()=>openStore(b.dataset.pop))});
  }
  if(mapLayer)mapLayer.remove();
  mapLayer=L.layerGroup(pts.filter(s=>mapType==='全部'||s.type===mapType).map(s=>{
    const done=ckOf(s.id).length,w=isWant(s.id);
    return L.circleMarker([s.lat,s.lng],{radius:done?9:8,color:'#1b1a18',weight:2,fillColor:done?'#1f9d55':w?'#e5531a':'#f6c11b',fillOpacity:1})
      .bindPopup(`<b>${esc(s.name)}</b><br><span style="color:#6b665d">${esc(s.type)}${s.g?' · ★'+s.g.toFixed(1):''}${done?' · 已打卡 '+done+' 次':''}</span><button class="popbtn" data-pop="${s.id}">${done?'看紀錄 / 再打卡':'打卡'}</button>`)
      .bindTooltip(s.name,{direction:'top',offset:[0,-8]});
  })).addTo(map);
  setTimeout(()=>map&&map.invalidateSize(),50);
}
function focusOnMap(s){show('map');setTimeout(()=>{if(!map)return;map.setView([s.lat,s.lng],18);mapLayer.eachLayer(m=>{const p=m.getLatLng();if(p.lat===s.lat&&p.lng===s.lng)m.openPopup()})},120)}

/* ---------- store sheet ---------- */
function openStore(id){
  cur=town.stores.find(s=>s.id===id);if(!cur)return;
  if(map)map.closePopup();
  $('sName').textContent=cur.name;
  $('sMeta').textContent=[cur.type,gStar(cur),cur.addr,cur.approx?'約略位置':'',cur.tag].filter(Boolean).join(' · ');
  const h=ckOf(id);$('sHist').textContent=h.length?`已打卡 ${h.length} 次，最近一次 ${h[0].date}`+(h[0].order?`，點了 ${h[0].order}`:'')+(h[0].note?`：「${h[0].note}」`:''):'還沒來過這家';
  $('sCheck').textContent=h.length?'再打卡一次':'打卡';
  $('sWant').textContent=isWant(id)?'取消想去':'加入想去';
  $('sNav').href=navUrl(cur);
  $('sOnMap').hidden=cur.lat==null;
  $('dStore').showModal();
}
$('sClose').addEventListener('click',()=>$('dStore').close());
$('sCheck').addEventListener('click',()=>{$('dStore').close();openCheck(cur.id)});
$('sWant').addEventListener('click',()=>{toggleWant(cur.id);$('sWant').textContent=isWant(cur.id)?'取消想去':'加入想去'});
$('sOnMap').addEventListener('click',()=>{$('dStore').close();focusOnMap(cur)});
for(const d of['dStore','dCheck'])$(d).addEventListener('click',e=>{if(e.target===$(d))$(d).close()});
function toggleWant(id){const k=town.id+':'+id;if(S.wants[k])delete S.wants[k];else S.wants[k]=true;persistWants();renderAll();toast(S.wants[k]?'已加入想去清單':'已從想去移除')}

/* ---------- check-in ---------- */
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
    const c={id,town:town.id,store:cur.id,name:cur.name,date:$('cDate').value||today(),ts:editing?editing.ts:Date.now(),rating,order:$('cOrder').value.trim(),note:$('cNote').value.trim(),photo};
    S.checkins[id]=c;
    const k=town.id+':'+cur.id;if(!editing&&S.wants[k]){delete S.wants[k];persistWants()}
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

/* ---------- pick + route ---------- */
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
function routeStores(){
  let w=town.stores.filter(s=>isWant(s.id));
  const geo=w.filter(s=>s.lat!=null),rest=w.filter(s=>s.lat==null);
  if(geo.length>1){const out=[geo.shift()];while(geo.length){const l=out.at(-1);geo.sort((a,b)=>dist(l,a)-dist(l,b));out.push(geo.shift())}w=out.concat(rest)}
  return w.slice(0,10);
}
function renderRoute(){
  const w=routeStores();
  $('route').innerHTML=w.length?w.map(s=>`<li>${esc(s.name)} <button data-rm="${s.id}" aria-label="從路線移除">移除</button></li>`).join(''):'<li class="small" style="list-style:none;margin-left:-1.4em">還沒有想去的店。在店家頁按「加入想去」。</li>';
  const go=$('routeGo');
  if(w.length){const d=w.at(-1),mid=w.slice(0,-1);go.href='https://www.google.com/maps/dir/?api=1&travelmode=walking&destination='+encodeURIComponent(gq(d))+(mid.length?'&waypoints='+encodeURIComponent(mid.map(gq).join('|')):'');go.removeAttribute('aria-disabled');go.style.opacity=1}
  else{go.removeAttribute('href');go.setAttribute('aria-disabled','true');go.style.opacity=.5}
}
$('route').addEventListener('click',e=>{const b=e.target.closest('[data-rm]');if(b)toggleWant(b.dataset.rm)});

/* ---------- me ---------- */
const BADGES=[
  ['初次打卡','第一次打卡',(sh,ck)=>ck.length>=1],
  ['小吃新手','吃過 5 家',sh=>sh.size>=5],
  ['在地吃貨','吃過 20 家',sh=>sh.size>=20],
  ['美食達人','吃過 50 家',sh=>sh.size>=50],
  ['米糕達人','所有米糕店',sh=>allOf('米糕',sh)],
  ['肉圓控','所有肉圓店',sh=>allOf('肉圓',sh)],
  ['素食探險家','3 家素食',sh=>cnt('素食',sh)>=3],
  ['咖啡巡禮','3 家咖啡',sh=>cnt('咖啡',sh)>=3],
  ['甜點胃','3 家冰品甜點',sh=>cnt('冰品甜點',sh)>=3],
  ['回頭客','同一家來 3 次',(sh,ck)=>Object.values(ck.reduce((a,c)=>(a[c.store]=(a[c.store]||0)+1,a),{})).some(n=>n>=3)],
  ['美食評論家','寫 10 篇心得',(sh,ck)=>ck.filter(c=>c.note).length>=10],
  ['全鎮制霸','每一家都吃過',sh=>sh.size>=town.stores.length],
];
const cnt=(t,sh)=>town.stores.filter(s=>s.type===t&&sh.has(s.id)).length;
const allOf=(t,sh)=>{const a=town.stores.filter(s=>s.type===t);return a.length>0&&a.every(s=>sh.has(s.id))};
function mine(){return Object.values(S.checkins).filter(c=>c.town===town.id)}
function earned(){const ck=mine(),sh=new Set(ck.map(c=>c.store));return BADGES.filter(b=>b[2](sh,ck)).map(b=>b[0])}
function renderMe(){
  const ck=mine().sort((a,b)=>b.date.localeCompare(a.date)||b.ts-a.ts);
  const sh=new Set(ck.map(c=>c.store)),n=town.stores.length;
  const rated=ck.filter(c=>c.rating);const avg=rated.length?(rated.reduce((a,c)=>a+c.rating,0)/rated.length).toFixed(1):'–';
  $('stats').innerHTML=[[sh.size+' 家','已吃過的店'],[Math.round(n?sh.size/n*100:0)+'%',town.name+'制霸進度'],[ck.length+' 次','打卡總次數'],[avg,'平均評分']].map(([b,s])=>`<div class="stat"><b>${b}</b><span>${s}</span></div>`).join('');
  const got=earned();
  $('badges').innerHTML=BADGES.map(b=>`<div class="badge${got.includes(b[0])?' on':''}"><b>${b[0]}</b><small>${b[1]}</small></div>`).join('');
  $('catbar').innerHTML=town.types.slice(1).map(c=>{const all=town.stores.filter(s=>s.type===c),d=all.filter(s=>sh.has(s.id)).length;return `<div><span>${esc(c)}</span><span class="bar"><i style="width:${d/all.length*100}%"></i></span><span>${d}/${all.length}</span></div>`}).join('');
  $('log').innerHTML=ck.length?ck.map(c=>{const p=c.photo,sp=p?'':' style="grid-column:span 2"';return `<div class="entry">${p?`<img src="${esc(photoUrl(p))}" alt="">`:''}<div class="b"${sp}><div class="t">${esc(c.name)}</div><div class="small">${esc(c.date)} ${c.rating?`<span class="stars">${'★'.repeat(c.rating)}</span>`:''}</div>${c.order?`<div class="small">點了：${esc(c.order)}</div>`:''}${c.note?`<div>${esc(c.note)}</div>`:''}</div><div class="acts"${sp}><button data-sh="${esc(c.id)}">分享</button><button data-ed="${esc(c.id)}">編輯</button><button data-del="${esc(c.id)}">刪除</button></div></div>`}).join(''):'<div class="empty">還沒有打卡紀錄。到「店家」選一間，吃完按打卡！</div>';
}
let pendingDel=null;
$('log').addEventListener('click',e=>{
  const d=e.target.closest('[data-del]'),ed=e.target.closest('[data-ed]'),sh=e.target.closest('[data-sh]');
  if(d){if(pendingDel===d.dataset.del){removeCheck(d.dataset.del);pendingDel=null}else{pendingDel=d.dataset.del;d.textContent='確定刪除？';setTimeout(()=>{if(pendingDel===d.dataset.del){pendingDel=null;d.textContent='刪除'}},3000)}}
  if(ed){const c=S.checkins[ed.dataset.ed];if(c)openCheck(c.store,c)}
  if(sh){const c=S.checkins[sh.dataset.sh];if(c){const s=town.stores.find(x=>x.id===c.store);copy(`我在${town.name}吃了「${c.name}」${c.rating?' '+'★'.repeat(c.rating):''}\n${c.order?'點了：'+c.order+'\n':''}${c.note?c.note+'\n':''}${s?navUrl(s):''}`,'打卡內容已複製，可以貼到 LINE 或 IG')}}
});
$('bkCopy').addEventListener('click',()=>{const j=JSON.stringify({v:1,checkins:S.checkins,wants:S.wants});copy(btoa(unescape(encodeURIComponent(j))),'備份碼已複製，請存到記事本或傳給自己')});
$('bkShow').addEventListener('click',()=>{$('bkBox').hidden=!$('bkBox').hidden});
$('bkDo').addEventListener('click',()=>{
  try{const d=JSON.parse(decodeURIComponent(escape(atob($('bkText').value.trim()))));
    const n=Object.keys(d.checkins||{}).filter(k=>!S.checkins[k]).length;
    Object.assign(S.checkins,d.checkins||{});Object.assign(S.wants,d.wants||{});saveLocal();
    if(db&&uid){Object.values(d.checkins||{}).forEach(c=>db.doc(`data/users/${uid}/checkins/${c.id}`).set(c).catch(()=>{}));persistWants()}
    $('bkText').value='';$('bkBox').hidden=true;renderAll();toast('還原完成，新增 '+n+' 筆紀錄')}
  catch(e){toast('備份碼看起來不完整，請重新複製')}
});

/* ---------- tabs ---------- */
function show(v){document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-selected',b.dataset.v===v));['list','map','pick','me'].forEach(x=>$('v-'+x).hidden=x!==v);scrollTo(0,0);if(v==='map')renderMap()}
document.querySelector('nav').addEventListener('click',e=>{const b=e.target.closest('[data-v]');if(b)show(b.dataset.v)});

/* ---------- cloud sync (Claude artifact only) ---------- */
async function connect(){
  const sync=$('sync');sync.textContent='存在這台裝置';
  if(!inClaude)return;
  try{
    const [d,u,a]=await Promise.all([claude.use('db'),claude.use('user'),claude.use('assets')]);
    assets=a;if(!d||!u)return;
    uid=await u.id();if(!uid)return;db=d;
    $('bkNote').textContent='打卡紀錄已同步到你的帳號。備份碼可以帶到安裝版App使用。';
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

/* ---------- install (PWA) ---------- */
let deferred=null;
function setupInstall(){
  if(inClaude)return;
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
  const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
  if(standalone)return;
  addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;$('install').classList.add('on')});
  if(/iphone|ipad|ipod/i.test(navigator.userAgent)){$('installTxt').textContent='iPhone：按 Safari 下方的「分享」，再選「加入主畫面」';$('installBtn').textContent='知道了';$('install').classList.add('on')}
}
$('installBtn').addEventListener('click',async()=>{if(deferred){deferred.prompt();await deferred.userChoice;deferred=null}$('install').classList.remove('on')});

init().catch(()=>{$('list').innerHTML='<div class="empty">店家資料載入失敗，請重新整理</div>'});
addEventListener('claude:export',e=>e.detail.setRows('#list',town?town.stores.map(s=>({店名:s.name,類型:s.type,打卡次數:String(ckOf(s.id).length),想去:isWant(s.id)?'是':''})):[]));
}
