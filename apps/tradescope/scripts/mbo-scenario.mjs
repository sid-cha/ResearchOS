import {loadMboDataset} from '../lib/mbo-dataset.mjs';
import {runMboScenario} from '../lib/mbo-scenario.mjs';
import {saveMboExperiment, compareMboExperiments, loadMboExperiment, listMboExperiments, reproduceMboExperiment} from '../lib/mbo-experiments.mjs';
import {readPrivateMbo} from '../lib/private-mbo-store.mjs';

try {
 const args = process.argv.slice(2);
 if (args[0] === '--list') {
  if (args.length < 2 || args.length > 3) throw new Error('Use --list EXPERIMENT_ROOT [AFTER_ID]');
  process.stdout.write(JSON.stringify(await listMboExperiments(args[1],{after:args[2] ?? null}),null,2) + '\n');
 } else if (args[0] === '--show') {
  if (args.length !== 3) throw new Error('Use --show EXPERIMENT_ROOT EXPERIMENT_ID');
  process.stdout.write(JSON.stringify(await loadMboExperiment(args[1],args[2]),null,2) + '\n');
 } else if (args[0] === '--compare') {
  if (args.length !== 4) throw new Error('Use --compare EXPERIMENT_ROOT BASE_ID CANDIDATE_ID');
  process.stdout.write(JSON.stringify(await compareMboExperiments(...args.slice(1)), null, 2) + '\n');
 } else if (args[0] === '--reproduce') {
  if (args.length < 3 || args.length > 4) throw new Error('Use --reproduce EXPERIMENT_ROOT EXPERIMENT_ID [PRIVATE_DATASET_ROOT]');
  const report=await reproduceMboExperiment(args[1],args[2],{datasetRoot:args[3]});
  process.stdout.write(JSON.stringify(report,null,2)+'\n');
  if(report.status!=='reproduced')process.exitCode=1;
 } else {
  const save = args[0] === '--save' ? args.splice(0, 2)[1] : undefined;
  if (process.argv[2] === '--save' && !save) throw new Error('Use --save EXPERIMENT_ROOT');

  if (args.length !== 0 && args.length !== 2) throw new Error('Use no arguments for synthetic data or pass PRIVATE_ROOT DATASET_ID');
  let input = '';
  for await (const chunk of process.stdin) {
   input += chunk;
   if (Buffer.byteLength(input) > 65536) throw new Error('Scenario configuration exceeds 64 KiB');
  }
  const dataset = args.length ? await readPrivateMbo(...args) : await loadMboDataset();
  const source = {manifest:dataset.manifest, events:dataset.events ?? dataset.normalized.events};
  const configuration = JSON.parse(input);
  const report = save ? await saveMboExperiment(save, source, configuration) : await runMboScenario(source, configuration);
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
 }
} catch (error) {
 process.stderr.write('Scenario failed: ' + (error instanceof SyntaxError ? 'Invalid JSON' : error.message) + '\n');
 process.exitCode = 1;
}
