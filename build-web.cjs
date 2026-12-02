'use strict';
const fs=require('node:fs'),path=require('node:path'),root=__dirname,source=path.join(root,'source'),dist=path.join(root,'dist');
const index=require('./source/build-pwa.cjs').build(source,'hosted');fs.mkdirSync(dist,{recursive:true});
for(const n of [...index.files.map(f=>f.url.slice(1)),'offline-index.json','sw.js']){const target=path.join(dist,n);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(source,n),target);}
console.log('Static PWA ready: '+index.release);
