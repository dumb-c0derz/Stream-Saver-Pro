
const CACHE='stream-saver-v3.0.0-bunny-fix1';
const APP=['./','./index.html','./styles.css','./manifest.webmanifest','./assets/icon-192.png','./assets/icon-512.png','./version.json','./CHANGELOG.md','./js/app.js','./js/util.js','./js/providers.js','./js/storage.js','./js/diagnostics.js','./js/engine.js','./js/mp4.js','./js/mux.js','./js/tools.js','./workers/transmux.js','./workers/media-tools.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(APP)))); // No forced activation during transfers.
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('stream-saver-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method==='POST'&&u.href===self.registration.scope){
  e.respondWith((async()=>{const form=await e.request.formData(),value=String(form.get('url')||form.get('text')||'').match(/https?:\/\/\S+/)?.[0]||'';return Response.redirect(self.registration.scope+'#share='+encodeURIComponent(value),303)})());return
 }
 if(e.request.method!=='GET'||u.origin!==location.origin||!u.pathname.startsWith(new URL(self.registration.scope).pathname))return;
 const base=new URL(self.registration.scope),relative=u.pathname.slice(base.pathname.length);
 if(e.request.mode==='navigate'){e.respondWith(fetch(e.request).catch(()=>caches.open(CACHE).then(c=>c.match('./index.html'))));return}
 if(relative==='version.json')return;
 // Cache only explicitly listed application assets; never media or signed URLs.
 if(!APP.includes('./'+relative))return;
 e.respondWith(caches.open(CACHE).then(async c=>await c.match(e.request)||fetch(e.request)));
});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(c=>c.length?c[0].focus():self.clients.openWindow('./')))});
