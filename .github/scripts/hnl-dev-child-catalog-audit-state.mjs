import {google} from 'googleapis';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
const [mode, dir]=process.argv.slice(2);
assert.ok(['before','recheck','rules','after'].includes(mode));
assert.ok(dir && path.isAbsolute(dir));
const DEV='hnl-qltc-dev';
const previous='2f6f450d58c263158bb618394b71d72ddfe801c8';
const sha=process.env.GITHUB_SHA;
assert.match(sha,/^[a-f0-9]{40}$/);
const aliases=['https://hnl-qltc-dev.web.app','https://hnl-qltc-dev.firebaseapp.com'];
const prodOrigin='https://hnlqltc.web.app';
const hash=x=>createHash('sha256').update(x).digest('hex');
const normalize=x=>x.replace(/\r\n/g,'\n').trimEnd();
const joined=name=>path.join(dir,name);
const save=(name,value)=>fs.writeFile(joined(name),JSON.stringify(value,null,2)+'\n');
const load=async name=>JSON.parse(await fs.readFile(joined(name),'utf8'));
const baseRules=()=>fs.readFile(joined('prior-source.rules'),'utf8');
const currentRules=()=>fs.readFile('firestore.rules','utf8');
const auth=async(project,secret)=>{
 const account=JSON.parse(secret||'{}');
 assert.equal(account.type,'service_account');
 assert.equal(account.project_id,project);
 assert.ok(account.client_email&&account.private_key);
 const client=new google.auth.JWT({email:account.client_email,key:account.private_key,
  scopes:['https://www.googleapis.com/auth/firebase.readonly']});
 const raw=await client.getAccessToken();
 assert.ok(raw.token);
 return raw.token;
};
const headers=(token)=>token?{authorization:'Bearer '+token}:{};
async function get(url,token){
 for(let i=0;i<3;i++){
  const response=await fetch(url,{headers:headers(token),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000)});
  if(response.ok)return Buffer.from(await response.arrayBuffer());
  if(response.status>=500&&i<2){await new Promise(r=>setTimeout(r,1250));continue;}
  throw Error('GET failed on '+new URL(url).pathname+': '+response.status);
 }
}
const read=async(url,token)=>JSON.parse(await get(url,token));
async function ruleState(project,secret){
 const token=await auth(project,secret);
 const origin='https://firebaserules.googleapis.com/v1/';
 const releaseName='projects/'+project+'/releases/cloud.firestore';
 const release=await read(origin+releaseName,token);
 assert.equal(release.name,releaseName);
 const ruleName=release.rulesetName;
 assert.ok(typeof ruleName==='string'&&ruleName.startsWith('projects/'+project+'/rulesets/'));
 assert.match(ruleName.slice(('projects/'+project+'/rulesets/').length),/^[a-zA-Z0-9_-]+$/);
 const ruleset=await read(origin+ruleName,token);
 assert.equal(ruleset.name,ruleName);
 assert.equal(ruleset.source?.files?.length,1,'Unexpected number of source rule files');
 const file=ruleset.source.files[0];
 assert.equal(typeof file.content,'string');
 return {release,rulesetName:ruleName,source:file.content,contentSha256:hash(normalize(file.content))};
}
const publicRuleState=({release,rulesetName,contentSha256})=>({release,rulesetName,contentSha256});
const devRules=()=>ruleState(DEV,process.env.FIREBASE_DEV_SA);
function manifest(j,expected){
 assert.equal(j.environment,'DEV');assert.equal(j.firebaseProjectId,DEV);assert.equal(j.gitCommit,expected);
 return j;
}
const marker=(origin,expected)=>read(origin+'/hnl-dev-release.json?catalog='+sha).then(j=>manifest(j,expected));
function entry(html){
 const value=html.toString().match(/src="(\/assets\/[A-Za-z0-9_.-]+\.js)"/)?.[1];
 assert.ok(value,'No hashed JS entry');
 return value;
}
async function production(){
 const html=await get(prodOrigin+'/?catalog='+sha);
 const entryPath=entry(html);
 return {indexSha256:hash(html),entryPath,entrySha256:hash(await get(prodOrigin+entryPath+'?catalog='+sha))};
}
if(mode==='before'){
 const active=await devRules();
 assert.ok(active.contentSha256===hash(normalize(await baseRules())),'Active DEV Firestore Rules mismatch with reviewed baseline source');
 const live=await Promise.all(aliases.map(a=>marker(a,previous)));
 assert.deepEqual(live[0],live[1]);
 await fs.writeFile(joined('prior-active.rules'),active.source);
 await save('prior-dev-rules.json',publicRuleState(active));
 await save('prior-dev-hosting.json',live[0]);
 await save('prior-prod-state.json',await production());
}
if(mode==='recheck'){
 const active=await devRules();
 assert.deepEqual(publicRuleState(active),await load('prior-dev-rules.json'),'Concurrent DEV Rules release detected');
 assert.ok(active.contentSha256===hash(normalize(await baseRules())),'Active DEV baseline Rules source changed');
 for(const alias of aliases)assert.deepEqual(await marker(alias,previous),await load('prior-dev-hosting.json'),'Concurrent DEV Hosting release detected');
 assert.deepEqual(await production(),await load('prior-prod-state.json'),'Concurrent PROD change detected');
}
if(mode==='rules'){
 const active=await devRules();
 assert.ok(active.contentSha256===hash(normalize(await currentRules())),'DEV active Rules do not match candidate');
 await fs.writeFile(joined('new-active.rules'),active.source);
 await save('new-dev-rules.json',publicRuleState(active));
}
if(mode==='after'){
 const expected=JSON.parse(await fs.readFile('dist/hnl-dev-release.json','utf8'));
 for(const alias of aliases){
  assert.deepEqual(await marker(alias,sha),expected,'DEV release marker differs from exact build');
  const h=await get(alias+'/?catalog='+sha);
  assert.equal(hash(h),expected.indexSha256);
  assert.equal(entry(h),expected.entryPath);
  assert.equal(hash(await get(alias+expected.entryPath+'?catalog='+sha)),expected.entrySha256);
  const app=await get(alias+expected.catalogPath+'?catalog='+sha);
  assert.equal(hash(app),expected.catalogSha256);
  assert.ok(app.toString().includes('Danh mục hạng mục con'));
  assert.equal(hash(await get(alias+expected.refreshBridgePath+'?catalog='+sha)),expected.refreshBridgeSha256);
 }
 assert.deepEqual(publicRuleState(await devRules()),await load('new-dev-rules.json'),'DEV Rules changed after Hosting');
 assert.deepEqual(await production(),await load('prior-prod-state.json'),'PROD changed during DEV release');
 await save('verified-dev-release.json',expected);
}
console.log('Scoped catalog release check: '+mode+' PASS');
