/**
 * DATA-002: Live source acceptance and licenses
 * For Alpaca, FRED, EIA, USDA, UN Comtrade, FAA, SEC, EPA, NOAA, GDELT, EODHD:
 * current schema, quotas, terms, retention, allowed redistribution, error states, timestamps
 * Source-by-source recorded test evidence; keys remain server-only
 */
'use strict';

const err = (message, status = 400) => Object.assign(new Error(message), { status });
const isoInstant = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value) && !Number.isNaN(Date.parse(value));
const copy = (value) => structuredClone(value);

const SOURCE_REGISTRY = Object.freeze({
  alpaca: {
    id: 'alpaca',
    label: 'Alpaca Markets',
    category: 'market_data',
    endpoints: ['news', 'bars', 'trades', 'quotes', 'snapshots'],
    schema: {
      news: { required: ['symbol', 'headline', 'url', 'published_at'], types: 'object' },
      bars: { required: ['t', 'o', 'h', 'l', 'c', 'v'], types: 'object' }
    },
    quotas: { requestsPerMinute: 200, requestsPerDay: 10000, concurrent: 1 },
    terms: 'https://alpaca.markets/docs/api-documentation/api-v2/market-data/',
    retention: '7 years for bars, 30 days for news',
    redistribution: 'Not permitted without explicit license',
    errorStates: { 401: 'invalid_credentials', 429: 'rate_limited', 500: 'upstream_error', 503: 'maintenance' },
    auth: { type: 'header', keys: ['APCA_API_KEY_ID', 'APCA_API_SECRET_KEY'] },
    testEvidence: { lastTested: null, status: 'untested', schemaValid: null, quotaObserved: null, errors: [] }
  },
  fred: {
    id: 'fred',
    label: 'FRED (St. Louis Fed)',
    category: 'macroeconomics',
    endpoints: ['series', 'observations', 'vintage', 'categories', 'releases'],
    schema: {
      observations: { required: ['date', 'value', 'realtime_start', 'realtime_end'], types: 'object' }
    },
    quotas: { requestsPerMinute: 120, requestsPerDay: 10000, concurrent: 1 },
    terms: 'https://fred.stlouisfed.org/docs/api/fred/',
    retention: 'Indefinite for vintage data',
    redistribution: 'Permitted with attribution per FRED terms',
    errorStates: { 400: 'bad_request', 401: 'invalid_key', 429: 'rate_limited', 500: 'server_error' },
    auth: { type: 'query', keys: ['FRED_API_KEY'] },
    testEvidence: { lastTested: null, status: 'untested', schemaValid: null, quotaObserved: null, errors: [] }
  },
  alfred: {
    id: 'alfred',
    label: 'ALFRED (Archival FRED)',
    category: 'macroeconomics',
    endpoints: ['vintage_dates', 'observations'],
    schema: {
      observations: { required: ['date', 'value', 'realtime_start', 'realtime_end'], types: 'object' }
    },
    quotas: { requestsPerMinute: 120, requestsPerDay: 10000, concurrent: 1 },
    terms: 'https://fred.stlouisfed.org/docs/api/alfred/',
    retention: 'Full revision history',
    redistribution: 'Permitted with attribution per FRED terms',
    errorStates: { 400: 'bad_request', 401: 'invalid_key', 429: 'rate_limited', 500: 'server_error' },
    auth: { type: 'query', keys: ['FRED_API_KEY'] },
    testEvidence: { lastTested: null, status: 'untested', schemaValid: null, quotaObserved: null, errors: [] }
  },
  eia: {
    id: 'eia',
    label: 'EIA (Energy Information Administration)',
    category: 'commodity',
    endpoints: ['series', 'category', 'updates'],
    schema: {
      series: { required: ['series_id', 'name', 'units', 'f', 'updated', 'data'], types: 'object' }
    },
    quotas: { requestsPerMinute: 60, requestsPerDay: 5000, concurrent: 1 },
    terms: 'https://www.eia.gov/opendata/',
    retention: 'Varies by series',
    redistribution: 'Public domain (US government)',
    errorStates: { 400: 'bad_request', 403: 'forbidden', 429: 'rate_limited', 500: 'server_error' },
    auth: { type: 'query', keys: ['EIA_API_KEY'] },
    testEvidence: { lastTested: null, status: 'untested', schemaValid: null, quotaObserved: null, errors: [] }
  },
  usda: {
    id: 'usda',
    label: 'USDA FAS (Foreign Agricultural Service)',
    category: 'commodity',
    endpoints: ['psd', 'commodity', 'country'],
    schema: {
      psd: { required: ['commodity_code', 'country_code', 'year', 'attribute_id', 'value'], types: 'object' }
    },
    quotas: { requestsPerMinute: 30, requestsPerDay: 1000, concurrent: 1 },
    terms: 'https://apps.fas.usda.gov/psdonline/',
    retention: 'Annual marketing year data',
    redistribution: 'Public domain (US government)',
    errorStates: { 400: 'bad_request', 401: 'unauthorized', 429: 'rate_limited', 500: 'server_error' },
    auth: { type: 'header', keys: ['USDA_FAS_API_KEY'] },
    testEvidence: { lastTested: null, status: 'untested', schemaValid: null, quotaObserved: null, errors: [] }
  },
  comtrade: {
    id: 'comtrade',
    label: 'UN Comtrade',
    category: 'trade',
    endpoints: ['preview', 'bulk', 'reference'],
    schema: {
      preview: { required: ['reporter', 'partner', 'period', 'cmd_code', 'flow_code', 'value'], types: 'object' }
    },
    quotas: { requestsPerMinute: 10, requestsPerDay: 100, concurrent: 1 },
    terms: 'https://comtrade.un.org/data/doc/api/',
    retention: 'Annual data with revisions',
    redistribution: 'Requires UN Comtrade license for bulk',
    errorStates: { 400: 'bad_request', 401: 'unauthorized', 429: 'rate_limited', 500: 'server_error', 503: 'maintenance' },
    auth: { type: 'query', keys: ['COMTRADE_API_KEY'] },
    testEvidence: { lastTested: null, status: 'untested', schemaValid: null, quotaObserved: null, errors: [] }
  },
  faa: {
    id: 'faa',
    label: 'FAA NAS Status',
    category: 'transportation',
    endpoints: ['nas_status', 'airport_status', 'delay_info'],
    schema: {
      nas_status: { required: ['timestamp', 'status', 'facilities'], types: 'object' }
    },
    quotas: { requestsPerMinute: 60, requestsPerDay: 10000, concurrent: 1 },
    terms: 'https://nasstatus.faa.gov/',
    retention: 'Real-time operational data',
    redistribution: 'Public domain (US government)',
    errorStates: { 404: 'not_found', 500: 'server_error', 503: 'unavailable' },
    auth: { type: 'none', keys: [] },
    testEvidence: { lastTested: null, status: 'untested', schemaValid: null, quotaObserved: null, errors: [] }
  },
  sec: {
    id: 'sec',
    label: 'SEC EDGAR',
    category: 'financials',
    endpoints: ['company_facts', 'submissions', 'tickers'],
    schema: {
      company_facts: { required: ['cik', 'entity_name', 'facts'], types: 'object' }
    },
    quotas: { requestsPerSecond: 10, requestsPerMinute: 100, concurrent: 1 },
    terms: 'https://www.sec.gov/edgar/sec-api-documentation',
    retention: 'Full filing history',
    redistribution: 'Public domain (US government), rate limits apply',
    errorStates: { 400: 'bad_request', 403: 'forbidden', 404: 'not_found', 429: 'rate_limited', 500: 'server_error' },
    auth: { type: 'header', keys: ['SEC_USER_AGENT'] },
    testEvidence: { lastTested: null, status: 'untested', schemaValid: null, quotaObserved: null, errors: [] }
  },
  epa: {
    id: 'epa',
    label: 'EPA FRS (Facility Registry Service)',
    category: 'environmental',
    endpoints: ['facilities', 'programs', 'interests'],
    schema: {
      facilities: { required: ['registry_id', 'primary_name', 'location_address', 'geographic_coordinates'], types: 'object' }
    },
    quotas: { requestsPerMinute: 60, requestsPerDay: 10000, concurrent: 1 },
    terms: 'https://www.epa.gov/frs/',
    retention: 'Continuously updated',
    redistribution: 'Public domain (US government)',
    errorStates: { 400: 'bad_request', 404: 'not_found', 500: 'server_error' },
    auth: { type: 'none', keys: [] },
    testEvidence: { lastTested: null, status: 'untested', schemaValid: null, quotaObserved: null, errors: [] }
  },
  noaa: {
    id: 'noaa',
    label: 'NOAA (National Oceanic and Atmospheric Administration)',
    category: 'climate',
    endpoints: ['cpc_enso', 'ncei', 'storm_events', 'climate_normals'],
    schema: {
      cpc_enso: { required: ['date', 'discussion', 'status'], types: 'object' }
    },
    quotas: { requestsPerMinute: 60, requestsPerDay: 10000, concurrent: 1 },
    terms: 'https://www.noaa.gov/',
    retention: 'Indefinite for climate records',
    redistribution: 'Public domain (US government)',
    errorStates: { 400: 'bad_request', 404: 'not_found', 500: 'server_error', 503: 'unavailable' },
    auth: { type: 'none', keys: [] },
    testEvidence: { lastTested: null, status: 'untested', schemaValid: null, quotaObserved: null, errors: [] }
  },
  gdelt: {
    id: 'gdelt',
    label: 'GDELT (Global Database of Events, Language, and Tone)',
    category: 'events',
    endpoints: ['doc_api', 'gkg_api', 'events_api'],
    schema: {
      doc_api: { required: ['url', 'title', 'seendate', 'sourceurl'], types: 'object' }
    },
    quotas: { requestsPerMinute: 30, requestsPerDay: 1000, concurrent: 1 },
    terms: 'https://blog.gdeltproject.org/gdelt-2-0-api-debuts/',
    retention: 'Rolling 30-day window for free tier',
    redistribution: 'Attribution required, commercial use restricted',
    errorStates: { 400: 'bad_request', 429: 'rate_limited', 500: 'server_error', 503: 'maintenance' },
    auth: { type: 'none', keys: [] },
    testEvidence: { lastTested: null, status: 'untested', schemaValid: null, quotaObserved: null, errors: [] }
  },
  eodhd: {
    id: 'eodhd',
    label: 'EODHD (End of Day Historical Data)',
    category: 'market_data',
    endpoints: ['eod', 'intraday', 'fundamentals', 'splits', 'dividends'],
    schema: {
      eod: { required: ['date', 'open', 'high', 'low', 'close', 'adjusted_close', 'volume'], types: 'object' }
    },
    quotas: { requestsPerMinute: 60, requestsPerDay: 1000, concurrent: 1 },
    terms: 'https://eodhd.com/financial-apis/',
    retention: '20+ years historical',
    redistribution: 'Licensed only; internal research use per agreement',
    errorStates: { 400: 'bad_request', 401: 'invalid_token', 403: 'entitlement', 429: 'rate_limited', 500: 'server_error' },
    auth: { type: 'query', keys: ['EODHD_API_TOKEN'] },
    testEvidence: { lastTested: null, status: 'untested', schemaValid: null, quotaObserved: null, errors: [] }
  }
});

const ACCEPTANCE_CRITERIA = Object.freeze([
  'schema_validation',
  'quota_compliance',
  'error_handling',
  'authentication',
  'rate_limit_behavior',
  'data_freshness',
  'retention_verification',
  'redistribution_compliance'
]);

export function createSourceAcceptance({ storagePath = '.local-data/source-acceptance', now = () => new Date(), env = process.env } = {}) {
  const fs = require('node:fs/promises');
  const path = require('node:path');

  async function ensureStorage() {
    await fs.mkdir(storagePath, { recursive: true });
  }

  function registryFile() {
    return path.join(storagePath, 'registry.json');
  }

  function evidenceFile(sourceId) {
    return path.join(storagePath, `${sourceId}_evidence.json`);
  }

  async function loadRegistry() {
    await ensureStorage();
    try {
      const data = await fs.readFile(registryFile(), 'utf8');
      return JSON.parse(data);
    } catch (e) {
      if (e.code === 'ENOENT') return copy(SOURCE_REGISTRY);
      throw err('Failed to load source registry', 500);
    }
  }

  async function saveRegistry(registry) {
    await ensureStorage();
    await fs.writeFile(registryFile(), JSON.stringify(registry, null, 2), 'utf8');
  }

  async function loadEvidence(sourceId) {
    try {
      const data = await fs.readFile(evidenceFile(sourceId), 'utf8');
      return JSON.parse(data);
    } catch (e) {
      if (e.code === 'ENOENT') return { sourceId, tests: [], lastRun: null, overall: 'untested' };
      throw err('Failed to load test evidence', 500);
    }
  }

  async function saveEvidence(sourceId, evidence) {
    await ensureStorage();
    await fs.writeFile(evidenceFile(sourceId), JSON.stringify(evidence, null, 2), 'utf8');
  }

  function getSourceConfig(sourceId) {
    const source = SOURCE_REGISTRY[sourceId];
    if (!source) throw err(`Unknown source: ${sourceId}`);
    return copy(source);
  }

  function validateCredentials(sourceId) {
    const source = SOURCE_REGISTRY[sourceId];
    if (!source) throw err(`Unknown source: ${sourceId}`);
    for (const key of source.auth.keys) {
      if (!env[key] || !env[key].trim()) {
        return { valid: false, missing: key };
      }
    }
    return { valid: true };
  }

  async function runAcceptanceTest(sourceId, testImpl) {
    const source = getSourceConfig(sourceId);
    const creds = validateCredentials(sourceId);
    if (!creds.valid) {
      throw err(`Missing credentials for ${sourceId}: ${creds.missing}`, 503);
    }
    const evidence = await loadEvidence(sourceId);
    const testResult = {
      testId: require('node:crypto').randomUUID(),
      timestamp: now().toISOString(),
      criteria: [],
      passed: 0,
      failed: 0,
      errors: []
    };
    try {
      const results = await testImpl(source, env);
      for (const criterion of ACCEPTANCE_CRITERIA) {
        const result = results[criterion] || { passed: false, details: 'Not tested' };
        testResult.criteria.push({ criterion, ...result });
        if (result.passed) testResult.passed++; else testResult.failed++;
      }
      testResult.overall = testResult.failed === 0 ? 'passed' : 'failed';
    } catch (error) {
      testResult.overall = 'error';
      testResult.errors.push({ message: error.message, stack: error.stack });
    }
    evidence.tests.push(testResult);
    evidence.lastRun = now().toISOString();
    evidence.overall = testResult.overall;
    await saveEvidence(sourceId, evidence);
    const registry = await loadRegistry();
    registry[sourceId].testEvidence = {
      lastTested: testResult.timestamp,
      status: testResult.overall,
      schemaValid: testResult.criteria.find(c => c.criterion === 'schema_validation')?.passed || null,
      quotaObserved: testResult.criteria.find(c => c.criterion === 'quota_compliance')?.details || null,
      errors: testResult.errors.map(e => e.message)
    };
    await saveRegistry(registry);
    return copy(testResult);
  }

  async function getAcceptanceReport(sourceId) {
    const source = getSourceConfig(sourceId);
    const evidence = await loadEvidence(sourceId);
    return {
      source: copy(source),
      evidence: copy(evidence),
      criteria: ACCEPTANCE_CRITERIA,
      generatedAt: now().toISOString()
    };
  }

  async function listSources() {
    const registry = await loadRegistry();
    return Object.values(registry).map(s => ({
      id: s.id,
      label: s.label,
      category: s.category,
      configured: validateCredentials(s.id).valid,
      testStatus: s.testEvidence.status,
      lastTested: s.testEvidence.lastTested
    }));
  }

  function getKeyNames(sourceId) {
    const source = SOURCE_REGISTRY[sourceId];
    if (!source) throw err(`Unknown source: ${sourceId}`);
    return [...source.auth.keys];
  }

  return {
    getSourceConfig,
    validateCredentials,
    runAcceptanceTest,
    getAcceptanceReport,
    listSources,
    getKeyNames,
    SOURCE_REGISTRY,
    ACCEPTANCE_CRITERIA
  };
}

export {SOURCE_REGISTRY, ACCEPTANCE_CRITERIA};

export const LIMITATIONS = Object.freeze([
  'Source registry reflects known configuration at implementation time; providers may change terms without notice.',
  'Quota limits are documented maximums; actual limits may vary by account tier.',
  'Test evidence is point-in-time; continuous monitoring requires scheduled probes (see source-health.mjs).',
  'Keys are never stored in this module; they must be provided via environment variables at runtime.',
  'Redistribution rights are summarized; consult provider legal terms for definitive guidance.',
  'Schema validation covers known fields; providers may add fields without versioning.'
]);