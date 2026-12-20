import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createSign, publicEncrypt, constants, createCipheriv, randomBytes, createHash } from 'node:crypto';
import { brotliCompressSync } from 'node:zlib';
import { getWarehouseMaterialKey, isActiveWarehouseLedgerItem, getWarehouseSignedDelta } from '../src/utils/warehouseLedgerMath.ts';
import { normalizeUnit, unitKey } from '../src/utils/unitUtils.ts';
const DEV='hnl-qltc-dev', REPO='lengochieu1211-sudo/hnl-qltc', BRANCH='qa/dev-all-stock-read-20261220', BASE='408df3c7c79a730848e9d54a23da3f4236ed40ed';
const root='projects/'+DEV+'/databases/(default)/documents', pageSize=500, maxRows=60000, maxQueries=900, EPS=1e-6;
const recipient="-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAzpzgN1Yei9IraRJpgLkT\nEWIfzMNAKuKy0SIY9pE4hRKKlinNOGQ319LvA4Uom6fAtvXoZI66mBe7qgK3KBTB\nGr9dA55Oal5crVbczAtOWyH360IVZwu3nGqqVPHOJFse/lHzTx1s5OZ1laJ7RqPc\nUAuuHBKKDpyYsU7+4v8mSUocUpqh7rnCjIuOC4V6MM+10dZIsDCHF7nDCUGWjQ4f\nnocHbBXVAu2xsjBJ8Hiug38xqv4/wGK3n11QXs3es+vLDa4xjBCHQJwMyDK7wGLp\nIDCmYdWvsEG84YMHDARlM4CHo3OD5wbnSwM6AikB+rmukqa4XKH/bHlZfOnaBPAo\ngStr1UJk87PcpmMZu+t/VvA4RGbyXXNxdQ/CQA7Jko+q7J4brBMqEVt2NzMmP7x8\nwmVbYSYl/S1GeMWKs3WTD3BYD8jy2AdC39B7AU5zrnScr2FNAloM6nSI6BLXuPfV\n+gx0EJEHEHWup68Xh+puLNoxocLUEbcdwZW8fRGerFvdAgMBAAE=\n-----END PUBLIC KEY-----\n";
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
async function readAudit(sa){
 const t=await token(sa);let readTime=null,queryCount=0,readCount=0;const counted={projects:0,inventory:0,inventory_balances:0,material_norms:0};
 const ignored={inventory:0,inventory_balances:0,material_norms:0};const coverage={};
 async function query(parent,col,all,cursor,limit,snapshot=true){
  if(!Object.hasOwn(fields,col)||++queryCount>maxQueries||!(parent===root||parent.startsWith(root+'/projects/')&&!parent.slice((root+'/projects/').length).includes('/'))||all&&parent!==root)throw Error('READ_SCOPE_GUARD');
  const structuredQuery={from:[{collectionId:col,allDescendants:all}],select:{fields:fields[col].map(fieldPath=>({fieldPath}))},orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit,...(cursor?{startAt:{values:[{referenceValue:cursor}],before:false}}:{})};
  const r=await fetch('https://firestore.googleapis.com/v1/'+parent+':runQuery',{method:'POST',redirect:'error',headers:{authorization:'Bearer '+t,'content-type':'application/json'},body:JSON.stringify({structuredQuery,...(snapshot&&readTime?{readTime}:{})}),signal:AbortSignal.timeout(45000)});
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
try{
 selfTest();
 if(process.argv.includes('--self-test'))process.exit(0);
 if(process.env.GITHUB_REPOSITORY!==REPO||process.env.GITHUB_REF!=='refs/heads/'+BRANCH)throw Error('WRONG_REF');
 const sa=JSON.parse(process.env.FIREBASE_DEV_SA||'{}');
 if(sa.project_id!==DEV||sa.type!=='service_account'||typeof sa.private_key!=='string'||!sa.client_email)throw Error('WRONG_DEV_CREDENTIAL');
 seal(await readAudit(sa));
}catch(e){
 const msg=String(e?.message||'UNKNOWN');const safe=/^(?:TOKEN_HTTP_[0-9]+|TOKEN_MISSING|QUERY_HTTP_[0-9]+_(projects|inventory|inventory_balances|material_norms)|QUERY_BAD_RESPONSE|READ_TIME_MISSING|ROW_LIMIT|READ_SCOPE_GUARD|PAGE_DUPLICATE_OR_INVALID|PAGINATION_STALLED|DUPLICATE_BALANCE_DOC|WRONG_REF|WRONG_DEV_CREDENTIAL)$/.test(msg)?msg:'UNEXPECTED_REDACTED';
 seal({status:'ERROR',code:safe});console.error('Read-only audit incomplete; sealed diagnostic only');process.exitCode=1;
}
