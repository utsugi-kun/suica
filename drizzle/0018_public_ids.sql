-- ID publik acak (opaque) untuk URL shareable: /series/<public_id>,
-- /series/<public_id>/chapter/<public_id>, dst. Diisi sekali oleh server
-- (backfill baris lama di bootstrap, baris baru saat dibuat) dan tidak
-- pernah berubah; id numerik internal tetap dipakai relasi antar-tabel.
ALTER TABLE series ADD COLUMN public_id text;
--> statement-breakpoint
ALTER TABLE chapters ADD COLUMN public_id text;
--> statement-breakpoint
ALTER TABLE groups_tbl ADD COLUMN public_id text;
--> statement-breakpoint
ALTER TABLE group_posts ADD COLUMN public_id text;
--> statement-breakpoint
ALTER TABLE lists ADD COLUMN public_id text;
--> statement-breakpoint
ALTER TABLE users ADD COLUMN public_id text;
--> statement-breakpoint
CREATE UNIQUE INDEX series_public_id_unique ON series (public_id);
--> statement-breakpoint
CREATE UNIQUE INDEX chapters_public_id_unique ON chapters (public_id);
--> statement-breakpoint
CREATE UNIQUE INDEX groups_public_id_unique ON groups_tbl (public_id);
--> statement-breakpoint
CREATE UNIQUE INDEX group_posts_public_id_unique ON group_posts (public_id);
--> statement-breakpoint
CREATE UNIQUE INDEX lists_public_id_unique ON lists (public_id);
--> statement-breakpoint
CREATE UNIQUE INDEX users_public_id_unique ON users (public_id);
