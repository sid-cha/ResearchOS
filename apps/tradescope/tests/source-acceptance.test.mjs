import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createSourceAcceptance, LIMITATIONS, SOURCE_REGISTRY, ACCEPTANCE_CRITERIA} from '../lib/source-acceptance.mjs';

const testStorage = '.local-data/test-source-acceptance';
const testEnv = {
  APCA_API_KEY_ID: 'test-key',
  APCA_API_SECRET_KEY: 'test-secret',
  FRED_API_KEY: 'a'.repeat(32),
  EIA_API_KEY: 'e'.repeat(32),
  USDA_FAS_API_KEY: 'u'.repeat(32),
  COMTRADE_API_KEY: 'c'.repeat(32),
  SEC_USER_AGENT: 'TestApp test@example.com',
  EODHD_API_TOKEN: 'test-token'
};

test('SOURCE_REGISTRY contains all 11 required sources', () => {
  const required = ['alpaca', 'fred', 'alfred', 'eia', 'usda', 'comtrade', 'faa', 'sec', 'epa', 'noaa', 'gdelt', 'eodhd'];
  for (const id of required) {
    assert(SOURCE_REGISTRY[id], `Missing source: ${id}`);
    assert.equal(SOURCE_REGISTRY[id].id, id);
    assert(SOURCE_REGISTRY[id].label);
    assert(SOURCE_REGISTRY[id].category);
    assert(SOURCE_REGISTRY[id].endpoints.length > 0);
    assert(SOURCE_REGISTRY[id].schema);
    assert(SOURCE_REGISTRY[id].quotas);
    assert(SOURCE_REGISTRY[id].terms);
    assert(SOURCE_REGISTRY[id].retention);
    assert(SOURCE_REGISTRY[id].redistribution);
    assert(SOURCE_REGISTRY[id].errorStates);
    assert(SOURCE_REGISTRY[id].auth);
    assert(SOURCE_REGISTRY[id].testEvidence);
  }
});

test('getSourceConfig returns copy with all fields', () => {
  const acceptance = createSourceAcceptance({storagePath: testStorage, env: testEnv});
  const config = acceptance.getSourceConfig('alpaca');
  assert.equal(config.id, 'alpaca');
  assert.equal(config.label, 'Alpaca Markets');
  assert.equal(config.category, 'market_data');
  assert(config.endpoints.includes('news'));
  assert(config.endpoints.includes('bars'));
  assert(config.schema.news);
  assert(config.quotas.requestsPerMinute === 200);
  assert(config.terms.includes('alpaca.markets'));
  assert(config.redistribution.includes('Not permitted'));
  assert(config.errorStates[429] === 'rate_limited');
  assert(config.auth.type === 'header');
  assert(config.auth.keys.includes('APCA_API_KEY_ID'));
});

test('validateCredentials returns valid for configured sources', () => {
  const acceptance = createSourceAcceptance({storagePath: testStorage, env: testEnv});
  const result = acceptance.validateCredentials('alpaca');
  assert.equal(result.valid, true);
  assert(!result.missing);
});

test('validateCredentials returns invalid for missing credentials', () => {
  const acceptance = createSourceAcceptance({storagePath: testStorage, env: {}});
  const result = acceptance.validateCredentials('alpaca');
  assert.equal(result.valid, false);
  assert.equal(result.missing, 'APCA_API_KEY_ID');
});

test('validateCredentials works for keyless sources', () => {
  const acceptance = createSourceAcceptance({storagePath: testStorage, env: {}});
  const result = acceptance.validateCredentials('faa');
  assert.equal(result.valid, true);
});

test('runAcceptanceTest executes test implementation and records evidence', async () => {
  const acceptance = createSourceAcceptance({storagePath: testStorage, env: testEnv, now: () => new Date('2026-11-13T12:00:00Z')});
  const testImpl = async (source, env) => ({
    schema_validation: {passed: true, details: 'Schema matches expected'},
    quota_compliance: {passed: true, details: 'Within limits'},
    error_handling: {passed: true, details: 'Errors handled'},
    authentication: {passed: true, details: 'Auth works'},
    rate_limit_behavior: {passed: true, details: 'Respects limits'},
    data_freshness: {passed: true, details: 'Data is fresh'},
    retention_verification: {passed: true, details: 'Retention verified'},
    redistribution_compliance: {passed: true, details: 'Compliant'}
  });
  const result = await acceptance.runAcceptanceTest('alpaca', testImpl);
  assert(result.testId);
  assert.equal(result.timestamp, '2026-11-13T12:00:00.000Z');
  assert.equal(result.criteria.length, 8);
  assert.equal(result.passed, 8);
  assert.equal(result.failed, 0);
  assert.equal(result.overall, 'passed');
});

test('runAcceptanceTest records failed criteria', async () => {
  const acceptance = createSourceAcceptance({storagePath: testStorage, env: testEnv, now: () => new Date('2026-11-13T12:00:00Z')});
  const testImpl = async () => ({
    schema_validation: {passed: false, details: 'Schema mismatch'},
    quota_compliance: {passed: true, details: 'OK'}
  });
  const result = await acceptance.runAcceptanceTest('fred', testImpl);
  assert.equal(result.passed, 1);
  assert.equal(result.failed, 7);
  assert.equal(result.overall, 'failed');
});

test('runAcceptanceTest handles test implementation errors', async () => {
  const acceptance = createSourceAcceptance({storagePath: testStorage, env: testEnv, now: () => new Date('2026-11-13T12:00:00Z')});
  const testImpl = async () => { throw new Error('Test failed'); };
  const result = await acceptance.runAcceptanceTest('eia', testImpl);
  assert.equal(result.overall, 'error');
  assert(result.errors.length > 0);
});

test('runAcceptanceTest rejects unconfigured source', async () => {
  const acceptance = createSourceAcceptance({storagePath: testStorage, env: {}});
  const testImpl = async () => ({});
  await assert.rejects(acceptance.runAcceptanceTest('alpaca', testImpl), /Missing credentials/);
});

test('getAcceptanceReport returns source config and evidence', async () => {
  const acceptance = createSourceAcceptance({storagePath: testStorage, env: testEnv, now: () => new Date('2026-11-13T12:00:00Z')});
  const report = await acceptance.getAcceptanceReport('alpaca');
  assert(report.source);
  assert(report.evidence);
  assert(report.criteria);
  assert(report.generatedAt);
  assert.equal(report.source.id, 'alpaca');
});

test('listSources returns all sources with status', async () => {
  const acceptance = createSourceAcceptance({storagePath: testStorage, env: testEnv});
  const sources = await acceptance.listSources();
  assert.equal(sources.length, 12);
  const alpaca = sources.find(s => s.id === 'alpaca');
  assert.equal(alpaca.configured, true);
  assert.equal(alpaca.testStatus, 'untested');
  const faa = sources.find(s => s.id === 'faa');
  assert.equal(faa.configured, true);
});

test('getKeyNames returns auth keys for source', () => {
  const acceptance = createSourceAcceptance({storagePath: testStorage, env: testEnv});
  const keys = acceptance.getKeyNames('alpaca');
  assert(keys.includes('APCA_API_KEY_ID'));
  assert(keys.includes('APCA_API_SECRET_KEY'));
  const fredKeys = acceptance.getKeyNames('fred');
  assert(fredKeys.includes('FRED_API_KEY'));
  const faaKeys = acceptance.getKeyNames('faa');
  assert.equal(faaKeys.length, 0);
});

test('ACCEPTANCE_CRITERIA contains all 8 criteria', () => {
  assert.equal(ACCEPTANCE_CRITERIA.length, 8);
  assert(ACCEPTANCE_CRITERIA.includes('schema_validation'));
  assert(ACCEPTANCE_CRITERIA.includes('quota_compliance'));
  assert(ACCEPTANCE_CRITERIA.includes('error_handling'));
  assert(ACCEPTANCE_CRITERIA.includes('authentication'));
  assert(ACCEPTANCE_CRITERIA.includes('rate_limit_behavior'));
  assert(ACCEPTANCE_CRITERIA.includes('data_freshness'));
  assert(ACCEPTANCE_CRITERIA.includes('retention_verification'));
  assert(ACCEPTANCE_CRITERIA.includes('redistribution_compliance'));
});

test('limitations include required disclaimers', () => {
  assert(LIMITATIONS.some(l => /known configuration at implementation time/i.test(l)));
  assert(LIMITATIONS.some(l => /quota limits are documented maximums/i.test(l)));
  assert(LIMITATIONS.some(l => /test evidence is point-in-time/i.test(l)));
  assert(LIMITATIONS.some(l => /keys are never stored/i.test(l)));
  assert(LIMITATIONS.some(l => /redistribution rights are summarized/i.test(l)));
  assert(LIMITATIONS.some(l => /schema validation covers known fields/i.test(l)));
});

test('source configs have correct quota structures', () => {
  for (const [id, source] of Object.entries(SOURCE_REGISTRY)) {
    assert(source.quotas);
    assert(typeof source.quotas.requestsPerMinute === 'number' || typeof source.quotas.requestsPerSecond === 'number');
    assert(source.quotas.concurrent >= 1);
  }
});

test('source configs have correct error state mappings', () => {
  for (const [id, source] of Object.entries(SOURCE_REGISTRY)) {
    assert(source.errorStates);
    assert(source.errorStates[429] === 'rate_limited' || source.errorStates[429] === 'rate_limited');
    assert(source.errorStates[500] || source.errorStates[503]);
  }
});

test('source configs have correct auth types', () => {
  assert.equal(SOURCE_REGISTRY.alpaca.auth.type, 'header');
  assert.equal(SOURCE_REGISTRY.fred.auth.type, 'query');
  assert.equal(SOURCE_REGISTRY.faa.auth.type, 'none');
  assert.equal(SOURCE_REGISTRY.sec.auth.type, 'header');
  assert.equal(SOURCE_REGISTRY.eodhd.auth.type, 'query');
});