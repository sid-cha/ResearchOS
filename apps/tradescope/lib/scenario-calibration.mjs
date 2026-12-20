// Independent chronological evaluation only: no model training or scenario probabilities invented.
const instant=s=>typeof s==='string'&&Number.isFinite(Date.parse(s));
export function evaluateScenarioCalibration(rows,{minimumHoldout=30}={}){
 if(!Array.isArray(rows)||rows.length>10000||!Number.isInteger(minimumHoldout)||minimumHoldout<30)throw Error('Invalid calibration dataset');
 const eligible=rows.filter(r=>r.groundTruthVerified===true&&r.reviewerIdentityVerified===true&&r.sourceDocumentSemanticsVerified===true&&
  r.forecastRegisteredBeforeOutcome===true&&typeof r.eventId==='string'&&r.eventId.length>0&&typeof r.cohortId==='string'&&r.cohortId.length>0&&
  Number.isFinite(r.forecastProbability)&&r.forecastProbability>=0&&r.forecastProbability<=1&&[0,1].includes(r.binaryOutcome)&&
  [r.registeredAt,r.horizonEndsAt,r.reviewCompletedAt].every(instant)&&Date.parse(r.registeredAt)<Date.parse(r.horizonEndsAt)&&Date.parse(r.horizonEndsAt)<=Date.parse(r.reviewCompletedAt));
 const counts=new Map();for(const r of eligible)counts.set(r.eventId,(counts.get(r.eventId)??0)+1);
 const independent=eligible.filter(r=>counts.get(r.eventId)===1).sort((a,b)=>Date.parse(a.registeredAt)-Date.parse(b.registeredAt));
 const result={status:'ABSTAIN_INDEPENDENT_HOLDOUT_REQUIRED',eligibleRows:eligible.length,independentRows:independent.length,holdoutN:0,probability:null,brier:null,baselineBrier:null,bins:[]};
 if(independent.length<minimumHoldout+30||new Set(independent.map(r=>r.cohortId)).size!==1)return result;
 const boundary=independent[Math.floor(independent.length/2)].registeredAt;
 const prior=independent.filter(r=>Date.parse(r.reviewCompletedAt)<Date.parse(boundary)),holdout=independent.filter(r=>Date.parse(r.registeredAt)>=Date.parse(boundary));
 if(prior.length<30||holdout.length<minimumHoldout||new Set(prior.map(r=>r.binaryOutcome)).size!==2||new Set(holdout.map(r=>r.binaryOutcome)).size!==2)return result;
 const mean=prior.reduce((n,r)=>n+r.binaryOutcome,0)/prior.length;
 const brier=holdout.reduce((n,r)=>n+(r.forecastProbability-r.binaryOutcome)**2,0)/holdout.length;
 const baseline=holdout.reduce((n,r)=>n+(mean-r.binaryOutcome)**2,0)/holdout.length;
 const bins=Array.from({length:5},(_,i)=>{const lower=i/5,upper=(i+1)/5,set=holdout.filter(r=>r.forecastProbability>=lower&&(i===4?r.forecastProbability<=upper:r.forecastProbability<upper));return {lower,upper,n:set.length,observedRate:set.length>=10?set.reduce((n,r)=>n+r.binaryOutcome,0)/set.length:null,meanForecast:set.length>=10?set.reduce((n,r)=>n+r.forecastProbability,0)/set.length:null};});
 return {...result,status:'RESEARCH_HOLDOUT_EVALUATED_NOT_PRODUCTION_QUALIFIED',holdoutN:holdout.length,trainN:prior.length,cutoff:boundary,brier,baselineBrier:baseline,bins};
}
