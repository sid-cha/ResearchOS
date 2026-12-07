export const POTASH_CASE_ID='belarus-potash';
const APRIL_REPORT='https://thedocs.worldbank.org/en/doc/5d903e848db1d1b83e0ec8f744e55570-0350012021/related/CMO-Pink-Sheet-April-2023.pdf';
const IPI='https://www.sec.gov/Archives/edgar/data/1421461/000142146123000010/';
const USGS_PRODUCTION='https://pubs.usgs.gov/periodicals/mcs2023/mcs2023.pdf#page=141';
const USGS_RELEASE='https://www.usgs.gov/publications/mineral-commodity-summaries-2023';
const USGS_AVAILABLE_FROM='2023-02-01T05:00:00Z';
export const POTASH_EVENTS=Object.freeze([
 {id:'potash-ofac',name:'Belarusian potash export company designated',anchor:'2021-12-02',precision:'date',
  source:'U.S. Treasury / OFAC',url:'https://home.treasury.gov/news/press-releases/jy0512',symbol:'IPI',benchmark:'XLB',
  explanation:'Treasury designated the Belarusian Potash Company, the exporter for Belaruskali. A wind-down license accompanied the action.'},
 {id:'potash-ipi',name:'Intrepid Potash fiscal 2022 disclosure',anchor:'2023-03-07T18:03:41Z',precision:'filing',
  source:'Intrepid Potash Form 10-K',url:IPI+'ipi-20221231.htm',symbol:'IPI',benchmark:'XLB'}
].map(item=>Object.freeze({...item,group:'Fertilizer disruptions',episode:'belarus-potash'})));

export function potashDossier(asOf=null,now=new Date()){
 let cutoff=null;
 if(asOf!==null){
  const ms=Date.parse(asOf);
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(asOf)||!Number.isFinite(ms)||
     new Date(ms).toISOString().slice(0,19)!==asOf.slice(0,19)||ms>Number(now))
   throw Object.assign(new Error('Choose a valid historical UTC cutoff'),{status:400});
  cutoff=new Date(ms).toISOString();
 }
 const known=(at)=>!cutoff||Date.parse(at)<=Date.parse(cutoff);
 const policy=POTASH_EVENTS[0],issuer=POTASH_EVENTS[1];
 return {schemaVersion:1,caseId:POTASH_CASE_ID,asOf:cutoff,caseType:'fertilizer',
  timeline:[...(known('2021-12-03T00:00:00Z')?[{...policy,availableFrom:'2021-12-03T00:00:00Z'}]:[]),
   ...(known(issuer.anchor)?[issuer]:[])],
  production:known(USGS_AVAILABLE_FROM)?{
   name:'Belarus potash mine production estimates',url:USGS_PRODUCTION,
   estimates:[{period:'2021',value:7630},{period:'2022',value:3000}],units:'Thousand metric tons of K₂O equivalent',
   release:'2023-01-31',releaseUrl:USGS_RELEASE,availableFrom:USGS_AVAILABLE_FROM
  }:null,
  benchmark:known('2023-04-05T00:00:00Z')?{name:'Potassium chloride, World Bank Pink Sheet',url:APRIL_REPORT,
   observed:[{period:'2021',value:542.8},{period:'2022',value:863.4}],units:'USD per metric tonne',
   release:'2023-04-04',method:'April 2023 vintage. The World Bank changed the benchmark from Vancouver to Brazil retrospectively from January 2020.'}:null,
  issuer:known(issuer.anchor)?{name:'Intrepid Potash',symbol:'IPI',url:issuer.url,acceptedAt:issuer.anchor,
   filingUrl:IPI+'0001421461-23-000010-index.htm',metric:'Average net realized potash sales price',
   units:'USD per ton as reported',observed:[{period:'2021',value:353},{period:'2022',value:713}]}:null,
  limitations:['The date-only OFAC and World Bank records become eligible after their release dates end in UTC.',
   'The USGS publication gives a date only. Its estimates become eligible after January 31, 2023 ends in U.S. Eastern time.',
   'USGS estimates describe mine output in the 2023 edition. Shipment volumes and later revisions require separate evidence.',
   'The benchmark and issuer series have different scopes and units. Both summarize observed pricing.',
   'Russia’s invasion of Ukraine and other supply and demand changes are potential confounders. Market reactions and annual price changes cannot isolate the effect of the designation.']};
}
