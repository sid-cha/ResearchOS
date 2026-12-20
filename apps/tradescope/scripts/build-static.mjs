/** Build a static-only preview using an explicit public-file allowlist.
 * This intentionally does not copy .env, backend source, tests, or package metadata.
 * A separate, secured API deployment is required for live data.
 */
import {copyFile, mkdir, rm, readdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DEST = join(ROOT, 'dist');
export const PUBLIC_ASSETS = Object.freeze([
  'index.html', 'research-data.html','research-data.js','quant-lab.html', 'quant-lab.js', 'mbo-workbench.js','mbo-compare.js', 'quant-lab.css', 'styles.css', 'app.js', 'live-adapter.js',
  'event-workspace.js', 'intelligence.css', 'case-workspace.js', 'cases.css',
  'assistant-workspace.js', 'theme-controls.js', 'terminal-theme.css', 'workspace-nav.js',
  'research-workspace.js','research.css','research-operations.js','research-operations.css','discovery-workspace.js','discovery-workspace.css','monitor-candles.js','monitor-candles.css','crisis-workspace.js','crisis-workspace.css','commodity.html','commodity.js','commodity.css','market-hub.html','market-hub.js','market-hub.css','source-control.html','source-control.js','free-data-ui.js','source-control.css','transmission-lab.html','transmission-lab.js','transmission-lab.css','fred-research.html','fred-research.js','fred-research.css','evidence-ledger.html','evidence-ledger.js','evidence-ledger.css','geo-exposure.html','geo-exposure.js','geo-exposure.css','exposure-review.html','exposure-review.js','exposure-review.css','event-portal.html','event-portal.js','event-portal.css','hierarchy-navigation.js','hierarchy-navigation.css','market-capture.html','market-capture.js','market-capture.css','agent-desk.html','agent-desk.js','agent-desk.css','agent-validation.html','agent-validation.js','agent-validation.css','facility-exposure.html','facility-exposure.js','facility-exposure.css','relationship-verification.html','relationship-verification.js','relationship-verification.css','entity-graph.html','entity-graph.js','entity-graph.css','corroboration-case.html','corroboration-case.js','corroboration-case.css','hazard-footprints.html','hazard-footprints.js','hazard-footprints.css','usgs-shakemap.html','usgs-shakemap.js','usgs-shakemap.css','corporate-precursor.html','corporate-precursor.js','corporate-precursor.css','mechanism-radar.html','mechanism-radar.js','mechanism-radar.css','climate-numeric.html','climate-numeric.js','climate-numeric.css','source-monitor.html','source-monitor.js','source-monitor.css','dynamic-exposure.html','dynamic-exposure.js','dynamic-exposure.css'
]);
await rm(DEST, {recursive: true, force: true});
await mkdir(DEST, {recursive: true});
for (const name of PUBLIC_ASSETS) await copyFile(join(ROOT,name), join(DEST,name));
if (process.argv.includes('--vercel-iex')) {
  for (const name of PUBLIC_ASSETS.filter(name => name.endsWith('.html'))) {
    const target = join(DEST,name);
    const html = await readFile(target,'utf8');
    await writeFile(target,html.replace('<head>','<head>\n<meta name="tradescope-iex-transport" content="snapshot">'));
  }
}
const actual = await readdir(DEST);
if (actual.length !== PUBLIC_ASSETS.length || actual.some(name => !PUBLIC_ASSETS.includes(name))) {
  throw new Error('Static build contains an unexpected file');
}
console.log(`Static preview ready: ${DEST} (${actual.length} public files, no credentials)`);
