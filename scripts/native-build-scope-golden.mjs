import assert from 'node:assert/strict';
import {decideNativeBuild,parseNameStatus} from './native-build-scope.mjs';
const repository='lengochieu1211-sudo/hnl-qltc',a='a'.repeat(40),b='b'.repeat(40),c='c'.repeat(40);
const css={status:'M',path:'src/index.css'};
const push={eventName:'push',repository,ref:'refs/heads/dev',head:b,ancestor:true,changes:[css],event:{ref:'refs/heads/dev',before:a,after:b,forced:false,deleted:false,created:false}};
const pr={...push,eventName:'pull_request',ref:'refs/pull/648/merge',head:c,event:{pull_request:{base:{ref:'dev',repo:{full_name:repository},sha:a},head:{repo:{full_name:repository},sha:b}}}};
const tests=[
 ['ordinary DEV CSS push',push,false],
 ['same-repo DEV CSS PR',pr,false],
 ['empty diff',{...push,changes:[]},true],
 ['unknown diff',{...push,changes:null},true],
 ['unverified ancestor',{...push,ancestor:false},true],
 ['bad SHA',{...push,head:'x'},true],
 ['foreign repo',{...push,repository:'other/repo'},true],
 ['main push',{...push,ref:'refs/heads/main',event:{...push.event,ref:'refs/heads/main'}},true],
 ['manual',{...push,eventName:'workflow_dispatch'},true],
 ['force push',{...push,event:{...push.event,forced:true}},true],
 ['new branch',{...push,event:{...push.event,created:true}},true],
 ['deleted branch',{...push,event:{...push.event,deleted:true}},true],
 ['head mismatch',{...push,event:{...push.event,after:c}},true],
 ['missing metadata',{...push,event:{...push.event,forced:undefined}},true],
 ['main PR',{...pr,event:{pull_request:{...pr.event.pull_request,base:{...pr.event.pull_request.base,ref:'main'}}}},true],
 ['fork PR',{...pr,event:{pull_request:{...pr.event.pull_request,head:{...pr.event.pull_request.head,repo:{full_name:'fork/repo'}}}}},true],
 ...['src/components/TableRowNumber.tsx','src/components/ProjectPhotoLibrary.tsx','src/hooks/useViewPreferences.ts','src/lib/firebase.ts','src/lib/nativeBridge.ts','src/lib/offline.ts','src/lib/r2.ts','src/types.ts','package-lock.json','package.json','firebase.json','firestore.rules','storage.rules','public/sw.js','desktop-wrapper/QLTCAnPhuLauncher.cs','android-wrapper/build-apk.ps1','.github/workflows/windows-exe.yml','scripts/native-build-scope.mjs','unknown.txt'].map(path=>['mixed '+path,{...push,changes:[css,{status:'M',path}]},true]),
 ...['A','D','T','U'].map(status=>['non-modified CSS '+status,{...push,changes:[{status,path:css.path}]},true])
];
for(const [name,input,want] of tests)assert.equal(decideNativeBuild(input).buildNative,want,name);
assert.deepEqual(parseNameStatus('M\0src/index.css\0'),[css]);
assert.deepEqual(parseNameStatus('M\0src/index.css\0A\0new file.txt\0'),[css,{status:'A',path:'new file.txt'}]);
for(const raw of ['','M','M\0','M\0\0','R100\0old\0new\0'])assert.throws(()=>parseNameStatus(raw));
console.log('Native scope Golden: '+(tests.length+7)+' PASS');
