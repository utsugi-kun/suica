ALTER TABLE group_posts ADD COLUMN views INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE groups_tbl ADD COLUMN link TEXT NOT NULL DEFAULT '';
