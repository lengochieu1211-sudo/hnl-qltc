import { fetchProjectUserRoleFromCloud, getCurrentRealFirebaseUser } from './firebase';
import { readChildCatalogBackup } from './projectChildCatalogStore';
import { readProjectTeamRates } from './projectTeamRateStore';
import { exportAuxiliaryBackup, AUX_BACKUP_KEY } from './projectAuxiliaryBackup';
import { CHILD_CATALOG_BACKUP_KEY } from '../utils/projectChildCatalog';
import { makeTeamRateBackupProject, TEAM_RATE_BACKUP_KEY } from '../utils/projectTeamRateBackup';
import { assertUniqueBackupIds } from '../utils/projectBackupSerialization';

export async function assertBackupAdmin(projectId:string,uid:string) {
  const actor=getCurrentRealFirebaseUser();
  if(!actor||actor.uid!==uid)throw Error('Phiên đăng nhập đã đổi.');
  const role=await fetchProjectUserRoleFromCloud(projectId,actor);
  if(role.verification!=='verified'||!role.allowed||role.role!=='ADMIN'||getCurrentRealFirebaseUser()?.uid!==uid)throw Error('Cần ADMIN đã xác minh của đúng dự án để sao lưu.');
}

/** Server-only, all-or-nothing collection of financial and auxiliary sections. */
export async function collectProjectBackupSections(projectIds:string[],uid:string) {
  assertUniqueBackupIds(projectIds);
  const rates=[],catalogs=[],auxiliary=[];
  for(const id of projectIds){
    await assertBackupAdmin(id,uid);
    const [legacy,catalog,aux]=await Promise.all([readProjectTeamRates(id,uid),readChildCatalogBackup(id,uid),exportAuxiliaryBackup(id,uid)]);
    rates.push(makeTeamRateBackupProject(id,legacy));catalogs.push(catalog);auxiliary.push(aux);
  }
  for(const id of projectIds)await assertBackupAdmin(id,uid);
  return {
    [TEAM_RATE_BACKUP_KEY]:{schemaVersion:1,projects:rates},
    [CHILD_CATALOG_BACKUP_KEY]:{schemaVersion:1,projects:catalogs},
    [AUX_BACKUP_KEY]:{schemaVersion:1,projects:auxiliary},
  };
}
