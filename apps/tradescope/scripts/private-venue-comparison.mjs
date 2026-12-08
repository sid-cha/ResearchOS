import {basename,dirname,join,resolve} from 'node:path';
import {boundedRead,privateRoot} from '../lib/private-mbo-store.mjs';
import {comparePrivateVenueQuotes} from '../lib/private-venue-comparison.mjs';

try{
 const args=process.argv.slice(2);
 if(args.length!==3)throw new Error('Usage: private-venue-comparison.mjs NASDAQ_SAMPLES IEX_OBSERVATIONS CONFIG');
 const [nasdaq,iex,config]=await Promise.all(args.map(async filename=>{
  const absolute=resolve(filename);
  return JSON.parse(await boundedRead(join(await privateRoot(dirname(absolute)),basename(absolute))));
 }));
 const report=comparePrivateVenueQuotes(nasdaq,iex,config);
 process.stdout.write(JSON.stringify(report)+'\n');
 if(!report.paired)process.exitCode=1;
}catch(error){
 process.stderr.write('Private venue comparison failed: '+(error.code??error.message)+'\n');
 process.exitCode=1;
}
