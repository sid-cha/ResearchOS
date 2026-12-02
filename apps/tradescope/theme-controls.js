/* Accessibility-first terminal preferences, persisted on the same origin. */
(()=>{
'use strict';
const root=document.documentElement;
const KEY='tradescope.theme.v1',DENSE='tradescope.density.v1';
const themes=['dark','light'];
let themeButton=document.getElementById('themeToggle')||document.getElementById('modeSwitch');
if(!themeButton){
 const header=document.querySelector('header');
 if(header){
  themeButton=document.createElement('button');
  themeButton.type='button';
  themeButton.className='ts-theme-switch';
  header.append(themeButton);
 }
}
let stored;
try{stored=localStorage.getItem(KEY)??JSON.parse(localStorage.getItem('ts-market-theme-v1'))}catch{}
const theme=themes.includes(stored)?stored:'dark';
function apply(t,persist=true){
 if(!themes.includes(t))return;
 root.dataset.theme=t;
 if(themeButton){
  const action=t==='dark'?'Light theme':'Dark theme';
  themeButton.setAttribute('aria-label','Switch to '+action.toLowerCase());
  themeButton.textContent=action;
 }
 const meta=document.querySelector('meta[name="theme-color"]');
 if(meta)meta.content=getComputedStyle(root).getPropertyValue('--ts-canvas').trim();
 if(persist)try{localStorage.setItem(KEY,t)}catch{}
}
function density(value,persist=true){root.dataset.density=value;const b=document.getElementById('densityToggle');if(b){b.textContent=value==='compact'?'▤  COMPACT':'▦  COMFORT';b.setAttribute('aria-pressed',String(value==='compact'));}if(persist)try{localStorage.setItem(DENSE,value)}catch{}}
const initialDensity=(()=>{try{return localStorage.getItem(DENSE)==='comfortable'?'comfortable':'compact'}catch{return 'compact'}})();
apply(theme,false);density(initialDensity,false);
themeButton?.addEventListener('click',()=>apply(root.dataset.theme==='dark'?'light':'dark'));
window.addEventListener('storage',event=>{if(event.key===KEY)apply(event.newValue||'dark',false);});
document.getElementById('densityToggle')?.addEventListener('click',()=>density(root.dataset.density==='compact'?'comfortable':'compact'));
window.TradeScopeTheme=Object.freeze({set:apply,get:()=>root.dataset.theme});
})();
