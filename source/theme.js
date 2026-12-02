'use strict';
(function(){
  const key='pfi-theme';
  function apply(value,save=false){
    const theme=value==='light'?'light':'dark';document.documentElement.dataset.theme=theme;
    const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=theme==='light'?'#f2f5fa':'#10131c';
    for(const button of document.querySelectorAll('[data-theme-choice]'))button.setAttribute('aria-pressed',String(button.dataset.themeChoice===theme));
    if(save)try{localStorage.setItem(key,theme);}catch{/* Theme still works without storage. */}
  }
  let saved='dark';try{saved=localStorage.getItem(key)||'dark';}catch{}
  apply(saved);
  document.addEventListener('DOMContentLoaded',()=>apply(document.documentElement.dataset.theme));
  document.addEventListener('click',event=>{const button=event.target.closest('[data-theme-choice]');if(button)apply(button.dataset.themeChoice,true);});
  window.addEventListener('storage',event=>{if(event.key===key)apply(event.newValue);});
})();
