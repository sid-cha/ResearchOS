import {execFile} from 'node:child_process';
import {realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {readPrivateMbo} from './private-mbo-store.mjs';

const worker = fileURLToPath(new URL('../../../apps/ml/private_mbo_archive.py', import.meta.url));

export async function runPrivateMboArchive(command, root, id, filter = {}) {
 if (command !== 'archive' && command !== 'query') throw new Error('Invalid archive operation');
 const dataset = await readPrivateMbo(root, id);
 const {instrument, lastSequence} = dataset.manifest;
 const cutoff = filter.cutoff ?? lastSequence;
 if (command === 'query' && (filter.venue !== instrument.venue || filter.instrument !== instrument.id ||
     !Number.isSafeInteger(cutoff) || cutoff < 1 || cutoff > lastSequence)) {
  throw new Error('Query requires the matching venue and instrument ID and a valid sequence cutoff');
 }
 const input = JSON.stringify({command, root: await realpath(root), dataset, cutoff});
 return new Promise((resolve, reject) => {
  const child = execFile(process.env.PRIVATE_MBO_PYTHON || 'python3', [worker], {
   timeout: 30000, maxBuffer: 256 * 1024, windowsHide: true
  }, (err, stdout) => {
   if (err) return reject(new Error('Private Parquet operation failed. Check archive integrity and the Arrow/DuckDB runtime.'));
   try { resolve(JSON.parse(stdout)); }
   catch { reject(new Error('Invalid private archive response')); }
  });
  child.stdin.on('error', () => {});
  child.stdin.end(input);
 });
}
