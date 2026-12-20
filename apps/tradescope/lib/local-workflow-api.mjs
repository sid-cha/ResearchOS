// Explicit loopback-only workflow routes. No generic forwarding of private APIs.
const fail=(message,status=400)=>Object.assign(Error(message),{status});
export function localRequest(req,host){
 if(!['127.0.0.1','localhost','::1'].includes(host)||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.remoteAddress)||
 req.headers['sec-fetch-site']==='cross-site')throw fail('Local loopback workstation required',403);
 let url;try{url=new URL('http://'+req.headers.host);}catch{throw fail('Invalid workstation host',403);}
 if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.username||url.password||url.pathname!=='/'||url.search||url.hash||
 (req.headers.origin&&req.headers.origin!==url.origin))throw fail('Local same-origin workstation required',403);
}
export async function workflowBody(req){
 if(req.headers['x-tradescope-local-workflow']!=='1')throw fail('Explicit local workflow request required',403);
 if(req.headers['content-type']?.split(';')[0].trim()!=='application/json')throw fail('JSON request required',415);
 let text='',bytes=0;for await(const part of req){bytes+=part.length;if(bytes>4096)throw fail('Request too large',413);text+=part;}
 let body;try{body=JSON.parse(text);}catch{throw fail('Invalid JSON');}
 if(!body||typeof body!=='object'||Array.isArray(body))throw fail('Expected a JSON object');return body;
}
export function createLocalWorkflowApi({host,ledger,history,desk,cases,validateSymbol}){
 const routes=new Set(['/api/v1/local/portfolio/journal','/api/v1/local/portfolio/history','/api/v1/local/research/investigation']);
 let historicalActive=false;
 return async(req,res,url)=>{
  if(!routes.has(url.pathname))return false;
  let status=200,data;
  try{
   localRequest(req,host);
   if(url.pathname.endsWith('/portfolio/journal')){
    if(url.search)throw fail('Unexpected query');
    if(req.method==='GET')data=await ledger.snapshot();
    else if(req.method==='POST'){const body=await workflowBody(req);if(Object.keys(body).some(k=>!['id','expectedRevision','transaction'].includes(k)))throw fail('Unexpected transaction fields');data=await ledger.append(body);status=data.duplicate?200:201;}
    else throw fail('Method not allowed',405);
   }else if(url.pathname.endsWith('/portfolio/history')){
    if(req.method!=='GET')throw fail('Method not allowed',405);
    if(url.searchParams.size!==2||url.searchParams.getAll('start').length!==1||url.searchParams.getAll('end').length!==1)throw fail('Choose start/end');
    if(historicalActive)throw fail('Historical valuation busy',429);
    historicalActive=true;try{data=await history({start:url.searchParams.get('start'),end:url.searchParams.get('end')});}finally{historicalActive=false;}
   }else{
    if(req.method!=='POST'||url.search)throw fail('Method not allowed',405);
    const body=await workflowBody(req);
    if(Object.keys(body).some(k=>!['runId','symbol'].includes(k))||!/^[A-Z][A-Z0-9.-]{0,11}$/.test(body.symbol||'')||!await validateSymbol(body.symbol))throw fail('Choose a saved run and registered issuer');
    const run=await desk.get(body.runId);
    data=await cases.createFromDeskRun({run,symbol:body.symbol});status=201;
   }
  }catch(e){status=[400,403,404,405,409,413,415,422,429,503,504].includes(e?.status)?e.status:502;data={error:status===502?'Local workflow unavailable':status===503?'Local storage or market data unavailable':e.message};}
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));return true;
 };
}
