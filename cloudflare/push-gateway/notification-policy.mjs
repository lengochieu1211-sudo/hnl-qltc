// HNL QLTC push DEV: pure policy. NO network, secrets or automatic live send.
// All authority inputs MUST be constructed server-side after authenticating Firebase
// ID token and reading the business document and canonical recipient membership.
import { createHash } from 'node:crypto';
export const GROUPS = Object.freeze({
  crew_records: ['crew','Nhân công'],
  inventory: null,
  floor_plans: ['floorplan','Mặt bằng'],
  rooms: ['acceptance','Nghiệm thu'],
  defects: ['defect','Công việc / defect'],
  checklist: ['checklist','Công việc / checklist'],
});
const idOK = v => typeof v==='string' && v.length>0 && v.length<=150 && /^[A-Za-z0-9._:-]+$/.test(v) && v!=='.' && v!=='..';
const roles = new Set(['ADMIN','EDITOR','ENGINEER','VIEWER']);
const getGroup = doc => {
  if(doc.collection==='inventory')return doc.inventoryType==='in'?['warehouse_in','Nhập kho']:doc.inventoryType==='out'?['warehouse_out','Xuất kho']:null;
  return Object.hasOwn(GROUPS,doc.collection)?GROUPS[doc.collection]:null;
};
function verifiedTime(t,now){return Number.isSafeInteger(t)&&t>0&&t<=now+1000&&now-t<=15*60000;}
export function makeEnvelope({env, firebaseProject, doc, actor, recipient, membership, device, now=Date.now()}) {
  if(env!=='DEV'||!idOK(firebaseProject)||firebaseProject==='com-example-qlct-61329') return null;
  if(!doc||doc.confirmedByServer!==true||!idOK(doc.projectId)||!idOK(doc.recordId)||!verifiedTime(doc.serverUpdateMs,now)
     ||typeof doc.updateTime!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(doc.updateTime)
     ||Date.parse(doc.updateTime)!==doc.serverUpdateMs||!['CREATE','UPDATE'].includes(doc.action))return null;
  const group=getGroup(doc);
  if(!group||!actor||!recipient||!idOK(actor.uid)||!idOK(recipient.uid)||actor.uid===recipient.uid) return null;
  // Canonical email deny beats legacy UID membership, as in Firestore Rules.
  const m = membership?.canonicalEmail ?? membership?.legacyUid;
  if(!m||m.active===false||m.projectId!==doc.projectId||m.uid!==recipient.uid||!roles.has(m.role)||
     membership.confirmedByServer!==true||!verifiedTime(membership.checkedAt,now)||now-membership.checkedAt>30_000) return null;
  if(!device||device.active!==true||device.firebaseProject!==firebaseProject||device.env!==env||
    device.uid!==recipient.uid||!idOK(device.deviceId)||typeof device.token!=='string'||device.token.length<20||device.token.length>4096||
    !Array.isArray(device.enabledGroups)||!device.enabledGroups.includes(group[0])) return null;
  // Stable receipt for identical server version, scoped to recipient device.
  const eventId=createHash('sha256').update(JSON.stringify([env,firebaseProject,doc.projectId,doc.collection,doc.recordId,doc.updateTime])).digest('hex');
  const receiptKey=createHash('sha256').update(JSON.stringify([eventId,recipient.uid,device.deviceId])).digest('hex');
  const deliveryKey=createHash('sha256').update(JSON.stringify([recipient.uid,doc.projectId,device.deviceId])).digest('hex');
  // No PII or arbitrary URLs/body text on a device lock screen. Resolve the event
  // using current Auth+RBAC after opening the app. Never use broad FCM topics.
  return {receiptKey,eventId, token:device.token, data:{eventId,group:group[0],environment:env,deliveryKey},
    title:'HNL QLTC',body:'Có cập nhật mới: '+group[1], tab:group[0]==='defect'||group[0]==='acceptance'?'floorplan':group[0].startsWith('warehouse_')?'warehouse':group[0]};
}
