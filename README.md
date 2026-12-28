# Suica

atsumaru clone using React + Typescript

Suica itu web buat baca manga, manhwa, manhua, dan novel yang bisa kamu
host sendiri. Pas pertama dipasang, databasenya kosong bersih. Nggak ada
seri contoh, user dummy, atau komentar bawaan. Akun admin kamu buat
sendiri lewat wizard installer, jadi isinya murni punyamu.

![Suica desktop](docs/screenshot-desktop.png)

<p align="center"><img src="docs/screenshot-mobile.png" alt="Suica mobile" width="360"></p>

## Fitur

- **Katalog yang enak dijelajahi.** Ada home rails yang bisa diatur,
  halaman Explore dengan filter dan urutan, pencarian, dan halaman info
  tiap seri. Mode Safe dan 18+ dipisah tegas: konten dewasa cuma muncul
  buat akun yang sudah login dan menyalakan opt-in 18+, dan itu dicek
  di server, bukan cuma disembunyikan di tampilan.
- **Reader yang nggak ganggu.** Komik bisa dibaca swipe per halaman atau
  scroll, ada zoom dan pengaturan tampilan. Novel punya pilihan tema
  dan font, plus komentar per paragraf. Komentar seri dan komentar
  chapter dipisah, jadi diskusi per chapter nggak nyampur sama diskusi
  serinya.
- **Akun pembaca lengkap.** Register dan login, foto profil dan banner
  bisa di-upload lalu di-crop, 2FA pakai aplikasi authenticator (TOTP),
  bookmark dan status baca, riwayat baca biar gampang lanjut dari
  terakhir berhenti, list publik atau privat, notifikasi, statistik
  bacaan, dan 9 tema warna. Password disimpan pakai argon2id, dan
  percobaan login dibatasi biar nggak bisa ditebak paksa.
- **Upload yang rapi alurnya.** Sebelum seri baru dibuat, sistem cek dulu
  biar nggak ada seri dobel. Chapter bisa di-upload banyak gambar
  sekaligus, atau satu file ZIP/CBZ, lengkap dengan progress bar.
  Chapter novel ditulis di editor rich text (bold, italic, heading,
  quote, list, alignment, link, gambar, paste cleanup, hitung kata,
  preview) dan HTML-nya disaring server; chapter teks polos lama tetap
  terbaca. Hasilnya masuk draft dulu, lalu siap publish, lalu direview admin.
  Ada juga jadwal rilis kalau mau chapter tayang di jam tertentu.
  Yang bisa publish cuma anggota grup uploader/scanlator; pembaca biasa
  bisa request seri atau mengajukan grup uploader buat disetujui admin.
- **Grup scanlator beneran.** Grup diajukan dulu ke admin, lalu punya
  peran Leader, Administrator, Uploader, dan Member. Grup bisa
  invite-only, tiap chapter tercatat sumbernya, pembaca bisa vote
  translasi mana yang paling enak dibaca, dan ada tab Releases, forum,
  wall, serta chat grup. Leader dan admin grup juga bisa upload emoji
  custom (gambar, GIF animasi, atau ZIP berisi banyak gambar) yang
  dipakai lewat `:nama:` di wall, chat, forum, dan komentar. Batasnya
  100 emoji per grup, 2 MB, 512×512 px.
- **Admin Dashboard buat ngurus semuanya.** Statistik situs, pengaturan
  yang dikelompokkan rapi (identitas dan SEO termasuk logo/favicon,
  footer dan halaman, tampilan dan home rails bawaan, batas upload,
  komunitas, moderasi dengan auto-hide dari report, notifikasi per
  kategori, keamanan, Premium dan API), kelola seri, chapter, dan
  user, moderasi, kasih atau cabut Premium, pengaturan email dan
  pembayaran, sampai audit log. Semua pengaturan itu beneran ditegakkan
  di server, bukan cuma pajangan. Premium nggak bisa diaktifkan sendiri
  secara gratis; hanya admin yang bisa memberi, sampai payment gateway
  tersambung.
- **API publik read-only.** Tiap user bisa bikin API key sendiri buat
  baca data katalog dari aplikasi lain.
- **Login Google langsung.** Tombol "Lanjut dengan Google" di Sign
  In/Register web + app Android (OAuth Authorization Code + PKCE di
  server sendiri, tanpa Clerk). Admin mengaktifkan di Admin Dashboard
  > Site settings > Security > Login Google: buat OAuth client ID
  (Web application) di Google Cloud Console, daftarkan redirect URI
  persis `{siteUrl}/api/auth/google/callback`, lalu isi Client ID +
  Client Secret (tersimpan di server saja, tampil masked) dan nyalakan
  toggle-nya. Email Google yang cocok dengan akun terverifikasi
  ditautkan; yang belum terverifikasi ditolak demi keamanan; akun baru
  langsung terverifikasi dan bisa set password di Pengaturan.
- **Cloud storage buat semua upload.** Di Admin Dashboard > Storage kamu
  bisa pilih simpan file di server sendiri, di S3-compatible (AWS S3,
  Cloudflare R2, Backblaze B2, MinIO), atau di Bunny Storage. Ada test
  connection per provider, hitungan file lokal vs cloud, dan migrasi
  file lama ke cloud dengan progress. Kalau cloud lagi bermasalah,
  upload jatuh ke penyimpanan lokal dan kamu dikasih tahu apa adanya,
  nggak diam-diam hilang. Kalau storage nggak diisi, file tetap lokal
  di `data/blobs` seperti biasa.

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

Bind address diatur lewat env `HOST`. Sebelum terinstall, default-nya
`127.0.0.1` saja — installer pertama belum punya auth, jadi jangan
diekspos ke jaringan sebelum selesai install. Sesudah terinstall
default-nya `0.0.0.0` supaya deployment lama tidak putus. Untuk akses
publik, taruh reverse proxy TLS (Caddy/Nginx/Cloudflare Tunnel) di
depan dan set `HOST=127.0.0.1` bila proxy-nya di mesin yang sama;
Docker Compose sudah bind `127.0.0.1:3000` dengan cara yang sama.
Isi Site URL di Admin → Email & payment dengan alamat publik situs —
link reset password/verifikasi email dan login Google hanya memakai
alamat itu.

Catatan upgrade Docker: container sekarang jalan sebagai user
non-root `bun`. Volume `suica-data` lama yang file-nya milik root
perlu di-chown sekali, misalnya
`docker compose run --rm --user root suica chown -R bun:bun /app/data`,
baru `docker compose up -d` lagi.

## English

Suica is a manga, manhwa, manhua, and novel reading site you host
yourself. A fresh install starts with a completely empty database: no
sample series, no dummy users, no seeded comments. You create the admin
account in the installer wizard, so everything on the site is yours.

## Features

- **A catalog that's easy to wander.** Customizable home rails, an
  Explore page with filters and sorting, search, and a proper info page
  for every series. Safe and 18+ modes are kept firmly apart: adult
  content only shows up for signed-in accounts that turned on the 18+
  opt-in, and that's checked on the server, not just hidden in the UI.
- **A reader that stays out of the way.** Comics read page by page with
  swipe, or as a scroll, with zoom and display settings. Novels get
  theme and font choices, plus comments on individual paragraphs.
  Series comments and chapter comments live separately, so chapter
  discussion doesn't get buried under the series thread.
- **Full reader accounts.** Register and sign in, upload and crop your
  avatar and profile banner, turn on two-factor authentication (TOTP),
  bookmark series and track reading status, pick up right where you
  left off from your history, keep public or private lists, get
  notifications, see your reading stats, and choose from 9 themes.
  Passwords are hashed with argon2id, and sign-in attempts are
  rate-limited so accounts can't be brute-forced.
- **An upload flow that keeps things tidy.** Before a new series is
  created, Suica checks for duplicates. Chapters go up as many images
  at once, or as a single ZIP/CBZ, with a progress bar while they
  upload. Novel chapters are written in a rich text editor (bold,
  italic, headings, quotes, lists, alignment, links, images, paste
  cleanup, word count, preview) with server-side HTML sanitization;
  older plain-text chapters keep rendering. Work sits in draft, moves
  to ready-to-publish, then waits
  for admin review, and releases can be scheduled for a set time.
  Only uploader/scanlator group members can publish; everyone else can
  request a series or apply to start an uploader group for admin
  approval.
- **Real scanlator groups.** Groups are applied for and approved by an
  admin, with Leader, Administrator, Uploader, and Member roles. They
  can be invite-only, every chapter records its source, readers can
  vote on which translation reads best, and each group gets a Releases
  tab, forum, wall, and group chat. Group leaders and admins can also
  upload custom emojis (single images, animated GIFs, or a ZIP of
  them) and use them as `:name:` in the wall, chat, forum, and
  comments, up to 100 per group at 2 MB and 512×512 px each.
- **An admin dashboard that runs the whole site.** Site stats, grouped
  settings (identity and SEO including logo and favicon, footer and
  pages, default appearance and home rails, upload limits, community
  rules, moderation with report-based auto-hide, per-category
  notifications, security, Premium and API), series, chapter, and user
  management, moderation, granting or revoking Premium, email and
  payment settings, and an audit log. Every setting is enforced on the
  server, not just shown in the form. Premium can't be switched on for
  free by users themselves; only an admin can grant it until a payment
  gateway is connected.
- **A read-only public API.** Each user can create their own API key to
  read catalog data from other apps.
- **Direct Google sign-in.** A "Lanjut dengan Google" button on web and
  Android Sign In/Register (OAuth Authorization Code + PKCE on your own
  server, no Clerk). Enable it under Admin Dashboard > Site settings >
  Security > Login Google: create a Web application OAuth client ID in
  Google Cloud Console, register the exact redirect URI
  `{siteUrl}/api/auth/google/callback`, paste the Client ID + Client
  Secret (server-only, shown masked), and turn the toggle on. A Google
  email matching a verified account is linked; an unverified match is
  refused for safety; new accounts start verified and can set a
  password in Settings.
- **Cloud storage for every upload.** Under Admin Dashboard > Storage
  you can keep files on your own server, on S3-compatible storage
  (AWS S3, Cloudflare R2, Backblaze B2, MinIO), or on Bunny Storage.
  There's a test connection per provider, local-vs-cloud file counts,
  and migration of older local files to the cloud with progress. If
  the cloud hiccups, uploads fall back to local storage and you're
  told plainly, nothing silently disappears. Leave storage empty and
  files stay local in `data/blobs`, as before.

Install: requires Bun 1.x — `bun install && bun run build && bun run start`,
then open `http://localhost:3000/install`. Or `docker compose up -d --build`.
Before installation the server binds `127.0.0.1` only (the first-run
installer has no auth yet); after installation it defaults to
`0.0.0.0`. Set `HOST` to override, and put a TLS reverse proxy in
front for public access (Compose already publishes loopback-only).
Set Site URL in Admin → Email & payment to the public address —
password-reset/verification email links and Google sign-in use only
that address. Docker now runs as the non-root `bun` user; an existing
root-owned `suica-data` volume needs a one-time
`docker compose run --rm --user root suica chown -R bun:bun /app/data`.
