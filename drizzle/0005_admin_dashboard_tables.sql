ALTER TABLE users ADD COLUMN banned INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE series ADD COLUMN featured INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE series ADD COLUMN trending_pin INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE series ADD COLUMN approved INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
CREATE TABLE site_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE reports (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, target_type TEXT NOT NULL, target_id INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, admin_id INTEGER NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
ALTER TABLE users ADD COLUMN totp_secret TEXT;
--> statement-breakpoint
ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE series ADD COLUMN cover_blob_key TEXT;
--> statement-breakpoint
ALTER TABLE series ADD COLUMN banner_blob_key TEXT;
