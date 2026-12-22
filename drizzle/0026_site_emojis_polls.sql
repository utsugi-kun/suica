CREATE TABLE site_emojis (
  id integer PRIMARY KEY AUTOINCREMENT,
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
CREATE UNIQUE INDEX site_emojis_name ON site_emojis (name);
--> statement-breakpoint
CREATE TABLE polls (
  id integer PRIMARY KEY AUTOINCREMENT,
  owner_type text NOT NULL,
  owner_id integer NOT NULL,
  question text NOT NULL,
  options text NOT NULL,
  multiple integer NOT NULL DEFAULT 0,
  ends_at integer,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX polls_owner ON polls (owner_type, owner_id);
--> statement-breakpoint
CREATE TABLE poll_votes (
  id integer PRIMARY KEY AUTOINCREMENT,
  poll_id integer NOT NULL,
  user_id integer NOT NULL,
  option_idx integer NOT NULL,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX poll_votes_unique ON poll_votes (poll_id, user_id, option_idx);
--> statement-breakpoint
CREATE INDEX poll_votes_poll ON poll_votes (poll_id);
