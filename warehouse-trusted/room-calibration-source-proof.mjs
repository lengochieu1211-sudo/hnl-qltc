/** QA ONLY: read a content-addressed original from a trusted server-side adapter.
 * No HTTP route, no user-selected URL, no deployed R2 client, no business writes.
 * The native decoder is already in the root QA lockfile as an optional PDF dependency.
 */
import {createHash} from 'node:crypto';
import {loadImage} from '@napi-rs/canvas';
const fail=code=>{throw Error(code)};
const sha=b=>createHash('sha256').update(b).digest('hex');
const safeId=s=>typeof s==='string'&&/^[A-Za-z0-9._-]{1,140}$/.test(s)&&s!=='.'&&s!=='..';
const MAX_BYTES=25*1024*1024,MAX_PIXELS=24000000,MAX_EDGE=12000;
function checkDims(w,h){
 if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<2||h<2||w>MAX_EDGE||h>MAX_EDGE||w*h>MAX_PIXELS)fail('SOURCE_DIMENSIONS_LIMIT');
 return {width:w,height:h};
}
// Conservative header preflight bounds decoded memory; the actual decoder must also agree.
function png(b){
 if(b.length<45||!b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||b.readUInt32BE(8)!==13||b.toString('ascii',12,16)!=='IHDR')fail('SOURCE_IMAGE_HEADER');
 const d=checkDims(b.readUInt32BE(16),b.readUInt32BE(20));
 let p=8,end=false,data=false;
 while(p+12<=b.length){
  const n=b.readUInt32BE(p),tag=b.toString('ascii',p+4,p+8);
  if(n>b.length-p-12)fail('SOURCE_IMAGE_HEADER');
  if(['eXIf','acTL','fcTL','fdAT'].includes(tag))fail('SOURCE_ORIENTATION_OR_ANIMATION_REVIEW');
  if(tag==='IDAT')data=true;
  p+=12+n;
  if(tag==='IEND'){if(n!==0||p!==b.length)fail('SOURCE_IMAGE_HEADER');end=true;break;}
 }
 if(!end||!data)fail('SOURCE_IMAGE_HEADER');return d;
}
function jpeg(b){
 if(b.length<16||b.readUInt16BE(0)!==0xffd8||b.readUInt16BE(b.length-2)!==0xffd9)fail('SOURCE_IMAGE_HEADER');
 let p=2,d=null;
 while(p+4<=b.length){
  if(b[p++]!==255)fail('SOURCE_IMAGE_HEADER');
  while(p<b.length&&b[p]===255)p++;
  const m=b[p++];
  if(m===0xda){if(!d)fail('SOURCE_IMAGE_HEADER');return d;}
  if(m===0xd9||m===0xd8||m===0||m===1||(m>=0xd0&&m<=0xd7)||p+2>b.length)fail('SOURCE_IMAGE_HEADER');
  const n=b.readUInt16BE(p);
  if(n<2||p+n>b.length)fail('SOURCE_IMAGE_HEADER');
  if(m===0xe1&&b.toString('ascii',p+2,p+8)==='Exif\0\0')fail('SOURCE_ORIENTATION_OR_ANIMATION_REVIEW');
  if([0xc0,0xc1,0xc2].includes(m)){
   if(d||n<8)fail('SOURCE_IMAGE_HEADER');
   d=checkDims(b.readUInt16BE(p+5),b.readUInt16BE(p+3));
  }else if([0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(m))fail('SOURCE_IMAGE_FORMAT_REVIEW');
  p+=n;
 }
 fail('SOURCE_IMAGE_HEADER');
}
function webp(b){
 if(b.length<26||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WEBP'||b.readUInt32LE(4)+8!==b.length)fail('SOURCE_IMAGE_HEADER');
 let p=12,canvas=null,frame=null;
 const u24=i=>b[i]+b[i+1]*256+b[i+2]*65536;
 while(p+8<=b.length){
  const tag=b.toString('ascii',p,p+4),n=b.readUInt32LE(p+4),q=p+8;
  if(n>b.length-q||q+n+(n%2)>b.length)fail('SOURCE_IMAGE_HEADER');
  if(['EXIF','ANIM','ANMF'].includes(tag))fail('SOURCE_ORIENTATION_OR_ANIMATION_REVIEW');
  if(tag==='VP8X'){
   if(canvas||n!==10||(b[q]&0x0a))fail('SOURCE_ORIENTATION_OR_ANIMATION_REVIEW');
   canvas=checkDims(u24(q+4)+1,u24(q+7)+1);
  }else if(tag==='VP8 '){
   if(frame||n<10||(b[q]&1)||b[q+3]!==157||b[q+4]!==1||b[q+5]!==42)fail('SOURCE_IMAGE_HEADER');
   frame=checkDims(b.readUInt16LE(q+6)&0x3fff,b.readUInt16LE(q+8)&0x3fff);
  }else if(tag==='VP8L'){
   if(frame||n<5||b[q]!==47)fail('SOURCE_IMAGE_HEADER');
   const v=b.readUInt32LE(q+1);
   frame=checkDims((v&16383)+1,((v>>>14)&16383)+1);
  }
  p=q+n+(n%2);
 }
 if(p!==b.length||!frame||canvas&&(canvas.width!==frame.width||canvas.height!==frame.height))fail('SOURCE_IMAGE_HEADER');
 return frame;
}
export async function verifyOriginalFloorAsset({projectId,floor,readTrustedObject}){
 if(typeof readTrustedObject!=='function'||!safeId(projectId)||!safeId(floor?.id)||!safeId(floor?.imageAssetOwnerFloorId))fail('SOURCE_READER_OR_ID_REQUIRED');
 if(floor.storageProvider!=='r2'||floor.imageUploadState!=='ready'||floor.imageOfflineStale||!Number.isSafeInteger(floor.imageRevision)||floor.imageRevision<=0||floor.imageRevision!==floor.imageCloudRevision)fail('SOURCE_NOT_READY');
 const path=String(floor.storagePath||''),prefix='projects/'+projectId+'/floor-plans/'+floor.imageAssetOwnerFloorId+'/original.';
 if(!path.startsWith(prefix))fail('SOURCE_PATH_MISMATCH');
 const match=/^([a-f0-9]{64})\.(png|jpg|jpeg|webp)$/.exec(path.slice(prefix.length));
 if(!match||floor.imageAssetId!=='floor-plan-asset:r2:'+path||floor.cloudFileId!=='r2:'+path||floor.imageUrl!=='cloud-floorplan:r2:'+path)fail('SOURCE_IDENTITY_MISMATCH');
 const hash=match[1],format=match[2]==='jpeg'?'jpg':match[2];
 const mime={png:'image/png',jpg:'image/jpeg',webp:'image/webp'}[format];
 if(floor.storageMd5Hash!==hash||floor.imageMimeType!==mime||!Number.isSafeInteger(floor.imageFileSize)||floor.imageFileSize<=0||floor.imageFileSize>MAX_BYTES)fail('SOURCE_METADATA_MISMATCH');
 const input=await readTrustedObject(path,MAX_BYTES);
 if(!(input instanceof Uint8Array)||input.byteLength!==floor.imageFileSize||input.byteLength>MAX_BYTES)fail('SOURCE_SIZE_MISMATCH');
 const b=Buffer.from(input);
 if(sha(b)!==hash)fail('SOURCE_SHA256_MISMATCH');
 const header=({png,jpg:jpeg,webp}[format])(b);
 let image;
 try{image=await loadImage(b);}catch{fail('SOURCE_DECODE_FAILED');}
 const decoded=checkDims(image.width,image.height);
 if(decoded.width!==header.width||decoded.height!==header.height)fail('SOURCE_DIMENSIONS_MISMATCH');
 return {path,sha256:hash,width:decoded.width,height:decoded.height,imageRevision:floor.imageRevision};
}
