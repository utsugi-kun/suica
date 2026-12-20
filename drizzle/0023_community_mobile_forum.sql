-- Community mobile/forum: downvote + skor (likes - dislikes), tag post
-- forum (maks 3, koma), pin pesan chat room (admin), dan follow user
-- untuk feed Following. Body forum rich text memakai kolom body yang
-- sama (HTML allowlist disanitasi server; post teks polos lama tetap).
ALTER TABLE community_posts ADD COLUMN dislikes INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE community_posts ADD COLUMN tags TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE posts ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE user_follows (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, target_user_id INTEGER NOT NULL, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX user_follows_pair_unique ON user_follows (user_id, target_user_id);
