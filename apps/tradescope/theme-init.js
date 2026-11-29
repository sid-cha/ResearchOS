/* Apply the saved color scheme before stylesheets render, without inline script. */
(()=>{
'use strict';
const valid=theme=>theme==='dark'||theme==='light';
let theme='dark';
try{
 const saved=localStorage.getItem('tradescope.theme.v1');
 if(valid(saved))theme=saved;
 else{
  let legacy=null;
  try{legacy=JSON.parse(localStorage.getItem('ts-market-theme-v1'));}catch{}
  if(valid(legacy)){theme=legacy;localStorage.setItem('tradescope.theme.v1',theme);}
 }
}catch{}
document.documentElement.dataset.theme=theme;
})();
