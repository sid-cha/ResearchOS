/** First versioned, read-only local application contract. Existing APIs stay
 * compatible; this is not a public authenticated gateway. */
export function createWorkspaceApi({evaluation,stream,providers,company}){
 const paths=new Map([
  ['/api/v1/contracts',()=>({schemaVersion:1,scope:'local-workstation',routes:[...paths.keys()].map(path=>({path,methods:['GET']})).concat([{path:'/api/v1/company/explorer',methods:['GET']},{path:'/api/v1/portfolio/holdings',methods:['POST']}],[...aliases].map(([path,[,methods]])=>({path,methods})))} )],
  ['/api/v1/market/evaluations',()=>evaluation.snapshot()],
  ['/api/v1/market/alerts',()=>evaluation.alerts()],
  ['/api/v1/market/feed',()=>({schemaVersion:1,marketData:stream.getHealth()})],
  ['/api/v1/data/providers',()=>({schemaVersion:1,...providers.catalog()})]
 ]);
 return async (req,res,url)=>{
  if(!url.pathname.startsWith('/api/v1/'))return false;
  if(url.pathname==='/api/v1/company/explorer'&&company){
   let status=200,data;
   try{
    if(req.method!=='GET')throw Object.assign(Error('Method not allowed'),{status:405});
    const q=url.searchParams;
    if(q.getAll('symbol').length!==1||q.getAll('range').length>1||[...q.keys()].some(k=>!['symbol','range'].includes(k)))throw Object.assign(Error('Invalid company query'),{status:400});
    data=await company({symbol:q.get('symbol'),range:q.get('range')||'1Y'});
   }catch(e){status=[400,405,429].includes(e?.status)?e.status:502;data={error:status===502?'Company workspace unavailable':e.message};}
   res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
   res.end(JSON.stringify(data));return true;
  }
  const action=paths.get(url.pathname);
  const status=req.method!=='GET'?405:!action?404:url.search?400:200;
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(status===200?action():{error:status===405?'Method not allowed':status===404?'Unknown versioned endpoint':'Unexpected query'}));
  return true;
 };
}

// Explicit compatibility aliases only; no generic forwarding or private workspace routes.
const aliases=new Map([
 ['/api/v1/research/catalog',['/api/research/catalog',['GET']]],
 ['/api/v1/research/screens',['/api/research/screens',['GET','POST']]],
 ['/api/v1/research/screen',['/api/research/screen',['POST']]],
 ['/api/v1/research/predictive',['/api/research/predictive',['GET']]],
 ['/api/v1/intelligence/events',['/api/global-events/events',['GET']]],
 ['/api/v1/intelligence/status',['/api/global-events/status',['GET']]],
 ['/api/v1/intelligence/climate-catalog',['/api/climate-numeric/catalog',['GET']]],
 ['/api/v1/intelligence/commodities',['/api/commodity/catalog',['GET']]],
 ['/api/v1/intelligence/commodity-companies',['/api/commodity/companies',['GET']]],
 ['/api/v1/quant/catalog',['/api/quant-lab/catalog',['GET']]],
 ['/api/v1/company/search',['/api/discovery/search',['GET']]],
 ['/api/v1/company/instruments',['/api/discovery/instruments',['GET']]],
 ['/api/v1/company/intraday',['/api/chart/intraday',['GET']]],
 ['/api/v1/data/probe',['/api/provider-control/probe',['POST']]],
 ['/api/v1/intelligence/event-detail',['/api/global-events/detail',['GET']]],
 ['/api/v1/intelligence/event-refresh',['/api/global-events/refresh',['POST']]],
 ['/api/v1/intelligence/climate-observations',['/api/climate-numeric/view',['GET']]],
 ['/api/v1/intelligence/commodity-events',['/api/commodity/events',['GET']]],
 ['/api/v1/intelligence/commodity-fundamentals',['/api/commodity/fundamentals/catalog',['GET']]],
 ['/api/v1/intelligence/gdelt',['/api/commodity/fundamentals/gdelt',['GET']]],
 ['/api/v1/intelligence/crisis-catalog',['/api/crisis/catalog',['GET']]],
 ['/api/v1/intelligence/crisis-case',['/api/crisis/case',['GET']]],
 ['/api/v1/intelligence/crisis-evidence',['/api/crisis/evidence',['GET']]],
 ['/api/v1/intelligence/transmission-catalog',['/api/transmission-dossier/catalog',['GET']]],
 ['/api/v1/research/agent-catalog',['/api/agent-desk/catalog',['GET']]],
 ['/api/v1/research/validation-catalog',['/api/agent-validation/catalog',['GET']]],
 ['/api/v1/quant/backtest-catalog',['/api/backtest/catalog',['GET']]],
 ['/api/v1/quant/replay',['/api/research/mbo/replay',['GET']]],
 ['/api/v1/quant/orderbook-capabilities',['/api/research/mbo/capabilities',['GET']]],
 ['/api/v1/quant/run',['/api/quant-lab/run',['POST']]],
 ['/api/v1/portfolio/risk',['/api/market-hub/portfolio-risk',['POST']]]
]);
export function resolveVersionedAlias(url,method){
 const screen=/^\/api\/v1\/research\/screens\/([a-z0-9_-]{1,100}(?:(?:%3A|:)[a-z0-9_-]{1,100}){0,2})$/i.exec(url.pathname);
 const match=aliases.get(url.pathname)||(screen?['/api/research/screens/'+screen[1],['DELETE']]:null);
 if(!match||!match[1].includes(method))return url;
 const target=new URL(url);target.pathname=match[0];return target;
}
