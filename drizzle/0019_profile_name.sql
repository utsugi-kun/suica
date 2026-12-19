-- Profile name (nama tampil) terpisah dari username (handle unik login).
-- User lama di-backfill dari username; kosong berarti tampil username.
ALTER TABLE users ADD COLUMN profile_name text;
--> statement-breakpoint
UPDATE users SET profile_name = username WHERE profile_name IS NULL OR profile_name = '';
