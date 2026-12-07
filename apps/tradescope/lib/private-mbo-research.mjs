import {createHash} from 'node:crypto';
import {runPrivateMboArchive} from './private-mbo-archive.mjs';
import {boundedRead, catalogPrivateMbo, importPrivateMbo, privateRoot, readPrivateMbo} from './private-mbo-store.mjs';
import {inspectMboQuality} from './mbo-quality.mjs';
import {saveMboExperiment} from './mbo-experiments.mjs';

const evidenceDigest = evidence=>createHash('sha256').update(JSON.stringify(evidence)).digest('hex');

export async function catalogPrivateMboResearch(root, selectedId) {
 if (selectedId!==undefined && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(selectedId)) throw new Error('Invalid dataset ID');
 const manifests = await catalogPrivateMbo(root);
 const selected=selectedId===undefined?manifests:manifests.filter(row=>row.datasetId===selectedId);
 const evidence={schemaVersion:1,kind:'private-mbo-catalog-status',
  ...(selectedId===undefined?{}:{selectedId,selectionStatus:selected.length?'available':'missing'}),
  datasets:selected.map(({datasetId,datasetSha256,instrument,session,eventCount,sequenceGaps,receiveCoverage,
    sourceFrameCoverage,entitlementStatus,source})=>({
   datasetId,datasetSha256,instrument,session,eventCount,sourceKind:source.kind,
   sequenceCoverage:sequenceGaps.length?'gaps-observed':'no-gaps-observed',
   ...(sourceFrameCoverage?{transportContinuity:sourceFrameCoverage.transportContinuity}:{}),
   receiveCoverage:receiveCoverage?{recordedEvents:receiveCoverage.recordedEvents,missingEvents:receiveCoverage.missingEvents}:null,
   entitlementStatus,permittedUse:source.permittedUse,redistribution:source.redistribution
  }))};
 return {...evidence,evidenceSha256:evidenceDigest(evidence)};
}

export async function runPrivateMboResearch(root, {inputPath, configurationPath, runRoot, sourcePath}) {
 const [directory, runs, configurationBytes] = await Promise.all([
  privateRoot(root), privateRoot(runRoot), boundedRead(configurationPath)
 ]);
 if (configurationBytes.length > 65536) throw new Error('Scenario configuration exceeds 64 KiB');
 const configuration = JSON.parse(configurationBytes.toString('utf8'));
 if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration)) {
  throw new Error('Scenario configuration must be a JSON object');
 }
 const imported = await importPrivateMbo(directory,inputPath,{sourcePath});
 const {datasetId,datasetSha256} = imported.manifest;
 const {manifest,normalized} = await readPrivateMbo(directory,datasetId);
 if (manifest.datasetSha256 !== datasetSha256) throw new Error('Dataset changed after import');
 const dataset = {manifest,events:normalized.events};
 const quality = await inspectMboQuality(dataset);
 if (quality.reconstruction.status !== 'model-checked') {
  throw new Error('Private research requires successful MarketCore reconstruction: '+quality.reconstruction.status);
 }
 const archive = await runPrivateMboArchive('archive',directory,datasetId);
 if (archive.manifest.datasetSha256 !== datasetSha256) throw new Error('Archive belongs to a different dataset');
 const {id,created,report} = await saveMboExperiment(runs,dataset,configuration);
 const evidence = {schemaVersion:1,kind:'private-mbo-research-report',datasetId,datasetSha256,
  import:{created:imported.created,sourceAttestation:imported.sourceAttestation??null},
  quality,archive:{version:archive.archiveVersion,created:archive.created,parquetSha256:archive.parquetSha256},
  run:{id,created},report};
 return {...evidence,evidenceSha256:evidenceDigest(evidence)};
}
