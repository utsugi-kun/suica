# Suica Mobile API

API untuk app Android Suica. Kontrak sama di hosted dan self-host:
satu action `mobileApi` dengan `{op, token, payload}` (payload = JSON
string, maks 6.000.000 karakter supaya base64 gambar muat) membalas
`{ok, message, status, data}` (data = JSON string). Self-host juga
menyediakan REST tipis di atasnya; app memakai REST.

API key read-only lama (`sk-suica-…`, action `publicApi`, resource
series/search/seriesDetail/genres/stats) tidak berubah.

Semua payload user ringkas (`author`, `user`, `uploader`, `members[].user`,
`users[]`/`leaderboard[]` di extras, `me`) menyertakan badge terpasang
siap gambar di samping username:

```json
{"id":1,"publicId":"…","username":"alice","profileName":"Alice","role":"user",
 "bio":"…","hue":265,"avatarUrl":"…|null","bannerUrl":"…|null",
 "premium":false,"emailVerified":true,"reputation":120,
 "equippedBadges":["keyboard-warrior"],
 "badges":[{"id":"keyboard-warrior","name":"Keyboard Warrior","icon":"pencil",
   "color":"…","baseColor":"#f59e0b","tier":1,"tierName":"First Words","value":3}],
 "showNameBadges":true,"createdAt":"…"}
```

`badges` kosong bila user mematikan `showNameBadges`. Ikon/warna sudah
mengikuti tier; app tinggal memetakan nama ikon ke ikonnya sendiri.
`emailVerified` boolean selalu ada di semua payload user ringkas
(`me` login/register/Google, `author` komentar/review/moment/forum,
`user` profil/leaderboard/mention, `members[].user` grup, `uploader`
seri/chapter, `users[]`/`leaderboard[]`/`me` di extras/bootstrap web):
`true` hanya bila pref `emailVerified="1"` (verifikasi link email atau
login Google). Web menggambar ikon centang biru di samping nama dari
field yang sama (komentar/review/forum/DM/grup/profil/leaderboard/
header). Bootstrap web: komentar/post/DM/forum membawa `userId`, field
ini ada di `users[]`/`me` yang di-join client.

## Auth

- `POST /api/mobile/login` `{identifier, password, code?, deviceName?}`
  — identifier = username atau email. Balasan `data.token` format
  `smt_…`, hanya ditampilkan sekali; server menyimpan hash-nya saja.
  Token berlaku 90 hari, maks 10 device per akun, ada `lastUsedAt`.
  Salah password = 401 generik; rate limit 10 gagal / 15 menit per akun.
  Akun dengan TOTP 2FA: login tanpa `code` membalas 401
  `data.totpRequired=true`, kirim ulang dengan kode 6 digit.
  Akun banned = 403. `data.user` = bentuk user ringkas di atas +
  `email`, `premiumEnabled`, `theme`, `exp`.
- `POST /api/mobile/captcha` `{}` — minta challenge captcha buat
  register/forgot. Mode slider (default): `data={mode:"slider",id}`;
  app menampilkan slider geser, lalu kirim `captchaId` itu +
  `captchaHoneypot:""` (field tersembunyi, harus kosong) +
  `captchaHoldMs` (durasi geser/tahan, 350–30000) di payload
  register/forgot. Challenge sekali pakai, kedaluwarsa 5 menit,
  submit <800 ms sejak diterbitkan ditolak server. Rate limit
  60/10 menit/IP (sama web).
- `POST /api/mobile/register`
  `{username,profileName?,email,password,confirmPassword,captchaId,
  captchaHoneypot,captchaHoldMs,deviceName?}` — validasi, rate limit
  (10/jam/IP, dibagi web+app), `registrationOpen`, username unik, dan
  verifikasi captcha persis register web. Sukses: `data={token,device,
  user}` sama bentuk login (token `smt_…` hash saja, 90 hari, maks 10
  device); tidak ada sesi web yang dibuat. Bila verifikasi email
  wajib + Brevo terhubung, link verifikasi dikirim dan `message`
  menyertakan catatan verifikasinya. Akun pertama di instalasi kosong
  jadi admin, sama web.
- `POST /api/mobile/forgot`
  `{email,captchaId,captchaHoneypot,captchaHoldMs}` — persis forgot
  web: captcha, rate limit (3/jam per email+IP, 10/jam/IP),
  anti-enumerasi (jawaban sama ada/tidak ada akunnya), link reset
  sekali pakai 60 menit via Brevo. Email situs belum terhubung =
  error jujur, bukan pura-pura terkirim.
- **Login Google langsung** (OAuth Authorization Code + PKCE di server,
  tanpa Clerk; secret Google tidak pernah ada di APK). Aktif hanya bila
  admin menyalakan toggle + mengisi Client ID + Client Secret di
  Admin → Site settings → Security → Login Google. App tahu dari field
  `googleEnabled` di balasan `POST /api/mobile/captcha` (tombol
  "Lanjut dengan Google" hanya tampil bila `true`). Alur app:
  1. Buka browser sistem (expo-web-browser AuthSession) ke
     `GET {siteUrl}/api/auth/google/start?mode=app` — server redirect
     ke Google dengan `state` + `nonce` + PKCE S256 (hash saja yang
     disimpan, kedaluwarsa 10 menit).
  2. Google balik ke redirect URI terdaftar
     `{siteUrl}/api/auth/google/callback`; server menukar code di
     `oauth2.googleapis.com/token` dan memverifikasi `id_token`
     (signature JWKS Google, `iss`, `aud`=Client ID, `exp`, `nonce`,
     `email_verified` wajib true).
  3. Sukses: server redirect `suica://auth/google?code=<kode acak
     sekali pakai, hash disimpan, kedaluwarsa 5 menit>`; gagal:
     `suica://auth/google?error=<pesan Indonesia>`. Token device tidak
     pernah lewat deep link.
  4. `POST /api/mobile/google/exchange` `{code, deviceName?}` →
     `data={token,device,user}` persis login biasa (token `smt_…`
     hash saja, 90 hari). Kode sekali pakai, sukses atau gagal.
  5. Akun TOTP aktif: exchange membalas 401
     `data={totpRequired:true,pendingCode}` (belum ada token), lalu
     `POST /api/mobile/google/totp` `{pendingCode, totpCode,
     deviceName?}` → token device. Pending kedaluwarsa 5 menit, maks
     5 percobaan kode.
  Semantik akun (web + app sama): `google_sub` cocok → login (ban
  ditolak); email cocok akun yang emailnya sudah terverifikasi →
  tautkan + login; email cocok tapi belum terverifikasi → ditolak
  (masuk password + verifikasi dulu); user baru → akun dibuat dengan
  username unik dari nama/email, email langsung terverifikasi, tanpa
  password (bisa set password + lepas tautan Google di Pengaturan web;
  unlink hanya bila sudah punya password). Rate limit start/callback/
  exchange 20/10 menit/IP.
  Setup Google Cloud Console: APIs & Services → Credentials → OAuth
  consent screen (External) → Create OAuth client ID (Web application)
  → Authorized redirect URIs isi persis
  `{siteUrl}/api/auth/google/callback` (mis.
  `https://suica.web.id/api/auth/google/callback`), lalu salin Client
  ID + Client Secret ke Admin → Site settings → Security → Login
  Google dan nyalakan toggle-nya.
- Situs dengan Turnstile aktif (site+secret key terisi admin): app
  tidak bisa menjalankan Turnstile, jadi `captcha` membalas
  `data={mode:"turnstile",registerViaWeb:true}` dan
  `register`/`forgot` membalas 400 `data.registerViaWeb=true` —
  daftar/reset lewat web, lalu login di app. Secret Turnstile tidak
  pernah dikirim ke app.
- Semua endpoint lain: header `Authorization: Bearer smt_…`.
  Token invalid/kedaluwarsa/dicabut = 401. Endpoint baca (home, search,
  filters, series, chapter, comments, reviews, moments, composer,
  themes, profile, group) boleh guest tanpa token; semua endpoint
  tulis wajib token. `badges` dan `mentionSearch` wajib token.
- `POST /api/mobile/logout` mencabut token device ini.
- `GET /api/mobile/devices`, `POST /api/mobile/devices/revoke`
  `{deviceId}` — juga bisa dipanggil dengan token sesi web, dan UI-nya
  ada di web: Profile → Developers → Mobile app devices. Device =
  `{id,name,createdAt,expiresAt,lastUsedAt,current}`; hash/token
  `smt_` tidak pernah dikirim. Fase6 menambah
  `POST /api/mobile/devices/revoke-others` (lihat bawah).

## Endpoint baca

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/api/mobile/me` | User ringkas + email/theme/premiumEnabled + `links` linked accounts (fase7) |
| GET | `/api/mobile/home` | `latest`, `popular`, `continueReading` (+ `chapterNumber`), `catalog` (semua seri terlihat, maks 500), `homeLayout` (pref akun), `lists` (publik + milik, dengan `seriesIds`), `announcement, announcementOn, rulesText, guideText, footerText` (fase7, guest boleh; `site` tetap nama string) — untuk rail homepage app sama web mobile |
| GET | `/api/mobile/filters` | `{filters}` opsi explore (lihat search) |
| GET | `/api/mobile/search?…` | Explore lengkap (lihat bawah) |
| GET | `/api/mobile/search-entities?kind=list\|user\|group\|character&q=&limit=&cursor=` | Cari list/user/grup/karakter publik, guest boleh (lihat bawah) |
| GET | `/api/mobile/series?id=` | Detail seri lengkap (lihat bawah) |
| GET | `/api/mobile/series-extras?seriesId=` | Ekstra seri buat app native, guest boleh (lihat bawah) |
| GET | `/api/mobile/chapter?id=` | Reader lengkap (lihat bawah) |
| GET | `/api/mobile/comments?…` | Komentar satu scope (lihat bawah) |
| GET | `/api/mobile/reviews?seriesId=&sort=top\|newest\|oldest&limit=&offset=` | `{reviews,total,limit,offset,myRating,myReview,rating,ratingCount}` |
| GET | `/api/mobile/moments?seriesId=&chapterId=&scope=all\|mine&sort=newest\|top&limit=&offset=` | `{moments,total,limit,offset}` |
| GET | `/api/mobile/composer?groupId=` | Emoji + flag composer (lihat bawah) |
| GET | `/api/mobile/mention-search?query=` | Autocomplete @mention, maks 10 user ringkas (wajib login) |
| GET | `/api/mobile/themes` | 9 tema situs + tema akun saat ini |
| GET | `/api/mobile/badges` | Katalog badge + keadaan saya (wajib login) |
| GET | `/api/mobile/profile?userId=` atau `?username=` | Profil publik |
| GET | `/api/mobile/profile/stats?days=&utcOffsetMinutes=&activityLimit=` | Statistik baca + kalender + streak saya (API-3, wajib login; lihat bawah) |
| GET | `/api/mobile/my/comments?kind=&source=&sort=&limit=&offset=` | Komentar/review saya (wajib login) |
| GET | `/api/mobile/my/posts?kind=&sort=&limit=&offset=` | Post/thread/review saya per ember (wajib login) |
| GET | `/api/mobile/my/saved?sort=&limit=&offset=` | Tersimpan saya per ember (wajib login) |
| GET | `/api/mobile/my/liked-chapters?sort=&limit=&offset=` | Chapter disukai saya (wajib login) |
| GET | `/api/mobile/group?groupId=` | Detail grup + member/posting/rilis/emoji/invite |
| GET | `/api/mobile/chat/search?channel=&q=&cursor=&limit=` | Search pesan satu channel chat/DM/grup/wall (fase5; otorisasi persis baca chat, lihat bawah) |
| GET | `/api/mobile/profile/follows?userId=&kind=followers\|following&cursor=&limit=` | Daftar follower/following publik (fase5, guest boleh; lihat bawah) |
| GET | `/api/mobile/bookmarks?status=&limit=&offset=` | Bookmark saya + status + catatan + `total` (tanpa limit = semua) |
| GET | `/api/mobile/notifications?limit=&offset=` | Notifikasi saya + `unread,total` (wajib login; granular, ganti extras); tiap baris membawa `target` (lihat bawah) |
| POST | `/api/mobile/notifications/read` `{id?}` | Tandai dibaca (tanpa id = semua) |
| POST | `/api/mobile/notifications/delete` `{id}` | Hapus notifikasi |
| GET | `/api/mobile/recent-comments?limit=&offset=` | Komentar seri/chapter publik terbaru (guest boleh; 18+/hidden/early tersaring) |
| GET | `/api/mobile/community-feed?sort=newest\|hot&category=&cursor=&limit=` | Feed Komunitas terpadu (API-1, guest boleh; lihat bawah) |
| GET | `/api/mobile/unread` | Unread per saluran Forum/DM/Grup/Moments (wajib login; lihat bawah) |
| POST | `/api/mobile/unread/mark` `{channel}` | Tandai saluran dibuka (`forum\|dm\|group\|moments\|all`) |
| GET | `/api/mobile/leaderboard?limit=&offset=` | Peringkat user by reputasi total (guest boleh; lihat bawah) |
| POST | `/api/mobile/push/register` `{pushToken,platform}` | Daftarkan token FCM device (wajib login; token sama pindah akun; maks 10 device) |
| POST | `/api/mobile/push/unregister` `{pushToken}` | Cabut token FCM device ini |
| GET | `/api/mobile/push/status` | `{pushEnabled,devices,platforms,lastRegisteredAt}` — pushEnabled true hanya bila admin mengisi FCM di Admin; tanpa token mentah (fase6) |
| POST | `/api/mobile/push/test` | Test push ke device sendiri (fase6, lihat bawah) |
| GET | `/api/mobile/account/standing` | Standing akun sendiri (fase6, wajib login) |
| POST | `/api/mobile/bookmarks/import` `{bookmarks:[{seriesId,title,status,note}]}` | Impor bookmark JSON export app (merge, maks 500, tidak menghapus) |
| GET | `/api/mobile/progress` | Riwayat / lanjut membaca |
| GET | `/api/mobile/extras` | Bootstrap web terfilter (lihat bawah) |

Target notifikasi: tiap baris notifikasi (op `notifications`, bootstrap/extras
`notifications`) membawa `target` — deep link tujuan tap, `""` bila tidak ada
tujuan khusus (notifikasi lama, kategori akun/admin/moderasi). Format:
`suica://series/<id>`, `suica://chapter/<id>`, `suica://forum/<id>` (post forum
komunitas), `suica://dm/<userId>` (pengirim), `suica://group/<id>`,
`suica://profile/<username>`. Push FCM memakai nilai yang sama di `data.url`
(fallback `suica://notifications` bila `target` kosong).

Kartu seri (home/search/relations/similar/bookmarks/progress):

```json
{"id":1,"publicId":"…","title":"…","altTitles":["…"],"type":"Manga",
 "status":"Ongoing","demographic":"Shounen","contentRating":"Safe",
 "genres":["Action"],"tags":["School"],"synopsis":"…","author":"…",
 "artist":"…","year":2026,"rating":8.7,"ratingCount":12,"views":1234,
 "bookmarkCount":34,"follows":34,"chapterCount":56,"adult":false,
 "featured":false,"coverUrl":"…|null","bannerUrl":"…|null",
 "createdAt":"…","updatedAt":"…","latestChapterAt":"…|null",
 "bookmarkStatus":"Reading|null"}
```

`rating` = rata-rata asli baris rating (0 bila belum ada), sama web.
`latestChapterAt` = `createdAt` chapter **published** terbaru (scheduled
tidak ikut, sama urutan Updates For You web), `null` bila belum ada;
app fallback `updatedAt` di server lama.

### Search / explore

Parameter (array JSON di payload op, atau string koma di query REST):
`q`/`query`, `types`/`type` (koma = OR), `genres`/`genre` (include,
koma = AND semua harus cocok; demographic ikut cocok sebagai genre,
sama web), `excludeGenres`, `tags`/`tag` (koma = AND, sama web),
`excludeTags`, `statuses`/`status` (koma = OR),
`demographics`/`demographic`, `contentRatings`/`contentRating`,
`year`/`years` (tahun persis, koma = OR, mis. `year=2024,2025`),
`yearMin`, `yearMax`, `chapterMin`, `chapterMax`, `sort`, `timeframe`,
`limit` (default 60, di-cap 1–100), `cursor`, `offset`. Tidak ada
filter bahasa/bahasa chapter di web (tidak ada kolomnya), jadi tidak
ada di sini.

Paging: `cursor` = string opaque dari `nextCursor` balasan sebelumnya
(offset terenkode; jangan dirakit sendiri). Cursor menang atas
`offset`; tanpa cursor `offset` lama tetap jalan. Cursor rusak =
400. `nextCursor:null` = halaman terakhir.

`sort` menerima 18 nama web persis: `Most Popular`, `Trending Now`,
`Highest Rated`, `Most Followed`, `Most Viewed`, `Recently Updated`,
`Recently Added`, `Oldest Added`, `Title A–Z`, `Title Z–A`,
`Most Chapters`, `Fewest Chapters`, `Newest Year`, `Oldest Year`,
`Rating: Low to High`, `Views: Low to High`, `Follows: Low to High`,
`Random`; plus alias lama `popular|rating|updated|newest|title`.
Default `Recently Updated`.

Parameter `timeframe=day|week|month|all` (alias `hari|minggu|bulan|semua`,
default `all`; nilai lain = 400) mengubah urutan sort keluarga
Dilihat (`Most Viewed`/`Most Popular`/`Views: Low to High`/`popular`),
Rating (`Highest Rated`/`Rating: Low to High`/`rating`), dan Update
(`Recently Updated`/`updated`) ke jendela kalender UTC inklusif hari
ini (1/7/30 hari). Total/filter tidak berubah: seri tanpa aktivitas
periode tetap tampil di urutan bawah. Views periode dari tabel
`series_view_days` (mulai tercatat migrasi 0034 saat `claimView`
lulus, tanpa backfill historis), rating periode dari
`ratings.created_at` (rating lama NULL tidak ikut), update periode
dari chapter terbit + `series.updatedAt`. Tiap kartu membawa
`periodViews`, `periodRating` (null bila tidak ada rating periode),
`periodRatingCount`, `periodUpdatedAt` (untuk `all` = nilai total).
Balasan membawa `timeframe:{value,family,windowStart,recordedSince,
sufficientData}`; `sufficientData:false` = pencatatan belum menutupi
seluruh jendela (angka tetap apa adanya, bukan perkiraan) — UI
timeframe sebaiknya menunggu flag ini true untuk minggu/bulan.

Balasan `{series:[kartu], total, limit, offset, nextCursor, trending,
facets, genres, timeframe, filters}` dengan
`filters = {types, statuses, genres:[{name,count}], tags:[{name,count}],
demographics, contentRatings, sorts, yearMin, yearMax}` atas katalog
yang terlihat akun ini (genre/tag custom admin ikut walau count 0);
`genres` = alias `filters.genres`. Op `filters` mengembalikan
`{filters}` yang sama tanpa search.

`facets = {genres:[{name,count}], tags:[{name,count}],
statuses:[{name,count}], years:[{name:"2025",count}]}` dihitung atas
hasil terfilter saat ini sebelum paging (years urut tahun menurun,
sisanya count menurun). `trending` = maks 10 istilah genre/tag dari
seri yang terlihat akun ini, urut total views seri pembawanya (tie:
jumlah seri, lalu nama) — turunan data katalog nyata; tidak ada log
pencarian user, jadi bukan istilah yang paling sering dicari.

### Search entities

`GET /api/mobile/search-entities?kind=list|user|group|character&q=&limit=&cursor=`
(op `searchEntities`; guest boleh; `kind` juga menerima bentuk jamak
`lists|users|groups|characters`, nilai lain = 400). `q` opsional
(kosong = jelajah urut populer), maks 100 karakter, cocok substring
case-insensitive. `limit` default 20, di-cap 1–50; `cursor` opaque
sama seperti search (menang atas `offset`, rusak = 400).

Hanya publik: list `isPublic` saja (list privat sendiri pun tidak
ikut), user tidak banned dan **tanpa email**, grup (semua grup publik,
tidak ada kolom privat), karakter hanya dari seri yang terlihat akun
ini (hidden/18+ tersaring sama search seri).

Balasan `{kind, items, total, limit, offset, nextCursor}`. Urutan:
nama persis > awalan nama > mengandung, lalu populer (list:
likes/views, user: exp, grup: members+followers, karakter: jumlah
favorit), lalu nama+id. Tiap item cukup buat baris app:

```json
{"kind":"list|user|group|character","id":1,"publicId":"…|null",
 "name":"…","title":"…","subtitle":"…",
 "avatarUrl":"…|null","coverUrl":"…|null","iconUrl":"…|null"}
```

Tambahan per kind: list `{description,seriesCount,likes,views,userId,
ownerUsername}` (cover = seri terlihat pertama di list, subtitle
`"<n> series • @owner"`); user `{username,bio,hue,role}` (subtitle
`"@username"`); grup `{description,type,tag,verified,members,
followers,hue}` (subtitle `"<type> • <n> members"`); karakter
`{role,description,hue,seriesId,seriesTitle,favCount,imageUrl}`
(subtitle `"<role> • <judul seri>"`, tanpa `publicId`).

### Detail seri

`GET /api/mobile/series?id=` membalas:

```json
{"series":{…kartu, "aiAssistance":"", "externalSource":"",
   "synopsisAutoTranslate":true, "uploader":{user}|null,
   "followingUploader":false, "group":{grup}|null,
   "commentCount":0, "reviewCount":0},
 "chapters":[{"id":1,"publicId":"…","number":1,"title":"…","pages":12,
   "edition":"Standard","volume":null,"status":"published","views":0,
   "early":false,"scheduledAt":null,"locked":false,"likeCount":0,
   "likedByMe":false,"commentCount":0,"readByMe":false,
   "sourceType":"group|user|official|credit","sourceName":"",
   "groupId":1,"groupName":"…|null","sourceKey":"group:1",
   "sourceLabel":"…","uploaderId":2,"createdAt":"…"}],
 "characters":[{"id":1,"seriesId":1,"name":"…","role":"Main|Supporting",
   "description":"…","hue":200,"image":"…|null","imageUrl":"…|null",
   "favCount":0,"favByMe":false}],
 "sources":[{"key":"group:1|user:2|official|credit:nama","type":"group",
   "label":"…","groupId":1,"userId":null,"chapterCount":10,"coverage":80,
   "range":"Ch. 1–10","votes":3,"totalVotes":5,"voted":false}],
 "progress":{"chapterId":1,"progress":50,"updatedAt":"…"}|null,
 "bookmark":{"status":"Reading","note":"…","updatedAt":"…"}|null,
 "myRating":9|null,
 "myLists":[{"id":1,"name":"…","description":"…","isPublic":true,"contains":false}],
 "reviews":[komentar review teratas, maks 50], "myReview":{…}|null,
 "relations":[kartu author/artist sama, maks 4],
 "similar":[kartu genre mirip, maks 12],
 "featuredIn":[{"id":1,"name":"…","description":"…","isPublic":true,
   "userId":2,"likes":0,"views":0}],
 "moments":[moment teratas seri ini, maks 20],
 "commentsOpen":true, "commentMaxLength":2000}
```

### Series extras

`GET /api/mobile/series-extras?seriesId=<id>` (guest boleh; op hosted
`seriesExtras` payload `{seriesId}`; seri tidak terlihat = 404) membalas
persis:

```json
{"characters":[{"id":1,"name":"…","role":"Main|Supporting",
   "image":"…|null","imageUrl":"…|null","description":"…","seriesId":1,
   "hue":200,"favCount":0,"favByMe":false}],
 "moments":[{…bentuk moment di bawah, "author":{…,"emailVerified":true}}],
 "topReviews":[{…bentuk review di bawah, "author":{…,"emailVerified":true}}],
 "similar":[{…kartu seri}],
 "featuredIn":[{"id":1,"name":"…","description":"…","ownerName":"…",
   "ownerId":2,"owner":{user ringkas}|null,"itemCount":3,"isPublic":true,
   "likes":0,"views":0,"cover":"…|null"}]}
```

Sumber data existing semua: `characters` = tabel karakter seri
(`description` kolom baru migrasi `0035_character_description.sql`,
diisi pengelola seri di Edit Series web, maks 1.000 karakter, kosong
untuk baris lama — tidak dikarang); `moments` = moment seri ini
teratas (likes, maks 20, chapter early/18+ tersaring sama detail);
`topReviews` = review seri urut rating penulis tertinggi lalu likes
(maks 10, `authorRating` ikut); `similar` = seri terlihat lain skor
genre sama (×2) + type sama (×1), maks 12 kartu; `featuredIn` = hanya
list **publik** yang memuat seri (maks 12, urut likes/views),
`itemCount` = jumlah item list, `cover` = cover seri terlihat pertama
di list itu atau `null`.

Sinopsis dikirim apa adanya; terjemahan otomatis sinopsis di web itu
client-side (MyMemory/Google, pref `expSynopsisTranslate` di extras
`prefs`), jadi app melakukan hal yang sama — server tidak menyimpan
bahasa/terjemahan sinopsis. Chapter early tampil metadata
`early:true, locked:true` untuk free, isinya tidak pernah dikirim.

### Reader

`GET /api/mobile/chapter?id=` membalas `{chapter:{…}}`:

```json
{"id":1,"publicId":"…","seriesId":1,"seriesTitle":"…","seriesType":"Manga",
 "seriesCoverUrl":"…|null","number":1,"title":"…","edition":"Standard",
 "volume":null,"pages":12,"views":0,"content":"…","pageUrls":["…"],
 "text":"teks bersih novel","paragraphs":["…","…"],
 "likeCount":0,"likedByMe":false,"commentCount":0,"readByMe":false,
 "sourceType":"group","sourceName":"","groupId":1,"groupName":"…|null",
 "sourceKey":"group:1","sourceLabel":"…",
 "sources":[{"key":"group:1","type":"group","label":"…","groupId":1,
   "userId":null,"chapterCount":10,"coverage":80,"range":"Ch. 1–10",
   "votes":3,"totalVotes":5,"voted":false,"current":true,
   "hasCurrentNumber":true,"chapterId":1}],
 "uploaderId":2,"uploader":{user}|null,
 "prevChapterId":null,"nextChapterId":2,
 "chapters":[{"id":1,"number":1,"title":"…","edition":"Standard",
   "volume":null,"early":false,"locked":false,"sourceType":"group",
   "sourceName":"","groupId":1,"groupName":"…|null",
   "sourceKey":"group:1","sourceLabel":"…","uploaderId":2}],
 "offlineAvailable":false,"listenAvailable":false,"premiumEnabled":true,
 "createdAt":"…"}
```

`chapters` = daftar ringkas buat lompat chapter (termasuk early
terkunci). Ganti sumber translasi (fase3 reader-plus): `sources`
bentuknya sama `sources` detail seri, dihitung atas chapter
published/scheduled seri ini, plus `current` (sumber chapter ini),
`hasCurrentNumber` (sumber itu punya nomor chapter ini), dan
`chapterId` target switch — chapter nomor sama di sumber itu, atau
nomor terdekat bila tidak ada (cermin `switchSource` web; label
"no Ch. N yet" dari `hasCurrentNumber:false`). `sourceKey`/
`sourceLabel` ada di chapter ini, tiap `chapters[]`, dan tiap
chapter detail seri — key sama persis `sources[].key` dan
`sourceVote`, app tidak menebak label dari `groupId`/`sourceName`.
Vote sumber tetap act `sourceVote {seriesId,sourceKey}`.
`prevChapterId`/`nextChapterId` tetap tetangga urutan chapter
(published/scheduled); navigasi tetap-di-sumber dihitung app dari
`chapters[]` + `sourceKey` seperti web. `readByMe` = chapter ini
sudah selesai (≥90%) menurut server; tandai belum dibaca lewat
`POST /api/mobile/chapter/unmark` di bawah.
Novel: `content` (HTML tersanitasi atau teks lama),
`paragraphs` dan `text` bersih untuk TTS client-side app (web memakai
`speechSynthesis`; gate-nya act `listen`). Offline: tidak ada server
offline khusus — app memanggil act `offlineDownload` (gate Premium
persis web) yang membalas data chapter yang sama untuk disimpan lokal;
`offlineAvailable`/`listenAvailable` = Premium aktif dan akun Premium.
Bila fitur Premium dimatikan admin, offline/listen tetap tertutup
(sama web), sedangkan chapter early jadi terbuka untuk semua.

### Komentar & review

`GET /api/mobile/comments` dengan tepat satu scope: `seriesId`
(komentar+review seri), `chapterId`, `momentId`, `communityPostId`,
`groupPostId`, `groupId` (wall), atau `listId`. Tambahan: `kind`
(`all|comment|review`, default `all`), `sort`
(`newest|oldest|top`), `limit` (default 100), `offset`.
Balasan `{comments,total,limit,offset,commentsOpen,commentMaxLength}`.
Balasan berulir ikut dalam daftar yang sama lewat `parentId` (app
menyusun pohonnya); `replyCount` per komentar.

Bentuk komentar/review:

```json
{"id":1,"parentId":null,"kind":"comment|review|moment|…","body":"…",
 "seriesId":1,"chapterId":null,"momentId":null,"listId":null,
 "groupId":null,"groupPostId":null,"communityPostId":null,
 "imageUrl":"…|null",
 "poll":{"id":1,"ownerType":"comment","ownerId":1,"question":"…",
   "multiple":false,"endsAt":123,"options":[{"text":"A","votes":2}],
   "myVotes":[0],"totalVotes":2}|null,
 "likes":3,"likedByMe":false,"dislikedByMe":false,"replyCount":1,
 "authorRating":9|null,"hidden":false,"createdAt":"…",
 "author":{user ringkas},"mine":false}
```

`authorRating` hanya untuk review (rating bintang penulisnya, skala
1–10 sama web).

Tulis:

| Method | Path | Payload |
| --- | --- | --- |
| POST | `/api/mobile/comments` | `{seriesId?\|chapterId?\|momentId?\|listId?\|groupId?\|groupPostId?\|communityPostId?, parentId?, kind?, body, poll?, imageBase64?, imageMimeType?}` |
| POST | `/api/mobile/comments/delete` | `{commentId}` hanya sendiri (admin semua); balasan+poll+gambar ikut terhapus |
| POST | `/api/mobile/comments/like` / `dislike` | `{commentId}` toggle → `{commentId,liked,disliked,likes}` |
| POST | `/api/mobile/reviews` | `{seriesId, score?, body?, imageBase64?, imageMimeType?, poll?}` tulis/edit review saya + rating |
| POST | `/api/mobile/reviews/delete` | `{seriesId}` atau `{commentId}` hanya review sendiri (403 punya orang lain); rating bintang tetap, sama web |
| POST | `/api/mobile/comments/edit` | `{commentId, body}` edit komentar/review/wall/forum sendiri (403 punya orang lain) → `{comment}`; body saja, poll/gambar tidak berubah |
| POST | `/api/mobile/report` | `{targetType, targetId, reason?}` targetType `comment\|post\|series\|user\|communityPost\|groupPost\|moment` |
| POST | `/api/mobile/polls/vote` | `{pollId, optionIdx}` (alias `optionIndex`) |
| POST | `/api/mobile/gif/search` | `{query}` proxy GIPHY server → `{results:[…]}`; tanpa kunci admin = error jujur |
| POST | `/api/mobile/posts` | `{channel, body, parentId?, poll?, imageBase64?, imageMimeType?}` chat/DM/wall sendiri/grup, reply+mention+poll+GIF/gambar sama web → `{post}` |
| POST | `/api/mobile/posts/delete` / `react` / `like` | `{postId}` (+`emoji` untuk react) |
| POST | `/api/mobile/posts/pin` | `{postId}` pin chat, **admin saja** (handler web) |
| POST | `/api/mobile/community/pin` / `community/close` | `{postId}` pin/close forum komunitas, **admin saja** |
| POST | `/api/mobile/group-posts/pin` / `group-posts/close` | `{postId}` leader/administrator grup |
| POST | `/api/mobile/moments` (alias `moments/create`) | `{seriesId, chapterId?, pageIndex?, quote?, note?, spoiler?, imageBase64?, imageMimeType?}` → `{moment}` |
| POST | `/api/mobile/moments/delete` / `moments/like` | `{momentId}` |

`POST comments` mendelegasikan penuh ke logika `comment` web:
@mention divalidasi + notifikasi (nama tidak dikenal diabaikan, maks
10, blokir/visibilitas dihormati), poll
`{question,options[2..6],multiple?,endsInHours?:1|6|24|72|168}`,
gambar base64 JPG/PNG/WebP/GIF maks 2,5 MB (magic bytes dicek, gate
`commentImageAttachmentsEnabled`), GIF hanya markdown dari host
`*.giphy.com` (gambar markdown eksternal lain ditolak), balas
berulir mewarisi scope induk, `kind:"review"` hanya di scope seri.
Body boleh kosong bila ada poll/gambar valid. Rate limit 10/menit.
Balasan `{comment}` bentuk di atas. Edit komentar/review sendiri:
`POST comments/edit` atau act `commentEdit {id, body}` (body saja;
poll/gambar tidak berubah, mention baru di edit tidak dinotifikasi
ulang). Report: `POST report` / act `report`; `groupPost` dan
`moment` target baru (sebelumnya report post forum grup web salah
mengirim `post` = tabel chat, sudah diperbaiki; auto-hide ambang
report hanya untuk target berkolom `hidden` — comment/post/
communityPost/series — groupPost/moment tidak punya kolom itu, jadi
report-nya masuk antrean moderasi admin tanpa auto-hide, dan admin
bisa delete-content keduanya dari Moderation).

Audit web vs mobile (komentar/wall/post/review): semua permukaan web
— komentar seri/chapter/list/wall grup/forum grup/forum komunitas/
moment, review, chat/DM/wall (`posts`), thread forum grup +
komunitas, moment — punya create/reply (parentId), edit (komentar/
review; post/thread/moment memang tidak bisa diedit di web), hapus,
like/dislike/react/vote, report, pin/close (chat+forum komunitas
admin, forum grup leader/administrator), poll + vote, GIF GIPHY,
mention + autocomplete, gambar base64 — lewat op khusus di atas
dan/atau act whitelist di bawah, handler web yang sama persis.

### Moments

Bentuk moment:

```json
{"id":1,"seriesId":1,"seriesTitle":"…","seriesType":"Manga",
 "coverUrl":"…|null","chapterId":1,"chapterNumber":1,"note":"…",
 "quote":"","pageIndex":0,"spoiler":true,"imageUrl":"…|null",
 "likes":0,"likedByMe":false,"commentCount":0,"createdAt":"…",
 "author":{user ringkas},"mine":false}
```

Buat/like/hapus lewat op khusus `POST moments`,
`POST moments/like`, `POST moments/delete` (atau act web `moment`,
`likeMoment {id}`, `momentDelete {id}`; gambar maks 2,5 MB, kuota
saved-media sama web, hapus hanya sendiri/admin dan komentar moment
ikut terhapus). Komentar moment: `POST comments {momentId, body, …}` dan
`GET comments?momentId=`. Moment chapter early/seri 18+ tidak tampil
dan tidak bisa dikomentari akun yang tidak berhak.

### Composer, tema, badge, profil, grup

- `GET composer?groupId=` →
  `{siteEmojis:[{id,name,shortcode,url,animated}],
    groupEmojis:[{id,groupId,name,shortcode,url,mime,width,height,animated}],
    gifEnabled, commentsOpen, commentMaxLength,
    commentImageAttachmentsEnabled, pollDurationsHours:[1,6,24,72,168]}`.
  Emoji grup hanya dari grup yang kontennya terlihat user ini
  (semua grup terlihat bila `groupId` kosong). Shortcode `:name:`
  ditulis apa adanya di body, sama web. GIF: act
  `gifSearch {query}` mem-proxy GIPHY dari server (kunci admin tidak
  pernah ke app; tanpa kunci membalas error jujur) →
  `data.results:[{id,title,url,preview,width,height}]`; hasil dipilih
  lalu disisipkan sebagai markdown `![gif](url)` di body.
- `GET themes` → `{themes:[{name,dark,bg,surface,panel,text,textSoft,
  dim,border,accent,accent2,onAccent} ×9], current, defaultTheme}`.
  Nama: Classic, Midnight, Void, Graphite, Plum, Ash, Jade, Snowfall,
  Gingerbread. Ganti: act `pref {key:"theme", value:"Jade"}` (nama
  tidak dikenal ditolak; tersimpan di akun, sama dengan web).
- `GET badges` → `{catalog:[{id,cat,name,desc,icon,color,stat,unit,
  criteria,value,tierIdx,earned,tierName,steps:[{need,name}]}],
  equippedBadges, badges, showNameBadges, slotLimit, reputation,
  premium}`. Equip: act `pref {key:"equippedBadges",
  value:"id1,id2"}` (terkunci/kelebihan slot ditolak server; slot
  2 gratis / 5 Premium) dan `pref {key:"showNameBadges", value:"0|1"}`.
- `GET profile?userId=|username=&activityLimit=` → `{user,
  followerCount, followingCount, followingByMe, blockedByMe,
  groups:[{…grup, role}], lists:[…], moments:[…], activity:[…]}`
  (`activity` fase4, lihat API-3 di bawah; `activityLimit` default
  8 maks 50).
- `GET group?groupId=` → `{group:{id,publicId,name,description,type,
  tag,verified,link,translates,members,followers,hue,ownerId,iconUrl,
  bannerUrl,myRole,member,following,createdAt}, canSeeContent,
  members:[{user,role,joinedAt}],
  posts:[{id,publicId,groupId,category,title,body,tag,pinned,closed,
    likes,views,commentCount,poll,createdAt,author,mine}],
  releases:[{id,seriesId,seriesTitle,number,title,early,createdAt}],
  emojis:[…], invites:[{id,groupId,fromUserId,toUserId,role,status,
    createdAt}]}`. Grup uploader/scanlator: konten (post/rilis/emoji)
  hanya untuk member; `invites` hanya yang relevan buat user ini
  (manager grup melihat semua pending grup itu).

### Feed Komunitas, unread per saluran, leaderboard (API-1)

`GET community-feed?sort=newest|hot&category=&cursor=&limit=` (guest
boleh; limit default 20 maks 50; sort/category/cursor tidak dikenal =
400). `newest` = Terbaru, `hot` = Ramai (rumus hot web: skor*3 +
komentar*2 + views*0.1 + bonus following 6, dibagi umur jam^1.2);
pin selalu di atas. Visibilitas persis web (hidden, penulis banned,
post 18+ hanya akun forum-18+, penulis diblokir tersaring). Balasan
`{items,sort,category,limit,total,nextCursor,hasMore,categories}`;
cursor opaque buat halaman berikutnya (cursor `hot` best-effort
karena skor berubah seiring waktu). Item:
`{id,publicId,category,title,preview,tags,adult,pinned,closed,
imageUrl,likes,dislikes,score,myVote,savedByMe,views,commentCount,
poll,series:{id,publicId,title,type,coverUrl}|null,createdAt,
updatedAt,author,mine}`. `series` hanya terisi bila tag post sama
persis dengan judul/alt-title seri yang terlihat (post forum tidak
punya kolom seriesId; tidak ada tebakan lain).

`GET unread` (wajib login; guest 401) →
`{forum,dm,group,moments,total,notificationsUnread,seenAt}`.
Semantik: jumlah item orang lain yang terlihat akun ini dan dibuat
setelah penanda terakhir saluran itu dibuka. Penanda disimpan server
per akun (pref `commSeenAt`) dan diisi `POST unread/mark
{channel:"forum"|"dm"|"group"|"moments"|"all"}` saat app membuka
saluran; balasan `unread/mark` = bentuk `unread` terbaru. Belum
pernah dibuka = penanda kosong, semua riwayat terhitung (sama badge
web). `forum` = thread forum komunitas terlihat; `dm` = pesan DM
masuk (channel `dm:<id>:<id>`); `group` = chat grup + thread forum
grup dari grup yang diikuti/dimiliki; `moments` = moment orang lain
yang seri+chapternya terbaca. Ini bukan jumlah notifikasi —
`notificationsUnread` dikirim terpisah.

`GET leaderboard?limit=&offset=` (guest boleh; limit default 50 maks
100) → `{enabled,total,limit,offset,deltaAvailable:false,myRank,
users:[{rank,reputation,periodDelta:null,comments,chaptersRead,
user}]}` urut reputasi total desc (seri: username asc). `myRank`
null untuk guest. Delta periode tidak dikirim (`periodDelta:null`)
karena data like/aktivitas lama tidak punya timestamp yang cukup
buat delta jujur. Admin mematikan leaderboard → `enabled:false`,
`users:[]`.

Rate limit op API-1: 120/menit per akun (guest: per IP).


### Aktivitas & statistik profil, my, saved, liked (API-3 fase4)

Semua op di bagian ini wajib login (guest 401) kecuali `activity`
di payload `profile` (publik). Rate limit 120/menit per akun.
Visibilitas cermin bootstrap web: konten scope hidden (kecuali
milik sendiri/admin), seri 18+ tanpa opt-in, seri hidden/belum
approved, chapter draft/early Premium yang tidak terbaca, grup
uploader/scanlator invite-only, list privat orang lain, thread
forum 18+/hidden, penulis banned, dan DM orang lain tidak pernah
keluar lewat op ini. Angka statistik cermin halaman Statistics
web (sumber data sama), tapi server query baris akun sendiri
langsung — tanpa jendela bootstrap web (600 komentar/400 post
global terbaru), jadi akun lama bisa melihat total lebih besar
dari web bila aktivitasnya di luar jendela itu.

`GET profile/stats?days=364&utcOffsetMinutes=420&activityLimit=8`
(op `profileStats`) — hanya akun sendiri, tidak ada parameter
userId (dikirim pun diabaikan). `days` 7–364 (default 364, sama
heatmap web), `utcOffsetMinutes` integer −720..840 (default 420
WIB; app kirim offset zona perangkat) buat bucket tanggal
kalender/streak/pola, di luar rentang = 400. Balasan:

```json
{"userId":1,"utcOffsetMinutes":420,"days":364,
 "summary":{"seriesRead":2,"chaptersRead":3,"chaptersFinished":4,
  "bookmarks":2,"comments":4,"posts":2,"daysActive":5,"reviews":1,
  "ratingsGiven":2,"averageRating":9.0,"lists":2},
 "streak":{"current":3,"longest":3,"badgeStreak":3,"todayRead":true,
  "lastReadDate":"2027-01-01","activeReadDays":4},
 "calendar":[{"date":"2026-01-02","total":0,"reading":0,"comments":0,
   "posts":0,"bookmarks":0,"lists":0}],
 "readingChart":{"days7":[{"date":"…","count":0}],
  "days30":[{"date":"…","count":0}],
  "months12":[{"month":"2026-02","count":0}]},
 "types":[{"type":"Manga","count":1,"percent":50}],
 "statuses":[{"status":"Reading","count":1,"percent":50}],
 "genres":[{"name":"Action","count":1,"percent":33}],
 "standoutTags":[{"tag":"TagA","count":2,"youPercent":100.0,
   "everyonePercent":12.5,"multiplier":8.0}],
 "reading":{"comics":1,"novels":1,"novelChapters":1,
  "seriesFinished":1,"readMinutes":12},
 "patterns":{"mostActiveDay":5,"peakHour":20,"activeDaysPastYear":5,
  "calendarActiveDays":5,"chaptersPerActiveDay":0.6,
  "averageRating":9.0},
 "recentActivity":[{"kind":"read","label":"Read","title":"…",
   "sub":"Chapter 1","createdAt":"…","seriesId":1,"chapterId":2,
   "listId":null,"groupId":null,"groupPostId":null,
   "communityPostId":null,"threadId":null,"momentId":null}]}
```

Definisi persis web: `seriesRead` = seri unik di history terlihat;
`chaptersRead` = max(history terlihat, chapter selesai yang masih
terbaca) — padanan server KPI web `max(localStorage, history)`;
`chaptersFinished` = semua baris `chapter_reads` (sama stat badge
`chaptersRead`); `comments`/`posts` = komentar sendiri terlihat /
chat post sendiri tanpa DM+wall terlihat; `daysActive` = hari unik
history+komentar+post+bookmark; `averageRating` null bila belum
ada rating terlihat. `types` urut Manga/Manhwa/Manhua/Novel,
`statuses` urut status baca web, hanya yang count>0; `genres`
dari bookmark terlihat urut count desc; `standoutTags` top 6 tag
bookmark vs katalog seri terlihat (`multiplier` null bila
everyone 0). `reading.readMinutes = chaptersRead × 4` (rumus web).
`patterns.mostActiveDay` 0=Minggu..6=Sabtu di zona offset (null
bila belum ada aktivitas), `peakHour` 0–23 zona offset,
`activeDaysPastYear` selalu jendela 364 hari walau `days` lebih
kecil, `calendarActiveDays` dalam jendela `days` yang diminta.

Streak dari `chapter_reads` (chapter selesai progress ≥90, sumber
badge Daily Streak web): `current` = rentetan hari berurutan
berakhir hari ini, atau kemarin bila hari ini belum baca (0 bila
keduanya kosong), `longest` terpanjang, keduanya di zona
`utcOffsetMinutes`; `badgeStreak` = rentetan terpanjang hari UTC
persis stat badge web buat paritas. `calendar` ascending `days`
hari terakhir termasuk hari ini, semua hari dikirim (termasuk 0):
`reading` = baris history hari itu, `comments`, `posts` (tanpa
DM/wall), `bookmarks`, `lists` = list sendiri dibuat hari itu;
`total = reading+comments+posts+bookmarks` (lists tidak ikut
total, sama tab All heatmap web). `readingChart` = history per
7/30 hari dan 12 bulan terakhir (zona offset). `recentActivity`
= baca/komentar/review/bookmark sendiri terbaru (cermin Overview
web), `activityLimit` default 8 maks 50, kind
`read|comment|review|bookmark`, label Inggris web
(`Read|Commented|Reviewed|Bookmarked`) — app memetakan kind ke
bahasa UI.

`activity` di `GET profile` (guest boleh): aktivitas publik target
dari server, menggantikan susunan app dari extras. Item bentuk
sama `recentActivity` di atas; kind
`moment|list|comment|review|thread|groupPost|post`, label Inggris
(`Moment in`, `Created list`, `Commented on`, `Reviewed`,
`Started a thread`, `Posted in a group`, `Posted on a wall`,
`Posted`), `title` = judul seri/nama list/judul thread/preview
post, `sub` = preview isi/kategori/nama grup/`N series`, id tujuan
tap terisi seperlunya (`threadId` = `communityPostId`). Urut
terbaru dulu, `activityLimit` default 8 maks 50. Hanya yang
terlihat viewer ini: moment/list publik (list privat hanya bila
target = viewer), komentar/review scope terlihat, thread forum
terlihat, post grup terlihat, chat wall/grup/publik. DM, riwayat
baca, dan bookmark target tidak pernah ikut, termasuk profil
sendiri.

`GET my/comments?kind=all|comment|review|reply&source=all|series|chapters|lists|groups|community|moments&sort=newest|oldest|top&limit=&offset=`
(op `myComments`, limit default 50 maks 100; kind/source/sort tak
dikenal = 400) → `{comments,total,limit,offset,kind,source,sort,
stats:{total,score,reviews,repliesReceived}}`. `stats` atas semua
komentar sendiri terlihat sebelum filter: `score` = jumlah skor
net, `repliesReceived` = balasan terlihat ke komentar saya
(termasuk balasan sendiri, sama hitungan web). Item = bentuk
komentar kaya op `comments` + `savedByMe` +
`context:{type,seriesId,seriesTitle,coverUrl,chapterId,
chapterNumber,listId,listName,groupId,groupName,groupPostId,
communityPostId,momentId}` (`type` =
`moment|chapter|series|list|groupPost|communityPost|group|community`,
field tak relevan null).

`GET my/posts?kind=all|posts|threads|groupPosts|reviews&sort=newest|oldest|best|worst&limit=&offset=`
(op `myPosts`) → `{posts,threads,groupPosts,reviews,
totals:{posts,threads,groupPosts,reviews,total},limit,offset,
kind,sort}`. Ember `posts`+`reviews` = My posts web persis (chat
post tanpa DM/wall + review); `threads` (forum komunitas) dan
`groupPosts` ember tambahan app. `limit`/`offset` berlaku per
ember. Item post chat: `{id,channel,body,parentId,hidden,imageUrl,
likes,score,myVote,savedByMe,pinned,reactions,poll,createdAt,
author,mine}`; thread: bentuk item `community-feed` + `body`
(rich text disaring sama bootstrap) + `hidden`; post grup:
`{id,publicId,groupId,groupName,category,title,body,tag,pinned,
closed,likes,score,myVote,savedByMe,views,commentCount,poll,
createdAt,author,mine}`; review = item `my/comments`. Post/thread
hidden milik sendiri ikut dengan `hidden:true`.

`GET my/saved?sort=recent|oldest|top&limit=&offset=` (op `saved`;
`newest` = alias `recent`) → `{threads,groupPosts,comments,posts,
lists,passages,totals:{threads,groupPosts,comments,posts,lists,
passages,total},limit,offset,sort}`, limit/offset per ember.
Sumber pref sama web: `savedCommunityPosts`, `savedGroupPosts`,
`savedComments`, `savedPosts` (chat post; DM hanya bila akun ini
pesertanya), `savedLists`; `passages` = moment sendiri terlihat
dengan quote atau note >24 karakter (tab Passages web), bentuk
item `moments`. Item lain bentuk sama `my/posts`/`my/comments`;
list: `{id,publicId,name,description,isPublic,userId,likes,score,
myVote,savedByMe,saves,views,seriesIds,itemCount,createdAt,author,
mine}` (`seriesIds` hanya seri terlihat viewer). Unsave lewat act
yang sudah ada (`communityPostSave`, `groupPostSave`, `saveList`,
pref `savedComments`/`savedPosts`).

`GET my/liked-chapters?sort=recent|oldest&limit=&offset=` (op
`likedChapters`) → `{items:[{chapterId,likedByMe:true,likeCount,
chapter:{id,seriesId,number,title,edition,volume,pages,views,
createdAt},series:{…kartu seri}}],total,limit,offset,sort}`.
Hanya chapter yang terbaca akun ini (seri hidden/18+ tanpa opt-in
dan chapter early Premium untuk free tersaring). Tabel like tidak
punya timestamp: `recent` = urutan id baris like desc (terakhir
disukai dulu), `oldest` asc — beda urutan web (nomor chapter).
Unlike lewat act `likeChapter {id}` yang sudah ada.

Server lama tanpa fase4 membalas error op tak dikenal / `activity`
absen di profile — app fallback menyembunyikan layar
statistik/my/saved/liked dan menyusun activity profil seperti
sebelumnya.

### Grup kelola + komunitas dalam (fase5)

Audit web: buat grup Friends, invite/accept/kick/role, ping, emoji
grup upload/delete, art icon/banner, pin chat, reaksi chat sudah ada
sebagai act web dan sudah whitelist mobile (lihat Act whitelist) —
fase5 hanya melengkapi yang belum: edit metadata grup, edit post
forum, mute/search chat, DM requests, daftar follower/following.
Tidak ada migrasi skema: mute + DM request memakai pref web yang
sudah ada (`commMutedRooms`, `dmAccepted`), jadi web+app sinkron.

Act baru (whitelist mobile, payload web persis, balasan
`{ok,message,data}`):

- `groupUpdate {groupId,name?,description?,tag?,link?,translates?}`
  — leader/administrator grup atau admin situs (rank sama
  `groupArtUpload`; member biasa ditolak). Field parsial: hanya yang
  dikirim diubah. `name` trim maks 80 wajib non-kosong bila dikirim,
  `description` maks 300, `tag` maks 24, `translates` maks 1000,
  `link` kosong atau URL `https://` penuh (lainnya ditolak, sama
  `createGroup`). Type/verified/owner/members tidak bisa diubah.
  Data: `{group:{id,name,description,tag,link,translates,type}}`.
  (Admin dashboard tetap memakai adminAction `groupUpdate`
  `{id,name,description,link}` admin saja — handler terpisah.)
- `communityPostEdit {id,title?,body?,category?,tags?}` — penulis
  atau admin situs. Validasi sama `communityPost`: judul min 3 maks
  140, kategori whitelist (tidak dikenal → `General`), body rich-text
  disanitasi allowlist yang sama (teks polos maks 8000), `tags`
  dibersihkan maks 3. Field parsial; `adult`/`hidden`/pin/closed/
  poll/gambar tidak disentuh (adult tidak bisa dinaikkan lewat
  edit). Body hasil akhir kosong ditolak kecuali post sudah punya
  gambar/poll. Data: `{post:{id,title,body,category,tags,adult}}`.
- `groupPostEdit {id,title?,body?,category?,tag?}` — penulis,
  leader/administrator grup, atau admin situs (sama
  `groupPostDelete`). Validasi sama `groupPost`: judul wajib maks
  140, kategori whitelist (tidak dikenal → `Discussion`), body maks
  4000 + cek gambar markdown, `tag` maks 24. Data:
  `{post:{id,groupId,title,body,category,tag}}`.
- `chatMute {channel,muted}` — mute per akun/channel, persisten di
  pref `commMutedRooms` (sama toggle mute web). Channel boleh: room
  komunitas (`general`, …), `group:<id>` yang kontennya terlihat
  akun ini, `dm:<id>:<id>` percakapan sendiri; wall/unknown/DM orang
  lain ditolak. `muted` boolean (`true/false`, `1/0` diterima).
  Data: `{channel,muted,mutedChannels:[…]}`. Payload `extras` juga
  membawa `mutedChannels[]` dan `prefs.commMutedRooms`.
- `dmRequestRespond {userId,accept}` — semantik DM requests web:
  request = DM masuk dari user yang username-nya belum ada di pref
  `dmAccepted` dan tidak diblokir (tidak peduli sudah dibalas atau
  belum; folder Chats web juga menampilkan yang sudah dibalas).
  `accept:true` menambah username pengirim ke `dmAccepted`
  (persisten, sinkron web). `accept:false` = tombol Decline web,
  yaitu **Block** pengirim (memutus follow dua arah) — tidak ada
  folder declined terpisah. Hanya untuk request yang benar ada;
  sesudah accept/decline, respond ulang ditolak. Data:
  `{userId,accepted,blocked}`. Catatan: `dmAccepted` menyimpan
  username (persis web), jadi ganti username pengirim membuat
  request-nya muncul lagi.

`extras` menambah `dmRequests:[{userId,username,profileName,
avatarUrl,hue,verified,emailVerified,badges,channel,messageCount,
lastMessage:{id,body,imageUrl,createdAt},preview,lastAt}]` urut
pesan masuk terakhir dulu (turunan dari `posts` bootstrap terfilter
+ `dmAccepted`/`blocked`; jendela bootstrap 400 post global sama
web). Balas/accept lewat `dmRequestRespond` atau kirim DM biasa.

`GET chat/search?channel=&q=&cursor=&limit=` (op `chatSearch`;
limit default 50 maks 100, cursor opaque offset, cursor rusak 400,
rate 120/menit) → `{channel,q,items,total,limit,offset,muted,
nextCursor}`. Item = payload chat yang sama seperti `my/posts`
ember posts (`{id,channel,body,parentId,hidden,imageUrl,likes,
score,myVote,savedByMe,pinned,reactions,poll,createdAt,author,
mine}`; `reactions` = map emoji→[userId] whitelist 8 emoji
`postReact`, `pinned` dari `postPin` admin saja — otorisasi pin/
reaksi tidak berubah). Cocok substring case-insensitive di body +
nama penulis (sama search web); `q` kosong = riwayat channel
terbaru dulu (paging chat). Otorisasi persis baca chat bootstrap:
DM hanya peserta (guest 401, bukan peserta 403), grup
uploader/scanlator invite-only hanya member (403), grup Friends +
room komunitas + `wall:<username>` publik (guest boleh), channel
tidak dikenal 400. Pesan hidden hanya penulis/admin, penulis banned
dan relasi block dua arah dengan viewer tersaring. `muted` = channel
ini ada di `mutedChannels` akun ini (guest selalu false).

`GET profile/follows?userId=|username=&kind=followers|following&
cursor=&limit=` (op `profileFollows`; guest boleh, limit default 50
maks 100, kind tidak dikenal 400, target tidak ada/banned 404, rate
120/menit) → `{userId,kind,items,total,limit,offset,nextCursor}`,
urut follow terbaru dulu. Item ringkas `{id,publicId,username,
profileName,avatarUrl,hue,verified,emailVerified,badges,
reputation,followingByMe,followedAt}` — tanpa email. Privasi: user
banned dan relasi block dua arah dengan viewer tersaring dari item
**dan** `total` (jadi `total` bisa lebih kecil dari
`followerCount`/`followingCount` profil yang menghitung semua
baris); viewer yang memblokir/diblokir target menerima daftar
kosong `total:0`. Tidak ada konten 18+ di daftar ini, jadi tanpa
gate adult. `followingByMe` false untuk guest dan diri sendiri.

Custom emoji kelola sudah lengkap sebelum fase5: `groupEmojiUpload
{groupId,name,mimeType,dataBase64}` / `groupEmojiDelete {id}`
(leader grup/admin saja, validasi ukuran/dimensi/magic-bytes web),
daftar emoji dari `group` op `emojis[]` + `composer`
`groupEmojis[]`/`siteEmojis[]`. Emoji situs tetap admin web-only.

Server lama tanpa fase5 membalas error op/act tak dikenal dan
`mutedChannels`/`dmRequests` absen di extras — app fallback
menyembunyikan edit/mute/search/request/follows, atau menurunkan
mute/request dari `prefs.commMutedRooms`/`prefs.dmAccepted` +
`posts`/`blocked` extras seperti web.

### Akun: recovery, standing, device, push (fase6)

Audit dulu: `forgot` mobile, `devices`/`revokeDevice`,
`pushRegister`/`pushUnregister`/`pushStatus`, FCM HTTP v1 (service
account admin, masked), admin `pushTest` web, dan
`revokeCredentials` (reset/ganti password/TOTP/Google-unlink/ban
mencabut sesi web + token mobile + token push + API key) **sudah
ada** — fase6 hanya melengkapi yang belum. Tidak ada migrasi skema.

Redeem token link email di app (tanpa login; token diambil app dari
deep link `/reset-password?token=…` / `/verify-email?token=…` yang
dikirim `forgot`/`verifyResend`, atau ditempel user):

- `POST /api/mobile/reset-password` (op `resetPassword`)
  `{token,password,confirmPassword,deviceName?}` — semantik persis
  `auth resetLink` web: aturan password sama, bucket rate limit
  yang sama (`resetLink:<ip>`, 20 gagal/15 menit), token hash saja
  di server, dibakar sekali pakai (termasuk saat kedaluwarsa),
  pesan generik yang sama untuk token salah/kedaluwarsa/akun
  banned (anti-enumerasi), `passwordPreVerify` dibersihkan, dan
  **semua kredensial lama dicabut** (sesi web, device `smt_` lain,
  token push, API key). Bedanya dari web: balasan
  `data={token,device,user}` token device `smt_` baru (bukan sesi
  web), jadi app langsung masuk. Password lemah/tidak cocok
  ditolak **sebelum** token dibakar.
- `POST /api/mobile/verify-email` (op `verifyEmail`) `{token}` —
  persis `auth verifyLink` web (bucket `verifyLink:<ip>` sama,
  bakar token, transisi pertama menandai `passwordPreVerify` untuk
  akun berpassword, +20 EXP sekali). Balasan
  `{emailVerified:true,alreadyVerified}`; tidak menerbitkan
  sesi/token baru.
- `POST /api/mobile/verify/resend` (op `verifyResend`, wajib
  login) — kirim ulang link verifikasi ke email akun sendiri.
  Delegasi act `verifySend` web persis: rate limit 5/jam per
  akun+IP, link sekali pakai 60 menit, email situs belum terhubung
  = 400 jujur `data={sent:false,emailVerified:false,email,
  emailConfigured:false}` (link tidak pernah ditampilkan di
  balasan/notifikasi). Sukses `{sent:true,emailVerified:false,
  email,emailConfigured:true}`. Sudah terverifikasi = no-op ok
  `{sent:false,emailVerified:true,…}` tanpa mengirim/membakar
  token (tombol web pun hanya tampil saat belum terverifikasi).
  Act whitelist `verifySend` lama tetap jalan.

- `GET /api/mobile/account/standing` (op `accountStanding`,
  wajib login, guest 401) → `{status:"good"|"restricted",
  banned:false, warnings:[], restrictions:[{code,message}], role,
  premium, trustedUploader, email, emailVerified,
  emailVerificationRequired, emailConfigured, hasPassword,
  googleLinked, totpEnabled, devices, webSessions,
  push:{pushEnabled,devices}}`. Web **tidak punya** sistem
  warning/strike, jadi `warnings` selalu kosong dan standing
  diturunkan dari field nyata saja — satu-satunya restriction saat
  ini `email-unverified` (verifikasi wajib + email terhubung +
  belum terverifikasi + bukan admin; posting/grup/request/upload
  terkunci persis gate web). Akun banned tidak bisa memanggil op
  ini (auth 403 dan kredensialnya dicabut saat ban), jadi
  `banned` selalu `false` di balasan yang sukses; app menampilkan
  pesan ban dari balasan login/auth 403.

- `POST /api/mobile/devices/revoke-others` (op
  `revokeOtherDevices`, wajib login) → `{revoked,devices}`.
  Device `smt_` yang sedang dipakai dipertahankan, device lain
  dicabut (tokennya langsung 401). Dipanggil dengan token sesi web
  = semua device mobile dicabut. Token push tidak terikat
  `deviceId`, jadi tidak disentuh di sini (`push/unregister` /
  `logout` yang mengurusnya; reset/ganti password mencabut semua
  token push lewat `revokeCredentials`).

- Push FCM nyata (sudah ada, diringkas): admin menyalakan toggle +
  Project ID + service account JSON di Admin → Email & payment →
  Push FCM (masked, tidak pernah keluar ke client/app); server
  mengirim HTTP v1 `projects/<id>/messages:send` dengan OAuth2 JWT
  RS256 dari service account, `data.url` = target notifikasi,
  channel `suica-default`, token `UNREGISTERED` dibersihkan.
  Tanpa konfigurasi itu push no-op jujur dan notifikasi in-app
  tetap jalan. Fase6 menambah untuk user login:
  - `GET /api/mobile/push/status` diperkaya aditif:
    `{pushEnabled,devices,platforms:{android:n,…},
    lastRegisteredAt}` — tanpa token mentah.
  - `POST /api/mobile/push/test` (op `pushTest`) — test push ke
    device sendiri, rate limit 5/jam per akun. Belum terhubung =
    400 `{pushEnabled:false,devices,sent:0,failed:0}`; terhubung
    tapi belum ada device terdaftar = 400; terkirim =
    `{pushEnabled:true,devices,sent,failed}`; semua gagal = 502
    dengan hitungan yang sama. Admin `pushTest` web tidak berubah.

Gap Firebase yang tersisa ada di sisi Aditya/app, bukan server:
project Firebase + `google-services.json` di app Android (package
yang sama) dan service account JSON + Project ID yang sama di
Admin (jangan lewat chat). Sampai itu terisi `pushEnabled:false`
dan `push/test` membalas jujur belum terhubung.

Server lama tanpa fase6 membalas error op tak dikenal untuk
op-op di atas dan `push/status` tanpa `platforms`/
`lastRegisteredAt` — app fallback menyembunyikan permukaan baru
atau memakai alur web (link reset/verifikasi dibuka di browser,
`verifySend` lewat act whitelist, revoke per device).

### Extras

`GET /api/mobile/extras` (wajib login) = bootstrap web terfilter
visibilitas user ini, tanpa katalog seri/isi chapter:
`me` (termasuk `links`), `site` (termasuk `themes`, `giphyEnabled`, `premiumEnabled`, `announcement/announcementOn/rulesText/guideText/footerText`),
`users` (dengan `badges`/`reputation`), `userFollows, notifications,
groups, groupMembers, groupIds, groupFollowIds, followingUserIds,
lists, listItems, communityPosts, allMoments, moments, posts`
(chat/DM), `comments, polls, groupPosts, groupEmojis, siteEmojis,
characters, sourceVotes, groupInvites, uploaderApplications,
favCharIds, likedChapterIds, uploadGroupIds, prefs, ratings, blocked,
genres, themes, currentTheme, seriesRequests, canUpload, leaderboard,
mutedChannels, dmRequests` (fase5, lihat di atas).

## Endpoint tulis lain

| Method | Path | Payload |
| --- | --- | --- |
| POST | `/api/mobile/bookmark` | `{seriesId, status}` Reading/Plan to Read/Completed/On Hold/Dropped/Favorite; `""` = hapus (catatan dipertahankan saat ganti status) |
| POST | `/api/mobile/progress` | `{seriesId, chapterId, progress}` 0–100; ≥90 menandai chapter selesai |
| POST | `/api/mobile/chapter/unmark` | `{chapterId}` tandai belum dibaca (op `chapterUnmark`, lihat bawah) |
| POST | `/api/mobile/act` | `{kind, payload}` delegasi whitelist ke logika act web |
| GET | `/api/mobile/upload/info` | Info upload group-only (lihat Upload) |
| POST | `/api/mobile/upload/series` | Buat seri (Uploader+ grup) |
| POST | `/api/mobile/upload/page` | Upload 1 halaman chapter baru |
| POST | `/api/mobile/upload/chapter` | Tambah chapter gambar/novel |
| POST | `/api/mobile/upload/chapter/update` | Edit chapter antrean |
| POST | `/api/mobile/upload/publish-ready` | Publish semua chapter Ready |
| POST | `/api/mobile/upload/chapter/delete` | Hapus chapter antrean |
| POST | `/api/mobile/upload/series/update` | Edit seri sendiri/grup (fase7) |
| POST | `/api/mobile/upload/series/art` | Ganti/hapus cover/banner seri (fase7) |
| POST | `/api/mobile/upload/character` | Tambah/edit karakter seri (fase7) |
| POST | `/api/mobile/upload/character/delete` | Hapus karakter seri (fase7) |

Unmark chapter (fase3 reader-plus): di web tanda baca manual selama
ini cuma `localStorage` (`suica-read-chapters`), tidak ada act
server; padanan servernya act web baru `unmarkChapter {chapterId}`
dan op mobile `chapterUnmark {chapterId}` yang mendelegasikannya
(REST `POST /api/mobile/chapter/unmark`, wajib login, guest 401,
`chapterId` tidak valid 400) → `{chapterId, readByMe:false}`.
Efeknya menghapus baris selesai (`chapter_reads`, dari progress
≥90) dan baris progress/history chapter itu, **hanya milik akun
sendiri**; history seri yang menunjuk chapter lain tidak berubah,
like/bookmark/EXP tidak disentuh (poin uploader dan badge
`chaptersRead` turunan `chapter_reads` ikut turun). Tanpa gate
visibilitas — baris sendiri selalu boleh dihapus, jadi seri yang
jadi hidden/18+ tidak mengunci unread — dan idempoten: chapter
belum dibaca/tidak dikenal tetap `ok`, aman di-retry app. Sesudah
unmark, `readByMe` chapter/seri `false`, `progress` seri hilang
bila history-nya chapter itu, dan unread bookmark (API-2) naik
lagi. Server lama tanpa op ini membalas error op tak dikenal —
app fallback menyembunyikan tombol unmark.

### Act whitelist

Semua kind berikut memakai payload & validasi web persis (termasuk
gate email terverifikasi, ban, moderasi, rate limit, visibilitas
18+/Premium/grup). Balasan `{ok,message,data}`; `data` hanya terisi
untuk kind yang memang mengembalikan data di web (`gifSearch`,
`offlineDownload`, `communityImageUpload`).

- Sosial/profil: `followUser, profile, pref, adultOptIn, block,
  report, feedback, notifRead, notifDelete, verifySend, dmAttest`
- Linked accounts (fase7): `integrationsSave {links:{anilist?,
  myanimelist?, discord?, twitter?, github?, website?, kitsu?,
  comick?, mangabaka?, toraka?}}` — handler web yang sama: kunci
  di luar allowlist diabaikan, username hanya
  `[A-Za-z0-9_.-]` maks 120, `website` wajib `https://`, tanpa
  fetch eksternal, hanya pref akun sendiri. Nilai awal dari
  `me.user.links` (op `me`/login) atau `extras.users[].links`;
  kirim objek lengkap (kunci kosong = dihapus).
- Keamanan/akun: `changePassword, changeEmail, changeUsername,
  totpSetup, totpEnable, totpDisable, apiKeyCreate, apiKeyRevoke`
- Avatar/banner: `avatarUpload {mimeType,dataBase64}` /
  `avatarRemove`, `profileBannerUpload {mimeType,dataBase64}` /
  `profileBannerRemove` — JPG/PNG/WebP/GIF maks 2,5 MB, magic bytes
  dicek, disimpan di storage yang sama dengan web. App meng-crop
  dulu seperti web.
- Baca: `bookmark, bookmarkNote, rate {seriesId,score 1..10},
  likeChapter, favChar, sourceVote, clearHistory, deleteHistory,
  unmarkChapter {chapterId},
  offlineDownload {chapterId}, listen {chapterId}`
- List: `createList, editList {id,name,description,isPublic}` (owner saja),
  `deleteList, toggleListItem, saveList, likeList,
  dislikeList, forkList, listView`
- Komentar/composer: `comment, commentEdit, deleteComment,
  likeComment, dislikeComment, pollVote {pollId,optionIdx},
  gifSearch {query}`
- Forum komunitas: `communityPost` (termasuk poll/gambar/GIF/mention),
  `communityPostEdit {id,title,body,category,tags}` (sendiri/admin),
  `communityPostSave, communityPostVote, communityPostLike,
  communityPostView, communityPostDelete` (sendiri/admin),
  `communityPostPin, communityPostClose` (admin saja, handler web),
  `communityImageUpload`
- Chat/DM: `post` (channel umum/grup/DM/wall, gambar/poll/mention/
  balas), `postDeleteOwn, postReact` (8 emoji whitelist),
  `likePost, postPin` (admin saja),
  `chatMute {channel,muted}`, `dmRequestRespond {userId,accept}`
  (decline = block, semantik web)
- Moments: `moment, momentDelete, likeMoment`
- Grup: `joinGroup, followGroup, createGroup` (Friends saja;
  uploader/scanlator tetap lewat approval), `requestUploaderGroup,
  groupInvite`/`groupAddMember {groupId,username,role},
  groupInviteRespond {id,accept}, groupRemoveMember {groupId,userId},
  groupPing {groupId,body}, groupRole {groupId,userId,role},
  groupPost, groupPostLike, groupPostDislike, groupPostView,
  groupPostSave, groupPostPin, groupPostClose, groupPostTag,
  groupPostDelete, groupPostEdit {id,title,body,category,tag},
  groupUpdate {groupId,name,description,tag,link,translates}
  (leader/administrator), groupEmojiUpload {groupId,name,mimeType,dataBase64},
  groupEmojiDelete {id}, groupArtUpload/groupArtRemove
  {groupId,artKind:"icon"|"banner",mimeType?,dataBase64?}`
  (role leader/administrator ditegakkan server persis web)
- Request: `requestSeries`

### Upload seri & chapter (group-only)

Publish dari app hanya lewat op `upload*` khusus ini (act generik
`createSeries`/`createChapter`/`chapterPageUpload` tetap 400).
Otorisasi persis web, ditegakkan server: hanya akun dengan role
**Uploader ke atas** di grup Uploader/Scanlator (atau admin) yang
bisa publish, dan selalu atas nama grup itu — tidak ada publish
sebagai diri sendiri (`sourceType:"user"` = 403), Official hanya
admin, credit translator tetap butuh grup uploader. Non-uploader,
Member biasa, dan grup yang bukan miliknya = **403**; guest = 401.
Semua validasi handler web yang sama: cover JPG/PNG/WebP maks 4 MB
(magic bytes), halaman JPG/PNG/WebP/GIF maks `chapterPageMaxMb`
(default 4 MB) per halaman, maks `chapterMaxPages` (default 200),
total maks `chapterMaxTotalMb` (default 300 MB), novel HTML
allowlist maks 100.000 karakter, seri/chapter uploader belum
trusted masuk review admin, cap harian `newUploaderDailyCap`,
scheduled release, dan gate email terverifikasi bila admin
menyalakannya. Payload mobile maks 6.000.000 karakter, jadi app
wajib mengompres tiap halaman/cover ke ≲4,4 MB sebelum base64
(satu halaman per request). Rate limit per akun: page 1.200/jam,
op upload lain 60/jam (429).

| Method | Path | Op | Payload |
| --- | --- | --- | --- |
| GET | `/api/mobile/upload/info` | `uploadInfo` | — |
| POST | `/api/mobile/upload/series` | `uploadCreateSeries` | lihat bawah |
| POST | `/api/mobile/upload/page` | `uploadPage` | `{groupId, uploadId, index, mimeType, dataBase64}` |
| POST | `/api/mobile/upload/chapter` | `uploadCreateChapter` | lihat bawah |
| POST | `/api/mobile/upload/chapter/update` | `uploadUpdateChapter` | `{id, intent?, groupId?, number?, title?, edition?, volume?, scheduledAt?, content?, pageItems?}` |
| POST | `/api/mobile/upload/publish-ready` | `uploadPublishReady` | `{groupId}` |
| POST | `/api/mobile/upload/chapter/delete` | `uploadDeleteChapter` | `{id}` |
| POST | `/api/mobile/upload/series/update` | `uploadUpdateSeries` | lihat bawah (fase7) |
| POST | `/api/mobile/upload/series/art` | `uploadSeriesArt` | `{seriesId, kind:"cover"\|"banner", mimeType, dataBase64}` / `{seriesId, kind, remove:true}` |
| POST | `/api/mobile/upload/character` | `uploadCharacterSave` | `{seriesId, characterId?, name, role, description?, imageMimeType?, imageDataBase64?, removeImage?}` |
| POST | `/api/mobile/upload/character/delete` | `uploadCharacterDelete` | `{seriesId, characterId}` |

`uploadInfo` (wajib login) membalas semua yang UI Upload app
butuhkan dalam satu panggilan:
`{canUpload, isAdmin, trusted, emailVerified,
emailVerificationRequired, uploadApproval,
scheduledReleasesEnabled, seriesRequestsEnabled,
groupCreationEnabled, submittedToday, dailyCap,
limits:{chapterMaxPages, chapterPageMaxMb, chapterMaxTotalMb,
coverMaxBytes, novelContentMax, payloadMaxChars, pageMimeTypes,
coverMimeTypes}, types, statuses, editions, demographics,
contentRatings, genres[], tags[],
groups:[{id,publicId,name,type,role,iconUrl}],
pendingApplication|null, applications[], seriesRequests[],
mySeries:[{id,publicId,title,altTitles[],type,status,genres[],
tags[],synopsis,author,artist,year,demographic,contentRating,
aiAssistance,externalSource,approved,adult,groupId,uploaderId,
coverUrl,bannerUrl,characters:[{id,name,role,description,
imageUrl}] (maks 60/seri),chapterCount,updatedAt}] (field edit
fase7; seri maks 200 terbaru),
queue:[{id,seriesId,seriesTitle,seriesType,number,title,edition,
volume,pages,status,scheduledAt,reviewNote,createdAt}]}`.
`canUpload:false` → app menampilkan hub non-uploader (Request a
series + Start an uploader group, keduanya sudah ada lewat act
`requestSeries`/`requestUploaderGroup`); `pendingApplication`
terisi → tombol start group nonaktif + status menunggu.

`uploadCreateSeries`
`{title, altTitles?, type, status?, genres, tags?, synopsis?,
author?, artist?, year?, adult?, contentRating?, demographic?,
aiAssistance? (Novel), sourceType?:"group"|"official"|"credit",
sourceName? (credit), groupId, coverDataBase64?, coverMimeType?}`
→ `{seriesId, series:{id,publicId,title,type,status,approved,
adult,groupId,coverUrl}}`. Judul duplikat ditolak (cek duplikat
dulu lewat op `search`). `candidateCoverUrl`/`externalSource`/
`externalId` tidak dibuka dari app (fetch eksternal + asal-usul
kandidat tetap web) dan diabaikan bila dikirim. `approved:false` =
menunggu review admin; chapter tetap bisa ditambah sebagai draft.

`uploadPage` mengupload **satu** halaman: chapter baru, gambar
inline novel yang belum tersimpan, atau halaman pengganti/tambahan
chapter existing dengan `chapterId` (fase7). App membuat `uploadId`
acak per chapter, mengirim halaman berurutan `index` 0..n-1, dan
menyimpan `pageKey` balasan `{pageKey, index, uploadId, chapterId,
url}`. Tanpa `chapterId` wajib akses grup uploader (`groupId`);
dengan `chapterId` izinnya izin edit chapter itu persis web
(published: leader grup/uploader chapter/admin; antrean:
admin/uploader/anggota Uploader+ grup chapter) — bukan sekadar
akses grup. Halaman yang gagal cukup diulang per index (key yang
sama tertimpa).

`uploadCreateChapter`
`{seriesId, number, title?, edition?, volume?,
intent?:"draft"|"ready"|"publish" (default publish),
scheduledAt? (ISO), sourceType?, sourceName?, groupId,
pageKeys[] (komik), content? (novel)}`
→ `{chapterId, chapter:{id,seriesId,number,title,edition,volume,
pages,status,sourceType,sourceName,groupId,scheduledAt,…}}`.
Komik wajib ≥1 `pageKeys` hasil `uploadPage` milik sendiri
(duplikat ditolak); novel wajib `content` teks/HTML (disanitasi
server, gambar inline dari `url` hasil `uploadPage`). Status hasil:
`draft`/`ready` sesuai intent; publish → `published` (trusted),
`scheduled` (trusted + jadwal), atau `review` (belum trusted).
Chapter boleh ditambah ke seri mana pun yang ada (sumber per grup,
sama web) — nomor sama boleh ada sekali per sumber.

`uploadUpdateChapter` mengubah chapter antrean sendiri/grup
(metadata, `content` novel, `pageItems` komik, intent
draft/ready/publish/keep); chapter published hanya leader grup/
uploader-nya dan tetap published. Edit halaman chapter existing:
upload halaman baru lewat `uploadPage {chapterId,…}`, lalu kirim
urutan final `pageItems:[{existingIdx}|{key}]` (`existingIdx` =
idx halaman lama chapter ini, `key` = `pageKey` baru; replace =
slot lama diganti `{key}`, remove = item dihilangkan, reorder =
urutan diubah; tanpa `pageItems` halaman tidak disentuh; maks
`chapterMaxPages`, total maks `chapterMaxTotalMb`, key orang lain/
chapter lain ditolak server). `uploadPublishReady` memproses
semua chapter `ready` milik sendiri. `uploadDeleteChapter`
menghapus chapter antrean sendiri (published: leader/uploader).

### Edit seri, art & karakter (fase7)

Op khusus, bukan act generik; delegasi handler act web yang sama
(`updateSeries`, `coverUpload`/`bannerUpload`/`coverRemove`/
`bannerRemove`, `seriesCharacterSave`/`seriesCharacterDelete`)
dengan payload whitelist + pre-check manajer. Izin persis web
`canManageSeries`: admin, pengupload seri, atau anggota Uploader+
grup pengelola seri — non-manajer **403**, guest **401**, seri tak
ada **404**. Rate limit sama op upload lain (60/jam/akun/op, 429).
Gate email terverifikasi handler web ikut berlaku untuk
update/karakter bila admin menyalakannya.

`uploadUpdateSeries`
`{id, title, altTitles, type, status, author, artist, genres,
tags, year, aiAssistance, externalSource, contentRating,
demographic, adult, synopsis}` → `{seriesId, series:{…field
mySeries di atas…}}`. Field yang tidak dikirim dipertahankan
(semantik handler web); `altTitles`/`genres`/`tags` terima array
atau string koma. Judul wajib ≥2 + unik, type/status/demographic/
contentRating dinormalisasi server, `artist` dikosongkan untuk
Novel dan `aiAssistance` hanya Novel, `adult` dipaksa bila
genre/tag/rating mengharuskan — persis form Edit Series web.
Field admin `approved/hidden/featured/trendingPin` (dan
`groupId/uploaderId`) tidak pernah diteruskan walau dikirim.

`uploadSeriesArt {seriesId, kind:"cover"|"banner", mimeType,
dataBase64}` → `{seriesId, kind, removed:false, coverUrl,
bannerUrl}`; `{seriesId, kind, remove:true}` menghapus art
(`removed:true`, url kind itu `null`). JPG/PNG/WebP maks 4 MB,
magic bytes dicek (GIF ditolak), file lama dihapus server.

`uploadCharacterSave {seriesId, characterId?, name, role,
description?, imageMimeType?, imageDataBase64?, removeImage?}` →
`{seriesId, characterId, character:{id,name,role,description,
imageUrl}}`. Tanpa `characterId` = tambah (maks 60 karakter/seri),
dengan = edit karakter seri itu saja. Nama wajib + unik per seri
(case-insensitive, duplikat ditolak), role `Main`/`Supporting`
(label lama dipetakan server), deskripsi maks 1.000, gambar
JPG/PNG/WebP maks 4 MB magic bytes; `removeImage:true` menghapus
gambar tanpa mengganti. `uploadCharacterDelete {seriesId,
characterId}` → `{seriesId, characterId}` (gambar + favorit
pembaca ikut terhapus, persis web).

Announcement/docs (fase7): `home` (guest boleh) membawa
`announcement, announcementOn, rulesText, guideText, footerText`
di level atas; `extras.site` (wajib login) sudah membawa field
yang sama sejak sebelumnya. Tampilkan announcement hanya bila
`announcementOn` true.

Belum dibuka dari app (tetap web, audit fase7): kandidat
eksternal `searchCandidates` + `candidateCoverUrl`/`externalId`
saat buat seri (server fetch ke katalog eksternal tanpa rate
limit di handler + cover fetch host allowlist — permukaan
SSRF/kuota/abuse yang tidak perlu dibuka ke app), dan hapus seri
`deleteSeries` (destruktif permanen cascade; konfirmasi + audit
tetap di web).

Tidak dibuka dari app lewat act generik (400): publish/upload
(`createSeries, createChapter, chapterPageUpload, updateUploadChapter,
publishReady` — pakai op `upload*` di atas), edit seri
(`deleteSeries, updateSeries, coverUpload, bannerUpload,
coverRemove, bannerRemove, seriesCharacterSave/Delete,
searchCandidates` — pakai op `upload*` fase7 di atas), admin
(`siteEmojiUpload/Delete`, semua kind admin selain pin/close di atas),
`deleteAccount`, `premium/giftPremium` (checkout memang belum ada di
web). `integrationsSave` dibuka fase7 (lihat Act whitelist).

Balasan REST: `{ok, message, data}` dengan HTTP status dari `status`
action (200/400/401/403/404/429/503).

Visibilitas sama persis web: seri 18+ hanya untuk akun yang sudah
opt-in, seri hidden/belum approved tidak tampil, chapter early
(terjadwal) hanya bisa dibaca Premium (atau semua orang bila fitur
Premium dimatikan admin) — free hanya melihat metadata `locked:true`,
tidak pernah isinya, termasuk lewat moments/komentar/poll.

Contoh:

```http
POST /api/mobile/login
{"identifier":"alice","password":"…","deviceName":"POCO X6 Pro"}

200 {"ok":true,"message":"Welcome back, alice!","data":{
  "token":"smt_…","device":{"id":"…","name":"POCO X6 Pro",…},
  "user":{"username":"alice","premium":false,"reputation":120,
          "badges":[…],"theme":"Classic",…}}}

GET /api/mobile/search?genres=Action&excludeGenres=Horror&sort=Highest%20Rated
Authorization: Bearer smt_…

200 {"ok":true,"message":"","data":{"series":[…],"total":12,
  "filters":{"genres":[{"name":"Action","count":12}],…}}}
```

Hosted Space tidak punya REST publik; di sana kontrak yang sama
dipanggil lewat action `mobileApi` (`POST /actions`
`{action:"mobileApi",args:{op,token,payload}}`).
