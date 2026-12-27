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
