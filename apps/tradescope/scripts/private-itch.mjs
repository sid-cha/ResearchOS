import {basename,dirname,join,resolve} from 'node:path';
import {boundedRead,privateRoot,readPrivateMbo} from '../lib/private-mbo-store.mjs';
import {decodeNasdaqItchDataset} from '../lib/nasdaq-itch-import.mjs';
import {publishPrivateItchPrefix,readPrivateItchCapture} from '../lib/private-itch-source.mjs';

async function readLocal(filename) {
 const path=resolve(filename);
 return boundedRead(join(await privateRoot(dirname(path)),basename(path)));
}

try {
 const args=process.argv.slice(2);
 const usage='Usage: private-itch.mjs [--moldudp64] CAPTURE_BINARY METADATA_JSON | --verify STORE ID CAPTURE_BINARY METADATA_JSON | --prefix SOURCE FRAME_COUNT OUTPUT';
 let result;
 if(args[0]==='--verify') {
  if(args.length!==5)throw new Error(usage);
  const [,root,id,capture,metadata]=args;
  const [stored,bytes,settings]=await Promise.all([readPrivateMbo(root,id),readPrivateItchCapture(capture),readLocal(metadata)]);
  const source=stored.normalized.sourceFrames;
  if(!source)throw new Error('The stored dataset does not contain ITCH source evidence');
  const {manifest}=decodeNasdaqItchDataset(bytes,JSON.parse(settings.toString('utf8')),
   {format:source.transport?'moldudp64':'payload'});
  const matched=manifest.datasetSha256===stored.manifest.datasetSha256;
  result={schemaVersion:1,kind:'private-itch-source-verification',datasetId:id,
   datasetSha256:stored.manifest.datasetSha256,decodedDatasetSha256:manifest.datasetSha256,matched,
   transportContinuity:matched&&source.transport?'checked-in-supplied-capture':'unverified'};
  if(!matched)process.exitCode=1;
 } else if(args[0]==='--prefix') {
  if(args.length!==4||!/^[1-9][0-9]{0,6}$/.test(args[2]))throw new Error(usage);
  result=await publishPrivateItchPrefix(args[1],args[3],Number(args[2]));
 } else {
  const sequenced=args[0]==='--moldudp64';
  if(sequenced)args.shift();
  if(args.length!==2)throw new Error(usage);
  const [bytes,settings]=await Promise.all([readPrivateItchCapture(args[0]),readLocal(args[1])]);
  result=decodeNasdaqItchDataset(bytes,JSON.parse(settings.toString('utf8')),
   {format:sequenced?'moldudp64':'payload'}).normalized;
 }
 process.stdout.write(JSON.stringify(result,null,2)+'\n');
} catch(error) {
 process.stderr.write('Private ITCH decoding failed: '+(error instanceof SyntaxError?'Invalid metadata JSON':error.code??error.message)+'\n');
 process.exitCode=1;
}
