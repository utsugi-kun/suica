# Brief parity hosted — server Suica app v1.2.1 (register mobile aman)

Untuk builder hosted Space slug `suica`: terapkan perubahan server yang
sama persis dengan self-host batch ini di action `mobileApi`, lalu
publish + probe. Kontrak API lengkap ada di `docs/mobile-api.md`
(self-host). Jangan commit, jangan deploy suica.web.id, jangan buat
akun hosted asli saat probe (probe hanya penolakan).

## Perubahan yang harus sama di hosted

Di `mobileApi`, sebelum jalur auth token (sejajar op `login`), ganti
stub `register` (400 `registerViaWeb`) dengan tiga op berikut. Semua
memakai helper web yang sudah ada: `verifyCaptcha`,
`turnstileConfigured`, `rateExceeded`/`rateRecord`, `ipOf`,
`newCaptchaChallenge`, `USERNAME_RE`, `passwordProblem`,
`cleanProfileName`, `emailConfigured`, `sendVerifyEmailLink`,
`sendPasswordResetLink`, `withPublicId`, `hashPassword`, `notify`,
`meOut`, dan penerbitan token device login yang sama (hash saja,
90 hari, maks 10 device). Deskripsi action diperbarui ke v1.2.1.

1. **Op `captcha`** `{}`:
   - Turnstile aktif (site+secret terisi): 200
     `data={mode:"turnstile",registerViaWeb:true}`. Secret (dan site
     key) tidak dikirim.
   - Selain itu rate limit persis `captchaChallenge` web
     (key `captcha:<ip>`, 60/10 menit, 429 bila lewat), lalu 200
     `data={mode:"slider",id}` dari `newCaptchaChallenge()`.
2. **Op `register`**
   `{username,profileName,email,password,confirmPassword,captchaId,
   captchaHoneypot,captchaHoldMs,deviceName}`:
   - Turnstile aktif: 400 `registerViaWeb:true`, pesan daftar lewat
     web. Jangan lemahkan verifikasi, jangan terima `turnstileToken`
     dari app.
   - Selain itu urutan cek + pesan persis auth register web:
     username/password kosong 400; rate limit key `register:<ip>`
     10/jam (429, kuota dibagi web+app); `USERNAME_RE`; password
     >200 ditolak; `passwordProblem`; confirm tidak cocok;
     `cleanProfileName` (input dipotong 60); `verifyCaptcha`
     (slider sekali pakai + honeypot + timing 800 ms + holdMs
     350–30000); `registrationOpen` (403 "Sign-ups are closed for
     now.", akun pertama tetap boleh); username unik
     case-insensitive ("That username is taken."); email valid
     (maks 120); `rateRecord` hanya setelah semua lolos.
   - Sukses: insert user sama web (`hue:265, exp:100`, akun pertama
     `admin`), notifikasi welcome sama web, email verifikasi link
     bila `emailVerificationRequired && emailConfigured && bukan
     admin` dengan verify note di `message` persis web. Balasan
     `data={token,device,user:meOut}` sama bentuk login. TIDAK
     membuat sesi web.
3. **Op `forgot`** `{email,captchaId,captchaHoneypot,captchaHoldMs}`:
   - Turnstile aktif: 400 `registerViaWeb:true`, pesan reset lewat web.
   - Selain itu persis auth forgot web: email valid (maks 120,
     lowercase); `verifyCaptcha`; `emailConfigured` jujur bila belum
     terhubung; rate limit `forgot:<ip>:<email>` 3/jam +
     `forgot:<ip>` 10/jam (429); anti-enumerasi — jawaban sukses sama
     persis ada/tidak ada akunnya, `sendPasswordResetLink` hanya
     untuk akun asli tidak banned.

REST `/api/mobile/captcha|register|forgot` hanya self-host
(`server/src/index.ts`); hosted tidak punya REST.

## Verifikasi hosted setelah publish

Probe tanpa membuat akun: op `captcha` → slider `{mode,id}` atau
turnstile `{mode,registerViaWeb:true}` sesuai setting hosted; op
`register` tanpa captcha (payload valid) → 400 ditolak dan tidak ada
akun tercipta; op `forgot` tanpa captcha → 400 ditolak; op `me`
tanpa token → 401. Laporkan hasil probe apa adanya; beda kontrak
hosted vs self-host = hosted menang, sebutkan bedanya supaya
self-host disamakan.
