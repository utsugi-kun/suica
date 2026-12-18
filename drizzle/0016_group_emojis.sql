CREATE TABLE group_emojis (
  id integer PRIMARY KEY AUTOINCREMENT,
  group_id integer NOT NULL,
  name text NOT NULL,
  blob_key text NOT NULL,
  mime text NOT NULL,
  width integer NOT NULL DEFAULT 0,
  height integer NOT NULL DEFAULT 0,
  animated integer NOT NULL DEFAULT 0,
  created_by integer,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX group_emojis_group_name ON group_emojis (group_id, name);
