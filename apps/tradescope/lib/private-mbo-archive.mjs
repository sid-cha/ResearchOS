import {execFile} from 'node:child_process';
import {realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {catalogPrivateMbo, privateReceiveTimestamp, privateRoot, readPrivateMbo} from './private-mbo-store.mjs';
import {createNativeCapabilityProbe} from './native-capability.mjs';
import {mboCutoffFilter} from './mbo-dataset.mjs';

const worker = fileURLToPath(new URL('../../../apps/ml/private_mbo_archive.py', import.meta.url));

export function createPrivateArchiveCapabilityProbe(python=process.env.PRIVATE_MBO_PYTHON || 'python3') {
 return createNativeCapabilityProbe({cli:python,args:[worker,'--capabilities'],engine:'private-mbo-archive',
  decode:result=>Array.isArray(result.archiveVersions)&&result.archiveVersions.includes(1)&&result.archiveVersions.includes(2)
   ? {archiveVersions:result.archiveVersions.filter(version=>[1,2,3,4].includes(version))} : null});
}

export async function runPrivateMboArchive(command, root, id, filter = {}) {
 if (!['archive','query','received','source-cutoff'].includes(command)) throw new Error('Invalid archive operation');
 const dataset = await readPrivateMbo(root, id);
 const {instrument, lastSequence} = dataset.manifest;
 const cutoff = filter.cutoff ?? lastSequence;
 if (command === 'query' && (filter.venue !== instrument.venue || filter.instrument !== instrument.id ||
     !Number.isSafeInteger(cutoff) || cutoff < 1 || cutoff > lastSequence || !mboCutoffFilter(dataset.manifest)(cutoff))) {
  throw new Error('Query requires the matching venue and instrument ID and a valid sequence cutoff');
 }
 if (command === 'received') {
  if (filter.venue !== instrument.venue || filter.instrument !== instrument.id ||
      !privateReceiveTimestamp(filter.throughReceiveNs)) {
   throw new Error('Receive query requires the matching venue and instrument ID and a receive timestamp cutoff');
  }
  if (!dataset.manifest.receiveCoverage) throw new Error('This dataset has no receive clock');
 }
 if (command==='source-cutoff') {
  const source=dataset.normalized.sourceFrames;
  if(!source)throw new Error('This dataset has no source frame mapping');
  const from=BigInt(source.transport?.firstSequence??1);
  const through=BigInt(source.transport?.lastSequence??source.frameCount);
  const value=filter.throughSource;
  if(filter.venue!==instrument.venue||filter.instrument!==instrument.id||typeof value!=='string'||
     !/^[1-9][0-9]{0,19}$/.test(value)||BigInt(value)<from||BigInt(value)>through) {
   throw new Error('Source query requires the matching venue and instrument ID and a cutoff within the capture');
  }
 }
 return runWorker({command,root:await realpath(root),dataset,cutoff,
  throughReceiveNs:filter.throughReceiveNs,throughSource:filter.throughSource});
}

function runWorker(request) {
 const input = JSON.stringify(request);
 return new Promise((resolve, reject) => {
  const child = execFile(process.env.PRIVATE_MBO_PYTHON || 'python3', [worker], {
   timeout: 30000, maxBuffer: 256 * 1024, windowsHide: true
  }, (err, stdout) => {
   if (err) {
    const reason = err.killed ? 'timeout' : err.signal ?? (Number.isInteger(err.code) ? 'exit '+err.code : 'worker unavailable');
    return reject(new Error('Private Parquet operation failed ('+reason+'). Check archive integrity and the Arrow/DuckDB runtime.'));
   }
   try { resolve(JSON.parse(stdout)); }
   catch { reject(new Error('Invalid private archive response')); }
  });
  child.stdin.on('error', () => {});
  child.stdin.end(input);
 });
}


function utcDay(value) {
 if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return null;
 const milliseconds = Date.parse(value);
 return Number.isFinite(milliseconds) && new Date(milliseconds).toISOString().slice(0,10) === value ? milliseconds : null;
}

export async function queryPrivateMboSessions(root, {venue,instrument,fromDay,throughDay}) {
 const from = utcDay(fromDay), through = utcDay(throughDay);
 const identifier = /^[A-Z0-9][A-Z0-9._:-]{0,39}$/;
 if (typeof venue !== 'string' || typeof instrument !== 'string' || !identifier.test(venue) || !identifier.test(instrument) ||
     from === null || through === null || through < from || through - from > 30*86400000) {
  throw new Error('Choose a venue, instrument and UTC session-date range of at most 31 days');
 }
 const directory = await privateRoot(root);
 const matches = (await catalogPrivateMbo(directory)).filter(manifest => {
  const first = manifest.session.startsAt.slice(0,10);
  return manifest.instrument.venue === venue && manifest.instrument.id === instrument &&
   first >= fromDay && first <= throughDay;
 }).sort((a,b)=>Date.parse(a.session.startsAt)-Date.parse(b.session.startsAt));
 if (matches.length > 16) throw new Error('Narrow the session query to at most 16 datasets');
 const datasets = [];
 let encodedBytes = 0;
 for (const [index, manifest] of matches.entries()) {
  if (index && Date.parse(matches[index-1].session.endsAt) > Date.parse(manifest.session.startsAt)) {
   throw new Error('Overlapping session datasets are ambiguous. Query each dataset by ID.');
  }
  const dataset = await readPrivateMbo(directory,manifest.datasetId);
  if (dataset.manifest.datasetSha256 !== manifest.datasetSha256) throw new Error('Private catalog changed during query');
  encodedBytes += Buffer.byteLength(JSON.stringify(dataset));
  if (encodedBytes > 16*1024*1024) throw new Error('Narrow the session query to less than 16 MiB of normalized data');
  datasets.push(dataset);
 }
 return runWorker({command:'query-sessions',root:directory,datasets,filter:{venue,instrument,fromDay,throughDay}});
}
