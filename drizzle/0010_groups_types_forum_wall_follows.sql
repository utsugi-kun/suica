ALTER TABLE groups_tbl ADD COLUMN type TEXT NOT NULL DEFAULT 'Friends';
--> statement-breakpoint
ALTER TABLE groups_tbl ADD COLUMN tag TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE groups_tbl ADD COLUMN followers INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE group_members ADD COLUMN role TEXT NOT NULL DEFAULT 'Member';
--> statement-breakpoint
ALTER TABLE group_members ADD COLUMN joined_at INTEGER;
--> statement-breakpoint
ALTER TABLE comments ADD COLUMN group_id INTEGER;
--> statement-breakpoint
ALTER TABLE comments ADD COLUMN group_post_id INTEGER;
--> statement-breakpoint
CREATE TABLE group_follows (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, group_id INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE group_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, group_id INTEGER NOT NULL, user_id INTEGER NOT NULL, category TEXT NOT NULL DEFAULT 'Discussion', title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', pinned INTEGER NOT NULL DEFAULT 0, likes INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
