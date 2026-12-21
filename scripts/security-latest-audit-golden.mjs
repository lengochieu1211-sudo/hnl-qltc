import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {auditAccountKey,formatLatestAuditTime,MEMBER_AUDIT_LIMIT,summarizeLatestAudit} from '../src/utils/latestAuditActivity.ts';

const projectId='active-project';
const now=Date.parse('2026-12-21T01:39:35Z');
const at=(n)=>now-n*1000;
const rows=[
  {projectId,userEmail:' QA@EXAMPLE.COM ',clientTimestamp:at(20),timestamp:at(1),syncStatus:'SYNCED'},
  {projectId,userEmail:'qa@example.com',actorEmail:'other@example.com',clientTimestamp:at(5)},
  {projectId,userEmail:'qa@example.com',clientTimestamp:at(2),syncStatus:'PENDING'},
  {projectId,userEmail:'qa@example.com',clientTimestamp:now+1},
  {projectId:'unrelated-project',userEmail:'qa@example.com',clientTimestamp:at(1)},
  {projectId,actorEmail:' legacy@example.com ',timestamp:at(50)},
  {projectId,userEmail:'broken@example.com',clientTimestamp:NaN},
];
const {latest,byEmail}=summarizeLatestAudit(rows,projectId,now);
assert.equal(latest,at(5));
assert.equal(byEmail.get(auditAccountKey(' Qa@example.COM')),at(5));
assert.equal(byEmail.get('legacy@example.com'),at(50));
assert.equal(byEmail.has('other@example.com'),false,'canonical userEmail wins');
assert.equal(byEmail.has('broken@example.com'),false);
assert.deepEqual(summarizeLatestAudit(rows,'different',now),{latest:0,byEmail:new Map()});
assert.equal(summarizeLatestAudit(rows.filter(r=>r.actorEmail?.trim()==='legacy@example.com'),projectId,now).latest,at(50),'audit header follows currently filtered records');
assert.match(formatLatestAuditTime(at(5)),/08:39:30.*21\/12\/2026/,'render Vietnam date and time with seconds');
assert.equal(MEMBER_AUDIT_LIMIT,200);

const ui=readFileSync(new URL('../src/components/SecurityModal.tsx',import.meta.url),'utf8');
assert.match(ui,/activeTab !== 'rbac' \|\| memberAccessView !== 'project' \|\| !canReadAudit/);
assert.match(ui,/selectedPidRef\.current !== selectedPid/);
assert.match(ui,/memberAudit\?\.key === memberAuditKey/);
assert.match(ui,/maxItems: MEMBER_AUDIT_LIMIT/);
assert.match(ui,/summarizeLatestAudit\(filteredAuditLogs, selectedPid, Date\.now\(\)\)/);
assert.match(ui,/data-hnl-member-latest-audit/);
assert.match(ui,/data-hnl-audit-latest-visible/);
assert.match(ui,/presenceIsActive\(presence\)/,'unchanged online status');
console.log('Latest project audit: timestamp, identity, project isolation, recency across row order and both UI bindings PASS');
