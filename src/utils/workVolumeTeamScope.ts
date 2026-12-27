import { normalizeLinkText } from './linkageIntegrity';

export type WorkVolumeTeamPredicate = (id?: string, name?: string) => boolean;
export type WorkVolumeTeamFilter = { id?: string; name?: string; leader?: string } | WorkVolumeTeamPredicate;

/** Shared report predicate. An explicit persisted ID cannot be reassigned
 * to another selected ID just because the display names coincide. */
export function matchesWorkVolumeTeamFilter(filter:WorkVolumeTeamFilter|undefined,id?:string,name?:string):boolean {
  if(!filter)return true;
  if(typeof filter==='function')return filter(id,name);
  const selected=String(filter.id||'').trim(),actual=String(id||'').trim();
  if(selected&&actual)return selected===actual;
  const names=[filter.name,filter.leader].map(normalizeLinkText).filter(Boolean);
  if(!selected&&!names.length)return true;
  return names.includes(normalizeLinkText(name))&&!!normalizeLinkText(name);
}
/** Known IDs win; legacy names are usable only when they resolve to one team. */
export function buildWorkVolumeTeamScope(
  teams: readonly { id: string; name?: string; leader?: string }[],
  selectedIds: readonly string[],
  rooms: readonly { deletedAt?: number | null; teamId?: string; assignedTeam?: string; subItems?: readonly { teamId?: string; assignedTeam?: string }[] }[] = [],
): WorkVolumeTeamPredicate {
  const selected = new Set(selectedIds);
  const byName = new Map<string, Set<string>>();
  for (const team of teams) {
    for (const raw of [team.name, team.leader]) {
      const name = normalizeLinkText(raw);
      if (!name || !team.id) continue;
      const ids = byName.get(name) || new Set<string>();
      ids.add(team.id);
      byName.set(name, ids);
    }
  }
  // Match the screen's fail-closed behavior for a legacy name already kept
  // distinct from a canonical ID in project room/stage records.
  const canonicalRoomNames = new Set<string>();
  for (const room of rooms) {
    if (room.deletedAt != null) continue;
    for (const entry of [room, ...(room.subItems || [])]) {
      const name = normalizeLinkText(entry.assignedTeam);
      if (entry.teamId?.trim() && name) canonicalRoomNames.add(name);
    }
  }
  return (id, name) => {
    if (id?.trim()) return selected.has(id.trim());
    const normalized = normalizeLinkText(name);
    if (canonicalRoomNames.has(normalized)) return false;
    const matches = byName.get(normalized);
    return !!matches && matches.size === 1 && selected.has([...matches][0]);
  };
}
