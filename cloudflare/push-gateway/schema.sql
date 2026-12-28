-- Private DEV D1 database, never accessible by frontend or via Firestore Rules.
CREATE TABLE IF NOT EXISTS subscriptions (
 uid TEXT NOT NULL, email TEXT NOT NULL, project_id TEXT NOT NULL, device_id TEXT NOT NULL,
 token TEXT NOT NULL, groups_json TEXT NOT NULL, platform TEXT NOT NULL, updated_ms INTEGER NOT NULL,
 PRIMARY KEY(uid,project_id,device_id)
);
CREATE INDEX IF NOT EXISTS subscription_project ON subscriptions(project_id);
CREATE TABLE IF NOT EXISTS events (
 event_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, collection_name TEXT NOT NULL,
 record_id TEXT NOT NULL, group_id TEXT NOT NULL, created_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS receipts (
 receipt_key TEXT PRIMARY KEY, event_id TEXT NOT NULL, uid TEXT NOT NULL, device_id TEXT NOT NULL,
 state TEXT NOT NULL, created_ms INTEGER NOT NULL
);

-- P07 candidate: separate immutable-receipt queue; not deployed.
CREATE TABLE IF NOT EXISTS outbox_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS outbox_poll_cursor(project_id TEXT PRIMARY KEY,receipt_time TEXT NOT NULL,receipt_name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS outbox_queue(
 event_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, collection_name TEXT NOT NULL,
 record_id TEXT NOT NULL, actor_uid TEXT NOT NULL, group_id TEXT NOT NULL, revision INTEGER NOT NULL,
 created_ms INTEGER NOT NULL,state TEXT NOT NULL,cursor_uid TEXT NOT NULL DEFAULT '',
 cursor_device TEXT NOT NULL DEFAULT '',lease_token TEXT,lease_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS outbox_queue_ready ON outbox_queue(state,lease_until,created_ms,event_id);
CREATE TABLE IF NOT EXISTS outbox_delivery(
 receipt_key TEXT PRIMARY KEY,event_id TEXT NOT NULL,uid TEXT NOT NULL,device_id TEXT NOT NULL,
 state TEXT NOT NULL,attempts INTEGER NOT NULL,next_attempt_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS outbox_delivery_retry ON outbox_delivery(state,next_attempt_ms,receipt_key);
