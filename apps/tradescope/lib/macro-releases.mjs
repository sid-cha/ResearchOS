import {appendFile,mkdir,readFile,stat} from 'node:fs/promises';
import {dirname} from 'node:path';
import {addDays,eastern,fault,isoDay,sourceJson,sourceText} from './research-provider.mjs';

const ARCHIVE='https://www.bls.gov/bls/news-release/cpi.htm';
const phase=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const stamp=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z)?$/.test(value)?
 new Date(value.endsWith('Z')?value:value+'Z'):null;
const parsedPct=value=>typeof value==='string'&&/^[-+]?\d+(?:\.\d+)?\s*%?$/.test(value.trim())?Number(value.replace('%','')):null;
export function parseBlsArchive(html){
 const found=new Set();
 for(const m of html.matchAll(/href=["'](?:https:\/\/www\.bls\.gov)?\/news\.release\/archives\/cpi_(\d{2})(\d{2})(\d{4})\.htm["']/gi)){
  const day=m[3]+'-'+m[1]+'-'+m[2];if(isoDay(day))found.add(day);
 }
 if(!found.size)throw fault('BLS archive returned no recognized CPI releases',502);
 return [...found].sort().reverse();
}
export function parseBlsCpi(html,day){
 const plain=html.replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|#160);/gi,' ').replace(/\s+/g,' ');
 const clock=/8:30\s*a\.?m\.?\s*\(ET\)/i.test(plain) ? ['12','13'].map(h=>day+'T'+h+':30:00Z').find(ts=>phase.format(new Date(ts))==='08:30'):null;
 const dateLabel=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'long',day:'numeric',year:'numeric'}).format(new Date(day));
 if(!clock||!plain.toLowerCase().includes(dateLabel.toLowerCase()))throw fault('BLS archive lacks a verified release date or time',502);
 const summary=plain.match(/Consumer Price Index for All Urban Consumers\s*\(CPI-U\)\s+((?:rose|increased|fell|decreased|declined)\s+\d+(?:\.\d+)?\s+percent|was unchanged)[^.]{0,230}/i)?.[0];
 const match=/\b(rose|increased|fell|decreased|declined)\s+(\d+(?:\.\d+)?)\s+percent/i.exec(summary||'');
 if(!summary||!/seasonally adjusted/i.test(summary))throw fault('BLS release lacks a supported seasonally adjusted monthly CPI headline',502);
 return {anchor:clock,actual:match?Number(match[2])*(/fell|decreased|declined/i.test(match[1])?-1:1):0};
}
const cpiUrl=day=>'https://www.bls.gov/news.release/archives/cpi_'+day.slice(5,7)+day.slice(8)+day.slice(0,4)+'.htm';

export function createMacroReleases({fetchImpl=fetch,env=process.env,filename,now=()=>new Date()}={}){
 let cache=null,lastIndex=0,timer=null,running=null;
 async function list(){
  const time=now().getTime();
  if(cache&&time-lastIndex<3600000)return cache;
  const entries=parseBlsArchive(await sourceText(fetchImpl,ARCHIVE,{label:'BLS CPI archive',max:950000}));
  cache=entries.filter(day=>day>='2016-01-01'&&day<=eastern.format(now()));
  lastIndex=time;return cache;
 }
 async function snapshots(){
  if(!filename)return [];
  try{
   if((await stat(filename)).size>524288)throw fault('Macro consensus journal is full',503);
   return (await readFile(filename,'utf8')).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
  }catch(error){if(error.code==='ENOENT')return [];throw error;}
 }
 async function get(day){
  if(!isoDay(day)||day<'2016-01-01'||day>eastern.format(now()))throw fault('Choose an eligible BLS release date');
  const url=cpiUrl(day);
  const result=parseBlsCpi(await sourceText(fetchImpl,url,{label:'BLS CPI release',max:2600000}),day);
  if(Date.parse(result.anchor)>Number(now()))throw fault('This CPI release is pending',404);
  const reports=await snapshots();
  const consensus=reports.filter(row=>row.release===result.anchor&&Date.parse(row.observedAt)<Date.parse(result.anchor))
   .sort((a,b)=>b.observedAt.localeCompare(a.observedAt))[0]??null;
  return {id:'cpi-'+day,name:'U.S. headline CPI monthly release',source:'U.S. Bureau of Labor Statistics',url,
   group:'CPI releases',episode:'cpi-'+day,precision:'release',symbol:'SPY',benchmark:'TLT',...result,
   units:'% month over month, seasonally adjusted',
   surprise:consensus?{actual:result.actual,expectation:consensus.forecast,expectedAt:consensus.observedAt,
    source:'Trading Economics survey consensus · observed before release',verification:'pre-release local capture'}:null};
 }
 async function capture(){
  if(running)return running;
  const task=async()=>{
   const key=env.TE_API_KEY;
   if(!key||!filename||env.TE_CONSENSUS_CAPTURE_ENABLED!=='true')return;
   const observedAt=now().toISOString(),day=observedAt.slice(0,10);
   const url=new URL('https://api.tradingeconomics.com/calendar/country/united%20states/'+day+'/'+addDays(day,14));
   url.searchParams.set('c',key);
   const data=await sourceJson(fetchImpl,url,{label:'Trading Economics calendar'});
   if(!Array.isArray(data))throw fault('Unexpected economic calendar schema',502);
   const known=await snapshots(),next=[];
   for(const row of data){
    const date=stamp(row.Date),forecast=parsedPct(row.Forecast),updated=stamp(row.LastUpdate);
    if(row.Country!=='United States'||!/^(?:inflation rate mom|cpi mom)$/i.test(row.Event??'')||
       !date||!Number.isFinite(Number(date))||date<=now()||forecast===null||String(row.Actual??'').trim()||
       updated&&updated>new Date(observedAt))continue;
    const release=date.toISOString().replace('.000Z','Z');
    const previous=[...known,...next].reverse().find(item=>item.release===release);
    if(previous?.forecast===forecast)continue;
    next.push({release,observedAt,forecast});
   }
   if(next.length){
    const text=next.map(row=>JSON.stringify(row)+'\n').join('');
    const used=known.reduce((sum,row)=>sum+Buffer.byteLength(JSON.stringify(row))+1,0);
    if(used+Buffer.byteLength(text)>524288)throw fault('Macro consensus journal is full',503);
    await mkdir(dirname(filename),{recursive:true,mode:0o700});
    await appendFile(filename,text,{mode:0o600});
   }
  };
  running=task();try{return await running;}finally{running=null;}
 }
 return {list,get,capture,start(){
  if(timer||!filename||!env.TE_API_KEY||env.TE_CONSENSUS_CAPTURE_ENABLED!=='true')return;
  void capture().catch(()=>{});
  timer=setInterval(()=>void capture().catch(()=>{}),15*60*1000);timer.unref();
 },close(){clearInterval(timer);timer=null;}};
}
