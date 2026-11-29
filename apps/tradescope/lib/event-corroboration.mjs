/**
 * Bounded, source-independent EVT-003 evidence assessment.
 * A primary notice records what an explicitly scoped authority said; it does not
 * independently verify an incident, its cause, or broader geographic effects.
 */

export const EVT003_SCHEMA_VERSION = 1;
export const EVT003_LIMITS = Object.freeze({
  sources: 50,
  evidence: 300,
  serializedBytes: 262144
});

const SCOPES = new Set(['AIRPORT', 'FACILITY', 'ORGANIZATION', 'REGION', 'NATIONWIDE', 'UNKNOWN']);
const ROLES = new Set(['PRIMARY_AUTHORITY', 'PRIMARY_OPERATOR', 'PRIMARY_WITNESS', 'SECONDARY', 'UNKNOWN']);
const KINDS = new Set(['REPORT', 'NOTICE', 'CORRECTION', 'RESCISSION', 'POSTMORTEM']);
const ASSESSMENTS = new Set(['UNKNOWN', 'UNCONFIRMED_REPORT', 'AUTHORITATIVE_NOTICE', 'CORRECTED', 'RESCINDED']);
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@+-]{0,79}$/;
const TIME = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const SOURCE_KEYS = new Set(['id', 'role', 'authorityScopes']);
const EVIDENCE_KEYS = new Set([
  'id', 'sourceId', 'kind', 'claimId', 'scope', 'relatedEvidenceId',
  'publishedAt', 'firstObservedAt', 'effectiveAt'
]);
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const exactKeys = (value, allowed) => Object.keys(value).every(key => allowed.has(key));
const fail = message => { throw new TypeError(message); };
const boundedJson = value => {
  let encoded;
  try { encoded = JSON.stringify(value); } catch { fail('Input must be finite JSON data'); }
  if (Buffer.byteLength(encoded, 'utf8') > EVT003_LIMITS.serializedBytes) {
    throw new RangeError('Corroboration input exceeds the configured size limit');
  }
};
const validId = value => typeof value === 'string' && ID.test(value);
const validTime = value => {
  if (value === null) return true;
  if (typeof value !== 'string') return false;
  const match = TIME.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) return false;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() + 1 === Number(month) && date.getUTCDate() === Number(day);
};
const mapSources = sources => {
  if (!Array.isArray(sources) || sources.length > EVT003_LIMITS.sources) {
    throw new RangeError('Sources must be an array within the configured limit');
  }
  const ids = new Set();
  return sources.map(source => {
    if (!object(source) || !exactKeys(source, SOURCE_KEYS) || !validId(source.id) ||
        !ROLES.has(source.role) || ids.has(source.id)) {
      fail('Malformed or duplicate source record');
    }
    if (!Array.isArray(source.authorityScopes) ||
        source.authorityScopes.some(scope => !SCOPES.has(scope)) ||
        new Set(source.authorityScopes).size !== source.authorityScopes.length ||
        (source.role === 'PRIMARY_AUTHORITY' && source.authorityScopes.length === 0) ||
        (source.role !== 'PRIMARY_AUTHORITY' && source.authorityScopes.length !== 0)) {
      fail('Source authority scopes must be explicit and consistent with its role');
    }
    ids.add(source.id);
    return {id: source.id, role: source.role, authorityScopes: [...source.authorityScopes]};
  });
};
const normalizeEvidence = (input, sources, prior) => {
  if (!object(input) || !exactKeys(input, EVIDENCE_KEYS) ||
      !validId(input.id) || !validId(input.sourceId) || !validId(input.claimId) ||
      !KINDS.has(input.kind) || !SCOPES.has(input.scope) ||
      (input.relatedEvidenceId !== null && !validId(input.relatedEvidenceId)) ||
      !validTime(input.publishedAt) || !validTime(input.firstObservedAt) ||
      !validTime(input.effectiveAt)) {
    fail('Malformed evidence record');
  }
  if (prior.some(item => item.id === input.id)) fail('Evidence IDs must be unique');
  const source = sources.find(item => item.id === input.sourceId);
  if (!source) fail('Evidence refers to an unknown source ID');
  const relationRequired = input.kind === 'CORRECTION' || input.kind === 'RESCISSION';
  if (relationRequired !== (input.relatedEvidenceId !== null)) {
    fail('Corrections and rescissions must link exactly one prior notice');
  }
  if (!relationRequired && input.relatedEvidenceId !== null) {
    fail('Only corrections and rescissions may reference prior evidence');
  }
  if (relationRequired) {
    const target = prior.find(item => item.id === input.relatedEvidenceId);
    if (!target || target.kind !== 'NOTICE' || target.sourceId !== input.sourceId ||
        target.claimId !== input.claimId || target.scope !== input.scope ||
        source.role !== 'PRIMARY_AUTHORITY' || !source.authorityScopes.includes(input.scope)) {
      fail('Correction or rescission must come from the same qualified authority and match its notice');
    }
    if (input.publishedAt && target.publishedAt &&
        Date.parse(input.publishedAt) < Date.parse(target.publishedAt)) {
      fail('Correction or rescission cannot predate its notice');
    }
    if (prior.some(item => item.relatedEvidenceId === target.id)) {
      fail('A notice cannot be corrected or rescinded more than once');
    }
  }
  return {
    id: input.id, sourceId: input.sourceId, kind: input.kind, claimId: input.claimId,
    scope: input.scope, relatedEvidenceId: input.relatedEvidenceId,
    publishedAt: input.publishedAt, firstObservedAt: input.firstObservedAt,
    effectiveAt: input.effectiveAt
  };
};
const qualifiedNotice = (item, sources) => {
  const source = sources.find(candidate => candidate.id === item.sourceId);
  return item.kind === 'NOTICE' && source?.role === 'PRIMARY_AUTHORITY' &&
    source.authorityScopes.includes(item.scope);
};
const derive = (sources, evidence) => {
  const resolutions = new Map(evidence.filter(item =>
    item.kind === 'CORRECTION' || item.kind === 'RESCISSION'
  ).map(item => [item.relatedEvidenceId, item]));
  const activeNotices = evidence.filter(item => qualifiedNotice(item, sources) && !resolutions.has(item.id));
  const reports = evidence.filter(item => item.kind === 'REPORT');
  const allResolved = evidence.filter(item => item.kind === 'CORRECTION' || item.kind === 'RESCISSION');
  let assessment = 'UNKNOWN', currentEvidenceId = null;
  if (activeNotices.length) {
    assessment = 'AUTHORITATIVE_NOTICE';
    currentEvidenceId = activeNotices[activeNotices.length - 1].id;
  } else if (allResolved.length) {
    const latest = allResolved[allResolved.length - 1];
    assessment = latest.kind === 'CORRECTION' ? 'CORRECTED' : 'RESCINDED';
    currentEvidenceId = latest.id;
  } else if (reports.length) {
    assessment = 'UNCONFIRMED_REPORT';
    currentEvidenceId = reports[reports.length - 1].id;
  }

  const national = activeNotices.filter(item => item.scope === 'NATIONWIDE');
  let nationwideOrderAssessment = 'UNKNOWN';
  if (national.length) nationwideOrderAssessment = 'PRIMARY_NOTICE_RECORDED';
  else {
    const nationalResolutions = allResolved.filter(item =>
      evidence.find(candidate => candidate.id === item.relatedEvidenceId)?.scope === 'NATIONWIDE'
    );
    if (nationalResolutions.length) {
      nationwideOrderAssessment = nationalResolutions[nationalResolutions.length - 1].kind === 'CORRECTION'
        ? 'CORRECTED' : 'RESCINDED';
    }
  }

  const groups = new Map();
  for (const item of activeNotices) {
    const key = JSON.stringify([item.claimId, item.scope]);
    if (!groups.has(key)) groups.set(key, {claimId: item.claimId, scope: item.scope, sourceIds: []});
    const ids = groups.get(key).sourceIds;
    if (!ids.includes(item.sourceId)) ids.push(item.sourceId);
  }
  const primarySourceCorroboration = [...groups.values()].map(group => ({
    ...group,
    status: group.sourceIds.length > 1 ? 'MULTIPLE_PRIMARY_NOTICES' : 'SINGLE_PRIMARY_NOTICE'
  }));
  const transitions = [];
  let priorAssessment = 'UNKNOWN';
  for (const item of evidence) {
    const before = priorAssessment;
    const after = deriveAssessmentAt(sources, evidence.slice(0, evidence.indexOf(item) + 1));
    let action;
    if (item.kind === 'REPORT') action = 'REPORT_RECORDED';
    else if (item.kind === 'NOTICE') {
      action = qualifiedNotice(item, sources) ? 'PRIMARY_AUTHORITY_NOTICE_RECORDED' : 'NOTICE_NOT_AUTHORITY_QUALIFIED';
    } else if (item.kind === 'CORRECTION') action = 'NOTICE_CORRECTED';
    else if (item.kind === 'RESCISSION') action = 'NOTICE_RESCINDED';
    else action = 'POSTMORTEM_RECORDED';
    transitions.push({
      sequence: transitions.length + 1, action, from: before, to: after,
      evidenceId: item.id, at: item.firstObservedAt
    });
    priorAssessment = after;
  }
  return {
    assessment, currentEvidenceId, nationwideOrderAssessment, primarySourceCorroboration,
    transitions
  };
};
function deriveAssessmentAt(sources, evidence) {
  const resolvedIds = new Set(evidence.filter(item =>
    item.kind === 'CORRECTION' || item.kind === 'RESCISSION'
  ).map(item => item.relatedEvidenceId));
  const notices = evidence.filter(item => qualifiedNotice(item, sources) && !resolvedIds.has(item.id));
  if (notices.length) return 'AUTHORITATIVE_NOTICE';
  const resolution = evidence.filter(item => item.kind === 'CORRECTION' || item.kind === 'RESCISSION').at(-1);
  if (resolution) return resolution.kind === 'CORRECTION' ? 'CORRECTED' : 'RESCINDED';
  if (evidence.some(item => item.kind === 'REPORT')) return 'UNCONFIRMED_REPORT';
  return 'UNKNOWN';
}
const buildSnapshot = (caseId, sources, evidence) => {
  if (evidence.length > EVT003_LIMITS.evidence) {
    throw new RangeError('Evidence exceeds the configured record limit');
  }
  const derived = derive(sources, evidence);
  const snapshot = {
    schemaVersion: EVT003_SCHEMA_VERSION, caseId, sources, evidence,
    ...derived,
    incidentVerification: 'UNKNOWN',
    causeAssessment: 'UNKNOWN'
  };
  boundedJson(snapshot);
  return freeze(snapshot);
};

/** Create an explicit UNKNOWN assessment; no source is fetched or inferred. */
export function createEventCorroboration({caseId, sources, evidence = []} = {}) {
  if (!validId(caseId)) fail('A valid case ID is required');
  const normalizedSources = mapSources(sources);
  if (!Array.isArray(evidence) || evidence.length > EVT003_LIMITS.evidence) {
    throw new RangeError('Evidence must be an array within the configured limit');
  }
  const normalizedEvidence = [];
  for (const item of evidence) normalizedEvidence.push(normalizeEvidence(item, normalizedSources, normalizedEvidence));
  return buildSnapshot(caseId, normalizedSources, normalizedEvidence);
}

/** Append one evidence record and derive an auditable immutable snapshot. */
export function addCorroborationEvidence(snapshot, evidence) {
  if (!object(snapshot) || snapshot.schemaVersion !== EVT003_SCHEMA_VERSION ||
      !validId(snapshot.caseId) || !Array.isArray(snapshot.sources) ||
      !Array.isArray(snapshot.evidence) || snapshot.evidence.length >= EVT003_LIMITS.evidence) {
    fail('Malformed or exhausted corroboration snapshot');
  }
  const sources = mapSources(snapshot.sources);
  const prior = [];
  for (const item of snapshot.evidence) prior.push(normalizeEvidence(item, sources, prior));
  const next = normalizeEvidence(evidence, sources, prior);
  return buildSnapshot(snapshot.caseId, sources, [...prior, next]);
}
