// Test-only generated candidate, never changes/deploys firestore.rules.
import fs from 'node:fs';
const rules=fs.readFileSync('firestore.rules','utf8');
const marker='      match /{collectionName}/{recordId} {';
const gate="collectionName != 'warehouse_order_drafts'";
if(rules.split(marker).length!==2||rules.split(gate).length!==5)throw Error('P04_SOURCE_RULES_LAYOUT_CHANGED');
const fragment=`
      // P04 TEST: immutable opaque CREATE receipt, bound to same atomic business write.
      // Server identity is the only reader; no recipient can fetch this collection directly.
      match /push_events/{eventId} {
        function p04RecordPath(d) {
          return /databases/$(database)/documents/projects/$(projectId)/$(d.collectionName)/$(d.recordId);
        }
        function p04PayloadValid(d) {
          return d.keys().hasOnly(['collectionName','recordId','revision','actorUid','group','createdAt'])
            && d.keys().hasAll(['collectionName','recordId','revision','actorUid','group','createdAt'])
            && d.collectionName in ['crew_records','inventory']
            && d.recordId is string && d.recordId.matches('^[A-Za-z0-9._:-]{1,150}$')
            && d.recordId != '.' && d.recordId != '..'
            && eventId == d.collectionName + '__' + d.recordId
            && d.revision == 1 && d.actorUid == request.auth.uid
            && d.createdAt == request.time;
        }
        function p04SourceValid(d) {
          let sourcePath = p04RecordPath(d);
          let after = getAfter(sourcePath).data;
          return !exists(sourcePath) && existsAfter(sourcePath)
            && after.id == d.recordId && after.revision == 1
            && after.createdByUid == request.auth.uid && after.updatedByUid == request.auth.uid
            && after.get('deleted',false) == false && after.get('deletedAt',null) == null
            && ((d.collectionName == 'crew_records' && d.group == 'crew')
               || (d.collectionName == 'inventory'
                   && ((after.type == 'in' && d.group == 'warehouse_in')
                    || (after.type == 'out' && d.group == 'warehouse_out'))));
        }
        allow create: if canEdit(projectId) && p04PayloadValid(request.resource.data)
          && p04SourceValid(request.resource.data);
        allow read, update, delete: if false;
      }

`;
const candidate=rules.replaceAll(gate,gate+" && collectionName != 'push_events'")
  .replace('allow read: if isMember(projectId);\n          allow delete: if canAdminOperate(projectId);\n          allow create, update: if false;',
    "allow read: if collectionName != 'push_events' && isMember(projectId);\n          allow delete: if collectionName != 'push_events' && canAdminOperate(projectId);\n          allow create, update: if false;")
  .replace(marker,()=>fragment+marker);
if(candidate===rules||!candidate.includes("allow read: if collectionName != 'push_events' && isMember(projectId);"))throw Error('P04_GENERATOR_GUARD');
fs.writeFileSync('firestore.push-p04.generated.rules',candidate);
fs.writeFileSync('firebase.push-p04.generated.json',JSON.stringify({firestore:{rules:'firestore.push-p04.generated.rules'},emulators:{auth:{host:'127.0.0.1',port:9099},firestore:{host:'127.0.0.1',port:8080},ui:{enabled:false},singleProjectMode:true}}));
console.log('P04 test-only rules generated from exact repository Rules; no deploy');
