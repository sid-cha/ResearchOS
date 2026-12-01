export const DEFAULT_SYMBOLS = Object.freeze(['NVDA','AAPL','MSFT','TSLA','SPY','AMD','QQQ','META','AMZN','PLTR']);

const numberOrNull=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
const quantityOrNull=value=>numberOrNull(value)!==null&&value>=0?value:null;
const venueOrNull=value=>typeof value==='string'&&/^[A-Za-z0-9@#*?._:+/-]{1,32}$/.test(value)?value:null;

export function publicTrade(symbol,t){
 if(!t||numberOrNull(t.p)===null||t.p<=0||typeof t.t!=='string')return null;
 return {symbol,sourceId:typeof t.i==='string'||Number.isSafeInteger(t.i)?String(t.i):null,time:t.t,price:t.p,
  quantity:quantityOrNull(t.s),venue:venueOrNull(t.x),conditions:Array.isArray(t.c)?t.c.filter(c=>venueOrNull(c)!==null).slice(0,32):null};
}
export function publicQuote(symbol,q){
 if(!q||typeof q.t!=='string')return null;
 return {symbol,time:q.t,bid:numberOrNull(q.bp),ask:numberOrNull(q.ap),bidSize:quantityOrNull(q.bs),
  askSize:quantityOrNull(q.as),bidVenue:venueOrNull(q.bx),askVenue:venueOrNull(q.ax)};
}
export function sanitizeSnapshots(snapshots){
 const result={};
 for(const sym of DEFAULT_SYMBOLS){
  const a=snapshots?.[sym];
  if(!a)continue;
  result[sym]={trade:publicTrade(sym,a.latestTrade),quote:publicQuote(sym,a.latestQuote),
   minuteBar:a.minuteBar?{time:a.minuteBar.t,open:a.minuteBar.o,high:a.minuteBar.h,low:a.minuteBar.l,close:a.minuteBar.c,volume:a.minuteBar.v}:null,
   previousClose:Number(a.prevDailyBar?.c)||null};
 }
 return result;
}

export const snapshotPath='/v2/stocks/snapshots?'+new URLSearchParams({symbols:DEFAULT_SYMBOLS.join(','),feed:'iex'});

export function snapshotPayload(response){
 return {source:'ALPACA_IEX',mode:'LATEST_AVAILABLE',transport:'snapshot-polling',provider:'alpaca',feed:'iex',coverage:'single-venue',
  fetchedAt:new Date().toISOString(),snapshots:sanitizeSnapshots(response)};
}
