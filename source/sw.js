'use strict';
const META='brawl-pwa-meta-v1',POINTER='/__brawl_active';let syncing=null;
async function active(){const r=await(await caches.open(META)).match(POINTER);return r?await r.json():null;}
async function synchronize(){
  const r=await fetch('/offline-index.json',{cache:'no-store'});if(!r.ok)throw Error('Base publicada indisponível.');const index=await r.json();
  if(index.schema!==1||!/^[a-f0-9]{64}$/.test(index.release)||!Array.isArray(index.files)||index.files.length<10)throw Error('Índice offline inválido.');
  const old=await active();if(old?.release===index.release)return {changed:false,release:index.release};
  const name='brawl-pwa-'+index.release,cache=await caches.open(name),previous=old?await caches.open(old.cache):null;
  let oldIndex=null;const oldResponse=await previous?.match('/offline-index.json');if(oldResponse)oldIndex=await oldResponse.json();
  const oldHashes=new Map((oldIndex?.files||[]).map(f=>[f.url,f.sha256]));let cursor=0;
  try{
    async function worker(){while(cursor<index.files.length){const f=index.files[cursor++],u=new URL(f.url,self.location.origin);if(u.origin!==self.location.origin||!f.url.startsWith('/')||!(/^[a-f0-9]{64}$/).test(f.sha256))throw Error('Recurso inválido.');
      let response=oldHashes.get(f.url)===f.sha256?await previous?.match(f.url):null;
      if(!response){response=await fetch(f.url,{cache:'no-store'});if(!response.ok)throw Error('Não foi possível baixar '+f.url);const bytes=await response.clone().arrayBuffer(),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');if(digest!==f.sha256)throw Error('Publicação mudou durante o download. Tente novamente.');}
      await cache.put(f.url,response);
    }}
    const work=await Promise.allSettled(Array.from({length:6},worker));const failed=work.find(r=>r.status==='rejected');if(failed)throw failed.reason;
    await cache.put('/offline-index.json',new Response(JSON.stringify(index),{headers:{'Content-Type':'application/json'}}));
    // The pointer changes only once the whole generation has been verified.
    await(await caches.open(META)).put(POINTER,new Response(JSON.stringify({release:index.release,cache:name})));
    return {changed:true,release:index.release};
  }catch(e){await caches.delete(name);throw e;}
}
function sync(){if(!syncing)syncing=synchronize().finally(()=>{syncing=null;});return syncing;}
self.addEventListener('install',e=>e.waitUntil((async()=>{if(!await active())await sync();await self.skipWaiting();})()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('message',e=>{
  const port=e.ports[0];if(!port)return;
  e.waitUntil((async()=>{try{const result=e.data?.type==='SYNC'?await sync():{ready:!!await active()};port.postMessage({ok:true,...result});}catch(error){port.postMessage({ok:false,error:error.message});}})());
});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/api/')||['/health','/sw.js','/offline-index.json'].includes(u.pathname))return;
  e.respondWith((async()=>{const a=await active(),cache=a?await caches.open(a.cache):null;const path=e.request.mode==='navigate'?'/index.html':u.pathname;const hit=await cache?.match(path);if(hit)return hit;return fetch(e.request);})());
});
