# Changelog

## v1.1.0 — 2026-12-18

### Major updates
- Full Admin Dashboard site settings parity: Identity & SEO (logo/favicon), footer/pages text, default theme & home rails, upload limits/caps/trusted threshold, community toggles & caps, moderation auto-hide, notification categories, security (email verification, admin 2FA, session length), Premium & API toggles — all enforced server-side.
- Custom group emojis: group leader/admin uploads single images, animated GIFs, or a ZIP of images (filename becomes `:name:` shortcode), usable in wall/chat/forum/comments.

### Minor fixes
- Group info only shows the emoji section when the group actually has custom emojis (no default emojis shown).
- Group Releases tab now counts chapters from series owned by the group, and explains releases hidden by Safe/18+ mode with a mode-switch button.

## v1.0.0 — 2026-12-18

- Initial clean install: React + TypeScript, Bun + SQLite, WordPress-style `/install` wizard, empty database (no dummy data).
