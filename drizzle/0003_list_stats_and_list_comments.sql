ALTER TABLE lists ADD COLUMN views integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE lists ADD COLUMN likes integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE lists ADD COLUMN saves integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE comments ADD COLUMN list_id integer;
