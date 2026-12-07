import {fileURLToPath} from 'node:url';
import {createMarketCoreCapabilityProbe} from './market-core.mjs';
import {createNativeCapabilityProbe} from './native-capability.mjs';
import {createPrivateArchiveCapabilityProbe} from './private-mbo-archive.mjs';

function quantBinary(name) {
 const extension = process.platform === 'win32' ? '.exe' : '';
 return fileURLToPath(new URL('../../../engines/quant-core/build/' + name + extension, import.meta.url));
}

export function createResearchEngineCatalog({env = process.env} = {}) {
 const market = createMarketCoreCapabilityProbe(env.MARKET_CORE_CLI_PATH || undefined);
 const archive = createPrivateArchiveCapabilityProbe(env.PRIVATE_MBO_PYTHON || 'python3');
 const quant = createNativeCapabilityProbe({
  cli:env.QUANT_CORE_CLI_PATH || quantBinary('quant_core_cli'),engine:'quant-core-cpp',
  decode:result => result.protocolVersion === 1 && result.feature === 'ohlcv-predictive-baseline' ?
   {protocolVersion:1} : null
 });
 const series = createNativeCapabilityProbe({
  cli:env.QUANT_SERIES_CLI_PATH || quantBinary('quant_series_cli'),engine:'quant-core-cpp',
  decode:result => Array.isArray(result.operations) && result.operations.includes('rollingStatistics') &&
   Number.isSafeInteger(result.maxValues) && result.maxValues > 0 ? {maxValues:result.maxValues} : null
 });
 const engines = [
  {id:'market-reconstruction',label:'Order book reconstruction',fallbackAvailable:false,probe:market},
  {id:'ohlcv-predictive-baseline',label:'OHLCV research baseline',fallbackAvailable:true,probe:quant},
  {id:'quant-series',label:'QuantCore time series',fallbackAvailable:false,probe:series},
  {id:'private-mbo-archive',label:'Private Arrow/Parquet and DuckDB runtime',fallbackAvailable:false,probe:archive}
 ];
 return async () => ({
  schemaVersion:1,
  engines:await Promise.all(engines.map(async ({id,label,fallbackAvailable,probe}) => ({
   id,label,fallbackAvailable,...await probe()
  })))
 });
}
