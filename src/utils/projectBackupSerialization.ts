import { normalizeImportedData, projectKey } from './dataNormalizer';
import type { ProjectSharedSettings } from '../lib/firebaseBase';

// Only project operational settings: never export root membership, roles, PINs,
// auth tokens, or arbitrary keys found on a shared-settings document.
export function backupSharedSettings(raw: ProjectSharedSettings | null | undefined): ProjectSharedSettings | undefined {
  if (!raw) return undefined;
  const result: Record<string, unknown> = {};
  const allowed = ['superAdminUi','driveAutoSyncEnabled','syncOptions','report','workflow','photoBackup','trash','structure','updatedAt'] as const;
  for (const key of allowed) if (raw[key] !== undefined) result[key] = raw[key];
  return result as ProjectSharedSettings;
}

export const backupCollections = {
  materialNorms:'construction_material_norms',
  inventory:'construction_inventory',
  workVolumes:'construction_work_volumes',
  floorPlans:'construction_floor_plans',
  defects:'construction_defects',
  roomProgressList:'construction_room_progress',
  checklist:'construction_checklist',
  crewRecords:'construction_crew_records',
  teams:'construction_teams',
} as const;

export function assertUniqueBackupIds(ids: string[]) {
  if (!ids.length || ids.some(id=>!id) || new Set(ids).size!==ids.length ||
      new Set(ids.map(id=>projectKey('construction_project_name',id))).size!==ids.length) {
    throw Error('Dự án có ID hoặc khóa sao lưu trùng/không hợp lệ. Hãy xuất riêng từng dự án.');
  }
}

/** Both the Export JSON and the version-history writers use this exact contract. */
export function appendProjectBackupDump(data: Record<string, any>, projectId: string, payload: Record<string, any>,
  floorPlans: any[], sharedSettings: ProjectSharedSettings | null | undefined, fallbackName: string, fallbackUpdatedAt: number) {
  const name=payload.projectName || fallbackName || projectId;
  const put=(base:string,value:any)=>{
    const key=projectKey(base,projectId);
    if(Object.prototype.hasOwnProperty.call(data,key))throw Error('Trùng khóa sao lưu '+key);
    data[key]=value;
  };
  put('construction_project_name',name);
  put('construction_contractor',payload.contractorName || '');
  put('construction_inspector',payload.inspectorName || '');
  put('construction_project_location',payload.projectLocation || '');
  const settings=backupSharedSettings(sharedSettings);
  if(settings)put('construction_shared_settings',JSON.stringify(settings));
  for(const [key,base] of Object.entries(backupCollections)){
    const rows=key==='floorPlans'?floorPlans:payload[key];
    if(!Array.isArray(rows))throw Error('Thiếu dữ liệu '+key+' của '+name);
    put(base,JSON.stringify(rows));
  }
  if(payload.tombstones && typeof payload.tombstones==='object'&&!Array.isArray(payload.tombstones))put('construction_tombstones',JSON.stringify(payload.tombstones));
  put('construction_updated_at',String(payload.updatedAt || fallbackUpdatedAt));
  const projected=normalizeImportedData(data,projectId,projectId);
  for(const key of Object.keys(backupCollections)){
    const expected=key==='floorPlans'?floorPlans:payload[key];
    if(!Array.isArray(projected[key])||projected[key].length!==expected.length ||
       projected[key].some((row:any,i:number)=>row?.id!==expected[i]?.id))throw Error('Không xác minh được dữ liệu '+key+' của '+name);
  }
  if(projected.projectLocation!==(payload.projectLocation||'').trim() ||
     (settings&&JSON.stringify(projected.sharedSettings)!==JSON.stringify(settings)))throw Error('Không xác minh được thông tin dự án '+name);
}
