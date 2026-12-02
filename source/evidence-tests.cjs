'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const E=require('./engine.js'),V=require('./evidence.js'),F=require('./forecast.js'),C=require('./collect-meta.cjs');
const read=n=>JSON.parse(fs.readFileSync(path.join(__dirname,'data',n),'utf8'));
const maps=read('pl-results.json'),snapshot=read('meta-sources.json'),model=F.prepare(read('sles-model.json'),read('sles-roles.json').roles),evidence=V.prepare(snapshot,model);
test('Mediana ponderada respeita oposição das fontes e desempate Planet',()=>{
 assert.equal(V.consensus([{source:'planet',tier:'S',weight:.55},{source:'sles',tier:'B',weight:.45}]),'S');
 assert.equal(V.consensus([{source:'planet',tier:'A',weight:.5},{source:'sles',tier:'F',weight:.5}]),'A');
 assert.equal(V.consensus([]),null);
});
test('Meta forte altera a ordem, mas contexto excepcional supera um tier S',()=>{
 const ev=V.prepare({sources:{planet:{tiers:{HIGH:'S',LOW:'F'}}}},null),r=(name,score)=>({name,score});
 let rows=ev.enrich([r('HIGH',1),r('LOW',1)],{map:{}},[],[]);assert(rows[0].score>rows[1].score);
 rows=ev.enrich([r('HIGH',1),r('LOW',25)],{map:{}},[],[]);assert(rows[1].score>rows[0].score);
});
test('Ausência não é voto zero; concordância usa cobertura real e empates',()=>{
 const ev=V.prepare({sources:{planet:{tiers:{A:'S'}}}},null),rows=ev.enrich([{name:'A',score:5},{name:'B',score:5}],{map:{}},[],[]);
 assert.equal(rows[0].sourceCount,1);assert.equal(rows[0].agreement,0);assert.equal(rows[1].meta.tier,null);assert.equal(rows[1].meta.bonus,0);
 assert.deepEqual([...V.percentiles([['a',2],['b',2],['c',4]])],[['a',.25],['b',.25],['c',1]]);
});
test('Modelo ignora Brawlytix mesmo se uma cópia antiga ainda contiver a fonte',()=>{
 assert.deepEqual(Object.keys(snapshot.sources).sort(),['planet','sles']);
 const injected=structuredClone(snapshot);injected.sources.brawlytix={tiers:{WENDY:'F'},rows:{WENDY:{metaScore:0}}};
 const a=V.prepare(snapshot,model),b=V.prepare(injected,model);
 assert.deepEqual(a.meta('WENDY'),b.meta('WENDY'));assert.equal(b.meta('WENDY').votes.length,1);
 assert.equal(Object.keys(snapshot.sources.planet.tiers).length,109);
});
test('Todos os mapas mantêm ranking finito, exclusões e filtro favorável após consenso',()=>{
 for(const [id,map]of Object.entries(maps).filter(([,m])=>m.active)){
  const ctx=E.context(maps,id,read('draft-pairs-'+map.mode+'.json'),evidence),allies=['WENDY'],enemies=['BROCK'],bans=['MANDY'];
  const rows=E.rank(ctx,{allies,enemies,bans,limit:Infinity});assert(rows.length>80);
  for(const r of rows){assert(Number.isFinite(r.score));assert(![...allies,...enemies,...bans].includes(r.name));assert(r.agreement<=r.sourceCount&&r.sourceCount<=2);}
  assert(E.prioritize(rows,'counter').every(r=>r.matchup>0));
 }
});
test('Sles contextual muda com aliados e inimigos; brawlers sem cobertura não são inventados',()=>{
 const map='Out in the Open';assert.notEqual(model.evaluatePick(map,'MEG',[],['BROCK']).value,model.evaluatePick(map,'MEG',['WENDY'],['BROCK']).value);
 assert.equal(model.evaluatePick(map,'THUNDER FROGS',[],[]),null);
});
test('Falha das duas fontes preserva integralmente dados e datas de coleta',async()=>{
 const copy=structuredClone(snapshot),result=await C.collect(snapshot,[],async()=>({ok:false,status:403}));
 assert.deepEqual(snapshot,copy);assert.equal(result.warnings.length,2);
 for(const id of Object.keys(copy.sources)){assert.deepEqual(result.snapshot.sources[id].tiers,copy.sources[id].tiers);assert.equal(result.snapshot.sources[id].collectedAt,copy.sources[id].collectedAt);assert.equal(result.snapshot.sources[id].status,'cached');}
});
test('Parsers rejeitam páginas de bloqueio',()=>{
 assert.throws(()=>C.parsePlanet('<title>Just a moment</title>'));assert.throws(()=>C.parseSles('blocked',[]));
});
