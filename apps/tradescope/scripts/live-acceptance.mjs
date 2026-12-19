// Explicit operator-run acceptance. Prints sanitized observations only, no credentials.
// Requires a running local workstation with provider secrets managed outside Git.
const base=new URL(process.env.TRADESCOPE_ACCEPTANCE_ORIGIN||'http://127.0.0.1:8000');
if(base.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(base.hostname)||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('Loopback workstation origin required');
async function request(path,body){
 try{
  const response=await fetch(new URL(path,base),{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000),...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const data=await response.json();return {http:response.status,data};
 }catch{return {http:null,data:null};}
}
const probes=await Promise.all(['alpaca','gdelt','federal-register'].map(async id=>{
 const {http,data}=await request('/api/v1/data/probe',{id});
 return {id,http,status:data?.status||'UNAVAILABLE',failureCategory:data?.failureCategory||null,observationDate:data?.observationDate??null,observedRecords:data?.observedRecords??null};
}));
const models=[];
for(const symbol of ['AAPL','SPY'])for(const interval of ['1Min','5Min']){
 const {http,data}=await request('/api/v1/research/predictive?'+new URLSearchParams({symbol,interval}));
 const a=data?.validationAcceptance;
 models.push({symbol,interval,http,status:a?.status||'UNAVAILABLE',source:a?.source??null,partialHistory:a?.partialHistory??null,completedBars:a?.completedBars??null,horizons:a?.horizons??[]});
}
const {http,data}=await request('/api/v1/market/feed');
console.log(JSON.stringify({checkedAt:new Date().toISOString(),probes,models,stream:{http,status:data?.marketData?.status??null},productionQualified:false,limitations:['No live trading or simulated success; independent holdout and session-level streaming acceptance required.']},null,2));
if(probes.some(p=>p.status!=='SUCCESS')||models.some(m=>m.http!==200||m.partialHistory!==false))process.exitCode=1;
