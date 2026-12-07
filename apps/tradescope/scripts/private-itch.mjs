import {basename,dirname,join,resolve} from 'node:path';
import {boundedRead,privateRoot} from '../lib/private-mbo-store.mjs';
import {decodeNasdaqItchDataset} from '../lib/nasdaq-itch-import.mjs';

async function readLocal(filename) {
 const path=resolve(filename);
 return boundedRead(join(await privateRoot(dirname(path)),basename(path)));
}

try {
 const [capture,metadata,...extra]=process.argv.slice(2);
 if(!capture||!metadata||extra.length)throw new Error('Usage: private-itch.mjs CAPTURE_BINARY METADATA_JSON');
 const [bytes,settings]=await Promise.all([readLocal(capture),readLocal(metadata)]);
 const {normalized}=decodeNasdaqItchDataset(bytes,JSON.parse(settings.toString('utf8')));
 process.stdout.write(JSON.stringify(normalized,null,2)+'\n');
} catch(error) {
 process.stderr.write('Private ITCH decoding failed: '+(error instanceof SyntaxError?'Invalid metadata JSON':error.code??error.message)+'\n');
 process.exitCode=1;
}
