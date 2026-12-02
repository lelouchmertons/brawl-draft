(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DraftEvidence=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const key=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const letters=['F','E','D','C','B','A','S'];
  const weights={planet:.55,sles:.45},tierWeights={planet:.55,sles:.45};
  // Median over ordinal ranks; Planet wins an exactly split interval.
  function consensus(votes){
    const valid=votes.filter(v=>letters.includes(v.tier)&&v.weight>0).map(v=>({...v,value:letters.indexOf(v.tier)})).sort((a,b)=>a.value-b.value);
    if(!valid.length)return null;
    const total=valid.reduce((s,v)=>s+v.weight,0);let sum=0;
    for(let i=0;i<valid.length;i++){sum+=valid[i].weight;if(sum>=total/2-1e-9){if(Math.abs(sum-total/2)<1e-9&&valid[i+1]){const p=valid.find(v=>v.source==='planet');return letters[p?Math.max(valid[i].value,Math.min(valid[i+1].value,p.value)):valid[i].value];}return valid[i].tier;}}
  }
  function percentiles(entries){
    const rows=entries.filter(r=>Number.isFinite(r[1])).sort((a,b)=>a[1]-b[1]), result=new Map();
    for(let i=0;i<rows.length;){let j=i;while(j+1<rows.length&&rows[j+1][1]===rows[i][1])j++;const p=rows.length===1?.5:(i+j)/2/(rows.length-1);for(let k=i;k<=j;k++)result.set(rows[k][0],p);i=j+1;}
    return result;
  }
  function prepare(snapshot,model){
    const sources=Object.fromEntries(Object.entries(snapshot.sources||{}).filter(([id])=>id==='planet'||id==='sles')), dictionaries=Object.fromEntries(Object.entries(sources).map(([id,s])=>[id,new Map(Object.entries(s.tiers||{}).map(([n,t])=>[key(n),t]))]));
    function meta(name){
      const votes=Object.entries(dictionaries).flatMap(([source,dict])=>dict.has(key(name))?[{source,tier:dict.get(key(name)),weight:tierWeights[source],kind:sources[source].tierKind}]:[]);
      const tier=consensus(votes),values=votes.map(v=>letters.indexOf(v.tier));
      return {tier,votes,disagreement:values.length>1&&Math.max(...values)-Math.min(...values)>=3,bonus:tier===null?0:(letters.indexOf(tier)-3)*.9};
    }
    function enrich(rows,ctx,allies,enemies){
      const raw={planet:percentiles(rows.map(r=>[r.name,r.score])),sles:percentiles(rows.map(r=>[r.name,model?.evaluatePick(ctx.map.map,r.name,allies,enemies)?.value]))};
      return rows.map(row=>{
        const m=meta(row.name),evidence=[];let total=0,value=0;
        for(const [source,ranks]of Object.entries(raw)){const p=ranks.get(row.name);if(p===undefined)continue;total+=weights[source];value+=weights[source]*(p-.5)*8;evidence.push({source,percentile:p,recommended:p>=.75,scope:source==='sles'?'modelo do mapa e draft':'mapa e relações do modo'});}
        return {...row,planetScore:row.score,meta:m,evidence,agreement:evidence.filter(e=>e.recommended).length,sourceCount:evidence.length,score:row.score*.6+(total?value/total:0)+m.bonus};
      });
    }
    function pairBonus(ctx,name,allies,enemies){const s=model?.evaluatePick(ctx.map.map,name,allies,enemies);return meta(name).bonus+(s?Math.tanh(s.value)*1.5:0);}
    return {meta,enrich,pairBonus,snapshot};
  }
  return {prepare,consensus,percentiles,letters};
});
