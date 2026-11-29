/** Internal emulator proof only. No network, client-supplied decoder, or live R2 credentials.
 * Caller must supply an authenticated server-owned reader of the original object.
 * Strict PNG/JPEG subset: reject ambiguous orientation/animation and unsupported sources. */
import {createHash} from 'node:crypto';
const fail=code=>{throw Error(code)};
const safeSegment=v=>typeof v==='string'&&/^[A-Za-z0-9._-]{1,140}$/.test(v)&&v!=='.'&&v!=='..';
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const MAX_BYTES=25*1024*1024, MAX_PIXELS=40_000_000;
function dimensionsOK(w,h){
 if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<2||h<2||w>16000||h>16000||w*h>MAX_PIXELS)fail('ASSET_DIMENSION_LIMIT');
 return {width:w,height:h};
}
function pngDimensions(b){
 if(b.length<45||!b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))fail('ASSET_INVALID_PNG');
 let off=8,dim=null,data=false,end=false;
 while(off+12<=b.length){
  const size=b.readUInt32BE(off),kind=b.toString('ascii',off+4,off+8),next=off+12+size;
  if(next>b.length||size>MAX_BYTES)fail('ASSET_INVALID_PNG');
  if(!dim&&kind!=='IHDR')fail('ASSET_INVALID_PNG');
  if(kind==='IHDR'){
   if(dim||size!==13)fail('ASSET_INVALID_PNG');
   dim=dimensionsOK(b.readUInt32BE(off+8),b.readUInt32BE(off+12));
  }
  if(['eXIf','acTL','fcTL','fdAT'].includes(kind))fail('ASSET_ORIENTATION_OR_ANIMATION');
  if(kind==='IDAT')data=true;
  if(kind==='IEND'){if(size!==0||next!==b.length)fail('ASSET_INVALID_PNG');end=true;break;}
  off=next;
 }
 if(!dim||!data||!end)fail('ASSET_INVALID_PNG');
 return dim;
}
function jpegDimensions(b){
 if(b.length<12||b.readUInt16BE(0)!==0xffd8||b.readUInt16BE(b.length-2)!==0xffd9)fail('ASSET_INVALID_JPEG');
 let off=2,dim=null;
 while(off<b.length-2){
  if(b[off++]!==0xff)fail('ASSET_INVALID_JPEG');
  while(b[off]===0xff)off++;
  const marker=b[off++];
  if(marker===0xda){if(!dim)fail('ASSET_INVALID_JPEG');return dim;}
  if(marker===0xd9||marker===0x00||marker===0xd8||marker===0x01||marker>=0xd0&&marker<=0xd7)fail('ASSET_INVALID_JPEG');
  if(off+2>b.length)fail('ASSET_INVALID_JPEG');
  const n=b.readUInt16BE(off);
  if(n<2||off+n>b.length)fail('ASSET_INVALID_JPEG');
  // Reject EXIF/XMP orientation ambiguity; a later compatibility path must normalize it.
  if(marker===0xe1)fail('ASSET_ORIENTATION_OR_ANIMATION');
  if([0xc0,0xc1,0xc2].includes(marker)){
   if(dim||n<8)fail('ASSET_INVALID_JPEG');
   dim=dimensionsOK(b.readUInt16BE(off+5),b.readUInt16BE(off+3));
  }else if([0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker))fail('ASSET_UNSUPPORTED_JPEG');
  off+=n;
 }
 fail('ASSET_INVALID_JPEG');
}
export async function verifyFloorOriginal({projectId,floor,readOriginal,decodeOriginal}){
 if(typeof readOriginal!=='function'||typeof decodeOriginal!=='function')fail('ASSET_SERVER_READER_REQUIRED');
 if(!safeSegment(projectId)||!safeSegment(floor?.id)||floor.storageProvider!=='r2'||floor.imageOfflineStale)fail('ASSET_UNSUPPORTED_SOURCE');
 const owner=floor.imageAssetOwnerFloorId||floor.id;
 if(!safeSegment(owner)||!Number.isSafeInteger(floor.imageRevision)||floor.imageRevision<=0||floor.imageRevision!==floor.imageCloudRevision)fail('ASSET_STALE_SOURCE');
 const sha=floor.storageMd5Hash, size=floor.imageFileSize, path=floor.storagePath;
 if(!hex(sha)||!Number.isSafeInteger(size)||size<12||size>MAX_BYTES)fail('ASSET_METADATA_INVALID');
 const ext=floor.imageMimeType==='image/png'?'png':floor.imageMimeType==='image/jpeg'?'jpg':null;
 if(!ext)fail('ASSET_UNSUPPORTED_FORMAT');
 const expected='projects/'+projectId+'/floor-plans/'+owner+'/original.'+sha+'.'+ext;
 if(path!==expected||floor.imageAssetId!=='floor-plan-asset:r2:'+expected)fail('ASSET_POINTER_MISMATCH');
 const object=await readOriginal(expected);
 if(!object||!Buffer.isBuffer(object.bytes)||object.bytes.length!==size||object.mimeType!==floor.imageMimeType)fail('ASSET_BYTES_MISMATCH');
 const bytes=object.bytes;
 if(createHash('sha256').update(bytes).digest('hex')!==sha)fail('ASSET_HASH_MISMATCH');
 const header=ext==='png'?pngDimensions(bytes):jpegDimensions(bytes);
 // Decode real pixels using the trusted server decoder after bounded header checks.
 const decoded=await decodeOriginal(bytes);
 const dim=dimensionsOK(decoded?.width,decoded?.height);
 if(dim.width!==header.width||dim.height!==header.height)fail('ASSET_DECODE_DIMENSION_MISMATCH');
 return {width:dim.width,height:dim.height,sha256:sha,storagePath:path,imageRevision:floor.imageRevision};
}
