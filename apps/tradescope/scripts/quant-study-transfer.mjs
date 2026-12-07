import {basename,dirname,join,resolve} from 'node:path';
import {boundedRead,privateRoot} from '../lib/private-mbo-store.mjs';
import {createQuantRunStore} from '../lib/quant-runs.mjs';

async function privateFile(filename){
 const path=resolve(filename);
 return join(await privateRoot(dirname(path)),basename(path));
}

try{
 const [operation,journal,transfer,...extra]=process.argv.slice(2);
 if(!journal||extra.length||!(operation==='export'&&!transfer||operation==='import'&&transfer)){
  throw new Error('Usage: quant-study-transfer.mjs export JOURNAL | import JOURNAL TRANSFER_JSON');
 }
 const store=createQuantRunStore(await privateFile(journal));
 const result=operation==='export'?await store.exportSnapshot():
  await store.importSnapshot(JSON.parse(await boundedRead(await privateFile(transfer),4*1024*1024+512)));
 process.stdout.write(JSON.stringify(result)+'\n');
}catch(error){
 process.stderr.write('Saved-study transfer failed: '+(error instanceof SyntaxError?'Invalid JSON':error.message)+'\n');
 process.exitCode=1;
}
