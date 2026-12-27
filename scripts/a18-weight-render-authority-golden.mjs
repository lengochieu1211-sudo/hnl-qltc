import assert from 'node:assert/strict';
import fs from 'node:fs';
const app=fs.readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
const expr=app.match(/const parentProgressWeights=([^;]+);/)?.[1];
const noAuthority=app.match(/const parentWeightUnavailable=([^;]+);/)?.[1];
assert(expr&&noAuthority);
const derive=new Function('isOnline','projectRoleSource','parentWeightObserverUnavailable','progressWeightScope','parentWeightSnapshot','activeProjectId',
  'const parentProgressWeights='+expr+';const parentWeightUnavailable='+noAuthority+';return {parentProgressWeights,parentWeightUnavailable};');
const data={catalog:[],configs:new Map()},snap={scope:'project-A::uid-A',data};
const good=derive(true,'cloud',false,snap.scope,snap,'project-A');
assert.strictEqual(good.parentProgressWeights,data);assert.equal(good.parentWeightUnavailable,false,'confirmed empty weights are valid');
for(const args of [[false,'cloud',false,snap.scope,snap,'project-A'],[true,'cache',false,snap.scope,snap,'project-A'],[true,'cloud',true,snap.scope,snap,'project-A'],[true,'cloud',false,'project-B::uid-A',snap,'project-B'],[true,'cloud',false,'',snap,'project-A'],[true,'cloud',false,snap.scope,undefined,'project-A']]){
 const out=derive(...args);
 assert.equal(out.parentProgressWeights,undefined);assert.equal(out.parentWeightUnavailable,true);
}
console.log('A18 render-time authority: online/server identity and observer confirmation; old snapshot not exposed during effect cleanup; empty confirmed config valid');
