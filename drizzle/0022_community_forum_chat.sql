-- Community: chat room (posts) dapat reply-to, lampiran gambar, dan
-- reaksi emoji (JSON {emoji:[userId,...]}); forum komunitas baru
-- (community_posts) dengan komentar di tabel comments.
ALTER TABLE posts ADD COLUMN parent_id INTEGER;
--> statement-breakpoint
ALTER TABLE posts ADD COLUMN image_blob_key TEXT;
--> statement-breakpoint
ALTER TABLE posts ADD COLUMN reactions TEXT NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE comments ADD COLUMN community_post_id INTEGER;
--> statement-breakpoint
CREATE TABLE community_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, public_id TEXT, user_id INTEGER NOT NULL, category TEXT NOT NULL DEFAULT 'General', title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', image_blob_key TEXT, adult INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, pinned INTEGER NOT NULL DEFAULT 0, closed INTEGER NOT NULL DEFAULT 0, likes INTEGER NOT NULL DEFAULT 0, views INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX community_posts_public_id_unique ON community_posts (public_id);
