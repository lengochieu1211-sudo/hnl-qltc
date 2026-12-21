export const MEMBER_AUDIT_LIMIT = 200;

type LatestAuditRow = {
  projectId?: string;
  userEmail?: string;
  actorEmail?: string;
  clientTimestamp?: number;
  timestamp?: number;
  syncStatus?: string;
};

export const auditAccountKey = (value?: string) => (value || '').trim().toLowerCase();

/** Summarize this project's loaded Cloud records, not heartbeat or login time. */
export function summarizeLatestAudit(rows: readonly LatestAuditRow[], projectId: string, now: number) {
  const byEmail = new Map<string, number>();
  let latest = 0;
  for (const row of rows) {
    if ((row.projectId && row.projectId !== projectId) || row.syncStatus === 'PENDING') continue;
    const time = row.clientTimestamp ?? row.timestamp ?? 0;
    if (!Number.isFinite(time) || time <= 0 || time > now) continue;
    latest = Math.max(latest, time);
    const email = auditAccountKey(row.userEmail) || auditAccountKey(row.actorEmail);
    if (email) byEmail.set(email, Math.max(byEmail.get(email) ?? 0, time));
  }
  return { latest, byEmail };
}

const auditTime = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export const formatLatestAuditTime = (ms: number): string => auditTime.format(ms);
