import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
const file='src/components/UserGuideContent.ts';
const root=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
const topics=new Map();
const sw=fs.readFileSync('public/sw.js','utf8');
const precache=sw.match(/const STATIC_ASSETS\s*=\s*\[[\s\S]*?\];/)?.[0];
assert(precache && !precache.includes('/user-guide/'),'do not pre-cache guide photos on service worker install');
const manifestPlugin=fs.readFileSync('vite.config.ts','utf8');
assert(manifestPlugin.includes('Object.keys(bundle)') && manifestPlugin.includes('(?:js|css)'), 'app shell manifest must remain executable bundles only');
const keys=['desktopImage','mobileImage'];
function check(node) {
  if(ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text==='T' && ts.isStringLiteral(node.arguments[0])){
    const id=node.arguments[0].text;
    assert(!topics.has(id), 'duplicated topic '+id);
    const refs=[];
    const params=node.arguments[4];
    if(params&&ts.isObjectLiteralExpression(params))for(const prop of params.properties){
      if(ts.isPropertyAssignment(prop)&&keys.includes(prop.name.getText(root))){
        const call=prop.initializer;
        assert(ts.isCallExpression(call)&&ts.isIdentifier(call.expression)&&call.expression.text==='image'&&ts.isStringLiteral(call.arguments[0]), 'screenshot must be static: '+id);
        const f=call.arguments[0].text;
        assert(/^[a-z0-9][a-z0-9-]*$/.test(f),'unexpected asset filename: '+f);
        const buf=fs.readFileSync('public/user-guide/'+f+'.webp');
        assert(buf.length>=1000&&buf.subarray(0,4).toString()==='RIFF'&&buf.subarray(8,12).toString()==='WEBP','bad WebP: '+f);
        refs.push(f);
      }
    }
    topics.set(id,refs);
  }
  ts.forEachChild(node,check);
}
assert.equal(root.parseDiagnostics.length,0);
check(root);
assert(topics.size>=74);
const missing=[...topics].filter(([,refs])=>refs.length===0).map(([id])=>id);
const count=topics.size-missing.length;
if(process.env.HNL_GUIDE_MIN_PHOTO_TOPICS)assert(count>=Number(process.env.HNL_GUIDE_MIN_PHOTO_TOPICS),'photo coverage fell below reviewed baseline');
if(process.env.HNL_REQUIRE_ALL_GUIDE_PHOTOS==='1')assert.equal(missing.length,0,'topics without a genuine screenshot: '+missing.join(', '));
console.log(JSON.stringify({topics:topics.size,photoTopics:count,missing}));
