import {createHash, randomUUID} from 'node:crypto';
import {link, open, unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {boundedRead, privateRoot} from './private-mbo-store.mjs';
import {runMboScenario} from './mbo-scenario.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');

async function readExperiment(root, id) {
 if (!/^[a-f0-9]{64}$/.test(id ?? '')) throw new Error('Invalid experiment ID');
 const bytes = await boundedRead(join(root, id + '.mbo-experiment'));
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
  try { await link(temporary, join(root, id + '.mbo-experiment')); }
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
 if (JSON.stringify(base.manifest) !== JSON.stringify(candidate.manifest) ||
     base.initialCashTicks !== candidate.initialCashTicks || base.throughSequence !== candidate.throughSequence ||
     JSON.stringify(base.assumptions) !== JSON.stringify(candidate.assumptions)) {
  throw new Error('Comparison requires the same dataset, cutoff, initial cash and execution model');
 }
 return {
  baseId, candidateId, throughSequence:base.throughSequence,
  cashDifferenceTicks:String(BigInt(candidate.cashTicks) - BigInt(base.cashTicks)),
  positionDifference:candidate.position - base.position,
  pnlDifferenceTicks:base.pnlTicks === null || candidate.pnlTicks === null ? null :
   String(BigInt(candidate.pnlTicks) - BigInt(base.pnlTicks))
 };
}
