import { displaySearchTokens, matchesDisplaySearch } from '../utils/displaySearch';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  writeBatch,
  where,
  type DocumentSnapshot,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, getCurrentRealFirebaseUser } from './firebase';
import { blockChatOutbox, listChatOutbox, putChatOutbox, removeChatOutbox } from '../utils/chatOutbox';
import { isCurrentChatSender, shouldAutoFlushChatEntry } from '../utils/chatOutboxRecovery';
import type { ProjectChatMessage, ProjectConversationSummary, ChatReplyTo, ChatAttachment } from '../features/chat/types';

export const GENERAL_CONVERSATION_ID = 'general';
export const CHAT_PAGE_SIZE = 50;
export const CHAT_SEND_ERROR_EVENT = 'qlct-chat-send-error';
const CHAT_LOCAL_QUEUE_ACK_MS = 1200;

let chatOutboxFlushPromise: Promise<void> | null = null;

// PROD account safety: fail closed for pending Chat writes or unreadable outbox.
export async function getChatRefreshOutboxState(): Promise<'clean' | 'pending' | 'unknown'> {
  const uid = getCurrentRealFirebaseUser()?.uid;
  if (!uid) return 'unknown';
  if (chatOutboxFlushPromise) return 'pending';
  try {
    const rows = await listChatOutbox();
    if (getCurrentRealFirebaseUser()?.uid !== uid) return 'unknown';
    return chatOutboxFlushPromise || rows.some((row) => row.id.startsWith(uid + '_')) ? 'pending' : 'clean';
  } catch {
    return 'unknown';
  }
}
export async function hasPendingChatOutboxForCurrentUser(): Promise<boolean> {
  return (await getChatRefreshOutboxState()) !== 'clean';
}


function deterministicMessageId(uid: string, clientMessageId: string): string {
  return `${uid}_${clientMessageId}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 190);
}

function assertChatSenderStillCurrent(expectedUid: string): void {
  if (!isCurrentChatSender(expectedUid, getCurrentRealFirebaseUser()?.uid)) {
    // Reconnect or IndexedDB writes may finish after logout/account switching.
    // Keep the original owner's outbox and never send it under a new UID.
    throw new Error('Tài khoản đã thay đổi; tin vẫn được giữ trên thiết bị của tài khoản gửi ban đầu.');
  }
}

async function commitProjectMessage(input: SendMessageInput, persistOutbox: boolean, expectedSenderUid: string): Promise<string> {
  assertChatSenderStillCurrent(expectedSenderUid);
  const user = getCurrentRealFirebaseUser();
  if (!user || !user.email) throw new Error('Bạn cần đăng nhập Google để gửi tin nhắn.');
  const conversationId = input.conversationId || GENERAL_CONVERSATION_ID;
  const cleanText = input.text.trim();
  const attachments = input.attachments || [];
  if (!cleanText && attachments.length === 0) throw new Error('Tin nhắn đang trống.');

  const messageId = deterministicMessageId(user.uid, input.clientMessageId);
  const msgRef = doc(messageCollection(input.projectId, conversationId), messageId);
  if (persistOutbox) {
    await putChatOutbox({
      id: messageId,
      input: { ...input, conversationId },
      createdAt: Date.now(),
    });
  }

  // Atomic message + summary: never acknowledge a persisted message whose unread
  // counter failed. Firestore writeBatch supports offline queuing; the durable
  // IndexedDB outbox remains until server acknowledgment.
  const batch = writeBatch(db);
  batch.set(msgRef, {
    id: messageId,
    conversationId,
    projectId: input.projectId,
    senderUid: user.uid,
    senderEmail: user.email.trim().toLowerCase(),
    senderName: user.displayName || user.email,
    text: cleanText,
    createdAt: serverTimestamp(),
    clientCreatedAt: Date.now(),
    clientMessageId: input.clientMessageId,
    replyTo: input.replyTo || null,
    mentions: Array.from(new Set((input.mentions || []).filter(Boolean))),
    attachments,
    editedAt: null,
    deletedAt: null,
  });

  batch.set(conversationRef(input.projectId, conversationId), {
      id: conversationId,
      projectId: input.projectId,
      lastMessageAt: serverTimestamp(),
      // Firestore Rules P21.72/P21.97 bind the summary to this exact message in the same batch.
      lastMessageId: messageId,
      lastMessageText: cleanText.slice(0, 180),
      lastSenderUid: user.uid,
      lastSenderName: user.displayName || user.email,
      lastMentions: Array.from(new Set((input.mentions || []).filter(Boolean))),
      messageCount: increment(1),
      updatedAt: serverTimestamp(),
  }, { merge: true });

  // The server applies both writes or neither. The message ID is deterministic,
  // and the message's immutable createdAt rule rejects an old ID replay, so a
  // repeated batch cannot increment messageCount a second time.
  // Last synchronous guard before the Firestore batch is handed to the SDK.
  assertChatSenderStillCurrent(expectedSenderUid);
  await batch.commit();
  await removeChatOutbox(messageId).catch(() => {});

  return messageId;
}

function isPermanentChatSendError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const message = String(err?.message || '').toLowerCase();
  return code.includes('permission-denied')
    || code.includes('unauthenticated')
    || code.includes('invalid-argument')
    || code.includes('failed-precondition')
    || message.includes('missing or insufficient permissions')
    || message.includes('permission denied');
}

export async function flushChatOutbox(): Promise<void> {
  if (chatOutboxFlushPromise) return chatOutboxFlushPromise;
  chatOutboxFlushPromise = (async () => {
    const user = getCurrentRealFirebaseUser();
    if (!user || !user.email || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
    const rows = await listChatOutbox().catch(() => []);
    for (const row of rows) {
      // A different Google account may have signed in during an earlier await.
      if (!isCurrentChatSender(user.uid, getCurrentRealFirebaseUser()?.uid)) break;
      const input = row.input;
      // Outbox entries belong to the account that created their deterministic ID.
      if (!row.id.startsWith(`${user.uid}_`)) continue;
      // Rejected drafts require an explicit user retry; avoid unauthorized retry loops.
      if (!shouldAutoFlushChatEntry(row)) continue;
      try {
        const conversationId = input.conversationId || GENERAL_CONVERSATION_ID;
        const msgRef = doc(messageCollection(input.projectId, conversationId), row.id);
        // A local pending write is not server acknowledgment. Only a server
        // read may remove the durable outbox after an earlier commit/reconnect.
        const existing = await getDocFromServer(msgRef);
        // Do not acknowledge/delete A's outbox or send A's message while B is signed in.
        if (!isCurrentChatSender(user.uid, getCurrentRealFirebaseUser()?.uid)) break;
        if (existing.exists()) {
          await removeChatOutbox(row.id);
          continue;
        }
        await commitProjectMessage(input, false, user.uid);
      } catch (err: any) {
        // Auth switched while the request was pending: preserve A's row as-is.
        if (!isCurrentChatSender(user.uid, getCurrentRealFirebaseUser()?.uid)) break;
        if (isPermanentChatSendError(err)) {
          await blockChatOutbox(row.id, 'Firebase từ chối gửi; tin vẫn lưu trên thiết bị để gửi lại.').catch((storageError) => {
            console.warn('[Chat outbox] Cannot mark rejected draft; original entry retained:', storageError);
          });
          console.warn('[Chat outbox] Permission-rejected message retained for manual retry:', err);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(CHAT_SEND_ERROR_EVENT, {
              detail: {
                projectId: input.projectId,
                senderUid: user.uid,
                conversationId: input.conversationId || GENERAL_CONVERSATION_ID,
                input,
                message: err?.message || 'Tin nhắn bị Firebase từ chối. Hãy kiểm tra quyền rồi bấm Gửi lại.',
              },
            }));
          }
        } else {
          console.warn('[Chat outbox] Retry deferred:', err);
          // Retry only transient network/backend failures on the next online/authenticated attempt.
        }
      }
    }
  })().finally(() => { chatOutboxFlushPromise = null; });
  return chatOutboxFlushPromise;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { void flushChatOutbox(); });
}

const messageCollection = (projectId: string, conversationId = GENERAL_CONVERSATION_ID) =>
  collection(db, 'projects', projectId, 'conversations', conversationId, 'messages');

const conversationRef = (projectId: string, conversationId = GENERAL_CONVERSATION_ID) =>
  doc(db, 'projects', projectId, 'conversations', conversationId);

const readStateRef = (projectId: string, uid: string, conversationId = GENERAL_CONVERSATION_ID) =>
  doc(db, 'projects', projectId, 'conversations', conversationId, 'members', uid);

const toMillis = (value: any): number => {
  if (!value) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value?.seconds === 'number') return Math.round(value.seconds * 1000 + Number(value.nanoseconds || 0) / 1_000_000);
  return 0;
};

const mapMessage = (snap: QueryDocumentSnapshot | DocumentSnapshot): ProjectChatMessage => {
  const data = snap.data() as any;
  return {
    id: snap.id,
    conversationId: String(data?.conversationId || GENERAL_CONVERSATION_ID),
    projectId: String(data?.projectId || ''),
    senderUid: String(data?.senderUid || ''),
    senderEmail: String(data?.senderEmail || ''),
    senderName: String(data?.senderName || data?.senderEmail || 'Thành viên'),
    text: String(data?.text || ''),
    createdAt: data?.createdAt,
    // serverTimestamp() may be null until the backend acknowledges an offline/local write.
    // clientCreatedAt is display/order fallback only; server createdAt remains authoritative.
    createdAtMillis: toMillis(data?.createdAt) || Number(data?.clientCreatedAt || 0),
    clientMessageId: String(data?.clientMessageId || snap.id),
    replyTo: data?.replyTo || null,
    mentions: Array.isArray(data?.mentions) ? data.mentions : [],
    attachments: Array.isArray(data?.attachments) ? data.attachments : [],
    editedAt: data?.editedAt,
    deletedAt: data?.deletedAt,
    deletedBy: data?.deletedBy,
    pending: snap.metadata?.hasPendingWrites || false,
  };
};

export function subscribeLatestMessages(
  projectId: string,
  conversationId: string,
  onUpdate: (messages: ProjectChatMessage[], cursor: QueryDocumentSnapshot | null) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (!projectId) return () => {};
  void flushChatOutbox();
  const q = query(messageCollection(projectId, conversationId), orderBy('createdAt', 'desc'), limit(CHAT_PAGE_SIZE));
  return onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
    const messages = snap.docs.map(mapMessage).reverse();
    const cursor = snap.docs.length ? snap.docs[snap.docs.length - 1] : null;
    onUpdate(messages, cursor);
  }, (err) => onError?.(err));
}

export async function loadOlderMessages(
  projectId: string,
  conversationId: string,
  cursor: QueryDocumentSnapshot,
): Promise<{ messages: ProjectChatMessage[]; cursor: QueryDocumentSnapshot | null }> {
  const q = query(
    messageCollection(projectId, conversationId),
    orderBy('createdAt', 'desc'),
    startAfter(cursor),
    limit(CHAT_PAGE_SIZE),
  );
  const snap = await getDocs(q);
  return {
    messages: snap.docs.map(mapMessage).reverse(),
    cursor: snap.docs.length ? snap.docs[snap.docs.length - 1] : null,
  };
}

export interface SendMessageInput {
  projectId: string;
  conversationId?: string;
  text: string;
  clientMessageId: string;
  replyTo?: ChatReplyTo | null;
  mentions?: string[];
  attachments?: ChatAttachment[];
}

export async function sendProjectMessage(input: SendMessageInput): Promise<string> {
  const user = getCurrentRealFirebaseUser();
  if (!user || !user.email) throw new Error('Bạn cần đăng nhập Google để gửi tin nhắn.');
  const conversationId = input.conversationId || GENERAL_CONVERSATION_ID;
  const cleanText = input.text.trim();
  const attachments = input.attachments || [];
  if (!cleanText && attachments.length === 0) throw new Error('Tin nhắn đang trống.');

  const normalizedInput: SendMessageInput = { ...input, conversationId, text: cleanText, attachments };
  const messageId = deterministicMessageId(user.uid, input.clientMessageId);

  // Persist first so switching to Firestore memory cache does not sacrifice offline chat.
  // Fail before opening a Firestore write when no durable offline copy exists.
  // ChatTab retains its draft and attachments if this throws (quota / IndexedDB).
  await putChatOutbox({ id: messageId, input: normalizedInput, createdAt: Date.now() });

  let returnedAsQueued = false;
  const commitPromise = commitProjectMessage(normalizedInput, false, user.uid);
  commitPromise.catch((err: any) => {
    if (isPermanentChatSendError(err)) {
      void blockChatOutbox(messageId, 'Firebase từ chối gửi; tin vẫn lưu trên thiết bị để gửi lại.').catch(() => {});
    }
    if (!returnedAsQueued || typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(CHAT_SEND_ERROR_EVENT, {
      detail: {
        projectId: input.projectId,
        senderUid: user.uid,
        conversationId,
        input: normalizedInput,
        message: err?.message || 'Không gửi được tin nhắn.',
      },
    }));
  });

  const outcome = await Promise.race([
    commitPromise.then(() => 'committed' as const),
    new Promise<'queued'>((resolve) => window.setTimeout(() => resolve('queued'), CHAT_LOCAL_QUEUE_ACK_MS)),
  ]);
  if (outcome === 'queued') returnedAsQueued = true;
  return messageId;
}

export async function markConversationRead(projectId: string, conversationId = GENERAL_CONVERSATION_ID): Promise<void> {
  const user = getCurrentRealFirebaseUser();
  if (!user) return;
  const summary = await getDoc(conversationRef(projectId, conversationId)).catch(() => null);
  const messageCount = summary?.exists() ? Number(summary.data()?.messageCount || 0) : 0;
  await setDoc(readStateRef(projectId, user.uid, conversationId), {
    uid: user.uid,
    projectId,
    conversationId,
    lastReadAt: serverTimestamp(),
    lastReadMessageCount: messageCount,
  }, { merge: true });
}

export function subscribeConversationReadState(
  projectId: string,
  onUpdate: (lastReadAtMillis: number, lastReadMessageCount?: number | null) => void,
  conversationId = GENERAL_CONVERSATION_ID,
): Unsubscribe {
  const user = getCurrentRealFirebaseUser();
  if (!user) { onUpdate(0, null); return () => {}; }
  return onSnapshot(readStateRef(projectId, user.uid, conversationId), (snap) => {
    const count = snap.data()?.lastReadMessageCount;
    onUpdate(toMillis(snap.data()?.lastReadAt), typeof count === 'number' && Number.isFinite(count) ? count : null);
  }, () => onUpdate(0, null));
}

export function subscribeConversationSummary(
  projectId: string,
  onUpdate: (summary: ProjectConversationSummary | null) => void,
  conversationId = GENERAL_CONVERSATION_ID,
): Unsubscribe {
  return onSnapshot(conversationRef(projectId, conversationId), (snap) => {
    if (!snap.exists()) { onUpdate(null); return; }
    const data = snap.data();
    onUpdate({
      projectId,
      conversationId,
      lastMessageAt: data.lastMessageAt,
      lastMessageAtMillis: toMillis(data.lastMessageAt),
      lastMessageText: data.lastMessageText,
      lastSenderUid: data.lastSenderUid,
      lastSenderName: data.lastSenderName,
      lastMentions: Array.isArray(data.lastMentions) ? data.lastMentions : [],
      messageCount: data.messageCount,
    });
  }, () => onUpdate(null));
}

export async function editOwnMessage(projectId: string, messageId: string, text: string, conversationId = GENERAL_CONVERSATION_ID): Promise<void> {
  const user = getCurrentRealFirebaseUser();
  if (!user) throw new Error('Bạn cần đăng nhập Google.');
  const ref = doc(messageCollection(projectId, conversationId), messageId);
  const snap = await getDoc(ref);
  if (!snap.exists() || snap.data().senderUid !== user.uid) throw new Error('Bạn chỉ có thể sửa tin nhắn của mình.');
  await updateDoc(ref, { text: text.trim(), editedAt: serverTimestamp() });
}

export async function softDeleteMessage(projectId: string, messageId: string, conversationId = GENERAL_CONVERSATION_ID): Promise<void> {
  const user = getCurrentRealFirebaseUser();
  if (!user) throw new Error('Bạn cần đăng nhập Google.');
  const ref = doc(messageCollection(projectId, conversationId), messageId);
  await updateDoc(ref, { deletedAt: serverTimestamp(), deletedBy: user.uid, text: '' });
}

export async function findMentionableMembers(projectId: string, searchText: string): Promise<Array<{ uid: string; email: string; name: string; role: string }>> {
  // Members are project-scoped; never query global Firebase users.
  const membersRef = collection(db, 'projects', projectId, 'members');
  const snap = await getDocs(membersRef);
  const q = searchText.trim().toLowerCase();
  const tokens = displaySearchTokens(searchText);
  const dedup = new Map<string, { uid: string; email: string; name: string; role: string }>();
  snap.forEach((memberSnap) => {
    const data = memberSnap.data() as any;
    if (data?.active === false) return;
    const uid = String(data.uid || memberSnap.id);
    const email = String(data.email || '').toLowerCase();
    const name = String(data.name || data.displayName || email || 'Thành viên');
    const role = String(data.role || 'VIEWER');
    if (q && !matchesDisplaySearch(tokens, name) && !email.includes(q)) return;
    const key = uid || email;
    if (!dedup.has(key)) dedup.set(key, { uid, email, name, role });
  });
  return Array.from(dedup.values()).slice(0, 20);
}
