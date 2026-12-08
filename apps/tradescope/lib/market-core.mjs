import {execFile,spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {encodeMboEvents} from './mbo-dataset.mjs';
import {createNativeCapabilityProbe} from './native-capability.mjs';
import {fault} from './research-provider.mjs';

export function defaultMarketCoreBinary() {
 const binary = process.platform === 'win32' ? 'market_core_cli.exe' : 'market_core_cli';
 return process.env.MARKET_CORE_CLI_PATH ||
  fileURLToPath(new URL('../../../engines/market-core/build/' + binary, import.meta.url));
}

export function reconstructMbo(cliPath, input, events, checkpoint = null) {
 const cutoffs = events.map(event => String(event.sequence));
 const args = checkpoint ? ['--resume', ...cutoffs] : cutoffs.length === 1 ? cutoffs : ['--frames', ...cutoffs];
 const payload = checkpoint ? encodeCheckpoint(checkpoint) + input : input;
 return runMarketCore(cliPath,args,payload,books=>books.length === events.length && books.every((book,index)=>
  book.sequence === events[index].sequence && book.eventTimeNs === events[index].eventTimeNs &&
  ['ready','awaiting_reset'].includes(book.status) && Array.isArray(book.bids) && Array.isArray(book.asks)
 ));
}

export async function withMarketCoreCheckpointChain(cli,operation){
 const child=spawn(cli,['--checkpoint-chain'],{stdio:['pipe','pipe','ignore'],windowsHide:true});
 const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
 const output=lines[Symbol.asyncIterator]();
 const closed=new Promise(resolve=>{
  child.once('error',()=>resolve(false));
  child.once('close',code=>resolve(code===0));
 });
 const write=payload=>new Promise((resolve,reject)=>child.stdin.write(payload,error=>error?reject(error):resolve()));
 child.stdin.on('error',()=>{});
 let timer;
 try{
  await write('MBO-CHECKPOINT-CHAIN-1\n');
  const result=await operation(async events=>{
   timer=setTimeout(()=>child.kill(),5000);
   try{
    await write(String(events.length)+'\n'+encodeMboEvents(events));
    const row=await output.next();
    if(row.done)throw new Error('Missing MarketCore chain checkpoint');
    return JSON.parse(row.value);
   }finally{clearTimeout(timer);}
  });
  timer=setTimeout(()=>child.kill(),5000);
  child.stdin.end();
  if(!await closed)throw new Error('MarketCore checkpoint chain could not complete');
  return result;
 }finally{
  clearTimeout(timer);
  lines.close();
  child.kill();
 }
}

export function auditMboPartitions(cliPath,datasets) {
 if (!Array.isArray(datasets) || !datasets.length || datasets.length > 8 ||
     new Set(datasets.map(row=>row.manifest.datasetId)).size !== datasets.length) {
  throw new Error('Select 1 to 8 unique MarketCore partitions');
 }
 const payload = ['MBO-PARTITION-AUDIT-1\t'+datasets.length+'\n'];
 for (const {manifest,events} of datasets) {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(manifest.datasetId) || !events.length || events.length > 4096) {
   throw new Error('Invalid MarketCore partition');
  }
  payload.push(manifest.datasetId+'\t'+events.length+'\n',encodeMboEvents(events));
 }
 return runMarketCore(cliPath,['--audit-partitions'],payload.join(''),rows=>
  rows.length===datasets.length && rows.every((row,index)=>{
   const {manifest,events} = datasets[index];
   if (row.datasetId!==manifest.datasetId || !/^\d+\.\d+\.\d+$/.test(row.engineVersion??'')) return false;
   if (row.status==='model-check-failed') {
    return Number.isInteger(row.failedEventIndex) && row.failedEventIndex>=0 && row.failedEventIndex<events.length;
   }
   const cutoff=events.at(-1);
   return row.status==='model-checked' && row.sequence===cutoff.sequence && row.eventTimeNs===cutoff.eventTimeNs &&
    ['awaiting-reset','empty','one-sided','crossed','locked','two-sided'].includes(row.finalQuoteStatus);
  })
 );
}

function runMarketCore(cliPath,args,payload,validate) {
 return new Promise((resolve, reject) => {
  const child = execFile(cliPath, args, {timeout: 5000, maxBuffer: 8 * 1024 * 1024, windowsHide:true}, (error, stdout) => {
   if (error?.code === 'ENOENT' || error?.code === 'EACCES') {
    return reject(fault('Build the MarketCore CLI to use order book replay on this server.', 503));
   }
   try {
    if (error) throw error;
    const books = stdout.trim().split('\n').map(line => JSON.parse(line));
    if (!validate(books)) throw new Error('Unexpected MarketCore output');
    resolve(books);
   } catch {
    reject(fault('MarketCore could not reconstruct the selected snapshot.', 502));
   }
  });
  // The engine can close stdin once it reaches the last requested frame.
  child.stdin.on('error', () => {});
  child.stdin.end(payload);
 });
}


function encodeCheckpoint(checkpoint) {
 const orders = [];
 for (const [side, levels] of [['bid',checkpoint.bids],['ask',checkpoint.asks]]) {
  for (const level of levels) {
   for (const order of level.orders) orders.push([side,level.priceTicks,order.orderId,order.quantity].join('\t'));
  }
 }
 const header = ['MBO-CHECKPOINT-1',checkpoint.sequence,checkpoint.eventTimeNs,checkpoint.status,orders.length].join('\t');
 return [header,...orders].join('\n') + '\n';
}

export function createMarketCoreCapabilityProbe(cli = defaultMarketCoreBinary()) {
 return createNativeCapabilityProbe({cli,engine:'market-core-cpp',decode(output){
  const {protocolVersion,checkpointVersion,maxEvents,maxFrames} = output;
  if (protocolVersion !== 1 || checkpointVersion !== 1 ||
      !Number.isSafeInteger(maxEvents) || maxEvents < 1 ||
      !Number.isSafeInteger(maxFrames) || maxFrames < 1) return null;
  const {partitionAuditVersion,maxAuditPartitions} = output;
  const audit = partitionAuditVersion===1 && Number.isSafeInteger(maxAuditPartitions) && maxAuditPartitions>0
   ? {partitionAuditVersion,maxAuditPartitions} : {};
  const checkpointCapacity=Number.isSafeInteger(output.maxCheckpointOrders)&&output.maxCheckpointOrders>0
   ? {maxCheckpointOrders:output.maxCheckpointOrders} : {};
  return {protocolVersion,checkpointVersion,maxEvents,maxFrames,...audit,...checkpointCapacity,
   ...(output.checkpointChainVersion===1?{checkpointChainVersion:1}:{})};
 }});
}
