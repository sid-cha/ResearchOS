import {loadMboDataset} from '../lib/mbo-dataset.mjs';
import {runMboScenario} from '../lib/mbo-scenario.mjs';
import {readPrivateMbo} from '../lib/private-mbo-store.mjs';

try {
 const args = process.argv.slice(2);
 if (args.length !== 0 && args.length !== 2) throw new Error('Use no arguments for synthetic data or pass PRIVATE_ROOT DATASET_ID');
 let input = '';
 for await (const chunk of process.stdin) {
  input += chunk;
  if (input.length > 65536) throw new Error('Scenario configuration exceeds 64 KiB');
 }
 const dataset = args.length ? await readPrivateMbo(...args) : await loadMboDataset();
 const report = await runMboScenario({manifest:dataset.manifest, events:dataset.events ?? dataset.normalized.events}, JSON.parse(input));
 process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} catch (error) {
 process.stderr.write('Scenario failed: ' + (error instanceof SyntaxError ? 'Invalid JSON' : error.message) + '\n');
 process.exitCode = 1;
}
