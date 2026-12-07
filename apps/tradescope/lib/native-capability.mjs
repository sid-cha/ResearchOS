import {execFile} from 'node:child_process';

export function createNativeCapabilityProbe({cli, args=['--capabilities'], engine, decode}) {
 let pending;
 let expiresAt = 0;
 return () => {
  if (pending && Date.now() < expiresAt) return pending;
  expiresAt = Date.now() + 30000;
  pending = new Promise(resolve => {
   execFile(cli,args,{timeout:2000,maxBuffer:16384,windowsHide:true},(error, stdout) => {
    const unavailable = reason => resolve({engine,status:'unavailable',reason});
    if (error) return unavailable(error.code === 'ENOENT' || error.code === 'EACCES' ? 'binary-unavailable' : 'probe-failed');
    try {
     const output = JSON.parse(stdout);
     if (output.schemaVersion !== 1 || output.engine !== engine ||
         !/^\d+\.\d+\.\d+$/.test(output.engineVersion ?? '')) return unavailable('unsupported-protocol');
     const details = decode(output);
     if (!details) return unavailable('unsupported-protocol');
     resolve({engine,status:'available',engineVersion:output.engineVersion,...details});
    } catch { unavailable('unsupported-protocol'); }
   });
  });
  return pending;
 };
}
