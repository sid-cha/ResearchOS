export const POTASH_CASE_ID='belarus-potash';
const APRIL_REPORT='https://thedocs.worldbank.org/en/doc/5d903e848db1d1b83e0ec8f744e55570-0350012021/related/CMO-Pink-Sheet-April-2023.pdf';
const IPI='https://www.sec.gov/Archives/edgar/data/1421461/000142146123000010/';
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
  benchmark:known('2023-04-05T00:00:00Z')?{name:'Potassium chloride, World Bank Pink Sheet',url:APRIL_REPORT,
   observed:[{period:'2021',value:542.8},{period:'2022',value:863.4}],units:'USD per metric tonne',
   release:'2023-04-04',method:'April 2023 vintage. The World Bank changed the benchmark from Vancouver to Brazil retrospectively from January 2020.'}:null,
  issuer:known(issuer.anchor)?{name:'Intrepid Potash',symbol:'IPI',url:issuer.url,acceptedAt:issuer.anchor,
   filingUrl:IPI+'0001421461-23-000010-index.htm',metric:'Average net realized potash sales price',
   units:'USD per ton as reported',observed:[{period:'2021',value:353},{period:'2022',value:713}]}:null,
  limitations:['For source dates without a publication time, evidence becomes eligible after the close of that UTC date.',
   'The benchmark and issuer series have different scopes and units. Both summarize observed pricing.',
   'Russia’s invasion of Ukraine and other supply and demand changes are potential confounders. Market reactions and annual price changes cannot isolate the effect of the designation.']};
}
