import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EVT003_LIMITS, addCorroborationEvidence, createEventCorroboration
} from '../lib/event-corroboration.mjs';

const sources = [
  {id:'media-a',role:'SECONDARY',authorityScopes:[]},
  {id:'authority-a',role:'PRIMARY_AUTHORITY',authorityScopes:['AIRPORT','NATIONWIDE']},
  {id:'authority-b',role:'PRIMARY_AUTHORITY',authorityScopes:['AIRPORT']}
];
const evidence = (id,sourceId,kind,scope,extra={}) => ({
  id,sourceId,kind,claimId:'claim-1',scope,relatedEvidenceId:null,
  publishedAt:'2026-11-13T20:00:00Z',firstObservedAt:'2026-11-13T20:01:00Z',
  effectiveAt:null,...extra
});

test('starts explicitly unknown and records reports without treating media or airport status as nationwide verification',()=>{
  const empty=createEventCorroboration({caseId:'case-1',sources});
  assert.equal(empty.assessment,'UNKNOWN');
  assert.equal(empty.incidentVerification,'UNKNOWN');
  assert.equal(empty.causeAssessment,'UNKNOWN');
  assert.equal(empty.nationwideOrderAssessment,'UNKNOWN');

  const report=addCorroborationEvidence(empty,evidence('report-1','media-a','REPORT','NATIONWIDE'));
  assert.equal(report.assessment,'UNCONFIRMED_REPORT');
  assert.equal(report.incidentVerification,'UNKNOWN');
  assert.equal(report.nationwideOrderAssessment,'UNKNOWN');

  const airportA=addCorroborationEvidence(report,evidence('airport-a','authority-a','NOTICE','AIRPORT'));
  const airportB=addCorroborationEvidence(airportA,evidence('airport-b','authority-b','NOTICE','AIRPORT'));
  assert.equal(airportB.assessment,'AUTHORITATIVE_NOTICE');
  assert.deepEqual(airportB.primarySourceCorroboration,[
    {claimId:'claim-1',scope:'AIRPORT',sourceIds:['authority-a','authority-b'],status:'MULTIPLE_PRIMARY_NOTICES'}
  ]);
  assert.equal(airportB.nationwideOrderAssessment,'UNKNOWN');
  assert.equal(airportB.incidentVerification,'UNKNOWN');
  assert.equal(airportB.causeAssessment,'UNKNOWN');
  assert.equal(airportB.transitions.length,3);
  assert.deepEqual(airportB.transitions.map(item=>item.sequence),[1,2,3]);
  assert.equal(airportB.transitions[1].evidenceId,'airport-a');
  assert.equal(airportB.transitions[1].at,'2026-11-13T20:01:00Z');
  assert(Object.isFrozen(airportB.evidence));
  const secondNoticeFromSameSource=addCorroborationEvidence(
    airportA,evidence('airport-a-revision','authority-a','NOTICE','AIRPORT')
  );
  assert.equal(secondNoticeFromSameSource.primarySourceCorroboration[0].status,'SINGLE_PRIMARY_NOTICE');
  assert.deepEqual(secondNoticeFromSameSource.primarySourceCorroboration[0].sourceIds,['authority-a']);
});

test('only an explicitly scoped primary-authority nationwide notice records a nationwide claim',()=>{
  const initial=createEventCorroboration({caseId:'case-2',sources});
  const unqualified=addCorroborationEvidence(initial,evidence(
    'media-notice','media-a','NOTICE','NATIONWIDE'
  ));
  assert.equal(unqualified.assessment,'UNKNOWN');
  assert.equal(unqualified.transitions[0].action,'NOTICE_NOT_AUTHORITY_QUALIFIED');
  assert.equal(unqualified.nationwideOrderAssessment,'UNKNOWN');

  const airport=addCorroborationEvidence(unqualified,evidence('airport','authority-a','NOTICE','AIRPORT'));
  assert.equal(airport.nationwideOrderAssessment,'UNKNOWN');
  const nationwide=addCorroborationEvidence(airport,evidence('national','authority-a','NOTICE','NATIONWIDE'));
  assert.equal(nationwide.nationwideOrderAssessment,'PRIMARY_NOTICE_RECORDED');
  assert.equal(nationwide.incidentVerification,'UNKNOWN');
});

test('corrections and rescissions link to their authority notice and postmortems remain distinct',()=>{
  const base=createEventCorroboration({
    caseId:'case-3',sources,
    evidence:[evidence('notice','authority-a','NOTICE','NATIONWIDE')]
  });
  const correction=addCorroborationEvidence(base,evidence('correction','authority-a','CORRECTION','NATIONWIDE',{
    relatedEvidenceId:'notice',publishedAt:'2026-11-13T21:00:00Z',
    firstObservedAt:'2026-11-13T21:01:00Z',effectiveAt:'2026-11-13T20:30:00Z'
  }));
  assert.equal(correction.assessment,'CORRECTED');
  assert.equal(correction.nationwideOrderAssessment,'CORRECTED');
  assert.equal(correction.transitions.at(-1).action,'NOTICE_CORRECTED');
  assert.equal(correction.transitions.at(-1).from,'AUTHORITATIVE_NOTICE');

  const postmortem=addCorroborationEvidence(correction,evidence('review','media-a','POSTMORTEM','NATIONWIDE'));
  assert.equal(postmortem.assessment,'CORRECTED');
  assert.equal(postmortem.transitions.at(-1).action,'POSTMORTEM_RECORDED');
  assert.equal(postmortem.transitions.at(-1).from,postmortem.transitions.at(-1).to);

  const rescinded=addCorroborationEvidence(
    createEventCorroboration({caseId:'case-4',sources,evidence:[
      evidence('notice-2','authority-a','NOTICE','NATIONWIDE')
    ]}),
    evidence('rescind','authority-a','RESCISSION','NATIONWIDE',{
      relatedEvidenceId:'notice-2',publishedAt:'2026-11-13T21:00:00Z'
    })
  );
  assert.equal(rescinded.assessment,'RESCINDED');
  assert.equal(rescinded.nationwideOrderAssessment,'RESCINDED');
  assert.equal(rescinded.incidentVerification,'UNKNOWN');
});

test('rejects malformed, inconsistent, unbounded, duplicate, or unlinked input explicitly',()=>{
  assert.throws(()=>createEventCorroboration({caseId:'../bad',sources}),TypeError);
  assert.throws(()=>createEventCorroboration({caseId:'case',sources:[
    ...sources,...Array.from({length:EVT003_LIMITS.sources},(_,i)=>({
      id:'extra-'+i,role:'UNKNOWN',authorityScopes:[]
    }))
  ]}),RangeError);
  assert.throws(()=>createEventCorroboration({caseId:'case',sources,evidence:
    Array.from({length:EVT003_LIMITS.evidence+1},(_,i)=>evidence('report-'+i,'media-a','REPORT','UNKNOWN'))
  }),RangeError);
  assert.throws(()=>createEventCorroboration({caseId:'case',sources:[{
    id:'authority',role:'PRIMARY_AUTHORITY',authorityScopes:[]
  }]}),TypeError);
  const empty=createEventCorroboration({caseId:'case',sources});
  assert.throws(()=>addCorroborationEvidence(empty,{...evidence('bad','media-a','REPORT','UNKNOWN'),ticker:'XYZ'}),TypeError);
  assert.throws(()=>addCorroborationEvidence(empty,evidence('bad-time','media-a','REPORT','UNKNOWN',{
    publishedAt:'2026-02-31T20:00:00Z'
  })),TypeError);
  assert.throws(()=>addCorroborationEvidence(empty,evidence('bad-scope','media-a','REPORT','NATIONWIDE',{
    relatedEvidenceId:'missing'
  })),TypeError);
  const prior=createEventCorroboration({caseId:'case',sources,evidence:[
    evidence('notice','authority-a','NOTICE','NATIONWIDE')
  ]});
  assert.throws(()=>addCorroborationEvidence(prior,evidence('wrong-source','authority-b','RESCISSION','NATIONWIDE',{
    relatedEvidenceId:'notice'
  })),TypeError);
  const corrected=addCorroborationEvidence(prior,evidence('correction','authority-a','CORRECTION','NATIONWIDE',{
    relatedEvidenceId:'notice',publishedAt:'2026-11-13T21:00:00Z'
  }));
  assert.throws(()=>addCorroborationEvidence(corrected,evidence('second-resolution','authority-a','RESCISSION','NATIONWIDE',{
    relatedEvidenceId:'notice',publishedAt:'2026-11-13T22:00:00Z'
  })),TypeError);
});
