import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';
export default defineConfig({optimizeDeps:{include:['firebase/app','firebase/auth','firebase/firestore','firebase/storage','firebase/functions']},resolve:{dedupe:['firebase','@firebase/app','@firebase/auth','@firebase/firestore']},plugins:[{
 name:'fixture-only-auth',
 enforce:'pre',
 transform(code,id){
  if(id.endsWith('/src/lib/firebaseBase.ts'))return code.replace(/export function getCurrentRealFirebaseUser\(\): User \| null \{[\s\S]*?\n\}/, "import { getCurrentRealFirebaseUser as fixtureUser } from '/.catalog-ui-test/auth.ts';\nexport function getCurrentRealFirebaseUser(): User | null { return fixtureUser() as User; }").replace(/let dbInstance: any;[\s\S]+?export const db = dbInstance;/, "import { db as fixtureDb } from '/.catalog-ui-test/auth.ts';\nexport const db = fixtureDb;").replace('if (FIREBASE_EMULATOR_ENABLED) {\n  connectFirestoreEmulator(db,', 'if (false) {\n  connectFirestoreEmulator(db,');
  if(id.endsWith('/src/lib/projectChildCatalogStore.ts'))return code.replace("from './firebase'","from '/.catalog-ui-test/auth.ts'");
  if(id.endsWith('/src/lib/teamPaymentDraftStore.ts'))return code.replace("from './firebaseBase'","from '/.catalog-ui-test/auth.ts'");
  if(id.endsWith('/src/lib/projectAuxiliaryBackup.ts')||id.endsWith('/src/lib/equipmentCatalog.ts'))return code.replace("import {db,getCurrentRealFirebaseUser,fetchProjectUserRoleFromCloud} from './firebase';","import {db,getCurrentRealFirebaseUser} from '/.catalog-ui-test/auth.ts'; import {fetchProjectUserRoleFromCloud} from './firebase';").replace("import { db, getCurrentRealFirebaseUser, fetchProjectUserRoleFromCloud } from './firebase';","import {db,getCurrentRealFirebaseUser} from '/.catalog-ui-test/auth.ts'; import {fetchProjectUserRoleFromCloud} from './firebase';");
  if(id.endsWith('/src/lib/projectTeamRateStore.ts'))return code.replace("from './firebaseBase'","from '/.catalog-ui-test/auth.ts'");
  if(id.endsWith('/src/components/RoomHighlightModal.tsx') || id.endsWith('/src/components/FloorPlanDefectTab.tsx'))return code.replace("import { db } from '../lib/firebase'","import { db } from '/.catalog-ui-test/auth.ts'").replace("import { getCurrentRealFirebaseUser } from '../lib/firebase'","import { getCurrentRealFirebaseUser } from '/.catalog-ui-test/auth.ts'");
  if(id.endsWith('/src/components/WorkVolumeTab.tsx') || id.endsWith('/src/components/ProjectChildCatalogPanel.tsx') || id.endsWith('/src/components/ProjectChildRateQuickGrid.tsx'))return code.replace("from '../lib/firebase'","from '/.catalog-ui-test/auth.ts'");
 }
},react(),tailwindcss()]});
