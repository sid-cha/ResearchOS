import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import test from 'node:test';
import snapshot from '../lib/ian-advisory-index.json' with {type:'json'};
import {createCrisisAtlasApi} from '../lib/crisis-atlas.mjs';
import {createIanDossier, IAN_ARCHIVE_URL, IAN_STUDY_EVENTS, parseIanArchive} from '../lib/hurricane-ian.mjs';
import {createMarketHub} from '../lib/market-hub.mjs';
import {createQuantLabApi} from '../lib/quant-lab.mjs';

const now=()=>new Date('2026-11-30T15:00:00Z');
const sharedPath='https://www.nhc.noaa.gov/archive/2022/al09/al092022.';
const archiveHtml='<h2>Hurricane IAN Advisory Archive</h2>'+snapshot.entries.map(([key,issue])=>{
 const day=issue.slice(0,10).replaceAll('-',''),clock=issue.slice(11,16).replace(':','');
 return `<!-- ${day} ${clock} --><a href="${sharedPath}${key}.shtml">Advisory:&nbsp;${clock} UTC</a>`;
}).join('\n');
const archiveResponse=()=>new Response(archiveHtml,{headers:{'Content-Type':'text/html; charset=UTF-8'}});

test('NHC archive intake uses recorded issuance clocks, enforces expected advisories and rejects inconsistent labels',()=>{
 const rows=parseIanArchive(archiveHtml);
 assert.equal(rows.length,97);
 assert.equal(rows[0].issuedAt,'2022-09-23T09:00:00Z');
 assert.equal(rows.find(row=>row.id==='update.09281909').issuedAt,'2022-09-28T19:10:00Z');
 assert.equal(rows.find(row=>row.id==='public_a.025').label,'Public advisory 25A');
 assert.throws(()=>parseIanArchive(archiveHtml.replace('1910 UTC','1909 UTC')),/clocks disagree/);
 assert.throws(()=>parseIanArchive(archiveHtml.replace('al092022.public.038.shtml','al052022.public.038.shtml')),/missing/);
 assert.throws(()=>parseIanArchive(archiveHtml+'\n'+archiveHtml),/duplicate/);
});

test('case reads NOAA once concurrently, gates issuer releases and provides independently labeled offline evidence',async()=>{
 let reads=0;
 const dossier=createIanDossier({now,fetchImpl:async(url,options)=>{
  reads++;assert.equal(url,IAN_ARCHIVE_URL);assert.equal(options.redirect,'error');return archiveResponse();
 }});
 const [cut,full]=await Promise.all([dossier('2022-09-28T19:10:00Z'),dossier()]);
 assert.equal(reads,1);assert.equal(cut.archive.mode,'official_archive');assert.equal(cut.archive.fetchedAt,now().toISOString());
 assert.equal(cut.timeline.at(-1).id,'ian-landfall');assert.equal(cut.advisories.at(-1).issuedAt,'2022-09-28T19:10:00Z');
 assert.deepEqual(cut.disclosures,[]);assert.equal(cut.retrospectiveReport,null);
 assert.deepEqual((await dossier('2022-10-13T12:54:45Z')).disclosures,[]);
 assert.deepEqual((await dossier('2022-10-13T12:54:46Z')).disclosures.map(d=>d.symbol),['PGR']);
 assert.deepEqual((await dossier('2022-10-19T20:54:45Z')).disclosures.map(d=>d.symbol),['PGR','ALL']);
 assert.equal(full.disclosures[1].metrics[2].usdMillions,366);
 assert.equal(full.disclosures[0].metrics[0].usdMillions,760);
 assert.deepEqual(full.timeline.map(row=>row.id),IAN_STUDY_EVENTS.map(row=>row.id));
 await assert.rejects(dossier('2022-09-31T00:00:00Z'),{status:400});
 const offline=await createIanDossier({now,fetchImpl:async()=>new Response('unavailable',{status:403})})();
 assert.equal(offline.archive.mode,'bundled_index');
 assert.equal(offline.archive.sha256,full.archive.sha256);
 assert.equal(offline.archive.fetchedAt,null);
 assert.deepEqual(offline.advisories,full.advisories);
});

test('case API serves as-of dossier and quant event and stress share the same source anchor',async t=>{
 const dossier=createIanDossier({now,fetchImpl:async()=>archiveResponse()});
 const atlas=createCrisisAtlasApi({ianDossier:dossier});
 const hub=createMarketHub({now,env:{APCA_API_KEY_ID:'fixture',APCA_API_SECRET_KEY:'fixture'},
  validateSymbol:async()=>false,fetchImpl:async()=>new Response(JSON.stringify({bars:{}}))});
 const quant=createQuantLabApi({now,series:hub.series,evaluate:async input=>input});
 const server=createServer(async (req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(await atlas(req,res,url))return;
  if(await quant(req,res,url))return;
  res.writeHead(404).end();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 const response=await fetch(base+'/api/crisis/evidence?id=hurricane-ian&asOf=2022-09-23T09%3A00%3A00Z');
 assert.equal(response.status,200);
 assert.equal((await response.json()).advisories.length,1);
 assert.equal((await fetch(base+'/api/crisis/evidence?id=hurricane-ian&asOf=x&asOf=y')).status,400);
 assert.equal((await fetch(base+'/api/crisis/evidence?id=financial-2008')).status,404);
 const run=async body=>{
  const result=await fetch(base+'/api/quant-lab/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal(result.status,200);return result.json();
 };
 const study=await run({mode:'event-study',caseId:'ian-landfall'});
 const stress=await run({mode:'stress',caseId:'ian-landfall',weights:{ALL:.5,PGR:.5},horizon:5,lossLimit:.1});
 assert.deepEqual(study.event,stress.event);
 assert.deepEqual(stress.symbols,['ALL','PGR']);
 assert(/19:10:00Z$/.test(study.event.anchor));
 assert(study.matches.every(row=>row.episode!=='ian'));
 const issuer=await run({mode:'event-study',caseId:'ian-all'});
 assert.deepEqual(issuer.symbols,['ALL','KIE']);
 assert.equal(issuer.event.precision,'filing');
});
