import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createDataProvenance, LIMITATIONS, PROVIDERS, REVISION_KINDS} from '../lib/data-provenance.mjs';

const testStorage = '.local-data/test-provenance';

test('recordFirstPublication creates provenance record with first publication timestamp', async () => {
  const prov = createDataProvenance({storagePath: testStorage, now: () => new Date('2026-11-13T12:00:00Z')});
  const record = await prov.recordFirstPublication('T10Y3M', 'FRED', {
    publishedAt: '2026-11-10T13:30:00Z',
    observationDate: '2026-11-10',
    value: -0.25,
    vintage: '2026-11-10'
  });
  assert.equal(record.seriesId, 'T10Y3M');
  assert.equal(record.provider, 'FRED');
  assert.equal(record.firstPublication.publishedAt, '2026-11-10T13:30:00Z');
  assert.equal(record.firstPublication.observationDate, '2026-11-10');
  assert.equal(record.firstPublication.value, -0.25);
  assert.equal(record.revisions.length, 1);
  assert.equal(record.entitlement, 'public_api_key');
});

test('getProvenance retrieves stored record', async () => {
  const prov = createDataProvenance({storagePath: testStorage, now: () => new Date('2026-11-13T12:00:00Z')});
  const record = await prov.getProvenance('T10Y3M', 'FRED');
  assert(record);
  assert.equal(record.firstPublication.publishedAt, '2026-11-10T13:30:00Z');
  assert.equal(record.revisions.length, 1);
});

test('recordCorrection adds revision with kind and previous value', async () => {
  const prov = createDataProvenance({storagePath: testStorage, now: () => new Date('2026-11-14T12:00:00Z')});
  const record = await prov.recordCorrection('T10Y3M', 'FRED', {
    kind: 'correction',
    publishedAt: '2026-11-14T13:30:00Z',
    observationDate: '2026-11-10',
    value: -0.20,
    previousValue: -0.25,
    reason: 'Revised seasonal adjustment'
  });
  assert.equal(record.revisions.length, 2);
  const correction = record.revisions[1];
  assert.equal(correction.kind, 'correction');
  assert.equal(correction.previousValue, -0.25);
  assert.equal(correction.reason, 'Revised seasonal adjustment');
});

test('replay engine enforces publication-time cutoff', async () => {
  const prov = createDataProvenance({storagePath: testStorage, now: () => new Date('2026-11-15T12:00:00Z')});
  const engine = prov.createReplayEngine(prov);
  const vintage = await engine.getVintage('T10Y3M', 'FRED', '2026-11-12');
  assert.equal(vintage.value, -0.25);
  assert.equal(vintage.publishedAt, '2026-11-10T13:30:00Z');
  assert(vintage.limitation.includes('publication-time cutoff'));
});

test('replay engine excludes revised values after asOf date', async () => {
  const prov = createDataProvenance({storagePath: testStorage, now: () => new Date('2026-11-15T12:00:00Z')});
  const engine = prov.createReplayEngine(prov);
  const vintage = await engine.getVintage('T10Y3M', 'FRED', '2026-11-11');
  assert.equal(vintage.value, -0.25);
  assert.notEqual(vintage.value, -0.20);
});

test('replay engine returns all eligible revisions for series vintage', async () => {
  const prov = createDataProvenance({storagePath: testStorage, now: () => new Date('2026-11-15T12:00:00Z')});
  const engine = prov.createReplayEngine(prov);
  const seriesVintage = await engine.getSeriesVintage('T10Y3M', 'FRED', '2026-11-14');
  assert.equal(seriesVintage.length, 2);
  assert.equal(seriesVintage[0].value, -0.25);
  assert.equal(seriesVintage[1].value, -0.20);
  assert.equal(seriesVintage[1].kind, 'correction');
});

test('validation rejects invalid series ID', async () => {
  const prov = createDataProvenance({storagePath: testStorage});
  await assert.rejects(prov.recordFirstPublication('', 'FRED', {publishedAt: '2026-11-10T13:30:00Z', observationDate: '2026-11-10', value: 1}), /Invalid series/);
  await assert.rejects(prov.recordFirstPublication('A'.repeat(65), 'FRED', {publishedAt: '2026-11-10T13:30:00Z', observationDate: '2026-11-10', value: 1}), /Invalid series/);
});

test('validation rejects invalid provider', async () => {
  const prov = createDataProvenance({storagePath: testStorage});
  await assert.rejects(prov.recordFirstPublication('T10Y3M', 'INVALID', {publishedAt: '2026-11-10T13:30:00Z', observationDate: '2026-11-10', value: 1}), /Unsupported provider/);
});

test('validation rejects invalid observation', async () => {
  const prov = createDataProvenance({storagePath: testStorage});
  await assert.rejects(prov.recordFirstPublication('T10Y3M', 'FRED', {publishedAt: 'not-a-date', observationDate: '2026-11-10', value: 1}), /publishedAt/);
  await assert.rejects(prov.recordFirstPublication('T10Y3M', 'FRED', {publishedAt: '2026-11-10T13:30:00Z', observationDate: 'not-a-date', value: 1}), /observationDate/);
});

test('validation rejects invalid correction kind', async () => {
  const prov = createDataProvenance({storagePath: testStorage});
  await assert.rejects(prov.recordCorrection('T10Y3M', 'FRED', {kind: 'invalid', publishedAt: '2026-11-14T13:30:00Z', observationDate: '2026-11-10', value: 1}), /Correction must include kind/);
});

test('replay engine rejects future asOf date', async () => {
  const prov = createDataProvenance({storagePath: testStorage, now: () => new Date('2026-11-13T12:00:00Z')});
  const engine = prov.createReplayEngine(prov);
  await assert.rejects(engine.getVintage('T10Y3M', 'FRED', '2026-11-14'), /asOf must be ISO date/);
});

test('replay engine rejects unknown series', async () => {
  const prov = createDataProvenance({storagePath: testStorage, now: () => new Date('2026-11-13T12:00:00Z')});
  const engine = prov.createReplayEngine(prov);
  await assert.rejects(engine.getVintage('UNKNOWN', 'FRED', '2026-11-10'), /No provenance record/);
});

test('PROVIDERS registry contains all required sources', () => {
  assert(PROVIDERS.FRED);
  assert(PROVIDERS.ALFRED);
  assert(PROVIDERS.SEC);
  assert(PROVIDERS.NOAA);
  assert(PROVIDERS.EIA);
  assert(PROVIDERS.USDA);
  assert(PROVIDERS.COMTRADE);
  assert(PROVIDERS.FAA);
  assert(PROVIDERS.EPA);
  assert(PROVIDERS.GDELT);
  assert(PROVIDERS.EODHD);
  assert.equal(PROVIDERS.FRED.entitlement, 'public_api_key');
  assert.equal(PROVIDERS.EODHD.entitlement, 'licensed');
  assert(PROVIDERS.FRED.supportsVintage);
  assert(!PROVIDERS.SEC.supportsVintage);
});

test('REVISION_KINDS contains expected types', () => {
  assert(REVISION_KINDS.includes('correction'));
  assert(REVISION_KINDS.includes('revision'));
  assert(REVISION_KINDS.includes('restatement'));
  assert(REVISION_KINDS.includes('methodology_change'));
  assert(REVISION_KINDS.includes('backfill'));
  assert(REVISION_KINDS.includes('deletion'));
});

test('limitations include required disclaimers', () => {
  assert(LIMITATIONS.some(l => /first-publication tracking begins at local capture/i.test(l)));
  assert(LIMITATIONS.some(l => /revision histories may be incomplete/i.test(l)));
  assert(LIMITATIONS.some(l => /entitlement metadata reflects known access tiers/i.test(l)));
  assert(LIMITATIONS.some(l => /replay engine enforces publication-time cutoffs/i.test(l)));
  assert(LIMITATIONS.some(l => /vintage support varies by provider/i.test(l)));
});

test('different providers have separate storage', async () => {
  const prov = createDataProvenance({storagePath: testStorage, now: () => new Date('2026-11-16T12:00:00Z')});
  await prov.recordFirstPublication('BAMLH0A0HYM2', 'FRED', {publishedAt: '2026-11-16T13:30:00Z', observationDate: '2026-11-16', value: 6.5});
  await prov.recordFirstPublication('NFCI', 'ALFRED', {publishedAt: '2026-11-16T13:30:00Z', observationDate: '2026-11-16', value: 0.2});
  const fredRecord = await prov.getProvenance('BAMLH0A0HYM2', 'FRED');
  const alfredRecord = await prov.getProvenance('NFCI', 'ALFRED');
  assert.equal(fredRecord.provider, 'FRED');
  assert.equal(alfredRecord.provider, 'ALFRED');
  assert.notEqual(fredRecord.firstPublication.value, alfredRecord.firstPublication.value);
});