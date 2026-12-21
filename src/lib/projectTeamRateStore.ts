import { collection, doc, getDocsFromServer, limit, query, serverTimestamp, Timestamp } from 'firebase/firestore';
import { db, getCurrentRealFirebaseUser } from './firebaseBase';
import { isTeamUnitRate, MAX_TEAM_RATE_VERSIONS, teamRateDayStart, teamRateKey, teamRateVietnamDate,
  type TeamRateVersion, type EligibleTeamRateItem } from '../utils/projectTeamRates';

function assertIdentity(projectId: string, uid: string) {
  if (!projectId || !uid || getCurrentRealFirebaseUser()?.uid !== uid) {
    throw new Error('Phiên đăng nhập đã thay đổi. Mở lại bảng giá.');
  }
}

export async function readProjectTeamRates(projectId: string, uid: string): Promise<TeamRateVersion[]> {
  assertIdentity(projectId, uid);
  const snapshot = await getDocsFromServer(query(collection(db, 'projects', projectId, 'team_payment_rates'), limit(MAX_TEAM_RATE_VERSIONS + 1)));
  assertIdentity(projectId, uid);
  if (snapshot.size > MAX_TEAM_RATE_VERSIONS) throw new Error('Bảng giá đã vượt giới hạn lịch sử. Không dùng bảng giá thiếu.');
  return snapshot.docs.map(row => {
    const data = row.data();
    if (typeof data.categoryId !== 'string' || typeof data.childName !== 'string' || typeof data.unit !== 'string' ||
      !teamRateKey(data.categoryId, data.childName, data.unit) ||
      !(data.effectiveAt instanceof Timestamp) || !(data.createdAt instanceof Timestamp) ||
      (data.amount !== null && !isTeamUnitRate(data.amount))) {
      throw new Error('Bảng giá có phiên bản không hợp lệ, chưa thể áp giá.');
    }
    return { id:row.id, categoryId:data.categoryId, childName:data.childName, unit:data.unit, amount:data.amount,
      effectiveAtMs:data.effectiveAt.toMillis(), createdAtMs:data.createdAt.toMillis() };
  });
}

export async function appendProjectTeamRate(projectId: string, uid: string, item: EligibleTeamRateItem, amount: number | null, date: string) {
  assertIdentity(projectId, uid);
  const effectiveAtMs = teamRateDayStart(date);
  if (!Number.isFinite(effectiveAtMs) || date < teamRateVietnamDate() || effectiveAtMs > Date.now() + 366 * 86_400_000) {
    throw new Error('Ngày áp dụng phải từ hôm nay và không quá 1 năm tới.');
  }
  if (!teamRateKey(item.workCategoryId,item.name,item.unit) || (amount !== null && !isTeamUnitRate(amount))) {
    throw new Error('Đơn giá hoặc hạng mục không hợp lệ.');
  }
  const ref = doc(collection(db, 'projects', projectId, 'team_payment_rates'));
  // Transaction fails offline instead of silently queuing a price for later.
  const { runTransaction } = await import('firebase/firestore');
  await runTransaction(db, async tx => {
    assertIdentity(projectId, uid);
    tx.set(ref, { categoryId:item.workCategoryId, childName:item.name, unit:item.unit.trim(),
      amount, effectiveAt:Timestamp.fromMillis(effectiveAtMs), createdAt:serverTimestamp(), createdByUid:uid });
  });
}
