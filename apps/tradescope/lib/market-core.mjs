import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {fault} from './research-provider.mjs';

export function defaultMarketCoreBinary() {
 const binary = process.platform === 'win32' ? 'market_core_cli.exe' : 'market_core_cli';
 return process.env.MARKET_CORE_CLI_PATH ||
  fileURLToPath(new URL('../../../engines/market-core/build/' + binary, import.meta.url));
}

export function reconstructMbo(cliPath, input, events) {
 const cutoffs = events.map(event => String(event.sequence));
 const args = cutoffs.length === 1 ? cutoffs : ['--frames', ...cutoffs];
 return new Promise((resolve, reject) => {
  const child = execFile(cliPath, args, {timeout: 5000, maxBuffer: 8 * 1024 * 1024, windowsHide:true}, (error, stdout) => {
   if (error?.code === 'ENOENT' || error?.code === 'EACCES') {
    return reject(fault('Build the MarketCore CLI to use order book replay on this server.', 503));
   }
   try {
    if (error) throw error;
    const books = stdout.trim().split('\n').map(line => JSON.parse(line));
    if (books.length !== events.length || books.some((book, index) =>
     book.sequence !== events[index].sequence || book.eventTimeNs !== events[index].eventTimeNs ||
     !['ready', 'awaiting_reset'].includes(book.status) || !Array.isArray(book.bids) || !Array.isArray(book.asks)
    )) throw new Error('Unexpected MarketCore output');
    resolve(books);
   } catch {
    reject(fault('MarketCore could not reconstruct the selected snapshot.', 502));
   }
  });
  // The engine can close stdin once it reaches the last requested frame.
  child.stdin.on('error', () => {});
  child.stdin.end(input);
 });
}
