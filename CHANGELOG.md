# Changelog

## v1.2.0 — 2026-12-18

### Major updates
- Cloud storage for all uploads (Admin Dashboard > Storage): choose Local, S3-compatible (AWS S3, Cloudflare R2, Backblaze B2, MinIO; endpoint, region, bucket, access/secret keys masked, public base URL/CDN, path prefix, manual SigV4), or Bunny Storage (zone name, zone password masked, region endpoint, CDN pull zone hostname, path prefix). Covers series cover/banner, chapter pages, avatar, profile banner, group icon/banner, group emojis, comment images, and saved media/moments. New uploads go to the active cloud and the database stores the public URL; replace/delete removes the cloud object; a failed cloud upload falls back to local storage with an honest note to the uploader. Per-provider Test Connection (probe upload, public URL verify, probe delete), local-vs-cloud counts per category, and batched local-to-cloud migration with progress and report. Empty/disabled storage keeps local `data/blobs` as before.
- Group icon/banner upload (group leader/administrator or site admin) and saved-media image upload with delete; moments can carry an image.
- Publishing is now limited to uploader/scanlator group members: the "Publish as myself" option was removed, so non-members can only request a series or start an uploader group for admin approval.

### Security fixes
- Direct messages are now ID-based (`dm:<minId>:<maxId>`) with participant, block, and safety-attestation checks on posting; legacy username threads migrate by their actual authors, so renaming or reusing a username cannot expose them. Usernames are restricted to letters, numbers, dot, dash, and underscore (3–30).
- 18+ content is enforced server-side: adult series, chapters, comments, and moments are only sent to signed-in accounts that confirmed the 18+ opt-in (admins and the series' uploader excepted for management). Series with an 18+ rating/genre/tag are forced adult on create and admin edit.
- List item toggles and list deletion now require list ownership. Comments, likes, bookmarks, ratings, history, moments, and votes check series/chapter visibility (draft, unapproved, hidden, adult, private list).
- Invite-only uploader/scanlator group chat, forum, and wall are members-only for reading and replying; Friends groups stay public.
- Auth hardening: passwords use argon2id (legacy hashes upgrade on sign-in; minimum 8 characters), login/register/reset/TOTP/verification are rate-limited per account + IP, account codes are CSPRNG-generated with a 10-minute expiry and 5-attempt cap, codes are emailed only (never in notifications or bootstrap prefs, which also no longer expose API-key hashes or TOTP secrets), and changing email clears any pending verification code.
- Premium can no longer be self-activated or gifted for free: checkout/gifting are disabled until a payment gateway is connected; admin grant/revoke still works.
- Chapter page keys must be the uploader's own local key or the exact configured CDN origin + prefix; cloud delete/size refuse unknown hosts and out-of-prefix keys, and the arbitrary-URL size fallback was removed.
- Storage Test will not send the saved secret to a changed endpoint/public host (re-enter it for the new target; localhost MinIO still works that way) and blocks cloud metadata hosts.
- Installer database path is restricted to a `.db` file inside the data directory; request body and action payloads are capped; responses send `nosniff`/CSP (sandboxed for uploaded blobs), and static/blob paths are sibling-prefix safe.
- Added `bun run test:smoke` security regression tests (DM, lists, adult gate, Premium, page keys, auth limiter, installer/headers).

### Minor fixes
- Descriptive copy across the site (homepage, Premium, Rules/Guide/Privacy/Install, upload help, empty states) was rewritten to sound natural instead of stiff; labels, buttons, and features are unchanged.

## v1.1.0 — 2026-12-18

### Major updates
- Full Admin Dashboard site settings parity: Identity & SEO (logo/favicon), footer/pages text, default theme & home rails, upload limits/caps/trusted threshold, community toggles & caps, moderation auto-hide, notification categories, security (email verification, admin 2FA, session length), Premium & API toggles — all enforced server-side.
- Custom group emojis: group leader/admin uploads single images, animated GIFs, or a ZIP of images (filename becomes `:name:` shortcode), usable in wall/chat/forum/comments.

### Minor fixes
- Group info only shows the emoji section when the group actually has custom emojis (no default emojis shown).
- Group Releases tab now counts chapters from series owned by the group, and explains releases hidden by Safe/18+ mode with a mode-switch button.

## v1.0.0 — 2026-12-18

- Initial clean install: React + TypeScript, Bun + SQLite, WordPress-style `/install` wizard, empty database (no dummy data).
