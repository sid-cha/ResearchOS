import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';

const fixture = new URL('../data/synthetic-mbo-v1.json', import.meta.url);
const maxEventCount = 4096;
const maxInteger = 1_000_000_000;
const maxNanoseconds = 9_223_372_036_854_775_807n;
const decimalId = /^[1-9][0-9]{0,18}$/;
const instrumentId = /^[A-Z0-9][A-Z0-9._:-]{0,39}$/;
const tickSizeDecimal = /^(?:0|[1-9][0-9]{0,7})(?:\.[0-9]{1,8})?$/;
const eventFields = ['sequence', 'eventTimeNs', 'action'];

function expectRecord(value, fields, label) {
 if (!value || typeof value !== 'object' || Array.isArray(value) ||
     Object.keys(value).length !== fields.length ||
     !fields.every(field => Object.hasOwn(value, field))) {
  throw new Error(`Invalid ${label} fields`);
 }
}

function sessionTime(value) {
 if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value)) {
  throw new Error('MBO session times must be UTC ISO 8601 timestamps');
 }
 const milliseconds = Date.parse(value);
 const precise = value.length === 20 ? `${value.slice(0,-1)}.000Z` : value;
 if (!Number.isFinite(milliseconds) || milliseconds < 0 || new Date(milliseconds).toISOString() !== precise) {
  throw new Error('Invalid MBO session time');
 }
 return BigInt(milliseconds) * 1_000_000n;
}

function boundedInteger(value) {
 return Number.isSafeInteger(value) && value > 0 && value <= maxInteger;
}

function canonicalEvent(event) {
 const {sequence, eventTimeNs, action} = event ?? {};
 if (!boundedInteger(sequence) || typeof eventTimeNs !== 'string' ||
     !decimalId.test(eventTimeNs) || BigInt(eventTimeNs) > maxNanoseconds) {
  throw new Error('Invalid MBO event sequence or timestamp');
 }
 const canonical = {sequence, eventTimeNs, action};
 switch (action) {
  case 'reset':
   expectRecord(event, eventFields, 'MBO reset event');
   return canonical;
  case 'add':
  case 'replace': {
   expectRecord(event, [...eventFields, 'orderId', 'side', 'priceTicks', 'quantity'], 'MBO order event');
   const {orderId, side, priceTicks, quantity} = event;
   if (typeof orderId !== 'string' || !decimalId.test(orderId) ||
       !['bid', 'ask'].includes(side) || !boundedInteger(priceTicks) || !boundedInteger(quantity)) {
    throw new Error('Invalid MBO order ID, side, price or quantity');
   }
   return {...canonical, orderId, side, priceTicks, quantity};
  }
  case 'cancel':
  case 'execute': {
   expectRecord(event, [...eventFields, 'orderId', 'quantity'], 'MBO quantity event');
   const {orderId, quantity} = event;
   if (typeof orderId !== 'string' || !decimalId.test(orderId) || !boundedInteger(quantity)) {
    throw new Error('Invalid MBO order ID or quantity');
   }
   return {...canonical, orderId, quantity};
  }
  default:
   throw new Error('Unsupported MBO event action');
 }
}

export function validateMboInstrument(instrument) {
 expectRecord(instrument, ['id', 'symbol', 'venue', 'currency', 'tickSize'], 'MBO instrument');
 if (![instrument.id, instrument.symbol, instrument.venue].every(value => typeof value === 'string' && instrumentId.test(value)) ||
     typeof instrument.currency !== 'string' || !/^[A-Z]{3}$/.test(instrument.currency) ||
     typeof instrument.tickSize !== 'string' || !tickSizeDecimal.test(instrument.tickSize) || Number(instrument.tickSize) <= 0) {
  throw new Error('Invalid MBO instrument identity, currency or tick size');
 }
 return {...instrument};
}

export function createMboDataset(input) {
 expectRecord(input, ['schemaVersion', 'datasetId', 'source', 'instrument', 'session', 'events'], 'MBO dataset');
 const {schemaVersion, datasetId, source, instrument, session} = input;
 if (schemaVersion !== 1 || typeof datasetId !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(datasetId)) {
  throw new Error('Expected a version 1 MBO dataset with a valid dataset ID');
 }
 expectRecord(source, ['kind', 'description', 'permittedUse'], 'MBO source');
 if (source.kind !== 'synthetic' || source.permittedUse !== 'offline-research-and-demonstration' ||
     typeof source.description !== 'string' || !source.description.trim() || source.description.length > 240) {
  throw new Error('Expected an explicitly labeled synthetic MBO source and permitted use');
 }
 const identity = validateMboInstrument(instrument);
 expectRecord(session, ['startsAt', 'endsAt'], 'MBO session');
 const startsAtNs = sessionTime(session.startsAt);
 const endsAtNs = sessionTime(session.endsAt);
 if (startsAtNs >= endsAtNs) throw new Error('MBO session close must follow its open');

 if (!Array.isArray(input.events) || input.events.length === 0 || input.events.length > maxEventCount ||
     input.events[0]?.action !== 'reset') {
  throw new Error('Expected 1 to 4096 MBO events beginning with a reset');
 }
 let lastSequence = 0;
 let lastTime = startsAtNs;
 const events = Array.from(input.events, inputEvent => {
  const event = canonicalEvent(inputEvent);
  const time = BigInt(event.eventTimeNs);
  if (event.sequence <= lastSequence || time < lastTime || time >= endsAtNs) {
   throw new Error('MBO events must have increasing sequences and nondecreasing times within the session');
  }
  lastSequence = event.sequence;
  lastTime = time;
  return event;
 });
 const sha256 = createHash('sha256').update(JSON.stringify(events)).digest('hex');
 return {
  manifest: {
   schemaVersion, datasetId, source: {...source}, instrument: identity, session: {...session},
   eventCount: events.length, firstSequence: events[0].sequence, lastSequence, sha256
  },
  events
 };
}

export async function loadMboDataset() {
 return createMboDataset(JSON.parse(await readFile(fixture, 'utf8')));
}

export function encodeMboEvents(events) {
 let encoded = '';
 for (const event of events) {
  const {sequence, eventTimeNs, action, orderId, side, priceTicks, quantity} = canonicalEvent(event);
  const fields = [sequence, eventTimeNs, action, orderId ?? '-', side ?? '-', priceTicks ?? '-', quantity ?? '-'];
  encoded += fields.join('\t') + '\n';
 }
 return encoded;
}

export function mboCutoffFilter(manifest) {
 const cutoffs=manifest.sourceFrameCoverage?.atomicSequenceCutoffs;
 if(!cutoffs)return ()=>true;
 const valid=new Set(cutoffs);
 return sequence=>valid.has(sequence);
}
