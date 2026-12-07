import {verifyPrivateWorkspaceAudit} from '../lib/private-workspace-audit.mjs';

try {
 const [path,expected,...extra]=process.argv.slice(2);
 if(!path||extra.length||expected!==undefined&&!/^[a-f0-9]{64}$/.test(expected)) {
  throw new Error('Usage: private-workspace-audit.mjs AUDIT_JSONL [EXPECTED_HEAD_SHA256]');
 }
 const verified=await verifyPrivateWorkspaceAudit(path);
 const matched=expected===undefined?null:verified.head===expected;
 process.stdout.write(JSON.stringify({...verified,matched},null,2)+'\n');
 if(matched===false)process.exitCode=1;
} catch(error) {
 process.stderr.write('Private workspace audit failed: '+(error instanceof SyntaxError?'Invalid audit record':error.code??error.message)+'\n');
 process.exitCode=1;
}
