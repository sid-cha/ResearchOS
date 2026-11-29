/**
 * DATA-001: Historical first-publication provenance
 * Authoritative first-issue/first-available, source correction, provider entitlement metadata for FRED/ALFRED, SEC, NOAA
 * Revised 2026 values cannot enter 2020 replay
 */
'use strict';

const err = (message, status = 400) => Object.assign(new Error(message), { status });
const isoInstant = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value) && !Number.isNaN(Date.parse(value));
const isoDay = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const copy = (value) => structuredClone(value);

const PROVIDERS = Object.freeze({
  FRED: { name: 'FRED', vintageApi: 'ALFRED', supportsVintage: true, entitlement: 'public_api_key' },
  ALFRED: { name: 'ALFRED', vintageApi: 'ALFRED', supportsVintage: true, entitlement: 'public_api_key' },
  SEC: { name: 'SEC EDGAR', vintageApi: 'SEC_EDGAR', supportsVintage: false, entitlement: 'user_agent' },
  NOAA: { name: 'NOAA', vintageApi: 'NOAA_ARCHIVE', supportsVintage: true, entitlement: 'public' },
  EIA: { name: 'EIA', vintageApi: 'EIA_V2', supportsVintage: false, entitlement: 'api_key' },
  USDA: { name: 'USDA FAS', vintageApi: 'USDA_FAS', supportsVintage: false, entitlement: 'api_key' },
  COMTRADE: { name: 'UN Comtrade', vintageApi: 'COMTRADE', supportsVintage: true, entitlement: 'subscription' },
  FAA: { name: 'FAA NAS', vintageApi: 'FAA_NAS', supportsVintage: false, entitlement: 'public' },
  EPA: { name: 'EPA', vintageApi: 'EPA_FRS', supportsVintage: false, entitlement: 'public' },
  GDELT: { name: 'GDELT', vintageApi: 'GDELT', supportsVintage: false, entitlement: 'public' },
  EODHD: { name: 'EODHD', vintageApi: 'EODHD_HISTORICAL', supportsVintage: true, entitlement: 'licensed' }
});

const REVISION_KINDS = Object.freeze(['correction', 'revision', 'restatement', 'methodology_change', 'backfill', 'deletion']);

function validateSeriesId(seriesId) {
  if (!seriesId || typeof seriesId !== 'string' || seriesId.length > 64) {
    throw err('Invalid series identifier');
  }
  return seriesId;
}

function validateProvider(provider) {
  const upper = provider.toUpperCase();
  if (!PROVIDERS[upper]) throw err(`Unsupported provider: ${provider}`);
  return upper;
}

export function createDataProvenance({ storagePath = '.local-data/provenance', now = () => new Date() } = {}) {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const crypto = require('node:crypto');

  async function ensureStorage() {
    await fs.mkdir(storagePath, { recursive: true });
  }

  function seriesFile(seriesId, provider) {
    const hash = crypto.createHash('sha256').update(`${provider}:${seriesId}`).digest('hex').slice(0, 16);
    return path.join(storagePath, `${provider.toLowerCase()}_${hash}.json`);
  }

  async function recordFirstPublication(seriesId, provider, observation) {
    validateSeriesId(seriesId);
    validateProvider(provider);
    if (!observation || !isoInstant(observation.publishedAt) || !isoDay(observation.observationDate)) {
      throw err('Observation must include publishedAt (ISO instant) and observationDate (ISO day)');
    }
    await ensureStorage();
    const file = seriesFile(seriesId, provider);
    let record = { seriesId, provider, firstPublication: null, revisions: [], entitlement: PROVIDERS[provider].entitlement };
    try {
      const data = await fs.readFile(file, 'utf8');
      record = JSON.parse(data);
    } catch (e) {
      if (e.code !== 'ENOENT') throw err('Failed to read provenance record', 500);
    }
    if (!record.firstPublication || Date.parse(observation.publishedAt) < Date.parse(record.firstPublication.publishedAt)) {
      record.firstPublication = {
        publishedAt: observation.publishedAt,
        observationDate: observation.observationDate,
        value: observation.value,
        vintage: observation.vintage || null,
        capturedAt: now().toISOString()
      };
    }
    record.revisions.push({
      revisionId: crypto.randomUUID(),
      publishedAt: observation.publishedAt,
      observationDate: observation.observationDate,
      value: observation.value,
      vintage: observation.vintage || null,
      kind: observation.revisionKind || 'revision',
      capturedAt: now().toISOString()
    });
    await fs.writeFile(file, JSON.stringify(record, null, 2), 'utf8');
    return copy(record);
  }

  async function getProvenance(seriesId, provider) {
    validateSeriesId(seriesId);
    validateProvider(provider);
    const file = seriesFile(seriesId, provider);
    try {
      const data = await fs.readFile(file, 'utf8');
      return copy(JSON.parse(data));
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw err('Failed to read provenance record', 500);
    }
  }

  async function recordCorrection(seriesId, provider, correction) {
    validateSeriesId(seriesId);
    validateProvider(provider);
    if (!correction || !REVISION_KINDS.includes(correction.kind) || !isoInstant(correction.publishedAt) || !isoDay(correction.observationDate)) {
      throw err('Correction must include kind, publishedAt, and observationDate');
    }
    const record = await getProvenance(seriesId, provider);
    if (!record) throw err('Series provenance not found', 404);
    record.revisions.push({
      revisionId: crypto.randomUUID(),
      publishedAt: correction.publishedAt,
      observationDate: correction.observationDate,
      value: correction.value,
      vintage: correction.vintage || null,
      kind: correction.kind,
      previousValue: correction.previousValue,
      reason: correction.reason,
      capturedAt: now().toISOString()
    });
    const file = seriesFile(seriesId, provider);
    await fs.writeFile(file, JSON.stringify(record, null, 2), 'utf8');
    return copy(record);
  }

  function createReplayEngine(provenanceStore) {
    return {
      async getVintage(seriesId, provider, asOf) {
        validateSeriesId(seriesId);
        validateProvider(provider);
        if (!isoDay(asOf)) throw err('asOf must be ISO date (YYYY-MM-DD)');
        const record = await provenanceStore.getProvenance(seriesId, provider);
        if (!record) throw err('No provenance record for series', 404);
        const eligible = record.revisions.filter(r => Date.parse(r.publishedAt) <= Date.parse(asOf + 'T23:59:59Z'));
        if (!eligible.length) throw err('No observations published on or before asOf date', 404);
        const latest = eligible.reduce((a, b) => Date.parse(a.publishedAt) > Date.parse(b.publishedAt) ? a : b);
        return {
          seriesId,
          provider,
          asOf,
          value: latest.value,
          observationDate: latest.observationDate,
          publishedAt: latest.publishedAt,
          vintage: latest.vintage,
          revisionKind: latest.kind,
          firstPublication: record.firstPublication,
          limitation: 'Replay uses publication-time cutoff; revised values after asOf are excluded.'
        };
      },
      async getSeriesVintage(seriesId, provider, asOf) {
        const record = await provenanceStore.getProvenance(seriesId, provider);
        if (!record) throw err('No provenance record for series', 404);
        const eligible = record.revisions.filter(r => Date.parse(r.publishedAt) <= Date.parse(asOf + 'T23:59:59Z'));
        return eligible.map(r => ({
          publishedAt: r.publishedAt,
          observationDate: r.observationDate,
          value: r.value,
          vintage: r.vintage,
          kind: r.kind
        }));
      }
    };
  }

  return {
    recordFirstPublication,
    getProvenance,
    recordCorrection,
    createReplayEngine,
    PROVIDERS,
    REVISION_KINDS
  };
}

export {PROVIDERS, REVISION_KINDS};

export const LIMITATIONS = Object.freeze([
  'First-publication tracking begins at local capture time; true provider first-publication may be earlier.',
  'Provider revision histories may be incomplete; not all corrections are published via API.',
  'Entitlement metadata reflects known access tiers; actual license terms govern redistribution.',
  'Replay engine enforces publication-time cutoffs using captured timestamps, not provider clocks.',
  'Vintage support varies by provider; not all series support point-in-time queries.',
  'This system records provenance for research reproducibility; it does not validate data accuracy.'
]);