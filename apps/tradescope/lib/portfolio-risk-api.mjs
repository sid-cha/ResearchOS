import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const worker=fileURLToPath(new URL('../../ml/portfolio_market.py',import.meta.url));
const easternDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const issue=(message,status=400)=>Object.assign(new Error(message),{status});
const RUN_LIMIT=2;
const REQUEST_BYTES=4096;

async function readRequest(req){
 if(req.headers['content-type']?.split(';')[0].trim()!=='application/json')throw issue('Send a JSON portfolio request',415);
 if(Number(req.headers['content-length'])>REQUEST_BYTES)throw issue('Portfolio request is too large',413);
 const chunks=[];
 let size=0;
 for await(const chunk of req.iterator({destroyOnReturn:false})){
  size+=chunk.length;
  if(size>REQUEST_BYTES){req.resume();throw issue('Portfolio request is too large',413);}
  chunks.push(chunk);
 }
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw issue('Invalid JSON portfolio request');}
}

export function evaluateWithPython(request,{
 executable=process.env.PORTFOLIO_RISK_PYTHON||(process.platform==='win32'?'python':'python3'),
 script=worker,label='Portfolio risk',maxOutput=65536
}={}){
 return new Promise((resolve,reject)=>{
  const child=spawn(executable,['-B',script],{stdio:['pipe','pipe','ignore'],windowsHide:true});
  let output='',failure=null;
  const unavailable=()=>issue(label+' requires Python with the market research dependencies. Check PORTFOLIO_RISK_PYTHON.',503);
  const timer=setTimeout(()=>{
   failure=issue(label+' calculation timed out',504);
   child.kill('SIGKILL');
  },12000);
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
   output+=chunk;
   if(output.length>maxOutput){
    failure=issue(label+' result exceeded its size limit',502);
    child.kill('SIGKILL');
   }
  });
  child.stdin.on('error',()=>{});
  child.once('error',()=>{clearTimeout(timer);reject(unavailable());});
  child.once('close',code=>{
   clearTimeout(timer);
   if(failure){reject(failure);return;}
   if(code===2){reject(issue(label+' could not use the supplied inputs or provider history',502));return;}
   if(code!==0){reject(unavailable());return;}
   try{resolve(JSON.parse(output));}catch{reject(issue(label+' returned an invalid result',502));}
  });
  child.stdin.end(JSON.stringify(request));
 });
}

function checkedInputs(body,now){
 const {weights,asOf,horizon,confidence,blockLength,benchmarkSymbol,rollingWindow}=body||{};
 if(!weights||typeof weights!=='object'||Array.isArray(weights))throw issue('Enter weights for 1–10 US symbols');
 const entries=Object.entries(weights);
 if(entries.length<1||entries.length>10||
    entries.some(([symbol,weight])=>!/^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol)||!Number.isFinite(weight)||weight<=0||weight>1)||
    Math.abs(entries.reduce((total,[,weight])=>total+weight,0)-1)>1e-9){
  throw issue('Enter 1–10 unique symbols with positive weights totaling 100%');
 }
 if(typeof asOf!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(asOf)||asOf<'2016-01-01'||asOf>=easternDay.format(now())||
    !Number.isFinite(Date.parse(asOf))||new Date(asOf).toISOString().slice(0,10)!==asOf){
  throw issue('Choose an as-of date from 2016 through yesterday in U.S. Eastern time');
 }
 if(!Number.isInteger(horizon)||horizon<1||horizon>20||![0.95,0.975,0.99].includes(confidence)){
  throw issue('Choose a 1–20 session horizon and 95%, 97.5%, or 99% confidence');
 }
 if(blockLength!==undefined&&(!Number.isInteger(blockLength)||blockLength<1||blockLength>horizon)){
  throw issue('Choose a bootstrap block length from 1 through the horizon');
 }
 if(benchmarkSymbol!==undefined && (typeof benchmarkSymbol!=='string'||!Object.hasOwn(weights,benchmarkSymbol)||
    !Number.isInteger(rollingWindow)||rollingWindow<5||rollingWindow>252) ||
    benchmarkSymbol===undefined&&rollingWindow!==undefined){
  throw issue('Choose a holding as the benchmark and a rolling window of 5–252 sessions');
 }
 return {weights,asOf,horizon,confidence,...(blockLength===undefined?{}:{blockLength}),
  ...(benchmarkSymbol===undefined?{}:{benchmarkSymbol,rollingWindow})};
}

export function createPortfolioRiskApi({series,evaluate=evaluateWithPython,now=()=>new Date()}={}){
 let active=0;
 return async(req,res,url)=>{
  if(url.pathname!=='/api/market-hub/portfolio-risk')return false;
  const reply=(status,payload)=>{
   res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
   res.end(JSON.stringify(payload));
  };
  try{
   if(req.method!=='POST')throw issue('Method not allowed',405);
   const inputs=checkedInputs(await readRequest(req),now);
   if(active>=RUN_LIMIT)throw issue('Portfolio risk is busy. Try again shortly.',429);
   active++;
   try{
    const history=await series(Object.keys(inputs.weights).sort(),'3Y',{through:inputs.asOf});
    if(history.hasMore)throw issue('Provider history is truncated. Portfolio risk needs a complete response.',503);
    const values=Object.fromEntries(Object.entries(history.values).map(([symbol,value])=>[
     symbol,{bars:value.bars.map(({date,close})=>({date,close}))}
    ]));
    const {requestedFrom,source,feed,adjustment,fetchedAt}=history;
    reply(200,await evaluate({...inputs,history:{values,requestedFrom,source,feed,adjustment,fetchedAt}}));
   }finally{active--;}
  }catch(error){
   if(!res.destroyed){
    const status=[400,405,413,415,429,502,503,504].includes(error?.status)?error.status:502;
    reply(status,error?.status===status?{error:error.message}:{error:'Portfolio risk unavailable'});
   }
  }
  return true;
 };
}
