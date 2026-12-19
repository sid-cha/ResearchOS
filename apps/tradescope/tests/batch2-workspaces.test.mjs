import test from 'node:test';
import assert from 'node:assert/strict';
import {createCompanyWorkspace} from '../lib/company-workspace.mjs';
import {createWorkspaceApi,resolveVersionedAlias} from '../lib/workspace-api.mjs';
import {liveIndicators,descriptiveSignals} from '../lib/live-indicators.mjs';
test('company workspace independently reports failed, empty and populated providers',async()=>{
 const load=createCompanyWorkspace({market:{series:async()=>({source:'IEX',values:{AAPL:{bars:[{date:'2026-01-01',close:20}]}}}),financials:async()=>{throw Object.assign(Error('sensitive upstream'),{status:503});}},
 sources:{filings:async()=>({filings:[{id:'sec:1'}]}),news:async()=>({events:[]})}});
 const result=await load({symbol:'AAPL'});
 assert.equal(result.sections.price.status,'AVAILABLE');assert.equal(result.sections.financials.status,'NOT_CONFIGURED_OR_UNAVAILABLE');
 assert.equal(result.sections.filings.status,'AVAILABLE');assert.equal(result.sections.news.status,'EMPTY');
 assert.ok(!JSON.stringify(result).includes('sensitive upstream'));
 await assert.rejects(load({symbol:'../../secret'}),{status:400});
 const api=createWorkspaceApi({company:load});
 let status,body;
 const response={writeHead:s=>status=s,end:s=>body=JSON.parse(s)};
 await api({method:'GET'},response,new URL('http://localhost/api/v1/company/explorer?symbol=AAPL'));
 assert.equal(status,200);assert.equal(body.symbol,'AAPL');
 await api({method:'GET'},response,new URL('http://localhost/api/v1/company/explorer?symbol=AAPL&symbol=MSFT'));
 assert.equal(status,400);
});
test('versioned aliases preserve method, query, encoded IDs and restrict forwarding',()=>{
 const root='http://localhost';
 const map=(path,method)=>resolveVersionedAlias(new URL(path,root),method);
 assert.equal(map('/api/v1/research/screens/saved%3A1','DELETE').pathname,'/api/research/screens/saved%3A1');
 assert.equal(map('/api/v1/intelligence/events?family=climate','GET').search,'?family=climate');
 assert.equal(map('/api/v1/intelligence/events','POST').pathname,'/api/v1/intelligence/events');
 assert.equal(map('/api/v1/private/cases','GET').pathname,'/api/v1/private/cases');
});
test('indicator windows are explicit and flat/up/down series match known results',()=>{
 const series=(n,fn)=>Array.from({length:n},(_,i)=>({close:fn(i)}));
 assert.deepEqual(liveIndicators([]),{ema12:null,ema26:null,rsi14:null,macd:null,macdSignal:null,macdHistogram:null,returnZScore:null});
 assert.equal(liveIndicators(series(15,()=>10)).rsi14,50);
 assert.equal(liveIndicators(series(15,i=>100-i)).rsi14,0);
 const up=liveIndicators(series(40,i=>100+i));
 assert.equal(up.rsi14,100);assert.equal(up.macd,7);assert.equal(up.macdSignal,7);
 assert.equal(liveIndicators(series(33,i=>100+i)).macdSignal,null);
 assert.deepEqual(descriptiveSignals(up,2),['RSI_HIGH','VOLUME_ANOMALY']);
 const anomaly=liveIndicators(series(22,i=>i===21?200:100+i));
 assert.ok(anomaly.returnZScore>3);
 assert.ok(descriptiveSignals(anomaly,null).includes('RETURN_ANOMALY'));
});
test('predictive validation abstains before fitting non-chronological input',async()=>{
 const {evaluatePredictiveBaseline}=await import('../lib/predictive-baseline.mjs');
 const a={time:'2026-01-01T15:00:00Z',open:10,high:12,low:9,close:11,volume:12},b={...a,time:'2026-01-01T15:05:00Z'};
 for(const bars of [[b,a],[a,a]]){const report=evaluatePredictiveBaseline(bars);assert.equal(report.abstained,true);assert.equal(report.walkForward.abstentionReason,'Non-chronological input');}
});
