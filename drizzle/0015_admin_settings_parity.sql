ALTER TABLE series ADD COLUMN hidden integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE comments ADD COLUMN hidden integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE posts ADD COLUMN hidden integer NOT NULL DEFAULT 0;
