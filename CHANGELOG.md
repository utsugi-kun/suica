# Changelog

## Unreleased

### Pembaruan (Bahasa Indonesia)
- Popup konfirmasi 18+ sekarang hanya muncul satu kali: tanda konfirmasi tersimpan di perangkat dan opt-in akun, jadi reload/navigasi/ganti mode tidak memunculkannya lagi. Gerbang konten 18+ tetap dijaga server (opt-in akun, default mati).
- Moments di reader berfungsi penuh: tombol Capture/long-press membuka lembar simpan berisi pratinjau halaman yang sedang dibaca, catatan, dan toggle spoiler (default menyala); reader novel menyimpan teks terpilih/paragraf aktif sebagai kutipan. Moment tampil di tab Moments seri, drawer momen tersimpan di reader, dan profil (spoiler orang lain diburamkan sampai diketuk), dan bisa dihapus pemiliknya. Server memvalidasi halaman/kutipan/spoiler dan visibilitas Safe/18+.
- Role karakter hanya **Main** dan **Supporting**: label lama dipetakan otomatis (Protagonist/Deuteragonist jadi Main, Supporting/Antagonist/lainnya jadi Supporting) lewat migrasi dan normalisasi baca/tulis, form hanya dua opsi, dan daftar karakter dikelompokkan Main lalu Supporting.
- Dropdown pencarian dirapikan: tab kategori dengan jumlah hasil, baris hasil seragam (thumbnail tetap, judul/meta satu baris), judul section hasil, keadaan kosong/memuat yang rapi, scroll dengan tinggi maksimum tanpa meluber di HP/desktop, dan navigasi keyboard (panah atas/bawah + Enter).
- Radius semua pills (chip, badge, tag, status, genre, segmented/tab pill, toast) dikurangi jadi sekitar 7px di seluruh situs; avatar, ikon lingkaran, toggle, dan panel/kartu tidak berubah.
- Halaman profil sekarang serba box: section yang tadinya telanjang (header identitas, statistik, genre, status bookmark, aktivitas, chapters, bio/link, grup, history per hari, kategori badge, notifikasi preferensi, docs developer, dan lainnya) masuk box border membulat yang ikut tema. Statistik jadi satu box besar: grid 3x2 (Series read/Chapters/Bookmarks/Comments/Posts/Days active), divider, donut tipe dengan legenda %, divider, lalu Favorite genres (bar bertumpuk, baris genre + %, SHOW MORE) dari data bookmark/history asli.
- Angka statistik muncul dengan animasi pop-in (scale/fade bergantian) sambil hitung naik dari 0, termasuk persentase donut/genre/status dan total aktivitas/chapters; `prefers-reduced-motion` mematikan animasinya dan langsung menampilkan angka akhir.
- Error login/register sekarang menandai field yang salah: border merah + efek shake (jalan lagi tiap submit gagal, fokus pindah ke field pertama yang salah, tanda hilang saat field diperbaiki). Berlaku untuk validasi klien (username/email/password/konfirmasi/captcha/kode) dan pesan error server yang dipetakan ke field-nya (mis. username terpakai, password salah, kode autentikator salah). Tombol submit tidak lagi terkunci validasi supaya errornya bisa ditampilkan; `prefers-reduced-motion` mematikan shake-nya.
- Field komentar, post, dan forum sekarang satu composer bersama: toolbar panduan markdown (bold/italic/underline/strikethrough/spoiler/link/gambar/video), mention @user dengan dropdown pencarian + notifikasi ke yang disebut, picker emoji (custom situs + grup + standar, bisa dicari), picker GIF dari GIPHY (admin mengisi API key di Site settings, key hanya di server), dan polling (pertanyaan, 2-6 opsi, pilihan ganda, batas waktu) yang bisa ditempel ke komentar/post/forum/chat dan divote pembaca. Admin bisa upload custom emoji situs di tab Admin > Custom emoji; shortcode `:nama:` tampil di semua permukaan. Render markdown aman (tanpa HTML mentah), gambar eksternal hanya dari GIPHY.

- Lupa kata sandi sekarang lewat **link verifikasi di email**, menggantikan kode reset dari admin: Masuk → Lupa kata sandi → masukkan email → link sekali pakai (kedaluwarsa 60 menit, hanya hash token yang disimpan) membuka form kata sandi baru di `/reset-password`. Jawabannya anti-enumerasi (sama ada/tidak ada akunnya); bila Brevo belum terhubung pesannya jujur. Admin bisa mengirim link yang sama dari tab Users ("Email reset link") dan mengatur basis URL-nya di Admin → Email & payment → Site URL.
- Tab Moments di halaman seri tampil masonry 2 kolom (3 di layar lebar) dengan kartu gambar tinggi variabel, dropdown filter bab, segmented Semua/Punyaku dan Teratas/Terbaru; moment bisa disukai (kolom `likes` baru) dan sortir Teratas memakai jumlah suka asli.
- Tab/navigasi di seluruh situs jadi Segmented Control dengan indikator meluncur (diskusi seri, filter bab, bagian seri di HP, pencarian, Safe/18+, list, forum/komunitas, profil, statistik, bookmark, tersimpan, postingan saya, dan lainnya).
- Heading register persis **"Create your account"** (ID dan EN); field login/register tanpa label di atas, petunjuknya placeholder (aria-label tetap ada). Tombol loading memakai ikon spinner, bukan teks "Sebentar", dan transisi halaman menampilkan animasi loading (bar atas + spinner). Teks "akun pertama jadi admin" di form register dihapus.

- Toggle sekarang ramping ala referensi: track 40x24 dengan knob putih yang meluncur cepat dan settle spring ringan, track aksen tema saat menyala dan abu gelap saat mati. Berlaku untuk semua switch (preferensi konten, reader, profil, admin, customize home, spoiler momen); `prefers-reduced-motion` tetap mematikan animasinya.

- Tombol post/publish chapter sekarang berubah jadi bar progress (peak-end): isian menyapu dengan label tahap + persen selama halaman diunggah/diposting, lalu berakhir centang hijau "Selesai" sebelum kembali normal. Berlaku untuk Publish/Submit for review/Save draft/Ready queue dan publish dari antrean (per chapter + semua ready).
- Semua tombol delete/remove sekarang lewat popup konfirmasi (bukan langsung jalan, bukan `confirm()` bawaan): animasi staging backdrop fade → dialog naik/scale → isi → tombol, tombol hapus border + tint merah. Termasuk yang sebelumnya langsung: list, komentar, banner/avatar profil & seri, tautan integrasi, bab offline, tampilan bookmark tersimpan, riwayat (satu + massal), notifikasi, karakter favorit, dan antrean upload.
- Tombol mengikuti Fitts's law: target sentuh minimal 44px untuk tombol utama/ghost/chip HP/tombol titik tiga, hover sedikit membesar, tekan menyusut cepat.
- Semua menu titik tiga origin-aware: menu tumbuh (scale/fade) dari sudut tombol pemicunya, termasuk panel bookmark dan sheet aksi seri.
- Halaman **Feedback** baru di `/feedback` (menu, drawer, footer): kategori, pesan, nama/email kontak opsional; tamu boleh kirim tanpa akun (honeypot + rate limit anti-spam), member terikat akunnya. Admin membacanya di tab Admin → Feedback (badge jumlah baru, tandai terbaca, hapus dengan popup); isi feedback tidak pernah tampil ke publik.
- Badge disamakan dengan hosted: katalog 35 badge (Reputation, Activity, Reading termasuk badge per tipe/genre dan Genre Explorer, Role, Subscription, Special) masing-masing berikon dan bertier, master toggle pemilik di pengaturan Badge, slot 5 untuk akun gratis dan 10 untuk Premium, urutan equip bisa diatur. Di samping username tampil **ikon saja** sesudah EXP (`@username EXP [ikon badge]`), level dihilangkan, badge terkunci tidak bisa diaktifkan dari UI maupun server, dan equip lama (nama lama kedua sisi) dipetakan ke stable id supaya tidak hilang.
- Alur **New series** disamakan dengan hosted: kandidat eksternal kini MangaDex (8), Naver Korea (6), WEBTOON Inggris Originals (6, genre/sinopsis/status dari halaman seri), dan Open Library (5), kandidat 18+ disembunyikan sebelum opt-in, tahun tak diketahui disimpan 0. Form manual/Edit/Admin punya **Content rating** Safe/Suggestive/Erotica/Pornographic yang tersinkron dengan toggle 18+ (kolom `content_rating` baru), tipe OEL/Other bisa dipilih di Edit, translator credit bisa dipakai anggota grup uploader (tetap tidak bypass gate grup), tombol non-uploader jadi “Request a series”, Edit Series genre-nya chips + AI assistance novel + hapus cover/banner + karakter maks 60 dengan gambar 3:4, dan auto-trusted default mati (threshold 0) seperti hosted.
- Source novel di pencarian kandidat New series ditambah: selain Open Library, sekarang ada **AniList** dan **Kitsu** (light novel), **Syosetu** (web novel Jepang lewat API resmi), dan **Google Books**, diambil bersamaan dan judul yang sama dari beberapa katalog hanya tampil sekali. Kandidat 18+ tetap disembunyikan sebelum opt-in (R15 Syosetu jadi Suggestive, bukan 18+), cover hanya dari host katalog yang dikenal.
- Audit ulang badge hosted vs self-host: sisa teks Level di hasil pencarian pengguna dihapus, header profil publik orang lain urutannya disamakan jadi `@username EXP [ikon badge]` tanpa EXP dobel, badge terkunci kini berlabel **Terkunci** di kartunya, label tier tidak lagi kepotong di HP, dan terjemahan Indonesia badge dilengkapi (deskripsi, nama tier, slot terpakai) supaya halaman Badge tidak campur Inggris.

### Updates
- The 18+ confirmation popup now appears only once: the confirmation is remembered on the device and in the account opt-in, so reloads, navigation, and mode switches never show it again. The 18+ content gate itself stays server-enforced (account opt-in, off by default).
- Reader Moments are fully functional: Capture/long-press opens a save sheet with a preview of the current page, a note field, and a spoiler toggle (on by default); the novel reader saves the selected text or current paragraph as a quote. Moments show on the series Moments tab, the reader saved-moments drawer, and the profile (other readers' spoilers are blurred until tapped), and owners can delete theirs. The server validates page/quote/spoiler and Safe/18+ visibility.
- Character roles are only **Main** and **Supporting**: old labels map automatically (Protagonist/Deuteragonist become Main; Supporting/Antagonist/anything else becomes Supporting) via migration plus read/write normalization, the form offers just the two, and the character list groups Main first, then Supporting.
- Search dropdown tidied: category tabs with result counts, uniform result rows (fixed thumbnail, one-line title/meta), a results section heading, neat empty/loading states, max-height scrolling with no overflow on phone/desktop, and keyboard navigation (arrow keys + Enter).
- Radius on all pills (chips, badges, tags, status, genres, segmented/tab pills, toasts) reduced to about 7px site-wide; avatars, icon circles, toggles, and panels/cards are unchanged.
- Profile pages are boxed throughout: sections that used to sit bare (identity header, statistics, genres, bookmark status, activity, chapters, bio/links, groups, per-day history, badge categories, notification preferences, developer docs, and more) now sit in bordered rounded boxes that follow the active theme. Statistics is one large box: a 3x2 grid (Series read/Chapters/Bookmarks/Comments/Posts/Days active), a divider, the type donut with % legend, a divider, then Favorite genres (stacked bar, genre rows with %, SHOW MORE) from real bookmark/history data.
- Statistics numbers pop in on appear (staggered scale/fade) while counting up from 0, including donut/genre/status percentages and activity/chapter totals; `prefers-reduced-motion` disables the animation and shows the final numbers right away.
- Login/register errors now mark the offending field: red border plus a shake effect (retriggered on every failed submit, focus moves to the first wrong field, the mark clears as you fix it). Covers client validation (username/email/password/confirm/captcha/code) and server error messages mapped to their field (e.g. username taken, wrong password, bad authenticator code). The submit button is no longer locked by validation so errors can surface; `prefers-reduced-motion` disables the shake.
- Comment, post, and forum fields now share one composer: a markdown guide toolbar (bold/italic/underline/strikethrough/spoiler/link/image/video), @user mentions with a search dropdown plus a notification to the mentioned user, an emoji picker (site custom + group + standard, searchable), a GIPHY GIF picker (an admin adds the API key in Site settings; the key stays server-only), and polls (question, 2-6 options, multiple answers, end time) that attach to comments/posts/forum/chat and readers can vote on. Admins upload site custom emojis under Admin > Custom emoji; the `:name:` shortcode renders everywhere. Markdown rendering is safe (no raw HTML) and external images are GIPHY-only.


- Forgot password now uses an **emailed verification link** instead of an admin reset code: Sign in → Forgot password → enter your email → a single-use link (60-minute expiry, only the token hash is stored) opens the new-password form at `/reset-password`. Answers are anti-enumeration (identical whether or not the account exists); if Brevo is not connected the message says so honestly. Admins can send the same link from the Users tab ("Email reset link") and set its base URL under Admin → Email & payment → Site URL.
- The series Moments tab is now a 2-column masonry (3 on wide screens) of variable-height image cards, with a chapter filter dropdown and All/Mine plus Top/Newest segmented controls; moments can be liked (new `likes` column) and Top sorts by real like counts.
- Tabs/navigation site-wide are now Segmented Controls with a sliding indicator (series discussion, chapter filter, mobile series sections, search, Safe/18+, lists, forum/community, profile, statistics, bookmarks, saved, my posts, and more).
- The register heading is exactly **"Create your account"** (ID and EN); login/register fields have no labels above them and use placeholders instead (aria-labels kept). Loading buttons show a spinner icon instead of "One moment" text, and page transitions show a loading animation (top bar + spinner). The "first account becomes admin" line on the register form is removed.

- Toggles are now slim like the reference: a 40x24 track with a white knob that slides fast and settles with a light spring, theme-accent track when on and dark gray when off. Applies to every switch (content preferences, reader, profile, admin, customize home, moment spoiler); `prefers-reduced-motion` still disables the animation.
- The **New series** flow now matches hosted: external candidates are MangaDex (8), Korean Naver (6), English WEBTOON Originals (6, with genre/synopsis/status from the series page), and Open Library (5); 18+ candidates stay hidden before opt-in and unknown years store as 0. The manual/Edit/Admin forms gain a **Content rating** (Safe/Suggestive/Erotica/Pornographic) synced with the 18+ toggle (new `content_rating` column), OEL/Other types are selectable in Edit, translator credit works for uploader-group members (still no group-gate bypass), the non-uploader button reads “Request a series”, Edit Series uses genre chips plus novel AI assistance, cover/banner removal, and up to 60 characters with 3:4 images, and auto-trusted defaults off (threshold 0) like hosted.
- Novel sources in the New series candidate search expanded: alongside Open Library there are now **AniList** and **Kitsu** (light novels), **Syosetu** (Japanese web novels via the official API), and **Google Books**, fetched together with the same title from multiple catalogs shown only once. 18+ candidates still stay hidden before opt-in (Syosetu R15 maps to Suggestive, not 18+), and covers only come from known catalog hosts.
- Badge re-audit against hosted: the leftover Level text in user search results is gone, other users' public profile headers now read `@username EXP [badge icons]` with no duplicate EXP, locked badges carry a **Locked** label on their card, tier labels no longer clip on phones, and the Indonesian badge translations are complete (descriptions, tier names, slots used) so the Badges page no longer mixes English.

### Minor fixes
- Android app sign-in now happens on the web: the app opens `/?appLogin=<state>`, the web sign-in (Turnstile included) issues a one-time 2-minute code bound to that state, and the `suica://auth` deep link returns to the app, which exchanges the code for its own session. Session tokens never travel in the deep link.
- Inside the Android app (Capacitor WebView) the download/install prompts are hidden: the header download button, the "Try the Android app" banner, and the Install the app menu/footer entries. They still show in a regular browser.
- Self-host animations now match the hosted build: fade-through page transitions (old content fades out before the view swaps), content/tab rise, card stagger, cover fade-in, and a sliding spring pill on the mobile bottom nav.
- Reader pages now buffer per image: each comic page stays behind a skeleton placeholder until that image has loaded and decoded, then appears on its own; a slow or failed page no longer holds back the rest and has its own retry.
- Home page jank reduced: sections below the first ones mount just before scrolling into view, rails are capped, the hero does not mount on phones and pauses off-screen, covers load lazily with async decoding, and blur/shadows pause while scrolling. Missing asset files now return a real 404 instead of the app shell.
- Animations smoothed: page/tab transitions no longer stack a ghost layer of the old page, card stagger is shorter, and `prefers-reduced-motion` now disables animation delays too.
- Series/chapter view counts now actually increase, including for guests (one view per visitor per item per 30 minutes, so refreshes do not double-count); content a visitor cannot see is not counted.

### Perbaikan minor (Bahasa Indonesia)
- Login aplikasi Android sekarang lewat web: app membuka `/?appLogin=<state>`, login web (termasuk Turnstile) menerbitkan kode sekali pakai 2 menit yang terikat state itu, lalu deep link `suica://auth` balik ke app dan app menukar kode jadi sesi sendiri. Token sesi tidak pernah lewat deep link.
- Di dalam aplikasi Android (WebView Capacitor) ajakan download/install disembunyikan: tombol download di header, banner "Coba aplikasi Android", dan menu/footer Install the app. Di browser biasa tetap tampil.
- Animasi self-host sekarang sama seperti hosted: transisi halaman fade-through (konten lama memudar keluar sebelum view ditukar), konten/tab naik pelan, stagger kartu, cover fade-in, dan pill bottom nav HP meluncur dengan spring.
- Halaman reader sekarang buffer per gambar: tiap halaman komik tetap di balik placeholder skeleton sampai gambar itu selesai dimuat dan di-decode, lalu tampil sendiri; halaman lambat/gagal tidak menahan yang lain dan punya tombol coba lagi sendiri.
- Jank halaman home dikurangi: section di bawah yang pertama baru dimount sesaat sebelum masuk layar, rail dibatasi, hero tidak dimount di HP dan berhenti saat di luar layar, cover dimuat lazy dengan decode async, dan blur/shadow berhenti selama scroll. File aset yang hilang sekarang 404 sungguhan, bukan shell aplikasi.
- Animasi diperhalus: transisi halaman/tab tidak lagi menumpuk lapisan ghost halaman lama, stagger kartu lebih singkat, dan `prefers-reduced-motion` kini mematikan delay animasi juga.
- Jumlah views series/chapter sekarang benar-benar bertambah, termasuk untuk tamu (satu view per pengunjung per item per 30 menit, jadi refresh tidak dobel); konten yang tidak bisa dilihat pengunjung tidak dihitung.

- Post/publish chapter buttons now morph into a progress bar (peak-end): the fill sweeps with a stage label + percent while pages upload/post, then ends on a green check "Done" before settling back. Covers Publish/Submit for review/Save draft/Ready queue and queue publishing (per chapter + all ready).
- Every delete/remove button now goes through a confirmation popup (never instant, never native `confirm()`): staged animation backdrop fade → dialog rise/scale → content → buttons, with a red border + tint delete button. Includes the ones that used to fire directly: lists, comments, profile/series banner & avatar, integration links, offline chapters, saved bookmark views, history (single + bulk), notifications, favorite characters, and the upload queue.
- Buttons follow Fitts's law: 44px minimum touch targets for primary/ghost buttons, phone chips, and three-dot triggers, a slight hover grow, and a quick press shrink.
- All three-dot menus are origin-aware: menus grow (scale/fade) from their trigger's corner, including the bookmark panel and the series actions sheet.
- New **Feedback** page at `/feedback` (menu, drawer, footer): category, message, optional name/contact email; guests can send without an account (honeypot + rate-limit anti-spam), members are tied to their account. Admins read it under Admin → Feedback (new-count badge, mark as read, delete with popup); feedback content never shows publicly.
- Badges now match the hosted build: a 35-badge catalog (Reputation, Activity, Reading including per-type/per-genre badges and Genre Explorer, Role, Subscription, Special), each with its own icon and tiers, an owner master toggle in Badge settings, 5 slots for free accounts and 10 for Premium, and adjustable equip order. Next to a username they show as **icons only** after EXP (`@username EXP [badge icons]`), the level is gone, locked badges cannot be switched on in the UI or on the server, and legacy equips (old names from either build) map to stable ids so nothing is lost.


## v1.3.1 — 2026-12-20

### Minor fixes
- Mobile bottom navigation bar now appears in the self-host build (safe-area utilities were missing from its CSS).
- Series Source field is editable when adding a series and in Edit Series (admin uses the same editor); manual series default to `Manual`, fetched series keep their catalog source (MangaDex/Naver/Open Library), and existing series with an empty source are migrated to `Manual`.
- Community page rebuilt as chat + forum: chat rooms with replies/reactions, forum categories with Hot/Top/New/Old sorting, active groups, and direct messages, with a mobile layout matching the reference (full-screen list, chat, and forum views).
- Forum new posts use a rich text editor (bold/italic/heading/quote/list/link/image) with server-side sanitization; existing plain-text posts keep rendering.
- Bunny/S3 storage Test Connection no longer false-fails on CDN propagation: the probe is read back through the provider API, the public URL check cache-busts and retries with backoff for about 20 seconds, and failures name the zone/hostname to check.
- Desktop navbar: the hamburger beside the logo opens a two-column dropdown (Suica/Browse/Account sections, theme picker, Safe/18+ toggle); the mobile drawer is unchanged.
- Indonesian language: ID/EN toggle in the header/menu and Profile → Preferences/Settings, Bahasa Indonesia by default for new visitors, saved on the device and per account; UI text is translated, user content is not.
- List pages: list owners get an "Add series" button (toolbar and empty state) with a catalog search picker to add several series at once; series already in the list are excluded and non-owners are rejected server-side.
- Change username/email fields can now be cleared and retyped (they used to snap back to the current value); Favorites/Marinating list cards show cover previews again.
- Premium benefits implemented: early access to scheduled chapters, Premium badge in comments/leaderboard, offline library downloads, priority series requests, exclusive reader themes/fonts, 5x saved-media quota, Premium-only listen mode, and an admin ads toggle (default off) shown only to free/guest visitors.
- Synopsis auto-translate: series synopses follow the UI language with an "auto-translated / view original" toggle and local caching; page copy humanized in Indonesian and English.
- Bookmarks page overhaul: list/grid/stats views, search, filter chips (Status, Type, Format, Publication, Genres, Lists, Options), view presets (Default, New chapters, Reading, Plan, Recently) plus named saved views kept on the account, nine sort orders with direction toggle, unread +N badges, progress bars, per-bookmark notes (kept when the status changes), and JSON/CSV export. Bookmarks respect Safe/18+ mode and content preferences.
- Profile refresh: Overview gains a banner header, level/EXP progress, and recent activity; Statistics gains type/genre distribution donuts; Public profile can choose showcased badges; Account standing shows real account details; Premium lists its actual benefits (admin-granted, no checkout); Preferences gains theme, content-preferences, and reader panels; Experiments now gate real features (synopsis auto-translate, new bookmarks layout, listen mode, infinite Explore scroll); Badges shows an EXP/reputation/uploader-points summary.
- Fixed stale gzip cache serving an old index.html (and old bundle) after a rebuild when the file length did not change.
- Ads (Admin → Ads): reader ads between pages/paragraphs can be closed after an admin-set countdown (seconds, 0 = instant, progress bar shown; Premium/admin never see ads). New sandboxed JavaScript ad mode for ad networks behind an explicit admin opt-in with a risk warning: the tag runs in an opaque-origin sandboxed iframe with a restrictive CSP and auto-resizing height, isolated from Suica accounts and cookies. Image + link stays the safest option and safe-HTML mode is unchanged; the Ads page explains the alternatives in Indonesian and English.

### Perbaikan minor (Bahasa Indonesia)
- Bar navigasi bawah versi HP sekarang muncul di self-host.
- Field Source seri bisa diedit saat tambah series dan di Edit Series; series manual default `Manual`, hasil fetch tetap sumber katalognya, data lama yang source-nya kosong dimigrasi ke `Manual`.
- Halaman Community jadi chat + forum: chat rooms dengan reply/reaksi, kategori forum dengan sort Hot/Top/New/Old, active groups, dan DM, tampilan HP mengikuti referensi.
- New post forum memakai rich text editor dengan sanitasi server; post teks polos lama tetap tampil.
- Test Connection storage Bunny/S3 tidak lagi gagal palsu karena propagasi CDN: probe dibaca balik lewat API provider, cek public URL memakai cache-bust dan retry backoff sekitar 20 detik, dan pesan gagal menyebut zone/hostname yang perlu dicek.
- Navbar desktop: hamburger di samping logo membuka dropdown dua kolom (section Suica/Browse/Account, pilihan tema, toggle Safe/18+); drawer HP tidak berubah.
- Bahasa Indonesia: toggle ID/EN di header/menu dan Profil → Preferences/Settings, default Bahasa Indonesia untuk pengunjung baru, tersimpan di perangkat dan per akun; teks UI diterjemahkan, konten pengguna tidak.
- Halaman list: pemilik list dapat tombol "Add series" (toolbar dan empty state) dengan picker pencarian katalog untuk menambah beberapa series sekaligus; series yang sudah ada di-exclude dan non-owner ditolak server.
- Field ganti username/email sekarang bisa dikosongkan dan diketik ulang; kartu list Favorites/Marinating menampilkan preview cover lagi.
- Benefit Premium diimplementasikan: akses awal chapter terjadwal, badge Premium di komentar/leaderboard, download offline library, request series prioritas, tema/font reader eksklusif, kuota saved media 5x, listen mode khusus Premium, dan toggle iklan admin (default off) hanya untuk pengunjung free/tamu.
- Auto-translate sinopsis mengikuti bahasa UI dengan toggle lihat asli dan cache lokal; copy semua halaman di-humanize Bahasa Indonesia dan Inggris.
- Halaman Bookmark dirombak: tampilan daftar/kisi/statistik, pencarian, chip filter (Status, Tipe, Format, Publikasi, Genre, List, Opsi), preset tampilan (Bawaan, Bab baru, Membaca, Rencana, Terbaru) plus tampilan tersimpan bernama di akun, sembilan urutan dengan toggle arah, badge +N belum dibaca, progress bar, catatan per bookmark (bertahan saat status diganti), dan ekspor JSON/CSV. Bookmark menghormati mode Aman/18+ dan preferensi konten.
- Profil diperbarui: Ringkasan dapat header banner, progres level/EXP, dan aktivitas terakhir; Statistik dapat donut distribusi tipe/genre; Profil publik bisa memilih badge yang ditampilkan; Status akun menampilkan detail akun nyata; Premium mencantumkan benefit aslinya (diberikan admin, tanpa checkout); Preferensi dapat panel tema, preferensi konten, dan reader; Eksperimen kini benar-benar men-gate fitur (terjemahan sinopsis, layout bookmark baru, mode dengar, gulir Jelajahi tanpa henti); Lencana menampilkan ringkasan EXP/reputasi/poin uploader.
- Cache gzip basi yang menyajikan index.html lama (dan bundle lama) setelah rebuild diperbaiki.
- Iklan (Admin → Ads): iklan reader di sela halaman/paragraf bisa ditutup setelah hitung mundur yang diatur admin (detik, 0 = seketika, ada progress bar; Premium/admin tidak pernah melihat iklan). Mode iklan JavaScript sandbox baru untuk jaringan iklan, di balik opt-in eksplisit admin dengan peringatan risiko: tag berjalan di iframe sandbox ber-origin buram dengan CSP ketat dan tinggi auto-resize, terisolasi dari akun dan cookie Suica. Gambar + link tetap pilihan paling aman dan mode HTML aman tidak berubah; halaman Ads menjelaskan alternatifnya dalam Bahasa Indonesia dan Inggris.

## v1.3.0 — 2026-12-20

### Major updates
- Shareable URLs with random opaque IDs for series, chapters, groups, profiles, lists, and group posts (for example `/series/<random>` and `/chapter/<random>`), with deep links, back/forward navigation, legacy redirects, and share/copy-link actions.
- Profile name: a new display name shown across the site, while the unique username remains the login/@handle shown secondarily. Existing users are migrated automatically.
- Login/register captcha: Cloudflare Turnstile when site/secret keys are filled in Admin settings, otherwise a server slider drag-to-verify fallback (no math captcha).
- Content preferences sheet: type/format/content-rating toggles, excluded genres & tags, and home section arrange (reorder + show/hide), persisted per account and for guests.
- Continue Reading options: Grid/Detail/Poster display modes, library status toggles, History, and Edit, persisted.
- Browse navbar panel with collection shortcuts (Popular, Trending, Rising, Hot updates, Top rated, Hidden gems, and more), placed below Account, with Safe/18+ and Preferences at the top; empty Lists rails are hidden from the homepage.
- Series characters: add/edit/delete characters (name, role, optional image) from Edit Series; new series now open Edit Series instead of the upload page.
- Group release chapters can be edited/deleted by the group leader or the chapter uploader, using the same editor as normal chapter edit, including replacing/removing/reordering/adding uploaded pages.
- Naver manhwa candidate fetch when adding a series, and series pages now show `Source: ...` instead of "Uploaded by".
- Clickable usernames/avatars open public profiles across comments, groups, forum, chat, leaderboard, notifications, and admin.

### Minor fixes
- Admin Series actions collapsed into a three-dot menu; Admin Chapters series picker is now search instead of a dropdown.
- Admin Users: reset-password button removed, edit actions expand when the user row is clicked, action buttons use colored border + faint tint.
- Password strength meter + checklist and confirm password on register/reset/change, enforced server-side.
- Upload hub wording: "Uploading as [group]." / "cap [x]/[cap] chapters today."
- Chapter list group names are plain text; only OFFICIAL keeps a badge. The "Content (dialogue lines)" editor field was removed.

### Pembaruan besar (Bahasa Indonesia)
- URL bisa dibagikan dengan ID acak untuk series, chapter, grup, profil, list, dan post grup, lengkap dengan deep link dan tombol share.
- Profile name sebagai nama tampil, username tetap untuk login/@handle.
- Captcha login/daftar: Cloudflare Turnstile bila key diisi di Admin, selain itu slider geser (bukan math).
- Content preferences: filter tipe/format/rating, excluded genres & tags, atur urutan section homepage.
- Continue Reading: mode Grid/Detail/Poster, toggle status, History, Edit.
- Navbar Browse berisi koleksi, di bawah Account; Safe/18+ dan Preferences paling atas; Lists kosong disembunyikan.
- Karakter seri bisa ditambah/edit/hapus; series baru masuk Edit Series.
- Chapter rilis grup bisa edit/hapus oleh leader/uploader dengan editor yang sama, termasuk edit gambar halaman.
- Fetch kandidat manhwa dari Naver; halaman series menampilkan Source, bukan Uploaded by.
- Username/avatar bisa diklik ke profil publik.

### Perbaikan minor (Bahasa Indonesia)
- Admin Series titik tiga, Admin Chapters pilih series pakai search, Admin Users tanpa reset password dan tombol tinted.
- Strength + confirm password, wording upload baru, nama grup tanpa badge (hanya OFFICIAL), field dialogue lines dihapus.

## v1.2.1 — 2026-12-19

### Minor fixes
- Group forum admin actions (Pin, Tag, Close/Reopen, Delete) are now in a single three-dot menu per post, so titles get full width on mobile.

### Novel rich text editor
- Novel chapter upload, draft/ready queue editing, and admin chapter editing now use a rich text editor: bold, italic, underline, strikethrough, headings, quote, bullet/numbered lists, alignment, links, and chapter images (upload, paste, or drop), with paste cleanup, word/character/paragraph counts, and an Edit/Preview toggle.
- Chapter HTML is sanitized on the server against an allowlist (no script/iframe/event handlers/`javascript:` links; images only from this site's uploads or its configured storage CDN), and again when served and rendered. Existing plain-text chapters keep rendering and are converted to paragraphs when saved through the editor. Group-only publishing is unchanged.

### Performance (mobile)
- Server now gzip-compresses JS/CSS/HTML/JSON responses (main bundle ~848 KB raw -> ~228 KB on the wire) and sends cache headers: hashed build assets and uploaded blobs (UUID keys) are `immutable` for a year, `index.html` revalidates with an ETag (304), API JSON is `no-store`. Repeat visits on a phone no longer re-download the bundle, covers, or chapter pages.
- Client build cleans `client/dist` before building (stale hashed bundles no longer pile up: dist 16 MB -> 4.3 MB) and enables code splitting: ZIP extraction, page-image compression, and the 2FA QR encoder load as a separate ~7 KB chunk only when used. Build output now prints raw + gzip sizes.
- Dummy cover art resized 600x900 -> 400x600 and group banners 1200 -> 960 wide (covers 3.1 MB -> 1.3 MB); hero first slide is eager/high-priority, other images stay lazy with explicit dimensions; off-screen series cards use `content-visibility`.
- Bootstrap data is considered fresh for 30 s, so refocusing the app on a phone no longer refetches and re-parses the whole dataset; notification polling, hero rotation, and the reader clock pause while the tab is hidden.
- Removed the unused `recharts` dependency (admin charts are hand-rolled SVG; it was never in the bundle).

### Perbaikan minor (Bahasa Indonesia)
- Performa mobile: gzip + cache aset, code splitting, cover lebih kecil, polling berhenti saat tab tersembunyi.
- Opsi admin forum grup jadi menu titik tiga per post.
- Upload/edit chapter novel memakai rich text editor dengan sanitasi HTML di server; bab teks polos lama tetap tampil.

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

