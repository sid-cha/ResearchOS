import {resolve} from 'node:path';
import {createMboIdentityRegistry} from '../lib/mbo-identity.mjs';
import {boundedRead, importPrivateMbo, catalogPrivateMbo, readPrivateMbo, verifyPrivateMboSource} from '../lib/private-mbo-store.mjs';
import {inspectMboQuality,inspectMboQualityBatch} from '../lib/mbo-quality.mjs';
import {observeMboDataset} from '../lib/mbo-observations.mjs';
import {runPrivateMboArchive, queryPrivateMboSessions} from '../lib/private-mbo-archive.mjs';
import {catalogPrivateMboResearch, runPrivateMboResearch} from '../lib/private-mbo-research.mjs';
import {reconcileMboReference} from '../lib/mbo-reconciliation.mjs';

const [command, root, ...args] = process.argv.slice(2);
try {
 const arity = {import: 1, research: 3, reconcile: 2, source: 2, quality: 1, observe: 3, catalog: 0, 'catalog-status': 0, archive: 1, query: 4, received: 4, 'source-cutoff': 4, identity: 3, sessions: 4};
 const validArity = command==='quality-batch' ? args.length>=1&&args.length<=8 :
  Object.hasOwn(arity,command) && (args.length===arity[command] || command==='import'&&args.length===2 ||
   command==='research'&&args.length===4 || command==='catalog-status'&&args.length===1);
 if (!root || !validArity) {
  throw new Error('Usage: private-mbo.mjs import ROOT INPUT [RAW_SOURCE] | research ROOT INPUT SCENARIO_JSON RUN_ROOT [RAW_SOURCE] | reconcile ROOT ID REFERENCE_JSON | source ROOT ID RAW_SOURCE | quality ROOT ID | quality-batch ROOT ID [ID ...] | observe ROOT ID SEQUENCE DEPTH | catalog ROOT | catalog-status ROOT [ID] | archive ROOT ID | query ROOT ID VENUE INSTRUMENT SEQUENCE | received ROOT ID VENUE INSTRUMENT RECEIVE_NS | source-cutoff ROOT ID VENUE INSTRUMENT SOURCE_SEQUENCE | identity ROOT ID REGISTRY PROVIDER_SYMBOL | sessions ROOT VENUE INSTRUMENT FROM_DAY THROUGH_DAY');
 }
 const [input, venue, instrument, sequence] = args;
 let result;
 if (command === 'import') result = await importPrivateMbo(root, input, {sourcePath:venue});
 else if (command === 'research') {
  const [inputPath,configurationPath,runRoot,sourcePath] = args;
  result = await runPrivateMboResearch(root,{inputPath,configurationPath,runRoot,sourcePath});
 } else if (command === 'reconcile') {
  const [{manifest,normalized},reference] = await Promise.all([readPrivateMbo(root,input),boundedRead(venue)]);
  result = await reconcileMboReference({manifest,events:normalized.events,sourceFrames:normalized.sourceFrames},reference);
  if (!result.matched) process.exitCode=1;
 }
 else if (command === 'catalog') result = await catalogPrivateMbo(root);
 else if (command === 'catalog-status') result = await catalogPrivateMboResearch(root,input);
 else if (command === 'source') {
  const {manifest} = await readPrivateMbo(root,input);
  result = await verifyPrivateMboSource(manifest,venue);
 } else if (command === 'quality') {
  const {manifest,normalized} = await readPrivateMbo(root,input);
  result = await inspectMboQuality({manifest,events:normalized.events});
 } else if (command === 'quality-batch') {
  if (new Set(args).size !== args.length) throw new Error('Choose unique dataset IDs');
  const datasets = await Promise.all(args.map(async id=>{
   const {manifest,normalized} = await readPrivateMbo(root,id);
   return {manifest,events:normalized.events};
  }));
  result = await inspectMboQualityBatch(datasets);
 } else if (command === 'observe') {
  const [id,cutoff,depth]=args;
  if (!/^[1-9][0-9]{0,9}$/.test(cutoff)||!/^([1-9]|1[0-9]|20)$/.test(depth)) {
   throw new Error('Choose an observed sequence and 1 to 20 depth levels');
  }
  const {manifest,normalized}=await readPrivateMbo(root,id);
  result=await observeMboDataset({manifest,events:normalized.events},Number(cutoff),Number(depth));
 }
 else if (command === 'sessions') {
  const [venue,instrument,fromDay,throughDay] = args;
  result = await queryPrivateMboSessions(root,{venue,instrument,fromDay,throughDay});
 } else if (command === 'identity') {
  const [datasetId, path, providerSymbol] = args;
  const {manifest} = await readPrivateMbo(root,datasetId);
  const registry = createMboIdentityRegistry(JSON.parse((await boundedRead(resolve(path))).toString('utf8')));
  result = registry.attest(manifest,providerSymbol);
 }
 else {
  if (command === 'query' && !/^[1-9][0-9]{0,9}$/.test(sequence)) throw new Error('Invalid sequence cutoff');
  result = await runPrivateMboArchive(command,root,input,{venue,instrument,cutoff:Number(sequence),
   throughReceiveNs:sequence,throughSource:sequence});
 }
 process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} catch (error) {
 process.stderr.write('Private MBO operation failed: ' + (error.code || (error instanceof SyntaxError ? 'Invalid JSON' : error.message)) + '\n');
 process.exitCode = 1;
}
