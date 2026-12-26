// 美食打卡 service worker：App 外殼離線可用，店家資料優先抓最新
const V='foodmap-v13';
const SHELL=['./','index.html','style.css?v=131','app.js?v=131','config.js?v=131','privacy.html','terms.html','manifest.webmanifest','towns/index.json','icons/icon-192.png','icons/og.png','icons/yt-qr.jpg?v=1',
 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css','https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js','https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/leaflet.markercluster.min.js','https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/MarkerCluster.min.css'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>Promise.all(SHELL.map(u=>c.add(u).catch(()=>{})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET')return;
  if(u.hostname==='tile.openstreetmap.org'){ // 地圖圖磚：快取優先，最多留著用
    e.respondWith(caches.open(V+'-tiles').then(c=>c.match(e.request).then(r=>r||fetch(e.request).then(n=>{c.put(e.request,n.clone());return n}))));return;
  }
  e.respondWith(fetch(e.request).then(n=>{if(n.ok&&(u.origin===location.origin||u.hostname.endsWith('cloudflare.com')||u.hostname.includes('fonts')))caches.open(V).then(c=>c.put(e.request,n.clone()));return n}).catch(()=>caches.match(e.request)));
});
