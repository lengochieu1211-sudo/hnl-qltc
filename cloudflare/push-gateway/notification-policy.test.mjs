import assert from 'node:assert/strict';
import {makeEnvelope,GROUPS} from './notification-policy.mjs';
const now=Date.UTC(2026,11,27,13,0);
const base={env:'DEV',firebaseProject:'hnl-qltc-dev',now,
 doc:{projectId:'siteA',recordId:'rec-1',collection:'crew_records',action:'CREATE',confirmedByServer:true,inventoryType:'in',serverUpdateMs:now-1000,updateTime:new Date(now-1000).toISOString()},
 actor:{uid:'user-A'},recipient:{uid:'user-B'},
 membership:{confirmedByServer:true,checkedAt:now,canonicalEmail:{projectId:'siteA',uid:'user-B',active:true,role:'EDITOR'}},
 device:{active:true,env:'DEV',firebaseProject:'hnl-qltc-dev',uid:'user-B',deviceId:'device-1',token:'dev-synthetic-only-token-001',enabledGroups:['crew','warehouse_in','warehouse_out','acceptance','floorplan','defect','checklist']}};
const copy=()=>structuredClone(base);let n=0;
const check=(name,fn)=>{fn();console.log('PASS '+name);n++};
for(const collection of Object.keys(GROUPS))check('route '+collection,()=>{let x=copy();x.doc.collection=collection;assert.ok(makeEnvelope(x));});
check('out different group',()=>{let x=copy();x.doc.collection='inventory';x.doc.inventoryType='out';assert.equal(makeEnvelope(x).data.group,'warehouse_out');});
check('no broad warehouse fallback',()=>{let x=copy();x.doc.collection='inventory';x.doc.inventoryType='wrong';assert.equal(makeEnvelope(x),null);});
check('opt in only warehouse input',()=>{let x=copy();x.doc.collection='inventory';x.doc.inventoryType='out';x.device.enabledGroups=['warehouse_in'];assert.equal(makeEnvelope(x),null);});
check('stable retry receipt',()=>assert.equal(makeEnvelope(copy()).receiptKey,makeEnvelope(copy()).receiptKey));
check('change server revision produces new id',()=>{let x=copy();x.doc.serverUpdateMs--;x.doc.updateTime=new Date(x.doc.serverUpdateMs).toISOString();assert.notEqual(makeEnvelope(x).eventId,makeEnvelope(copy()).eventId);});
for(const [name,mutate] of [
 ['PROD denied',x=>x.env='PROD'],['prod firebase denied',x=>x.firebaseProject='com-example-qlct-61329'],
 ['local offline pending denied',x=>x.doc.confirmedByServer=false],['unknown collection denied',x=>x.doc.collection='activityLogs'],
 ['stale doc denied',x=>{x.doc.serverUpdateMs=now-3600000;x.doc.updateTime=new Date(x.doc.serverUpdateMs).toISOString();}],
 ['future timestamp denied',x=>x.doc.serverUpdateMs=now+5000],['timestamp mismatch denied',x=>x.doc.updateTime=new Date(now).toISOString()],
 ['deleted record denied',x=>x.doc.action='DELETE'],['actor own notification denied',x=>x.actor.uid=x.recipient.uid],
 ['other project denied',x=>x.membership.canonicalEmail.projectId='siteB'],
 ['canonical inactive overrides legacy active',x=>{x.membership.legacyUid={...x.membership.canonicalEmail};x.membership.canonicalEmail.active=false;}],
 ['unknown role denied',x=>x.membership.canonicalEmail.role='GUEST'],['unconfirmed RBAC denied',x=>x.membership.confirmedByServer=false],
 ['stale RBAC denied',x=>x.membership.checkedAt=now-60000],['device switched account denied',x=>x.device.uid='user-C'],
 ['cross DEV/PROD token denied',x=>x.device.env='PROD'],['disabled group denied',x=>x.device.enabledGroups=[]],
 ['inactive device denied',x=>x.device.active=false],['invalid route injection denied',x=>x.doc.recordId='../x'],
])check(name,()=>{let x=copy();mutate(x);assert.equal(makeEnvelope(x),null)});
check('legacy member fallback when canonical absent',()=>{let x=copy();x.membership.legacyUid=x.membership.canonicalEmail;delete x.membership.canonicalEmail;assert.ok(makeEnvelope(x));});
check('private data not in visible payload',()=>{let x=copy();x.doc.description='private 123';x.doc.projectId='PRIVATE-SITE';x.membership.canonicalEmail.projectId=x.doc.projectId;let r=makeEnvelope(x);assert.ok(r);assert.ok(!JSON.stringify(r.data).includes('PRIVATE-SITE'));assert.ok(!r.body.includes('private'));});
console.log(n+' POLICY TESTS PASS (offline only)');
