import {createHash} from 'node:crypto';
import {resolve,dirname,basename,join} from 'node:path';
import {privateRoot,boundedRead} from '../lib/private-mbo-store.mjs';
import {readPrivateItchCapture} from '../lib/private-itch-source.mjs';
import {decodeNasdaqItchDataset} from '../lib/nasdaq-itch-import.mjs';
import {rights} from '../lib/free-data.mjs';
try{
 const [capture,metadata,expectedSha,...rest]=process.argv.slice(2);
 if(rest.length||!capture||!metadata||!(/^[a-f0-9]{64}$/.test(expectedSha||''))||!rights(process.env,'nasdaq'))throw Error('Missing authorized sample inputs');
 const p=resolve(metadata),settings=JSON.parse((await boundedRead(join(await privateRoot(dirname(p)),basename(p)))).toString('utf8'));
 const bytes=await readPrivateItchCapture(capture),digest=createHash('sha256').update(bytes).digest('hex');
 if(digest!==expectedSha)throw Error('Sample checksum mismatch');
 const {normalized}=decodeNasdaqItchDataset(bytes,settings);
 console.log(JSON.stringify({status:'LOCAL_SAMPLE_DECODED',sha256:digest,symbol:normalized.instrument.symbol,
  bookEvents:normalized.events.length,frameCount:normalized.sourceFrames.frameCount,completeMessageDay:normalized.sourceFrames.completeMessageDay,
  scope:'PRIVATE_RESEARCH',independentSourceAuthenticity:'unverified'},null,2));
}catch{console.error('Sample acceptance failed: verify rights, private inputs, checksum and ITCH metadata.');process.exitCode=1;}
