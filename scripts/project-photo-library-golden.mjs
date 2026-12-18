import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canMutateLibraryRow,libraryPage,libraryFilterValues,sortLibraryRows,collectLibraryRows,searchLibraryRows,makePhotoLibraryZip,libraryCsv,LIBRARY_BATCH_LIMIT} from '../src/utils/projectPhotoLibrary.ts';
const base={id:'a',projectId:'P',entityId:'C',entityType:'crewRecord',category:'crew_progress',createdAt:1,updatedAt:1,mimeType:'image/png',fileName:'a.png'};
const parents={crewRecords:[{id:'C',taskDescription:'Khung xương',notes:'Ghi chú đội',teamName:'Đội 1',date:'2026-12-16',floorId:'F'}],inventory:[{id:'I',type:'out',materialName:'Tấm',notes:'Phiếu xuất'}],defects:[{id:'D',description:'Sửa lỗi',floorId:'F'}],floorPlans:[{id:'F',floorName:'Tầng 1'}]};
const list=[base,{...base,id:'b',entityType:'inventory',entityId:'I',category:'warehouse_receipt'},{...base,id:'c',entityType:'defect',entityId:'D',category:'defect_after'}, {...base,id:'foreign',projectId:'Q'}, {...base,id:'chat',entityType:'chat',category:'chat_attachment'}, {...base,id:'deleted',deletedAt:1}, {...base,id:'pending',binaryUploadState:'pending'}, {...base,id:'orphan',entityId:'missing'}, {...base,id:'wrong',category:'warehouse_receipt'}];
const rows=collectLibraryRows('P',list,parents);assert.deepEqual(rows.map(r=>r.photo.id),['a','b','c']);assert.equal(searchLibraryRows(rows,'all','ghi chú đội').length,1);assert.equal(searchLibraryRows(rows,'all','','Tầng 1').length,2);assert.equal(searchLibraryRows(rows,'inventory','').length,1);assert.equal(collectLibraryRows('P',list,{...parents,crewRecords:[{...parents.crewRecords[0],deletedAt:1}]}).length,2);
const floorRows=collectLibraryRows('P',list,parents,parents.floorPlans);assert.equal(floorRows.length,4);assert.equal(searchLibraryRows(floorRows,'floorPlan','')[0].key,'floor:F');assert.equal(collectLibraryRows('P',list,parents,[{...parents.floorPlans[0],deletedAt:1}]).length,3);
assert.deepEqual(searchLibraryRows(floorRows,['crewRecord','defect'],'',['Tầng 1'],['Đội 1']).map(r=>r.key),['photo:a']);
assert.equal(searchLibraryRows(floorRows,['crewRecord','floorPlan'],'',['Tầng 1'],[]).length,2);
assert.equal(searchLibraryRows(floorRows,[],'',[],[]).length,4);
const zip=await makePhotoLibraryZip([{name:'ảnh 1.png',blob:new Blob(['abc'])},{name:'Danh-sach.csv',blob:libraryCsv([{row:rows[0],name:'ảnh 1.png'}])}]);const b=new Uint8Array(await zip.arrayBuffer());const v=new DataView(b.buffer);assert.equal(v.getUint32(0,true),0x04034b50);assert.equal(v.getUint32(14,true),0x352441c2);assert.equal(v.getUint32(b.length-22,true),0x06054b50);assert.equal(v.getUint16(b.length-12,true),2);await assert.rejects(makePhotoLibraryZip(Array.from({length:LIBRARY_BATCH_LIMIT+2},(_,i)=>({name:String(i),blob:new Blob(['x'])}))));
await assert.rejects(makePhotoLibraryZip([{name:'../x',blob:new Blob(['a'])},{name:'_x',blob:new Blob(['b'])}]));
console.log('PASS project photo library scope, active parents, query filters, bounded ZIP format and CRC');

const many=Array.from({length:107},(_,i)=>i);assert.equal(libraryPage(many,4,30).visible.length,17);assert.equal(libraryPage(many,9,50).page,3);assert.equal(libraryPage(many,2,100).visible.length,7);assert.equal(libraryPage(many,99,'all').visible.length,107);assert.equal(libraryPage([],9,30).page,1);assert.equal(sortLibraryRows(rows,'name',false).length,3);

// Actual attachment ID may be unrelated to the original camera filename or parent ID.
const opaqueRows=collectLibraryRows('P',[{...base,id:'photo-uuid-123',fileName:'IMG_20261216.png'}],parents);
assert.deepEqual(searchLibraryRows(opaqueRows,'all','UUID-123').map(r=>r.key),['photo:photo-uuid-123']);
const numberedRows=['10','2','1','2',''].map(n=>({...rows[0],floor:n?'Tầng '+n:'',team:n?'Đội '+n:''}));
assert.deepEqual(libraryFilterValues(numberedRows,'floor'),['Tầng 1','Tầng 2','Tầng 10']);
assert.deepEqual(libraryFilterValues(numberedRows,'team'),['Đội 1','Đội 2','Đội 10']);
console.log('PASS opaque photo-ID search and natural numbered filters');

const deletedRows=collectLibraryRows('P',list,parents,parents.floorPlans,true);
assert.deepEqual(deletedRows.map(r=>r.photo.id),['deleted']);
assert(canMutateLibraryRow('ADMIN',deletedRows[0],'restore'));
assert(!canMutateLibraryRow('EDITOR',deletedRows[0],'restore'));
for(const row of floorRows){
  assert.equal(canMutateLibraryRow('ADMIN',row,'delete'),row.source!=='floorPlan');
  assert.equal(canMutateLibraryRow('EDITOR',row,'delete'),row.source!=='floorPlan');
  assert.equal(canMutateLibraryRow('VIEWER',row,'delete'),false);
  assert.equal(canMutateLibraryRow('ADMIN',row,'restore'),false);
}
console.log('PASS lifecycle collection and role eligibility');
const lifecycle=readFileSync('src/lib/projectPhotoLibraryLifecycle.ts','utf8');
assert(lifecycle.includes('runTransaction(db') && lifecycle.includes('matchesVersion') && lifecycle.includes('transaction.get(parentRef)'));
assert(!/\b(?:deleteDoc|purgeBinaryObject|deleteStoragePath)\s*\(/.test(lifecycle));
const sync=readFileSync('src/lib/photoCloudSync.ts','utf8');
assert(sync.includes('PHOTO_LIFECYCLE_CHANGED') && sync.includes('Number(current?.revision || 0) !== cloudRevision'));
console.log('PASS transactional revision guard, no parent/physical deletion');

const sortedTrash=collectLibraryRows('P',[{...base,id:'old-delete',deletedAt:10,createdAt:1000},{...base,id:'new-delete',deletedAt:20,createdAt:1},{...base,id:'other-project',projectId:'Q',deletedAt:30}],parents,parents.floorPlans,true);
assert.deepEqual(sortLibraryRows(sortedTrash,'date',true).map(r=>r.key),['photo:new-delete','photo:old-delete']);
const config=readFileSync('src/components/GoogleConfigTab.tsx','utf8');
assert(config.includes('data-hnl-trash-photo-section')&&config.includes('scope="trash"')&&config.includes('trashOperations.length + warehouseTrashCount + equipmentTrashCount + photoTrashCount'));
assert(config.includes('confirmedPhoto.length')&&config.includes('purgeRequest={photoPurgeRequest}'));
assert(lifecycle.includes('trashDiscardedAt:now')&&lifecycle.includes('fetchProjectUserRoleFromCloud'));
const {photoTrashExpiry,photoTrashRecoverable}=await import('../src/utils/projectPhotoLibrary.ts');
assert.equal(photoTrashExpiry({deletedAt:1000},7),1000+7*86400000);
assert.equal(photoTrashExpiry({deletedAt:1000,photoTrashExpiresAt:5000},90),5000);
assert.equal(photoTrashRecoverable({deletedAt:1000,trashDiscardedAt:2000}),false);
assert.equal(collectLibraryRows('P',[{...base,deletedAt:1000,trashDiscardedAt:2000}],parents,[],true).length,0);
assert.equal(collectLibraryRows('P',[{...base,deletedAt:1000,entityId:'missing'}],parents,[],true).length,0);
assert.equal(collectLibraryRows('P',[{...base,deletedAt:1000,entityId:'missing',photoTrashExpiresAt:5000}],parents,[],true).length,1);
assert(canMutateLibraryRow('ADMIN',deletedRows[0],'purge'));
assert(!canMutateLibraryRow('EDITOR',deletedRows[0],'purge'));
const library=readFileSync('src/components/ProjectPhotoLibrary.tsx','utf8');
assert(!library.includes('setDeletedOnly'));assert(library.includes("if(showDeleted&&userRole!=='ADMIN')return null"));
console.log('PASS photo Trash scope, deletion-date order, combined purge count and ADMIN-only recovery');

// Selection follows filters, never a hidden row; paging and sorting do not discard matching IDs.
const {librarySelectionInFilter,libraryFileName,formatLibraryBytes,libraryRowDate}=await import('../src/utils/projectPhotoLibrary.ts');
assert.deepEqual(librarySelectionInFilter(['photo:a','photo:b','photo:a','foreign'],searchLibraryRows(rows,['crewRecord'],'')),['photo:a']);
assert.deepEqual(librarySelectionInFilter(['photo:b','photo:a'],sortLibraryRows(rows,'name',true)),['photo:b','photo:a']);
assert.deepEqual(librarySelectionInFilter(['photo:a'],[]),[]);
assert.equal(librarySelectionInFilter(many.map(i=>'photo:'+i),many.map(i=>({...rows[0],key:'photo:'+i}))).length,30);
const names=[{...rows[0],label:'Z',photo:{...rows[0].photo,fileName:'IMG_2.png'}},{...rows[1],label:'A',photo:{...rows[1].photo,fileName:'IMG_10.png'}}];
assert.deepEqual(sortLibraryRows(names,'name',false).map(libraryFileName),['IMG_2.png','IMG_10.png']);
assert.equal(formatLibraryBytes(1024),'1 KB');assert.equal(formatLibraryBytes(1048576),'1.00 MB');assert.equal(formatLibraryBytes(undefined),'—');
assert.equal(libraryRowDate({...rows[0],date:''}),1);
assert.deepEqual(sortLibraryRows([{...rows[0],date:'02/12/2026'},{...rows[1],date:'11/08/2026'}],'date',true).map(r=>r.key),['photo:a','photo:b']);
console.log('PASS filter-scoped selection, actual filename sorting, date and size metadata');
