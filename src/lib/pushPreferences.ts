/** HNL QLTC OS push only. Existing in-app deadlines/read state are a separate feature. */
export const PUSH_GROUPS = [
  ['crew', 'Bảng theo dõi nhân công'],
  ['warehouse_in', 'Nhập kho (vật tư, thiết bị)'],
  ['warehouse_out', 'Xuất kho (vật tư, thiết bị)'],
  ['acceptance', 'Nghiệm thu'],
  ['floorplan', 'Mặt bằng'],
  ['defect', 'Defect'],
  ['checklist', 'Checklist'],
] as const;
export type PushGroup = typeof PUSH_GROUPS[number][0];
export const normalizePushGroups = (value: unknown): PushGroup[] =>
  Array.isArray(value) ? PUSH_GROUPS.map(g=>g[0]).filter(g=>value.includes(g)) : [];
export const pushScopeKey = (env: string, firebaseProject: string, uid:string, projectId:string) =>
  env==='DEV' && firebaseProject && uid && projectId ? ['hnl.push.preferences.v1',env,firebaseProject,uid,projectId].map(encodeURIComponent).join(':') : '';
export function readPushGroups(storage: Pick<Storage,'getItem'>, key: string):PushGroup[] {
  if(!key)return [];
  try{return normalizePushGroups(JSON.parse(storage.getItem(key)||'null'));}catch{return [];}
}
export function writePushGroups(storage:Pick<Storage,'setItem'>,key:string,groups:unknown):PushGroup[] {
  const normalized=normalizePushGroups(groups);
  if(!key)throw Error('PUSH_NO_SCOPE');
  storage.setItem(key,JSON.stringify(normalized));
  return normalized;
}
