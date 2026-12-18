ALTER TABLE users ADD COLUMN trusted_uploader INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE series ADD COLUMN ai_assistance TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE series ADD COLUMN external_source TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE series ADD COLUMN external_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE chapters ADD COLUMN edition TEXT NOT NULL DEFAULT 'Standard';
--> statement-breakpoint
ALTER TABLE chapters ADD COLUMN volume REAL;
--> statement-breakpoint
ALTER TABLE chapters ADD COLUMN status TEXT NOT NULL DEFAULT 'published';
--> statement-breakpoint
ALTER TABLE chapters ADD COLUMN scheduled_at INTEGER;
--> statement-breakpoint
ALTER TABLE chapters ADD COLUMN submitted_at INTEGER;
--> statement-breakpoint
ALTER TABLE chapters ADD COLUMN review_note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE notifications ADD COLUMN category TEXT NOT NULL DEFAULT 'General';
--> statement-breakpoint
ALTER TABLE series_requests ADD COLUMN alt_titles TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE series_requests ADD COLUMN author TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE series_requests ADD COLUMN year INTEGER;
--> statement-breakpoint
ALTER TABLE series_requests ADD COLUMN genres TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE series_requests ADD COLUMN admin_note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
UPDATE series_requests SET status = 'Open' WHERE status = 'pending';
--> statement-breakpoint
UPDATE series_requests SET status = 'Queued' WHERE status = 'approved';
--> statement-breakpoint
UPDATE series_requests SET status = 'Can''t add' WHERE status = 'rejected';
