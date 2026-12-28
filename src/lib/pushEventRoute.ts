export const pushEventId=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const safeId=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9._:-]{1,150}$/.test(value)&&value!=='.'&&value!=='..';
const targets = {
  crew:['crew_records','crew'], warehouse_in:['inventory','warehouse'], warehouse_out:['inventory','warehouse'],
  acceptance:['rooms','floorplan'],floorplan:['floor_plans','floorplan'],defect:['defects','floorplan'],checklist:['checklist','checklist'],
} as const;
export type PushRouteTab='crew'|'warehouse'|'floorplan'|'checklist';
export function parsePushTarget(raw:unknown):{projectId:string;tab:PushRouteTab}|null{
  if(!raw||typeof raw!=='object')return null;
  const r=raw as Record<string,unknown>;
  if(r.ok!==true||!safeId(r.projectId)||!safeId(r.recordId)||typeof r.group!=='string'||!Object.hasOwn(targets,r.group))return null;
  const spec=targets[r.group as keyof typeof targets];if(r.collection!==spec[0]&&!(r.group==='floorplan'&&r.collection==='rooms'))return null;
  return {projectId:r.projectId,tab:spec[1]};
}
export function consumePushEvent(url:URL):{eventId:string|null;cleaned:string|null}{
  if(!url.searchParams.has('hnlPushEvent'))return {eventId:null,cleaned:null};
  const values=url.searchParams.getAll('hnlPushEvent');url.searchParams.delete('hnlPushEvent');
  return {eventId:values.length===1&&pushEventId(values[0])?values[0]:null,cleaned:url.pathname+url.search+url.hash};
}
