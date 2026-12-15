#!/usr/bin/env node
// Read-only scoped aggregate inventory; no business values, IDs, credentials or
// raw snapshots are printed, persisted, uploaded or returned. No Firestore writes.
import {createSign} from 'node:crypto';
import {warehouseOrderKey,evaluateWarehouseOrderInput,isWarehouseOrderExpression} from '../src/utils/warehouseCatalogOrder.ts';
import {normalizeUnit} from '../src/utils/unitUtils.ts';
import {inspectWarehouseOrderIdentity} from '../src/utils/warehouseOrderIdentityPreview.ts';
import {inspectMaterialOrderIdCatalog} from '../src/utils/materialOrderIdStage.ts';
const project='com-example-qlct-61329';
if(process.env.GITHUB_REPOSITORY!=='lengochieu1211-sudo/hnl-qltc'||process.env.GITHUB_REF!=='refs/heads/audit/prod-material-order-readonly-20261215'||process.env.HNL_READONLY_PROJECT!==project)throw Error('READONLY_SCOPE_MISMATCH');
const sa=JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT||'{}');
if(sa.type!=='service_account'||sa.project_id!==project||!sa.private_key||!sa.client_email)throw Error('CREDENTIAL_SCOPE_MISMATCH');
const now=Math.floor(Date.now()/1000), jwt=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const body=jwt({iss:sa.client_email,scope:'https://www.googleapis.com/auth/datastore',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+1200}),head=jwt({alg:'RS256',typ:'JWT'});
const signer=createSign('RSA-SHA256');signer.update(head+'.'+body);signer.end();
const assertion=head+'.'+body+'.'+signer.sign(sa.private_key).toString('base64url');
const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),signal:AbortSignal.timeout(30000)});
if(!res.ok)throw Error('TOKEN_REQUEST_FAILED_'+res.status);
const token=(await res.json()).access_token;
if(typeof token!=='string'||!token)throw Error('TOKEN_INVALID');
const prefix='https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents';
const readTime=new Date((now-5)*1000).toISOString();
let requestCount=0,documentCount=0;
const encPath=p=>p.split('/').map(encodeURIComponent).join('/');
async function list(relative,fields,showMissing=false){
 let cursor='',pages=0,rows=[];
 do{
  if(++requestCount>2000||++pages>150)throw Error('READ_LIMIT');
  const q=new URLSearchParams({pageSize:'200',readTime});
  if(showMissing)q.set('showMissing','true');
  if(cursor)q.set('pageToken',cursor);
  for(const field of fields)q.append('mask.fieldPaths',field);
  const rr=await fetch(prefix+'/'+encPath(relative)+'?'+q,{method:'GET',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(45000)});
  if(!rr.ok)throw Error('READ_HTTP_'+rr.status);
  const data=await rr.json();
  for(const doc of data.documents||[]){
    if(++documentCount>30000)throw Error('DOCUMENT_LIMIT');
    if(typeof doc.name!=='string'||!doc.name.startsWith(prefix.replace('https://firestore.googleapis.com/v1/','')+'/'+relative+'/'))throw Error('PATH_MISMATCH');
    const id=doc.name.split('/').at(-1);
    const row={};for(const [k,v] of Object.entries(doc.fields||{})){
      if('nullValue'in v)row[k]=null;else if('stringValue'in v)row[k]=v.stringValue;else if('integerValue'in v)row[k]=Number(v.integerValue);else if('doubleValue'in v)row[k]=Number(v.doubleValue);else if('booleanValue'in v)row[k]=v.booleanValue;else row[k]={unsupported:true};
    }
    rows.push({id,row,missing:!doc.createTime&&!doc.updateTime});
  }
  cursor=data.nextPageToken||'';
 }while(cursor);
 return rows;
}
const totals={projects:0,projectsWithOrders:0,projectsWithMaterialDrafts:0,orderDocuments:0,materialLegacyRows:0,materialMeaningfulRows:0,materialRetainedRows:0,materialIdRows:0,markers:0,equipmentRows:0,dateRows:0,invalidRows:0,activeNormRows:0,distinctExistingIds:0,catalogIssueProjects:0,projectsOverAtomicLimit:0};
const issues={},statuses={},retainedStatuses={};
const normIdTypes={},voucherIdTypes={},normRowIds={},persistedIdMultiplicity={},persistedAliasPreview={},persistedAliasRetainedPreview={};
const persistedIdType=id=>id===undefined?'missing':id===null?'null':typeof id!=='string'?'non-string':!id.trim()?'empty':id.trim()!==id?'outer-whitespace':/^MAT-LEGACY-[0-9a-f]{8}$/i.test(id)?'persisted-legacy-hash':/^MAT-LEGACY-/i.test(id)?'other-legacy-prefix':/^[A-Za-z0-9_.~-]+$/.test(id)?'canonical-other':'noncanonical';
const inc=(m,k)=>m[k]=(m[k]||0)+1;
const meaningful=r=>r.quantity!==0||r.kgPerUnit!==null||!!(r.quantityExpression||r.kgPerUnitExpression);
const F=['projectId','itemKey','quantity','kgPerUnit','quantityExpression','kgPerUnitExpression','expectedDeliveryDate','revision','updatedAt','updatedByUid'];
const valid=(r,id,pid)=>{
 if(F.some(k=>!Object.hasOwn(r,k))||Object.keys(r).length!==F.length||r.projectId!==pid||typeof r.itemKey!=='string'||!r.itemKey||r.itemKey.length>500)return false;
 try{if(encodeURIComponent(r.itemKey)!==id||Buffer.byteLength(id)>1500)return false;}catch{return false;}
 if(!Number.isSafeInteger(r.revision)||r.revision<1||!Number.isFinite(r.updatedAt)||r.updatedAt<=0||typeof r.updatedByUid!=='string'||!r.updatedByUid)return false;
 if(!Number.isFinite(r.quantity)||r.quantity<0||r.quantity>1e12||r.kgPerUnit!==null&&(!Number.isFinite(r.kgPerUnit)||r.kgPerUnit<=0||r.kgPerUnit>1e12))return false;
 for(const [k,kind,n] of [['quantityExpression','quantity',r.quantity],['kgPerUnitExpression','kgPerUnit',r.kgPerUnit]]){
   const raw=r[k];if(typeof raw!=='string'||raw.length>160)return false;
   if(raw){const parsed=evaluateWarehouseOrderInput(raw,kind);if(!isWarehouseOrderExpression(raw)||n===null||parsed===null||Math.abs(parsed-n)>1e-8*Math.max(1,Math.abs(n)))return false;}
 }
 if(typeof r.expectedDeliveryDate!=='string')return false;
 if(r.expectedDeliveryDate){const m=/^20\d{2}-\d{2}-\d{2}$/.test(r.expectedDeliveryDate);if(!m)return false;const d=new Date(r.expectedDeliveryDate+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==r.expectedDeliveryDate)return false;}
 return true;
};
const projects=await list('projects',['id'],true);if(projects.length>500)throw Error('PROJECT_LIMIT');totals.projects=projects.length;
for(const p of projects){
 const pid=p.id;
 const docs=await list('projects/'+pid+'/warehouse_order_drafts',[],false);
 if(!docs.length)continue;
 totals.projectsWithOrders++;totals.orderDocuments+=docs.length;
 const draft=Object.create(null),seen=new Set();
 for(const {id,row:r} of docs){
  if(!valid(r,id,pid)||seen.has(r.itemKey)){totals.invalidRows++;inc(issues,'RAW_ORDER_RECORD_INVALID');continue;}seen.add(r.itemKey);
  if(r.itemKey==='hnl-warehouse-order-material-id-mode'){totals.markers++;if(meaningful(r)||r.expectedDeliveryDate||![1,2].includes(r.revision))inc(issues,'MARKER_INVALID');continue;}
  if(r.itemKey==='hnl-warehouse-order-expected-date'){totals.dateRows++;if(meaningful(r))inc(issues,'DATE_ROW_HAS_VALUES');continue;}
  let t;try{t=JSON.parse(r.itemKey);}catch{t=null;}
  if(!Array.isArray(t)||typeof t[1]!=='string'||!t[1].trim()){totals.invalidRows++;inc(issues,'KEY_INVALID');continue;}
  if(t[0]==='material-id'&&t.length===2){totals.materialIdRows++;continue;}
  if(t.length!==3||typeof t[2]!=='string'||!t[2].trim()||!['equipment','material'].includes(t[0])||r.expectedDeliveryDate){totals.invalidRows++;inc(issues,'KEY_INVALID');continue;}
  if(t[0]==='equipment'){totals.equipmentRows++;continue;}
  totals.materialLegacyRows++;if(meaningful(r)){totals.materialMeaningfulRows++;draft[r.itemKey]=r;}
 }
 const keys=Object.keys(draft);if(!keys.length)continue;
 totals.projectsWithMaterialDrafts++;if(keys.length>8)totals.projectsOverAtomicLimit++;
 const nf=['id','materialId','materialName','unit','category','deleted','deletedAt'];
 const norms=(await list('projects/'+pid+'/material_norms',nf)).map(d=>d.row);
 const vouchers=(await list('projects/'+pid+'/inventory',['materialId','materialName','unit','itemKind','deleted','deletedAt'])).map(d=>d.row);
 const cleanNorms=norms.filter(n=>typeof n.materialName==='string'&&typeof n.unit==='string'&&(n.materialId===undefined||typeof n.materialId==='string'));
 if(cleanNorms.length!==norms.length)inc(issues,'MALFORMED_NORM_EVIDENCE');
 const cleanVouchers=vouchers.filter(n=>typeof n.materialName==='string'&&typeof n.unit==='string'&&(n.materialId===undefined||typeof n.materialId==='string'));
 if(cleanVouchers.length!==vouchers.length)inc(issues,'MALFORMED_VOUCHER_EVIDENCE');
 const active=cleanNorms.filter(n=>n.deleted!==true&&n.deletedAt==null&&n.materialName.trim()&&n.unit.trim());
 totals.activeNormRows+=active.length;
 const persisted=new Map();
 for(const n of active){
   inc(normIdTypes,persistedIdType(n.materialId));inc(normRowIds,typeof n.id==='string'&&n.id?'present':'missing');
   if(typeof n.materialId==='string'&&n.materialId.trim()===n.materialId&&n.materialId){
     const set=persisted.get(n.materialId)||new Set();set.add(warehouseOrderKey('material',n.materialName,normalizeUnit(n.unit)||n.unit));persisted.set(n.materialId,set);
   }
 }
 for(const n of cleanVouchers.filter(n=>n.itemKind!=='equipment'))inc(voucherIdTypes,persistedIdType(n.materialId));
 for(const [,keys] of persisted)inc(persistedIdMultiplicity,keys.size===1?'one-current-name-unit':'multiple-current-name-unit');
 // Evaluate only IDs explicitly present in the raw Cloud records. Prefixing
 // them in memory lets the previous strict preview model compare equality
 // without treating persisted historical IDs as inferred fallback. Never
 // write the temporary value anywhere or derive IDs from names.
 const explicit=n=>({...n,materialId:typeof n.materialId==='string'&&/^[A-Za-z0-9_.~-]+$/.test(n.materialId)?'PERSISTED:'+n.materialId:undefined});

 const inspected=inspectMaterialOrderIdCatalog(cleanNorms);totals.distinctExistingIds+=inspected.rows.length;
 if(inspected.issues.length){totals.catalogIssueProjects++;for(const i of inspected.issues)inc(issues,i.code);}
 const items=new Map();for(const n of active){const u=normalizeUnit(n.unit)||n.unit.trim(),key=warehouseOrderKey('material',n.materialName,u);if(!items.has(key))items.set(key,{key,kind:'material',name:n.materialName,unit:u,category:n.category||'Vật tư'});}
 const preview=inspectWarehouseOrderIdentity({items:[...items.values()],norms:cleanNorms,equipment:[],vouchers:cleanVouchers,draft});
 for(const key of keys){const status=preview[key]?.status||'unresolved';inc(statuses,status);if(!items.has(key)){totals.materialRetainedRows++;inc(retainedStatuses,status);}}
 const explicitPreview=inspectWarehouseOrderIdentity({items:[...items.values()],norms:cleanNorms.map(explicit),equipment:[],vouchers:cleanVouchers.map(explicit),draft});
 for(const key of keys){const status=explicitPreview[key]?.status||'unresolved';inc(persistedAliasPreview,status);if(!items.has(key))inc(persistedAliasRetainedPreview,status);}

}
console.log(JSON.stringify({status:'PROD_ORDER_READONLY_AGGREGATE',source:process.env.GITHUB_SHA,project,readTime,totals,identityStatuses:statuses,retainedStatuses,issues,normIdTypes,voucherIdTypes,normRowIds,persistedIdMultiplicity,persistedAliasPreview,persistedAliasRetainedPreview,reads:requestCount,documentsRead:documentCount,localDeviceQueuesVerified:false,migrationAuthorized:false,rawBusinessValuesExported:false}));
