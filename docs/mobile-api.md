# Suica Mobile API

API untuk app Android Suica. Kontrak sama di hosted dan self-host:
satu action `mobileApi` dengan `{op, token, payload}` (payload = JSON
string) membalas `{ok, message, status, data}` (data = JSON string).
Self-host juga menyediakan REST tipis di atasnya; app memakai REST.

API key read-only lama (`sk-suica-…`, action `publicApi`, resource
series/search/seriesDetail/genres/stats) tidak berubah.

## Auth

- `POST /api/mobile/login` `{identifier, password, code?, deviceName?}`
  — identifier = username atau email. Balasan `data.token` format
  `smt_…`, hanya ditampilkan sekali; server menyimpan hash-nya saja.
  Token berlaku 90 hari, maks 10 device per akun, ada `lastUsedAt`.
  Salah password = 401 generik; rate limit 10 gagal / 15 menit per akun.
  Akun dengan TOTP 2FA: login tanpa `code` membalas 401
  `data.totpRequired=true`, kirim ulang dengan kode 6 digit.
  Akun banned = 403.
- Register tidak ada di app (captcha web): `op:"register"` membalas
  400 `data.registerViaWeb=true`. Daftar lewat web, lalu login di app.
- Semua endpoint lain: header `Authorization: Bearer smt_…`.
  Token invalid/kedaluwarsa/dicabut = 401. Endpoint baca (home, search,
  series, chapter, comments) boleh guest tanpa token; semua endpoint
  tulis wajib token.
- `POST /api/mobile/logout` mencabut token device ini.
- `GET /api/mobile/devices`, `POST /api/mobile/devices/revoke`
  `{deviceId}` — juga bisa dipanggil dengan token sesi web, dan UI-nya
  ada di web: Profile → Developers → Mobile app devices.

## Endpoint

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/api/mobile/me` | Profil ringkas: username, profileName, email, role, avatarUrl, premium, reputation |
| GET | `/api/mobile/home` | `latest`, `popular`, `continueReading` (bila login) |
| GET | `/api/mobile/search?q=&type=&genre=&status=&sort=popular\|rating` | Cari + filter dasar (type Manga/Manhwa/Manhua/Novel) |
| GET | `/api/mobile/series?id=` | Detail seri + daftar chapter (`locked`/`early` untuk chapter terjadwal) + progress saya |
| GET | `/api/mobile/chapter?id=` | Isi chapter: `pageUrls` (gambar) atau `content` (novel), prev/next |
| GET | `/api/mobile/bookmarks` | Bookmark saya + status |
| POST | `/api/mobile/bookmark` `{seriesId, status}` | status Reading/Plan to Read/Completed/On Hold/Dropped/Favorite; `""` = hapus |
| GET | `/api/mobile/progress` | Riwayat / lanjut membaca |
| POST | `/api/mobile/progress` `{seriesId, chapterId, progress}` | progress 0–100; ≥90 menandai chapter selesai |
| GET | `/api/mobile/comments?seriesId=` atau `?chapterId=` | Komentar seri (tanpa chapter) / chapter, maks 100 terbaru |
| POST | `/api/mobile/comments` `{seriesId?, chapterId?, parentId?, body}` | Posting (hormati commentsOpen, batas panjang, verifikasi email bila berlaku, rate limit 10/menit) |
| POST | `/api/mobile/comments/delete` `{commentId}` | Hanya komentar sendiri (admin boleh semua) |
| POST | `/api/mobile/comments/like` `{commentId}` | Toggle like |
| GET | `/api/mobile/extras` | Fitur app lain dari bootstrap web terfilter: `me` (bio/badge/TOTP/API key prefix), `site`, `users`, `notifications`, `groups`, `lists`+`listItems`, `communityPosts`, `allMoments`, `posts` (chat/DM), `prefs`, `ratings`, `genres`, `leaderboard` |
| POST | `/api/mobile/act` `{kind, payload}` | Delegasi whitelist ke logika `act` web: follow, grup join/follow, notifikasi, rating, list, request seri, forum, moments, DM/chat, profil, pref, 18+ opt-in, ganti password/email/username, API key, TOTP, feedback, report/block. Publish/upload/admin/delete akun tidak dibuka |

Balasan REST: `{ok, message, data}` dengan HTTP status dari `status`
action (200/400/401/403/404/429/503).

Visibilitas sama persis web: seri 18+ hanya untuk akun yang sudah
opt-in, seri hidden/belum approved tidak tampil, chapter early
(terjadwal) hanya bisa dibaca Premium (atau semua orang bila fitur
Premium dimatikan admin) — free hanya melihat metadata `locked:true`,
tidak pernah isinya.

Contoh:

```http
POST /api/mobile/login
{"identifier":"alice","password":"…","deviceName":"POCO X6 Pro"}

200 {"ok":true,"message":"Welcome back, alice!","data":{
  "token":"smt_…","device":{"id":"…","name":"POCO X6 Pro",…},
  "user":{"username":"alice","premium":false,"reputation":120,…}}}

GET /api/mobile/bookmarks
Authorization: Bearer smt_…

200 {"ok":true,"message":"","data":{"bookmarks":[
  {"status":"Reading","series":{"id":1,"title":"…","coverUrl":"/blobs/…"}}]}}
```

Hosted Space tidak punya REST publik; di sana kontrak yang sama
dipanggil lewat action `mobileApi` (`POST /actions`
`{action:"mobileApi",args:{op,token,payload}}`).
