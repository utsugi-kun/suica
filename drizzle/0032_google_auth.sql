-- Login Google langsung (OAuth Authorization Code + PKCE, tanpa Clerk):
-- sub Google unik per akun, nullable untuk akun password biasa.
ALTER TABLE users ADD COLUMN google_sub TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX users_google_sub_unique ON users (google_sub);
