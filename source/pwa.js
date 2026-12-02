'use strict';
(function(){
  let installEvent=null,registration=null;
  const status=text=>{document.getElementById('pwaStatus').textContent=text;};
  function send(type){return new Promise((resolve,reject)=>{const channel=new MessageChannel(),timer=setTimeout(()=>reject(Error('A preparação offline demorou demais. Tente novamente.')),120000);channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();e.data.ok?resolve(e.data):reject(Error(e.data.error));};const target=registration?.active;if(!target){clearTimeout(timer);reject(Error('Aguarde a preparação offline terminar.'));return;}target.postMessage({type},[channel.port2]);});}
  const ready=(async()=>{
    if(!('serviceWorker'in navigator)||!isSecureContext){status('Modo navegador · instalação requer HTTPS ou localhost.');return false;}
    try{status('Preparando base e ícones para uso offline…');await navigator.serviceWorker.register('/sw.js');registration=await navigator.serviceWorker.ready;const result=await send('STATUS');status(result.ready?'Pronto para usar offline · Planet + Sles':'Base offline ainda não preparada.');return result.ready;}
    catch(e){status('Cache offline indisponível: '+e.message);return false;}
  })();
  window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installEvent=event;document.getElementById('installButton').hidden=false;});
  document.getElementById('installButton').onclick=async()=>{if(!installEvent)return;await installEvent.prompt();await installEvent.userChoice;installEvent=null;document.getElementById('installButton').hidden=true;};
  window.addEventListener('appinstalled',()=>{document.getElementById('installButton').hidden=true;});
  window.DraftPWA={ready,async refresh(){
    await ready;const response=await fetch('/config.json');if(!response.ok)throw Error('Configuração indisponível.');const config=await response.json();let source={};
    if(config.mode==='local'){
      const r=await fetch('/api/refresh',{method:'POST',headers:{'X-Draft-Client':'local'}});source=await r.json();if(!r.ok)throw Error(source.error||'Coleta indisponível.');
    }
    if(registration){const result=await send('SYNC');if(result.changed&&source.warning)sessionStorage.setItem('brawl-update-warning',source.warning);return {...source,...result};}
    // Network-only fallback when storage/service workers are disabled.
    location.reload();return {changed:false};
  }};
  const warning=sessionStorage.getItem('brawl-update-warning');if(warning){sessionStorage.removeItem('brawl-update-warning');const node=document.getElementById('notice');node.textContent='Base atualizada. '+warning;node.hidden=false;}
})();
