import {createHash} from 'node:crypto';
import {reconcileMboReference} from './mbo-reconciliation.mjs';
import {verifyNasdaqItchSource} from './nasdaq-itch-import.mjs';
import {runPrivateMboArchive} from './private-mbo-archive.mjs';

export async function validatePrivateItchResearch(root,stored,bytes,metadata,referenceBytes) {
 const {manifest,normalized}=stored;
 const source=verifyNasdaqItchSource(stored,bytes,metadata);
 const evidence={schemaVersion:1,kind:'private-itch-validation',datasetId:manifest.datasetId,
  datasetSha256:manifest.datasetSha256,source,reference:null,archive:null,status:'source-mismatch',
  scope:'operator-supplied-capture-and-reference'};
 if(source.matched){
  if(JSON.parse(referenceBytes.toString('utf8'))?.schemaVersion!==2) {
   throw new Error('Use a version 2 reference with ordered queues for this validation');
  }
  evidence.reference=await reconcileMboReference({manifest,events:normalized.events,sourceFrames:normalized.sourceFrames},referenceBytes);
  evidence.status='checkpoint-mismatch';
  if(evidence.reference.matched){
   const archive=await runPrivateMboArchive('query',root,manifest.datasetId,{
    venue:manifest.instrument.venue,instrument:manifest.instrument.id,cutoff:manifest.lastSequence
   });
   if(archive.manifest.datasetSha256!==manifest.datasetSha256)throw new Error('Archive belongs to a different dataset');
   evidence.archive={version:archive.archiveVersion,parquetSha256:archive.parquetSha256,throughSequence:archive.throughSequence};
   evidence.status='supplied-evidence-matched';
  }
 }
 return {...evidence,evidenceSha256:createHash('sha256').update(JSON.stringify(evidence)).digest('hex')};
}
