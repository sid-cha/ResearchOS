import {createHash} from 'node:crypto';
import {validateMboInstrument} from './mbo-dataset.mjs';

const assetClasses = ['equity','etf','future','option','fx','fixed-income','crypto'];
const fields = ['provider','dataset','providerSymbol','instrument','assetClass','validFrom','validTo','knownAt','evidenceRef'];
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function record(value, keys) {
 if (!value || typeof value !== 'object' || Array.isArray(value) ||
     Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value,key))) {
  throw new Error('Invalid instrument identity record');
 }
}

function label(value) {
 if (typeof value !== 'string' || !value.trim() || value !== value.trim() ||
     value.length > 160 || /[\x00-\x1f\x7f]/.test(value)) throw new Error('Invalid instrument identity label');
 return value;
}

function timestamp(value) {
 if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) {
  throw new Error('Expected UTC instrument identity timestamp');
 }
 const date = new Date(value);
 const canonical = value.length === 20 ? value.replace('Z','.000Z') : value;
 if (!Number.isFinite(date.getTime()) || date.toISOString() !== canonical) throw new Error('Invalid instrument identity timestamp');
 return canonical;
}

function identityKey({provider,dataset,providerSymbol,instrument}) {
 return JSON.stringify([provider,dataset,instrument.venue,providerSymbol]);
}

export function createMboIdentityRegistry(input) {
 record(input,['schemaVersion','entries']);
 if (input.schemaVersion !== 1 || !Array.isArray(input.entries) || !input.entries.length || input.entries.length > 4096) {
  throw new Error('Expected 1–4096 version 1 instrument identities');
 }
 const entries = Array.from(input.entries,entry => {
  record(entry,fields);
  const validated = validateMboInstrument(entry.instrument);
  const {id,symbol,venue,currency,tickSize} = validated;
  if (venue === 'SYNTH' || !assetClasses.includes(entry.assetClass)) throw new Error('Invalid private instrument venue or asset class');
  const validFrom = timestamp(entry.validFrom);
  const validTo = entry.validTo === null ? null : timestamp(entry.validTo);
  if (validTo !== null && validTo <= validFrom) throw new Error('Instrument identity interval must be increasing');
  return {
   provider:label(entry.provider), dataset:label(entry.dataset), providerSymbol:label(entry.providerSymbol),
   instrument:{id,symbol,venue,currency,tickSize}, assetClass:entry.assetClass, validFrom, validTo,
   knownAt:timestamp(entry.knownAt), evidenceRef:label(entry.evidenceRef)
  };
 });
 entries.sort((a,b) => {
  const ak = identityKey(a), bk = identityKey(b);
  return ak < bk ? -1 : ak > bk ? 1 : a.validFrom < b.validFrom ? -1 : a.validFrom > b.validFrom ? 1 : 0;
 });
 const lookup = new Map();
 for (const entry of entries) {
  const key = identityKey(entry);
  const group = lookup.get(key) ?? [];
  const previous = group.at(-1);
  if (previous && (previous.validTo === null || previous.validTo > entry.validFrom)) {
   throw new Error('Overlapping provider instrument identity intervals');
  }
  group.push(entry);
  lookup.set(key,group);
 }
 const registrySha256 = hash({schemaVersion:1, entries});
 return {
  attest(manifest, providerSymbol) {
   const {provider,dataset} = manifest.source;
   const {instrument,session,datasetSha256} = manifest;
   const key = identityKey({provider,dataset,providerSymbol:label(providerSymbol),instrument});
   const start = timestamp(session.startsAt), end = timestamp(session.endsAt);
   const entry = lookup.get(key)?.find(row => row.validFrom <= start &&
    (row.validTo === null || row.validTo >= end) && row.knownAt <= start);
   if (!entry) throw new Error('No point-in-time instrument identity covers this session');
   if (Object.keys(entry.instrument).some(key => entry.instrument[key] !== instrument[key])) {
    throw new Error('Dataset instrument differs from the effective provider identity');
   }
   return {
    schemaVersion:1, kind:'operator-identity-match', datasetSha256,
    registrySha256, identity:structuredClone(entry)
   };
  }
 };
}
