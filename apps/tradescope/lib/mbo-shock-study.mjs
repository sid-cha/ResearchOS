import {createMboDataset} from './mbo-dataset.mjs';
import {runMboScenario} from './mbo-scenario.mjs';

const parameters = ['seed','cycles','depthLossBps','extraSpreadTicks','orderQuantity','feeBps'];

function whole(value, low, high, label) {
 if (!Number.isSafeInteger(value) || value < low || value > high) {
  throw new Error(label+' must be a whole number from '+low+' to '+high);
 }
 return value;
}

function checked(options) {
 if (!options || typeof options !== 'object' || Array.isArray(options) ||
     Object.keys(options).some(key => !parameters.includes(key))) throw new Error('Invalid synthetic shock configuration');
 return {
  seed:whole(options.seed ?? 1,0,4294967295,'Seed'),
  cycles:whole(options.cycles ?? 18,12,60,'Cycles'),
  depthLossBps:whole(options.depthLossBps ?? 7500,0,9900,'Depth loss'),
  extraSpreadTicks:whole(options.extraSpreadTicks ?? 8,0,200,'Added spread'),
  orderQuantity:whole(options.orderQuantity ?? 100,1,10000,'Order quantity'),
  feeBps:whole(options.feeBps ?? 5,0,10000,'Commission')
 };
}

function generate(config, shocked) {
 const {seed,cycles,depthLossBps,extraSpreadTicks} = config;
 const phase = Math.floor(cycles/3);
 const recovery = Math.floor(cycles/3);
 let state = seed >>> 0;
 const draw = max => {
  state = (Math.imul(1664525,state)+1013904223) >>> 0;
  return state % max;
 };
 const origin = 1736173800000000000n;
 const events = [];
 const cycleEnds = [];
 const push = (offset,event) => events.push({
  sequence:events.length+1,eventTimeNs:String(origin+BigInt(offset)*1000000n),...event
 });
 const quote = (action,orderId,side,priceTicks,quantity) => ({action,orderId,side,priceTicks,quantity});
 push(0,{action:'reset'});
 for(let cycle=0;cycle<cycles;cycle++){
  const offset = cycle*1000;
  const severity = shocked && cycle >= phase ? Math.max(0,recovery-(cycle-phase)) : 0;
  const contraction = Math.floor(depthLossBps*severity/recovery);
  const widening = Math.floor(extraSpreadTicks*severity/recovery);
  const depth = () => Math.max(2,Math.floor((250+draw(101))*(10000-contraction)/10000));
  const bid = depth(), ask = depth();
  const action = cycle === 0 ? 'add' : 'replace';
  push(offset+100,quote(action,'1','bid',10000-Math.floor(widening/2),bid));
  push(offset+200,quote(action,'2','ask',10002+Math.ceil(widening/2),ask));
  const trade = 1+draw(25);
  if(cycle%4===0){
   const takeAsk = cycle%8===0;
   push(offset+300,{action:'execute',orderId:takeAsk?'2':'1',quantity:Math.min(trade,(takeAsk?ask:bid)-1)});
  }
  cycleEnds.push(events.at(-1).sequence);
 }
 const dataset = createMboDataset({
  schemaVersion:1,datasetId:shocked ? 'synthetic-shock-'+seed+'-'+cycles+'-'+depthLossBps+'-'+extraSpreadTicks :
   'synthetic-control-'+seed+'-'+cycles,
  source:{kind:'synthetic',description:shocked ? 'Seeded quote stream with a modeled depth and spread shock.' :
   'Seeded matched quote stream without the modeled shock.',permittedUse:'offline-research-and-demonstration'},
  instrument:{id:'SYNTH:SHOCK',symbol:'SHOCK',venue:'SYNTH',currency:'USD',tickSize:'0.01'},
  session:{startsAt:'2025-01-06T14:30:00Z',endsAt:'2025-01-06T14:31:00Z'},events
 });
 return {dataset, cycleEnds, phase, recovery};
}

function experimentSummary(report) {
 const fills = report.journal.flatMap(row=>row.fills);
 const quantity = fills.reduce((sum,row)=>sum+row.quantity,0);
 return {
  ...report, fillsSummary:{
   filledQuantity:quantity,
   averageFillPriceTicks:quantity ? fills.reduce((sum,row)=>sum+row.priceTicks*row.quantity,0)/quantity : null
  }
 };
}

export async function runMboShockStudy(options, cli) {
 const configuration = checked(options);
 const baseline = generate(configuration,false);
 const shock = generate(configuration,true);
 const execute = fixture => runMboScenario(fixture.dataset,{
  initialCashTicks:'100000000000',
  orders:fixture.cycleEnds.slice(fixture.phase,fixture.phase+fixture.recovery).map(sequence=>({
   sequence,side:'buy',quantity:configuration.orderQuantity,feeBps:configuration.feeBps
  }))
 },cli).then(experimentSummary);
 const controlReport = await execute(baseline);
 const shockReport = await execute(shock);
 const {fillsSummary:controlFills} = controlReport, {fillsSummary:shockFills} = shockReport;
 return {
  schemaVersion:1, kind:'synthetic-mbo-shock-comparison', generatorVersion:'lcg-quote-shock-v1', configuration,
  shockStartsAtCycle:shock.phase+1, recoveryCycles:shock.recovery,
  control:controlReport, shock:shockReport,
  difference:{
   filledQuantity:shockFills.filledQuantity-controlFills.filledQuantity,
   averageFillPriceTicks:shockFills.averageFillPriceTicks === null || controlFills.averageFillPriceTicks === null ?
    null : shockFills.averageFillPriceTicks-controlFills.averageFillPriceTicks
  },
  assumptions:['Identical seeded depth draws and submission cycles across both synthetic feeds.',
   'Shock reduces displayed quantity and widens the spread, with linear recovery in cycle time.',
   'No provider observations, order routing, market-impact calibration or statistical inference.']
 };
}

export function loadFixedShockFixture(shocked) {
 return generate(checked({seed:17}),shocked).dataset;
}
