import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveStock,runStockResearch,validStockQuery} from '../services/stock-research.ts';
test('ticker, company name and stated typo resolve to the actual NVIDIA pilot symbol without network',async()=>{
 for(const q of ['NVDA','NVIDIA','nvidea']){const r=await resolveStock(q,()=>{throw Error('must not call directory');});assert.equal(r.exact.symbol,'NVDA');}
 assert(!validStockQuery('\x00NVDA'));assert(!validStockQuery('x'.repeat(81)));
});
test('ambiguous names present choices rather than automatically evaluating unrelated issuer',async()=>{
 const r=await resolveStock('Acme Group',async(path)=>path.includes('/search?')?{results:[{symbol:'ACM',name:'Acme Corp'},{symbol:'ACME',name:'Acme Holdings'}]}:{instruments:[{symbol:'ACM'}]});
 assert.equal(r.exact,null);assert.equal(r.matches[0].registered,true);assert.equal(r.matches[1].registered,false);
});
test('no market reads without opt-in, only issuer-tagged observations and symbol-bound graph',async()=>{
 const calls=[],report=await runStockResearch({symbol:'NVDA',name:'NVIDIA',registered:true},async path=>{
  calls.push(path);
  if(path.includes('/radar'))return {schemaVersion:1,items:[{symbol:'NVDA',id:'nvda',title:'Issuer observation',observed:'2020-01-01T00:00:00Z'},{symbol:'AAPL',id:'aapl',title:'Other issuer',observed:'2020-01-01T00:00:00Z'}]};
  if(path.includes('/exposure?'))return {schemaVersion:1,symbol:'AAPL',paths:[{id:'wrong',originNodeId:'fake'}]};
  return null;
 },false);
 assert(!calls.some(p=>/\/market\/|company\/explorer|\/research\/|intraday/.test(p)));
 assert.equal(report.symbol,'NVDA');assert.equal(report.sections.find(s=>s.id==='events').rows.length,1);assert.equal(report.sections.find(s=>s.id==='exposure').rows.length,0);
 assert.equal(report.sections.find(s=>s.id==='prediction').status,'DISABLED');
 assert(!JSON.stringify(report).includes('Other issuer'));
});
test('research invokes existing engines for a single symbol and withholds missing values',async()=>{
 const calls=[],r=await runStockResearch({symbol:'NVDA',name:'NVIDIA',registered:true},async path=>{calls.push(path);return null;},true);
 assert(calls.some(p=>p.includes('/research/conditions?symbol=NVDA')));
 assert(calls.some(p=>p.includes('/research/predictive?symbol=NVDA')));
 assert(calls.every(p=>!p.includes('AAPL')));
 assert(r.sections.every(s=>s.rows.length===0));assert.equal(r.bars.length,0);
});
