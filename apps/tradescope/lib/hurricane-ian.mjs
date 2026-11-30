import {createHash} from 'node:crypto';
import snapshot from './ian-advisory-index.json' with {type:'json'};

export const IAN_CASE_ID='hurricane-ian';
export const IAN_ARCHIVE_URL=snapshot.archiveUrl;
const ARCHIVE_ROOT='https://www.nhc.noaa.gov/archive/2022/al09/al092022.';
const FINAL_REPORT='https://www.nhc.noaa.gov/data/tcr/AL092022_Ian.pdf';
const KEY=/^(?:public(?:_[a-z])?\.\d{3}|update\.\d{8})$/;
const UTC=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const BODY_LIMIT=160000;
const wrong=(message,status=400)=>Object.assign(new Error(message),{status});

const disclosures=[
 {symbol:'PGR',issuer:'Progressive',acceptedAt:'2022-10-13T12:54:46Z',
  source:'Progressive Form 8-K, Exhibit 99',accession:'0000080661-22-000077',
  filingUrl:'https://www.sec.gov/Archives/edgar/data/80661/000008066122000077/0000080661-22-000077-index.htm',
  url:'https://www.sec.gov/Archives/edgar/data/80661/000008066122000077/pgr2022930ex99earningsrele.htm',
  periodEnd:'2022-09-30',basis:'September catastrophe losses incurred',
  metrics:[{name:'Ian catastrophe losses incurred',usdMillions:760},{name:'Share of reported Ian losses in Florida',percent:95,qualifier:'more than'}],
  interpretation:'The issuer tied reported losses to Ian’s multiple landfalls, primarily claims incurred but not yet reported. The total is the issuer’s September accounting estimate.'},
 {symbol:'ALL',issuer:'Allstate',acceptedAt:'2022-10-19T20:54:45Z',
  source:'Allstate Form 8-K, Exhibit 99.1',accession:'0000899051-22-000071',
  filingUrl:'https://www.sec.gov/Archives/edgar/data/899051/000089905122000071/0000899051-22-000071-index.htm',
  url:'https://www.sec.gov/Archives/edgar/data/899051/000089905122000071/exhibit991newsrelease101922.htm',
  periodEnd:'2022-09-30',basis:'Pre-tax estimates excluding National Flood Insurance Program losses',
  metrics:[{name:'Gross catastrophe loss estimate',usdMillions:671},{name:'Anticipated reinsurance recoveries',usdMillions:305},
   {name:'Net catastrophe loss estimate',usdMillions:366}],
  interpretation:'The net estimate reflects expected reinsurance recovery. It measures the issuer’s disclosed estimate at that date.'}
];

export const IAN_ISSUER_SYMBOLS=Object.freeze(disclosures.map(item=>item.symbol));

export const IAN_STUDY_EVENTS=Object.freeze([
 {id:'ian-advisory',name:'Ian · first NHC advisory',anchor:'2022-09-23T09:00:00Z',precision:'release',
  source:'National Hurricane Center',url:ARCHIVE_ROOT+'public.001.shtml',symbol:'KIE',benchmark:'SPY'},
 {id:'ian-landfall',name:'Ian · southwest Florida landfall bulletin',anchor:'2022-09-28T19:10:00Z',precision:'release',
  source:'National Hurricane Center',url:ARCHIVE_ROOT+'update.09281909.shtml',symbol:'KIE',benchmark:'SPY'},
 ...disclosures.map(item=>({id:'ian-'+item.symbol.toLowerCase(),name:'Ian · '+item.issuer+' loss disclosure',
  anchor:item.acceptedAt,precision:'filing',source:item.source,url:item.url,symbol:item.symbol,benchmark:'KIE'}))
].map(item=>Object.freeze({...item,group:'Weather advisories',episode:'ian'})));

const first=IAN_STUDY_EVENTS[0];
const landfall=IAN_STUDY_EVENTS[1];
const latest='2022-10-02T03:00:00Z';
const checkpoints=[
 {...first,explanation:'NHC issued advisory 1 for Tropical Depression Nine, later named Ian.'},
 {...landfall,explanation:'NHC issued its southwest Florida landfall bulletin near Cayo Costa.'},
 ...IAN_STUDY_EVENTS.slice(2).map(item=>({...item,explanation:'The issuer published an event-specific insurance loss disclosure through EDGAR.'}))
];

function normalizedIndex(entries){
 const found=new Map();
 for(const [key,issuedAt] of entries){
  if(!KEY.test(key)||!UTC.test(issuedAt)||issuedAt<first.anchor||issuedAt>latest||
     new Date(issuedAt).toISOString()!==issuedAt.replace('Z','.000Z')||found.has(key))throw wrong('Unexpected or duplicate NHC archive entry',502);
  found.set(key,issuedAt);
 }
 for(let i=1;i<=38;i++){
  if(!found.has('public.'+String(i).padStart(3,'0')))throw wrong('NHC archive is missing a numbered public advisory',502);
 }
 if(found.get('public.001')!==first.anchor||found.get('update.09281909')!==landfall.anchor||
    found.get('public.038')!==latest)throw wrong('NHC archive checkpoints do not match the Ian advisory record',502);
 return [...found].sort(([leftKey,left],[rightKey,right])=>left.localeCompare(right)||leftKey.localeCompare(rightKey))
  .map(([key,issuedAt])=>{
   const match=/^public(?:_([a-z]))?\.(\d{3})$/.exec(key);
   const label=match?'Public advisory '+Number(match[2])+(match[1]?.toUpperCase()||''):'Tropical cyclone update';
   return {id:key,issuedAt,label,url:ARCHIVE_ROOT+key+'.shtml'};
  });
}

export function parseIanArchive(html){
 if(typeof html!=='string'||!/<h[1-4][^>]*>\s*Hurricane Ian Advisory Archive\s*<\/h[1-4]>/i.test(html)){
  throw wrong('Unexpected NHC archive page',502);
 }
 const entries=[];
 const htmlLinks=/<!--\s*(\d{8})\s+(\d{4})\s*-->\s*<a\s+href=(["'])([^"']+)\3[^>]*>\s*([^<]+)<\/a>/gi;
 for(const [,day,clock,,href,label] of html.matchAll(htmlLinks)){
  const url=new URL(href,IAN_ARCHIVE_URL);
  if(!url.href.startsWith(ARCHIVE_ROOT)||!url.href.endsWith('.shtml'))continue;
  const key=url.href.slice(ARCHIVE_ROOT.length,-6);
  if(!KEY.test(key))continue;
  const time=/\b(\d{4})\s+UTC\s*$/i.exec(label)?.[1];
  if(time!==clock)throw wrong('Published and indexed NHC advisory clocks disagree',502);
  entries.push([key,day.slice(0,4)+'-'+day.slice(4,6)+'-'+day.slice(6)+'T'+clock.slice(0,2)+':'+clock.slice(2)+':00Z']);
 }
 return normalizedIndex(entries);
}
const bundled=normalizedIndex(snapshot.entries);
async function readArchive(fetchImpl){
 const response=await fetchImpl(IAN_ARCHIVE_URL,{headers:{Accept:'text/html'},redirect:'error',signal:AbortSignal.timeout(4000)});
 if(!response.ok||!/^text\/html\b/i.test(response.headers.get('content-type')||'')||
    Number(response.headers.get('content-length'))>BODY_LIMIT||!response.body){
  await response.body?.cancel();
  throw wrong('NHC archive unavailable',502);
 }
 const reader=response.body.getReader(),chunks=[];
 let size=0;
 try{
  while(true){
   const {value,done}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>BODY_LIMIT){await reader.cancel();throw wrong('NHC archive exceeds its response limit',502);}
   chunks.push(Buffer.from(value));
  }
 }finally{reader.releaseLock();}
 return parseIanArchive(Buffer.concat(chunks).toString('utf8'));
}
function indexRecord(entries,mode,fetchedAt=null){
 return {entries,mode,fetchedAt,sha256:createHash('sha256').update(JSON.stringify(entries)).digest('hex')};
}
const offline=indexRecord(bundled,'bundled_index');

export function createIanDossier({fetchImpl=fetch,now=()=>new Date()}={}){
 let cached=null,expiresAt=0,pending=null;
 async function archive(){
  if(cached&&now().getTime()<expiresAt)return cached;
  if(pending)return pending;
  pending=(async()=>{
   try{
    cached=indexRecord(await readArchive(fetchImpl),'official_archive',now().toISOString());
    expiresAt=now().getTime()+6*60*60*1000;
   }catch{
    if(!cached)cached=offline;
    else if(cached.fetchedAt)cached={...cached,mode:'last_successful_archive'};
    expiresAt=now().getTime()+5*60*1000;
   }
   return cached;
  })();
  try{return await pending;}finally{pending=null;}
 }
 return async function dossier(asOf=null){
  let cutoff=null;
  if(asOf!==null){
   if(typeof asOf!=='string'||!UTC.test(asOf)||!Number.isFinite(Date.parse(asOf))){
    throw wrong('Use an ISO UTC evidence cutoff, such as 2022-09-28T19:10:00Z');
   }
   cutoff=new Date(asOf).toISOString();
   if(cutoff.slice(0,19)!==asOf.slice(0,19)||Date.parse(cutoff)>now().getTime())throw wrong('Choose a valid historical cutoff');
  }
  const visible=at=>cutoff===null||Date.parse(at)<=Date.parse(cutoff);
  const {entries,...record}=await archive();
  return structuredClone({schemaVersion:1,caseId:IAN_CASE_ID,eventId:snapshot.stormId,asOf:cutoff,archive:{
   ...record,url:IAN_ARCHIVE_URL,visibleCount:entries.filter(row=>visible(row.issuedAt)).length
  },advisories:entries.filter(row=>visible(row.issuedAt)),timeline:checkpoints.filter(row=>visible(row.anchor)),
  disclosures:disclosures.filter(row=>visible(row.acceptedAt)),
  retrospectiveReport:cutoff===null?{url:FINAL_REPORT,source:'NHC Tropical Cyclone Report'}:null,
  limitations:[
   'The advisory timestamps come from NOAA’s present archive index. They identify the recorded issuance clock, while the index retrieval time records when TradeScope checked the archive.',
   'Issuer evidence is gated by the EDGAR acceptance clock in U.S. Eastern time, converted to UTC. An earlier company announcement is possible.',
   'Estimates reflect issuer accounting and reinsurance terms at disclosure. The firms’ reported figures use different bases.',
   'The 1-, 5-, and 20-session market studies are retrospective. Concurrent news can influence those returns.'
  ]});
 };
}
