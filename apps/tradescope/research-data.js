(()=>{
'use strict';
const $=id=>document.getElementById(id);
const title={coverage:'Historical data coverage',releases:'U.S. CPI release archive',options:'OPRA options chain',futures:'E-mini S&P futures statistics'};
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const addDays=count=>new Date(Date.parse(today)+count*86400000).toISOString().slice(0,10);
const display=value=>value??'—';
const f=(value,digits=2)=>Number.isFinite(value)?value.toLocaleString('en-US',{maximumFractionDigits:digits}):'—';
const create=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
const link=(url,text)=>{const a=create('a',text);a.href=url;return a;};
async function api(route,query){
 const r=await fetch('/api/research-data/'+route+(query?'?'+query:''),{cache:'no-store',signal:AbortSignal.timeout(35000)});
 const v=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(v.error||'Start the local TradeScope research server.');
 return v;
}
let screen='',generation=0;
function input(type,name,label,value){
 const element=create(type==='select'?'select':'input');
 if(type!=='select')element.type=type;
 element.name=name;element.required=true;element.value=value;
 const field=create('label',label);field.append(element);$('dataFields').append(field);
 return element;
}
function grid(root,headers,rows){
 const panel=create('div');panel.className='lab-table';
 const table=create('table'),thead=create('thead'),header=create('tr'),tbody=create('tbody');
 for(const label of headers){const h=create('th',label);h.scope='col';header.append(h);}
 for(const row of rows){const tr=create('tr');for(const c of row)tr.append(create('td',display(c)));tbody.append(tr);}
 thead.append(header);table.append(thead,tbody);panel.append(table);root.append(panel);
}
function render(view,data){
 const root=$('dataOutput');
 if(view==='coverage'){
  const entries=[['IEX completed prices',data.iex],['FRED S&P 500 cash close',data.fred],['ALFRED vintage',data.alfred],['EODHD SPY history',data.benchmark]];
  grid(root,['Check','Returned data','Basis and coverage'],entries.filter(([,row])=>row).map(([name,row])=>[
   name,row.reason??(row.sessions!==undefined?row.sessions+' observations':row.observations+' series'),
   [row.provider,row.adjustment,row.first&&row.first!==row.last?`${row.first} to ${row.last}`:row.last||row.asOf,
    row.truncated?'Truncated':null,row.gaps,row.scope,row.semantics].filter(Boolean).join(' · ')
  ]));
 }else if(view==='releases'){
  root.append(create('p',data.anchor+' · '+data.units),link(data.url,'Original BLS release'));
  const s=data.surprise;
  grid(root,['Reported CPI','Pre-release consensus','Surprise (percentage points)'],[[f(data.actual),f(s?.expectation),s?f(data.actual-s.expectation):null]]);
  root.append(create('p',s?s.source+' at '+s.expectedAt:'No consensus observation was recorded before this release.'));
  root.append(link('/quant-lab.html?'+new URLSearchParams({caseId:data.id})+'#event-study','Study market reaction'));
 }else if(view==='options'){
  root.append(create('p',data.source+' · '+data.asOf+(data.partial?' · First page only':'')));
  if(data.skew)root.append(create('p','Approximate 25-delta put minus call volatility '+f(data.skew.putMinusCallVolPoints)+' vol points'));
  if(!data.rows.length)root.append(create('p','No contracts returned for this expiry.'));
  grid(root,['Contract','Strike','Bid','Ask','IV (%)','Delta','Quote time'],data.rows.map(row=>[
   row.symbol,f(row.strike),f(row.bid),f(row.ask),row.iv==null?null:f(row.iv*100),f(row.delta,3),row.quoteAt]));
 }else{
  root.append(create('p',data.source),create('p',data.basisNote));
  if(!data.rows.length)root.append(create('p','No exchange statistics returned for these dates.'));
  if(!data.cashSource)root.append(create('p','S&P 500 cash observations unavailable. Basis is withheld.'));
  grid(root,['Reference date','Settlement','Open interest','Index close','Basis','Settlement flags'],data.rows.map(row=>[
   row.day,f(row.settlement),f(row.openInterest,0),f(row.indexClose),f(row.basis),row.settlementFlags]));
 }
}
async function select(){
 const next=location.hash.slice(1);
 screen=Object.hasOwn(title,next)?next:'coverage';
 const token=++generation;
 $('dataTitle').textContent=title[screen];$('dataFields').replaceChildren();$('dataOutput').replaceChildren();
 $('dataStatus').textContent='Choose a study input.';$('dataLoad').disabled=false;
 const symbol=new URLSearchParams(location.search).get('symbol')||'SPY';
 if(screen==='releases'){
  const date=input('select','date','Published release','');
  $('dataLoad').disabled=true;
  try{
   const result=await api('release-index');
   if(token!==generation)return;
   for(const release of result.releases){const o=create('option',release);o.value=release;date.append(o);}
   if(!result.releases.length)throw Error('No archived CPI releases returned.');
   $('dataLoad').disabled=false;
  }catch(error){if(token===generation)$('dataStatus').textContent=error.message;}
 }else{
  input('text','symbol',screen==='futures'?'CME E-mini contract (e.g. ESZ6)':'Symbol',screen==='futures'?'ESZ6':symbol);
  if(screen==='options')input('date','expiry','Expiration',addDays(30)).min=today;
  else input('date','date','Through date',addDays(-1)).max=addDays(-1);
 }
}
window.addEventListener('hashchange',select);
$('dataForm').addEventListener('submit',async event=>{
 event.preventDefault();
 const token=++generation,view=screen,q=new URLSearchParams(new FormData(event.target));
 if(q.has('symbol'))q.set('symbol',q.get('symbol').trim().toUpperCase());
 $('dataLoad').disabled=true;$('dataStatus').textContent='Checking sources…';$('dataOutput').replaceChildren();
 try{
  const result=await api(view==='releases'?'release':view,q);
  if(token!==generation)return;
  render(view,result);$('dataStatus').textContent='Source check complete.';
 }catch(error){if(token===generation)$('dataStatus').textContent=error.message;}
 finally{if(token===generation)$('dataLoad').disabled=false;}
});
void select();
})();
