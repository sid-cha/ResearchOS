import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceGroups} from '../services/workspaces.ts';
import {access} from 'node:fs/promises';
test('seven distinct workspace groups preserve native and first-party legacy routes',async()=>{
 assert.deepEqual(workspaceGroups.map(x=>x.id),['markets','intelligence','research','investigations','quant','portfolio','operations']);
 const links=workspaceGroups.flatMap(x=>x.links);
 assert.equal(new Set(links.map(x=>x.path)).size,links.length);
 for(const link of links){
  assert(link.path.startsWith('/')&&!link.path.startsWith('//'));
  const path=link.path.split('#')[0];
  await access(new URL(link.workstation?'../../tradescope'+(path==='/'?'/index.html':path):'../app'+(path.startsWith('/company/')?'/company/[ticker]':path)+'/page.tsx',import.meta.url));
 }
});
