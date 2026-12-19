import test from 'node:test';
import assert from 'node:assert/strict';
import {hostedBoundary} from '../lib/hosted-boundary.mjs';
test('externally bound service fails closed and only allows authenticated private routes and health',()=>{
 for(const p of ['/api/cases','/api/research/screens','/api/v1/local/portfolio/journal','/api/provider-control/probe','/api/stream','/'])assert.equal(hostedBoundary('0.0.0.0',p),'deny');
 assert.equal(hostedBoundary('0.0.0.0','/api/private-research/investigations'),'private');
 assert.equal(hostedBoundary('0.0.0.0','/api/health'),'health');
 assert.equal(hostedBoundary('127.0.0.1','/api/cases'),'local');
});
