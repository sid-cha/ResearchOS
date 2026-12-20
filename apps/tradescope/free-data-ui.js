(()=>{
 const el=id=>document.getElementById(id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 async function api(path,body){
  const response=await fetch('/api/v1/local/free-data/'+path,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json','X-TradeScope-Local-Workflow':'1'},body:JSON.stringify(body)}:{})});
  if(!response.ok)throw Error('Private gateway unavailable ('+response.status+')');return response.json();
 }
 let busy=false;
 async function refresh(){
  try{const {providers}=await api('catalog');el('freeRows').innerHTML=providers.map(p=>'<tr><td><strong>'+esc(p.name)+'</strong></td><td>'+esc(p.coverage)+'</td><td>'+ (p.researchAllowed?'Allowed locally':'Disabled / review required')+' / '+(p.captureAllowed?'Allowed':'Disabled')+'</td><td>'+esc(p.lastProbe?.status|| (p.configured?'Not checked':'Not configured'))+'</td><td><button type="button" data-free-probe="'+esc(p.id)+'" '+(!p.researchAllowed||!p.configured||['offline','investigation'].includes(p.kind)||busy?'disabled':'')+'>Check</button></td></tr>').join('');el('freeStatus').textContent='Configuration is not provider authorization. Run an explicit check.';}
  catch(e){el('freeStatus').textContent=e.message;}
 }
 el('freeRefresh').addEventListener('click',refresh);
 el('freeRows').addEventListener('click',async e=>{const b=e.target.closest('[data-free-probe]');if(!b||busy)return;busy=true;b.disabled=true;
  try{const result=await api('probe',{id:b.dataset.freeProbe});busy=false;await refresh();el('freeStatus').textContent=result.id+': '+result.status+(result.latest?' · Latest observation '+result.latest:'');}
  catch(e){el('freeStatus').textContent=e.message;}finally{busy=false;b.disabled=false;}
 });
 el('freeHistory').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget,button=f.querySelector('button');button.disabled=true;const d=new FormData(f);el('freeHistoryResult').textContent='Checking source coverage…';
  try{const r=await api('history',{symbol:String(d.get('symbol')).trim().toUpperCase(),start:d.get('start'),end:d.get('end'),primary:d.get('primary'),allowAlternate:d.has('allowAlternate')});
   el('freeHistoryResult').textContent=(r.bars?r.provider+' · '+r.bars.length+' observed bars · '+r.firstDay+' to '+r.lastDay+' · '+r.adjustment+' · '+(r.alternateCoverage?'Alternate source; not equivalent. ':'')+'Trading-day completeness unverified. ':'No eligible history. ')+r.attempts.map(a=>a.provider+': '+a.status).join(' | ');}
  catch(e){el('freeHistoryResult').textContent=e.message;}finally{button.disabled=false;}
 });void refresh();
})();
