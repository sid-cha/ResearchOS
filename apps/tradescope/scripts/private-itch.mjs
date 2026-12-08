import {basename,dirname,join,resolve} from 'node:path';
import {boundedRead,privateRoot,readPrivateMbo} from '../lib/private-mbo-store.mjs';
import {decodeNasdaqItchDataset,verifyNasdaqItchSource} from '../lib/nasdaq-itch-import.mjs';
import {publishPrivateItchPrefix,readPrivateItchCapture} from '../lib/private-itch-source.mjs';
import {validatePrivateItchResearch} from '../lib/private-itch-validation.mjs';
import {validatePrivateItchStudy} from '../lib/private-itch-study.mjs';

async function readLocal(filename) {
 const path=resolve(filename);
 return boundedRead(join(await privateRoot(dirname(path)),basename(path)));
}

try {
 const args=process.argv.slice(2);
 const usage='Usage: private-itch.mjs [--moldudp64] CAPTURE_BINARY METADATA_JSON | --verify STORE ID CAPTURE_BINARY METADATA_JSON | --validate STORE ID CAPTURE_BINARY METADATA_JSON REFERENCE_JSON | --validate-study STORE STUDY_JSON | --prefix SOURCE FRAME_COUNT OUTPUT';
 let result;
 if(args[0]==='--verify') {
  if(args.length!==5)throw new Error(usage);
  const [,root,id,capture,metadata]=args;
  const [stored,bytes,settings]=await Promise.all([readPrivateMbo(root,id),readPrivateItchCapture(capture),readLocal(metadata)]);
  result=verifyNasdaqItchSource(stored,bytes,JSON.parse(settings.toString('utf8')));
  if(!result.matched)process.exitCode=1;
 } else if(args[0]==='--validate') {
  if(args.length!==6)throw new Error(usage);
  const [,root,id,capture,metadata,reference]=args;
  const [stored,bytes,settings,checkpoints]=await Promise.all([
   readPrivateMbo(root,id),readPrivateItchCapture(capture),readLocal(metadata),readLocal(reference)
  ]);
  result=await validatePrivateItchResearch(root,stored,bytes,JSON.parse(settings.toString('utf8')),checkpoints);
  if(result.status!=='supplied-evidence-matched')process.exitCode=1;
 } else if(args[0]==='--validate-study') {
  if(args.length!==3)throw new Error(usage);
  const [,root,planPath]=args;
  const directory=dirname(resolve(planPath));
  const plan=JSON.parse((await readLocal(planPath)).toString('utf8'));
  result=await validatePrivateItchStudy(plan,{
   load:id=>readPrivateMbo(root,id),
   async validate(input,stored){
    const [bytes,settings,checkpoints]=await Promise.all([
     readPrivateItchCapture(resolve(directory,input.capture)),
     readLocal(resolve(directory,input.metadata)),
     readLocal(resolve(directory,input.reference))
    ]);
    return validatePrivateItchResearch(root,stored,bytes,JSON.parse(settings.toString('utf8')),checkpoints);
   }
  });
  if(result.status!=='supplied-evidence-matched')process.exitCode=1;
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
