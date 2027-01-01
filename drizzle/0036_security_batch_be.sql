-- Batch keamanan B-E (audit 2026-12-28 #25/#34/#48/#56-59):
-- integritas data. SEMUA dedupe jalan SEBELUM unique index dibuat,
-- jadi DB live yang sudah punya baris duplikat tidak gagal startup:
-- baris relasi duplikat dibuang (yang dipertahankan dicatat per tabel),
-- username/email/nama grup duplikat di-rename deterministik (akun/grup
-- tidak dihapus, hanya identitas tabrakannya yang dibedakan; pemilik
-- bisa rename lagi dari pengaturan). Index dibuat IF NOT EXISTS.
-- Username duplikat (case-insensitive): yang pertama (id terkecil)
-- tetap, sisanya jadi <20 char pertama>-dup<id> (unik karena id unik).
UPDATE users SET username = substr(username, 1, 20) || '-dup' || id
WHERE id NOT IN (SELECT MIN(id) FROM users GROUP BY lower(username));
--> statement-breakpoint
-- Email duplikat: sisanya jadi dup<id>+<email lama> (tetap terlihat
-- asalnya, tidak lagi cocok untuk login/reset/Google akun pertama).
UPDATE users SET email = 'dup' || id || '+' || email
WHERE id NOT IN (SELECT MIN(id) FROM users GROUP BY lower(email));
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_unique ON users (lower(username));
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique ON users (lower(email));
--> statement-breakpoint
-- Nama grup duplikat: sisanya diberi sufiks (id) supaya tidak lagi
-- bisa menyamar / squatting nama tim scanlator yang sudah ada.
UPDATE groups_tbl SET name = name || ' (' || id || ')'
WHERE id NOT IN (SELECT MIN(id) FROM groups_tbl GROUP BY lower(name));
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS groups_name_lower_unique ON groups_tbl (lower(name));
--> statement-breakpoint
-- Relasi satu-per-user: pertahankan baris TERBARU (status/skor/nilai
-- pref terakhir yang menang) untuk bookmark/rating/history/prefs/
-- halaman chapter; TERLAMA untuk keanggotaan/follow/fav/like/read.
DELETE FROM bookmarks WHERE id NOT IN (SELECT MAX(id) FROM bookmarks GROUP BY user_id, series_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS bookmarks_user_series_unique ON bookmarks (user_id, series_id);
--> statement-breakpoint
DELETE FROM ratings WHERE id NOT IN (SELECT MAX(id) FROM ratings GROUP BY user_id, series_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS ratings_user_series_unique ON ratings (user_id, series_id);
--> statement-breakpoint
DELETE FROM group_members WHERE id NOT IN (SELECT MIN(id) FROM group_members GROUP BY group_id, user_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS group_members_group_user_unique ON group_members (group_id, user_id);
--> statement-breakpoint
DELETE FROM prefs WHERE id NOT IN (SELECT MAX(id) FROM prefs GROUP BY user_id, key);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS prefs_user_key_unique ON prefs (user_id, key);
--> statement-breakpoint
DELETE FROM group_follows WHERE id NOT IN (SELECT MIN(id) FROM group_follows GROUP BY user_id, group_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS group_follows_user_group_unique ON group_follows (user_id, group_id);
--> statement-breakpoint
DELETE FROM list_items WHERE id NOT IN (SELECT MIN(id) FROM list_items GROUP BY list_id, series_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS list_items_list_series_unique ON list_items (list_id, series_id);
--> statement-breakpoint
DELETE FROM liked_chapters WHERE id NOT IN (SELECT MIN(id) FROM liked_chapters GROUP BY user_id, chapter_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS liked_chapters_user_chapter_unique ON liked_chapters (user_id, chapter_id);
--> statement-breakpoint
DELETE FROM fav_chars WHERE id NOT IN (SELECT MIN(id) FROM fav_chars GROUP BY user_id, character_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS fav_chars_user_character_unique ON fav_chars (user_id, character_id);
--> statement-breakpoint
DELETE FROM history WHERE id NOT IN (SELECT MAX(id) FROM history GROUP BY user_id, series_id, chapter_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS history_user_series_chapter_unique ON history (user_id, series_id, chapter_id);
--> statement-breakpoint
DELETE FROM chapter_pages WHERE id NOT IN (SELECT MAX(id) FROM chapter_pages GROUP BY chapter_id, idx);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS chapter_pages_chapter_idx_unique ON chapter_pages (chapter_id, idx);
--> statement-breakpoint
-- Satu vote source per user per seri (handler memang delete-then-insert
-- satu baris): pertahankan vote terbaru.
DELETE FROM source_votes WHERE id NOT IN (SELECT MAX(id) FROM source_votes GROUP BY user_id, series_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS source_votes_user_series_unique ON source_votes (user_id, series_id);
--> statement-breakpoint
DELETE FROM chapter_reads WHERE id NOT IN (SELECT MIN(id) FROM chapter_reads GROUP BY user_id, chapter_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS chapter_reads_user_chapter_unique ON chapter_reads (user_id, chapter_id);
--> statement-breakpoint
DELETE FROM blocked WHERE id NOT IN (SELECT MIN(id) FROM blocked GROUP BY user_id, lower(name));
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS blocked_user_name_unique ON blocked (user_id, lower(name));
--> statement-breakpoint
-- Report terbuka yang sama dari user yang sama cukup satu.
DELETE FROM reports WHERE status = 'open' AND id NOT IN
  (SELECT MIN(id) FROM reports WHERE status = 'open' GROUP BY user_id, target_type, target_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS reports_open_unique
  ON reports (user_id, target_type, target_id) WHERE status = 'open';
--> statement-breakpoint
-- #34: catat upload halaman chapter yang belum menempel ke chapter,
-- supaya kuota per user bisa ditegakkan dan orphan >24 jam dibersihkan
-- (blob + baris) pada upload berikutnya. blob_key = nilai stored yang
-- dikembalikan blobs.put (key lokal atau URL publik cloud).
CREATE TABLE IF NOT EXISTS chapter_page_uploads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  blob_key TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS chapter_page_uploads_user_idx ON chapter_page_uploads (user_id, created_at);
