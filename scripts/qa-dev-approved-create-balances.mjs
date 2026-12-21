import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createSign, publicEncrypt, constants, createCipheriv, randomBytes, createHash } from 'node:crypto';
import { brotliCompressSync } from 'node:zlib';
import { getWarehouseMaterialKey, isActiveWarehouseLedgerItem, getWarehouseSignedDelta } from '../src/utils/warehouseLedgerMath.ts';
import { normalizeUnit, unitKey } from '../src/utils/unitUtils.ts';
const DEV='hnl-qltc-dev', REPO='lengochieu1211-sudo/hnl-qltc', BRANCH='repair/dev-create-missing-stock-balances-20261221', BASE='f69a4251caa4a422e78c26ee0b72b78f03c45db7';
const root='projects/'+DEV+'/databases/(default)/documents', pageSize=500, maxRows=60000, maxQueries=900, EPS=1e-6;
const recipient="-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAtWsp+XOTsAa5W48Ml/Mp\n7Dul8uA4Bdv8kxK5Q7BDJyMXck2NZxtXKWXlCm+oK9fOFoVK8ZWeRMEpQzClaP09\nbUcDUYpf9qUf58QBWP/UYmaXotjheKRTuqx9RyAAkcvFAbajdSwFiNenhfHb8Pc3\nlT/ZcJaujiA0v+zTDvNpL0d8hjPDObqd3Vjn8E5nrg08sP7D83GwQA27p9HrUGMx\nMkeNaQL4znPdS+le7s8RrHnao6Uz0rLU0KSVhgs695hRtACgpKY+JnqepXf5FriJ\nXmJlnxau0LOHQSGDE2/Uu9WM+Ah97bweDxz2aRobaYZiv4CAN0VEQtTr2xMp9xd+\nbYQrYUo2ZFgfBdsLZGQ7zreYe2gGnGvcpqFwQXgdZAOtGzGNqQ+eN0KAx6tUYKrF\n4tgt2HiZS+lhQVL9dJM1JKTnIWvPVmnOf/4nxaFXyvhY71a7JK+CK8B5kOskfX3w\nH82OjcS3q6H4qIOZYEIYabuCIwYzKy73lTaVogymSGirAgMBAAE=\n-----END PUBLIC KEY-----\n";
const fields={
 projects:['id','name','deleted','deletedAt','archivedAt','archived','canonicalProjectId'],
 inventory:['id','type','itemKind','materialId','materialName','materialKey','unit','quantity','deleted','deletedAt','projectId'],
 inventory_balances:['id','projectId','itemKind','materialId','materialName','unit','onHand','revision','renamedTo'],
 material_norms:['id','materialId','materialName','unit','deleted','deletedAt']
};
const nameKey=x=>String(x||'').trim().toLocaleLowerCase('vi-VN').replace(/\s+/g,' ');
const kind=x=>x.itemKind==='equipment'?'equipment':'material';
const same=(a,b)=>Math.abs(a-b)<=EPS;
const num=x=>typeof x==='number'&&Number.isFinite(x);
const active=x=>isActiveWarehouseLedgerItem(x);
const str=x=>typeof x==='string'&&x.trim()?x.trim():'';
const materialId=n=>{
 if(n.materialId)return String(n.materialId);
 const name=nameKey(n.materialName), u=normalizeUnit(n.unit)||String(n.unit||'').trim().toLocaleLowerCase('vi-VN');
 if(!name||!u)return undefined;
 let h=0x811c9dc5;const s=name+'|'+u;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}
 return 'MAT-LEGACY-'+h.toString(16).padStart(8,'0');
};
function addSet(map,key,value){if(!map.has(key))map.set(key,new Set());map.get(key).add(value)}
const pair=(n,u)=>JSON.stringify([nameKey(n),normalizeUnit(u)||u||'']);
function status(p){if(!p)return 'orphan-project';if(p.deleted===true||p.deletedAt!=null)return 'deleted';if(p.archived===true||p.archivedAt)return 'archived';return 'active'}
function increment(obj,k,n=1){obj[k]=(obj[k]||0)+n}
function sumStats(a,b){for(const [k,v] of Object.entries(b))increment(a,k,v)}
function group(map,key,seed){if(!map.has(key))map.set(key,{key,kind:kind(seed),name:seed.materialName||'',units:new Set(),names:new Set(),ids:new Set(),rawKeys:new Set(),in:0,out:0,rows:0,flags:new Set()});return map.get(key)}
function addRow(g,row,rawKey,delta){g.rows++;g.units.add(unitKey(row.unit));g.names.add(nameKey(row.materialName));if(row.materialId)g.ids.add(String(row.materialId));g.rawKeys.add(rawKey);g[delta>0?'in':'out']+=Math.abs(delta)}
const total=g=>g.in-g.out;
function auditProject(p,pid,ledger,balances,norms){
 const ps=status(p), projectName=p?.name||pid;
 const errors=[], candidates=[], risks=[], stats={ledgerRows:ledger.length,activeRows:0,deletedRows:0,balanceRows:balances.length,normRows:norms.length,activeNorms:0,rawKeys:0,matchedRaw:0,missingPositive:0,missingZero:0,missingNegative:0,stale:0,orphanPositive:0,orphanNonzero:0,zeroOrphan:0,invalidLedgerRows:0,invalidBalanceRows:0,negativeLedgerKeys:0,legacyNoIdRows:0,legacyNoKeyRows:0,storedKeyMismatchRows:0,ambiguousNormPairs:0,aliasCollisionCount:0,unitConflictKeys:0,formUnder:0,formOver:0,formMissingPositive:0,repairCandidates:0};
 const alias=new Map(), normPairs=new Map(), idUnits=new Map(), normList=[];
 for(const n of norms.filter(active)){
  stats.activeNorms++;
  const mid=materialId(n);if(!mid||!str(n.materialName)||!str(n.unit))continue;
  const nid=n.id||n.docId;
  for(const a of [mid,n.materialId,nid,nid?'MAT-'+nid:null].filter(Boolean))addSet(alias,String(a),mid);
  addSet(normPairs,pair(n.materialName,n.unit),mid);
  addSet(idUnits,mid,unitKey(n.unit));
  normList.push({mid,name:n.materialName,unit:n.unit});
 }
 for(const s of normPairs.values())if(s.size>1)stats.ambiguousNormPairs++;
 for(const s of alias.values())if(s.size>1)stats.aliasCollisionCount++;
 const raw=new Map(), ui=new Map(), bMap=new Map(), seenVoucherIds=new Set(), invalidRawKeys=new Set(), unresolved=[];
 function issue(code,key,details={}){errors.push({code,key,...details})}
 for(const r of ledger){
  if(!active(r)){stats.deletedRows++;continue}
  stats.activeRows++;
  const computed=getWarehouseMaterialKey(r);
  const key=str(r.materialKey)||computed;
  if(!str(r.materialKey))stats.legacyNoKeyRows++;
  if(kind(r)==='material'&&!r.materialId)stats.legacyNoIdRows++;
  if(r.materialKey&&r.materialKey!==computed){stats.storedKeyMismatchRows++;issue('STORED_KEY_DIFFERS_COMPUTED',key,{computed});}
  const g=group(raw,key,r);
  if(r.materialKey&&r.materialKey!==computed)g.flags.add('STORED_KEY_DIFFERS_COMPUTED');
  if(r.projectId&&r.projectId!==pid)g.flags.add('PROJECT_ID_MISMATCH');
  if(r.id&&seenVoucherIds.has(r.id)){g.flags.add('DUPLICATE_VOUCHER_ID');issue('DUPLICATE_VOUCHER_ID',key);}
  if(r.id)seenVoucherIds.add(r.id);
  if(r.id&&r.id!==r.docId)g.flags.add('VOUCHER_ID_DOC_MISMATCH');
  let delta;
  try {
   if(!str(r.materialName)||!str(r.unit)||!str(key))throw Error();
   delta=getWarehouseSignedDelta(r);
  } catch {stats.invalidLedgerRows++;invalidRawKeys.add(key);g.flags.add('INVALID_LEDGER');issue('INVALID_LEDGER_ROW',key);continue}
  if(!num(r.quantity))g.flags.add('NONNUMERIC_QUANTITY');
  addRow(g,r,key,delta);
  if(g.kind!==kind(r))g.flags.add('MIXED_ITEM_KIND');
  const k=kind(r), unit=normalizeUnit(r.unit)||r.unit||'', match=normPairs.get(pair(r.materialName,r.unit));
  let mid, flags=[];
  if(k==='material'){
   if(r.materialId){
    const a=alias.get(String(r.materialId));
    if(a?.size>1){flags.push('ALIAS_AMBIGUOUS');mid=String(r.materialId)}
    else mid=a?.size===1?[...a][0]:String(r.materialId);
    if(match?.size===1&&!match.has(mid))flags.push('CATALOG_ID_CONFLICT');
    if(!idUnits.has(mid))flags.push('IDENTITY_NOT_IN_CATALOG');
   }else if(match?.size===1){mid=[...match][0];flags.push('LEGACY_NO_ID')}
   else flags.push(match?.size?'AMBIGUOUS_NAME_UNIT':'NO_UNIQUE_CATALOG_ID');
   if(match?.size>1)flags.push('AMBIGUOUS_NAME_UNIT');
   if(mid&&idUnits.get(mid)?.size>1)flags.push('CATALOG_ID_MULTIPLE_UNITS');
   if(mid&&idUnits.has(mid)&&!idUnits.get(mid).has(unitKey(r.unit)))flags.push('CATALOG_UNIT_CONFLICT');
  }
  const uiKey=JSON.stringify([k,mid||nameKey(r.materialName),unit]);
  const u=group(ui,uiKey,r);
  u.mid=mid||null;u.expectedKey=k==='equipment'||mid?getWarehouseMaterialKey({...r,materialId:mid}):null;
  u.displayUnit=unit;for(const f of flags){u.flags.add(f);if(f!=='LEGACY_NO_ID')g.flags.add(f)}
  addRow(u,r,key,delta);
 }
 for(const b of balances){
  const key=b.docId;
  const invalid=!str(key)||b.id!==key||b.projectId!==pid||!num(b.onHand)||b.onHand<-EPS||!str(b.unit)||!str(b.materialName)||!num(b.revision)||b.revision<1;
  if(invalid){stats.invalidBalanceRows++;issue('INVALID_BALANCE_ROW',key,{onHand:num(b.onHand)?b.onHand:null});}
  if(bMap.has(key))throw Error('DUPLICATE_BALANCE_DOC');
  bMap.set(key,{...b,invalid});
 }
 stats.rawKeys=raw.size;
 for(const [key,g] of raw){
  const b=bMap.get(key), ledgerStock=total(g), invalid=invalidRawKeys.has(key);
  if(g.units.size>1){stats.unitConflictKeys++;g.flags.add('MULTIPLE_UNITS_RAW_KEY');issue('MULTIPLE_UNITS_RAW_KEY',key,{units:[...g.units]});}
  if(g.ids.size>1)g.flags.add('MULTIPLE_MATERIAL_IDS_RAW_KEY');
  if(g.names.size>1)g.flags.add('MULTIPLE_NAMES_RAW_KEY');
  if(b&&g.units.size===1&&!g.units.has(unitKey(b.unit))){g.flags.add('BALANCE_UNIT_CONFLICT');issue('BALANCE_UNIT_CONFLICT',key);}
  if(b&&kind(b)!==g.kind){g.flags.add('BALANCE_KIND_CONFLICT');issue('BALANCE_KIND_CONFLICT',key);}
  if(b?.renamedTo){g.flags.add('BALANCE_REDIRECTED');issue('BALANCE_REDIRECTED_WITH_ACTIVE_LEDGER',key);}
  if(ledgerStock<-EPS){stats.negativeLedgerKeys++;issue('NEGATIVE_LEDGER',key,{ledger:ledgerStock});}
  const context={name:g.name,kind:g.kind,unit:[...g.units].join('|'),in:g.in,out:g.out,ledger:ledgerStock,balance:b&&num(b.onHand)?b.onHand:null,rows:g.rows,flags:[...g.flags]};
  if(!b){
   if(ledgerStock>EPS){stats.missingPositive++;issue('MISSING_POSITIVE_BALANCE',key,context)}
   else if(ledgerStock<-EPS){stats.missingNegative++;issue('MISSING_NEGATIVE_BALANCE',key,context)}
   else {stats.missingZero++;issue('MISSING_ZERO_BALANCE',key,context)}
  }else if(!invalid&&num(b.onHand)&&!same(b.onHand,ledgerStock)){stats.stale++;issue('BALANCE_LEDGER_MISMATCH',key,context)}
  else if(!invalid&&!b.invalid&&!g.flags.size&&!b.renamedTo&&ledgerStock>=-EPS)stats.matchedRaw++;
 }
 for(const [key,b] of bMap){
  if(raw.has(key))continue;
  if(num(b.onHand)&&Math.abs(b.onHand)>EPS){stats.orphanNonzero++;if(b.onHand>EPS)stats.orphanPositive++;issue('ORPHAN_NONZERO_BALANCE',key,{name:b.materialName,unit:b.unit,balance:b.onHand,redirect:b.renamedTo||null})}
  else if(num(b.onHand)) stats.zeroOrphan++;
 }
 for(const u of ui.values()){
  const uiStock=total(u),key=u.expectedKey,b=key?bMap.get(key):null;
  const unsafe=[...u.flags].filter(x=>x!=='LEGACY_NO_ID');
  if(u.rawKeys.size>1)unsafe.push('MULTIPLE_RAW_KEYS');
  if(key&&[...u.rawKeys].some(k=>k!==key))unsafe.push('RAW_KEY_NE_CANONICAL');
  if(!key||unsafe.some(x=>/AMBIGUOUS|NO_UNIQUE|CATALOG_ID_CONFLICT|CATALOG_UNIT_CONFLICT|IDENTITY_NOT_IN_CATALOG|CATALOG_ID_MULTIPLE_UNITS/.test(x))){
   if(Math.abs(uiStock)>EPS)risks.push({code:'IDENTITY_REVIEW',name:u.name,unit:u.displayUnit,key,materialId:u.mid,stock:uiStock,balance:b?.onHand??null,rawKeys:[...u.rawKeys],flags:unsafe});
   continue;
  }
  if(b&&(b.invalid||b.renamedTo||kind(b)!==u.kind||unitKey(b.unit)!==unitKey(u.displayUnit))){unsafe.push('CANONICAL_BALANCE_METADATA_INVALID');if(Math.abs(uiStock)>EPS)risks.push({code:'CANONICAL_METADATA_REVIEW',name:u.name,unit:u.displayUnit,key,materialId:u.mid,stock:uiStock,balance:b?.onHand??null,rawKeys:[...u.rawKeys],flags:unsafe});continue}
  const available=b?.onHand??0;
  if(uiStock-available>EPS&&uiStock>EPS){stats.formUnder++;if(!b)stats.formMissingPositive++;risks.push({code:!b?'FORM_POSITIVE_CANONICAL_MISSING':'FORM_AVAILABLE_BELOW_LEDGER',name:u.name,unit:u.displayUnit,key,materialId:u.mid,stock:uiStock,balance:b?.onHand??null,rawKeys:[...u.rawKeys],flags:unsafe})}
  if(available-uiStock>EPS){stats.formOver++;risks.push({code:'FORM_AVAILABLE_ABOVE_LEDGER',name:u.name,unit:u.displayUnit,key,materialId:u.mid,stock:uiStock,balance:available,rawKeys:[...u.rawKeys],flags:unsafe})}
  // Conservative proposal only, not an executable repair. Exact same raw key,
  // single unit/ID, no conflicting catalog or other candidate balance.
  if(ps==='active'&&uiStock>EPS&&!b&&u.rawKeys.size===1&&u.rawKeys.has(key)&&unsafe.length===0){
   const g=raw.get(key);
   const others=[...bMap.values()].filter(x=>x.docId!==key&&kind(x)===u.kind&&(u.mid&&x.materialId===u.mid||pair(x.materialName,x.unit)===pair(u.name,u.displayUnit)));
   const relatedRaw=[...raw.values()].filter(x=>x.key!==key&&(u.mid&&x.ids.has(u.mid)||x.kind===u.kind&&x.names.has(nameKey(u.name))&&x.units.has(unitKey(u.displayUnit))));
   if(g&&!g.flags.size&&g.units.size===1&&g.names.size===1&&g.ids.size<=1&&same(total(g),uiStock)&&!others.length&&!relatedRaw.length){
     candidates.push({key,kind:u.kind,materialId:u.mid,name:u.name,unit:u.displayUnit,onHand:uiStock,in:g.in,out:g.out,rows:g.rows});
     stats.repairCandidates++;
   }
  }
 }
 return {projectId:pid,projectName,projectStatus:ps,stats,errors,risks,candidates};
}
function selfTest(){
 const p={name:'Synthetic project'}, n={docId:'N1',id:'N1',materialId:'MAT-TEST',materialName:'Synthetic',unit:'Thanh'};
 const r=(id,qty,opts={})=>({docId:id,id,type:'in',itemKind:'material',materialId:n.materialId,materialName:n.materialName,unit:n.unit,quantity:qty,materialKey:'id-mat-test',...opts});
 const b=(onHand,opts={})=>({docId:'id-mat-test',id:'id-mat-test',projectId:'P',itemKind:'material',materialId:n.materialId,materialName:n.materialName,unit:n.unit,onHand,revision:1,...opts});
 let a=auditProject(p,'P',[r('a',200),r('b',50)],[],[n]);
 assert.equal(a.stats.missingPositive,1);assert.equal(a.stats.formMissingPositive,1);assert.equal(a.candidates[0].onHand,250);
 a=auditProject(p,'P',[r('a',200)],[b(100)],[n]);assert.equal(a.stats.stale,1);assert.equal(a.stats.formUnder,1);assert.equal(a.candidates.length,0);
 a=auditProject(p,'P',[r('a',200)],[b(200)],[n]);assert.equal(a.stats.matchedRaw,1);assert.equal(a.errors.length,0);
 a=auditProject(p,'P',[r('a',200,{materialId:undefined,materialKey:undefined})],[],[n]);assert.equal(a.stats.formMissingPositive,1);assert.equal(a.candidates.length,0);
 a=auditProject(p,'P',[r('a',200,{materialId:undefined,materialKey:undefined})],[],[n,{...n,docId:'N2',id:'N2',materialId:'MAT-OTHER'}]);assert(a.risks.some(x=>x.code==='IDENTITY_REVIEW'));assert(!a.candidates.length);
 a=auditProject(p,'P',[r('a',200),r('b',100,{unit:'kg'})],[],[n]);assert.equal(a.stats.unitConflictKeys,1);assert(!a.candidates.length);
 a=auditProject(p,'P',[r('a',200,{deleted:true})],[b(0)],[n]);assert.equal(a.stats.activeRows,0);assert.equal(a.stats.zeroOrphan,1);
 a=auditProject(p,'P',[],[b(100)],[n]);assert.equal(a.stats.orphanNonzero,1);
 a=auditProject({...p,archivedAt:100},'P',[r('a',200)],[],[n]);assert.equal(a.projectStatus,'archived');assert(!a.candidates.length);
 a=auditProject(p,'P',[r('a',100,{type:'out'})],[],[n]);assert.equal(a.stats.negativeLedgerKeys,1);assert(!a.candidates.length);
 a=auditProject(p,'P',[r('a',200)],[b(200,{unit:'kg'})],[n]);assert(a.risks.some(x=>x.code==='CANONICAL_METADATA_REVIEW'));
 a=auditProject(p,'P',[r('a',200)],[b(200,{docId:'id-other',id:'id-other'})],[n]);assert(!a.candidates.length);
 console.log('SELF_TEST_PASS 12 scenarios');
}
const authURL='https://oauth2.googleapis.com/token';
async function token(sa){
 const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const head=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iss:sa.client_email,scope:'https://www.googleapis.com/auth/datastore',aud:authURL,iat:now,exp:now+900});
 const jwt=head+'.'+createSign('RSA-SHA256').update(head).end().sign(sa.private_key,'base64url');
 const r=await fetch(authURL,{method:'POST',redirect:'error',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:jwt}),signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error('TOKEN_HTTP_'+r.status);const j=await r.json();if(!j.access_token)throw Error('TOKEN_MISSING');return j.access_token;
}
function decoded(v){if(!v)return null;if('stringValue'in v)return v.stringValue;if('integerValue'in v)return Number(v.integerValue);if('doubleValue'in v)return Number(v.doubleValue);if('booleanValue'in v)return v.booleanValue;if('timestampValue'in v)return v.timestampValue;if('referenceValue'in v)return v.referenceValue;if('nullValue'in v)return null;return '[non-scalar]'}
function row(d){return {docId:d.name.split('/').at(-1),...Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,decoded(v)]))}}
async function readAudit(sa,options={}){
 const t=await token(sa);let readTime=options.readTime||null,queryCount=0,readCount=0;const counted={projects:0,inventory:0,inventory_balances:0,material_norms:0};
 const ignored={inventory:0,inventory_balances:0,material_norms:0};const coverage={};
 async function query(parent,col,all,cursor,limit,snapshot=true){
  if(!Object.hasOwn(fields,col)||++queryCount>maxQueries||!(parent===root||parent.startsWith(root+'/projects/')&&!parent.slice((root+'/projects/').length).includes('/'))||all&&parent!==root)throw Error('READ_SCOPE_GUARD');
  const structuredQuery={from:[{collectionId:col,allDescendants:all}],select:{fields:fields[col].map(fieldPath=>({fieldPath}))},orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit,...(cursor?{startAt:{values:[{referenceValue:cursor}],before:false}}:{})};
  const r=await fetch('https://firestore.googleapis.com/v1/'+parent+':runQuery',{method:'POST',redirect:'error',headers:{authorization:'Bearer '+t,'content-type':'application/json'},body:JSON.stringify({structuredQuery,...(options.transaction?{transaction:options.transaction}:readTime?{readTime}:{})}),signal:AbortSignal.timeout(45000)});
  if(!r.ok)throw Error('QUERY_HTTP_'+r.status+'_'+col);
  const j=await r.json();if(!Array.isArray(j))throw Error('QUERY_BAD_RESPONSE');
  if(!readTime){readTime=j.findLast(x=>x.readTime)?.readTime;if(!readTime)throw Error('READ_TIME_MISSING')}
  const docs=j.filter(x=>x.document).map(x=>x.document);readCount+=docs.length;if(readCount>maxRows)throw Error('ROW_LIMIT');
  return docs;
 }
 async function scan(parent,col,all,consume){
  let cursor=null;const seen=new Set();
  for(;;){
   const docs=await query(parent,col,all,cursor,pageSize);
   for(const d of docs){
    if(seen.has(d.name)||!d.name.startsWith(root+'/'))throw Error('PAGE_DUPLICATE_OR_INVALID');
    seen.add(d.name);consume(d);counted[col]++;
   }
   if(docs.length<pageSize)break;
   const next=docs.at(-1).name;if(next===cursor)throw Error('PAGINATION_STALLED');cursor=next;
  }
 }
 // First request obtains the server timestamp; repeat all project/stock reads at that exact time.
 await query(root,'projects',false,null,1,false);
 const pMap=new Map(), by=new Map();
 const ensure=pid=>{if(!by.has(pid))by.set(pid,{inventory:[],inventory_balances:[],material_norms:[]});return by.get(pid)};
 await scan(root,'projects',false,d=>{const p=row(d);pMap.set(p.docId,p);ensure(p.docId)});
 for(const col of ['inventory','inventory_balances','material_norms']){
  const consume=d=>{
   const parts=d.name.slice(root.length+1).split('/');
   if(parts.length!==4||parts[0]!=='projects'||parts[2]!==col){ignored[col]++;return}
   ensure(parts[1])[col].push(row(d));
  };
  // Collection-group scan discovers stock in orphan-project paths. On missing index / access,
  // use exact project collections and explicitly mark that orphan coverage is not established.
  try {await scan(root,col,true,consume);coverage[col]='collection-group-complete'}
  catch(e){
   if(!/^QUERY_HTTP_(400|403)_/.test(String(e.message))||counted[col]!==0)throw e;
   coverage[col]='known-projects-only';
   for(const pid of pMap.keys())await scan(root+'/projects/'+encodeURIComponent(pid),col,false,consume);
  }
 }
 const projects=[];const aggregate={}, activeAggregate={}, projectStatuses={};
 for(const [pid,data] of by){const report=auditProject(pMap.get(pid),pid,data.inventory,data.inventory_balances,data.material_norms);projects.push(report);sumStats(aggregate,report.stats);increment(projectStatuses,report.projectStatus);if(report.projectStatus==='active')sumStats(activeAggregate,report.stats)}
 projects.sort((a,b)=>a.projectName.localeCompare(b.projectName,'vi'));
 return {status:'READ_ONLY_COMPLETE',sourceHead:BASE,project:DEV,readTime,queryCount,readCount,counted,ignored,coverage,projectCount:pMap.size,projectStatuses,aggregate,activeAggregate,projects};
}
function seal(o){
 const zipped=brotliCompressSync(Buffer.from(JSON.stringify(o),'utf8'));
 const key=randomBytes(32),iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
 const data=Buffer.concat([c.update(zipped),c.final()]);
 const sealed=Buffer.from(JSON.stringify({v:1,codec:'br',key:publicEncrypt({key:recipient,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key).toString('base64url'),iv:iv.toString('base64url'),tag:c.getAuthTag().toString('base64url'),data:data.toString('base64url')})).toString('base64url');
 writeFileSync('sealed-stock-audit.txt',sealed);
 const chunks=sealed.match(/.{1,900}/g)||[];
 console.log('SEALED_STOCK_SUMMARY '+chunks.length+' '+createHash('sha256').update(sealed).digest('hex'));
 for(let i=0;i<chunks.length;i++)console.log('SEALED_STOCK_CHUNK '+(i+1)+'/'+chunks.length+' '+chunks[i]);
 console.log('SEALED_STOCK_COMPLETE');
}

const APPROVED_COUNT=46, APPROVED_DIGEST='cb987a605d9bf5765c7c0712f4d6a26bb3f07cc1feabb55a87a6a0e709308c4d';
const database='projects/'+DEV+'/databases/(default)';
const actor='system:dev-stock-repair:20261221';
function proposal(report){
 if(report.project!==DEV||report.sourceHead!==BASE||Object.values(report.coverage).some(v=>v!=='collection-group-complete')||Object.values(report.ignored).some(Boolean))throw Error('INCOMPLETE_AUDIT');
 return report.projects.flatMap(p=>{
   if(p.projectStatus!=='active'&&p.candidates.length)throw Error('INACTIVE_PROJECT');
   return p.candidates.map(c=>({projectId:p.projectId,...c}));
 });
}
function digest(rows){
 const norm=x=>[x.projectId,x.key,x.kind,x.materialId,x.name,x.unit,x.onHand,x.in,x.out,x.rows];
 return createHash('sha256').update(JSON.stringify(rows.map(norm).sort((x,y)=>JSON.stringify(x).localeCompare(JSON.stringify(y),'en')))).digest('hex');
}
function makeWrites(rows,expectedCount,expectedDigest,now){
 if(rows.length!==expectedCount||digest(rows)!==expectedDigest)throw Error('PREVIEW_CHANGED_STOP');
 const seen=new Set();
 return rows.map(c=>{
   if(!c.projectId||c.projectId.includes('/')||!c.key||c.key.includes('/')||!['material','equipment'].includes(c.kind)||!c.name||!c.unit||!num(c.onHand)||c.onHand<=EPS||!same(c.in-c.out,c.onHand)||!Number.isInteger(c.rows)||c.rows<1)throw Error('INVALID_CANDIDATE');
   if(c.kind==='material'&&!c.materialId||c.kind==='equipment'&&c.materialId)throw Error('INVALID_CANDIDATE_IDENTITY');
   if(getWarehouseMaterialKey({itemKind:c.kind,materialId:c.materialId,materialName:c.name,unit:c.unit})!==c.key)throw Error('KEY_NOT_CANONICAL');
   const name=root+'/projects/'+c.projectId+'/inventory_balances/'+c.key;
   if(seen.has(name))throw Error('DUPLICATE_TARGET');seen.add(name);
   const data={id:c.key,projectId:c.projectId,itemKind:c.kind,materialId:c.materialId,materialName:c.name,unit:c.unit,onHand:c.onHand,revision:1,updatedAt:now,updatedByUid:actor};
   const encode=v=>v===null?{nullValue:null}:typeof v==='string'?{stringValue:v}:Number.isInteger(v)?{integerValue:String(v)}:{doubleValue:v};
   return {update:{name,fields:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,encode(v)]))},currentDocument:{exists:false}};
 });
}
function repairSelfTest(){
 const example={projectId:'SYNTHETIC',key:'id-mat-test',kind:'material',materialId:'MAT-TEST',name:'Synthetic',unit:'Thanh',onHand:2137,in:2137,out:0,rows:2};
 const d=digest([example]);const w=makeWrites([example],1,d,12345);
 assert.equal(w.length,1);assert.deepEqual(w[0].currentDocument,{exists:false});assert.equal(w[0].update.fields.onHand.integerValue,'2137');assert.match(w[0].update.name,/\/inventory_balances\/id-mat-test$/);
 assert.throws(()=>makeWrites([{...example,onHand:1}],1,d,12345),/PREVIEW_CHANGED/);
 assert.throws(()=>makeWrites([example,example],1,d,12345),/PREVIEW_CHANGED/);
 assert.throws(()=>makeWrites([{...example,key:'bad'}],1,digest([{...example,key:'bad'}]),12345),/KEY_NOT_CANONICAL/);
 assert.throws(()=>makeWrites([{...example,onHand:0,in:0}],1,digest([{...example,onHand:0,in:0}]),12345),/INVALID_CANDIDATE/);
 console.log('CREATE_ONLY_REPAIR_SELF_TEST_PASS');
}
async function rpc(t,action,body){
 if(!['beginTransaction','commit','rollback','batchGet'].includes(action))throw Error('RPC_SCOPE');
 const url='https://firestore.googleapis.com/v1/'+database+'/documents:'+action;
 const r=await fetch(url,{method:'POST',redirect:'error',headers:{authorization:'Bearer '+t,'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(45000)});
 if(!r.ok)throw Error('RPC_'+action+'_HTTP_'+r.status);
 return await r.json();
}
async function runRepair(sa){
 const t=await token(sa);
 let tx,committing=false,applied=false;
 try{
   const begin=await rpc(t,'beginTransaction',{options:{readWrite:{}}});
   tx=begin.transaction;if(!tx)throw Error('TRANSACTION_MISSING');
   const before=await readAudit(sa,{transaction:tx});
   const list=proposal(before);
   const writes=makeWrites(list,APPROVED_COUNT,APPROVED_DIGEST,Date.now());
   const names=writes.map(x=>x.update.name);
   // The transaction reads all relevant project/ledger/catalog/balance queries.
   // CurrentDocument exists=false independently prevents overwriting a balance.
   console.log('EXACT_APPROVED_PREVIEW_AND_CREATE_ONLY_PLAN_PASS '+writes.length);
   committing=true;
   const result=await rpc(t,'commit',{transaction:tx,writes});
   applied=true;tx=null;
   console.log('COMMIT_APPLIED CREATE_ONLY '+writes.length);
   if(!result.commitTime||result.writeResults?.length!==writes.length)throw Error('COMMIT_RECEIPT_UNEXPECTED');
   const rows=await rpc(t,'batchGet',{documents:names,readTime:result.commitTime,mask:{fieldPaths:['id','projectId','itemKind','materialId','materialName','unit','onHand','revision','updatedAt','updatedByUid']}});
   const found=new Map(rows.filter(x=>x.found).map(x=>[x.found.name,x.found]));
   assert.equal(found.size,writes.length);
   for(const w of writes){
     const f=found.get(w.update.name);assert(f);
     for(const [key,value] of Object.entries(w.update.fields))assert.deepEqual(decoded(f.fields[key]),decoded(value),'READBACK_FIELD_MISMATCH');
   }
   const after=await readAudit(sa,{readTime:result.commitTime});
   if(Object.values(after.coverage).some(v=>v!=='collection-group-complete'))throw Error('POST_COVERAGE');
   const a=before.activeAggregate,b=after.activeAggregate;
   assert.equal(b.missingPositive,a.missingPositive-APPROVED_COUNT);
   assert.equal(b.repairCandidates,0);assert.equal(b.balanceRows,a.balanceRows+APPROVED_COUNT);
   for(const k of ['ledgerRows','activeRows','deletedRows','normRows','activeNorms','stale','orphanPositive','missingZero','formOver'])assert.equal(b[k],a[k],'POST_UNEXPECTED_'+k);
   for(const p of before.projects.filter(p=>p.projectStatus!=='active')){
     const q=after.projects.find(x=>x.projectId===p.projectId);assert(q);assert.deepEqual(q.stats,p.stats,'INACTIVE_PROJECT_CHANGED');
   }
   console.log('POST_COMMIT_READBACK_PASS '+found.size);
   console.log('ACTIVE_MISSING_POSITIVE '+a.missingPositive+' -> '+b.missingPositive+'; ACTIVE_STALE '+b.stale+'; ACTIVE_ORPHAN '+b.orphanPositive+'; ACTIVE_LEDGER_ROWS '+b.ledgerRows);
   seal({status:'CREATE_ONLY_REPAIR_VERIFIED',sourceHead:BASE,commitTime:result.commitTime,created:list,before:before.activeAggregate,after:after.activeAggregate,afterAudit:after});
 }catch(e){
   if(tx&&!committing)await rpc(t,'rollback',{transaction:tx}).catch(()=>{});
   console.error(applied?'COMMIT_APPLIED_READBACK_FAILED_DO_NOT_RETRY':committing?'COMMIT_OUTCOME_UNCERTAIN_DO_NOT_RETRY':'NO_COMMIT_ATTEMPTED');
   throw e;
 }
}
try{
 selfTest();repairSelfTest();
 if(process.argv.includes('--self-test'))process.exit(0);
 if(process.env.GITHUB_REPOSITORY!==REPO||process.env.GITHUB_REF!=='refs/heads/'+BRANCH||process.env.APPROVED_REPAIR!=='CREATE_46_ONLY')throw Error('WRONG_REF_OR_APPROVAL');
 const sa=JSON.parse(process.env.FIREBASE_DEV_SA||'{}');
 if(sa.project_id!==DEV||sa.type!=='service_account'||typeof sa.private_key!=='string'||!sa.client_email)throw Error('WRONG_DEV_CREDENTIAL');
 await runRepair(sa);
}catch(e){console.error('REPAIR_STOP '+(e?.code==='ERR_ASSERTION'?'ASSERTION_FAILED':String(e?.message||e).replace(/[^A-Za-z0-9_ -]/g,'').slice(0,180)));process.exit(1)}
