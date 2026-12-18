ALTER TABLE groups_tbl ADD COLUMN verified integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE groups_tbl ADD COLUMN translates text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE chapters ADD COLUMN source_type text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE chapters ADD COLUMN source_name text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE group_posts ADD COLUMN tag text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE group_posts ADD COLUMN closed integer NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE group_members SET role = 'Administrator' WHERE role = 'Moderator';
--> statement-breakpoint
CREATE TABLE group_invites (
  id integer PRIMARY KEY AUTOINCREMENT,
  group_id integer NOT NULL,
  from_user_id integer NOT NULL,
  to_user_id integer NOT NULL,
  role text NOT NULL DEFAULT 'Member',
  status text NOT NULL DEFAULT 'pending',
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE source_votes (
  id integer PRIMARY KEY AUTOINCREMENT,
  user_id integer NOT NULL,
  series_id integer NOT NULL,
  source_key text NOT NULL,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE chapter_reads (
  id integer PRIMARY KEY AUTOINCREMENT,
  user_id integer NOT NULL,
  chapter_id integer NOT NULL,
  finished_at integer NOT NULL
);
