# Suica

atsumaru clone using React + Typescript

Web baca manga, manhwa, manhua, dan novel yang bisa di-host sendiri.
Clean install: database mulai kosong bersih — tidak ada seri, user, atau
komentar dummy. Akun admin dibuat lewat wizard installer.

![Suica desktop](docs/screenshot-desktop.png)

<p align="center"><img src="docs/screenshot-mobile.png" alt="Suica mobile" width="360"></p>

## Fitur

- Katalog manga/manhwa/manhua/novel: home rails, Explore dengan filter &
  sort, pencarian, halaman info seri, mode Safe/18+ dengan konfirmasi umur.
- Reader komik (swipe paged, zoom, settings) dan reader novel (tema, font,
  komentar per paragraf), komentar seri dan chapter terpisah.
- Akun: register/login, avatar + banner upload dengan crop, 2FA TOTP,
  bookmark/status baca, history/continue reading, list publik/privat,
  notifikasi, statistik, 9 tema.
- Upload workflow: cek duplikat sebelum buat seri, upload chapter
  multi-gambar/ZIP/CBZ dengan progress bar, draft → ready to publish →
  review admin, scheduled release.
- Grup scanlator/uploader: pengajuan grup, role Leader/Administrator/
  Uploader/Member, invite-only, source per chapter, vote translasi,
  tab Releases, forum/wall/chat grup, emoji custom grup (leader/admin
  upload gambar/GIF animasi atau ZIP, dipakai lewat `:nama:` di
  wall/chat/forum/komentar; maks 100/grup, 2 MB, 512×512 px).
- Admin Dashboard: statistik, site settings terkelompok (Identity & SEO
  termasuk logo/favicon, Footer & pages, Appearance & home rails default,
  Uploads, Community, Moderation auto-hide report, Notifications per
  kategori, Security, Premium & API — semua ditegakkan server-side),
  kelola seri/chapter/user, moderasi, premium grant, email & payment
  settings, audit log.
- API publik read-only dengan API key per user.
- Cloud storage untuk semua upload (Admin Dashboard > Storage): Local,
  S3-compatible (AWS S3/Cloudflare R2/Backblaze B2/MinIO), atau Bunny
  Storage — test connection per provider, hitungan file local vs cloud,
  migrasi local ke cloud dengan progress, fallback ke local dengan
  catatan jujur bila cloud gagal. Kosong/nonaktif = local `data/blobs`.

## Instalasi

Syarat: [Bun](https://bun.sh) 1.x.

```bash
bun install
bun run build
bun run start
```

Buka `http://localhost:3000` — pertama kali akan diarahkan ke wizard
`/install` (cek requirement, database SQLite, nama situs, akun admin,
migrasi otomatis, lalu installer terkunci).

Atau dengan Docker:

```bash
docker compose up -d --build
```

Lalu buka `http://localhost:3000/install`.

Data (database, upload gambar, config) tersimpan di folder `data/`
(atau `SUICA_DATA_DIR`). Port diatur lewat env `PORT`.

## English

Suica is a self-hosted manga, manhwa, manhua, and novel reading site.
Clean install: the database starts completely empty — no dummy series,
users, or comments. The admin account is created in the installer wizard.

Features: catalog with home rails, Explore filters/sorts, search, series
pages, Safe/18+ modes; comic and novel readers with separate series/chapter
comments; accounts with avatar/banner upload, TOTP 2FA, bookmarks, history,
lists, notifications, stats, and 9 themes; an upload workflow with duplicate
checks, multi-image/ZIP/CBZ chapter uploads, draft → ready-to-publish →
admin review, and scheduled releases; scanlator/uploader groups with roles,
invites, per-chapter sources, translation voting, and custom group
emojis (leader/admin upload single/GIF/ZIP, `:name:` in wall/chat/
forum/comments; max 100 per group, 2 MB, 512×512 px); a full admin
dashboard; a read-only public API with per-user keys; and cloud storage
for all uploads (Admin Dashboard > Storage: Local, S3-compatible
AWS/R2/B2/MinIO, or Bunny Storage, with per-provider test connection,
local-vs-cloud counts, batched migration with progress/report, and
honest local fallback on cloud failure).

Install: requires Bun 1.x — `bun install && bun run build && bun run start`,
then open `http://localhost:3000/install`. Or `docker compose up -d --build`.
