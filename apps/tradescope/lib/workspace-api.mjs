/** First versioned, read-only local application contract. Existing APIs stay
 * compatible; this is not a public authenticated gateway. */
export function createWorkspaceApi({evaluation,stream,providers}){
 const paths=new Map([
  ['/api/v1/market/evaluations',()=>evaluation.snapshot()],
  ['/api/v1/market/feed',()=>({schemaVersion:1,marketData:stream.getHealth()})],
  ['/api/v1/data/providers',()=>({schemaVersion:1,...providers.catalog()})]
 ]);
 return (req,res,url)=>{
  if(!url.pathname.startsWith('/api/v1/'))return false;
  const action=paths.get(url.pathname);
  const status=req.method!=='GET'?405:!action?404:url.search?400:200;
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(status===200?action():{error:status===405?'Method not allowed':status===404?'Unknown versioned endpoint':'Unexpected query'}));
  return true;
 };
}
