import {basename, dirname, join, resolve} from 'node:path';
import {boundedRead, privateRoot} from '../lib/private-mbo-store.mjs';
import {normalizePrivateAlpacaCapture} from '../lib/private-alpaca-observations.mjs';

try {
 const [input,...extra]=process.argv.slice(2);
 if(!input||extra.length)throw new Error('Usage: private-market-observations.mjs CAPTURE_JSON');
 const source=resolve(input);
 const directory=await privateRoot(dirname(source));
 const result=normalizePrivateAlpacaCapture(await boundedRead(join(directory,basename(source))));
 process.stdout.write(JSON.stringify(result,null,2)+'\n');
 if(!result.coverage.acceptedRows)process.exitCode=1;
} catch(error) {
 process.stderr.write('Private observation import failed: '+(error instanceof SyntaxError?'Invalid JSON':error.code??error.message)+'\n');
 process.exitCode=1;
}
