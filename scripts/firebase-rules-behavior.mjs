import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  setDoc,
  getDoc,
  getDocFromServer,
  disableNetwork,
  enableNetwork,
  terminate,
  updateDoc,
  deleteDoc,
  deleteField,
  FieldPath,
  runTransaction,
  writeBatch,
  getDocsFromServer,
  onSnapshot,
  collection,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import {
  getStorage,
  connectStorageEmulator,
  ref,
  uploadBytes,
} from 'firebase/storage';

const projectId = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'demo-hnl-qltc-rules';
const app = initializeApp({
  apiKey: 'demo-key',
  authDomain: `${projectId}.firebaseapp.com`,
  projectId,
  storageBucket: `${projectId}.firebasestorage.app`,
}, `rules-${Date.now()}`);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
connectFirestoreEmulator(db, '127.0.0.1', 8080);
connectStorageEmulator(storage, '127.0.0.1', 9199);

const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const ownerEmail = `owner-${nonce}@example.test`;
const editorEmail = `editor-${nonce}@example.test`;
const viewerEmail = `viewer-${nonce}@example.test`;
const password = 'RulesTest-123456!';
const pid = `proj-rules-${nonce}`;

async function expectAllowed(label, fn) {
  try {
    await fn();
    console.log(`PASS allow: ${label}`);
  } catch (err) {
    console.error(`FAIL expected allow: ${label}`, err?.code || err?.message || err);
    throw err;
  }
}

async function expectDenied(label, fn) {
  try {
    await fn();
  } catch (err) {
    const text = String(err?.code || err?.message || err).toLowerCase();
    if (text.includes('permission') || text.includes('unauthorized') || text.includes('storage/unauthorized')) {
      console.log(`PASS deny: ${label}`);
      return;
    }
    console.error(`FAIL unexpected error while expecting deny: ${label}`, err);
    throw err;
  }
  throw new Error(`FAIL expected deny: ${label}`);
}

async function signIn(email) {
  await signOut(auth).catch(() => {});
  return signInWithEmailAndPassword(auth, email, password);
}

try {
  const ownerCred = await createUserWithEmailAndPassword(auth, ownerEmail, password);
  const ownerUid = ownerCred.user.uid;

  // RC2.2.3 regression: a fresh/disposable Emulator has no project root yet.
  // The signed-in owner must be able to probe that missing root without Rules
  // evaluating projectDoc(...).data on null and throwing an evaluation error.
  await expectAllowed('authenticated owner can probe missing project root before first claim', async () => {
    const missing = await getDoc(doc(db, 'projects', pid));
    if (missing.exists()) throw new Error('fresh rules-test project unexpectedly already exists');
  });

  await expectAllowed('owner creates project after missing-root probe', () => setDoc(doc(db, 'projects', pid), {
    id: pid,
    name: 'Rules Project',
    ownerUid,
    ownerEmail,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }));

  await createUserWithEmailAndPassword(auth, editorEmail, password);
  const viewerCred = await createUserWithEmailAndPassword(auth, viewerEmail, password);
  const viewerUid = viewerCred.user.uid;
  await expectDenied('unlisted authenticated user cannot read an existing project root', () => getDoc(doc(db, 'projects', pid)));
  await signIn(ownerEmail);

  await expectAllowed('admin/owner adds canonical EDITOR member', () => setDoc(doc(db, 'projects', pid, 'members', editorEmail), {
    email: editorEmail, role: 'EDITOR', active: true, assignedAt: Date.now(),
  }));
  await expectAllowed('admin/owner adds canonical VIEWER member', () => setDoc(doc(db, 'projects', pid, 'members', viewerEmail), {
    email: viewerEmail, role: 'VIEWER', active: true, assignedAt: Date.now(),
  }));
  await expectDenied('admin cannot write arbitrary member role', () => setDoc(doc(db, 'projects', pid, 'members', `bad-${nonce}@example.test`), {
    email: `bad-${nonce}@example.test`, role: 'SUPERROOT', active: true,
  }));

  const memberContactRef = doc(db, 'projects', pid, 'memberContacts', editorEmail);
  await expectAllowed('ADMIN writes private member contact', () => setDoc(memberContactRef, {
    projectId: pid, email: editorEmail, phone: '0901234567', displayName: 'Editor Test',
    updatedAt: Date.now(), updatedByUid: ownerUid,
  }));
  await expectAllowed('ADMIN reads private member contact', () => getDoc(memberContactRef));

  const sharedSettingsRef = doc(db, 'projects', pid, 'settings', 'shared');
  const trashRef = doc(db, 'projects', pid, 'trash', 'TRASH-RULE-1');
  await expectAllowed('ADMIN creates shared project settings', () => setDoc(sharedSettingsRef, {
    id: 'shared', driveAutoSyncEnabled: false, updatedAt: Date.now(),
  }));
  await expectAllowed('ADMIN creates trash metadata', () => setDoc(trashRef, {
    id: 'TRASH-RULE-1', action: 'DELETE', entityType: 'room', entityId: 'ROOM-X', createdAt: Date.now(),
  }));
  await expectDenied('ADMIN cannot recreate legacy floor-plan Firestore metadata', () => setDoc(doc(db, 'projects', pid, 'floor_plan_images', 'FP-LEGACY-RULE-1'), {
    id: 'FP-LEGACY-RULE-1', projectId: pid, floorPlanId: 'FP-RULE-OLD', updatedAt: Date.now(),
  }));

  const workVolumeRef = doc(db, 'projects', pid, 'work_volumes', 'WV-RULE-1');
  const workVolumeFinancialRef = doc(db, 'projects', pid, 'work_volume_financials', 'WV-RULE-1');
  await expectAllowed('ADMIN creates work-volume master definition without embedded unit price', () => setDoc(workVolumeRef, {
    id: 'WV-RULE-1', title: 'Trần chìm', floor: 'Tầng 1', category: 'Trần', unit: 'm²',
    planned: 350, actual: 0, status: 'Chưa thi công',
    revision: 1, createdAt: Date.now(), updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  await expectAllowed('ADMIN writes isolated work-volume financial record', () => setDoc(workVolumeFinancialRef, {
    id: 'WV-RULE-1', projectId: pid, workVolumeId: 'WV-RULE-1', unitPrice: 110000, updatedAt: Date.now(),
  }));
  await expectAllowed('ADMIN reads isolated work-volume financial record', () => getDoc(workVolumeFinancialRef));
  const catalogRef=doc(db,'projects',pid,'work_child_catalog','child-demo');
  const catalogClaim=doc(db,'projects',pid,'work_child_catalog_registry','c'.repeat(64));
  const catalogRate=doc(db,'projects',pid,'work_child_catalog_rates','child-demo');
  const membership=doc(db,'projects',pid,'work_child_catalog_membership','WV-RULE-1');
  const membershipPayload=version=>({parentId:'WV-RULE-1',version,updatedAt:serverTimestamp(),updatedByUid:ownerUid});
  const catalogData={parentId:'WV-RULE-1',name:'Khung',originName:'Khung',unit:'m²',archived:false,revision:1,claim:'c'.repeat(64),originClaim:'c'.repeat(64),
    updatedAt:serverTimestamp(),updatedByUid:ownerUid};
  await expectDenied('Child catalog requires existing atomic name claim',()=>setDoc(catalogRef,catalogData));
  await expectDenied('Old client atomic name claim without membership bump is denied',()=>{
    const batch=writeBatch(db);batch.set(catalogRef,catalogData);batch.set(catalogClaim,{childId:'child-demo',parentId:'WV-RULE-1'});return batch.commit();
  });
  await expectAllowed('Admin claims and creates child metadata atomically',()=>{
    const batch=writeBatch(db);
    batch.set(catalogRef,catalogData);batch.set(catalogClaim,{childId:'child-demo',parentId:'WV-RULE-1'});batch.set(membership,membershipPayload(1));
    return batch.commit();
  });
  await expectAllowed('Admin sets child price before room references exist',()=>setDoc(catalogRate,
    {parentId:'WV-RULE-1',unit:'m²',amount:12000,revision:1,updatedAt:serverTimestamp(),updatedByUid:ownerUid}));
  await expectAllowed('Admin stores bounded original child rate formula',()=>updateDoc(catalogRate,{amount:12000,expression:'6000*2',expressionPreset:'comma_dot',revision:2,updatedAt:serverTimestamp()}));
  await expectDenied('Child formula without preset denied',()=>updateDoc(catalogRate,{expressionPreset:deleteField(),revision:3,updatedAt:serverTimestamp()}));
  await expectDenied('Child formula with executable content denied',()=>updateDoc(catalogRate,{expression:'alert(1)',revision:3,updatedAt:serverTimestamp()}));
  await expectDenied('Child formula with null amount denied',()=>updateDoc(catalogRate,{amount:null,revision:3,updatedAt:serverTimestamp()}));
  await expectDenied('Child formula over length denied',()=>updateDoc(catalogRate,{expression:'1+'.repeat(100)+'1',revision:3,updatedAt:serverTimestamp()}));
  await expectDenied('Child formula invalid preset denied',()=>updateDoc(catalogRate,{expressionPreset:'other',revision:3,updatedAt:serverTimestamp()}));
  await expectAllowed('Admin numeric overwrite clears child rate formula',()=>updateDoc(catalogRate,{amount:0,expression:deleteField(),expressionPreset:deleteField(),revision:3,updatedAt:serverTimestamp()}));
  await expectDenied('Prices cannot leak into member-readable catalog metadata via generic match',()=>updateDoc(catalogRef,
    {amount:12000,revision:2,updatedAt:serverTimestamp()}));
  await expectDenied('Admin cannot change child unit in place',()=>updateDoc(catalogRef,{unit:'Bộ',revision:2,updatedAt:serverTimestamp()}));
  await expectDenied('Catalog price outside project scope denied',()=>getDocFromServer(doc(db,'projects',pid+'-other','work_child_catalog_rates','child-demo')));
  await expectDenied('Catalog child claim cannot be stolen',()=>updateDoc(catalogClaim,{childId:'another'}));

  const progressRef=doc(db,'projects',pid,'work_child_progress_weights','WV-RULE-1');
  const progressPayload={parentId:'WV-RULE-1',revision:1,membershipVersion:1,childIds:['child-demo','child-other'],basisPoints:[4000,6000],updatedAt:serverTimestamp(),updatedByUid:ownerUid};
  await expectDenied('Progress weights reject incomplete sum',()=>setDoc(progressRef,{...progressPayload,basisPoints:[4000,5000]}));
  await expectDenied('Progress weights reject duplicate child IDs',()=>setDoc(progressRef,{...progressPayload,childIds:['child-demo','child-demo']}));
  await expectDenied('Progress weights reject zero stage',()=>setDoc(progressRef,{...progressPayload,basisPoints:[0,10000]}));
  await expectDenied('Progress weights reject mismatched array lengths',()=>setDoc(progressRef,{...progressPayload,childIds:['child-demo']}));
  await expectDenied('Progress weights reject malicious price field',()=>setDoc(progressRef,{...progressPayload,amount:12345}));
  await expectDenied('Progress weights reject noninteger basis points',()=>setDoc(progressRef,{...progressPayload,basisPoints:[3999.5,6000.5]}));
  await expectDenied('Progress weights reject forged writer UID',()=>setDoc(progressRef,{...progressPayload,updatedByUid:'forged'}));
  await expectDenied('Progress weights reject forged parent ID',()=>setDoc(progressRef,{...progressPayload,parentId:'other'}));
  await expectDenied('Old client weight without membershipVersion denied',()=>{const {membershipVersion,...old}=progressPayload;return setDoc(progressRef,old);});
  await expectDenied('Stale membershipVersion denied',()=>setDoc(progressRef,{...progressPayload,membershipVersion:0}));
  await expectAllowed('ADMIN writes atomic exact parent weights',()=>setDoc(progressRef,progressPayload));
  await expectDenied('Progress weights stale revision denied',()=>setDoc(progressRef,progressPayload));
  await expectDenied('Progress weights cross-project read denied',()=>getDocFromServer(doc(db,'projects',pid+'-other','work_child_progress_weights','WV-RULE-1')));
  await expectDenied('Progress weights deletion denied',()=>deleteDoc(progressRef));
  await expectDenied('Invalid parent weights roll back price in same atomic batch',()=>{
    const batch=writeBatch(db);
    batch.update(catalogRate,{amount:999,revision:4,updatedAt:serverTimestamp(),updatedByUid:ownerUid});
    batch.update(progressRef,{revision:2,basisPoints:[3000,6000],updatedAt:serverTimestamp(),updatedByUid:ownerUid});
    return batch.commit();
  });
  assert.equal((await getDocFromServer(catalogRate)).data().amount,0);
  assert.equal((await getDocFromServer(progressRef)).data().revision,1);
  await expectAllowed('Valid parent weights and price save in same atomic batch',()=>{
    const batch=writeBatch(db);
    batch.update(catalogRate,{amount:999,revision:4,updatedAt:serverTimestamp(),updatedByUid:ownerUid});
    batch.update(progressRef,{revision:2,basisPoints:[3000,7000],updatedAt:serverTimestamp(),updatedByUid:ownerUid});
    return batch.commit();
  });
  assert.equal((await getDocFromServer(catalogRate)).data().amount,999);
  assert.deepEqual((await getDocFromServer(progressRef)).data().basisPoints,[3000,7000]);
  const eight=doc(db,'projects',pid,'work_child_progress_weights','P-EIGHT');
  const eightPayload={...progressPayload,parentId:'P-EIGHT',membershipVersion:0,childIds:Array.from({length:8},(_,i)=>'child-'+i),basisPoints:Array(8).fill(1250)};
  await expectAllowed('Progress weights validate all 8 allowed slots',()=>setDoc(eight,eightPayload));
  await expectAllowed('Progress weights 8-slot group and price save atomically',()=>{
    const batch=writeBatch(db);
    batch.update(catalogRate,{amount:1000,revision:5,updatedAt:serverTimestamp(),updatedByUid:ownerUid});
    batch.update(eight,{revision:2,basisPoints:[1200,1300,...Array(6).fill(1250)],updatedAt:serverTimestamp(),updatedByUid:ownerUid});
    return batch.commit();
  });


  await expectAllowed('Full 8-slot metadata registry price and weights save atomically',()=>{
    const batch=writeBatch(db);
    const nextClaim='b'.repeat(64);
    batch.set(doc(db,'projects',pid,'work_child_catalog_registry',nextClaim),{childId:'child-demo',parentId:'WV-RULE-1'});
    batch.set(membership,membershipPayload(2));
    batch.update(catalogRef,{name:'Khung mới',claim:nextClaim,revision:2,updatedAt:serverTimestamp(),updatedByUid:ownerUid});
    batch.update(catalogRate,{amount:1001,revision:6,updatedAt:serverTimestamp(),updatedByUid:ownerUid});
    batch.update(progressRef,{revision:3,membershipVersion:2,childIds:['child-demo',...Array.from({length:7},(_,i)=>'stage-'+i)],basisPoints:Array(8).fill(1250),updatedAt:serverTimestamp(),updatedByUid:ownerUid});
    return batch.commit();
  });
  assert.equal((await getDocFromServer(catalogRef)).data().name,'Khung mới');
  assert.equal((await getDocFromServer(catalogRate)).data().amount,1001);
  assert.equal((await getDocFromServer(progressRef)).data().revision,3);
  await expectDenied('Progress weights reject 9 slots even if total is 10000',()=>setDoc(eight,{...eightPayload,revision:3,childIds:[...eightPayload.childIds,'child-extra'],basisPoints:[...Array(8).fill(1100),1200]}));


  const teamRateRef = doc(db, 'projects', pid, 'team_payment_rates', 'current-'+'a'.repeat(64));
  const teamRatePayload = {kind:'current',categoryId:'WV-RULE-1',childName:'Lắp khung',originChildName:'Lắp khung',unit:'m²',amount:125000,
    stageRefs:['["R1","S1"]'],revision:1,updatedAt:serverTimestamp(),updatedByUid:ownerUid};
  await expectAllowed('ADMIN creates a current project team rate', () => setDoc(teamRateRef,teamRatePayload));
  await expectAllowed('ADMIN lists private team rates', () => getDocsFromServer(collection(db,'projects',pid,'team_payment_rates')));
  await expectAllowed('ADMIN overwrites the same rate ID', () => updateDoc(teamRateRef,{amount:129000,revision:2,updatedAt:serverTimestamp()}));
  await expectAllowed('ADMIN renames rate display without changing ID', () => updateDoc(teamRateRef,{childName:'Lắp khung mới',revision:3,updatedAt:serverTimestamp()}));
  await expectDenied('stale rate revision cannot be updated', () => updateDoc(teamRateRef,{amount:129000,revision:3,updatedAt:serverTimestamp()}));
  await expectDenied('rate category cannot change', () => updateDoc(teamRateRef,{categoryId:'WV-OTHER',revision:4,updatedAt:serverTimestamp()}));
  await expectDenied('rate unit cannot change', () => updateDoc(teamRateRef,{unit:'m',revision:4,updatedAt:serverTimestamp()}));
  await expectDenied('rate origin cannot change', () => updateDoc(teamRateRef,{originChildName:'Khác',revision:4,updatedAt:serverTimestamp()}));
  await expectDenied('rate linked IDs cannot be removed', () => updateDoc(teamRateRef,{stageRefs:['["R2","S2"]'],revision:4,updatedAt:serverTimestamp()}));
  await expectAllowed('ADMIN clears rate on same ID', () => updateDoc(teamRateRef,{amount:null,revision:4,updatedAt:serverTimestamp()}));
  await expectAllowed('ADMIN stores original legacy rate formula',()=>updateDoc(teamRateRef,{amount:12000,expression:'6.000*2',expressionPreset:'dot_comma',revision:5,updatedAt:serverTimestamp()}));
  await expectDenied('Legacy formula wrong field type denied',()=>updateDoc(teamRateRef,{expression:4,revision:6,updatedAt:serverTimestamp()}));
  await expectAllowed('ADMIN overwrites legacy expression with plain numeric zero',()=>updateDoc(teamRateRef,{amount:0,expression:deleteField(),expressionPreset:deleteField(),revision:6,updatedAt:serverTimestamp()}));
  await expectDenied('existing rate cannot be deleted', () => deleteDoc(teamRateRef));
  await expectDenied('negative amount is rejected', () => setDoc(doc(db,'projects',pid,'team_payment_rates','current-'+'b'.repeat(64)),{...teamRatePayload,amount:-1}));
  await expectDenied('old app cannot append legacy history', () => setDoc(doc(db,'projects',pid,'team_payment_rates','legacy'),{
    categoryId:'WV-RULE-1',childName:'Lắp khung',unit:'m²',amount:125000,effectiveAt:Timestamp.now(),createdAt:serverTimestamp(),createdByUid:ownerUid}));
  await expectDenied('rate outside project membership is unreadable', () => getDocsFromServer(collection(db,'projects',pid+'-other','team_payment_rates')));

  await expectAllowed('ADMIN restore may sanitize a legacy work-volume price field with deleteField merge', () => setDoc(workVolumeRef, {
    unitPrice: deleteField(), revision: 2, updatedAt: Date.now() + 1,
  }, { merge: true }));
  await expectDenied('ADMIN cannot embed unitPrice back into shared work-volume document', () => setDoc(doc(db, 'projects', pid, 'work_volumes', 'WV-PRICE-LEAK'), {
    id: 'WV-PRICE-LEAK', title: 'Không được phép', floor: 'Tầng 1', category: 'Trần', unit: 'm²',
    planned: 1, actual: 0, unitPrice: 123456, status: 'Chưa thi công',
    revision: 1, createdAt: Date.now(), updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));

  // Material norm reset: top-level masks must replace maps even when one key remains.
  const normResetRef = doc(db, 'projects', pid, 'material_norms', 'NORM-RESET-RULE-1');
  const normResetFixture = {
    id: 'NORM-RESET-RULE-1', materialId: 'MAT-RESET-1', materialName: 'Tấm kiểm thử',
    category: 'Tấm', unit: 'Tấm', quotaQuantity: 0, unitNormPerM2: 0.35,
    workCategoryIds: ['A', 'B'], workCategories: ['Trần.A', 'Trần B'],
    workCategoryNormsById: { A: 0.5, B: 0.8 },
    workCategoryChildCatalogIdsById: { A: ['stage-frame'], B: ['stage-board'] },
    workCategoryNorms: { 'Trần.A': 0.5, 'Trần B': 0.8 },
    inputExpressions: { 'workCategoryNorm:A': '1/2', 'workCategoryNorm:B': '4/5', unitNormPerM2: '7/20' },
    revision: 1, updatedAt: Date.now(), deleted: false, deletedAt: null,
  };
  await expectAllowed('ADMIN creates norm reset fixture', () => setDoc(normResetRef, normResetFixture));
  const replaceNormMaps = (payload) => {
    const batch = writeBatch(db);
    batch.set(normResetRef, payload, { mergeFields: Object.keys(payload) });
    return batch.commit();
  };
  await expectAllowed('ADMIN clears one override and expression, preserving zero and other keys', async () => {
    await replaceNormMaps({
      workCategoryNormsById: { B: 0 }, workCategoryNorms: { 'Trần B': 0 }, workCategoryChildCatalogIdsById: { B: ['stage-board'] },
      inputExpressions: { unitNormPerM2: '7/20' }, revision: 2, updatedAt: Date.now() + 1,
    });
    const stored = (await getDocFromServer(normResetRef)).data();
    assert.deepEqual(stored.workCategoryNormsById, { B: 0 });
    assert.deepEqual(stored.workCategoryChildCatalogIdsById, { B: ['stage-board'] });
    assert.deepEqual(stored.workCategoryNorms, { 'Trần B': 0 });
    assert.deepEqual(stored.inputExpressions, { unitNormPerM2: '7/20' });
    assert.equal(stored.materialId, normResetFixture.materialId);
    assert.deepEqual(stored.workCategoryIds, normResetFixture.workCategoryIds);
    assert.equal(stored.unitNormPerM2, 0.35);
  });
  await expectDenied('same revision cannot replay stale norm map', () => replaceNormMaps({
    workCategoryNormsById: { A: 0.5, B: 0.8 }, revision: 2, updatedAt: Date.now() + 2,
  }));
  await expectAllowed('offline ADMIN clears all remaining overrides; reconnect removes keys', async () => {
    // Use a separate SDK instance for the reconnect test. The primary Rules client
    // switches accounts immediately afterward; do not restart its Watch stream.
    const reconnectApp = initializeApp(app.options, `norm-reset-reconnect-${nonce}`);
    const reconnectAuth = getAuth(reconnectApp);
    const reconnectDb = getFirestore(reconnectApp);
    connectAuthEmulator(reconnectAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(reconnectDb, '127.0.0.1', 8080);
    let networkDisabled = false;
    try {
      await signInWithEmailAndPassword(reconnectAuth, ownerEmail, password);
      const reconnectRef = doc(reconnectDb, 'projects', pid, 'material_norms', normResetRef.id);
      assert.equal((await getDocFromServer(reconnectRef)).data().revision, 2);
      await disableNetwork(reconnectDb);
      networkDisabled = true;
      const payload = {
        workCategoryNormsById: {}, workCategoryNorms: {}, inputExpressions: { unitNormPerM2: '7/20' }, workCategoryChildCatalogIdsById: {},
        revision: 3, updatedAt: Date.now() + 3,
      };
      const batch = writeBatch(reconnectDb);
      batch.set(reconnectRef, payload, { mergeFields: Object.keys(payload) });
      const pending = batch.commit();
      pending.catch(() => {});
      await enableNetwork(reconnectDb);
      networkDisabled = false;
      await pending;
      // Read from the independent primary client to verify server durability.
      const stored = (await getDocFromServer(normResetRef)).data();
      assert.deepEqual(stored.workCategoryNormsById, {});
      assert.deepEqual(stored.workCategoryChildCatalogIdsById, {});
      assert.deepEqual(stored.workCategoryNorms, {});
      assert.deepEqual(stored.inputExpressions, { unitNormPerM2: '7/20' });
      assert.equal(stored.unitNormPerM2, 0.35);
      assert.equal(stored.revision, 3);
    } finally {
      if (networkDisabled) await enableNetwork(reconnectDb);
      await terminate(reconnectDb);
      await deleteApp(reconnectApp);
    }
  });
  await signIn(editorEmail);
  await expectDenied('EDITOR cannot overwrite norm maps', () => replaceNormMaps({
    workCategoryNormsById: { B: 9 }, workCategoryChildCatalogIdsById:{B:['forbidden']}, revision: 4, updatedAt: Date.now() + 4,
  }));
  await signIn(viewerEmail);
  await expectDenied('VIEWER cannot overwrite norm maps', () => replaceNormMaps({
    workCategoryNormsById: { B: 9 }, workCategoryChildCatalogIdsById:{B:['forbidden']}, revision: 4, updatedAt: Date.now() + 4,
  }));
  await signIn(ownerEmail);

  // Equipment catalog: ADMIN-only metadata, reversible soft delete, never hard delete.
  const equipmentRef = doc(db, 'projects', pid, 'equipment_catalog', 'EQ-RULE-TEST-1');
  const equipmentFixture = {
    id: 'EQ-RULE-TEST-1', projectId: pid, name: 'Máy cắt kiểm thử', unit: 'Cái',
    category: 'Thiết bị', brand: '', model: '', specifications: '', notes: '',
    revision: 1, createdAt: Date.now(), updatedAt: Date.now(),
  };
  await expectAllowed('ADMIN creates equipment master', () => setDoc(equipmentRef, equipmentFixture));
  await expectAllowed('ADMIN edits equipment display label without modifying warehouse name', () => updateDoc(equipmentRef, {
    displayName: 'Máy hàn CO₂', revision: 2, updatedAt: Date.now() + 2,
  }));
  await expectDenied('ADMIN cannot change warehouse-identity name directly', () => updateDoc(equipmentRef, {
    name: 'Mã đổi không an toàn', revision: 3, updatedAt: Date.now() + 4,
  }));
  await expectDenied('ADMIN cannot use blank display label', () => updateDoc(equipmentRef, {
    displayName: '', revision: 3, updatedAt: Date.now() + 6,
  }));
  await expectAllowed('ADMIN changes equipment metadata unit with revision', () => updateDoc(equipmentRef, {
    unit: 'Bộ', revision: 3, updatedAt: Date.now() + 10,
  }));
  await expectAllowed('ADMIN soft-deletes equipment identity', () => updateDoc(equipmentRef, {
    deletedAt: Date.now(), deletedByUid: ownerUid, revision: 4, updatedAt: Date.now() + 20,
  }));
  await expectDenied('ADMIN cannot edit trashed equipment metadata', () => updateDoc(equipmentRef, {
    category: 'Đổi trái phép', revision: 5, updatedAt: Date.now() + 30,
  }));
  await expectDenied('ADMIN cannot hard-delete equipment master', () => deleteDoc(equipmentRef));
  await expectAllowed('ADMIN restores equipment by original identity', () => updateDoc(equipmentRef, {
    deletedAt: null, deletedByUid: null, revision: 5, updatedAt: Date.now() + 40,
  }));
  await expectDenied('ADMIN cannot mark deletedAt as unsafe string', () => updateDoc(equipmentRef, {
    deletedAt: 'unsafe', deletedByUid: ownerUid, revision: 6, updatedAt: Date.now() + 50,
  }));
  await expectAllowed('ADMIN assigns equipment manual order without changing inventory', () => updateDoc(equipmentRef, {
    order: 2, revision: 6, updatedAt: Date.now() + 60,
  }));
  await expectDenied('ADMIN cannot assign invalid negative manual order', () => updateDoc(equipmentRef, {
    order: -1, revision: 6, updatedAt: Date.now() + 70,
  }));
  await expectDenied('ADMIN cannot assign fractional manual order', () => updateDoc(equipmentRef, {
    order: 1.5, revision: 6, updatedAt: Date.now() + 80,
  }));

  // Catalog mass metadata: legacy records remain readable, valid values preserve
  // immutable identity/revision, and invalid values fail closed.
  await expectAllowed('ADMIN adds valid kgPerUnit metadata to legacy equipment', () => updateDoc(equipmentRef, {
    kgPerUnit: 0.65, revision: 7, updatedAt: Date.now() + 90,
  }));
  await expectDenied('ADMIN cannot set zero kgPerUnit', () => updateDoc(equipmentRef, {
    kgPerUnit: 0, revision: 8, updatedAt: Date.now() + 100,
  }));
  await expectDenied('ADMIN cannot set negative kgPerUnit', () => updateDoc(equipmentRef, {
    kgPerUnit: -1, revision: 8, updatedAt: Date.now() + 110,
  }));
  await expectDenied('ADMIN cannot set kgPerUnit string', () => updateDoc(equipmentRef, {
    kgPerUnit: '0.65', revision: 8, updatedAt: Date.now() + 120,
  }));
  await expectDenied('ADMIN cannot set kgPerUnit beyond maximum', () => updateDoc(equipmentRef, {
    kgPerUnit: 1000000000001, revision: 8, updatedAt: Date.now() + 130,
  }));
  await expectDenied('ADMIN cannot bypass revision guard with kgPerUnit', () => updateDoc(equipmentRef, {
    kgPerUnit: 0.7, revision: 9, updatedAt: Date.now() + 140,
  }));
  await expectAllowed('ADMIN clears optional kgPerUnit without deleting equipment', () => updateDoc(equipmentRef, {
    kgPerUnit: null, revision: 8, updatedAt: Date.now() + 150,
  }));

  // Irreversible discard reserves the equipment ID and prevents old-client restore.
  const discardedEquipmentRef = doc(db, 'projects', pid, 'equipment_catalog', 'EQ-RULE-DISCARD-1');
  const discardedEquipmentFixture = { ...equipmentFixture, id: 'EQ-RULE-DISCARD-1', name: 'Máy dọn kiểm thử' };
  await expectAllowed('ADMIN creates equipment for discard test', () => setDoc(discardedEquipmentRef, discardedEquipmentFixture));
  const trashDeletedAt = Date.now() + 1000;
  const trashDiscardedAt = trashDeletedAt + 100;
  const discardEquipmentFields = { trashDiscardedAt, trashDiscardedByUid: ownerUid, revision: 3, updatedAt: trashDiscardedAt };
  await expectDenied('ADMIN cannot discard active equipment', () => updateDoc(discardedEquipmentRef, { ...discardEquipmentFields, revision: 2 }));
  await expectAllowed('ADMIN soft-deletes equipment for discard', () => updateDoc(discardedEquipmentRef, {
    deletedAt: trashDeletedAt, deletedByUid: ownerUid, revision: 2, updatedAt: trashDeletedAt,
  }));
  await signIn(editorEmail);
  await expectDenied('EDITOR cannot discard equipment tombstone', () => updateDoc(discardedEquipmentRef, { ...discardEquipmentFields, trashDiscardedByUid: auth.currentUser.uid }));
  await signIn(viewerEmail);
  await expectDenied('VIEWER cannot discard equipment tombstone', () => updateDoc(discardedEquipmentRef, { ...discardEquipmentFields, trashDiscardedByUid: auth.currentUser.uid }));
  await signIn(ownerEmail);
  await expectDenied('ADMIN cannot discard equipment with stale revision', () => updateDoc(discardedEquipmentRef, { ...discardEquipmentFields, revision: 4 }));
  await expectDenied('ADMIN cannot discard equipment and change metadata', () => updateDoc(discardedEquipmentRef, { ...discardEquipmentFields, unit: 'Mét' }));
  await expectDenied('ADMIN cannot discard using another actor', () => updateDoc(discardedEquipmentRef, { ...discardEquipmentFields, trashDiscardedByUid: 'another' }));
  await expectAllowed('ADMIN discards deleted equipment preserving identity', () => updateDoc(discardedEquipmentRef, discardEquipmentFields));
  await expectDenied('ADMIN old-client restore denied after discard', () => updateDoc(discardedEquipmentRef, { deletedAt: null, deletedByUid: null, revision: 4, updatedAt: trashDiscardedAt + 1 }));
  await expectDenied('ADMIN cannot clear discard marker', () => updateDoc(discardedEquipmentRef, { trashDiscardedAt: null, revision: 4, updatedAt: trashDiscardedAt + 1 }));
  await expectDenied('ADMIN cannot hard-delete discarded identity', () => deleteDoc(discardedEquipmentRef));
  const discardedEquipmentReadback = (await getDoc(discardedEquipmentRef)).data();
  assert.equal(discardedEquipmentReadback.id, discardedEquipmentFixture.id);
  assert.equal(discardedEquipmentReadback.name, discardedEquipmentFixture.name);
  assert.equal(discardedEquipmentReadback.deletedAt, trashDeletedAt);
  assert.equal(discardedEquipmentReadback.trashDiscardedAt, trashDiscardedAt);

  // One project-scoped draft per material/unit; no stock mutation.
  const orderKey = JSON.stringify(['material','thanh xương','cây']);
  const orderRef = doc(db, 'projects', pid, 'warehouse_order_drafts', encodeURIComponent(orderKey));
  const orderFixture = {
    projectId: pid, itemKey: orderKey, quantity: 24, kgPerUnit: 0.75,
    quantityExpression: '=12*2', kgPerUnitExpression: '', expectedDeliveryDate: '',
    revision: 1, updatedAt: Date.now(), updatedByUid: ownerUid,
  };
  await expectAllowed('ADMIN creates shared order draft without mutating stock', () => setDoc(orderRef, orderFixture));
  await expectAllowed('ADMIN reads shared order draft', () => getDoc(orderRef));
  const orderDateKey = 'hnl-warehouse-order-expected-date';
  const orderDateRef = doc(db, 'projects', pid, 'warehouse_order_drafts', encodeURIComponent(orderDateKey));
  await expectAllowed('ADMIN sets expected delivery date without warehouse ledger write', () => setDoc(orderDateRef, {
    projectId: pid, itemKey: orderDateKey, quantity: 0, kgPerUnit: null,
    quantityExpression: '', kgPerUnitExpression: '', expectedDeliveryDate: '2026-10-30',
    revision: 1, updatedAt: Date.now(), updatedByUid: ownerUid,
  }));
  await expectDenied('ADMIN cannot skip order draft revision', () => updateDoc(orderRef, {
    quantity: 99, revision: 3, updatedByUid: ownerUid,
  }));
  await expectDenied('ADMIN cannot add unrelated order field', () => updateDoc(orderRef, {
    stockBalance: 1000, revision: 2, updatedByUid: ownerUid,
  }));
  await expectDenied('ADMIN cannot hard-delete order draft', () => deleteDoc(orderRef));

  await signIn(editorEmail);
  const editorUid = auth.currentUser.uid;

  await expectAllowed('EDITOR reads shared order draft', () => getDoc(orderRef));
  await expectAllowed('EDITOR reads expected order date', () => getDoc(orderDateRef));
  await expectAllowed('EDITOR updates quantity with next version', () => updateDoc(orderRef, {
    quantity: 30, quantityExpression: '=15*2', revision: 2,
    updatedAt: Date.now(), updatedByUid: editorUid,
  }));
  await expectDenied('EDITOR cannot replace order project identity', () => updateDoc(orderRef, {
    projectId: 'other-project', revision: 3, updatedByUid: editorUid,
  }));
  await expectDenied('EDITOR cannot hard-delete shared order draft', () => deleteDoc(orderRef));
  await expectAllowed('EDITOR reads private member contact', () => getDoc(memberContactRef));
  await expectDenied('EDITOR cannot write private member contact', () => setDoc(memberContactRef, {
    projectId: pid, email: editorEmail, phone: '0999999999', displayName: 'Editor Escalation',
    updatedAt: Date.now(), updatedByUid: editorUid,
  }, { merge: true }));

  await signIn(viewerEmail);
  await expectAllowed('VIEWER remains a valid project member', () => getDoc(doc(db, 'projects', pid)));
  await expectAllowed('VIEWER reads shared order draft', () => getDoc(orderRef));
  await expectAllowed('VIEWER reads delivery date', () => getDoc(orderDateRef));
  await expectDenied('VIEWER cannot update order quantity', () => updateDoc(orderRef, {
    quantity: 5, revision: 3, updatedByUid: viewerUid,
  }));
  await expectDenied('VIEWER cannot create order draft', () => setDoc(doc(db,'projects',pid,'warehouse_order_drafts','viewer-draft'), {
    ...orderFixture, itemKey:'viewer-draft', updatedByUid:viewerUid,
  }));

  await expectDenied('VIEWER cannot read private member contact', () => getDoc(memberContactRef));
  await expectDenied('VIEWER cannot write private member contact', () => setDoc(doc(db, 'projects', pid, 'memberContacts', viewerEmail), {
    projectId: pid, email: viewerEmail, phone: '0888888888', displayName: 'Viewer Test',
    updatedAt: Date.now(), updatedByUid: viewerUid,
  }));
  await signIn(editorEmail);

  await expectAllowed('EDITOR may read equipment master', () => getDoc(equipmentRef));
  await expectDenied('EDITOR cannot change equipment kgPerUnit', () => updateDoc(equipmentRef, {
    kgPerUnit: 0.55, revision: 9, updatedAt: Date.now() + 160,
  }));
  await expectDenied('EDITOR cannot soft-delete equipment master', () => updateDoc(equipmentRef, {
    deletedAt: Date.now(), deletedByUid: editorUid, revision: 5, updatedAt: Date.now() + 60,
  }));
  await expectDenied('EDITOR cannot reorder equipment master', () => updateDoc(equipmentRef, {
    order: 1, revision: 6, updatedAt: Date.now() + 90,
  }));
  await expectDenied('EDITOR cannot hard-delete equipment master', () => deleteDoc(equipmentRef));
  await expectAllowed('EDITOR reads work-volume master definition', () => getDoc(workVolumeRef));
  await expectDenied('EDITOR cannot read isolated work-volume financial record', () => getDoc(workVolumeFinancialRef));
  await expectDenied('EDITOR cannot read a team rate', () => getDocFromServer(teamRateRef));
  await expectAllowed('EDITOR can read child catalog metadata only',()=>getDocFromServer(catalogRef));
  await expectDenied('EDITOR cannot read child catalog price',()=>getDocFromServer(catalogRate));
  await expectDenied('EDITOR cannot update child metadata',()=>updateDoc(catalogRef,
    {name:'Không được sửa',revision:2,updatedAt:serverTimestamp(),updatedByUid:auth.currentUser.uid}));

  await expectAllowed('EDITOR can read nonfinancial parent weights',()=>getDocFromServer(progressRef));
  await expectDenied('EDITOR cannot edit parent weights',()=>updateDoc(progressRef,{revision:4,basisPoints:Array(8).fill(1250),updatedAt:serverTimestamp(),updatedByUid:auth.currentUser.uid}));
  await expectDenied('EDITOR cannot list team rates', () => getDocsFromServer(collection(db,'projects',pid,'team_payment_rates')));
  await expectDenied('EDITOR cannot create a team rate', () => setDoc(doc(db,'projects',pid,'team_payment_rates','current-'+'c'.repeat(64)),{...teamRatePayload,updatedByUid:auth.currentUser.uid}));
  await expectDenied('EDITOR cannot update a team rate', () => updateDoc(teamRateRef,{amount:5,revision:5,updatedAt:serverTimestamp(),updatedByUid:auth.currentUser.uid}));
  await signIn(viewerEmail);
  await expectDenied('VIEWER cannot read a team rate', () => getDocFromServer(teamRateRef));
  await expectAllowed('VIEWER can read child catalog metadata only',()=>getDocFromServer(catalogRef));
  await expectAllowed('VIEWER can read nonfinancial progress weights',()=>getDocFromServer(progressRef));
  await expectDenied('VIEWER cannot edit parent weights via generic rule',()=>updateDoc(progressRef,{revision:4,basisPoints:Array(8).fill(1250),updatedAt:serverTimestamp(),updatedByUid:auth.currentUser.uid}));
  await expectDenied('VIEWER cannot list child prices through generic match',()=>getDocsFromServer(collection(db,'projects',pid,'work_child_catalog_rates')));

  await expectDenied('VIEWER cannot list team rates', () => getDocsFromServer(collection(db,'projects',pid,'team_payment_rates')));
  await signIn(editorEmail);

  await expectDenied('EDITOR cannot create work-volume master definition', () => setDoc(doc(db, 'projects', pid, 'work_volumes', 'WV-RULE-EDITOR'), {
    id: 'WV-RULE-EDITOR', title: 'Editor created', floor: 'Tầng 1', category: 'Trần', unit: 'm²',
    planned: 100, actual: 0, unitPrice: 0, status: 'Chưa thi công', revision: 1, updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  await expectDenied('EDITOR cannot change work-volume structure', () => updateDoc(workVolumeRef, {
    title: 'Editor renamed', revision: 2, updatedAt: Date.now() + 10,
  }));
  await expectDenied('EDITOR cannot write master actual directly', () => updateDoc(workVolumeRef, {
    actual: 25, status: 'Đang thi công', revision: 2, updatedAt: Date.now() + 20,
  }));

  await expectAllowed('EDITOR reads shared settings', () => getDoc(sharedSettingsRef));
  await expectDenied('EDITOR cannot read protected Trash snapshots', () => getDoc(trashRef));
  await expectDenied('EDITOR cannot mutate shared settings', () => updateDoc(sharedSettingsRef, {
    driveAutoSyncEnabled: true, updatedAt: Date.now() + 30,
  }));
  await expectDenied('EDITOR cannot create shared settings', () => setDoc(doc(db, 'projects', pid, 'settings', 'editor-settings'), {
    id: 'editor-settings', value: true, updatedAt: Date.now(),
  }));
  await expectDenied('EDITOR cannot create trash metadata', () => setDoc(doc(db, 'projects', pid, 'trash', 'TRASH-EDITOR'), {
    id: 'TRASH-EDITOR', action: 'DELETE', entityType: 'room', entityId: 'ROOM-Y', createdAt: Date.now(),
  }));
  await expectDenied('EDITOR cannot delete trash metadata', () => deleteDoc(trashRef));
  await expectDenied('EDITOR cannot create unclassified future project collection', () => setDoc(doc(db, 'projects', pid, 'future_structure', 'FUTURE-EDITOR'), {
    id: 'FUTURE-EDITOR', label: 'must fail closed', revision: 1, updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));

  const floorPlanRef = doc(db, 'projects', pid, 'floor_plans', 'FP-RULE-1');
  const roomRef = doc(db, 'projects', pid, 'rooms', 'ROOM-RULE-1');
  await signIn(ownerEmail);
  await expectAllowed('ADMIN creates floor-plan structure', () => setDoc(floorPlanRef, {
    id: 'FP-RULE-1', floorName: 'Tầng 1', order: 0, revision: 1, updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  // P1 O03: a Cloud lock MUST stop stale clients from creating or moving a
  // floor into the group while a two-phase delete is in progress. The deleted
  // group ID remains denied after lock release, until an atomic restore.
  const raceGroupId = 'SG-RACE-TEST';
  const floorRacePayload = (id, structureGroupId) => ({
    id, floorName: 'Tầng kiểm thử', structureGroupId, order: 1,
    revision: 1, updatedAt: Date.now(), deleted: false, deletedAt: null,
  });
  await expectAllowed('ADMIN can create floor before group-delete lock', () =>
    setDoc(doc(db, 'projects', pid, 'floor_plans', 'FP-RACE-EXISTING'),
      floorRacePayload('FP-RACE-EXISTING', raceGroupId)));
  await expectAllowed('ADMIN acquires delete lock in shared settings', () =>
    updateDoc(sharedSettingsRef, { structureGroupDeleteLocks: { [raceGroupId]: { token: 'RACE-TEST', lockedAt: Date.now() } } }));
  await expectDenied('ADMIN cannot create floor in locked Khu/Khối', () =>
    setDoc(doc(db, 'projects', pid, 'floor_plans', 'FP-RACE-LOCKED'),
      floorRacePayload('FP-RACE-LOCKED', raceGroupId)));
  await expectDenied('ADMIN cannot move existing floor into locked Khu/Khối', () =>
    updateDoc(floorPlanRef, { structureGroupId: raceGroupId, revision: 2, updatedAt: Date.now() + 1 }));
  await expectAllowed('ADMIN can still create floor in unlocked Khu/Khối', () =>
    setDoc(doc(db, 'projects', pid, 'floor_plans', 'FP-RACE-OTHER'),
      floorRacePayload('FP-RACE-OTHER', 'SG-OTHER-TEST')));
  await expectAllowed('ADMIN closes lock and records deleted group guard atomically', () =>
    updateDoc(sharedSettingsRef, { structureGroupDeleteLocks: {}, structureGroupDeletedIds: [raceGroupId] }));
  await expectDenied('ADMIN cannot resurrect floor in deleted Khu/Khối', () =>
    setDoc(doc(db, 'projects', pid, 'floor_plans', 'FP-RACE-STALE'),
      floorRacePayload('FP-RACE-STALE', raceGroupId)));
  await expectAllowed('ADMIN clears deleted-group guard on restore', () =>
    updateDoc(sharedSettingsRef, { structureGroupDeletedIds: [] }));
  await expectAllowed('ADMIN may create floor after original group is restored', () =>
    setDoc(doc(db, 'projects', pid, 'floor_plans', 'FP-RACE-RESTORED'),
      floorRacePayload('FP-RACE-RESTORED', raceGroupId)));

  // Real two-user race on two separate Firebase Auth/Firestore clients.
  // A second ADMIN starts a floor write AFTER the delete lock commits.
  // The server must reject that stale-floor write while the first ADMIN
  // reads the complete floor index and deletes the empty Khu/Khối.
  const secondApp = initializeApp({
    apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId,
  }, `rules-second-admin-${nonce}`);
  try {
    const secondAuth = getAuth(secondApp);
    const secondDb = getFirestore(secondApp);
    connectAuthEmulator(secondAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(secondDb, '127.0.0.1', 8080);
    const secondEmail = `admin2-${nonce}@example.test`;
    await createUserWithEmailAndPassword(secondAuth, secondEmail, password);
    await expectAllowed('owner grants real second ADMIN for race regression', () =>
      setDoc(doc(db, 'projects', pid, 'members', secondEmail), {
        email: secondEmail, role: 'ADMIN', active: true, assignedAt: Date.now(),
      }));
    const activeGroup = 'SG-TWO-ADMIN';
    const activeStructure = {
      enabled: true, label: 'Khu / Khối',
      groups: [
        { id: 'SG-MAIN', name: 'Khu đang làm', order: 0 },
        { id: activeGroup, name: 'Khu thử xóa', order: 1 },
      ],
      defaultGroupId: 'SG-MAIN',
    };
    await expectAllowed('ADMIN initializes two-group Cloud structure', () =>
      updateDoc(sharedSettingsRef, { structure: activeStructure, trash: { enabled: true, retentionDays: 7 } }));
    const token = 'LOCK-TWO-ADMIN';
    await expectAllowed('first ADMIN locks group before querying floors', () =>
      runTransaction(db, async (tx) => {
        const snap = await tx.get(sharedSettingsRef);
        if (!snap.exists()) throw Error('TWO_ADMIN_SETTINGS_MISSING');
        tx.update(sharedSettingsRef, {
          structureGroupDeleteLocks: { ...(snap.data().structureGroupDeleteLocks || {}),
            [activeGroup]: { token, lockedAt: Date.now() } },
        });
      }));
    const secondFloor = doc(secondDb, 'projects', pid, 'floor_plans', 'FP-TWO-ADMIN-LATE');
    await expectDenied('second ADMIN cannot create a floor after first ADMIN locks group', () =>
      setDoc(secondFloor, floorRacePayload('FP-TWO-ADMIN-LATE', activeGroup)));
    // Real Cloud query follows the lock. The second client's denied row
    // must not appear, and the group removal/Trash receipt commit together.
    const indexed = await getDocsFromServer(collection(db, 'projects', pid, 'floor_plans'));
    await expectAllowed('first ADMIN commits empty-group deletion and receipt atomically', () =>
      runTransaction(db, async (tx) => {
        const settings = await tx.get(sharedSettingsRef);
        if (settings.data()?.structureGroupDeleteLocks?.[activeGroup]?.token !== token) {
          throw Error('TWO_ADMIN_LOCK_LOST');
        }
        const floors = await Promise.all(indexed.docs.map((entry) => tx.get(entry.ref)));
        if (floors.some((item) => item.exists() && item.data()?.structureGroupId === activeGroup)) {
          throw Error('TWO_ADMIN_GROUP_NOT_EMPTY');
        }
        tx.update(sharedSettingsRef, {
          structure: { ...activeStructure, groups: activeStructure.groups.filter((g) => g.id !== activeGroup) },
          structureGroupDeleteLocks: {}, structureGroupDeletedIds: [activeGroup],
        });
        tx.set(doc(db, 'projects', pid, 'trash', 'TRASH-TWO-ADMIN'), {
          id: 'TRASH-TWO-ADMIN', projectId: pid, deletedAt: Date.now(),
          deletedItems: [{ collection: 'structureGroups', entityId: activeGroup }],
        });
      }));
    await expectDenied('second ADMIN cannot recreate deleted group floor after lock release', () =>
      setDoc(secondFloor, floorRacePayload('FP-TWO-ADMIN-LATE', activeGroup)));
    await expectAllowed('first ADMIN restores group and deleted-ID guard together', () =>
      runTransaction(db, async (tx) => {
        const snap = await tx.get(sharedSettingsRef);
        const deletedIds = snap.data()?.structureGroupDeletedIds || [];
        tx.update(sharedSettingsRef, {
          structure: activeStructure,
          structureGroupDeletedIds: deletedIds.filter((id) => id !== activeGroup),
        });
        tx.delete(doc(db, 'projects', pid, 'trash', 'TRASH-TWO-ADMIN'));
      }));
    await expectAllowed('second ADMIN may create floor once original group is restored', () =>
      setDoc(secondFloor, floorRacePayload('FP-TWO-ADMIN-LATE', activeGroup)));
  } finally {
    await deleteApp(secondApp);
  }

  await expectAllowed('ADMIN creates room geometry', () => setDoc(roomRef, {
    id: 'ROOM-RULE-1', floorId: 'FP-RULE-1', roomName: 'Căn 01', floorName: 'Tầng 1', workCategory: 'Trần chìm',
    x: 10, y: 10, width: 20, height: 15, frameStatus: 'Chưa làm', boardStatus: 'Chưa làm',
    workVolume: 50, inspectionStatus: 'Chưa nghiệm thu', revision: 1, updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));

  // Formula retention: isolated demo project only, two separately authenticated
  // ADMIN clients, real Firestore merge and offline queue/reconnect.
  assert.equal(projectId, 'demo-hnl-qltc-rules');
  const layerFloorRef = doc(db, 'projects', pid, 'floor_plans', 'FP-LAYER-ORDER-TEST');
  const layerTime=Date.now();
  await expectAllowed('ADMIN creates synthetic floor layer order',()=>setDoc(layerFloorRef,{
    id:'FP-LAYER-ORDER-TEST',floorName:'Layer fixture',order:0,revision:1,updatedAt:layerTime,deleted:false,deletedAt:null,
    highlightLayerOrder:['LAYER-A','LAYER-B','LAYER-C']
  }));
  const formulaRef = doc(db, 'projects', pid, 'rooms', 'ROOM-FORMULA-RETENTION');
  const ft = Date.now();
  const formulaMain = {expression:'10*5',auto:false,categoryKey:'id:CAT',unit:'m²',value:50};
  const formulaChild = {expression:'KL*2',auto:true,categoryKey:'id:CAT',unit:'m²',value:100};
  const formulaSeed = {
    id:'ROOM-FORMULA-RETENTION',floorId:'FP-RULE-1',roomName:'Formula fixture',
    x:1,y:1,width:10,height:10,frameStatus:'Chưa làm',boardStatus:'Chưa làm',
    workCategory:'Trần',workCategoryId:'CAT',workVolume:50,volumeUnit:'m²',
    categoryVolumes:{CAT:50},categoryVolumeUnits:{CAT:'m²'},
    inspectionStatus:'Chưa nghiệm thu',subItems:[{id:'S1',name:'Khung',category:'Trần',workCategoryId:'CAT',status:'Chưa làm',workVolume:100,volumeUnit:'m²'}],
    quantityFormulaSettings:{'main:id:CAT':formulaMain,'sub:S1':formulaChild},
    revision:1,updatedAt:ft,deleted:false,deletedAt:null,
  };
  await expectAllowed('ADMIN creates both retained formula expressions',()=>setDoc(formulaRef,formulaSeed));
  const categoryRoomRef=doc(db,'projects',pid,'rooms','ROOM-CATEGORY-CHANGE');
  await expectAllowed('ADMIN creates category correction fixture',()=>setDoc(categoryRoomRef,{...formulaSeed,id:'ROOM-CATEGORY-CHANGE'}));

  await expectAllowed('unrelated merge retains both stored expressions',async()=>{
    await setDoc(formulaRef,{notes:'unrelated edit',revision:2,updatedAt:ft+1},{merge:true});
    assert.deepEqual((await getDocFromServer(formulaRef)).data().quantityFormulaSettings,formulaSeed.quantityFormulaSettings);
  });
  const formulaApp=initializeApp({apiKey:'demo-key',authDomain:`${projectId}.firebaseapp.com`,projectId},`rules-formula-second-${nonce}`);
  try {
    const fa=getAuth(formulaApp),fd=getFirestore(formulaApp);
    connectAuthEmulator(fa,'http://127.0.0.1:9099',{disableWarnings:true});
    connectFirestoreEmulator(fd,'127.0.0.1',8080);
    await signInWithEmailAndPassword(fa,`admin2-${nonce}@example.test`,password);
    const fr=doc(fd,'projects',pid,'rooms','ROOM-FORMULA-RETENTION');
    const remoteLayerRef=doc(fd,'projects',pid,'floor_plans','FP-LAYER-ORDER-TEST');
    assert.deepEqual((await getDocFromServer(remoteLayerRef)).data().highlightLayerOrder,['LAYER-A','LAYER-B','LAYER-C']);
    await disableNetwork(db);
    try {
      const staleLayer=setDoc(layerFloorRef,{highlightLayerOrder:['LAYER-C','LAYER-A','LAYER-B'],revision:2,updatedAt:layerTime+1},{merge:true}).then(()=>({allowed:true}),error=>({allowed:false,error}));
      await expectAllowed('second ADMIN saves new layer order while first is offline',()=>setDoc(remoteLayerRef,{
        highlightLayerOrder:['LAYER-B','LAYER-C','LAYER-A'],revision:2,updatedAt:layerTime+2
      },{merge:true}));
      await enableNetwork(db);
      const layerOutcome=await staleLayer;
      assert.equal(layerOutcome.allowed,false,'stale offline layer change must not overwrite latest order');
      assert.match(String(layerOutcome.error?.code||layerOutcome.error?.message),/permission/i);
      const latestLayer=(await getDocFromServer(layerFloorRef)).data();
      assert.deepEqual(latestLayer.highlightLayerOrder,['LAYER-B','LAYER-C','LAYER-A']);
      assert.equal(latestLayer.floorName,'Layer fixture');
      console.log('PASS layer order: two ADMIN offline stale merge denied');
    }finally{await enableNetwork(db);}

    // An omitted key cannot undo a merge-written layer array. Use the explicit
    // empty array produced by scoped Undo, and verify the second client readback.
    const undoLayerRef=doc(db,'projects',pid,'floor_plans','FP-LAYER-UNDO-TEST');
    const remoteUndoLayerRef=doc(fd,'projects',pid,'floor_plans','FP-LAYER-UNDO-TEST');
    const ut=Date.now();
    await expectAllowed('ADMIN creates legacy floor without saved layer order',()=>setDoc(undoLayerRef,{
      id:'FP-LAYER-UNDO-TEST',floorName:'Undo fixture',revision:1,updatedAt:ut,deleted:false,deletedAt:null
    }));
    await expectAllowed('ADMIN saves first layer reorder',()=>setDoc(undoLayerRef,{
      highlightLayerOrder:['LAYER-C','LAYER-A','LAYER-B'],revision:2,updatedAt:ut+1
    },{merge:true}));
    await expectAllowed('ADMIN undo first reorder with explicit empty array',()=>setDoc(undoLayerRef,{
      highlightLayerOrder:[],revision:3,updatedAt:ut+2
    },{merge:true}));
    const undoReload=(await getDocFromServer(remoteUndoLayerRef)).data();
    assert.deepEqual(undoReload.highlightLayerOrder,[]);
    assert.equal(undoReload.floorName,'Undo fixture');
    await expectAllowed('ADMIN redo layer order after second-client readback',()=>setDoc(remoteUndoLayerRef,{
      highlightLayerOrder:['LAYER-C','LAYER-A','LAYER-B'],revision:4,updatedAt:ut+3
    },{merge:true}));
    assert.deepEqual((await getDocFromServer(undoLayerRef)).data().highlightLayerOrder,['LAYER-C','LAYER-A','LAYER-B']);
    console.log('PASS layer first Undo/Redo: merge-safe empty reset and second-client reload');
    const categoryRemoteRef=doc(fd,'projects',pid,'rooms','ROOM-CATEGORY-CHANGE');
    await expectAllowed('ADMIN replaces category maps without resurrecting old formula keys',()=>runTransaction(db,async tx=>{
      const snap=await tx.get(categoryRoomRef);
      const current=snap.data();assert.equal(current.revision,1);
      tx.update(categoryRoomRef,{
        workCategory:'Vách',workCategoryId:'CAT-NEW',
        categoryVolumes:{'CAT-NEW':50},categoryVolumeUnits:{'CAT-NEW':'m²'},
        quantityFormulaSettings:{
          'main:id:CAT-NEW':{...formulaMain,categoryKey:'id:CAT-NEW'},
          'sub:S1':{...formulaChild,categoryKey:'id:CAT-NEW'}
        },
        subItems:current.subItems.map(s=>({...s,category:'Vách',workCategoryId:'CAT-NEW'})),
        revision:2,updatedAt:ft+1
      });
    }));
    const changedCategory=(await getDocFromServer(categoryRemoteRef)).data();
    assert.deepEqual(changedCategory.categoryVolumes,{'CAT-NEW':50});
    assert.deepEqual(Object.keys(changedCategory.quantityFormulaSettings).sort(),['main:id:CAT-NEW','sub:S1']);
    assert.equal(changedCategory.subItems[0].id,'S1');
    assert.equal(changedCategory.workVolume,50);assert.equal(changedCategory.x,formulaSeed.x);
    await expectDenied('stale category correction cannot overwrite current room',()=>updateDoc(categoryRoomRef,{
      workCategory:'Trần',workCategoryId:'CAT',revision:2,updatedAt:ft+2
    }));
    assert.equal((await getDocFromServer(categoryRemoteRef)).data().workCategoryId,'CAT-NEW');
    console.log('PASS category correction: whole-map replacement and stale revision denied');
    // Room editor uses set(..., mergeFields) rather than the Quick Grid transaction.
    const editorCategoryRef=doc(db,'projects',pid,'rooms','ROOM-EDITOR-CATEGORY-FORMULA');
    const editorRemoteRef=doc(fd,'projects',pid,'rooms','ROOM-EDITOR-CATEGORY-FORMULA');
    await expectAllowed('ADMIN creates room editor category formula fixture',()=>setDoc(editorCategoryRef,{...formulaSeed,id:'ROOM-EDITOR-CATEGORY-FORMULA'}));
    const movedPayload={
      workCategory:'Vách',workCategoryId:'CAT-NEW',
      categoryVolumes:{'CAT-NEW':50},categoryVolumeUnits:{'CAT-NEW':'m²'},
      quantityFormulaSettings:{'main:id:CAT-NEW':{...formulaMain,categoryKey:'id:CAT-NEW'},'sub:S1':{...formulaChild,categoryKey:'id:CAT-NEW'}},
      subItems:formulaSeed.subItems.map(s=>({...s,category:'Vách',workCategoryId:'CAT-NEW'})),
      revision:2,updatedAt:ft+1
    };
    const writeCategory=(ref,payload)=>setDoc(ref,payload,{mergeFields:Object.keys(payload).map(k=>new FieldPath(k))});
    await disableNetwork(db);
    try{
      const queued=writeCategory(editorCategoryRef,movedPayload);
      await enableNetwork(db);await queued;
      const remote=(await getDocFromServer(editorRemoteRef)).data();
      assert.deepEqual(remote.categoryVolumes,{'CAT-NEW':50});
      assert.deepEqual(Object.keys(remote.quantityFormulaSettings).sort(),['main:id:CAT-NEW','sub:S1']);
      assert.equal(remote.subItems[0].id,'S1');assert.equal(remote.workVolume,50);assert.equal(remote.x,formulaSeed.x);
      await expectDenied('stale room editor category field-mask write denied',()=>writeCategory(editorCategoryRef,{...movedPayload,updatedAt:ft+2}));
      assert.deepEqual((await getDocFromServer(editorRemoteRef)).data().quantityFormulaSettings,remote.quantityFormulaSettings);
    }finally{await enableNetwork(db);}
    console.log('PASS room editor category field mask: offline/reconnect, second ADMIN readback, stale write denied');
    const beforeOrder = (await getDocFromServer(editorRemoteRef)).data();
    const displayOrder = { order: 2, categoryOrder: ['id:CAT-NEW', 'legacy:Khác'], childItemOrder: ['S1'] };
    await expectAllowed('ADMIN saves room display order fields only', () => writeCategory(editorCategoryRef, {
      ...displayOrder, revision: beforeOrder.revision + 1, updatedAt: beforeOrder.updatedAt + 1,
    }));
    const reopenedOrder = (await getDocFromServer(editorRemoteRef)).data();
    for (const [key, value] of Object.entries(displayOrder)) assert.deepEqual(reopenedOrder[key], value);
    assert.deepEqual(reopenedOrder.subItems, beforeOrder.subItems);
    assert.deepEqual(reopenedOrder.categoryVolumes, beforeOrder.categoryVolumes);



    assert.equal((await getDocFromServer(fr)).data().quantityFormulaSettings['sub:S1'].expression,'KL*2');
    await disableNetwork(db);
    try {
      // Attach both handlers immediately; the offline promise is settled only
      // after reconnect. Both writers start with revision 2.
      const stale=setDoc(formulaRef,{workVolume:40,categoryVolumes:{CAT:40},
        quantityFormulaSettings:{'main:id:CAT':{...formulaMain,expression:'40',value:40}},
        revision:3,updatedAt:ft+2},{merge:true}).then(()=>({allowed:true}),error=>({allowed:false,error}));
      await expectAllowed('second ADMIN saves new main/sub formula while first is offline',()=>setDoc(fr,{
        workVolume:60,categoryVolumes:{CAT:60},
        subItems:[{...formulaSeed.subItems[0],workVolume:120}],
        quantityFormulaSettings:{'main:id:CAT':{...formulaMain,expression:'12*5',value:60},'sub:S1':{...formulaChild,value:120}},
        revision:3,updatedAt:ft+3,
      },{merge:true}));
      await enableNetwork(db);
      const outcome=await stale;
      assert.equal(outcome.allowed,false,'stale queued numeric edit must not overwrite newer formula');
      assert.match(String(outcome.error?.code||outcome.error?.message),/permission/i);
      const fresh=(await getDocFromServer(formulaRef)).data();
      assert.equal(fresh.workVolume,60);assert.equal(fresh.subItems[0].workVolume,120);
      assert.equal(fresh.quantityFormulaSettings['main:id:CAT'].expression,'12*5');
      assert.equal(fresh.quantityFormulaSettings['sub:S1'].expression,'KL*2');
      console.log('PASS formula retention: offline stale merge denied after reconnect');
    }finally {await enableNetwork(db);}
    await expectAllowed('explicit numeric tombstone replaces only chosen formula',async()=>{
      await setDoc(formulaRef,{quantityFormulaSettings:{'sub:S1':{...formulaChild,expression:'120',auto:false,value:120}},revision:4,updatedAt:ft+4},{merge:true});
      const f=(await getDocFromServer(fr)).data();
      assert.equal(f.quantityFormulaSettings['main:id:CAT'].expression,'12*5');
      assert.equal(f.quantityFormulaSettings['sub:S1'].expression,'120');
      assert.equal(f.quantityFormulaSettings['sub:S1'].auto,false);
      assert.equal(f.workVolume,60);assert.equal(f.subItems[0].workVolume,120);
    });
  } finally {
    await terminate(getFirestore(formulaApp));
    await deleteApp(formulaApp);
  }

  const materialNormRef = doc(db, 'projects', pid, 'material_norms', 'NORM-RULE-1');
  const teamRef = doc(db, 'projects', pid, 'teams', 'TEAM-RULE-1');
  const checklistRef = doc(db, 'projects', pid, 'checklist', 'CHK-RULE-1');
  await expectAllowed('ADMIN creates material norm master structure', () => setDoc(materialNormRef, {
    id: 'NORM-RULE-1', materialName: 'Tấm TC', category: 'Tấm', unit: 'tấm', quotaQuantity: 10,
    revision: 1, createdAt: Date.now(), updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  await expectAllowed('ADMIN creates team directory structure', () => setDoc(teamRef, {
    id: 'TEAM-RULE-1', name: 'Đội A', leader: 'Anh A', defaultCount: 5,
    revision: 1, createdAt: Date.now(), updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  await expectAllowed('ADMIN creates checklist definition structure', () => setDoc(checklistRef, {
    id: 'CHK-RULE-1', floorName: 'Tầng 1', category: 'Trần', title: 'Kiểm tra cao độ', status: 'pending',
    revision: 1, createdAt: Date.now(), updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));

  const floorStoragePath = `projects/${pid}/floor-plans/FP-RULE-1/original.jpg`;
  await expectDenied('ADMIN cannot create new floor-plan binary in legacy Firebase Storage', () => uploadBytes(ref(storage, floorStoragePath), new Blob([new Uint8Array([9, 8, 7])], { type: 'image/jpeg' }), {
    contentType: 'image/jpeg',
    customMetadata: {
      projectId: pid, entityType: 'floorPlan', entityId: 'FP-RULE-1', assetId: 'FP-RULE-1',
      createdByUid: ownerUid, createdAt: String(Date.now()), app: 'HNL QLTC',
    },
  }));

  const manualRoomRef = doc(db, 'projects', pid, 'rooms', 'ROOM-MANUAL-ORDER-RULE');
  const manualRoomSeed = (await getDocFromServer(roomRef)).data();
  const manualRoomTime = Date.now();
  await expectAllowed('ADMIN creates legacy room without manual rank', () => setDoc(manualRoomRef, {
    ...manualRoomSeed, id: manualRoomRef.id, revision: 1, updatedAt: manualRoomTime,
  }));
  await expectAllowed('ADMIN persists room manual rank without altering geometry or quantity', async () => {
    await updateDoc(manualRoomRef, { order: 1, revision: 2, updatedAt: manualRoomTime + 1 });
    const saved = (await getDocFromServer(manualRoomRef)).data();
    assert.deepEqual(saved, {...manualRoomSeed, id: manualRoomRef.id, revision: 2, updatedAt: manualRoomTime + 1, order: 1});
  });
  await signIn(editorEmail);
  await expectAllowed('EDITOR reads floor-plan and room structure', () => Promise.all([getDoc(floorPlanRef), getDoc(roomRef)]));
  await expectAllowed('EDITOR operational merge preserves main and sub formula settings',async()=>{
    await setDoc(formulaRef,{notes:'Editor progress note',revision:5,updatedAt:ft+5},{merge:true});
    const f=(await getDocFromServer(formulaRef)).data();
    assert.equal(f.quantityFormulaSettings['main:id:CAT'].expression,'12*5');
    assert.equal(f.quantityFormulaSettings['sub:S1'].expression,'120');
  });
  await expectDenied('EDITOR cannot overwrite saved formula',()=>setDoc(formulaRef,{
    quantityFormulaSettings:{'main:id:CAT':{...formulaMain,expression:'60',value:60}},
    revision:6,updatedAt:ft+6
  },{merge:true}));
  await expectDenied('EDITOR cannot change room manual rank', () => updateDoc(manualRoomRef, {
    order: 2, revision: 3, updatedAt: manualRoomTime + 2,
  }));
  await expectDenied('EDITOR cannot change room main category',()=>updateDoc(categoryRoomRef,{
    workCategory:'Trần',workCategoryId:'CAT',revision:3,updatedAt:ft+3
  }));
  await expectDenied('EDITOR cannot reorder floor highlights',()=>setDoc(layerFloorRef,{
    highlightLayerOrder:['LAYER-A','LAYER-B','LAYER-C'],revision:3,updatedAt:layerTime+3
  },{merge:true}));
  await expectDenied('EDITOR cannot create floor-plan structure', () => setDoc(doc(db, 'projects', pid, 'floor_plans', 'FP-EDITOR'), {
    id: 'FP-EDITOR', floorName: 'Editor floor', revision: 1, updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  await expectDenied('EDITOR cannot replace/rename floor-plan structure', () => updateDoc(floorPlanRef, {
    floorName: 'Editor renamed floor', revision: 2, updatedAt: Date.now() + 10,
  }));
  await expectDenied('EDITOR cannot create room geometry', () => setDoc(doc(db, 'projects', pid, 'rooms', 'ROOM-EDITOR'), {
    id: 'ROOM-EDITOR', floorId: 'FP-RULE-1', roomName: 'Editor room', x: 1, y: 1, width: 10, height: 10,
    frameStatus: 'Chưa làm', boardStatus: 'Chưa làm', inspectionStatus: 'Chưa nghiệm thu', revision: 1, updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  const roomSnap = await getDoc(roomRef);
  const roomUpdatedAt = Number(roomSnap.data()?.updatedAt || 0);
  await expectAllowed('EDITOR can update existing room field progress', () => updateDoc(roomRef, {
    inspectionStatus: 'Đạt nghiệm thu', frameStatus: 'Đang làm', revision: 2, updatedAt: roomUpdatedAt + 10,
  }));
  await expectDenied('EDITOR cannot rename/move/resize room structure', () => updateDoc(roomRef, {
    roomName: 'Editor renamed room', x: 30, width: 25, revision: 3, updatedAt: roomUpdatedAt + 20,
  }));
  await expectDenied('EDITOR cannot soft-delete room structure', () => updateDoc(roomRef, {
    deleted: true, deletedAt: Date.now(), revision: 3, updatedAt: roomUpdatedAt + 30,
  }));

  await expectDenied('EDITOR cannot create material norm master structure', () => setDoc(doc(db, 'projects', pid, 'material_norms', 'NORM-EDITOR'), {
    id: 'NORM-EDITOR', materialName: 'Sai quyền', category: 'Tấm', unit: 'tấm', quotaQuantity: 1,
    revision: 1, updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  await expectDenied('EDITOR cannot edit material norm master structure', () => updateDoc(materialNormRef, {
    materialName: 'Editor changed norm', revision: 2, updatedAt: Date.now() + 40,
  }));
  await expectDenied('EDITOR cannot create team directory structure', () => setDoc(doc(db, 'projects', pid, 'teams', 'TEAM-EDITOR'), {
    id: 'TEAM-EDITOR', name: 'Editor team', leader: 'X', defaultCount: 1,
    revision: 1, updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  await expectDenied('EDITOR cannot edit team directory structure', () => updateDoc(teamRef, {
    name: 'Editor renamed team', revision: 2, updatedAt: Date.now() + 50,
  }));
  await expectDenied('EDITOR cannot create checklist definition', () => setDoc(doc(db, 'projects', pid, 'checklist', 'CHK-EDITOR'), {
    id: 'CHK-EDITOR', floorName: 'Tầng 1', category: 'Trần', title: 'Editor criterion', status: 'pending',
    revision: 1, updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  const checklistSnap = await getDoc(checklistRef);
  const checklistUpdatedAt = Number(checklistSnap.data()?.updatedAt || 0);
  await expectAllowed('EDITOR can update checklist inspection status', () => updateDoc(checklistRef, {
    status: 'passed', notes: 'Đã kiểm tra', inspectedBy: 'Editor', inspectedAt: new Date().toISOString(),
    revision: 2, updatedAt: checklistUpdatedAt + 10,
  }));
  await expectDenied('EDITOR cannot alter checklist definition', () => updateDoc(checklistRef, {
    title: 'Editor renamed criterion', dueDate: '2026-12-31', revision: 3, updatedAt: checklistUpdatedAt + 20,
  }));
  await expectDenied('EDITOR cannot replace floor-plan drawing binary', () => uploadBytes(ref(storage, floorStoragePath), new Blob([new Uint8Array([1, 1, 1])], { type: 'image/jpeg' }), {
    contentType: 'image/jpeg',
    customMetadata: {
      projectId: pid, entityType: 'floorPlan', entityId: 'FP-RULE-1', assetId: 'FP-RULE-1',
      createdByUid: ownerUid, createdAt: String(Date.now()), app: 'HNL QLTC',
    },
  }));

  const recordRef = doc(db, 'projects', pid, 'defects', 'DF-RULE-1');
  await expectAllowed('EDITOR creates defect operational record', () => setDoc(recordRef, {
    id: 'DF-RULE-1', description: 'test', status: 'Mới phát hiện', revision: 1,
    createdAt: Date.now(), updatedAt: Date.now(), createdByUid: editorUid,
    deleted: false, deletedAt: null,
  }));

  const first = await getDoc(recordRef);
  const firstUpdatedAt = Number(first.data()?.updatedAt || 0);
  await expectAllowed('EDITOR defect operational update is monotonic', () => updateDoc(recordRef, {
    description: 'newer', status: 'Đang xử lý', revision: 2, updatedAt: firstUpdatedAt + 10,
  }));
  await expectDenied('stale revision update rejected', () => updateDoc(recordRef, {
    description: 'stale', revision: 1, updatedAt: firstUpdatedAt + 20,
  }));
  await expectDenied('EDITOR cannot soft-delete defect business record', () => updateDoc(recordRef, {
    deleted: true, deletedAt: Date.now(), deletedByUid: editorUid, revision: 3, updatedAt: firstUpdatedAt + 30,
  }));
  await expectDenied('EDITOR cannot create defect tombstone to bypass delete gate', () => setDoc(doc(db, 'projects', pid, 'defects', 'DF-TOMBSTONE'), {
    id: 'DF-TOMBSTONE', revision: 1, updatedAt: Date.now(), deleted: true, deletedAt: Date.now(), deletedByUid: editorUid,
  }));
  await expectDenied('core hard delete rejected', () => deleteDoc(recordRef));
  // Two authenticated accounts read the same canonical Cloud lock; localStorage is
  // intentionally absent from this test. Transaction only writes lock + lifecycle.
  await expectAllowed('EDITOR locks Defect with monotonic Cloud revision', () => runTransaction(db, async (tx) => {
    const snap = await tx.get(recordRef);
    const row = snap.data();
    if (row.positionLocked === true) throw new Error('DEFECT_LOCK_ALREADY_TRUE');
    tx.update(recordRef, {
      positionLocked: true, revision: Number(row.revision || 0) + 1,
      updatedAt: Math.max(Date.now(), Number(row.updatedAt || 0) + 1),
      updatedByUid: editorUid,
    });
  }));
  await signIn(viewerEmail);
  await expectAllowed('VIEWER sees EDITOR Defect lock on another account', async () => {
    const snap = await getDoc(recordRef);
    if (snap.data()?.positionLocked !== true) throw new Error('VIEWER_DEFECT_LOCK_NOT_SHARED');
  });
  await expectDenied('VIEWER cannot unlock Defect Cloud flag', () => updateDoc(recordRef, {
    positionLocked: false, revision: 4, updatedAt: Date.now() + 1000, updatedByUid: viewerUid,
  }));
  await signIn(editorEmail);


  const inventoryRef = doc(db, 'projects', pid, 'inventory', 'INV-RULE-1');
  await expectAllowed('EDITOR creates warehouse operational record', () => setDoc(inventoryRef, {
    id: 'INV-RULE-1', materialName: 'Tấm TC', type: 'IN', quantity: 10, unit: 'tấm',
    revision: 1, createdAt: Date.now(), updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  const invSnap = await getDoc(inventoryRef);
  const invUpdatedAt = Number(invSnap.data()?.updatedAt || 0);
  await expectAllowed('EDITOR updates warehouse operational record', () => updateDoc(inventoryRef, {
    quantity: 12, revision: 2, updatedAt: invUpdatedAt + 10,
  }));
  await expectDenied('EDITOR cannot soft-delete warehouse business record', () => updateDoc(inventoryRef, {
    deleted: true, deletedAt: Date.now(), revision: 3, updatedAt: invUpdatedAt + 20,
  }));

  // P1-07: balance identity and provenance guards. These fixtures are separate
  // from the warehouse ledger: full voucher-delta validation is still pending.
  const balanceRef = doc(db, 'projects', pid, 'inventory_balances', 'BAL-RULE-1');
  const balanceNow = Date.now();
  const balanceSeed = {
    id: 'BAL-RULE-1', projectId: pid, itemKind: 'material', materialId: 'MAT-RULE-1',
    materialName: 'Tấm TC', unit: 'tấm', onHand: 10, revision: 1,
    updatedAt: balanceNow, updatedByUid: editorUid,
  };
  await expectAllowed('EDITOR can create valid derived balance metadata', () => setDoc(balanceRef, balanceSeed));
  await expectDenied('EDITOR cannot impersonate owner in new balance metadata', () => setDoc(doc(db, 'projects', pid, 'inventory_balances', 'BAL-SPOOF-UID'), {
    ...balanceSeed, id: 'BAL-SPOOF-UID', updatedByUid: ownerUid,
  }));
  await expectDenied('EDITOR cannot create balance migration tombstone', () => setDoc(doc(db, 'projects', pid, 'inventory_balances', 'BAL-SPOOF-RENAME'), {
    ...balanceSeed, id: 'BAL-SPOOF-RENAME', renamedTo: 'another-key', renamedToUnit: 'hộp',
  }));
  await expectDenied('EDITOR cannot create balance with spoofed revision', () => setDoc(doc(db, 'projects', pid, 'inventory_balances', 'BAL-SPOOF-REV'), {
    ...balanceSeed, id: 'BAL-SPOOF-REV', revision: 300,
  }));
  await expectAllowed('EDITOR may update stock balance while retaining metadata', () => updateDoc(balanceRef, {
    onHand: 11, revision: 2, updatedAt: balanceNow + 1, updatedByUid: editorUid,
  }));
  await expectDenied('EDITOR cannot swap balance materialId', () => updateDoc(balanceRef, {
    materialId: 'MAT-OTHER', onHand: 11, revision: 3, updatedAt: balanceNow + 2, updatedByUid: editorUid,
  }));
  await expectDenied('EDITOR cannot change balance material name and unit', () => updateDoc(balanceRef, {
    materialName: 'Tấm giả', unit: 'thùng', revision: 3, updatedAt: balanceNow + 2, updatedByUid: editorUid,
  }));
  await expectDenied('EDITOR cannot forge balance updater', () => updateDoc(balanceRef, {
    onHand: 12, revision: 3, updatedAt: balanceNow + 2, updatedByUid: ownerUid,
  }));
  await expectDenied('EDITOR cannot jump balance revision', () => updateDoc(balanceRef, {
    onHand: 12, revision: 99, updatedAt: balanceNow + 2, updatedByUid: editorUid,
  }));
  await expectDenied('EDITOR cannot write migration tombstone on an existing balance', () => updateDoc(balanceRef, {
    renamedTo: 'another-key', revision: 3, updatedAt: balanceNow + 2, updatedByUid: editorUid,
  }));
  // Cross-project material transfer: source OUT and target PENDING must be a
  // single committed unit; target IN and acknowledgement also commit together.
  await signIn(ownerEmail);
  const destPid = `${pid}-transfer-dest`;
  const transferSourceId = 'XK-TRANSFER-RULE-1';
  const transferId = `TR-${pid}-${transferSourceId}`;
  const transferReceiptId = `NK-${transferId}`;
  const transferOutRef = doc(db, 'projects', pid, 'inventory', transferSourceId);
  const transferInboxRef = doc(db, 'projects', destPid, 'warehouse_incoming', transferId);
  const transferReceiptRef = doc(db, 'projects', destPid, 'inventory', transferReceiptId);
  const transferSourceBalanceRef = doc(db, 'projects', pid, 'inventory_balances', 'legacy-tam-tc--tam');
  const transferDestBalanceRef = doc(db, 'projects', destPid, 'inventory_balances', 'legacy-tam-tc--tam');
  const transferNow = Date.now();
  await expectAllowed('ADMIN creates second independent project for transfer test', () => setDoc(doc(db, 'projects', destPid), {
    id: destPid, name: 'Warehouse Destination', ownerUid, ownerEmail,
    createdAt: transferNow, updatedAt: transferNow,
  }));
  await expectAllowed('ADMIN seeds source stock for transfer test', () => setDoc(transferSourceBalanceRef, {
    id: 'legacy-tam-tc--tam', projectId: pid, itemKind: 'material', materialId: null,
    materialName: 'Tấm TC', unit: 'tấm', onHand: 8, revision: 1,
    updatedAt: transferNow, updatedByUid: ownerUid,
  }));
  const sourceOut = {
    id: transferSourceId, type: 'out', itemKind: 'material', materialName: 'Tấm TC',
    materialId: null, unit: 'tấm', quantity: 2, date: '2026-11-03', handler: '', notes: '',
    sourceType: 'project-transfer-out', issuePurpose: 'external-project',
    materialKey: 'legacy-tam-tc--tam', warehouseTransferId: transferId, transferToProjectId: destPid,
    revision: 1, createdAt: transferNow, createdByUid: ownerUid,
    updatedAt: transferNow, updatedByUid: ownerUid, deleted: false, deletedAt: null,
  };
  const incoming = {
    id: transferId, fromProjectId: pid, toProjectId: destPid,
    sourceTransactionId: transferSourceId, itemKind: 'material', materialName: 'Tấm TC',
    originalMaterialId: null, unit: 'tấm', quantity: 2, date: '2026-11-03',
    handler: '', notes: '', status: 'pending', createdAt: transferNow, createdByUid: ownerUid,
  };
  await expectDenied('transfer inbox without source voucher is forbidden', () => setDoc(transferInboxRef, incoming));
  await expectDenied('transfer source voucher without inbox is forbidden', () => setDoc(transferOutRef, sourceOut));
  await expectDenied('transfer source OUT cannot deduct the wrong stock quantity', async () => {
    const batch = writeBatch(db);
    batch.set(transferOutRef, sourceOut);
    batch.update(transferSourceBalanceRef, { onHand: 7, revision: 2, updatedAt: transferNow + 1, updatedByUid: ownerUid });
    batch.set(transferInboxRef, incoming);
    await batch.commit();
  });
  await expectDenied('transfer pending inbox quantity must match source voucher', async () => {
    const batch = writeBatch(db);
    batch.set(transferOutRef, sourceOut);
    batch.update(transferSourceBalanceRef, { onHand: 6, revision: 2, updatedAt: transferNow + 1, updatedByUid: ownerUid });
    batch.set(transferInboxRef, { ...incoming, quantity: 3 });
    await batch.commit();
  });
  await expectAllowed('ADMIN commits source OUT+balance and destination PENDING atomically', async () => {
    const batch = writeBatch(db);
    batch.set(transferOutRef, sourceOut);
    batch.update(transferSourceBalanceRef, { onHand: 6, revision: 2, updatedAt: transferNow + 1, updatedByUid: ownerUid });
    batch.set(transferInboxRef, incoming);
    await batch.commit();
  });
  await expectDenied('ADMIN cannot modify linked source transfer voucher', () => updateDoc(transferOutRef, {
    quantity: 1, revision: 2, updatedAt: transferNow + 5,
  }));
  // Positive/negative pending edits must update sender OUT, inbox and sender balance
  // together. These are not independent voucher edits and never create extra stock.
  await expectDenied('linked pending correction without source balance update is forbidden', async () => {
    const batch = writeBatch(db);
    const stamp = transferNow + 8;
    batch.update(transferOutRef, {quantity:3, notes:'PENDING-CORRECT', date:'2026-11-04',
      handler:'ADMIN',revision:2,updatedAt:stamp,updatedByUid:ownerUid});
    batch.update(transferInboxRef, {quantity:3, notes:'PENDING-CORRECT', date:'2026-11-04',
      handler:'ADMIN',revision:1,updatedAt:stamp,updatedByUid:ownerUid});
    await batch.commit();
  });
  await expectAllowed('ADMIN corrects pending transfer 2 to 3 with exact source balance', async () => {
    const batch=writeBatch(db), stamp=transferNow+10;
    batch.update(transferOutRef, {quantity:3, notes:'PENDING-CORRECT', date:'2026-11-04',
      handler:'ADMIN',revision:2,updatedAt:stamp,updatedByUid:ownerUid});
    batch.update(transferInboxRef, {quantity:3, notes:'PENDING-CORRECT', date:'2026-11-04',
      handler:'ADMIN',revision:1,updatedAt:stamp,updatedByUid:ownerUid});
    batch.update(transferSourceBalanceRef, {onHand:5, revision:3, updatedAt:stamp, updatedByUid:ownerUid});
    await batch.commit();
  });
  await expectAllowed('ADMIN corrects pending transfer 3 back to 2 with rollback-safe delta', async () => {
    const batch=writeBatch(db), stamp=transferNow+15;
    batch.update(transferOutRef, {quantity:2, notes:'PENDING-CORRECT\\nPENDING-REVERT',
      date:'2026-11-03', handler:'',revision:3,updatedAt:stamp,updatedByUid:ownerUid});
    batch.update(transferInboxRef, {quantity:2, notes:'PENDING-CORRECT\\nPENDING-REVERT',
      date:'2026-11-03', handler:'',revision:2,updatedAt:stamp,updatedByUid:ownerUid});
    batch.update(transferSourceBalanceRef, {onHand:6, revision:4, updatedAt:stamp, updatedByUid:ownerUid});
    await batch.commit();
  });
  await expectDenied('destination receive voucher without paired inbox confirmation is forbidden', () => setDoc(transferReceiptRef, {
    id: transferReceiptId, type: 'in', sourceType: 'project-transfer-in', warehouseTransferId: transferId,
    materialName: 'Tấm TC', itemKind: 'material', unit: 'tấm', quantity: 2,
    revision: 1, createdAt: transferNow, updatedAt: transferNow, deleted: false, deletedAt: null,
  }));
  const destReceipt = {
    id: transferReceiptId, type: 'in', itemKind: 'material', materialName: 'Tấm TC', materialId: null,
    unit: 'tấm', quantity: 2, date: '2026-11-03', handler: '', notes: '',
    materialKey: 'legacy-tam-tc--tam', sourceType: 'project-transfer-in',
    warehouseTransferId: transferId, transferFromProjectId: pid,
    revision: 1, createdAt: transferNow + 3, createdByUid: ownerUid,
    updatedAt: transferNow + 3, updatedByUid: ownerUid, deleted: false, deletedAt: null,
  };
  await expectDenied('transfer target receipt cannot credit a different quantity', async () => {
    const batch = writeBatch(db);
    batch.set(transferReceiptRef, { ...destReceipt, quantity: 3 });
    batch.set(transferDestBalanceRef, {
      id: 'legacy-tam-tc--tam', projectId: destPid, itemKind: 'material', materialId: null,
      materialName: 'Tấm TC', unit: 'tấm', onHand: 3, revision: 1,
      updatedAt: transferNow + 3, updatedByUid: ownerUid,
    });
    batch.update(transferInboxRef, {
      status: 'received', receiptId: transferReceiptId,
      receivedAt: transferNow + 3, receivedByUid: ownerUid,
    });
    await batch.commit();
  });
  await expectAllowed('ADMIN posts target IN+balance and received acknowledgement atomically', async () => {
    const batch = writeBatch(db);
    batch.set(transferReceiptRef, destReceipt);
    batch.set(transferDestBalanceRef, {
      id: 'legacy-tam-tc--tam', projectId: destPid, itemKind: 'material', materialId: null,
      materialName: 'Tấm TC', unit: 'tấm', onHand: 2, revision: 1,
      updatedAt: transferNow + 3, updatedByUid: ownerUid,
    });
    batch.update(transferInboxRef, {
      status: 'received', receiptId: transferReceiptId,
      receivedAt: transferNow + 3, receivedByUid: ownerUid,
    });
    await batch.commit();
  });
  await expectDenied('linked received correction without receiver balance is forbidden', async () => {
    const batch=writeBatch(db), stamp=transferNow+19;
    batch.update(transferOutRef, {quantity:3, notes:'RECEIVED-AMEND',revision:4,
      updatedAt:stamp,updatedByUid:ownerUid});
    batch.update(transferInboxRef, {quantity:3, notes:'RECEIVED-AMEND',revision:3,
      updatedAt:stamp,updatedByUid:ownerUid});
    batch.update(transferReceiptRef, {quantity:3, notes:'RECEIVED-AMEND',revision:2,
      updatedAt:stamp,updatedByUid:ownerUid});
    batch.update(transferSourceBalanceRef, {onHand:5,revision:5,
      updatedAt:stamp,updatedByUid:ownerUid});
    await batch.commit();
  });
  await expectAllowed('ADMIN adjusts received transfer 2 to 3 with two balances and 3 linked docs', async () => {
    const batch=writeBatch(db), stamp=transferNow+25;
    batch.update(transferOutRef, {quantity:3, notes:'RECEIVED-AMEND',revision:4,
      updatedAt:stamp,updatedByUid:ownerUid});
    batch.update(transferInboxRef, {quantity:3, notes:'RECEIVED-AMEND',revision:3,
      updatedAt:stamp,updatedByUid:ownerUid});
    batch.update(transferReceiptRef, {quantity:3, notes:'RECEIVED-AMEND',revision:2,
      updatedAt:stamp,updatedByUid:ownerUid});
    batch.update(transferSourceBalanceRef, {onHand:5,revision:5,
      updatedAt:stamp,updatedByUid:ownerUid});
    batch.update(transferDestBalanceRef, {onHand:3,revision:2,
      updatedAt:stamp,updatedByUid:ownerUid});
    await batch.commit();
  });
  const finalTransferSource = await getDoc(transferSourceBalanceRef);
  const finalTransferTarget = await getDoc(transferDestBalanceRef);
  assert.equal(finalTransferSource.data()?.onHand, 5, 'source balance reflects 3 units delivered after correction');
  assert.equal(finalTransferTarget.data()?.onHand, 3, 'target balance reflects 3 units received after correction');
  await signIn(viewerEmail);
  await expectDenied('VIEWER cannot read unrelated target transfer inbox', () => getDoc(transferInboxRef));
  await signIn(ownerEmail);
  const beforeRoomLock = await getDoc(roomRef);
  await expectAllowed('ADMIN atomically locks Room without changing geometry', () => runTransaction(db, async (tx) => {
    const snap = await tx.get(roomRef);
    const row = snap.data();
    if (row.positionLocked === true) throw new Error('ROOM_LOCK_ALREADY_TRUE');
    tx.update(roomRef, {
      positionLocked: true, revision: Number(row.revision || 0) + 1,
      updatedAt: Math.max(Date.now(), Number(row.updatedAt || 0) + 1),
      updatedByUid: ownerUid,
    });
  }));
  await signIn(viewerEmail);
  await expectAllowed('VIEWER sees Room lock and unchanged room geometry on other account', async () => {
    const snap = await getDoc(roomRef);
    if (snap.data()?.positionLocked !== true || snap.data()?.x !== beforeRoomLock.data()?.x
      || snap.data()?.width !== beforeRoomLock.data()?.width) throw new Error('ROOM_LOCK_PARITY_OR_GEOMETRY');
  });
  await expectDenied('VIEWER cannot unlock Room Cloud flag', () => updateDoc(roomRef, {
    positionLocked: false, revision: 4, updatedAt: Date.now() + 1000, updatedByUid: viewerUid,
  }));
  await signIn(ownerEmail);

  // DEV only: two independent signed-in SDK clients remain active simultaneously.
  // This verifies the realtime lock propagation that sequential signIn() checks
  // cannot prove. No production project, warehouse transaction, or R2 access.
  const lockObserverApp = initializeApp({
    apiKey: 'demo-key', authDomain: `${projectId}.firebaseapp.com`, projectId,
  }, `rules-position-watch-${nonce}`);
  try {
    const observerAuth = getAuth(lockObserverApp);
    const observerDb = getFirestore(lockObserverApp);
    connectAuthEmulator(observerAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(observerDb, '127.0.0.1', 8080);
    await signInWithEmailAndPassword(observerAuth, viewerEmail, password);
    const observerRoomRef = doc(observerDb, 'projects', pid, 'rooms', 'ROOM-RULE-1');
    const observerDefectRef = doc(observerDb, 'projects', pid, 'defects', 'DF-RULE-1');

    function waitForOtherAccountLock(refToWatch, locked, label) {
      let unsubscribe = () => {};
      let ended = false;
      let timer;
      const settle = (error, value, resolve, reject) => {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        unsubscribe();
        if (error) reject(error); else resolve(value);
      };
      return new Promise((resolve, reject) => {
        timer = setTimeout(() => settle(new Error('OTHER_ACCOUNT_REALTIME_TIMEOUT:' + label), null, resolve, reject), 15000);
        unsubscribe = onSnapshot(refToWatch, (snapshot) => {
          if (!snapshot.exists() || snapshot.metadata.fromCache) return;
          if (snapshot.data().positionLocked === locked) settle(null, snapshot.data(), resolve, reject);
        }, (error) => settle(error, null, resolve, reject));
      });
    }

    const stockBefore = (await getDoc(balanceRef)).data();
    const roomBefore = (await getDoc(roomRef)).data();
    const defectBefore = (await getDoc(recordRef)).data();
    assert.equal(roomBefore.positionLocked, true, 'Room must be locked before two-client test');
    assert.equal(defectBefore.positionLocked, true, 'Defect must be locked before two-client test');
    async function writeBothLocksAtomically(value) {
      await runTransaction(db, async (tx) => {
        // Read all rows before writing to satisfy Firestore transaction requirements.
        const roomSnapshot = await tx.get(roomRef);
        const defectSnapshot = await tx.get(recordRef);
        if (!roomSnapshot.exists() || !defectSnapshot.exists()
            || roomSnapshot.data().positionLocked === value
            || defectSnapshot.data().positionLocked === value) {
          throw new Error('POSITION_LOCK_REALTIME_PRECONDITION_FAILED');
        }
        const now = Date.now();
        for (const snapshot of [roomSnapshot, defectSnapshot]) {
          tx.update(snapshot.ref, {
            positionLocked: value,
            revision: Number(snapshot.data().revision || 0) + 1,
            updatedAt: Math.max(now, Number(snapshot.data().updatedAt || 0) + 1),
            updatedByUid: ownerUid,
          });
        }
      });
    }

    await expectAllowed('two authenticated clients: VIEWER realtime observes ADMIN unlock Room+Defect', async () => {
      const roomObserved = waitForOtherAccountLock(observerRoomRef, false, 'room-unlock');
      const defectObserved = waitForOtherAccountLock(observerDefectRef, false, 'defect-unlock');
      await writeBothLocksAtomically(false);
      const [room, defect] = await Promise.all([roomObserved, defectObserved]);
      assert.equal(room.x, roomBefore.x);
      assert.equal(room.width, roomBefore.width);
      assert.equal(defect.description, defectBefore.description);
    });
    await expectAllowed('two authenticated clients: VIEWER realtime observes ADMIN relock Room+Defect', async () => {
      const roomObserved = waitForOtherAccountLock(observerRoomRef, true, 'room-relock');
      const defectObserved = waitForOtherAccountLock(observerDefectRef, true, 'defect-relock');
      await writeBothLocksAtomically(true);
      await Promise.all([roomObserved, defectObserved]);
    });
    const stockAfter = (await getDoc(balanceRef)).data();
    assert.deepEqual(stockAfter, stockBefore, 'Position locking must not alter the warehouse balance document');
    assert.equal((await getDoc(roomRef)).data().x, roomBefore.x, 'Position lock must not move Room');
    assert.equal((await getDoc(recordRef)).data().description, defectBefore.description, 'Position lock must not alter Defect');
    console.log('PASS position-lock REALTIME two independent signed-in SDK sessions; inventory balance unchanged');
  } finally {
    await deleteApp(lockObserverApp);
  }

  await expectAllowed('ADMIN retains atomic unit migration metadata permission', () => updateDoc(balanceRef, {
    unit: 'thùng', renamedTo: 'renamed-balance', renamedToUnit: 'thùng',
    revision: 3, updatedAt: balanceNow + 2, updatedByUid: ownerUid,
  }));
  const legacyBalanceRef = doc(db, 'projects', pid, 'inventory_balances', 'BAL-LEGACY-RULE-1');
  await expectAllowed('ADMIN seeds legacy balance without a materialId', () => setDoc(legacyBalanceRef, {
    ...balanceSeed, id: 'BAL-LEGACY-RULE-1', itemKind: 'material', materialId: null, updatedByUid: ownerUid,
  }));
  await signIn(editorEmail);
  await expectAllowed('EDITOR may fill missing legacy materialId during transaction', () => updateDoc(legacyBalanceRef, {
    materialId: 'MAT-RULE-1', onHand: 11, revision: 2, updatedAt: balanceNow + 1, updatedByUid: editorUid,
  }));
  await signIn(viewerEmail);
  await expectDenied('VIEWER cannot forge derived warehouse balance', () => updateDoc(legacyBalanceRef, {
    onHand: 999, revision: 3, updatedAt: balanceNow + 2, updatedByUid: viewerUid,
  }));
  // Actual new-team pair transaction: two independent SDK sessions, same
  // deterministic team document. Only one pair may commit, no orphan log.
  const {commitCrewAutoTeamPair}=await import('../src/lib/crewAutoTeamCloud.ts');
  await signIn(ownerEmail);
  const teamPairApp=initializeApp({apiKey:'demo-key',authDomain:projectId+'.firebaseapp.com',projectId},'crew-pair-'+nonce);
  const pairAuth=getAuth(teamPairApp);
  const pairDb=getFirestore(teamPairApp);
  connectAuthEmulator(pairAuth,'http://127.0.0.1:9099',{disableWarnings:true});
  connectFirestoreEmulator(pairDb,'127.0.0.1',8080);
  try {
    const secondAdminEmail='crew-pair-admin-'+nonce+'@example.test';
    const secondAdmin=await createUserWithEmailAndPassword(pairAuth,secondAdminEmail,password);
    await setDoc(doc(db,'projects',pid,'members',secondAdminEmail),{email:secondAdminEmail,role:'ADMIN',active:true,assignedAt:Date.now()});
    const pairTime=Date.now(), pairTeam={id:'TEAM-AUTO-PAIR',name:'Đội Pair',leader:'A',defaultCount:7,createdAt:pairTime,createdByUid:ownerUid,updatedAt:pairTime,revision:1,deleted:false,deletedAt:null};
    const pairLog=(id,team=pairTeam)=>({id,teamId:team.id,teamName:team.name,leaderName:team.leader,date:'2026-11-26',workerCount:7,taskDescription:'',createdAt:pairTime,createdByUid:ownerUid,updatedAt:pairTime,revision:1,deleted:false,deletedAt:null});
    const pairResults=await Promise.allSettled([commitCrewAutoTeamPair(db,pid,pairTeam,pairLog('CREW-PAIR-A')),commitCrewAutoTeamPair(pairDb,pid,{...pairTeam,createdByUid:secondAdmin.user.uid},{...pairLog('CREW-PAIR-B'),createdByUid:secondAdmin.user.uid})]);
    assert.equal(pairResults.filter(x=>x.status==='fulfilled').length,1);
    assert.equal((await getDocsFromServer(collection(db,'projects',pid,'teams'))).docs.filter(s=>s.id===pairTeam.id).length,1);
    const pairLogs=(await getDocsFromServer(collection(db,'projects',pid,'crew_records'))).docs.filter(s=>s.id==='CREW-PAIR-A'||s.id==='CREW-PAIR-B');
    assert.equal(pairLogs.length,1);assert.equal(pairLogs[0].data().teamId,pairTeam.id);
    const deniedTeam={...pairTeam,id:'TEAM-AUTO-DENIED',name:'Đội Denied'};
    await signIn(editorEmail);
    await expectDenied('EDITOR cannot create team through atomic crew pair',()=>commitCrewAutoTeamPair(db,pid,deniedTeam,pairLog('CREW-PAIR-DENIED',deniedTeam)));
    await signIn(viewerEmail);
    await expectDenied('VIEWER cannot create team through atomic crew pair',()=>commitCrewAutoTeamPair(db,pid,deniedTeam,pairLog('CREW-PAIR-DENIED',deniedTeam)));
    await signIn(ownerEmail);
    assert.equal((await getDoc(doc(db,'projects',pid,'teams',deniedTeam.id))).exists(),false);
    assert.equal((await getDoc(doc(db,'projects',pid,'crew_records','CREW-PAIR-DENIED'))).exists(),false);
    const conflictTeam={...pairTeam,id:'TEAM-AUTO-CONFLICT',name:'Đội Conflict'};
    const conflictLog=pairLog(pairLogs[0].id,conflictTeam);
    await assert.rejects(()=>commitCrewAutoTeamPair(db,pid,conflictTeam,conflictLog));
    assert.equal((await getDoc(doc(db,'projects',pid,'teams',conflictTeam.id))).exists(),false);
    console.log('PASS CREW AUTO TEAM transaction: two SDK sessions, one pair, denied and conflict leave no orphan');
  } finally {await deleteApp(teamPairApp);}
  await signIn(editorEmail);

  const crewRef = doc(db, 'projects', pid, 'crew_records', 'CREW-RULE-1');
  await expectDenied('EDITOR cannot create crew record without creator identity', () => setDoc(doc(db, 'projects', pid, 'crew_records', 'CREW-NO-OWNER'), {
    id: 'CREW-NO-OWNER', date: '2026-08-27', teamName: 'Đội A', workerCount: 5,
    revision: 1, createdAt: Date.now(), updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  await expectAllowed('EDITOR creates crew operational record bound to own uid', () => setDoc(crewRef, {
    id: 'CREW-RULE-1', date: '2026-08-27', teamName: 'Đội A', workerCount: 5,
    revision: 1, createdAt: Date.now(), updatedAt: Date.now(), createdByUid: editorUid,
    deleted: false, deletedAt: null,
  }));
  const crewSnap = await getDoc(crewRef);
  const crewUpdatedAt = Number(crewSnap.data()?.updatedAt || 0);
  await expectAllowed('EDITOR updates crew operational record', () => updateDoc(crewRef, {
    workerCount: 6, notes: 'Tăng ca', revision: 2, updatedAt: crewUpdatedAt + 10,
  }));
  await expectDenied('EDITOR cannot rewrite crew creator identity', () => updateDoc(crewRef, {
    createdByUid: ownerUid, revision: 3, updatedAt: crewUpdatedAt + 20,
  }));
  const crewDeletedAt = Date.now();
  await expectAllowed('EDITOR may soft-delete own crew record', () => updateDoc(crewRef, {
    deleted: true, deletedAt: crewDeletedAt, deletedByUid: editorUid, deletedBy: editorUid,
    revision: 3, updatedAt: crewUpdatedAt + 30,
  }));
  const ownCrewReceiptRef = doc(db, 'projects', pid, 'trash', 'TRASH-EDITOR-OWN-CREW');
  const ownCrewReceipt = {
    id: 'TRASH-EDITOR-OWN-CREW', projectId: pid, deletedAt: crewDeletedAt,
    expiresAt: crewDeletedAt + 7 * 86400000, retentionDays: 7,
    deletedByUid: editorUid, deletedByEmail: editorEmail,
    deletedByName: 'Editor Test', approxBytes: 125,
    deletedItems: [{ collection: 'crewRecords', entityId: 'CREW-RULE-1',
      label: 'Quân số / nhật ký: Đội A', snapshot: { id: 'CREW-RULE-1', createdByUid: editorUid } }],
    relatedBefore: {},
  };
  await expectAllowed('EDITOR saves own crew Trash receipt after tombstone', () => setDoc(ownCrewReceiptRef, ownCrewReceipt));
  await expectAllowed('EDITOR can retry the same immutable crew Trash receipt', () => setDoc(ownCrewReceiptRef, ownCrewReceipt));
  await expectDenied('EDITOR crew Trash receipt access does not grant private catalog price', () => getDocFromServer(catalogRate));
  await expectDenied('EDITOR crew Trash receipt access does not grant private catalog registry', () => getDocFromServer(catalogClaim));
  await expectDenied('EDITOR cannot read protected own crew receipt', () => getDoc(ownCrewReceiptRef));
  await expectDenied('EDITOR cannot forge another crew Trash receipt', () => setDoc(doc(db, 'projects', pid, 'trash', 'TRASH-EDITOR-FORGED'), {
    ...ownCrewReceipt, id: 'TRASH-EDITOR-FORGED',
    deletedItems: [{ collection: 'crewRecords', entityId: 'CREW-RULE-1',
      label: 'Ngụy tạo', snapshot: { id: 'CREW-RULE-1', createdByUid: ownerUid } }],
  }));
  await expectDenied('EDITOR cannot mutate an own crew Trash receipt', () => updateDoc(ownCrewReceiptRef, { deletedAt: crewDeletedAt + 100 }));

  await signIn(ownerEmail);
  const ownerCrewRef = doc(db, 'projects', pid, 'crew_records', 'CREW-OWNER-RULE-1');
  await expectAllowed('ADMIN creates crew record owned by admin', () => setDoc(ownerCrewRef, {
    id: 'CREW-OWNER-RULE-1', date: '2026-08-27', teamName: 'Đội Chủ đầu tư', workerCount: 3,
    revision: 1, createdAt: Date.now(), updatedAt: Date.now(), createdByUid: ownerUid,
    deleted: false, deletedAt: null,
  }));
  const ownerCrewSnap = await getDoc(ownerCrewRef);
  const ownerCrewUpdatedAt = Number(ownerCrewSnap.data()?.updatedAt || 0);

  // Legacy crew rows may predate createdByUid. ADMIN can keep those rows, but an
  // EDITOR must never be able to add their own creator id later and then delete it.
  const legacyCrewRef = doc(db, 'projects', pid, 'crew_records', 'CREW-LEGACY-RULE-1');
  await expectAllowed('ADMIN creates legacy crew fixture without creator uid', () => setDoc(legacyCrewRef, {
    id: 'CREW-LEGACY-RULE-1', date: '2026-08-26', teamName: 'Đội Legacy', workerCount: 2,
    revision: 1, createdAt: Date.now(), updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  const legacyCrewSnap = await getDoc(legacyCrewRef);
  const legacyCrewUpdatedAt = Number(legacyCrewSnap.data()?.updatedAt || 0);

  await signIn(editorEmail);
  await expectDenied('EDITOR cannot soft-delete another user crew record', () => updateDoc(ownerCrewRef, {
    deleted: true, deletedAt: Date.now(), deletedByUid: editorUid, deletedBy: editorUid,
    revision: 2, updatedAt: ownerCrewUpdatedAt + 10,
  }));
  await expectAllowed('EDITOR may operationally edit legacy crew without claiming ownership', () => updateDoc(legacyCrewRef, {
    workerCount: 3, revision: 2, updatedAt: legacyCrewUpdatedAt + 10,
  }));
  await expectDenied('EDITOR cannot claim legacy crew creator identity', () => updateDoc(legacyCrewRef, {
    createdByUid: editorUid, revision: 3, updatedAt: legacyCrewUpdatedAt + 20,
  }));
  await expectDenied('EDITOR cannot soft-delete legacy crew without creator identity', () => updateDoc(legacyCrewRef, {
    deleted: true, deletedAt: Date.now(), deletedByUid: editorUid, deletedBy: editorUid,
    revision: 3, updatedAt: legacyCrewUpdatedAt + 30,
  }));

  const photoMetaRef = doc(db, 'projects', pid, 'photos', 'PHOTO-META-RULE-1');
  await expectAllowed('EDITOR creates field photo metadata', () => setDoc(photoMetaRef, {
    id: 'PHOTO-META-RULE-1', entityType: 'defect', entityId: 'DF-RULE-1', fileName: 'a.jpg',
    revision: 1, createdAt: Date.now(), updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  await expectDenied('EDITOR cannot create a photo with foreign project pointer', () => setDoc(doc(db, 'projects', pid, 'photos', 'PHOTO-META-SPOOF-CREATE'), {
    id: 'PHOTO-META-SPOOF-CREATE', entityType: 'defect', entityId: 'DF-RULE-1', projectId: 'other-project',
    storageProvider: 'r2', storagePath: 'projects/other-project/media/defect/DF-RULE-1/PHOTO-META-SPOOF-CREATE/original.jpg',
    revision: 1, createdAt: Date.now(), updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  const immutableSuffix = 'a'.repeat(64);
  const immutableCreatePath = `projects/${pid}/media/defect/DF-RULE-1/PHOTO-IMMUTABLE-CREATE--${immutableSuffix}/original.jpg`;
  await expectAllowed('EDITOR may publish a new immutable content-addressed R2 photo', () => setDoc(doc(db, 'projects', pid, 'photos', 'PHOTO-IMMUTABLE-CREATE'), {
    id: 'PHOTO-IMMUTABLE-CREATE', projectId: pid, entityType: 'defect', entityId: 'DF-RULE-1',
    storageProvider: 'r2', storagePath: immutableCreatePath, cloudFileId: `r2:${immutableCreatePath}`,
    revision: 1, createdAt: Date.now(), updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  const photoSnap = await getDoc(photoMetaRef);
  const photoUpdatedAt = Number(photoSnap.data()?.updatedAt || 0);
  await expectAllowed('EDITOR can annotate a photo without changing linked identity', () => updateDoc(photoMetaRef, {
    caption: 'Đã kiểm tra thực tế', revision: 2, updatedAt: photoUpdatedAt + 1, updatedByUid: editorUid,
  }));
  await expectDenied('EDITOR cannot relink a photo to a different defect', () => updateDoc(photoMetaRef, {
    entityId: 'DF-OTHER', revision: 3, updatedAt: photoUpdatedAt + 2,
  }));
  await expectDenied('EDITOR cannot change a photo project identity', () => updateDoc(photoMetaRef, {
    projectId: 'other-project', revision: 3, updatedAt: photoUpdatedAt + 2,
  }));
  await expectDenied('EDITOR cannot forge existing photo creator timestamp', () => updateDoc(photoMetaRef, {
    createdAt: 1, revision: 3, updatedAt: photoUpdatedAt + 2,
  }));
  await expectDenied('EDITOR cannot spoof actor identity on existing photo', () => updateDoc(photoMetaRef, {
    updatedByUid: ownerUid, revision: 3, updatedAt: photoUpdatedAt + 2,
  }));
  const validR2Path = `projects/${pid}/media/defect/DF-RULE-1/PHOTO-META-RULE-1/original.jpg`;
  const validThumb = `projects/${pid}/media/defect/DF-RULE-1/PHOTO-META-RULE-1/thumb.jpg`;
  await expectDenied('EDITOR cannot spoof a cross-project R2 media pointer', () => updateDoc(photoMetaRef, {
    storageProvider: 'r2', storagePath: 'projects/other-project/media/defect/DF-RULE-1/PHOTO-META-RULE-1/original.jpg',
    revision: 3, updatedAt: photoUpdatedAt + 2,
  }));
  await expectDenied('EDITOR cannot point to another photo assetId', () => updateDoc(photoMetaRef, {
    projectId: pid, storageProvider: 'r2', storagePath: `projects/${pid}/media/defect/DF-RULE-1/ANOTHER-PHOTO/original.jpg`,
    revision: 3, updatedAt: photoUpdatedAt + 2,
  }));
  await expectAllowed('EDITOR can publish an authenticated R2 photo replacement pointer', () => updateDoc(photoMetaRef, {
    projectId: pid, storageProvider: 'r2', storagePath: validR2Path, thumbnailPath: validThumb,
    cloudFileId: `r2:${validR2Path}`, cloudUrl: `r2:${validR2Path}`,
    revision: 3, updatedAt: photoUpdatedAt + 3, updatedByUid: editorUid,
  }));
  await expectDenied('EDITOR cannot swap only the displayed R2 URL to another object', () => updateDoc(photoMetaRef, {
    cloudFileId: 'r2:projects/other-project/secret.jpg', revision: 4, updatedAt: photoUpdatedAt + 4,
  }));
  const immutableReplacementPath = `projects/${pid}/media/defect/DF-RULE-1/PHOTO-META-RULE-1--${immutableSuffix}/original.jpg`;
  await expectAllowed('EDITOR can replace photo pointer with content-addressed R2 object', () => updateDoc(photoMetaRef, {
    storagePath: immutableReplacementPath, cloudFileId: `r2:${immutableReplacementPath}`,
    cloudUrl: `r2:${immutableReplacementPath}`, revision: 4, updatedAt: photoUpdatedAt + 5,
  }));
  await expectAllowed('EDITOR may soft-delete field photo metadata', () => updateDoc(photoMetaRef, {
    deleted: true, deletedAt: Date.now(), deletedByUid: editorUid, revision: 5, updatedAt: photoUpdatedAt + 10,
  }));
  await expectDenied('EDITOR cannot silently undelete a photo they already removed', () => updateDoc(photoMetaRef, {
    deleted: false, deletedAt: null, revision: 6, updatedAt: photoUpdatedAt + 20,
  }));
  await expectDenied('EDITOR cannot manage membership', () => setDoc(doc(db, 'projects', pid, 'members', `x-${nonce}@example.test`), {
    email: `x-${nonce}@example.test`, role: 'VIEWER', active: true,
  }));

  const storagePath = `projects/${pid}/media/defect/DF-RULE-1/PHOTO-RULE-1/original.jpg`;
  await expectDenied('EDITOR cannot create new project image in legacy Firebase Storage', () => uploadBytes(ref(storage, storagePath), new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' }), {
    contentType: 'image/jpeg',
    customMetadata: {
      projectId: pid, entityType: 'defect', entityId: 'DF-RULE-1', assetId: 'PHOTO-RULE-1',
      createdByUid: editorUid, createdAt: String(Date.now()), app: 'HNL QLTC',
    },
  }));
  await expectDenied('EDITOR cannot forge storage project metadata', () => uploadBytes(ref(storage, `projects/${pid}/media/defect/DF-RULE-1/BAD/original.jpg`), new Blob([new Uint8Array([1])], { type: 'image/jpeg' }), {
    contentType: 'image/jpeg', customMetadata: { projectId: 'other-project', entityType: 'defect', entityId: 'DF-RULE-1', assetId: 'BAD', createdByUid: editorUid },
  }));

  // Regression: a stale UID ADMIN alias must never override canonical email VIEWER.
  await signIn(ownerEmail);
  await expectAllowed('ADMIN may create stale UID alias for canonical-precedence regression', () => setDoc(doc(db, 'projects', pid, 'members', viewerUid), {
    uid: viewerUid, email: viewerEmail, role: 'ADMIN', active: true, assignedAt: Date.now(), updatedAt: Date.now(),
  }));

  await signIn(viewerEmail);
  await expectAllowed('VIEWER may read equipment master', () => getDoc(equipmentRef));
  await expectDenied('VIEWER cannot change equipment kgPerUnit', () => updateDoc(equipmentRef, {
    kgPerUnit: 0.55, revision: 9, updatedAt: Date.now() + 170,
  }));
  await expectDenied('VIEWER cannot restore or delete equipment master', () => updateDoc(equipmentRef, {
    deletedAt: Date.now(), deletedByUid: viewerUid, revision: 5, updatedAt: Date.now() + 70,
  }));
  await expectAllowed('VIEWER reads project/core record', () => getDoc(recordRef));
  await expectDenied('VIEWER cannot read isolated work-volume financial record', () => getDoc(workVolumeFinancialRef));
  await expectAllowed('VIEWER reads shared settings', () => getDoc(sharedSettingsRef));
  await expectDenied('VIEWER cannot read protected Trash snapshots', () => getDoc(trashRef));
  await expectDenied('VIEWER cannot mutate shared settings', () => updateDoc(sharedSettingsRef, { driveAutoSyncEnabled: true, updatedAt: Date.now() + 300 }));
  await expectDenied('VIEWER cannot write core record', () => updateDoc(recordRef, { description: 'viewer write', revision: 3, updatedAt: Date.now() + 100 }));
  await expectDenied('VIEWER cannot create defect operational record', () => setDoc(doc(db, 'projects', pid, 'defects', 'DF-VIEWER'), {
    id: 'DF-VIEWER', description: 'viewer', status: 'Mới phát hiện', revision: 1, updatedAt: Date.now(), deleted: false, deletedAt: null,
  }));
  await expectDenied('VIEWER cannot change checklist inspection status', () => updateDoc(checklistRef, {
    status: 'defect', revision: 3, updatedAt: Date.now() + 200,
  }));
  await expectDenied('VIEWER cannot upload Storage file', () => uploadBytes(ref(storage, `projects/${pid}/media/defect/DF-RULE-1/VIEWER/original.jpg`), new Blob([new Uint8Array([1])], { type: 'image/jpeg' }), {
    contentType: 'image/jpeg', customMetadata: { projectId: pid, entityType: 'defect', entityId: 'DF-RULE-1', assetId: 'VIEWER', createdByUid: auth.currentUser.uid },
  }));

  await signIn(ownerEmail);
  await expectAllowed('ADMIN updates shared settings', () => updateDoc(sharedSettingsRef, { driveAutoSyncEnabled: true, updatedAt: Date.now() + 400 }));
  await expectAllowed('ADMIN purges non-core trash metadata', () => deleteDoc(trashRef));
  await expectDenied('project root hard delete rejected', () => deleteDoc(doc(db, 'projects', pid)));
  await expectDenied('ADMIN cannot create new project image in legacy Firebase Storage', () => uploadBytes(ref(storage, storagePath), new Blob([new Uint8Array([9])], { type: 'image/jpeg' }), {
    contentType: 'image/jpeg', customMetadata: { projectId: pid, entityType: 'defect', entityId: 'DF-RULE-1', assetId: 'PHOTO-RULE-1', createdByUid: ownerUid },
  }));

  // Deletion Undo must advance the *server* revision rather than reuse the delete revision.
  // Exercise all 8 generic Cloud business collections on disposable Auth/Firestore emulators.
  const undoCoreCollections = ['rooms', 'floor_plans', 'defects', 'crew_records',
    'work_volumes', 'material_norms', 'checklist', 'teams'];
  for (const cloudCollection of undoCoreCollections) {
    const recordId = 'UNDO-' + cloudCollection.replace(/_/g, '-');
    const undoRef = doc(db, 'projects', pid, cloudCollection, recordId);
    const base = Date.now() + 5000;
    await expectAllowed('undo ' + cloudCollection + ': create source record', () => setDoc(undoRef, {
      id: recordId, description: 'Synthetic Undo fixture', revision: 1,
      createdAt: base, updatedAt: base, deleted: false, deletedAt: null,
    }));
    await expectAllowed('undo ' + cloudCollection + ': write server tombstone', () => updateDoc(undoRef, {
      deleted: true, deletedAt: base + 1, deletedByUid: ownerUid,
      revision: 2, updatedAt: base + 1, updatedByUid: ownerUid,
    }));
    await expectDenied('undo ' + cloudCollection + ': stale revision cannot resurrect', () => updateDoc(undoRef, {
      deleted: false, deletedAt: null, revision: 2, updatedAt: base + 2,
    }));
    await expectAllowed('undo ' + cloudCollection + ': verified transaction restores at revision 3', () =>
      runTransaction(db, async (tx) => {
        const current = await tx.get(undoRef);
        if (!current.exists() || current.data().deleted !== true
          || current.data().deletedByUid !== ownerUid || current.data().deletedAt !== base + 1) {
          throw new Error('UNDO_EMULATOR_TOMBSTONE_CONFLICT');
        }
        tx.update(undoRef, {
          deleted: false, deletedAt: null, deletedByUid: null,
          revision: current.data().revision + 1,
          updatedAt: Math.max(Date.now(), current.data().updatedAt + 1),
          updatedByUid: ownerUid,
        });
      }));
    const restored = await getDoc(undoRef);
    if (restored.data().deleted !== false || restored.data().revision !== 3) {
      throw new Error('UNDO_EMULATOR_RESTORE_NOT_DURABLE:' + cloudCollection);
    }
  }
  await signIn(viewerEmail);
  for (const cloudCollection of undoCoreCollections) {
    const recordId = 'UNDO-' + cloudCollection.replace(/_/g, '-');
    const row = await getDoc(doc(db, 'projects', pid, cloudCollection, recordId));
    if (!row.exists() || row.data().deleted !== false || row.data().revision !== 3) {
      throw new Error('UNDO_EMULATOR_OTHER_ACCOUNT_CANNOT_SEE_RESTORE:' + cloudCollection);
    }
  }
  await signIn(ownerEmail);
  // Redo must also advance revision; then a second Undo may restore again.
  // Two authenticated client sessions read the final Cloud state, never localStorage.
  for (const cloudCollection of undoCoreCollections) {
    const recordId = 'UNDO-' + cloudCollection.replace(/_/g, '-');
    const undoRef = doc(db, 'projects', pid, cloudCollection, recordId);
    const deletedAt = Date.now() + 300;
    await expectAllowed('redo ' + cloudCollection + ': transaction deletes at next revision', () =>
      runTransaction(db, async (tx) => {
        const current = await tx.get(undoRef);
        if (!current.exists() || current.data().revision !== 3 || current.data().deleted !== false) {
          throw new Error('REDO_EMULATOR_ACTIVE_REVISION_CONFLICT');
        }
        tx.update(undoRef, {
          deleted: true, deletedAt, deletedByUid: ownerUid,
          revision: current.data().revision + 1,
          updatedAt: Math.max(Date.now(), current.data().updatedAt + 1),
          updatedByUid: ownerUid,
        });
      }));
    await expectDenied('redo ' + cloudCollection + ': stale second Undo rejected', () => updateDoc(undoRef, {
      deleted: false, deletedAt: null, revision: 4, updatedAt: Date.now() + 500,
    }));
    await expectAllowed('redo ' + cloudCollection + ': next Undo revision 5', () =>
      runTransaction(db, async (tx) => {
        const current = await tx.get(undoRef);
        if (!current.exists() || current.data().revision !== 4 || current.data().deletedAt !== deletedAt) {
          throw new Error('UNDO_AFTER_REDO_TOMBSTONE_CONFLICT');
        }
        tx.update(undoRef, {
          deleted: false, deletedAt: null, deletedByUid: null,
          revision: current.data().revision + 1,
          updatedAt: Math.max(Date.now(), current.data().updatedAt + 1),
          updatedByUid: ownerUid,
        });
      }));
  }
  await signIn(viewerEmail);
  for (const cloudCollection of undoCoreCollections) {
    const recordId = 'UNDO-' + cloudCollection.replace(/_/g, '-');
    const row = await getDoc(doc(db, 'projects', pid, cloudCollection, recordId));
    if (!row.exists() || row.data().deleted !== false || row.data().revision !== 5) {
      throw new Error('UNDO_REDO_UNDO_SECOND_ACCOUNT_CANNOT_SEE_RESTORE:' + cloudCollection);
    }
  }
  await signIn(ownerEmail);
  console.log('UNDO_8_CORE_COLLECTIONS_2_ACCOUNTS_EMULATOR_PASS');

  // Revocation must remain fail-closed even when a stale UID alias still grants ADMIN.
  await expectAllowed('ADMIN creates stale EDITOR UID alias before canonical revocation regression', () => setDoc(doc(db, 'projects', pid, 'members', editorUid), {
    uid: editorUid, email: editorEmail, role: 'ADMIN', active: true, assignedAt: Date.now(), updatedAt: Date.now(),
  }));
  await expectAllowed('ADMIN tombstones canonical EDITOR membership', () => updateDoc(doc(db, 'projects', pid, 'members', editorEmail), {
    role: 'VIEWER', active: false, revokedAt: Date.now(), updatedAt: Date.now(),
  }));
  await signIn(editorEmail);
  await expectDenied('revoked canonical EDITOR cannot fall back to stale UID ADMIN alias', () => getDoc(recordRef));

  // Soft-deleted projects are frozen: root remains restorable by ADMIN, all business access stops.
  await signIn(ownerEmail);
  await expectAllowed('ADMIN soft-deletes project root for frozen-project regression', () => updateDoc(doc(db, 'projects', pid), {
    deleted: true, deletedAt: Date.now(), trashRetentionDays: 7, trashExpiresAt: Date.now() + 7 * 86400000, updatedAt: Date.now(),
  }));
  await expectAllowed('ADMIN may still read deleted project root for restore', () => getDoc(doc(db, 'projects', pid)));
  await expectDenied('ADMIN cannot operate business subcollections while project is deleted', () => getDoc(workVolumeFinancialRef));
  await signIn(viewerEmail);
  await expectDenied('VIEWER cannot read business records from deleted project', () => getDoc(recordRef));

  console.log('FIREBASE RULES BEHAVIOR PASS');
 } finally {
  await signOut(auth);
  await terminate(db);
  await deleteApp(app);
}
// This executable harness has awaited every assertion, write and client cleanup.
// The Firebase Node SDK can retain transport timers after reconnect/termination.
// Exit only after the successful try/finally path and flush logs; any assertion
// or cleanup rejection propagates before this point and fails the process.
await Promise.all([process.stdout,process.stderr].map(stream=>new Promise((resolve,reject)=>stream.write('',error=>error?reject(error):resolve()))));
process.exit(process.exitCode || 0);
