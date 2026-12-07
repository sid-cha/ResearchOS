import {createHash} from 'node:crypto';

function ordered(value) {
 if (Array.isArray(value)) return value.map(ordered);
 if (value && typeof value === 'object') {
  return Object.fromEntries(Object.keys(value).sort().map(key => [key,ordered(value[key])]));
 }
 return value;
}

const digest = value => createHash('sha256').update(JSON.stringify(ordered(value))).digest('hex');

export function mboExperimentIdentity({kind,manifest,throughSequence,methodVersion,inputs,frame}) {
 const dataset = {id:manifest.datasetId, manifestSha256:digest(manifest)};
 const engine = frame ? {
  id:'market-core-cpp', version:/^\d+\.\d+\.\d+$/.test(frame.engineVersion ?? '') ? frame.engineVersion : null
 } : null;
 const specification = {schemaVersion:1,kind,dataset,throughSequence,methodVersion,inputs,engine};
 return { ...specification, runStatus:'completed', inputSha256:digest(specification) };
}
