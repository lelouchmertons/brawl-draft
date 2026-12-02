'use strict';
const fs=require('node:fs'),path=require('node:path');
const normalize=s=>String(s).toUpperCase().replace(/[^A-Z0-9]/g,'');
function parsePlanet(html){
  const chunks=[...html.matchAll(/self\.__next_f\.push\((\[[\s\S]*?\])\)<\/script>/g)].map(m=>JSON.parse(m[1])).filter(x=>x[0]===1).map(x=>x[1]).join('');
  let found;
  function visit(x){if(!x||typeof x!=='object')return;if(Array.isArray(x.tiers)&&x.tiers.every(t=>typeof t.tier==='string'&&Array.isArray(t.brawlers)))found=x.tiers;else Object.values(x).forEach(visit);}
  for(const line of chunks.split('\n')){const i=line.indexOf(':');try{visit(JSON.parse(line.slice(i+1)));}catch{}}
  if(!found)throw Error('Tier list Planet não reconhecida');
  const tiers=Object.fromEntries(found.flatMap(t=>t.brawlers.map(b=>[b.name,t.tier])));
  if(Object.keys(tiers).length<80)throw Error('Tier list Planet incompleta');return tiers;
}
function parseSles(js,names){
  const match=js.match(/\bGEN_TIERS\s*=\s*\{([^}]+)\}/);if(!match)throw Error('Lista geral Sles não reconhecida');
  const aliases={DYNA:'DYNAMIKE',LARRY:'LARRYLAW RIE',PRIMO:'EL PRIMO',CORD:'CORDELIUS'};
  const canonical=new Map(names.map(n=>[normalize(n),n]));const tiers={};
  for(const m of match[1].matchAll(/(?:"([^"]+)"|([\w-]+))\s*:\s*"([SABCDEF])"/g)){const label=m[1]||m[2],name=canonical.get(normalize(aliases[normalize(label)]||label));if(name)tiers[name]=m[3];}
  if(Object.keys(tiers).length<70)throw Error('Lista geral Sles incompleta');return tiers;
}
async function collect(previous,names,fetcher=fetch){
  const next=structuredClone(previous||{version:1,sources:{}}),warnings=[],now=new Date().toISOString();
  next.sources=Object.fromEntries(Object.entries(next.sources).filter(([id])=>id==='planet'||id==='sles'));
  async function get(url){const r=await fetcher(url,{signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error('HTTP '+r.status);return await r.text();}
  async function source(id,fn){try{next.sources[id]={...await fn(),collectedAt:now,lastCheckedAt:now,status:'ok'};}catch(e){if(next.sources[id]){next.sources[id].lastCheckedAt=now;next.sources[id].status='cached';next.sources[id].lastError=e.message;}warnings.push(id+': mantida a última cópia válida ('+e.message+').');}}
  await source('planet',async()=>({url:'https://www.brawlplanet.com/pt-br/tier-list',tierKind:'publicada · geral por taxa de vitória',tiers:parsePlanet(await get('https://www.brawlplanet.com/pt-br/tier-list')),sourceUpdatedAt:null}));
  await source('sles',async()=>{const html=await get('https://slesdrafts.com/engine');const src=[...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m=>m[1]).find(s=>/\/s2\./.test(s));if(!src)throw Error('Arquivo da lista geral não encontrado');return {url:'https://slesdrafts.com/engine',tierKind:'lista geral declarada no cliente · data editorial desconhecida',sourceUpdatedAt:null,tiers:parseSles(await get(new URL(src,'https://slesdrafts.com').href),names)};});
  next.lastCheckedAt=now;return {snapshot:next,warnings};
}
module.exports={parsePlanet,parseSles,collect};
if(require.main===module){const dir=path.join(__dirname,'data'),file=path.join(dir,'meta-sources.json');const names=JSON.parse(fs.readFileSync(path.join(dir,'draft-pairs-knockout.json'),'utf8')).brawlers;collect(fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null,names).then(r=>{fs.writeFileSync(file,JSON.stringify(r.snapshot,null,2));console.log(JSON.stringify({sources:Object.fromEntries(Object.entries(r.snapshot.sources).map(([k,v])=>[k,{tiers:Object.keys(v.tiers).length,status:v.status}])),warnings:r.warnings}));}).catch(e=>{console.error(e.message);process.exitCode=1;});}
