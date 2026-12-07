// Nasdaq TotalView-ITCH 5.0 payload sizes. The operator capture envelope
// prefixes every payload with its unsigned two-byte big-endian byte length.
const messageBytes=Object.freeze({S:12,R:39,H:25,Y:20,L:26,V:35,W:12,K:28,J:35,h:21,
 A:36,F:40,E:31,C:36,X:23,D:19,U:35,P:44,Q:40,B:19,I:50,N:20,O:48});
const dayNanoseconds=86400000000000;
export const maxItchCaptureBytes=16*1024*1024;
const character=(frame,index)=>String.fromCharCode(frame[index]);
const reference=(frame,offset)=>frame.readBigUInt64BE(offset).toString();

function orderSide(frame,index) {
 const side=character(frame,index);
 if(side!=='B'&&side!=='S')throw new Error('Invalid ITCH order side');
 return side==='B'?'bid':'ask';
}

export function* readNasdaqItchFrames(bytes) {
 if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>maxItchCaptureBytes) {
  throw new Error('Expected an uncompressed ITCH capture of at most 16 MiB');
 }
 let offset=0,ordinal=0;
 while(offset<bytes.length) {
  if(offset+2>bytes.length)throw new Error('Truncated ITCH capture length');
  const length=bytes.readUInt16BE(offset);
  const end=offset+2+length;
  if(length<11||end>bytes.length)throw new Error('Malformed or truncated ITCH capture frame');
  const frame=bytes.subarray(offset+2,end);
  const type=character(frame,0);
  if(!Object.hasOwn(messageBytes,type)||length!==messageBytes[type])throw new Error('Unsupported ITCH message type or size');
  const nanoseconds=frame.readUIntBE(5,6);
  if(nanoseconds>=dayNanoseconds)throw new Error('ITCH timestamp exceeds the day');
  const header={ordinal:++ordinal,type,nanoseconds,locate:frame.readUInt16BE(1)};
  offset=end;
  switch(type) {
   case 'S':
    yield {...header,systemEvent:character(frame,11)};
    break;
   case 'R':
    yield {...header,symbol:frame.toString('latin1',11,19).replace(/ +$/,'')};
    break;
   case 'A':case 'F':
    yield {...header,orderId:reference(frame,11),side:orderSide(frame,19),quantity:frame.readUInt32BE(20),
     symbol:frame.toString('latin1',24,32).replace(/ +$/,''),price:frame.readUInt32BE(32)};
    break;
   case 'U':
    yield {...header,orderId:reference(frame,11),replacementId:reference(frame,19),
     quantity:frame.readUInt32BE(27),price:frame.readUInt32BE(31)};
    break;
   case 'E':case 'X':
    yield {...header,orderId:reference(frame,11),quantity:frame.readUInt32BE(19)};
    break;
   case 'C':
    yield {...header,orderId:reference(frame,11),quantity:frame.readUInt32BE(19),
     printable:character(frame,31),executionPrice:frame.readUInt32BE(32)};
    break;
   case 'D':
    yield {...header,orderId:reference(frame,11)};
    break;
   default:
    yield header;
  }
 }
}
