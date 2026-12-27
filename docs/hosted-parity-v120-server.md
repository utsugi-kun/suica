# Brief parity hosted — server Suica app v1.2.0

Untuk builder hosted Space slug `suica`: terapkan perubahan server yang
sama persis dengan self-host batch ini, lalu publish + probe. Kontrak
API lengkap ada di `docs/mobile-api.md` (self-host). Jangan commit,
jangan deploy suica.web.id.

## Perubahan yang harus sama di hosted

1. **Kolom baru** `comments.moment_id` (nullable integer) untuk
   komentar moment (`kind='moment'`, `series_id` = seri moment,
   `chapter_id` null). Self-host: `drizzle/0031_moment_comments.sql`.
2. **Helper bersama**
   - `SITE_THEMES`: 9 tema (Classic, Midnight, Void, Graphite, Plum,
     Ash, Jade, Snowfall, Gingerbread) dengan token
     `{name,dark,bg,surface,panel,text,textSoft,dim,border,accent,
     accent2,onAccent}` cerminan client THEMES/theme.css;
     `publicSite` mengirim `themes`; pref `theme` divalidasi ke daftar
     ini (nama lain ditolak).
   - `badgeDetail(stats, equipped, show)`: badge terpasang →
     `[{id,name,icon,color,baseColor,tier,tierName,value}]` dengan
     ikon/warna tier; kosong bila showNameBadges mati. Dipakai di
     bootstrap `users[].badges` + `me.badges` dan semua payload user
     mobile.
3. **Act web baru/berubah**
   - `comment`: scope `momentId` (validasi moment+seri+chapter
     terbaca, penulis tidak banned; notifikasi pemilik moment;
     mention tetap jalan). Scope lain membersihkan `momentId`.
     Reply mewarisi `momentId` induk.
   - `commentEdit {id, body}` baru: hanya pemilik, gate commentsOpen,
     batas panjang, markdown image problem; body kosong hanya boleh
     bila komentar punya gambar. Mention di edit tidak dinotifikasi.
   - `momentDelete`: cascade komentar moment + poll + gambarnya.
   - `canViewComment` + `pollOwnerVisible` + bootstrap
     `commentVisible`: komentar moment mengikuti visibilitas
     moment/seri/chapter (early/18+ tidak bocor).
   - `offlineDownload`/`listen` TIDAK berubah: tetap Premium-only,
     termasuk saat fitur Premium dimatikan admin (tes lama menegaskan).
4. **mobileApi**
   - `payload` maks 6.000.000 karakter (base64 gambar).
   - Kartu seri kaya: altTitles, demographic, contentRating, rating
     agregat asli + ratingCount, bookmarkCount/follows, chapterCount,
     bannerUrl, featured, createdAt.
   - User ringkas kaya: bio, hue, bannerUrl, premium, reputation,
     equippedBadges, badges detail, showNameBadges; `meOut` +
     email/premiumEnabled/theme/exp.
   - Op baru: `filters, reviews, reviewSet, reviewDelete, moments,
     composer, mentionSearch, themes, badges, profile, group,
     commentDislike`.
   - Op berubah: `search` (filter explore lengkap + 18 sort web +
     total + filters), `series` (detail lengkap: characters, sources
     + vote, relations, similar, featuredIn, reviews/myReview,
     bookmark+catatan, myLists, myRating, moments, chapter
     like/comment/read/source), `chapter` (like/comment count,
     daftar chapter ringkas, novel text+paragraphs, flag
     offline/listen), `comments` (scope seri/chapter/moment/forum/
     grup/wall/list, kind/sort/limit/offset, author+badge, imageUrl,
     poll, authorRating, replyCount), `commentPost` (delegasi penuh
     ke act `comment`: mention/poll/gambar/GIF/balas/review),
     `commentDelete` (poll ikut terhapus), `commentLike/Dislike`
     (delegasi act), `extras` (+ comments, polls, groupPosts,
     groupEmojis, siteEmojis, characters, sourceVotes, groupInvites,
     uploaderApplications, favCharIds, likedChapterIds,
     uploadGroupIds, moments, themes, currentTheme).
   - Whitelist act diperluas: comment, commentEdit, deleteComment,
     likeComment, dislikeComment, pollVote, gifSearch, avatarUpload,
     profileBannerUpload, createGroup, requestUploaderGroup,
     groupInvite, groupAddMember, groupInviteRespond,
     groupRemoveMember, groupPing, groupRole, groupPost(+Like/
     Dislike/View/Save/Pin/Close/Tag/Delete), groupEmojiUpload/Delete,
     groupArtUpload/Remove, communityPostLike/View/Delete,
     communityImageUpload, postReact, likePost, listView, bookmark,
     offlineDownload, listen. Tetap tertutup: publish/upload/edit
     seri+chapter, siteEmojiUpload/Delete, communityPostPin/Close,
     postPin, deleteAccount, premium/giftPremium, integrationsSave,
     semua kind admin.
5. **REST self-host saja** (hosted tidak punya REST): route baru
   comments/dislike, reviews, reviews/delete, moments, composer,
   mention-search, themes, badges, profile, group, filters.

## Verifikasi hosted setelah publish

Probe tanpa akun live: `mobileApi` op `me` tanpa token → 401;
op `register` → 400 `registerViaWeb:true`; op `search` dengan filter
(`genres`+`excludeGenres`+sort `Highest Rated`) → 200 berisi
`filters.sorts` 18; op `themes` → 9 tema. Laporkan hasil probe apa
adanya; beda kontrak hosted vs self-host = hosted menang, sebutkan
bedanya supaya self-host disamakan.
