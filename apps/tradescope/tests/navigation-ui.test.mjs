import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT=dirname(dirname(fileURLToPath(import.meta.url)));
const load=path=>readFile(join(ROOT,path),'utf8');

test('primary navigation is limited to Monitor, Trade Blotter, and Research',async()=>{
 const html=await load('index.html');
 const primary=html.match(/<nav class="primary-nav"[\s\S]*?<\/nav>/)?.[0];
 assert.ok(primary,'Primary navigation exists');
 for(const label of ['Monitor','Trade blotter','Research'])assert.ok(primary.includes(label),'Missing primary destination: '+label);
 assert.equal((primary.match(/class="nav-link/g)||[]).length,3,'Only three primary destinations should be visible');
 assert.match(primary,/data-nav="research-hub"/);
 assert.doesNotMatch(primary,/href="\/research-hub\.html"/);
 assert.doesNotMatch(primary,/Market data|Data sources|Economic transmission/);
});

test('Research hub groups existing tools into level-two areas and level-three pages',async()=>{
 const [html,script,index,market,marketScript]=await Promise.all([
  load('research-hub.html'),load('research-hub.js'),load('index.html'),load('market-hub.html'),load('market-hub.js')
 ]);
 for(const area of ['Company research','Markets','Disruption research','Data sources','Economic transmission','Investigations'])
  assert.ok(script.includes("label:'"+area+"'"),'Missing research area: '+area);
 for(const tool of ['Company & issuer research','Financial trends','Market data','Historical analogues','Crisis & climate','Global events','Commodity research','Geographic exposure','Event study','Source status','FRED / macro data','Evidence ledger','Transmission pathways','Exposure proof','Case workbench'])
  assert.ok(script.includes("label:'"+tool+"'"),'Missing research tool: '+tool);
 assert.match(html,/id="researchSections"[^>]*role="tablist"/);
 assert.match(html,/id="researchPages"[^>]*role="tablist"/);
 assert.match(script,/frame\.src=tool\.src/);
 assert.match(script,/frames\.set\(tool\.id,frame\)/);
 assert.match(script,/frameGroup:'research-workspace',researchTab:'analogues'/);
 assert.match(script,/frameGroup:'research-workspace',researchTab:'crisis'/);
 assert.match(script,/frameGroups\.has\(tool\.frameGroup\)/);
 assert.match(script,/research-hub-research-tab/);
 assert.match(script,/frame\.hidden=frame\.dataset\.page!==page/);
 assert.match(script,/placeholder\.hidden=true/);
 assert.match(script,/research-hub-height/);
 assert.match(script,/research-hub-navigate/);
 assert.match(index,/id="researchHubFrame"[^>]*title="Research workspace"/);
 assert.match(index,/data-nav="research-hub"[^>]*data-primary-nav="true"/);
 assert.match(script,/root\.dataset\.shellEmbed='true'/);
 assert.match(script,/view=financials&period=quarterly/);
 assert.match(market,/<select id="financialPeriod">[\s\S]*value="quarterly"/);
 assert.match(market,/<select id="financialHistory">[\s\S]*20 periods/);
 assert.match(marketScript,/state\.financialPeriod==='quarterly'/);
 assert.match(marketScript,/renderFinancialDetail/);
});

test('embedded tools normalize theme and communicate through same-origin parent messages',async()=>{
 const [hubCss,embedScript,embedCss,context,marketCss]=await Promise.all([
  load('research-hub.css'),load('workspace-embed.js'),load('research-embed.css'),load('research-context.js'),load('market-hub.css')
 ]);
 assert.match(hubCss,/\[hidden\]\{display:none!important\}/);
 assert.match(hubCss,/@media\(min-width:761px\) and \(max-width:1000px\)/);
 assert.match(embedScript,/params\.get\('embed'\)!=='1'/);
 assert.match(embedScript,/event\.origin!==location\.origin/);
 assert.match(embedScript,/research-hub-theme/);
 assert.match(embedScript,/research-hub-height/);
 assert.match(embedCss,/\.global-header/);
 assert.match(embedCss,/data-theme=light/);
 assert.match(embedScript,/root\.dataset\.embedView='financials'/);
 assert.match(marketCss,/data-embed-view=financials\] \.view-nav/);
 assert.match(marketCss,/data-embed-view=financials\] \.sidebar/);
 assert.match(context,/tradescope\.research\.symbol\.v1/);
 assert.match(context,/tradescope:research-symbol/);
 const [market,company,marketScript,companyScript,monitorScript]=await Promise.all([
  load('market-hub.html'),load('index.html'),load('market-hub.js'),load('research-workspace.js'),load('app.js')
 ]);
 assert.match(market,/<script src="\/research-context\.js"><\/script>/);
 assert.match(company,/<script src="\.\/research-context\.js"><\/script>/);
 assert.match(marketScript,/tradescope:research-symbol/);
 assert.match(companyScript,/tradescope:research-symbol/);
 assert.ok(company.indexOf('research-context.js')<company.indexOf('app.js'),'Monitor loads shared context before its app');
 assert.match(monitorScript,/TradeScopeResearchContext\?\.setSymbol/);
 assert.match(monitorScript,/const sharedSymbol=window\.TradeScopeResearchContext\?\.getSymbol\?\.\(\)/);
 assert.match(monitorScript,/tradescope:research-symbol/);
});

test('new hub and embed assets are included in both server and static preview allowlists',async()=>{
 const [server,builder,security]=await Promise.all([
  load('server.mjs'),load('scripts/build-static.mjs'),load('tests/security.test.mjs')
 ]);
 for(const asset of ['research-hub.html','research-hub.css','research-hub.js','workspace-embed.js','research-embed.css','research-context.js']){
  assert.ok(server.includes("'/"+asset+"':'"+asset+"'"),'Server does not serve '+asset);
  assert.ok(builder.includes("'"+asset+"'"),'Static build omits '+asset);
  assert.ok(security.includes("'"+asset+"'"),'Security allowlist omits '+asset);
 }
 assert.match(server,/frame-ancestors \$\{ancestors\}/);
 assert.match(server,/const ancestors=embeddable\.has\(u\.pathname\)\?"'self'":"'none'"/);
});

test('terminal and Market Data share a dark-first theme preference',async()=>{
 const [index,controls,market,marketScript,themeInit,marketCss]=await Promise.all([
  load('index.html'),load('theme-controls.js'),load('market-hub.html'),load('market-hub.js'),load('theme-init.js'),load('market-hub.css')
 ]);
 assert.match(index,/<html[^>]*data-theme="dark"/);
 assert.match(index,/<script src="\.\/theme-init\.js"><\/script>/);
 assert.match(controls,/themes\.includes\(stored\)\?stored:'dark'/);
 assert.match(market,/<html[^>]*data-theme="dark"/);
 assert.match(market,/<script src="\/theme-init\.js"><\/script>/);
 assert.match(themeInit,/localStorage\.getItem\('tradescope\.theme\.v1'\)/);
 assert.match(marketScript,/localStorage\.setItem\(themeKey,next\)/);
 assert.match(marketScript,/event\.key===themeKey/);
 assert.match(marketCss,/\.brand-header\{display:grid/);
 assert.match(marketCss,/\.header-links\{[^}]*flex-wrap:wrap/);
});
