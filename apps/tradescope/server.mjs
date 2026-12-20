import {createFreeDataApi,createFreeDataGateway} from './lib/free-data.mjs';
import {createPostgresPulseAlertStore,createPulseAlertWorkerStore} from './lib/pulse-alert-postgres.mjs';
import {createPulseDelivery} from './lib/pulse-delivery.mjs';
import {createPulsePipeline,createPulsePhase2Api} from './lib/pulse-pipeline.mjs';
import {createPostgresPortfolioStore} from './lib/portfolio-postgres.mjs';
import {hostedBoundary} from './lib/hosted-boundary.mjs';
import {createPortfolioLedger,portfolioHistory} from './lib/portfolio-ledger.mjs';
import {createLocalWorkflowApi,localRequest} from './lib/local-workflow-api.mjs';
import {createPortfolioHoldings,createPortfolioHoldingsApi} from './lib/portfolio-holdings.mjs';
import {createLiveSignalStore} from './lib/live-signal-store.mjs';
import {createLiveEvaluation} from './lib/live-evaluation.mjs';
import {createCompanyWorkspace} from './lib/company-workspace.mjs';
import {createWorkspaceApi,resolveVersionedAlias} from './lib/workspace-api.mjs';
import {createResearchJobQueue} from './lib/research-jobs.mjs';
import {createResearchRunRegistry} from './lib/research-run-registry.mjs';
import {createSharedResearchStore} from './lib/shared-research.mjs';
import {createInvestigationEvidenceStore} from './lib/investigation-evidence.mjs';
import {createPostgresInvestigationStore} from './lib/investigation-postgres.mjs';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {makeSources} from './lib/sources.mjs';
import {createIntelligenceApi} from './lib/api.mjs';
import {createCaseApi} from './lib/case-api.mjs';
import {createAssistantApi} from './lib/assistant-api.mjs';
import {createMarketStream} from './lib/alpaca-stream.mjs';
import {DEFAULT_SYMBOLS,publicTrade,publicQuote,sanitizeSnapshots,snapshotPath,snapshotPayload} from './lib/alpaca-snapshots.mjs';
import {createMarketDelivery} from './lib/market-sse.mjs';
import {createMarketCapture,createMarketCaptureApi} from './lib/market-capture.mjs';
import {createResearchApi} from './lib/research-api.mjs';
import {createCaseStore} from './lib/cases.mjs';
import {createRegulatoryApi} from './lib/regulatory-api.mjs';
import {createFilingReader} from './lib/filing-intelligence.mjs';
import {classifyCorporateEvent,createCorporateAlertStore} from './lib/corporate-intelligence.mjs';
import {createEventArchive} from './lib/event-archive.mjs';
import {createResearchUniverse} from './lib/research-universe.mjs';
import {createDiscoveryApi} from './lib/discovery-api.mjs';
import {createMonitorChartApi} from './lib/monitor-chart-api.mjs';
import {createIntradayChartApi,createIntradayResearch} from './lib/intraday-chart.mjs';
import {createPredictiveBaselineApi} from './lib/predictive-baseline.mjs';
import {evaluateWithQuantCore} from './lib/quant-core-adapter.mjs';
import {createCrisisAtlasApi} from './lib/crisis-atlas.mjs';
import {createMacroVintage,createMacroVintageApi} from './lib/macro-vintage.mjs';
import {createHistoricalBacktest,createHistoricalBacktestApi} from './lib/historical-backtest.mjs';
import {createLongHistoryMarket} from './lib/long-history-market.mjs';
import {createCpcEnsoApi} from './lib/climate-enso.mjs';
import {createTransmissionGraph,createTransmissionApi} from './lib/transmission-graph.mjs';
import {createTransmissionDossier,createTransmissionDossierApi} from './lib/transmission-dossier.mjs';
import {createRegionalClimateApi} from './lib/regional-climate.mjs';
import {createCommodityWorkbench,createCommodityApi} from './lib/commodity-platform.mjs';
import {createCommodityFundamentals,createCommodityFundamentalsApi} from './lib/commodity-fundamentals.mjs';
import {createQuantRunStore} from './lib/quant-runs.mjs';
import {createResearchDataApi} from './lib/research-data.mjs';
import {createMacroReleases} from './lib/macro-releases.mjs';
import {addDays as researchDayOffset,createFredResearchObservations} from './lib/research-provider.mjs';
import {createQuantLabApi} from './lib/quant-lab.mjs';
import {createResearchEngineCatalog} from './lib/research-engine-catalog.mjs';
import {createMboApi} from './lib/mbo-api.mjs';
import {createPrivateWorkspaceApi} from './lib/private-workspace-api.mjs';
import {createPostgresQuantRunStore} from './lib/quant-study-postgres.mjs';
import {createMarketHub,createMarketHubApi} from './lib/market-hub.mjs';
import {createPortfolioRiskApi} from './lib/portfolio-risk-api.mjs';
import {createProviderControl,createProviderControlApi} from './lib/provider-control.mjs';
import {createFredExplorer,createFredExplorerApi} from './lib/fred-explorer.mjs';
import {createEvidenceLedger,createEvidenceLedgerApi} from './lib/evidence-ledger.mjs';
import {createExposureRegistry,createGeoExposureService,createGeoExposureApi} from './lib/geo-exposure.mjs';
import {createEpaFrsLookup,createFacilityVerificationApi} from './lib/epa-frs.mjs';
import {createSecRegistrantLookup} from './lib/sec-registrant.mjs';
import {createEventIntelligenceApi} from './lib/event-intelligence.mjs';
import {createGlobalEventCollector,createGlobalEventApi,createGlobalEventAdapters,probeNwsAlerts} from './lib/global-event-collector.mjs';
import {createPrecursorEngine,createPrecursorApi} from './lib/precursor-intelligence.mjs';
import {createResearchAgentDesk,createResearchAgentDeskApi} from './lib/research-agent-desk.mjs';
import {createResearchOverviewApi} from './lib/research-overview.mjs';
import {createResearchValidation,createResearchValidationApi} from './lib/research-validation.mjs';
import {createOutcomeEvidenceArchive,createOutcomeEvidenceApi} from './lib/outcome-evidence.mjs';
import {createFacilityExposure,createFacilityExposureApi} from './lib/facility-exposure.mjs';
import {createRelationshipVerifier,createRelationshipVerificationApi} from './lib/relationship-verification.mjs';
import {createEntityGraph,createEntityGraphApi} from './lib/entity-graph.mjs';
import {createCorroborationDesk,createCorroborationCaseApi} from './lib/corroboration-case.mjs';
import {createHazardFootprints,createHazardFootprintApi} from './lib/hazard-footprints.mjs';
import {createShakeMapSampler,createShakeMapApi} from './lib/usgs-shakemap.mjs';
import {createCorporatePrecursor,createCorporatePrecursorApi} from './lib/corporate-precursor.mjs';
import {createMechanismRadar,createMechanismApi} from './lib/mechanism-radar.mjs';
import {createClimateNumeric,createClimateNumericApi} from './lib/climate-numeric.mjs';
import {createSourceMonitor,createSourceMonitorApi} from './lib/source-monitor.mjs';
import {createDynamicExposureGraph,createDynamicExposureApi} from './lib/dynamic-exposure.mjs';
import {createCpcEnsoArchive} from './lib/climate-enso.mjs';
import {createExposureCasebook,createExposureProofService,createExposureProofApi} from './lib/exposure-proof.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const mboApi = createMboApi();
const PORT = Number(process.env.PORT || '8000');
const HOST = process.env.HOST || '127.0.0.1';
const KEY = process.env.APCA_API_KEY_ID;
const SECRET = process.env.APCA_API_SECRET_KEY;
const ORIGIN = 'https://data.alpaca.markets';
const MIME = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8'};
let cachedSnapshot = {expires:0, value:null};
const directorySources=makeSources();
const universeFile=process.env.RESEARCH_UNIVERSE_PATH||path.join(ROOT,'.local-data','universe.json');
const sharedUniverse=createResearchUniverse({filename:universeFile,searchDirectory:directorySources.searchInstruments,resolveDirectory:directorySources.resolveInstrument});
const sharedSources=makeSources({instrumentResolver:symbol=>sharedUniverse.getInstrument(symbol)});
const handleIntelligence = createIntelligenceApi(sharedSources);
const defaultDiscoveryApi=createDiscoveryApi({universe:sharedUniverse,sources:sharedSources});
const defaultMonitorChartApi=createMonitorChartApi({sources:sharedSources});
const loadIntraday=createIntradayResearch({sources:sharedSources,evaluate:evaluateWithQuantCore});
const defaultIntradayChartApi=createIntradayChartApi({loadIntraday});
const defaultPredictiveBaselineApi=createPredictiveBaselineApi({loadIntraday});
const defaultCrisisAtlasApi=createCrisisAtlasApi();
const defaultCpcEnsoApi=createCpcEnsoApi();
const defaultTransmissionApi=createTransmissionApi();
const defaultRegionalClimateApi=createRegionalClimateApi();
const commodityFile=process.env.COMMODITY_PILOT_STORE_PATH||path.join(ROOT,'.local-data','commodity-pilot.json');
const fundamentalsFile=process.env.COMMODITY_FUNDAMENTALS_STORE_PATH||path.join(ROOT,'.local-data','commodity-fundamentals.json');
const defaultCommodityWorkbench=createCommodityWorkbench({filename:commodityFile,fundamentals:createCommodityFundamentals({usgsFile:fundamentalsFile,officialDocuments:()=>defaultCommodityWorkbench.ledger.list(null)})});
const defaultFundamentalsApi=createCommodityFundamentalsApi({service:defaultCommodityWorkbench.fundamentals});
const evidenceLedgerEnabled=process.env.RESEARCH_EVIDENCE_LEDGER_ENABLED==='true'&&
 ['127.0.0.1','localhost','::1'].includes(HOST);
const defaultEvidenceLedger=evidenceLedgerEnabled?createEvidenceLedger({
 filename:path.join(ROOT,'.local-data','evidence-journal.jsonl')}):null;
const defaultEvidenceLedgerApi=createEvidenceLedgerApi({ledger:defaultEvidenceLedger});
const geoRegistryEnabled=process.env.RESEARCH_GEO_ASSET_REGISTRY_ENABLED==='true'&&
 ['127.0.0.1','localhost','::1'].includes(HOST);
const defaultGeoExposureService=createGeoExposureService({
 registry:geoRegistryEnabled?createExposureRegistry({
 filename:path.join(ROOT,'.local-data','issuer-asset-claims.json')}):null
});
const defaultGeoExposureApi=createGeoExposureApi({service:defaultGeoExposureService,writeEnabled:geoRegistryEnabled});
const defaultEpaLookup=createEpaFrsLookup();
const defaultSecRegistrant=createSecRegistrantLookup();
const defaultFacilityVerificationApi=createFacilityVerificationApi({
 lookup:defaultEpaLookup,assets:()=>defaultGeoExposureService.listing()
});
const proofEnabled=process.env.RESEARCH_EXPOSURE_PROOF_ENABLED==='true'&&
 geoRegistryEnabled&&['127.0.0.1','localhost','::1'].includes(HOST);
const defaultExposureProofApi=createExposureProofApi({
 enabled:proofEnabled,service:proofEnabled?createExposureProofService({
  store:createExposureCasebook({filename:path.join(ROOT,'.local-data','exposure-proof-journal.jsonl')}),
  assets:()=>defaultGeoExposureService.listing(),frs:defaultEpaLookup,sec:defaultSecRegistrant
 }):null
});
const defaultTransmissionDossierApi=createTransmissionDossierApi({service:createTransmissionDossier({
 graph:createTransmissionGraph(),fundamentals:defaultCommodityWorkbench.fundamentals}),ledger:defaultEvidenceLedger});
const defaultCommodityApi=createCommodityApi({service:defaultCommodityWorkbench});
const defaultMarketHub=createMarketHub({companyFacts:sharedSources.companyFacts,validateSymbol:async symbol=>{
 try{await sharedUniverse.getInstrument(symbol);return true;}catch{return false;}
}});
const holdingsApi=createPortfolioHoldingsApi({value:createPortfolioHoldings({series:defaultMarketHub.series})});
const defaultPortfolioRiskApi=createPortfolioRiskApi({series:defaultMarketHub.series});
const defaultMarketHubApi=createMarketHubApi({service:defaultMarketHub});
const defaultFredExplorerApi=createFredExplorerApi({service:createFredExplorer({ledger:defaultEvidenceLedger})});
const officialEventProbes=createGlobalEventAdapters();
const probeOfficialEvents=async id=>{const rows=await officialEventProbes[id]();return {count:rows.length,observationDate:rows.map(row=>row.eventTime?.slice(0,10)).filter(Boolean).sort().at(-1)||null};};
const defaultProviderControl=createProviderControl({probes:{
 alpaca:async()=>{const r=await defaultMarketHub.series(['SPY'],'1M');const v=r.values.SPY;
  return {count:v.bars.length,observationDate:v.asOf};},
 sec:async()=>{const r=await sharedSources.companyFacts('AAPL');
  const facts=r?.facts?.['us-gaap']||r?.facts?.facts?.['us-gaap']||null;
  return {count:facts?Object.keys(facts).length:null};},
 fred:async()=>{const r=await defaultMarketHub.macro('DGS10',1);
  return {count:r.history.length,observationDate:r.latest?.date||null};},
 eia:async()=>{const r=await defaultCommodityWorkbench.fundamentals.eia({indicatorId:'henry_hub_spot'});
  return {count:r.observations.filter(x=>x.status==='AVAILABLE').length,observationDate:r.observations.at(0)?.period+'-01'};},
 usda:async()=>{const r=await defaultCommodityWorkbench.fundamentals.usda({crop:'corn'});
  return {count:r.records.length};},
 comtrade:async()=>{const r=await defaultCommodityWorkbench.fundamentals.comtrade({commodity:'potash',flow:'M',reporter:'842'});
  return {count:r.rows.length};},
 gdelt:async()=>{const r=await defaultCommodityWorkbench.fundamentals.gdelt({commodity:'potash'});
  return {count:r.results.length};},
 'usgs-earthquakes':()=>probeOfficialEvents('USGS'),
 'nasa-eonet':()=>probeOfficialEvents('NASA_EONET'),
 'faa-nas':()=>probeOfficialEvents('FAA_NAS_STATUS'),
 'nws-alerts':()=>probeNwsAlerts(),
 'federal-register':async()=>{const r=await defaultCommodityWorkbench.feed('potash');
  return {count:r.results.length};}
}});
const defaultProviderControlApi=createProviderControlApi({service:defaultProviderControl,engineCatalog:createResearchEngineCatalog()});
const sharedMacroVintage=createMacroVintage();
const defaultMacroVintageApi=createMacroVintageApi({service:sharedMacroVintage});
const sharedLongHistoryMarket=createLongHistoryMarket();
const defaultBacktestApi=createHistoricalBacktestApi({service:createHistoricalBacktest({macro:sharedMacroVintage,marketSources:directorySources,longHistoryMarket:sharedLongHistoryMarket})});
const caseFile = process.env.CASE_STORE_PATH || path.join(ROOT,'.local-data','cases.json');
const defaultCaseStore = createCaseStore(caseFile,{readOnly:process.env.RESEARCHOS_LOCAL_INVESTIGATIONS_READ_ONLY==='true'});
const researchFile=process.env.RESEARCH_STORE_PATH||path.join(ROOT,'.local-data','research.json');
const monitorFile=process.env.MONITOR_STORE_PATH||path.join(ROOT,'.local-data','monitors.json');
const corporateFile=process.env.CORPORATE_STORE_PATH||path.join(ROOT,'.local-data','corporate-alerts.json');
const archiveFile=process.env.EVENT_ARCHIVE_PATH||path.join(ROOT,'.local-data','event-revisions.json');
const defaultRegulatoryApi=createRegulatoryApi({sources:sharedSources,filingReader:createFilingReader(),classifyCorporateEvent,
 corporateStore:createCorporateAlertStore({filename:corporateFile}),eventArchive:createEventArchive({filename:archiveFile}),
 caseStore:defaultCaseStore,
 captureEnabled:process.env.REGULATORY_LOCAL_CAPTURE_ENABLED==='true'});

function json(res,status,body){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Access-Control-Allow-Origin':'none'});
  res.end(JSON.stringify(body));
}
function isoDateValid(d){if(!/^\d{4}-\d{2}-\d{2}$/.test(d))return false; const [y,m,day]=d.split('-').map(Number);const date=new Date(Date.UTC(y,m-1,day));return date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===day;}
function nextUTCDate(d){const dt=new Date(`${d}T00:00:00Z`);dt.setUTCDate(dt.getUTCDate()+1);return dt.toISOString().slice(0,10);}
const easternDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const easternOffset=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',timeZoneName:'shortOffset'});
function easternMidnight(day){
  const midnight=Date.parse(day+'T00:00:00Z');
  const offset=easternOffset.formatToParts(midnight+4*3600000).find(part=>part.type==='timeZoneName').value;
  return new Date(midnight-Number(offset.slice(3))*3600000).toISOString();
}
async function alpacaGet(endpoint){
  if(!KEY||!SECRET) throw Object.assign(new Error('Credentials not set. Add Alpaca paper-data keys to .env and restart the server.'),{status:503});
  const url = new URL(endpoint,ORIGIN);
  if(url.origin!==ORIGIN)throw new Error('Invalid upstream URL');
  const ctrl=new AbortController();const timeout=setTimeout(()=>ctrl.abort(),12000);
  try{
    const r=await fetch(url,{method:'GET',headers:{'APCA-API-KEY-ID':KEY,'APCA-API-SECRET-KEY':SECRET,'Accept':'application/json'},signal:ctrl.signal});
    // Never echo arbitrary provider error bodies: they can contain credentials.
    if(!r.ok){await r.body?.cancel();throw Object.assign(new Error(r.status===401||r.status===403?'Market data authentication or entitlement failed':`Market data request failed (HTTP ${r.status})`),{status:r.status===429?429:502});}
    const raw=await r.text();let payload;try{payload=JSON.parse(raw)}catch{throw Object.assign(new Error('Invalid market data response'),{status:502});}
    return payload;
  }catch(e){if(e.name==='AbortError')throw Object.assign(new Error('Market data provider timed out'),{status:504});throw e;}finally{clearTimeout(timeout)}
}

const defaultEventIntelligenceApi=createEventIntelligenceApi();
const defaultGlobalEvents=createGlobalEventCollector({
 filename:process.env.GLOBAL_EVENT_STORE_PATH||path.join(ROOT,'.local-data','global-events.json'),
 enabled:process.env.GLOBAL_EVENT_COLLECTION_ENABLED==='true'&&['127.0.0.1','localhost','::1'].includes(HOST),
 autoPoll:process.env.GLOBAL_EVENT_AUTO_POLL_ENABLED==='true',
 intervalMs:Math.max(60000,Math.min(3600000,(Number(process.env.GLOBAL_EVENT_POLL_SECONDS)||300)*1000))
});

export function createServer({marketStream = createMarketStream({key:KEY,secret:SECRET,symbols:DEFAULT_SYMBOLS,updatedBars:process.env.MARKET_UPDATED_BARS_ENABLED==='1'}), deliveryOptions = {}, researchApi = createResearchApi({filename:researchFile,monitorFilename:monitorFile,sources:sharedSources,registeredUniverse:sharedUniverse}), intelligenceApi = handleIntelligence, caseStore = defaultCaseStore, regulatoryApi = defaultRegulatoryApi, discoveryApi=defaultDiscoveryApi, monitorChartApi=defaultMonitorChartApi, intradayChartApi=defaultIntradayChartApi, predictiveBaselineApi=defaultPredictiveBaselineApi, crisisAtlasApi=defaultCrisisAtlasApi, macroVintageApi=defaultMacroVintageApi,backtestApi=defaultBacktestApi,climateApi=defaultCpcEnsoApi,transmissionApi=defaultTransmissionApi,regionalClimateApi=defaultRegionalClimateApi,commodityApi=defaultCommodityApi,commodityWorkbench=defaultCommodityWorkbench,fundamentalsApi=defaultFundamentalsApi,marketHubApi=defaultMarketHubApi,portfolioRiskApi=defaultPortfolioRiskApi,quantLabApi=null,providerControlApi=defaultProviderControlApi,transmissionDossierApi=defaultTransmissionDossierApi,fredExplorerApi=defaultFredExplorerApi,evidenceLedgerApi=defaultEvidenceLedgerApi,geoExposureApi=defaultGeoExposureApi,facilityVerificationApi=defaultFacilityVerificationApi,exposureProofApi=defaultExposureProofApi,eventIntelligenceApi=defaultEventIntelligenceApi,captureService=null,globalEvents=defaultGlobalEvents,precursorApi=null,agentDesk=null,agentValidation=null,outcomeArchive=null,facilityExposure=null,relationshipVerifier=null,entityGraph=null} = {}){
 const studyReadDatabase=process.env.RESEARCHOS_STUDY_READ_DATABASE_URL;
 const investigationReadDatabase=process.env.RESEARCHOS_INVESTIGATION_READ_DATABASE_URL;
 const investigationWriteDatabase=process.env.RESEARCHOS_INVESTIGATION_WRITE_DATABASE_URL;
 const portfolioReadDatabase=process.env.RESEARCHOS_PORTFOLIO_READ_DATABASE_URL,portfolioWriteDatabase=process.env.RESEARCHOS_PORTFOLIO_WRITE_DATABASE_URL;
 const pulseReadDatabase=process.env.RESEARCHOS_PULSE_READ_DATABASE_URL,pulseWriteDatabase=process.env.RESEARCHOS_PULSE_WRITE_DATABASE_URL,pulseWorkerDatabase=process.env.RESEARCHOS_PULSE_WORKER_DATABASE_URL;
 const readPools=new Map();
 function privateDatabasePool(connectionString,readOnly=true){
  const key=(readOnly?'read:':'write:')+connectionString;
  if(!readPools.has(key)){
   readPools.set(key,import('pg').then(({default:{Pool}})=>{
    const pool=new Pool({connectionString,max:4,connectionTimeoutMillis:5000,
     statement_timeout:5000,options:readOnly?'-c default_transaction_read_only=on':undefined});
    pool.on('error',()=>console.error('Private workspace database connection closed unexpectedly'));
    return pool;
   }));
  }
  return readPools.get(key);
 }
 const privateWorkspaceApi=createPrivateWorkspaceApi({
  pulseAlertReads:pulseReadDatabase?async scope=>createPostgresPulseAlertStore(await privateDatabasePool(pulseReadDatabase),scope):undefined,
  pulseAlertWrites:pulseWriteDatabase?async scope=>createPostgresPulseAlertStore(await privateDatabasePool(pulseWriteDatabase,false),scope):undefined,
  portfolioReads:portfolioReadDatabase?async scope=>createPostgresPortfolioStore(await privateDatabasePool(portfolioReadDatabase),scope):undefined,
  portfolioWrites:portfolioWriteDatabase?async scope=>createPostgresPortfolioStore(await privateDatabasePool(portfolioWriteDatabase,false),scope,{validateSymbol:async symbol=>{try{await sharedUniverse.getInstrument(symbol);return true;}catch{return false;}}}):undefined,
  savedStudies:studyReadDatabase?async scope=>
   createPostgresQuantRunStore(await privateDatabasePool(studyReadDatabase),scope):undefined,
  investigations:investigationReadDatabase?async scope=>
   createPostgresInvestigationStore(await privateDatabasePool(investigationReadDatabase),scope):undefined,
  investigationEvidence:investigationReadDatabase?async scope=>
   createInvestigationEvidenceStore(await privateDatabasePool(investigationReadDatabase),scope):undefined,
  researchRuns:investigationReadDatabase?async scope=>{
   const pool=await privateDatabasePool(investigationReadDatabase);
   return createResearchRunRegistry(pool,createInvestigationEvidenceStore(pool,scope),scope);
  }:undefined,
  researchOperations:investigationReadDatabase?async scope=>
   createResearchJobQueue(await privateDatabasePool(investigationReadDatabase),scope):undefined,
  researchOperationsWrite:investigationWriteDatabase?async scope=>{
   const pool=await privateDatabasePool(investigationWriteDatabase,false);
   return {...createSharedResearchStore(pool,scope),jobs:createResearchJobQueue(pool,scope),
    investigations:createPostgresInvestigationStore(pool,scope,{requireActive:true})};
  }:undefined,
  sharedResearch:investigationReadDatabase?async scope=>
   createSharedResearchStore(await privateDatabasePool(investigationReadDatabase),scope):undefined,
  investigationEdits:investigationWriteDatabase?async scope=>
   createPostgresInvestigationStore(await privateDatabasePool(investigationWriteDatabase,false),scope,{requireActive:true}):undefined
 });
 const persistentStream=['127.0.0.1','localhost','::1'].includes(HOST)&&process.env.MARKET_CONTINUOUS_STREAM_ENABLED==='1'&&process.env.MARKET_CAPTURE_RIGHTS_CONFIRMED==='true';
 const capture=captureService||createMarketCapture({stream:marketStream,
  dir:process.env.MARKET_CAPTURE_PATH||path.join(ROOT,'.local-data','market-captures'),
  enabled:process.env.MARKET_CAPTURE_ENABLED==='true'&&['127.0.0.1','localhost','::1'].includes(HOST),
  rightsAcknowledged:process.env.MARKET_CAPTURE_RIGHTS_CONFIRMED==='true',
  onIdle:()=>{if(!persistentStream&&delivery.getClientCount()===0)marketStream.stop();}
 });
 const liveLocal=['127.0.0.1','localhost','::1'].includes(HOST);
 const livePersistence=liveLocal&&process.env.MARKET_SIGNAL_HISTORY_ENABLED==='1'&&process.env.MARKET_CAPTURE_RIGHTS_CONFIRMED==='true';
 const liveEvaluation=createLiveEvaluation({stream:marketStream,
  backfill:liveLocal&&process.env.MARKET_BACKFILL_ENABLED==='1'?sharedSources.recoveryBars:null,
  signalStore:createLiveSignalStore({filename:livePersistence?path.join(ROOT,'.local-data','live-signal-history.json'):null})});
 const freeDataApi=createFreeDataApi({host:HOST,gateway:createFreeDataGateway()});
 const workspaceApi=createWorkspaceApi({evaluation:liveEvaluation,stream:marketStream,providers:defaultProviderControl,company:createCompanyWorkspace({market:defaultMarketHub,sources:sharedSources})});
 const delivery=createMarketDelivery({...deliveryOptions,stream:marketStream,keepAlive:()=>persistentStream||capture.isRecording()});
 const captureApi=createMarketCaptureApi({service:capture,host:HOST});
 const globalEventApi=createGlobalEventApi({collector:globalEvents,host:HOST});
 const researchLocal=['127.0.0.1','localhost','::1'].includes(HOST);
 const researchDirectory=path.join(ROOT,'.local-data');
 const fredResearch=createFredResearchObservations();
 const macroReleases=createMacroReleases({filename:researchLocal?path.join(researchDirectory,'cpi-consensus.jsonl'):null});
 const quantResearch=quantLabApi||createQuantLabApi({series:defaultMarketHub.series,macro:defaultMarketHub.macro,
  macroRelease:macroReleases.get,detail:(id,options)=>globalEvents.detail(id,options),
  fx:(currency,start,end)=>fredResearch(currency,researchDayOffset(start,-12),end),
  savedRuns:researchLocal?createQuantRunStore(path.join(researchDirectory,'quant-runs.json')):null});
 const researchData=createResearchDataApi({series:defaultMarketHub.series,benchmark:sharedLongHistoryMarket,
  vintage:asOf=>sharedMacroVintage.snapshot(asOf),fred:fredResearch,macro:macroReleases,derivatives:researchLocal});
 const handlePrecursors=precursorApi||createPrecursorApi({engine:createPrecursorEngine({collector:globalEvents})});
 const researchDesk=agentDesk||createResearchAgentDesk({collector:globalEvents,
  filename:process.env.RESEARCH_AGENT_STORE_PATH||path.join(ROOT,'.local-data','agent-desk-runs.json'),
  enabled:['127.0.0.1','localhost','::1'].includes(HOST)});
 const handleAgentDesk=createResearchAgentDeskApi({desk:researchDesk,host:HOST});
 const validateResearchIssuer=async symbol=>{try{await sharedUniverse.getInstrument(symbol);return true;}catch{return false;}};
 const portfolioLedger=createPortfolioLedger({filename:path.join(researchDirectory,'portfolio-journal.json'),validateSymbol:validateResearchIssuer});
 const localWorkflow=createLocalWorkflowApi({host:HOST,ledger:portfolioLedger,
  history:inputs=>portfolioHistory({...inputs,ledger:portfolioLedger,sources:sharedSources}),
  desk:researchDesk,cases:caseStore,validateSymbol:validateResearchIssuer});

 const validation=agentValidation||createResearchValidation({desk:researchDesk,
  filename:process.env.RESEARCH_VALIDATION_STORE_PATH||path.join(ROOT,'.local-data','agent-validation-journal.json'),
  enabled:['127.0.0.1','localhost','::1'].includes(HOST)});
 const handleAgentValidation=createResearchValidationApi({service:validation,host:HOST});
 const officialArchive=outcomeArchive||createOutcomeEvidenceArchive({validation,
  filename:process.env.OUTCOME_EVIDENCE_STORE_PATH||path.join(ROOT,'.local-data','outcome-evidence-journal.json'),
  enabled:['127.0.0.1','localhost','::1'].includes(HOST)});
 const handleOutcomeEvidence=createOutcomeEvidenceApi({service:officialArchive,host:HOST});
 const facilityService=facilityExposure||createFacilityExposure({collector:globalEvents,
  filename:process.env.FACILITY_EXPOSURE_STORE_PATH||path.join(ROOT,'.local-data','facility-exposure.json'),
  enabled:['127.0.0.1','localhost','::1'].includes(HOST)});
 const handleFacilityExposure=createFacilityExposureApi({service:facilityService,host:HOST});
 const relationshipService=relationshipVerifier||createRelationshipVerifier({
  facilityService,
  filename:process.env.RELATIONSHIP_VERIFICATION_STORE_PATH||
   path.join(ROOT,'.local-data','relationship-verifications.json'),
  enabled:['127.0.0.1','localhost','::1'].includes(HOST)});
 const handleRelationshipVerification=createRelationshipVerificationApi({service:relationshipService,host:HOST});
 const entityGraphService=entityGraph||createEntityGraph({facilityService,
  filename:process.env.ENTITY_GRAPH_STORE_PATH||
   path.join(ROOT,'.local-data','entity-graph.json'),
  enabled:['127.0.0.1','localhost','::1'].includes(HOST)});
 const handleEntityGraph=createEntityGraphApi({graph:entityGraphService,host:HOST});
 const caseDesk=createCorroborationDesk({
  facilityService,entityGraph:entityGraphService,relationshipVerifier:relationshipService,
  enabled:['127.0.0.1','localhost','::1'].includes(HOST)});
 const handleCorroborationCase=createCorroborationCaseApi({desk:caseDesk});
 const hazardService=createHazardFootprints({facilityService,
  filename:process.env.HAZARD_FOOTPRINT_STORE_PATH||
   path.join(ROOT,'.local-data','hazard-footprints.json'),
  enabled:['127.0.0.1','localhost','::1'].includes(HOST)});
 const handleHazardFootprints=createHazardFootprintApi({service:hazardService,host:HOST});
 const shakeMapService=createShakeMapSampler({facilityService,globalEvents,
  filename:process.env.USGS_SHAKEMAP_STORE_PATH||
   path.join(ROOT,'.local-data','usgs-shakemap-observations.json'),
  enabled:['127.0.0.1','localhost','::1'].includes(HOST)});
 const handleShakeMap=createShakeMapApi({service:shakeMapService,host:HOST});
 const corporatePrecursor=createCorporatePrecursor({
  filename:process.env.CORPORATE_PRECURSOR_STORE_PATH||
   path.join(ROOT,'.local-data','corporate-precursor.json'),
  newsSources:sharedSources,
  enabled:['127.0.0.1','localhost','::1'].includes(HOST),
  rightsAcknowledged:process.env.CORPORATE_PRECURSOR_RIGHTS_CONFIRMED==='true'&&
   process.env.CORPORATE_PRECURSOR_CAPTURE_ENABLED==='true'
 });
 const handleCorporatePrecursor=createCorporatePrecursorApi({monitor:corporatePrecursor,host:HOST});
 const mechanismRadar=createMechanismRadar({
  filename:process.env.MECHANISM_RADAR_STORE_PATH||
   path.join(ROOT,'.local-data','mechanism-radar.json'),
  cpc:createCpcEnsoArchive(),
  enabled:['127.0.0.1','localhost','::1'].includes(HOST),
  rightsAcknowledged:process.env.MECHANISM_RADAR_CAPTURE_ENABLED==='true'&&
   process.env.MECHANISM_RADAR_RIGHTS_CONFIRMED==='true'
 });
 const handleMechanismRadar=createMechanismApi({radar:mechanismRadar,host:HOST});
 const climateNumeric=createClimateNumeric({
  filename:process.env.CLIMATE_NUMERIC_STORE_PATH||
   path.join(ROOT,'.local-data','climate-numeric.json'),
  enabled:['127.0.0.1','localhost','::1'].includes(HOST),
  rightsAcknowledged:process.env.CLIMATE_NUMERIC_CAPTURE_ENABLED==='true'&&
   process.env.CLIMATE_NUMERIC_RIGHTS_CONFIRMED==='true'
 });
 const handleClimateNumeric=createClimateNumericApi({service:climateNumeric,host:HOST});
 const sourceMonitor=createSourceMonitor({
  filename:process.env.SOURCE_MONITOR_STORE_PATH||
   path.join(ROOT,'.local-data','source-monitor.json'),
  climateNumeric,corporatePrecursor,mechanismRadar,
  enabled:['127.0.0.1','localhost','::1'].includes(HOST)&&
   process.env.SOURCE_MONITOR_ENABLED==='true',
  rightsAcknowledged:process.env.SOURCE_MONITOR_RIGHTS_CONFIRMED==='true'
 });
 const handleSourceMonitor=createSourceMonitorApi({monitor:sourceMonitor,host:HOST});
 const dynamicExposure=createDynamicExposureGraph({
  facilityService,entityGraph:entityGraphService,relationshipService,
  hazardService,shakeMapService,mechanismRadar,climateNumeric,
  enabled:['127.0.0.1','localhost','::1'].includes(HOST)
 });
 const handleDynamicExposure=createDynamicExposureApi({service:dynamicExposure});
 const pulsePipeline=createPulsePipeline({filename:process.env.PULSE_PIPELINE_STORE_PATH||path.join(researchDirectory,'pulse-pipeline.json'),collector:globalEvents,exposureView:query=>dynamicExposure.view(query),enabled:researchLocal&&process.env.PULSE_PIPELINE_ENABLED==='1'});
 // Local official archive is the producer; the separate authenticated backend only
 // reads scoped PostgreSQL alert data. Explicit distribution rights are required.
 const sharedPulseEnabled=researchLocal&&pulseWorkerDatabase&&process.env.PULSE_SHARED_WORKER_ENABLED==='1'&&process.env.PULSE_EVENT_DISTRIBUTION_RIGHTS_CONFIRMED==='1';
 const notificationDelivery=createPulseDelivery();
 let sharedPulseTimer=null,sharedPulseWork=null,sharedPulseClosed=false;
 function scheduleSharedPulse(){
  if(!sharedPulseEnabled||sharedPulseClosed||sharedPulseWork)return;
  sharedPulseWork=(async()=>{
   const store=createPulseAlertWorkerStore(await privateDatabasePool(pulseWorkerDatabase,false));
   await store.sync(globalEvents);
   if(notificationDelivery.enabled)for(let i=0;i<20&&!sharedPulseClosed;i++){const job=await store.claim();if(!job)break;await store.settle(job,await notificationDelivery.send(job));}
  })().catch(()=>console.error('Shared pulse worker unavailable; retry next interval.')).finally(()=>{sharedPulseWork=null;});
 }
 function startSharedPulse(){if(!sharedPulseEnabled||sharedPulseTimer)return;sharedPulseTimer=setInterval(scheduleSharedPulse,60000);sharedPulseTimer.unref?.();scheduleSharedPulse();}
 async function closeSharedPulse(){sharedPulseClosed=true;if(sharedPulseTimer)clearInterval(sharedPulseTimer);await sharedPulseWork;}
 const pulsePhase2=createPulsePhase2Api({host:HOST,pipeline:pulsePipeline,collector:globalEvents,sources:sharedSources,desk:researchDesk,validation,longHistory:sharedLongHistoryMarket,providerProbe:id=>defaultProviderControl.probe(id),marketEnabled:researchLocal&&process.env.PULSE_MARKET_RESEARCH_ENABLED==='1'});
 const overviewApi=createResearchOverviewApi({host:HOST,globalEvents,corporatePrecursor,mechanismRadar,climateNumeric,dynamicExposure,validation});
 const handleCases=createCaseApi({store:caseStore}),handleAssistant=createAssistantApi({store:caseStore});
 const server=http.createServer(async(req,res)=>{
  try{
    const u=resolveVersionedAlias(new URL(req.url,`http://${HOST}:${PORT}`),req.method);
    const boundary=hostedBoundary(process.env.RESEARCHOS_HOSTED_PRIVATE_ONLY==='1'?'0.0.0.0':HOST,u.pathname);
    if(boundary==='health'){json(res,200,{ready:true,scope:'authenticated-private-service'});return;}
    if(boundary==='deny'){json(res,403,{error:'Local workstation route unavailable on hosted service'});return;}
    if(boundary==='private'){if(!await privateWorkspaceApi(req,res,u))json(res,404,{error:'Unknown private route'});return;}
    if(!u.pathname.startsWith('/api/private-research/')){try{localRequest(req,HOST);}catch{json(res,403,{error:'Local workstation host and origin required'});return;}}
    if(await localWorkflow(req,res,u))return;
    if(await overviewApi(req,res,u))return;
    if(await pulsePhase2(req,res,u))return;
    if(await holdingsApi(req,res,u))return;
    if(await freeDataApi(req,res,u))return;
    if(await workspaceApi(req,res,u))return;
    if(delivery.handle(req,res,u))return;
    if(await captureApi(req,res,u))return;
    if(await monitorChartApi(req,res,u))return;
    if(await intradayChartApi(req,res,u))return;
    if(await predictiveBaselineApi(req,res,u))return;
    if(await crisisAtlasApi(req,res,u))return;
    if(await climateApi(req,res,u))return;
    if(await globalEventApi(req,res,u))return;
    if(await handlePrecursors(req,res,u))return;
    if(await privateWorkspaceApi(req,res,u))return;
    if(await handleAgentDesk(req,res,u))return;
    if(await handleAgentValidation(req,res,u))return;
    if(await handleOutcomeEvidence(req,res,u))return;
    if(await handleFacilityExposure(req,res,u))return;
    if(await handleRelationshipVerification(req,res,u))return;
    if(await handleEntityGraph(req,res,u))return;
    if(await handleCorroborationCase(req,res,u))return;
    if(await handleHazardFootprints(req,res,u))return;
    if(await handleShakeMap(req,res,u))return;
    if(await handleCorporatePrecursor(req,res,u))return;
    if(await handleMechanismRadar(req,res,u))return;
    if(await handleClimateNumeric(req,res,u))return;
    if(await handleSourceMonitor(req,res,u))return;
    if(await handleDynamicExposure(req,res,u))return;
    if(await eventIntelligenceApi(req,res,u))return;
    if(await exposureProofApi(req,res,u))return;
    if(await facilityVerificationApi(req,res,u))return;
    if(await geoExposureApi(req,res,u))return;
    if(await evidenceLedgerApi(req,res,u))return;
    if(await transmissionDossierApi(req,res,u))return;
    if(await transmissionApi(req,res,u))return;
    if(await regionalClimateApi(req,res,u))return;
    if(await providerControlApi(req,res,u))return;
    if(await fundamentalsApi(req,res,u))return;
    if(await mboApi(req,res,u))return;
    if(await quantResearch(req,res,u))return;
    if(await researchData(req,res,u))return;
    if(await portfolioRiskApi(req,res,u))return;
    if(await marketHubApi(req,res,u))return;
    if(await commodityApi(req,res,u))return;
    if(await fredExplorerApi(req,res,u))return;
    if(await macroVintageApi(req,res,u))return;
    if(await backtestApi(req,res,u))return;
    if(await discoveryApi(req,res,u))return;
    if(await regulatoryApi(req,res,u))return;
    if(await researchApi(req,res,u))return;
    if(await handleCases(req,res,u))return;
    if(await handleAssistant(req,res,u))return;
    if(req.method!=='GET'){json(res,405,{error:'Method not allowed'});return;}
    if(await intelligenceApi(req,res,u))return;
    if(u.pathname==='/api/health'){json(res,200,{ready:true,configured:Boolean(KEY&&SECRET),feed:'iex',pollSeconds:15,source:'ALPACA_IEX',marketData:marketStream.getHealth(),marketCapture:capture.state(),marketDataDisclaimer:'Single-venue IEX data; not the consolidated US market.'});return;}
    if(u.pathname==='/api/live'){
      if(Date.now()<cachedSnapshot.expires&&cachedSnapshot.value){json(res,200,{...cachedSnapshot.value,cacheHit:true});return;}
      const output=snapshotPayload(await alpacaGet(snapshotPath));
      cachedSnapshot={expires:Date.now()+14000,value:output};json(res,200,{...output,cacheHit:false});return;
    }
    if(u.pathname==='/api/history'){
      const symbol=(u.searchParams.get('symbol')||'AAPL').toUpperCase();const day=u.searchParams.get('date')||'';const feed=(u.searchParams.get('feed')||'iex').toLowerCase();
      if(!DEFAULT_SYMBOLS.includes(symbol)||!isoDateValid(day)||!['iex','sip'].includes(feed)){json(res,400,{error:'Choose a supported symbol and valid YYYY-MM-DD date'});return;}
      const today=easternDay.format(new Date());
      if(day>today||day<'2016-01-01'){json(res,400,{error:'Choose a US Eastern date from 2016 through today.'});return;}
      if(feed==='sip'&&day===today){json(res,400,{error:'Choose a prior US Eastern date for SIP, or select IEX for today.'});return;}
      const start=easternMidnight(day),end=easternMidnight(nextUTCDate(day));
      const params=new URLSearchParams({feed,start,end,sort:'desc',limit:'1000'});
      const upstream=await alpacaGet(`/v2/stocks/${symbol}/trades?${params}`);
      if(upstream.trades!=null&&!Array.isArray(upstream.trades)){json(res,502,{error:'Invalid historical trade response from Alpaca.'});return;}
      const trades=(upstream.trades||[]).map(t=>publicTrade(symbol,t)).filter(t=>t&&Date.parse(t.time)>=Date.parse(start)&&Date.parse(t.time)<Date.parse(end)).reverse();
      json(res,200,{source:feed==='sip'?'ALPACA_SIP_HISTORY':'ALPACA_IEX',mode:'HISTORICAL_TRADES',feed,symbol,date:day,timezone:'America/New_York',fetchedAt:new Date().toISOString(),trades,hasMore:Boolean(upstream.next_page_token),limit:1000});return;
    }
    const ALLOWED={'/':'index.html','/research-data.html':'research-data.html','/research-data.js':'research-data.js','/quant-lab.html':'quant-lab.html','/quant-lab.js':'quant-lab.js','/mbo-workbench.js':'mbo-workbench.js','/mbo-compare.js':'mbo-compare.js','/quant-lab.css':'quant-lab.css','/index.html':'index.html','/app.js':'app.js','/styles.css':'styles.css','/live-adapter.js':'live-adapter.js','/event-workspace.js':'event-workspace.js','/intelligence.css':'intelligence.css','/cases.css':'cases.css','/case-workspace.js':'case-workspace.js','/assistant-workspace.js':'assistant-workspace.js','/theme-controls.js':'theme-controls.js','/terminal-theme.css':'terminal-theme.css','/workspace-nav.js':'workspace-nav.js','/research-workspace.js':'research-workspace.js','/research.css':'research.css','/research-operations.js':'research-operations.js','/research-operations.css':'research-operations.css','/discovery-workspace.js':'discovery-workspace.js','/discovery-workspace.css':'discovery-workspace.css','/monitor-candles.js':'monitor-candles.js','/monitor-candles.css':'monitor-candles.css','/crisis-workspace.js':'crisis-workspace.js','/crisis-workspace.css':'crisis-workspace.css','/commodity.html':'commodity.html','/commodity.js':'commodity.js','/commodity.css':'commodity.css','/market-hub.html':'market-hub.html','/market-hub.js':'market-hub.js','/market-hub.css':'market-hub.css','/source-control.html':'source-control.html','/source-control.js':'source-control.js','/free-data-ui.js':'free-data-ui.js','/source-control.css':'source-control.css','/transmission-lab.html':'transmission-lab.html','/transmission-lab.js':'transmission-lab.js','/transmission-lab.css':'transmission-lab.css','/fred-research.html':'fred-research.html','/fred-research.js':'fred-research.js','/fred-research.css':'fred-research.css','/evidence-ledger.html':'evidence-ledger.html','/evidence-ledger.js':'evidence-ledger.js','/evidence-ledger.css':'evidence-ledger.css','/geo-exposure.html':'geo-exposure.html','/geo-exposure.js':'geo-exposure.js','/geo-exposure.css':'geo-exposure.css','/exposure-review.html':'exposure-review.html','/exposure-review.js':'exposure-review.js','/exposure-review.css':'exposure-review.css','/event-portal.html':'event-portal.html','/event-portal.js':'event-portal.js','/event-portal.css':'event-portal.css','/hierarchy-navigation.js':'hierarchy-navigation.js','/hierarchy-navigation.css':'hierarchy-navigation.css','/market-capture.html':'market-capture.html','/market-capture.js':'market-capture.js','/market-capture.css':'market-capture.css','/agent-desk.html':'agent-desk.html','/agent-desk.js':'agent-desk.js','/agent-desk.css':'agent-desk.css','/agent-validation.html':'agent-validation.html','/agent-validation.js':'agent-validation.js','/agent-validation.css':'agent-validation.css','/facility-exposure.html':'facility-exposure.html','/facility-exposure.js':'facility-exposure.js','/facility-exposure.css':'facility-exposure.css','/relationship-verification.html':'relationship-verification.html','/relationship-verification.js':'relationship-verification.js','/relationship-verification.css':'relationship-verification.css','/entity-graph.html':'entity-graph.html','/entity-graph.js':'entity-graph.js','/entity-graph.css':'entity-graph.css','/corroboration-case.html':'corroboration-case.html','/corroboration-case.js':'corroboration-case.js','/corroboration-case.css':'corroboration-case.css','/hazard-footprints.html':'hazard-footprints.html','/hazard-footprints.js':'hazard-footprints.js','/hazard-footprints.css':'hazard-footprints.css','/usgs-shakemap.html':'usgs-shakemap.html','/usgs-shakemap.js':'usgs-shakemap.js','/usgs-shakemap.css':'usgs-shakemap.css','/corporate-precursor.html':'corporate-precursor.html','/corporate-precursor.js':'corporate-precursor.js','/corporate-precursor.css':'corporate-precursor.css','/mechanism-radar.html':'mechanism-radar.html','/mechanism-radar.js':'mechanism-radar.js','/mechanism-radar.css':'mechanism-radar.css','/climate-numeric.html':'climate-numeric.html','/climate-numeric.js':'climate-numeric.js','/climate-numeric.css':'climate-numeric.css','/source-monitor.html':'source-monitor.html','/source-monitor.js':'source-monitor.js','/source-monitor.css':'source-monitor.css','/dynamic-exposure.html':'dynamic-exposure.html','/dynamic-exposure.js':'dynamic-exposure.js','/dynamic-exposure.css':'dynamic-exposure.css'};
    const file=ALLOWED[u.pathname];if(!file){json(res,404,{error:'Not found'});return;}
    const data=await fs.readFile(path.join(ROOT,file));
    res.writeHead(200,{'Content-Type':MIME[path.extname(file)],'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'"});res.end(data);
  }catch(e){const status=e.status||500;json(res,status,{error:status===500?'Local data service error':e.message});}
 });
 // Close delivery before HTTP shutdown because SSE connections are long-lived.
 server.closeMarketData=()=>delivery.close();
 server.closeCapture=()=>capture.close();
 server.closeGlobalEvents=async()=>{await closeSharedPulse();await pulsePipeline.close();await globalEvents.close?.();};
 server.closeAgentDesk=()=>researchDesk.close?.();
 server.closeAgentValidation=()=>validation.close?.();
 server.closeOutcomeEvidence=()=>officialArchive.close?.();
 server.closeFacilityExposure=()=>facilityService.close?.();
 server.closeRelationshipVerification=()=>relationshipService.close?.();
 server.closeEntityGraph=()=>entityGraphService.close?.();
 server.closeHazardFootprints=()=>hazardService.close?.();
 server.closeShakeMap=()=>shakeMapService.close?.();
 server.closeCorporatePrecursor=()=>corporatePrecursor.close?.();
 server.closeMechanismRadar=()=>mechanismRadar.close?.();
 server.closeClimateNumeric=()=>climateNumeric.close?.();
 server.closeSourceMonitor=()=>sourceMonitor.close?.();
 server.closeResearch=()=>{researchApi.close?.();commodityWorkbench.close?.();};
 server.once('listening',async()=>{pulsePipeline.start();startSharedPulse();if(persistentStream)marketStream.start();macroReleases.start();try{globalEvents.start?.();}catch{console.error('Global event collector could not start.');}
  try{await researchApi.start?.();}catch{console.error('Local research monitoring could not start; check the monitor store.');}
  try{await commodityWorkbench.start?.();}catch{console.error('Local commodity pilot scheduler could not start; check its store.');}
  try{await sourceMonitor.start();}catch{console.error('Local source monitoring did not start; inspect private journal and opt-in settings.');}});
 server.once('close',()=>{
  void closeSharedPulse().finally(()=>{for(const pending of readPools.values())void pending.then(pool=>pool.end()).catch(()=>console.error('Private workspace database shutdown failed'));});
 });
 server.once('close',()=>{void pulsePipeline.close();macroReleases.close();liveEvaluation.close();delivery.close();void capture.close();void globalEvents.close?.();void researchDesk.close?.();void validation.close?.();void officialArchive.close?.();void facilityService.close?.();void relationshipService.close?.();void entityGraphService.close?.();void hazardService.close?.();void shakeMapService.close?.();void corporatePrecursor.close?.();void mechanismRadar.close?.();void climateNumeric.close?.();void sourceMonitor.close?.();server.closeResearch();});
 return server;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const server=createServer();
  server.listen(PORT,HOST,()=>{console.log(`TradeScope local: http://${HOST}:${PORT}`);console.log(`Alpaca credentials: ${KEY&&SECRET?'configured':'missing (demo is still available)'}`);});
  const shutdown=async()=>{server.closeResearch();await server.closeGlobalEvents();await server.closeSourceMonitor();await server.closeClimateNumeric();await server.closeMechanismRadar();await server.closeCorporatePrecursor();await server.closeShakeMap();await server.closeHazardFootprints();await server.closeEntityGraph();await server.closeRelationshipVerification();await server.closeFacilityExposure();await server.closeOutcomeEvidence();await server.closeAgentValidation();await server.closeAgentDesk();await server.closeCapture();server.closeMarketData();server.close();};
  process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
}
export {isoDateValid,sanitizeSnapshots,publicTrade,publicQuote};
