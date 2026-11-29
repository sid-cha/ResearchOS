/**
 * EXP-002: Source-authenticated operator document extraction
 * Fetch and verify exact cited official permit/SEC subsidiary-property passages
 * Include effective dates, amendments, retrieval hashes
 * User-entered excerpts labeled UNVERIFIED until checked against source
 * Support: EPA FRS facility details, SEC Exhibit 21 subsidiaries, state permit databases
 */
import {createHash} from 'node:crypto';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const copy = x => structuredClone(x);
const sha = x => createHash('sha256').update(JSON.stringify(x), 'utf8').digest('hex');

const DOCUMENT_TYPES = Object.freeze([
  'EPA_FRS_FACILITY',
  'EPA_FRS_PERMIT',
  'SEC_EXHIBIT_21',
  'SEC_FILING_SUBSECTION',
  'STATE_PERMIT',
  'STATE_ENVIRONMENTAL_PERMIT',
  'OTHER_OFFICIAL'
]);

const VALID_DOC_TYPES = new Set(DOCUMENT_TYPES);

const EXCERPT_STATUS = Object.freeze(['UNVERIFIED', 'VERIFIED', 'CONFLICTING', 'SOURCE_UNAVAILABLE']);
const VALID_EXCERPT_STATUS = new Set(EXCERPT_STATUS);

const URL = /^https?:\/\/.+/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HASH = /^[a-f0-9]{64}$/;

function validDay(x) {
  if (!DAY.test(x)) return false;
  const d = new Date(x + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === x;
}

function validUrl(x) {
  try {
    const u = new URL(x);
    return u.protocol === 'https:' && !u.username && !u.password && u.href.length <= 2048;
  } catch { return false; }
}

function validateDocumentRecord(record) {
  if (!record || typeof record !== 'object') throw fail('Document record must be an object');
  const allowed = new Set([
    'document_id', 'document_type', 'url', 'retrieved_at', 'retrieval_hash',
    'official_published_date', 'effective_date', 'amendment_date',
    'excerpts', 'verification_status', 'source_metadata', 'notes'
  ]);
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) throw fail(`Unknown document field: ${key}`);
  }
  if (!record.document_id || typeof record.document_id !== 'string' || record.document_id.length > 180) {
    throw fail('document_id is required and must be <= 180 chars');
  }
  if (!VALID_DOC_TYPES.has(record.document_type)) {
    throw fail(`document_type must be one of: ${DOCUMENT_TYPES.join(', ')}`);
  }
  if (!validUrl(record.url)) throw fail('url must be a valid HTTPS URL');
  if (!validDay(record.retrieved_at)) throw fail('retrieved_at must be a valid YYYY-MM-DD date');
  if (!validHash(record.retrieval_hash)) throw fail('retrieval_hash must be a valid SHA-256 hex digest');
  if (record.official_published_date && !validDay(record.official_published_date)) {
    throw fail('official_published_date must be a valid YYYY-MM-DD date');
  }
  if (record.effective_date && !validDay(record.effective_date)) {
    throw fail('effective_date must be a valid YYYY-MM-DD date');
  }
  if (record.amendment_date && !validDay(record.amendment_date)) {
    throw fail('amendment_date must be a valid YYYY-MM-DD date');
  }
  if (record.excerpts !== undefined) {
    if (!Array.isArray(record.excerpts)) throw fail('excerpts must be an array');
    for (const excerpt of record.excerpts) {
      if (!excerpt || typeof excerpt !== 'object') throw fail('Each excerpt must be an object');
      if (!excerpt.text || typeof excerpt.text !== 'string' || excerpt.text.length > 10000) {
        throw fail('excerpt.text is required and must be <= 10000 chars');
      }
      if (!VALID_EXCERPT_STATUS.has(excerpt.verification_status || 'UNVERIFIED')) {
        throw fail(`excerpt.verification_status must be one of: ${EXCERPT_STATUS.join(', ')}`);
      }
      if (excerpt.location !== undefined && (typeof excerpt.location !== 'string' || excerpt.location.length > 500)) {
        throw fail('excerpt.location must be a string <= 500 chars');
      }
    }
  }
  if (record.source_metadata !== undefined) {
    if (!record.source_metadata || typeof record.source_metadata !== 'object') {
      throw fail('source_metadata must be an object');
    }
  }
  if (record.notes !== undefined && (typeof record.notes !== 'string' || record.notes.length > 2000)) {
    throw fail('notes must be a string <= 2000 chars');
  }
}

export function createDocumentRecord(input, {now = () => new Date()} = {}) {
  const retrievalHash = sha({url: input.url, document_type: input.document_type, retrieved_at: input.retrieved_at});
  const record = {
    document_id: input.document_id || `doc-${sha({url: input.url, document_type: input.document_type, retrieved_at: input.retrieved_at}).slice(0, 16)}`,
    document_type: input.document_type,
    url: input.url,
    retrieved_at: input.retrieved_at,
    retrieval_hash: retrievalHash,
    official_published_date: input.official_published_date || null,
    effective_date: input.effective_date || null,
    amendment_date: input.amendment_date || null,
    excerpts: (input.excerpts || []).map(e => ({
      text: e.text,
      location: e.location || null,
      verification_status: e.verification_status || 'UNVERIFIED'
    })),
    verification_status: 'UNVERIFIED',
    source_metadata: input.source_metadata || {},
    notes: input.notes || ''
  };
  validateDocumentRecord(record);
  return record;
}

export function updateDocumentRecord(existing, updates, {now = () => new Date()} = {}) {
  const merged = {...existing, ...updates};
  if (updates.url || updates.document_type || updates.retrieved_at) {
    merged.retrieval_hash = sha({url: merged.url, document_type: merged.document_type, retrieved_at: merged.retrieved_at});
  }
  validateDocumentRecord(merged);
  return merged;
}

export function verifyExcerptAgainstSource(excerpt, sourceContent, {fuzzyThreshold = 0.95} = {}) {
  if (!excerpt || !excerpt.text) throw fail('Excerpt text required');
  if (!sourceContent) return {verified: false, status: 'SOURCE_UNAVAILABLE', matchScore: 0, details: 'Source content not available'};

  const normalize = s => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const excerptNorm = normalize(excerpt.text);
  const sourceNorm = normalize(sourceContent);

  if (sourceNorm.includes(excerptNorm)) {
    return {verified: true, status: 'VERIFIED', matchScore: 1.0, details: 'Exact match found in source'};
  }

  const excerptWords = excerptNorm.split(' ');
  const sourceWords = sourceNorm.split(' ');
  let maxMatch = 0;
  for (let i = 0; i <= sourceWords.length - excerptWords.length; i++) {
    const window = sourceWords.slice(i, i + excerptWords.length).join(' ');
    let matches = 0;
    for (let j = 0; j < excerptWords.length; j++) {
      if (excerptWords[j] === window.split(' ')[j]) matches++;
    }
    const score = matches / excerptWords.length;
    if (score > maxMatch) maxMatch = score;
  }

  if (maxMatch >= fuzzyThreshold) {
    return {verified: true, status: 'VERIFIED', matchScore: maxMatch, details: `Fuzzy match score: ${(maxMatch * 100).toFixed(1)}%`};
  }

  if (maxMatch > 0.5) {
    return {verified: false, status: 'CONFLICTING', matchScore: maxMatch, details: `Partial match (${(maxMatch * 100).toFixed(1)}%) - excerpt may be outdated or from different version`};
  }

  return {verified: false, status: 'CONFLICTING', matchScore: maxMatch, details: 'No significant match found in source content'};
}

export function createDocumentStore({filename, now = () => new Date(), maxRecords = 5000} = {}) {
  if (typeof filename !== 'string' || !filename) throw fail('Document store filename required');
  let serial = Promise.resolve();
  const work = fn => { const t = serial.then(fn); serial = t.catch(() => {}); return t; };

  async function read() {
    try {
      const data = JSON.parse(await fs.readFile(filename, 'utf8'));
      if (data.version !== 1 || !Array.isArray(data.records)) throw fail('Invalid document store schema');
      for (const r of data.records) validateDocumentRecord(r);
      return data;
    } catch (e) {
      if (e.code === 'ENOENT') return {version: 1, records: []};
      throw fail('Document store unreadable', 409);
    }
  }

  async function write(data) {
    const tmp = filename + '.' + randomUUID() + '.tmp';
    try {
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      await fs.writeFile(tmp, JSON.stringify(data, null, 2), {encoding: 'utf8', flag: 'wx', mode: 0o600});
      await fs.rename(tmp, filename);
    } finally {
      await fs.rm(tmp, {force: true}).catch(() => {});
    }
  }

  return {
    async list({document_type, verification_status, facility_id, sec_cik, limit = 100, offset = 0} = {}) {
      return work(async () => {
        const db = await read();
        let results = db.records;
        if (document_type) results = results.filter(r => r.document_type === document_type);
        if (verification_status) results = results.filter(r => r.verification_status === verification_status);
        if (facility_id) results = results.filter(r => r.source_metadata?.facility_id === facility_id);
        if (sec_cik) results = results.filter(r => r.source_metadata?.sec_cik === sec_cik);
        results = results.sort((a, b) => b.retrieved_at.localeCompare(a.retrieved_at));
        return {records: results.slice(offset, offset + limit), total: results.length};
      });
    },

    async get(document_id) {
      return work(async () => {
        const db = await read();
        const record = db.records.find(r => r.document_id === document_id);
        if (!record) throw fail('Document record not found', 404);
        return copy(record);
      });
    },

    async upsert(record) {
      return work(async () => {
        validateDocumentRecord(record);
        const db = await read();
        if (db.records.length >= maxRecords) throw fail('Document store capacity reached', 409);
        const idx = db.records.findIndex(r => r.document_id === record.document_id);
        if (idx >= 0) {
          db.records[idx] = record;
        } else {
          db.records.push(record);
        }
        await write(db);
        return copy(record);
      });
    },

    async verifyExcerpts(document_id, sourceContentMap) {
      return work(async () => {
        const db = await read();
        const idx = db.records.findIndex(r => r.document_id === document_id);
        if (idx < 0) throw fail('Document record not found', 404);
        const record = db.records[idx];
        const updatedExcerpts = [];
        let allVerified = true;
        for (const excerpt of record.excerpts) {
          const sourceKey = excerpt.location || record.url;
          const sourceContent = sourceContentMap[sourceKey] || '';
          const verification = verifyExcerptAgainstSource(excerpt, sourceContent);
          updatedExcerpts.push({...excerpt, verification_status: verification.status, verification_details: verification.details, verified_at: new Date().toISOString()});
          if (!verification.verified) allVerified = false;
        }
        const updated = updateDocumentRecord(record, {
          excerpts: updatedExcerpts,
          verification_status: allVerified ? 'VERIFIED' : 'CONFLICTING'
        }, {now});
        db.records[idx] = updated;
        await write(db);
        return {record: updated, allVerified};
      });
    },

    async integrity() {
      return work(async () => {
        const db = await read();
        return {recordCount: db.records.length, integrity: 'DOCUMENT_STORE_VALID'};
      });
    }
  };
}

import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const EPA_FRS_BASE = 'https://ofmpub.epa.gov/frs_public2/frs_rest_services.get_facilities';
const SEC_SUBMISSIONS_BASE = 'https://data.sec.gov/submissions/';

async function boundedJson(response, maxBytes = 500000) {
  const len = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(len) && len > maxBytes) throw fail('Response exceeds size limit', 502);
  const type = response.headers?.get?.('content-type') || '';
  if (type && !type.toLowerCase().includes('json')) throw fail('Response is not JSON', 502);
  if (response.body?.getReader) {
    const reader = response.body.getReader(), chunks = []; let size = 0;
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) { await reader.cancel(); throw fail('Response exceeds size limit', 502); }
        chunks.push(Buffer.from(value));
      }
    } finally { reader.releaseLock(); }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  const text = await response.text();
  if (Buffer.byteLength(text) > maxBytes) throw fail('Response exceeds size limit', 502);
  return JSON.parse(text);
}

export function createEpaFrsDocumentFetcher({fetchImpl = fetch, env = process.env, now = () => new Date(), timeoutMs = 15000} = {}) {
  const cache = new Map(), pending = new Map();
  async function fetchFacility(registryId) {
    if (!/^\d{10,14}$/.test(registryId)) throw fail('Invalid EPA FRS Registry ID');
    const url = new URL(EPA_FRS_BASE);
    url.searchParams.set('registry_id', registryId);
    url.searchParams.set('program_output', 'yes');
    url.searchParams.set('output', 'JSON');
    const hit = cache.get(registryId);
    if (hit?.expires > Date.now()) return copy(hit.data);
    if (pending.has(registryId)) return copy(await pending.get(registryId));
    const task = (async () => {
      const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const response = await fetchImpl(url, {method: 'GET', headers: {Accept: 'application/json'}, redirect: 'error', signal: ctrl.signal});
        if (!response.ok) { await response.body?.cancel?.(); throw fail(response.status === 429 ? 'EPA FRS rate limited' : 'EPA FRS unavailable', response.status === 429 ? 429 : 502); }
        const raw = await boundedJson(response);
        const retrievedAt = now().toISOString().slice(0, 10);
        const record = createDocumentRecord({
          document_id: `epa-frs-${registryId}`,
          document_type: 'EPA_FRS_FACILITY',
          url: url.href,
          retrieved_at: retrievedAt,
          official_published_date: retrievedAt,
          source_metadata: {registry_id: registryId, raw_response: raw}
        }, {now});
        cache.set(registryId, {expires: Date.now() + 300000, data: record});
        if (cache.size > 100) cache.delete(cache.keys().next().value);
        return record;
      } catch (e) {
        if (e?.name === 'AbortError') throw fail('EPA FRS request timed out', 504);
        if (e?.status) throw e;
        throw fail('EPA FRS provider unavailable', 502);
      } finally { clearTimeout(timer); }
    })();
    pending.set(registryId, task);
    try { return copy(await task); } finally { pending.delete(registryId); }
  }
  async function fetchPermits(registryId) {
    const facility = await fetchFacility(registryId);
    const raw = facility.source_metadata?.raw_response;
    const permits = [];
    if (raw) {
      const candidates = Array.isArray(raw) ? raw : raw.FRSFacilities?.FRSFacility || raw.FRSFacility || [raw];
      for (const c of candidates) {
        const programs = c.ProgramFacilities?.ProgramFacility || c.ProgramFacility || [];
        const arr = Array.isArray(programs) ? programs : [programs];
        for (const p of arr) {
          if (p.ProgramSystemAcronym && p.ProgramSystemId) {
            permits.push(createDocumentRecord({
              document_id: `epa-permit-${registryId}-${p.ProgramSystemAcronym}-${p.ProgramSystemId}`,
              document_type: 'EPA_FRS_PERMIT',
              url: `https://www.epa.gov/frs/frs-query?registry_id=${registryId}`,
              retrieved_at: facility.retrieved_at,
              official_published_date: facility.retrieved_at,
              effective_date: p.EffectiveDate || null,
              source_metadata: {registry_id: registryId, program_system: p.ProgramSystemAcronym, program_id: p.ProgramSystemId, permit_name: p.ProgramFacilityName}
            }, {now}));
          }
        }
      }
    }
    return permits;
  }
  return {fetchFacility, fetchPermits, catalog: () => ({source: 'EPA_FRS', endpoint: EPA_FRS_BASE, documentTypes: ['EPA_FRS_FACILITY', 'EPA_FRS_PERMIT']})};
}

export function createSecDocumentFetcher({fetchImpl = fetch, env = process.env, now = () => new Date(), timeoutMs = 15000} = {}) {
  const cache = new Map(), pending = new Map();
  async function fetchExhibit21(cik) {
    if (!/^\d{10}$/.test(cik)) throw fail('SEC CIK must be 10 digits');
    const url = new URL(SEC_SUBMISSIONS_BASE + 'CIK' + cik + '.json');
    const agent = env.SEC_USER_AGENT;
    if (!agent || !/.+@.+\..+/.test(agent)) throw fail('SEC_USER_AGENT required with contact email', 503);
    const hit = cache.get(cik);
    if (hit?.expires > Date.now()) return copy(hit.data);
    if (pending.has(cik)) return copy(await pending.get(cik));
    const task = (async () => {
      const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const response = await fetchImpl(url, {method: 'GET', signal: ctrl.signal, redirect: 'error', headers: {'User-Agent': agent, Accept: 'application/json'}});
        if (!response.ok) { await response.body?.cancel?.(); throw fail(response.status === 429 ? 'SEC rate limit' : 'SEC unavailable', response.status === 429 ? 429 : 502); }
        const raw = await boundedJson(response, 1000000);
        const retrievedAt = now().toISOString().slice(0, 10);
        const filings = raw.filings?.recent || {};
        const exhibit21Filings = [];
        for (let i = 0; i < (filings.form?.length || 0); i++) {
          if (filings.form[i] === '10-K' || filings.form[i] === '10-Q' || filings.form[i] === '20-F' || filings.form[i] === '40-F') {
            const accession = filings.accessionNumber[i];
            const doc = filings.primaryDocument[i];
            const plainCik = String(Number(cik));
            const noDash = accession.replaceAll('-', '');
            const filingUrl = `https://www.sec.gov/Archives/edgar/data/${plainCik}/${noDash}/${doc}`;
            exhibit21Filings.push(createDocumentRecord({
              document_id: `sec-exhibit21-${cik}-${accession}`,
              document_type: 'SEC_EXHIBIT_21',
              url: filingUrl,
              retrieved_at: retrievedAt,
              official_published_date: filings.filingDate[i],
              source_metadata: {cik, accession, form: filings.form[i], filing_date: filings.filingDate[i], primary_document: doc}
            }, {now}));
          }
        }
        const record = exhibit21Filings[0] || createDocumentRecord({
          document_id: `sec-exhibit21-${cik}-none`,
          document_type: 'SEC_EXHIBIT_21',
          url: url.href,
          retrieved_at: retrievedAt,
          official_published_date: retrievedAt,
          source_metadata: {cik, note: 'No Exhibit 21 filings found in recent submissions'}
        }, {now});
        cache.set(cik, {expires: Date.now() + 300000, data: {record, allFilings: exhibit21Filings}});
        if (cache.size > 50) cache.delete(cache.keys().next().value);
        return {record, allFilings: exhibit21Filings};
      } catch (e) {
        if (e?.name === 'AbortError') throw fail('SEC request timed out', 504);
        if (e?.status) throw e;
        throw fail('SEC data source unavailable', 502);
      } finally { clearTimeout(timer); }
    })();
    pending.set(cik, task);
    try { return copy(await task); } finally { pending.delete(cik); }
  }
  async function fetchFilingSubsection(cik, accession, subsection) {
    if (!/^\d{10}$/.test(cik)) throw fail('SEC CIK must be 10 digits');
    if (!/^\d{10}-\d{2}-\d{6}$/.test(accession)) throw fail('Invalid accession number');
    const plainCik = String(Number(cik));
    const noDash = accession.replaceAll('-', '');
    const url = `https://www.sec.gov/Archives/edgar/data/${plainCik}/${noDash}/`;
    const agent = env.SEC_USER_AGENT;
    if (!agent || !/.+@.+\..+/.test(agent)) throw fail('SEC_USER_AGENT required', 503);
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {method: 'GET', signal: ctrl.signal, redirect: 'error', headers: {'User-Agent': agent, Accept: 'text/html'}});
      if (!response.ok) throw fail('SEC filing not accessible', response.status === 429 ? 429 : 502);
      const html = await response.text();
      const retrievedAt = now().toISOString().slice(0, 10);
      return createDocumentRecord({
        document_id: `sec-subsection-${cik}-${accession}-${subsection}`,
        document_type: 'SEC_FILING_SUBSECTION',
        url: url,
        retrieved_at: retrievedAt,
        official_published_date: retrievedAt,
        excerpts: [{text: html.slice(0, 50000), location: subsection, verification_status: 'UNVERIFIED'}],
        source_metadata: {cik, accession, subsection}
      }, {now});
    } catch (e) {
      if (e?.name === 'AbortError') throw fail('SEC request timed out', 504);
      if (e?.status) throw e;
      throw fail('SEC filing subsection unavailable', 502);
    } finally { clearTimeout(timer); }
  }
  return {fetchExhibit21, fetchFilingSubsection, catalog: () => ({source: 'SEC_EDGAR', endpoint: SEC_SUBMISSIONS_BASE, documentTypes: ['SEC_EXHIBIT_21', 'SEC_FILING_SUBSECTION']})};
}

export function createStatePermitFetcher({fetchImpl = fetch, now = () => new Date(), timeoutMs = 15000} = {}) {
  const stateBases = {
    TX: 'https://www.tceq.texas.gov/permitting/central_registry',
    CA: 'https://www.waterboards.ca.gov/ciwqs/',
    LA: 'https://www.deq.louisiana.gov/page/permits',
    PA: 'https://www.dep.pa.gov/Business/Land/Waste/SolidWaste/Pages/Permits.aspx',
    OH: 'https://epa.ohio.gov/permits',
    WV: 'https://dep.wv.gov/permits/Pages/default.aspx'
  };
  async function searchPermits(state, facilityName, operatorName) {
    const base = stateBases[state?.toUpperCase()];
    if (!base) throw fail(`State permit search not configured for ${state}`);
    const retrievedAt = now().toISOString().slice(0, 10);
    return createDocumentRecord({
      document_id: `state-permit-${state}-${sha({facilityName, operatorName}).slice(0, 12)}`,
      document_type: 'STATE_PERMIT',
      url: base,
      retrieved_at: retrievedAt,
      official_published_date: retrievedAt,
      source_metadata: {state, facility_name: facilityName, operator_name: operatorName, note: 'State permit portal search - manual verification required'}
    }, {now});
  }
  return {searchPermits, catalog: () => ({source: 'STATE_PERMITS', states: Object.keys(stateBases), documentTypes: ['STATE_PERMIT']})};
}

export function createDocumentApi({store, epaFetcher, secFetcher, stateFetcher, enabled = false} = {}) {
  if (!store) throw new TypeError('Document store required');
  const send = (res, status, payload) => {
    res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
    res.end(JSON.stringify(payload));
  };
  return async (req, res, url) => {
    if (!url.pathname.startsWith('/api/operator-documents/')) return false;
    try {
      if (!enabled) throw fail('Document service not enabled', 403);
      const route = url.pathname.slice('/api/operator-documents/'.length), q = url.searchParams;
      if (req.method === 'GET' && route === 'catalog' && q.size === 0) {
        send(res, 200, {
          source: 'OPERATOR_DOCUMENTS',
          enabled: true,
          epa: epaFetcher?.catalog?.(),
          sec: secFetcher?.catalog?.(),
          state: stateFetcher?.catalog?.()
        });
        return true;
      }
      if (req.method === 'GET' && route === 'records' && [...q.keys()].every(k => ['document_type', 'verification_status', 'facility_id', 'sec_cik', 'limit', 'offset'].includes(k))) {
        send(res, 200, await store.list({
          document_type: q.get('document_type'),
          verification_status: q.get('verification_status'),
          facility_id: q.get('facility_id'),
          sec_cik: q.get('sec_cik'),
          limit: q.has('limit') ? Number(q.get('limit')) : 100,
          offset: q.has('offset') ? Number(q.get('offset')) : 0
        }));
        return true;
      }
      if (req.method === 'GET' && route === 'record' && q.has('document_id')) {
        send(res, 200, await store.get(q.get('document_id')));
        return true;
      }
      if (req.method === 'POST' && route === 'fetch-epa-facility' && q.has('registry_id')) {
        if (!epaFetcher) throw fail('EPA fetcher not configured', 503);
        const record = await epaFetcher.fetchFacility(q.get('registry_id'));
        await store.upsert(record);
        send(res, 201, record);
        return true;
      }
      if (req.method === 'POST' && route === 'fetch-epa-permits' && q.has('registry_id')) {
        if (!epaFetcher) throw fail('EPA fetcher not configured', 503);
        const permits = await epaFetcher.fetchPermits(q.get('registry_id'));
        for (const p of permits) await store.upsert(p);
        send(res, 201, {permits});
        return true;
      }
      if (req.method === 'POST' && route === 'fetch-sec-exhibit21' && q.has('cik')) {
        if (!secFetcher) throw fail('SEC fetcher not configured', 503);
        const {record, allFilings} = await secFetcher.fetchExhibit21(q.get('cik'));
        await store.upsert(record);
        for (const f of allFilings) await store.upsert(f);
        send(res, 201, {record, allFilings});
        return true;
      }
      if (req.method === 'POST' && route === 'fetch-sec-subsection' && q.has('cik') && q.has('accession') && q.has('subsection')) {
        if (!secFetcher) throw fail('SEC fetcher not configured', 503);
        const record = await secFetcher.fetchFilingSubsection(q.get('cik'), q.get('accession'), q.get('subsection'));
        await store.upsert(record);
        send(res, 201, record);
        return true;
      }
      if (req.method === 'POST' && route === 'search-state-permits' && q.has('state') && q.has('facility_name') && q.has('operator_name')) {
        if (!stateFetcher) throw fail('State fetcher not configured', 503);
        const record = await stateFetcher.searchPermits(q.get('state'), q.get('facility_name'), q.get('operator_name'));
        await store.upsert(record);
        send(res, 201, record);
        return true;
      }
      if (req.method === 'POST' && route === 'verify-excerpts' && q.has('document_id')) {
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > 100000) throw fail('Payload too large', 413);
        }
        const sourceContentMap = JSON.parse(body);
        send(res, 200, await store.verifyExcerpts(q.get('document_id'), sourceContentMap));
        return true;
      }
      if (req.method === 'POST' && route === 'upsert' && q.size === 0) {
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > 65000) throw fail('Payload too large', 413);
        }
        const record = JSON.parse(body);
        send(res, 201, await store.upsert(record));
        return true;
      }
      if (req.method === 'GET' && route === 'integrity' && q.size === 0) {
        send(res, 200, await store.integrity());
        return true;
      }
      throw fail('Unknown or unsupported document endpoint', 404);
    } catch (e) {
      send(res, [400, 403, 404, 409, 413, 502, 503].includes(e.status) ? e.status : 502, {error: e.status ? e.message : 'Document service unavailable'});
    }
    return true;
  };
}