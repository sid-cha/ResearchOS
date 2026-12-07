import {loadMboDataset} from './mbo-dataset.mjs';
import {loadFixedShockFixture} from './mbo-shock-study.mjs';

export const DEFAULT_MBO_FIXTURE = 'synthetic-mbo-v1';

const fixtures = new Map([
 [DEFAULT_MBO_FIXTURE,{label:'Sequence-gap replay',load:loadMboDataset}],
 ['synthetic-control-17-18',{label:'Seeded control book',load:()=>loadFixedShockFixture(false)}],
 ['synthetic-shock-17-18-7500-8',{label:'Seeded liquidity shock',load:()=>loadFixedShockFixture(true)}]
]);

export function listMboFixtures() {
 return [...fixtures.entries()].map(([id,{label}])=>({id,label,source:'synthetic'}));
}

export async function loadMboFixture(id) {
 const fixture = fixtures.get(id);
 if (!fixture) return null;
 const dataset = await fixture.load();
 if (dataset.manifest.datasetId !== id) throw new Error('Bundled dataset identity mismatch');
 return dataset;
}
