import {importPrivateMbo, catalogPrivateMbo} from '../lib/private-mbo-store.mjs';
import {runPrivateMboArchive} from '../lib/private-mbo-archive.mjs';

const [command, root, ...args] = process.argv.slice(2);
try {
 const arity = {import: 1, catalog: 0, archive: 1, query: 4};
 if (!root || !Object.hasOwn(arity, command) || args.length !== arity[command]) {
  throw new Error('Usage: private-mbo.mjs import ROOT INPUT | catalog ROOT | archive ROOT ID | query ROOT ID VENUE INSTRUMENT SEQUENCE');
 }
 const [input, venue, instrument, sequence] = args;
 let result;
 if (command === 'import') result = await importPrivateMbo(root, input);
 else if (command === 'catalog') result = await catalogPrivateMbo(root);
 else {
  if (command === 'query' && !/^[1-9][0-9]{0,9}$/.test(sequence)) throw new Error('Invalid sequence cutoff');
  result = await runPrivateMboArchive(command, root, input, {venue, instrument, cutoff: Number(sequence)});
 }
 process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} catch (error) {
 process.stderr.write('Private MBO operation failed: ' + (error.code || (error instanceof SyntaxError ? 'Invalid JSON' : error.message)) + '\n');
 process.exitCode = 1;
}
