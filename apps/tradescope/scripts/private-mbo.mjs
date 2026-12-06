import {importPrivateMbo,catalogPrivateMbo} from '../lib/private-mbo-store.mjs';

const [command,root,input,...rest]=process.argv.slice(2);
try {
 if (rest.length || !root || (command==='import' ? !input : command!=='catalog' || input)) {
  throw new Error('Usage: node scripts/private-mbo.mjs import /absolute/private/store input.json OR catalog /absolute/private/store');
 }
 const result=command==='import' ? await importPrivateMbo(root,input) : await catalogPrivateMbo(root);
 process.stdout.write(JSON.stringify(result,null,2)+'\n');
} catch(error) {
 // Do not echo provider event rows or source document content on errors.
 process.stderr.write('Private MBO operation failed: '+(error.code || (error instanceof SyntaxError ? 'Invalid JSON' : error.message))+'\n');
 process.exitCode=1;
}
