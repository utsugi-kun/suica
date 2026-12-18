ALTER TABLE series ADD COLUMN group_id INTEGER;
--> statement-breakpoint
ALTER TABLE chapters ADD COLUMN uploader_id INTEGER;
--> statement-breakpoint
ALTER TABLE chapters ADD COLUMN group_id INTEGER;
--> statement-breakpoint
CREATE TABLE uploader_group_applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  link TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  group_id INTEGER,
  reviewed_by INTEGER,
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER
);
--> statement-breakpoint
CREATE TABLE series_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'Manga',
  link TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by INTEGER,
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER
);
--> statement-breakpoint
CREATE INDEX uploader_group_applications_user_status_idx ON uploader_group_applications (user_id, status);
--> statement-breakpoint
CREATE INDEX series_requests_user_status_idx ON series_requests (user_id, status);
