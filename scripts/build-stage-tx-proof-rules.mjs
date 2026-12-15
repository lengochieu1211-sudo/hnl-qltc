// Generate a disposable Rules fixture; never overwrite active firestore.rules.
import fs from 'node:fs';
const src=fs.readFileSync('firestore.rules','utf8');
const anchor="'targetFrameDate', 'targetBoardDate', 'subItems',";
if(src.split(anchor).length!==2)throw Error('STAGE_FIXTURE_ANCHOR');
const out=src.replace(anchor,"'targetFrameDate', 'targetBoardDate',");
fs.writeFileSync('firestore.stage-tx-proof.rules',out);
const cfg=JSON.parse(fs.readFileSync('firebase.rules-ci.json','utf8'));
cfg.firestore.rules='firestore.stage-tx-proof.rules';
fs.writeFileSync('firebase.stage-tx-proof.json',JSON.stringify(cfg,null,2));
