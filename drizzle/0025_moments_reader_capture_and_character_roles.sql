ALTER TABLE moments ADD COLUMN page_index integer;
--> statement-breakpoint
ALTER TABLE moments ADD COLUMN spoiler integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE moments ADD COLUMN quote text NOT NULL DEFAULT '';
--> statement-breakpoint
UPDATE characters SET role = 'Main' WHERE lower(trim(role)) IN ('main', 'protagonist', 'deuteragonist');
--> statement-breakpoint
UPDATE characters SET role = 'Supporting' WHERE role NOT IN ('Main', 'Supporting');
