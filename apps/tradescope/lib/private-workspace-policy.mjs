import {createHash} from 'node:crypto';
import {basename,dirname,isAbsolute,join} from 'node:path';
import {boundedRead,privateRoot} from './private-mbo-store.mjs';

const identifier=/^[a-z0-9][a-z0-9-]{0,63}$/;
const sha256=/^[a-f0-9]{64}$/;
const scopes=['catalog','report-summary','saved-studies','investigations','investigation-edit','research-records','research-operations','portfolio-read','portfolio-write','pulse-alert-read','pulse-alert-write'];
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const bounded=(value,min,max)=>Array.isArray(value)&&value.length>=min&&value.length<=max;
const invalid=()=>new Error('Invalid private workspace policy');
const utcMillis=value=>{
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value))return null;
 const milliseconds=Date.parse(value);
 return Number.isFinite(milliseconds)&&new Date(milliseconds).toISOString()===value?milliseconds:null;
};

export function parsePrivateWorkspacePolicy(data) {
 if(!exact(data,['schemaVersion','workspaces'])||data.schemaVersion!==1||!bounded(data.workspaces,1,16))throw invalid();
 const principals=new Map(), workspaces=new Set();
 for(const workspace of data.workspaces) {
  if(!exact(workspace,['id','dataRoot','runRoot','grants','credentials'])||
     typeof workspace.id!=='string'||!identifier.test(workspace.id)||workspaces.has(workspace.id)||
     typeof workspace.dataRoot!=='string'||!isAbsolute(workspace.dataRoot)||
     typeof workspace.runRoot!=='string'||!isAbsolute(workspace.runRoot)||
     !bounded(workspace.grants,0,32)||!bounded(workspace.credentials,1,8))throw invalid();
  workspaces.add(workspace.id);
  const grants=new Map();
  for(const entry of workspace.grants) {
   if(!exact(entry,['datasetId','datasetSha256'])||typeof entry.datasetId!=='string'||!identifier.test(entry.datasetId)||
      typeof entry.datasetSha256!=='string'||!sha256.test(entry.datasetSha256)||grants.has(entry.datasetId))throw invalid();
   grants.set(entry.datasetId,entry.datasetSha256);
  }
  for(const credential of workspace.credentials) {
   const timed=credential&&Object.hasOwn(credential,'window');
   const owned=credential&&Object.hasOwn(credential,'studyOwnerId');
   const investigator=credential&&Object.hasOwn(credential,'investigationOwnerId');
   const portfolio=credential&&Object.hasOwn(credential,'portfolioOwnerId');
   const pulse=credential&&Object.hasOwn(credential,'pulseAlertOwnerId');
   if(!exact(credential,['tokenSha256','scopes',...(timed?['window']:[]),...(owned?['studyOwnerId']:[]),...(investigator?['investigationOwnerId']:[]),...(portfolio?['portfolioOwnerId']:[]),...(pulse?['pulseAlertOwnerId']:[])])||typeof credential.tokenSha256!=='string'||
      !sha256.test(credential.tokenSha256)||principals.has(credential.tokenSha256)||
      !bounded(credential.scopes,1,scopes.length)||credential.scopes.some(scope=>!scopes.includes(scope))||
      new Set(credential.scopes).size!==credential.scopes.length||
      credential.scopes.includes('saved-studies')!==Boolean(owned)||
      (owned&&(typeof credential.studyOwnerId!=='string'||!identifier.test(credential.studyOwnerId)))||
      credential.scopes.some(scope=>['investigations','investigation-edit','research-records','research-operations'].includes(scope))!==Boolean(investigator)||
      (investigator&&(typeof credential.investigationOwnerId!=='string'||!identifier.test(credential.investigationOwnerId)))||
      credential.scopes.some(scope=>['portfolio-read','portfolio-write'].includes(scope))!==Boolean(portfolio)||
      (portfolio&&(typeof credential.portfolioOwnerId!=='string'||!identifier.test(credential.portfolioOwnerId)))||
      credential.scopes.some(scope=>['pulse-alert-read','pulse-alert-write'].includes(scope))!==Boolean(pulse)||
      (pulse&&(typeof credential.pulseAlertOwnerId!=='string'||!identifier.test(credential.pulseAlertOwnerId)))||
      (!grants.size&&credential.scopes.some(scope=>['catalog','report-summary'].includes(scope))))throw invalid();
   let window=null;
   if(timed){
    if(!exact(credential.window,['activeFrom','expiresAt']))throw invalid();
    const activeFrom=utcMillis(credential.window.activeFrom),expiresAt=utcMillis(credential.window.expiresAt);
    if(activeFrom===null||expiresAt===null||expiresAt<=activeFrom)throw invalid();
    window={activeFrom,expiresAt};
   }
   principals.set(credential.tokenSha256,{workspaceId:workspace.id,dataRoot:workspace.dataRoot,runRoot:workspace.runRoot,
    grants,scopes:new Set(credential.scopes),window,studyOwnerId:credential.studyOwnerId,investigationOwnerId:credential.investigationOwnerId,portfolioOwnerId:credential.portfolioOwnerId,pulseAlertOwnerId:credential.pulseAlertOwnerId});
  }
 }
 return principals;
}

export function workspacePrincipalAt(principals,token,milliseconds) {
 if(!Number.isFinite(milliseconds))throw invalid();
 const principal=principals.get(token);
 if(principal?.window&&(milliseconds<principal.window.activeFrom||milliseconds>=principal.window.expiresAt))return null;
 return principal??null;
}

export function bearerTokenHash(authorization) {
 const token=typeof authorization==='string' ?
  /^Bearer ([A-Za-z0-9_-]{43,128})$/i.exec(authorization)?.[1] : null;
 return token?createHash('sha256').update(token).digest('hex'):null;
}

export async function loadPrivateWorkspacePolicy(filename) {
 if(typeof filename!=='string'||!isAbsolute(filename))throw invalid();
 const root=await privateRoot(dirname(filename));
 const bytes=await boundedRead(join(root,basename(filename)));
 if(bytes.length>65536)throw invalid();
 return parsePrivateWorkspacePolicy(JSON.parse(bytes.toString('utf8')));
}
