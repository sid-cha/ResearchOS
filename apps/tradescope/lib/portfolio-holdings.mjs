const fail=(message,status=400)=>Object.assign(Error(message),{status});
export function createPortfolioHoldings({series}){
 let active=0;
 return async function value(holdings){
  if(!Array.isArray(holdings)||holdings.length<1||holdings.length>10||holdings.some(h=>!h||!/^[A-Z][A-Z0-9.-]{0,11}$/.test(h.symbol)||!Number.isFinite(h.shares)||h.shares<=0||h.shares>1e8||!Number.isFinite(h.costPerShare)||h.costPerShare<=0||h.costPerShare>1e8)||new Set(holdings.map(h=>h.symbol)).size!==holdings.length)throw fail('Choose 1–10 unique symbols with positive share counts and per-share cost basis');
  if(active>=2)throw fail('Portfolio valuation busy',429);
  active++;
  try{
   const report=await series(holdings.map(h=>h.symbol),'1M');
   if(report?.source!=='ALPACA_IEX')throw fail('Unsupported price source',502);
   const rows=holdings.map(({symbol,shares,costPerShare})=>{
    const last=report.values?.[symbol]?.last;
    const valid=Number.isFinite(last?.close)&&last.close>0&&typeof last.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(last.date);
    const marketValue=valid?shares*last.close:null,costBasis=shares*costPerShare;
    return {symbol,shares,costPerShare,costBasis,close:valid?last.close:null,asOf:valid?last.date:null,marketValue,
     unrealizedPL:valid?marketValue-costBasis:null,allocation:null};
   });
   const dates=new Set(rows.map(r=>r.asOf)),complete=dates.size===1&&!dates.has(null)&&!report.hasMore;
   const marketValue=complete?rows.reduce((sum,r)=>sum+r.marketValue,0):null,costBasis=rows.reduce((sum,r)=>sum+r.costBasis,0);
   if(complete)for(const r of rows)r.allocation=r.marketValue/marketValue;
   return {schemaVersion:1,status:complete?'AVAILABLE':'INCOMPLETE_COMMON_SESSION',source:report.source,adjustment:report.adjustment,
    asOf:complete?rows[0].asOf:null,rows,marketValue,costBasis,unrealizedPL:complete?marketValue-costBasis:null,
    unrealizedReturn:complete?marketValue/costBasis-1:null,
    note:'Latest completed IEX daily close, not live executable value. Current shares and cost basis are user supplied; no cash flows, dividends, realized profit, fees or time-weighted return.'};
  }finally{active--;}
 };
}
export function createPortfolioHoldingsApi({value}){
 return async(req,res,url)=>{
  if(url.pathname!=='/api/v1/portfolio/holdings')return false;
  let status=200,result;
  try{
   if(req.method!=='POST')throw fail('Method not allowed',405);
   if(url.search||req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin&&req.headers.origin!=='http://'+req.headers.host))throw fail('Local same-origin request required',403);
   if(req.headers['content-type']?.split(';')[0].trim()!=='application/json')throw fail('JSON required',415);
   let text='',bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>4096)throw fail('Request too large',413);text+=chunk;}
   let body;try{body=JSON.parse(text);}catch{throw fail('Invalid JSON');}
   if(!body||Array.isArray(body)||Object.keys(body).some(k=>k!=='holdings'))throw fail('Expected holdings');
   result=await value(body.holdings);
  }catch(e){status=[400,403,405,413,415,429,503,504].includes(e?.status)?e.status:502;result={error:status===502?'Portfolio price data unavailable':status===503?'Configure market data credentials':e.message};}
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(result));return true;
 };
}
