# Patch hosted: API mobile upload (group-only)

Status: **belum diterapkan di hosted, belum commit/deploy/publish.**
Self-host sudah menerapkan kontrak ini di `server/src/actions.ts`
(action `mobileApi`) + rute REST `server/src/index.ts`, didokumentasikan
di `docs/mobile-api.md` §Upload, dan diuji `tests/security-smoke.ts`
(17 check `mobile upload*` + 1 check REST). Hosted Space (slug `suica`)
tidak punya REST publik: app memanggil action yang sama,
`POST /actions {action:"mobileApi",args:{op,token,payload}}`, jadi patch
hosted hanya menyentuh handler `mobileApi` di kode hosted — tanpa rute
baru, tanpa migrasi, tanpa perubahan skema.

## Yang ditambahkan (persis self-host)

Di handler `mobileApi` hosted, samakan dengan self-host:

1. `WRITE_OPS` += `uploadInfo, uploadCreateSeries, uploadPage,
   uploadCreateChapter, uploadUpdateChapter, uploadPublishReady,
   uploadDeleteChapter` (guest = 401, banned = 403, maintenance = 503,
   sama op tulis lain).
2. Satu blok `case` gabungan ketujuh op di atas, sebelum `default`,
   yang mendelegasikan ke handler act web hosted yang sudah ada lewat
   helper `actAs` yang sama:
   - `uploadCreateSeries` → act `createSeries`, payload whitelist
     `title, altTitles, type, status, genres, tags, synopsis, author,
     artist, year, adult, contentRating, demographic, aiAssistance,
     sourceType, sourceName, groupId, coverDataBase64, coverMimeType`.
     `candidateCoverUrl`/`externalSource`/`externalId` **tidak**
     diteruskan (fetch cover eksternal + asal kandidat tetap web).
     Balasan `{seriesId, series:{id,publicId,title,type,status,
     approved,adult,groupId,coverUrl}}`.
   - `uploadPage` → act `chapterPageUpload`, whitelist
     `groupId, uploadId, index, mimeType, dataBase64`; `chapterId`
     ditolak 400 (edit halaman chapter existing tetap web).
     Balasan `{pageKey, index, uploadId, url}`.
   - `uploadCreateChapter` → act `createChapter`, whitelist
     `seriesId, number, title, edition, volume, intent, scheduledAt,
     sourceType, sourceName, groupId, content` + `pageKeys[]`
     (duplikat ditolak di lapisan op). Balasan
     `{chapterId, chapter:{…status…}}`.
   - `uploadUpdateChapter` → act `updateUploadChapter`, whitelist
     `id, intent, groupId, number, title, edition, volume,
     scheduledAt, content, pageItems`.
   - `uploadPublishReady` → act `publishReady {groupId}`.
   - `uploadDeleteChapter` → act `deleteUploadChapter {id}`.
   - `uploadInfo` tidak mendelegasikan: membaca
     `uploadGroupsForUser` + seri/chapter/aplikasi/request milik user
     dan membalas `{canUpload, isAdmin, trusted, emailVerified,
     emailVerificationRequired, uploadApproval,
     scheduledReleasesEnabled, seriesRequestsEnabled,
     groupCreationEnabled, submittedToday, dailyCap, limits{…},
     types, statuses, editions, demographics, contentRatings, genres,
     tags, groups[{id,publicId,name,type,role,iconUrl}],
     pendingApplication, applications, seriesRequests, mySeries,
     queue}` (bentuk persis di `docs/mobile-api.md` §Upload).
3. Pre-check sumber di lapisan op supaya penolakan otorisasi = **403**
   (bukan 400): `resolveSource` untuk create seri/chapter,
   `requireUploadAccess` untuk page/publish-ready. Handler act tetap
   mengecek ulang — pre-check bukan satu-satunya pagar.
4. Validasi tambahan lapisan op: `number` positif ≤100000, `volume`
   ≥0 atau kosong, `pageKeys` tanpa duplikat. Rate limit per akun
   (`rateExceeded`/`rateRecord` existing): `uploadPage` 1.200/jam,
   op upload lain 60/jam → 429.
5. Komentar whitelist act diperbarui: publish/upload tidak lewat act
   generik (tetap 400 di sana), hanya op `upload*`. Deskripsi action
   `mobileApi` menyebut upload group-only.

Tidak ada perubahan pada handler act web, skema, atau data. Semua
otorisasi + validasi file/ukuran/status tetap kode hosted existing:
group-only Uploader+ (`resolveSource`/`requireUploadAccess`), cover
JPG/PNG/WebP maks 4 MB magic-bytes, halaman JPG/PNG/WebP/GIF maks
`chapterPageMaxMb`/`chapterMaxPages`/`chapterMaxTotalMb`, novel HTML
allowlist maks `NOVEL_CONTENT_MAX`, review uploader belum trusted,
cap harian, scheduled, gate email terverifikasi.

## Catatan payload

`mobileApi.payload` maks 6.000.000 karakter di kedua sisi, jadi app
mengompres tiap halaman/cover ke ≲4,4 MB sebelum base64 dan mengirim
satu halaman per request `uploadPage`. Bila admin menaikkan
`chapterPageMaxMb` di atas ~4, batas efektif app tetap payload —
`uploadInfo.limits.payloadMaxChars` mengomunikasikannya ke UI.

## Verifikasi setelah patch hosted diterapkan

Samakan dengan smoke self-host (akun Leader grup Uploader, Member
biasa grup yang sama, akun tanpa grup):

- guest `uploadInfo`/`uploadCreateSeries` = 401;
- non-uploader + Member biasa create seri/page/chapter = 403, tidak
  ada baris tercipta; `sourceType:"user"` dan `"official"` non-admin
  = 403;
- Leader buat seri + cover PNG = ok, `groupId` terisi,
  `approved:false` bila belum trusted, `candidateCoverUrl`/
  `externalSource` kiriman app diabaikan; cover bukan gambar ditolak;
- `uploadPage` 2 halaman ok (`pageKey` di bawah
  `chapter-pages/<uid>/<uploadId>/`), mime SVG/magic salah/index
  melebihi cap/`chapterId` ditolak;
- `uploadCreateChapter` komik intent publish → `review` (belum
  trusted), halaman terurut; pageKey milik user lain, pageKey
  duplikat, nomor negatif, komik tanpa halaman ditolak;
- novel: chapter teks draft ok + HTML tersanitasi (`<script>`
  hilang), konten kosong ditolak;
- `uploadInfo` memuat `queue` + `mySeries`; update draft→ready lalu
  `uploadPublishReady` → `review`; update/delete chapter orang lain
  ditolak, delete antrean sendiri ok;
- act generik `createSeries`/`chapterPageUpload` dari app tetap 400.

Publish hosted, commit self-host, dan deploy live tetap gate terpisah
di kata Aditya — dokumen ini tidak mengizinkan ketiganya.
