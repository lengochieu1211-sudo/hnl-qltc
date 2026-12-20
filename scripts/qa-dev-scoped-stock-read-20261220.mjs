import {createPublicKey,publicEncrypt,privateDecrypt,createPrivateKey,createSign,randomBytes,createCipheriv,createDecipheriv,constants} from 'node:crypto';
import {readFileSync} from 'node:fs';
const recipient="-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAyRCqsLN7/fr5tA6TyXHS\nZ451SXg6HAAr7vNziILOG6j46kUQsXrE347K5LWcSb4AeA2uaMgUIR8hiiRx89TQ\nyxyB2xiE4OQbBbOwR062kSdum+UJc8+YOjrXK1ZUxPFtyBU3BBImwI3kkmFpl5Rh\njMcgDWzuQE0y73v3sqI6mu90gxOfqZajhsy8DqyTshNL8/NW7wO4FoPkxxsh0jaD\ngKhZ0vlbVjYEWTxrKv4LzwRVeMHHTK1FcP1r/g9Ed+20GzULlRDqmruRV/239VUv\ntCUR1PlJK63sMgGGMDgJzEaQ/CjXeOkgTHFfeyYaPQu9/XpeQwQerALy3mEPa4w7\nEVS/q+OGxkkwIdV4K+FbPhsZZU2WaYjhNlVTyIOyn4LyZGLiwbM0AWnjnPptbHRr\nUHOCTcR6jnsCUm7ZUKOn99a8aoJnD7lj90qYflh56kc7SjIGJqnNtXFSb6bBsdA2\nNpLUQ3BisePujJAPe1Li8ZEWT372gwdGAvu6mz96qSA/AgMBAAE=\n-----END PUBLIC KEY-----\n";
const branch="qa/dev-scoped-stock-read-20261220";
const repo='lengochieu1211-sudo/hnl-qltc';
const DEV='hnl-qltc-dev';
const root='projects/'+DEV+'/databases/(default)/documents';
const allowed=new Set(['projects','inventory','inventory_balances','material_norms']);
const projectFields=['name'];
const normFields=['id','materialId','materialName','unit','deleted','deletedAt','quotaQuantity'];
const inventoryFields=['id','type','itemKind','materialId','materialName','materialKey','unit','quantity','deleted','deletedAt','revision','updatedAt'];
const balanceFields=['id','materialId','materialName','itemKind','unit','onHand','revision','updatedAt','renamedTo'];
const MAX_ROWS=1000, MAX_KEYS=40, MAX_QUERIES=160;
const authURL='https://oauth2.googleapis.com/token';
const prefix='https://firestore.googleapis.com/v1/';
function seal(payload,keyPub){
 const key=randomBytes(32),iv=randomBytes(12);
 const c=createCipheriv('aes-256-gcm',key,iv);
 const data=Buffer.concat([c.update(JSON.stringify(payload),'utf8'),c.final()]);
 return Buffer.from(JSON.stringify({v:1,key:publicEncrypt({key:keyPub,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key).toString('base64'),iv:iv.toString('base64'),tag:c.getAuthTag().toString('base64'),data:data.toString('base64')})).toString('base64');
}
function unseal(encoded,keyPriv){
 const p=JSON.parse(Buffer.from(encoded,'base64').toString('utf8'));
 if(p.v!==1)throw Error('INVALID_ENVELOPE');
 const key=privateDecrypt({key:keyPriv,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(p.key,'base64'));
 const d=createDecipheriv('aes-256-gcm',key,Buffer.from(p.iv,'base64'));d.setAuthTag(Buffer.from(p.tag,'base64'));
 return JSON.parse(Buffer.concat([d.update(Buffer.from(p.data,'base64')),d.final()]).toString('utf8'));
}
function normalizeWarehouseKeyPart(v){return String(v||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/[^a-z0-9._-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,120)}
function warehouseKey(i){
 if(i.itemKind==='equipment')return 'equipment-'+(normalizeWarehouseKeyPart(i.materialName)||'unknown')+'--'+(normalizeWarehouseKeyPart(i.unit)||'unit');
 const id=normalizeWarehouseKeyPart(i.materialId);
 return id?'id-'+id:'legacy-'+(normalizeWarehouseKeyPart(i.materialName)||'unknown')+'--'+(normalizeWarehouseKeyPart(i.unit)||'unit');
}
function nameKey(v){return String(v||'').trim().toLocaleLowerCase('vi-VN').replace(/\s+/g,' ')}
// Unit normalization mirrors exact DEV unitUtils, not a conversion.
function unitNorm(v){
 const raw=String(v||'').trim(), compact=raw.toLowerCase().replace(/\s+/g,'').replace(/²/g,'2').replace(/³/g,'3').replace(/\^/g,'');
 const sets=[['m2','métvuông','metvuong','sqm','m²'],['m3','métkhối','metkhoi','cbm','m³'],['m','mét','met','meter','metre','m'],['kg','kilogram','kilograms','kg'],['tấm','tam','Tấm'],['thanh','Thanh'],['bộ','bo','Bộ'],['cái','cai','Cái'],['hộp','hop','Hộp'],['bao','Bao'],['cuộn','cuon','Cuộn']];
 for(const a of sets)if(a.slice(0,-1).includes(compact))return a.at(-1);
 return raw;
}
const sameUnit=(a,b)=>unitNorm(a).toLocaleLowerCase('vi-VN')===unitNorm(b).toLocaleLowerCase('vi-VN');
function legacyId(n,u){if(!nameKey(n)||!unitNorm(u))return null;let h=0x811c9dc5;const s=nameKey(n)+'|'+unitNorm(u);for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return 'MAT-LEGACY-'+h.toString(16).padStart(8,'0')}
const active=r=>r.deleted!==true&&r.deletedAt==null;
const v=x=>x?.stringValue??(x?.integerValue!==undefined?Number(x.integerValue):x?.doubleValue!==undefined?Number(x.doubleValue):x?.booleanValue!==undefined?x.booleanValue:x?.timestampValue??null);
function row(doc){return {docId:doc.name.split('/').at(-1),...Object.fromEntries(Object.entries(doc.fields||{}).map(([k,val])=>[k,v(val)]))}}
function add(map,rows){for(const x of rows)map.set(x.docId,x)}
function validTarget(x){return x&&typeof x.projectName==='string'&&x.projectName.length>0&&x.projectName.length<=200&&typeof x.materialName==='string'&&x.materialName.length>0&&x.materialName.length<=250&&typeof x.unit==='string'&&x.unit.length>0&&x.unit.length<=35}
function assertId(id){if(typeof id!=='string'||!id||id.length>400||/[\/\r\n]/.test(id))throw Error('INVALID_DOC_ID');return id}
function classify({canonicalKey, groups, uncertain}) {
 if(!canonicalKey||uncertain.length)return 'REVIEW_REQUIRED';
 const canonical=groups.find(x=>x.key===canonicalKey);
 const alt=groups.filter(x=>x.key!==canonicalKey&&Math.abs(x.ledger)>1e-9);
 const tags=[];
 if(alt.length)tags.push('LEGACY_OR_OTHER_KEY_STOCK');
 if(!canonical?.balance)tags.push('CANONICAL_BALANCE_MISSING');
 else if(Math.abs(canonical.balance.onHand-(canonical.ledger||0))>1e-9)tags.push('CANONICAL_BALANCE_STALE');
 return tags.length?tags.join('+'):'CANONICAL_LEDGER_BALANCE_MATCH';
}
function checkSelf(){
 if(warehouseKey({materialId:'MAT-123',unit:'Thanh'})!=='id-mat-123')throw Error('KEY_TEST');
 if(!sameUnit('Thanh','thanh')||sameUnit('Thanh','kg')||legacyId('A','Thanh')===legacyId('A','kg'))throw Error('UNIT_TEST');
 if(classify({canonicalKey:'id-a',groups:[{key:'id-a',ledger:2137,balance:null}],uncertain:[]})!=='CANONICAL_BALANCE_MISSING')throw Error('MISSING_TEST');
 if(classify({canonicalKey:'id-a',groups:[{key:'id-a',ledger:2137,balance:{onHand:0}}],uncertain:[]})!=='CANONICAL_BALANCE_STALE')throw Error('STALE_TEST');
 if(!classify({canonicalKey:'id-a',groups:[{key:'id-a',ledger:0,balance:{onHand:0}},{key:'legacy-a--thanh',ledger:2137,balance:{onHand:2137}}],uncertain:[]}).includes('LEGACY_OR_OTHER_KEY'))throw Error('ALIAS_TEST');
 if(classify({canonicalKey:'id-a',groups:[],uncertain:['MULTIPLE_IDS']})!=='REVIEW_REQUIRED')throw Error('AMBIGUITY_TEST');
}
async function accessToken(sa) {
 const now=Math.floor(Date.now()/1000),b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const a=b64({alg:'RS256',typ:'JWT'})+'.'+b64({iss:sa.client_email,scope:'https://www.googleapis.com/auth/datastore',aud:authURL,iat:now,exp:now+900});
 const jwt=a+'.'+createSign('RSA-SHA256').update(a).end().sign(sa.private_key,'base64url');
 const reply=await fetch(authURL,{method:'POST',redirect:'error',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:jwt}),signal:AbortSignal.timeout(30000)});
 if(!reply.ok)throw Error('TOKEN_HTTP_'+reply.status);
 const j=await reply.json();if(!j.access_token)throw Error('TOKEN_MISSING');return j.access_token;
}
async function audit(sa,req){
 if(!validTarget(req))throw Error('INVALID_TARGET');
 const token=await accessToken(sa);
 let readTime,queryCount=0,readCount=0;
 async function query(parent,col,field,value,fields,limit=MAX_ROWS){
  if(!allowed.has(col)||++queryCount>MAX_QUERIES)throw Error('QUERY_GUARD');
  if(parent!==root && (!parent.startsWith(root+'/projects/')||parent.slice((root+'/projects/').length).includes('/')))throw Error('PARENT_GUARD');
  const structuredQuery={from:[{collectionId:col}],select:{fields:fields.map(fieldPath=>({fieldPath}))},where:{fieldFilter:{field:{fieldPath:field},op:'EQUAL',value:field==='__name__'?{referenceValue:value}:{stringValue:value}}},limit:limit+1};
  const result=await fetch(prefix+parent+':runQuery',{method:'POST',redirect:'error',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({structuredQuery,...(readTime?{readTime}:{})}),signal:AbortSignal.timeout(30000)});
  if(!result.ok)throw Error('QUERY_HTTP_'+result.status+'_'+col);
  const j=await result.json();if(!Array.isArray(j))throw Error('QUERY_INVALID_RESULT');
  if(!readTime)readTime=j.findLast(x=>x.readTime)?.readTime;if(!readTime)throw Error('MISSING_READTIME');
  const rows=j.filter(x=>x.document).map(x=>row(x.document));readCount+=rows.length;
  if(rows.length>limit)throw Error('QUERY_LIMIT_'+col);
  return rows;
 }
 const found=await query(root,'projects','name',req.projectName,projectFields,2);
 if(found.length!==1)return {status:'PROJECT_NOT_UNIQUE',projectMatches:found.length,queryCount,readCount};
 const parent=root+'/projects/'+assertId(found[0].docId);
 const normRows=await query(parent,'material_norms','materialName',req.materialName,normFields,100);
 const matchingNorms=normRows.filter(r=>active(r)&&sameUnit(r.unit,req.unit));
 const canonicalIds=[...new Set(matchingNorms.map(r=>r.materialId||legacyId(r.materialName,r.unit)).filter(Boolean))];
 const uncertain=[];
 if(canonicalIds.length!==1)uncertain.push(canonicalIds.length?'AMBIGUOUS_CATALOG':'NO_EXACT_CATALOG_MATCH');
 const canonicalId=canonicalIds.length===1?canonicalIds[0]:null;
 const aliases=new Set(canonicalIds);
 for(const n of matchingNorms){if(n.materialId)aliases.add(n.materialId);if(n.id){aliases.add(n.id);aliases.add('MAT-'+n.id)}if(n.docId){aliases.add(n.docId);aliases.add('MAT-'+n.docId)}}
 if(aliases.size>MAX_KEYS)throw Error('TOO_MANY_ALIASES');
 const legacyKey=warehouseKey({materialName:req.materialName,unit:req.unit});
 const canonicalKey=canonicalId?warehouseKey({materialId:canonicalId,materialName:req.materialName,unit:req.unit}):null;
 const ledgerMap=new Map();add(ledgerMap,await query(parent,'inventory','materialName',req.materialName,inventoryFields));
 for(const id of aliases)add(ledgerMap,await query(parent,'inventory','materialId',id,inventoryFields));
 const keys=new Set([legacyKey,...Array.from(aliases,id=>warehouseKey({materialId:id,materialName:req.materialName,unit:req.unit}))]);
 if(canonicalKey)keys.add(canonicalKey);
 // Discover raw old keys without broad reads. Both name and ID queries are scoped.
 for(const r of ledgerMap.values())if(active(r)&&r.itemKind!=='equipment'&&sameUnit(r.unit,req.unit)){if(r.materialKey)keys.add(r.materialKey);keys.add(warehouseKey(r))}
 if(keys.size>MAX_KEYS)throw Error('TOO_MANY_KEYS');
 for(const key of keys)add(ledgerMap,await query(parent,'inventory','materialKey',key,inventoryFields));
 if(ledgerMap.size>MAX_ROWS)throw Error('LEDGER_LIMIT');
 const balances=new Map();
 for(const key of keys){
  const d=await query(parent,'inventory_balances','__name__',parent+'/inventory_balances/'+assertId(key),balanceFields,1);add(balances,d);
 }
 // Name and materialId matches also reveal stale/orphan balance rows.
 add(balances,await query(parent,'inventory_balances','materialName',req.materialName,balanceFields,100));
 for(const id of aliases)add(balances,await query(parent,'inventory_balances','materialId',id,balanceFields,100));
 const groups=new Map(), rows=[],excluded={differentUnit:0,deleted:0,otherIdentity:0,equipment:0};
 function group(k){if(!groups.has(k))groups.set(k,{key:k,in:0,out:0,ledger:0,activeRows:0,balance:null});return groups.get(k)}
 for(const r of ledgerMap.values()){
  if(!active(r)){excluded.deleted++;continue}
  if(r.itemKind==='equipment'){excluded.equipment++;continue}
  if(!sameUnit(r.unit,req.unit)){excluded.differentUnit++; if(keys.has(r.materialKey||warehouseKey(r)))uncertain.push('KEY_HAS_DIFFERENT_UNIT');continue}
  const byName=nameKey(r.materialName)===nameKey(req.materialName);
  const linked=Boolean(r.materialId&&aliases.has(r.materialId));
  if(!byName&&!linked){excluded.otherIdentity++;uncertain.push('KEY_HAS_UNRELATED_IDENTITY');continue}
  if(r.materialId&&!linked){uncertain.push('UNRECOGNIZED_ID_SAME_NAME_UNIT')}
  const rawKey=r.materialKey||warehouseKey(r);
  const computed=warehouseKey(r),qty=Number(r.quantity);
  if(rawKey!==computed)uncertain.push('STORED_KEY_DIFFERS_FROM_COMPUTED');
  if(!Number.isFinite(qty)||qty<=0||!['in','out'].includes(r.type)){uncertain.push('INVALID_LEDGER_ROW');continue}
  const g=group(rawKey);g[r.type]+=qty;g.ledger+=(r.type==='in'?qty:-qty);g.activeRows++;
  rows.push({id:r.docId,type:r.type,materialId:r.materialId??null,materialKey:r.materialKey??null,computedKey:computed,actualKey:rawKey,unit:r.unit,quantity:qty});
 }
 if(canonicalKey)group(canonicalKey);
 for(const [k,b] of balances){
  if(!sameUnit(b.unit,req.unit)){if(groups.has(k)||keys.has(k))uncertain.push('BALANCE_UNIT_CONFLICT');continue}
  if(b.itemKind==='equipment')continue;
  const g=group(k);g.balance={id:k,materialId:b.materialId??null,unit:b.unit,onHand:b.onHand,revision:b.revision??null,renamedTo:b.renamedTo??null};
  if(typeof b.onHand!=='number'||!Number.isFinite(b.onHand)||b.onHand<0||b.renamedTo)uncertain.push('BALANCE_INVALID_OR_REDIRECTED');
 }
 const all=[...groups.values()].sort((a,b)=>a.key.localeCompare(b.key));
 if(all.some(g=>g.ledger< -1e-9))uncertain.push('NEGATIVE_LEDGER');
 // Never merge balances or construct a repair here; figures remain grouped by raw key.
 return {status:'READ_ONLY_RESULT',readTime,projectId:found[0].docId,canonicalId,canonicalKey,legacyKey,matchingNorms:matchingNorms.map(r=>({docId:r.docId,id:r.id??null,materialId:r.materialId??null,unit:r.unit})),rows,groups:all,excluded,uncertain:[...new Set(uncertain)],classification:classify({canonicalKey,groups:all,uncertain}),queryCount,readCount};
}
try{
 checkSelf();
 if(process.argv.includes('--self-test')){console.log('SELF_TEST_PASS');process.exit(0)}
 if(process.env.GITHUB_REF!=='refs/heads/'+branch||process.env.GITHUB_REPOSITORY!==repo)throw Error('WRONG_REF');
 const sa=JSON.parse(process.env.FIREBASE_DEV_SA||'{}');
 if(sa.project_id!==DEV||sa.type!=='service_account'||typeof sa.private_key!=='string'||!sa.client_email)throw Error('WRONG_DEV_CREDENTIAL');
 const encrypted=JSON.parse(readFileSync('scripts/qa-dev-scoped-stock-request-20261220.json','utf8')).sealed;
 const req=unseal(encrypted,sa.private_key);
 const report=await audit(sa,req);
 // Only the client retaining the matching private report key can read this.
 const out=seal(report,recipient);
 // Small lines keep Actions log transport reliable without plain-text rows.
 const chunks=out.match(/.{1,1800}/g)||[];
 for(let i=0;i<chunks.length;i++)console.log('SEALED_AUDIT_CHUNK '+String(i+1)+'/'+String(chunks.length)+' '+chunks[i]);
 console.log('SEALED_AUDIT_COMPLETE');
} catch(e) {
 const message=String(e?.message||'UNKNOWN');const safe=/^(?:WRONG_REF|WRONG_DEV_CREDENTIAL|INVALID_TARGET|INVALID_ENVELOPE|TOKEN_HTTP_\d+|TOKEN_MISSING|QUERY_HTTP_\d+_(?:projects|inventory|inventory_balances|material_norms)|QUERY_LIMIT_(?:projects|inventory|inventory_balances|material_norms)|QUERY_GUARD|PARENT_GUARD|QUERY_INVALID_RESULT|MISSING_READTIME|TOO_MANY_ALIASES|TOO_MANY_KEYS|LEDGER_LIMIT|INVALID_DOC_ID|[A-Z_]+_TEST)$/.test(message)?message:'UNEXPECTED_REDACTED';
 console.log('SEALED_AUDIT_ERROR='+seal({status:'ERROR',code:safe},recipient));
 console.error('DEV scoped audit failed, details encrypted');process.exitCode=1;
}