import {maxItchCaptureBytes,readNasdaqItchFrames,streamLengthPrefixedRecords} from './nasdaq-itch.mjs';

const headerSize=20;
const endSession=65535;
const maxSequence=18446744073709551615n;

// The local file retains complete downstream datagrams, each prefixed by its
// two-byte big-endian datagram length. This outer framing belongs to ResearchOS.
function createTransport(){
 let packetCount=0,messageCount=0,sessionRaw=null,session=null;
 let firstSequence=null,expected=null,endOfSession=false;
 function consume(packet){
  const length=packet.length;
  packetCount++;
  const label=packet.toString('latin1',0,10);
  const sequence=packet.readBigUInt64BE(10);
  const count=packet.readUInt16BE(18);
  if(sessionRaw===null){
   sessionRaw=label;
   session=label.replace(/ +$/,'');
   if(!/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,9}$/.test(session)||sequence<1n)throw new Error('Invalid MoldUDP64 session');
   expected=sequence;
  }
  if(label!==sessionRaw)throw new Error('MoldUDP64 capture crosses sessions');
  if(sequence!==expected)throw new Error('MoldUDP64 packet sequence discontinuity');
  if(count===0||count===endSession){
   if(length!==headerSize||endOfSession&&count!==endSession)throw new Error('Invalid MoldUDP64 control datagram');
   if(count===endSession)endOfSession=true;
   return null;
  }
  if(endOfSession||length===headerSize)throw new Error('Unexpected MoldUDP64 data after session end or without payload');
  const payload=packet.subarray(headerSize);
  let observed=0;
  for(const frame of readNasdaqItchFrames(payload))observed=frame.ordinal;
  if(observed!==count)throw new Error('MoldUDP64 message count does not match its datagram');
  if(firstSequence===null)firstSequence=sequence;
  expected+=BigInt(count);
  if(expected>maxSequence)throw new Error('MoldUDP64 sequence exceeds its supported range');
  messageCount+=count;
  return payload;
 }
 function finish(){
  if(firstSequence===null)throw new Error('MoldUDP64 capture contains no ITCH messages');
  return {session,packetCount,messageCount,firstSequence:String(firstSequence),
   lastSequence:String(expected-1n),endOfSession};
 }
 return {consume,finish};
}

export function decodeMoldUdpCapture(bytes) {
 if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>maxItchCaptureBytes)throw new Error('Expected a bounded MoldUDP64 capture');
 const transport=createTransport(),payloads=[];
 let offset=0;
 while(offset<bytes.length){
  if(offset+2>bytes.length)throw new Error('Truncated MoldUDP64 datagram length');
  const length=bytes.readUInt16BE(offset);
  const end=offset+2+length;
  if(length<headerSize||end>bytes.length)throw new Error('Truncated MoldUDP64 datagram');
  const payload=transport.consume(bytes.subarray(offset+2,end));
  if(payload)payloads.push(payload);
  offset=end;
 }
 return {bytes:Buffer.concat(payloads),transport:transport.finish()};
}

export function streamMoldUdpCapture(chunks){
 const transport=createTransport();
 async function* payloads(){
  for await(const packet of streamLengthPrefixedRecords(chunks,{min:headerSize,max:65535,label:'MoldUDP64 datagram'})){
   const payload=transport.consume(packet);
   if(payload)yield payload;
  }
 }
 return {payloads:payloads(),finish:transport.finish};
}
