'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
test('PWA index covers every required file and its exact contents',()=>{
 const index=JSON.parse(fs.readFileSync(path.join(__dirname,'offline-index.json'))),hash=require('node:crypto').createHash;
 for(const f of index.files)assert.equal(hash('sha256').update(fs.readFileSync(path.join(__dirname,f.url))).digest('hex'),f.sha256);
 const bundle=JSON.parse(fs.readFileSync(path.join(__dirname,'data/snapshot.json')));assert.deepEqual(Object.keys(bundle.meta.sources).sort(),['planet','sles']);assert.equal(Object.keys(bundle.pairs).length,6);
 const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'manifest.webmanifest')));assert.equal(manifest.display,'standalone');assert(manifest.icons.some(i=>i.sizes==='512x512'));
 for(const mode of new Set(Object.values(bundle.maps).filter(m=>m.active).map(m=>m.mode)))assert(index.files.some(f=>f.url==='/assets/modes/'+mode+'.png'),'Missing offline mode icon: '+mode);
});
test('Offline generations commit only after validation, reuse unchanged assets and roll back failed downloads',async()=>{
 const maps=new Map(),listeners={},calls=[];let version='a',broken=false;
 const cache=()=>({store:new Map(),async match(k){return this.store.get(String(k))?.clone();},async put(k,r){this.store.set(String(k),r.clone());}});
 const caches={async open(n){if(!maps.has(n))maps.set(n,cache());return maps.get(n);},async delete(n){return maps.delete(n);}};
 const hex=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
 const index=()=>({schema:1,release:(version==='a'?'a':'b').repeat(64),files:Array.from({length:10},(_,i)=>({url:'/file'+i,sha256:hex(i===0?version:'static'+i)}))});
 const fetch=async url=>{calls.push(url);if(url==='/offline-index.json')return new Response(JSON.stringify(index()));const i=Number(url.replace('/file',''));return new Response(broken&&i===0?'corrupt':i===0?version:'static'+i);};
 const context={self:{location:{origin:'https://draft.test'},addEventListener:(n,fn)=>{listeners[n]=fn;},skipWaiting:async()=>{},clients:{claim:async()=>{}}},caches,fetch,Response,URL,crypto:webcrypto,Uint8Array,console,Promise};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'sw.js'),'utf8'),context);
 async function message(type){let promise,result;listeners.message({data:{type},ports:[{postMessage:r=>{result=r;}}],waitUntil:p=>{promise=p;}});await promise;return result;}
 assert.equal((await message('STATUS')).ready,false);assert.equal((await message('SYNC')).changed,true);assert.equal((await message('STATUS')).ready,true);
 calls.length=0;assert.equal((await message('SYNC')).changed,false);assert.deepEqual(calls,['/offline-index.json']);
 version='b';broken=true;const fail=await message('SYNC');assert.equal(fail.ok,false);
 let pointer=await(await maps.get('brawl-pwa-meta-v1').match('/__brawl_active')).json();assert.equal(pointer.release,'a'.repeat(64));assert.equal(maps.has('brawl-pwa-'+'b'.repeat(64)),false);
 broken=false;calls.length=0;assert.equal((await message('SYNC')).changed,true);assert.deepEqual(calls.sort(),['/file0','/offline-index.json'].sort());
 pointer=await(await maps.get('brawl-pwa-meta-v1').match('/__brawl_active')).json();assert.equal(pointer.release,'b'.repeat(64));
 const active=maps.get(pointer.cache);assert.equal(await(await active.match('/file0')).text(),'b');assert.equal(await(await active.match('/file8')).text(),'static8');
});
