'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function build(root=__dirname,mode='local'){
  const dir=path.join(root,'data'),read=n=>JSON.parse(fs.readFileSync(path.join(dir,n),'utf8'));
  const pairs=Object.fromEntries(fs.readdirSync(dir).filter(n=>/^draft-pairs-.*\.json$/.test(n)).map(n=>{const v=read(n);return [v.mode,v];}));
  const meta=read('meta-sources.json');meta.sources=Object.fromEntries(Object.entries(meta.sources).filter(([id])=>['planet','sles'].includes(id)));
  const bundle={schema:1,maps:read('pl-results.json'),props:read('mapas-e-nomes.json'),manifest:read('manifesto.json'),icons:read('icons.json'),pairs,model:read('sles-model.json'),roles:read('sles-roles.json'),meta};
  fs.writeFileSync(path.join(dir,'snapshot.json'),JSON.stringify(bundle));
  fs.writeFileSync(path.join(root,'config.json'),JSON.stringify({mode,appVersion:'0.6.0'}));
  const files=['index.html','theme.js','app.js','style.css','engine.js','evidence.js','forecast.js','pwa.js','manifest.webmanifest','config.json','data/snapshot.json','assets/unknown.svg',...fs.readdirSync(path.join(root,'assets/brand')).filter(n=>n.endsWith('.png')).map(n=>'assets/brand/'+n),...fs.readdirSync(path.join(root,'assets/brawlers')).filter(n=>n.endsWith('.webp')).map(n=>'assets/brawlers/'+n),...fs.readdirSync(path.join(root,'assets/modes')).filter(n=>n.endsWith('.png')).map(n=>'assets/modes/'+n),...fs.readdirSync(path.join(root,'assets/pwa')).map(n=>'assets/pwa/'+n)].map(name=>({url:'/'+name,sha256:hash(fs.readFileSync(path.join(root,name)))}));
  const release=hash(JSON.stringify(files));const index={schema:1,release,appVersion:'0.6.0',files};
  fs.writeFileSync(path.join(root,'offline-index.json'),JSON.stringify(index));return index;
}
module.exports={build};
if(require.main===module)console.log(JSON.stringify({release:build(__dirname,process.argv.includes('--hosted')?'hosted':'local').release}));
