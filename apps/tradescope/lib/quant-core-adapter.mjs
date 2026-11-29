/**
 * Adapter for the native QuantCore C++ engine with automatic JS fallback.
 * Preserves identical output contracts and deterministic abstention semantics.
 */
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
 evaluatePredictiveBaseline,
 PREDICTIVE_INTERVALS,
 DEFAULT_NEUTRAL_BAND_BPS,
 DEFAULT_MIN_SAMPLES
} from './predictive-baseline.mjs';

const HERE=path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CLI_PATH=path.resolve(HERE,'../../../engines/quant-core/build',process.platform==='win32'?'quant_core_cli.exe':'quant_core_cli');

async function exists(filePath){
 try{await fs.access(filePath);return true;}catch{return false;}
}

function runCli(cliPath,inputText,timeoutMs=2000){
 return new Promise((resolve,reject)=>{
  const child=spawn(cliPath,[],{stdio:['pipe','pipe','pipe']});
  let stdout='',stderr='',settled=false;
  const timer=setTimeout(()=>{
   if(!settled){settled=true;child.kill();reject(new Error('QuantCore CLI timed out'));}
  },timeoutMs);
  child.stdout.on('data',chunk=>{stdout+=chunk;});
  child.stderr.on('data',chunk=>{stderr+=chunk;});
  child.on('error',err=>{if(!settled){settled=true;clearTimeout(timer);reject(err);}});
  child.on('close',code=>{
   if(settled)return;
   settled=true;clearTimeout(timer);
   if(code!==0)return reject(new Error(stderr||`QuantCore CLI exited with ${code}`));
   try{resolve(JSON.parse(stdout));}catch(err){reject(err);}
  });
  child.stdin.end(inputText);
 });
}

export async function evaluateWithQuantCore(bars,{
 symbol=null,
 interval='5Min',
 feedScope='single-venue IEX',
 neutralBandBps=DEFAULT_NEUTRAL_BAND_BPS,
 minSamples=DEFAULT_MIN_SAMPLES,
 cliPath=process.env.QUANT_CORE_CLI_PATH||DEFAULT_CLI_PATH,
 enableNative=true
}={}){
 const jsResult=evaluatePredictiveBaseline(bars,{symbol,interval,feedScope,neutralBandBps,minSamples});
 const stepMs=PREDICTIVE_INTERVALS[interval];
 if(!enableNative||!stepMs||!Array.isArray(bars)||bars.length<2||!(await exists(cliPath))){
  return {engine:'js-reference',result:jsResult};
 }
 try{
  const lines=[`${stepMs} ${neutralBandBps} ${minSamples}`];
  for(const b of bars){
   const ts=Date.parse(b.time);
   if(!Number.isFinite(ts))return {engine:'js-reference',result:jsResult};
   lines.push(`${ts} ${b.open} ${b.high} ${b.low} ${b.close} ${b.volume}`);
  }
  const nativeOut=await runCli(cliPath,lines.join('\n')+'\n');
  // Merge native horizon counts/rates into the canonical contract
  const mergedHorizons=jsResult.horizons.map((h,idx)=>{
   const nh=nativeOut.horizons?.[idx];
   if(!nh||nh.horizon!==h.horizon)return h;
   return {...h,n:nh.n,up:nh.up,down:nh.down,neutral:nh.neutral,abstained:nh.abstained,
    upRate:nh.n>0?nh.upRate:null,downRate:nh.n>0?nh.downRate:null,neutralRate:nh.n>0?nh.neutralRate:null,
    unconditional:{...h.unconditional,n:nh.unconditionalN,upRate:nh.unconditionalN>0?nh.unconditionalUpRate:null}};
  });
  return {
   engine:'quant-core-cpp',
   result:{...jsResult,latestPattern:nativeOut.latestPattern??jsResult.latestPattern,horizons:mergedHorizons}
  };
 }catch{
  return {engine:'js-reference',result:jsResult};
 }
}
