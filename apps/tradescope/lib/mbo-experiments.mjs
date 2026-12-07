import {compareMboReports} from '../mbo-compare.js';
import {createHash, randomUUID} from 'node:crypto';
import {link, open, opendir, unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {boundedRead, privateRoot,readPrivateMbo} from './private-mbo-store.mjs';
import {runMboScenario} from './mbo-scenario.mjs';
import {loadMboFixture} from './mbo-fixtures.mjs';
import {createMarketCoreCapabilityProbe} from './market-core.mjs';

const experimentId = /^[a-f0-9]{64}$/;
const extension = '.mbo-experiment';
const hash = value => createHash('sha256').update(value).digest('hex');

async function readExperiment(root, id) {
 if (!experimentId.test(id ?? '')) throw new Error('Invalid experiment ID');
 const bytes = await boundedRead(join(root, id + extension));
 if (hash(bytes) !== id) throw new Error('Experiment checksum mismatch');
 const report = JSON.parse(bytes);
 if (report.kind !== 'hypothetical-mbo-scenario' || report.schemaVersion !== 1) {
  throw new Error('Invalid experiment report');
 }
 return report;
}

export async function saveMboExperiment(directory, dataset, configuration) {
 const root = await privateRoot(directory);
 const report = await runMboScenario(dataset, configuration);
 const data = JSON.stringify(report);
 if (Buffer.byteLength(data) > 4 * 1024 * 1024) throw new Error('Experiment report exceeds 4 MiB');
 const id = hash(data);
 const temporary = join(root, '.experiment-' + randomUUID());
 const file = await open(temporary, 'wx', 0o600);
 let created = true;
 try {
  try {
   await file.writeFile(data);
   await file.sync();
  } finally { await file.close(); }
  try { await link(temporary, join(root, id + extension)); }
  catch (error) {
   if (error.code !== 'EEXIST') throw error;
   await readExperiment(root, id);
   created = false;
  }
 } finally { await unlink(temporary); }
 return {id, created, report};
}

export async function compareMboExperiments(directory, baseId, candidateId) {
 const root = await privateRoot(directory);
 const [base, candidate] = await Promise.all([readExperiment(root, baseId), readExperiment(root, candidateId)]);
 return {baseId, candidateId, ...compareMboReports(base, candidate)};
}


export async function loadMboExperiment(directory, id) {
 return readExperiment(await privateRoot(directory),id);
}

export async function reproduceMboExperiment(directory,id,{datasetRoot}={}) {
 const stored=await loadMboExperiment(directory,id);
 const {experiment,manifest,throughSequence,initialCashTicks}=stored;
 const expectedVersion=experiment?.engine?.version;
 const outcome=(status,details={})=>({schemaVersion:1,id,status,inputSha256:experiment?.inputSha256??null,...details});
 if(!expectedVersion||stored.schedule&&!stored.schedule.specification) {
  return outcome('incomplete-run-provenance');
 }
 const capability=await createMarketCoreCapabilityProbe()();
 if(capability.status!=='available')return outcome('engine-unavailable');
 if(capability.engineVersion!==expectedVersion) {
  return outcome('engine-version-mismatch',{expectedVersion,availableVersion:capability.engineVersion});
 }
 const {datasetId}=manifest;
 let dataset;
 if(manifest.source.kind==='synthetic') {
  dataset=await loadMboFixture(datasetId);
 } else {
  if(!datasetRoot)throw new Error('Provide the original private dataset directory');
  const {manifest:source,normalized}=await readPrivateMbo(datasetRoot,datasetId);
  dataset={manifest:source,events:normalized.events};
 }
 if(!dataset||JSON.stringify(dataset.manifest)!==JSON.stringify(manifest))return outcome('dataset-manifest-mismatch');
 const configuration={initialCashTicks,throughSequence};
 if(stored.schedule)configuration.schedule=stored.schedule.specification;
 else configuration.orders=stored.orders.map(({id,...order})=>order);
 if(experiment.inputs.passiveOrder) {
  const {timeInForce,...settings}=experiment.inputs.passiveOrder;
  configuration.passiveOrder=settings;
 }
 if(experiment.inputs.passiveOrders) {
  configuration.passiveOrders=experiment.inputs.passiveOrders.map(({timeInForce,...settings})=>settings);
 }
 const rebuilt=await runMboScenario(dataset,configuration);
 const reproducedId=hash(JSON.stringify(rebuilt));
 return outcome(reproducedId===id?'reproduced':'result-mismatch',{reproducedId,engineVersion:expectedVersion});
}

export async function listMboExperiments(directory, {after = null, limit = 20} = {}) {
 if ((after !== null && (typeof after !== 'string' || !experimentId.test(after))) ||
     !Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
  throw new Error('Choose a valid experiment cursor and a page size from 1 to 50');
 }
 const root = await privateRoot(directory);
 const directoryEntries = await opendir(root);
 const selected = [];
 for await (const entry of directoryEntries) {
  if (!entry.isFile() || !entry.name.endsWith(extension)) continue;
  const id = entry.name.slice(0,-extension.length);
  if (!experimentId.test(id) || (after !== null && id <= after)) continue;
  // Keep a bounded candidate set even if the private directory contains other runs.
  selected.push(id);
  selected.sort();
  if (selected.length > limit+1) selected.pop();
 }
 const nextCursor = selected.length > limit ? selected[limit-1] : null;
 const runs = [];
 for (const id of selected.slice(0,limit)) {
  const report = await readExperiment(root,id);
  runs.push({id,datasetId:report.manifest.datasetId,sourceKind:report.manifest.source.kind,
   throughSequence:report.throughSequence,inputSha256:report.experiment?.inputSha256 ?? null,
   engineVersion:report.experiment?.engine?.version ?? null, pnlTicks:report.pnlTicks});
 }
 return {schemaVersion:1,runs,nextCursor};
}
