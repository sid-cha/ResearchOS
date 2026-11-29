/* Shared issuer selection across Research workspaces on this browser. */
(()=>{
'use strict';
const KEY='tradescope.research.symbol.v1',PATTERN=/^[A-Z][A-Z0-9.-]{0,11}$/;
const read=()=>{
 try{const value=localStorage.getItem(KEY);return PATTERN.test(value||'')?value:null;}catch{return null;}
};
const publish=symbol=>{
 if(typeof symbol!=='string'||!PATTERN.test(symbol))return false;
 try{if(localStorage.getItem(KEY)!==symbol)localStorage.setItem(KEY,symbol);}catch{}
 window.dispatchEvent(new CustomEvent('tradescope:research-symbol',{detail:{symbol}}));
 return true;
};
window.addEventListener('storage',event=>{
 if(event.key===KEY&&PATTERN.test(event.newValue||''))window.dispatchEvent(new CustomEvent('tradescope:research-symbol',{detail:{symbol:event.newValue}}));
});
window.TradeScopeResearchContext=Object.freeze({getSymbol:read,setSymbol:publish});
})();
