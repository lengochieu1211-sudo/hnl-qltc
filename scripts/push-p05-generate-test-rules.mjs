// Test-only generated candidate, never changes/deploys firestore.rules.
import fs from 'node:fs';
const rules=fs.readFileSync('firestore.rules','utf8');
const marker='      match /{collectionName}/{recordId} {';
const gate="collectionName != 'warehouse_order_drafts'";
if(rules.split(marker).length!==2||rules.split(gate).length!==5)throw Error('P05_SOURCE_RULES_LAYOUT_CHANGED');
const fragment=`
      // P05 TEST: opaque receipts, atomically bound to exact source revision and changed fields.
      match /push_events/{eventId} {
        function p05RecordPath(d) {
          return /databases/$(database)/documents/projects/$(projectId)/$(d.collectionName)/$(d.recordId);
        }
        function p05GroupMatches(d) {
          return (d.collectionName == 'crew_records' && d.group == 'crew')
            || (d.collectionName == 'inventory' && d.group in ['warehouse_in','warehouse_out'])
            || (d.collectionName == 'floor_plans' && d.group == 'floorplan')
            || (d.collectionName == 'rooms' && d.group in ['floorplan','acceptance'])
            || (d.collectionName == 'defects' && d.group == 'defect')
            || (d.collectionName == 'checklist' && d.group == 'checklist');
        }
        function p05LegacyCreate(d) { return d.collectionName in ['crew_records','inventory']; }
        function p05PayloadValid(d) {
          return d.keys().hasOnly(['collectionName','recordId','revision','actorUid','group','createdAt','oldStageIndex','newStageIndex'])
            && d.keys().hasAll(['collectionName','recordId','revision','actorUid','group','createdAt'])
            && p05GroupMatches(d)
            && d.recordId is string && d.recordId.matches('^[A-Za-z0-9._:-]{1,150}$')
            && d.recordId != '.' && d.recordId != '..'
            && d.revision is int && d.revision >= 1
            && (p05LegacyCreate(d)
              ? eventId == d.collectionName + '__' + d.recordId
              : eventId == d.collectionName + '__' + d.recordId + '__' + d.group + '__' + string(d.revision))
            && d.actorUid == request.auth.uid && d.createdAt == request.time
            && (d.collectionName == 'rooms' || !d.keys().hasAny(['oldStageIndex','newStageIndex']));
        }
        function p05Active(row) {
          return row.get('deleted',false) == false && row.get('deletedAt',null) == null;
        }
        function p05Progress(row) {
          return row.get('status','') in ['Đang làm','Đã hoàn thành']
            || row.get('inspectionStatus','') in ['Đạt nghiệm thu','Chưa đạt (Cần sửa)'];
        }
        function p05NewStageWitness(d,after) {
          let rows = after.get('subItems',[]);
          let j = d.get('newStageIndex',-1);
          return rows is list && j is int && j >= 0 && j < rows.size()
            && rows[j] is map && rows[j].get('id','') is string && rows[j].get('id','') != ''
            && p05Progress(rows[j]);
        }
        function p05StageChanged(a,b,g) {
          return a is map && b is map && a.get('id','') is string && a.get('id','') != ''
            && a.get('id','') == b.get('id','')
            && (g == 'acceptance'
             ? b.diff(a).affectedKeys().hasAny(['status','inspectionStatus'])
             : b.diff(a).affectedKeys().hasAny(['highlightRegions','highlightShapes','highlightColor','highlightCountPoints','highlightCountRegionMode']));
        }
        function p05StageWitness(d,before,after) {
          let oldStages = before.get('subItems',[]);
          let newStages = after.get('subItems',[]);
          let i = d.get('oldStageIndex',-1);
          let j = d.get('newStageIndex',-1);
          return oldStages is list && newStages is list && i is int && j is int
            && i >= 0 && i < oldStages.size() && j >= 0 && j < newStages.size()
            && p05StageChanged(oldStages[i],newStages[j],d.group);
        }
        function p05CreateValid(d,after) {
          return d.revision == 1 && after.createdByUid == request.auth.uid
            && ((d.collectionName == 'crew_records' && d.group == 'crew')
              || (d.collectionName == 'inventory'
                && ((after.type == 'in' && d.group == 'warehouse_in') || (after.type == 'out' && d.group == 'warehouse_out')))
              || d.collectionName in ['floor_plans','defects','checklist']
              || (d.collectionName == 'rooms' && (d.group == 'floorplan'
                || (d.group == 'acceptance'
                  && (after.get('frameStatus','') in ['Đang làm','Đã hoàn thành']
                    || after.get('boardStatus','') in ['Đang làm','Đã hoàn thành']
                    || after.get('frameInspectionStatus','') in ['Đạt nghiệm thu','Chưa đạt (Cần sửa)']
                    || after.get('boardInspectionStatus','') in ['Đạt nghiệm thu','Chưa đạt (Cần sửa)']
                    || after.get('inspectionStatus','') in ['Đạt nghiệm thu','Chưa đạt (Cần sửa)']
                    || p05NewStageWitness(d,after))))));
        }
        function p05UpdateValid(d,before,after) {
          let fields = after.diff(before).affectedKeys();
          return !p05LegacyCreate(d) && p05Active(before)
            && before.id == d.recordId && before.revision is int && d.revision > before.revision
            && ((d.collectionName == 'floor_plans' && fields.hasAny(['floorName','structureGroupId','imageRevision','imageCloudRevision','imageAssetId','storagePath','driveFileId','highlightMetricCalibration','cadAlignment']))
              || (d.collectionName == 'defects' && fields.hasAny(['status','category','description','severity','assignedTo','teamId','dueDate','completedAt','floorId','roomId']))
              || (d.collectionName == 'checklist' && fields.hasAny(['status','category','title','teamId','dueDate','notes','inspectedBy','inspectedAt','floorId','roomId']))
              || (d.collectionName == 'rooms'
                && ((d.group == 'floorplan' && fields.hasAny(['floorId','x','y','width','height','points','isPolyline','cadSource','categoryHighlightRegions','categoryHighlightShapes','categoryHighlightTotalShapes']))
                  || (d.group == 'acceptance' && fields.hasAny(['frameStatus','boardStatus','frameInspectionStatus','boardInspectionStatus','inspectionStatus']))
                  || (fields.hasAny(['subItems']) && p05StageWitness(d,before,after)))));
        }
        function p05SourceValid(d) {
          let sourcePath = p05RecordPath(d);
          let after = getAfter(sourcePath).data;
          return existsAfter(sourcePath) && p05Active(after)
            && after.id == d.recordId && after.revision == d.revision
            && after.updatedByUid == request.auth.uid
            && (!exists(sourcePath)
              ? p05CreateValid(d,after)
              : p05UpdateValid(d,get(sourcePath).data,after));
        }
        allow create: if canEdit(projectId) && p05PayloadValid(request.resource.data)
          && p05SourceValid(request.resource.data);
        allow read, update, delete: if false;
      }

`;
const candidate=rules.replaceAll(gate,gate+" && collectionName != 'push_events'")
  .replace('allow read: if isMember(projectId);\n          allow delete: if canAdminOperate(projectId);\n          allow create, update: if false;',
    "allow read: if collectionName != 'push_events' && isMember(projectId);\n          allow delete: if collectionName != 'push_events' && canAdminOperate(projectId);\n          allow create, update: if false;")
  .replace(marker,()=>fragment+marker);
if(candidate===rules||!candidate.includes("allow read: if collectionName != 'push_events' && isMember(projectId);"))throw Error('P05_GENERATOR_GUARD');
fs.writeFileSync('firestore.push-p05.generated.rules',candidate);
fs.writeFileSync('firebase.push-p05.generated.json',JSON.stringify({firestore:{rules:'firestore.push-p05.generated.rules'},emulators:{auth:{host:'127.0.0.1',port:9099},firestore:{host:'127.0.0.1',port:8080},ui:{enabled:false},singleProjectMode:true}}));
console.log('P05 test-only rules generated from exact repository Rules; no deploy');
