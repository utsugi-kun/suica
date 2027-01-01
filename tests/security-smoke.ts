// Security regression smoke tests (bun run test:smoke).
// Exercises the actions directly against a throwaway SQLite DB, plus a
// real server subprocess for installer/headers/traversal checks.
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  Actions, googleAuthCallback, googleAuthStart, setGoogleFetchForTests,
  clearGuestBootstrapCacheForTests,
  SERIES_TYPES, normalizeSeriesType, allowedCandidateCoverUrl, parseNaverCandidates,
  parseWebtoonEnCandidates, enrichWebtoonEnCandidate,
  parseAniListNovelCandidates, parseKitsuNovelCandidates,
  parseSyosetuCandidates,
  parseGoogleBooksCandidates,
} from "../server/src/actions";
import {
  assertStorageTestOverrides, cacheBusted, cloudObjectSize, deleteCloudObject,
  isMetadataHost, storageConfigFromFields, testProvider,
} from "../server/src/storage";
import type { Ctx } from "../server/src/sdk";
import {
  normalizeNovelContent, novelBlocks, novelContentToText, sanitizeNovelHtml,
} from "../server/src/novel-html";
import { buildAdSrcDoc, cleanAdJsCode } from "../server/src/ad-html";
import { ageGateDecision, normalizeCharacterRole, badgeCatalog, badgeTierIcon, reputationScore, emptyRepRows, validateEquippedBadges } from "../server/src/shared-rules";

let passed = 0, failed = 0;
function check(name: string, cond: unknown) {
  if (cond) { passed++; console.log("ok -", name); }
  else { failed++; console.log("FAIL -", name); }
}

const ROOT = join(import.meta.dir, "..");
const sqlite = new Database(":memory:");
for (const f of readdirSync(join(ROOT, "drizzle")).filter((x) => x.endsWith(".sql")).sort()) {
  for (const stmt of readFileSync(join(ROOT, "drizzle", f), "utf8").split("--> statement-breakpoint")) {
    if (stmt.trim()) sqlite.exec(stmt);
  }
}
const db = drizzle(sqlite);
const deletedBlobs: string[] = [];
const ctx: Ctx = {
  ip: "203.0.113.7",
  db: () => db as never,
  blobs: {
    async put(key) { return { stored: key, provider: "local" as const }; },
    async getUrl(stored) { return /^https?:\/\//.test(stored) ? stored : "/blobs/" + stored; },
    async delete(stored) { deletedBlobs.push(stored); },
    async size() { return 100; },
    storageConfig: () => storageConfigFromFields({}),
    async storageTest() { throw new Error("not used"); },
    async putCloud(key) { return "https://cdn.example.com/" + key; },
    async readLocal() { return null; },
    async deleteLocal() { /* noop */ },
    async verifyPublicUrl() { return true; },
  },
  invalidateQueries() { /* noop */ },
};
const call = async (action: string, args: unknown) =>
  (Actions as Record<string, any>)[action].handler(ctx, args);
const act = (token: string, kind: string, payload: unknown) =>
  call("act", { token, kind, payload: JSON.stringify(payload) });
const boot = async (token = "") => {
  if (!token) clearGuestBootstrapCacheForTests();
  return JSON.parse((await call("bootstrap", { token })).data);
};
const STRONG = "Password-123";
// Slider captcha: minta challenge server, tunggu minimum fill timing,
// lalu kirim token + durasi drag yang masuk akal + honeypot kosong.
const solveCaptcha = async () => {
  const r = await call("captchaChallenge", {});
  const d = JSON.parse(r.data);
  if (d.mode !== "slider" || !d.id) throw new Error("expected slider challenge, got " + r.data);
  await Bun.sleep(850);
  return { captchaId: d.id, captchaHoneypot: "", captchaHoldMs: 600, turnstileToken: "" };
};
const login = async (username: string, password = STRONG) =>
  call("auth", { mode: "login", username, email: "", password, confirmPassword: "", code: "", ...(await solveCaptcha()) });
const register = async (username: string, profileName = "") => {
  const r = await call("auth", { mode: "register", username, profileName, email: username + "@example.com", password: STRONG, confirmPassword: STRONG, code: "", ...(await solveCaptcha()) });
  if (!r.ok) throw new Error("register " + username + ": " + r.message);
  return r.token as string;
};
const userId = (username: string) =>
  (sqlite.query("SELECT id FROM users WHERE username = ?").get(username) as { id: number }).id;

// --- auth: argon2id, username charset, min password, legacy rehash ---
const adminTok = await register("admin1");
const aliceTok = await register("alice");
const bobTok = await register("bob");
const carolTok = await register("carol");
const aliceId = userId("alice"), bobId = userId("bob"), carolId = userId("carol");
const hashOf = (u: string) =>
  (sqlite.query("SELECT pass_hash FROM users WHERE username = ?").get(u) as { pass_hash: string }).pass_hash;
check("passwords stored as argon2id", hashOf("alice").startsWith("$argon2id$"));
check("colon username rejected", !(await call("auth",
  { mode: "register", username: "eve:alice", email: "e@example.com", password: STRONG, confirmPassword: STRONG, code: "" })).ok);
check("short password rejected", !(await call("auth",
  { mode: "register", username: "shorty", email: "s@example.com", password: "short", confirmPassword: "short", code: "" })).ok);
function legacyHash(p: string) { let h = 5381; for (let i = 0; i < 200; i++) for (const c of p) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return "h" + h.toString(36); }
sqlite.query("INSERT INTO users (username,email,pass_hash,role,hue,exp,created_at) VALUES ('legacy','l@example.com',?,'user',265,0,?)")
  .run(legacyHash("legacy-pass"), Date.now());
check("legacy djb2 login works once (weak old password still signs in)",
  (await login("legacy", "legacy-pass")).ok);
check("legacy hash upgraded to argon2id", hashOf("legacy").startsWith("$argon2id$"));
check("profile name defaults/backfills to username",
  (await boot(aliceTok)).me.profileName === "alice"
  && (await boot()).users.find((u: any) => u.username === "legacy")?.profileName === "legacy");

// --- login app lewat web: kode sekali pakai terikat state ---
{
  const state = "app-test-state-1234567890";
  check("app auth code requires web sign-in",
    !(await call("appAuthCode", { token: "", state })).ok);
  const issued = await call("appAuthCode", { token: aliceTok, state });
  check("app auth code issued for signed-in web user", issued.ok && issued.data?.length >= 20);
  check("app auth exchange rejects wrong state (and burns code)",
    !(await call("appAuthExchange", { code: issued.data, state: "app-wrong-state-123456789" })).ok
    && !(await call("appAuthExchange", { code: issued.data, state })).ok);
  const issued2 = await call("appAuthCode", { token: aliceTok, state });
  const exchanged = await call("appAuthExchange", { code: issued2.data, state });
  check("app auth exchange creates app session",
    exchanged.ok && exchanged.token && exchanged.token !== aliceTok
    && (await boot(exchanged.token)).me.username === "alice");
  check("app auth code cannot be reused",
    !(await call("appAuthExchange", { code: issued2.data, state })).ok);
}

// --- logout web: sesi yang dipresentasikan dicabut, sesi lain tetap hidup ---
// (Pakai akun existing + dua login: register baru akan menghabiskan
// bucket rate-limit register per IP yang dipakai test berikutnya.)
{
  const first = await login("carol");
  const firstTok = first.token as string;
  const second = await login("carol");
  check("second web session for same account works",
    first.ok && second.ok && second.token && second.token !== firstTok
    && (await boot(second.token)).me.username === "carol");
  check("web logout ok", (await act(firstTok, "logout", {})).ok);
  check("logged-out token rejected by bootstrap (me null)",
    (await boot(firstTok)).me === null);
  check("other session of same account stays alive after logout",
    (await boot(second.token)).me.username === "carol"
    && (await boot(carolTok)).me.username === "carol");
  check("web logout idempotent for revoked/empty/wrong token",
    (await act(firstTok, "logout", {})).ok
    && (await act("", "logout", {})).ok
    && (await act("token-yang-salah", "logout", {})).ok);
}

// --- mobile API: token device, bookmark/progress/komentar, early ---
{
  const mob = async (op: string, token = "", payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token, payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  check("mobile login wrong password generic 401",
    (await mob("login", "", { identifier: "alice", password: "salah-password" })).status === 401);
  const mLogin = await mob("login", "", { identifier: "alice@example.com", password: STRONG, deviceName: "POCO tes" });
  check("mobile login by email issues smt_ token + user",
    mLogin.ok && mLogin.json.token.startsWith("smt_") && mLogin.json.user.username === "alice");
  const mTok = mLogin.json.token as string;
  const stored = (sqlite.query("SELECT value FROM prefs WHERE user_id=? AND key='mobileTokens'").get(aliceId) as any).value as string;
  check("mobile token stored hashed only", !stored.includes(mTok) && stored.includes("POCO tes"));
  check("mobile me with token", (await mob("me", mTok)).json.user.username === "alice");
  check("mobile write without token 401", (await mob("bookmarkSet", "", { seriesId: 1, status: "Reading" })).status === 401);
  // Register mobile aman: captcha slider server sekali pakai persis web.
  const mCaptcha = await mob("captcha", "", {});
  check("mobile captcha issues slider challenge",
    mCaptcha.ok && mCaptcha.json.mode === "slider" && !!mCaptcha.json.id);
  const solveMobileCaptcha = async () => {
    const c = await mob("captcha", "", {});
    if (c.json.mode !== "slider" || !c.json.id) throw new Error("expected slider, got " + c.data);
    await Bun.sleep(850);
    return { captchaId: c.json.id, captchaHoneypot: "", captchaHoldMs: 600 };
  };
  const noCap = await mob("register", "", { username: "mobnocap", profileName: "",
    email: "mobnocap@example.com", password: STRONG, confirmPassword: STRONG });
  check("mobile register without captcha rejected, no account created",
    !noCap.ok && noCap.status === 400
    && !sqlite.query("SELECT id FROM users WHERE username='mobnocap'").get());
  const mReg = await mob("register", "", { username: "mobreg", profileName: "Mob Reg",
    email: "mobreg@example.com", password: STRONG, confirmPassword: STRONG,
    deviceName: "HP Mobreg", ...(await solveMobileCaptcha()) });
  check("mobile register with slider captcha issues smt_ token + user",
    mReg.ok && mReg.json.token.startsWith("smt_")
    && mReg.json.user.username === "mobreg"
    && mReg.json.user.profileName === "Mob Reg"
    && mReg.json.device.name === "HP Mobreg");
  check("mobile register token works on /me, no web session created",
    (await mob("me", mReg.json.token)).json.user.username === "mobreg"
    && !(sqlite.query("SELECT token FROM sessions WHERE user_id=?")
      .get(userId("mobreg")) as any));
  const mobStored = (sqlite.query(
    "SELECT value FROM prefs WHERE user_id=? AND key='mobileTokens'")
    .get(userId("mobreg")) as any).value as string;
  check("mobile register token stored hashed only",
    !mobStored.includes(mReg.json.token) && mobStored.includes("HP Mobreg"));
  const dupReg = await mob("register", "", { username: "MOBREG", profileName: "",
    email: "mobreg2@example.com", password: STRONG, confirmPassword: STRONG,
    ...(await solveMobileCaptcha()) });
  check("mobile register duplicate username rejected",
    !dupReg.ok && dupReg.status === 400
    && dupReg.message === "That username is taken.");
  const nowMs = Date.now();
  sqlite.exec(`INSERT INTO series (id,title,type,status,genres,tags,synopsis,author,artist,year,hue,adult,approved,created_at,updated_at)
    VALUES (9001,'Mobile Tes','Manga','Ongoing','Action','','Sinopsis','Penulis','',2026,265,0,1,${nowMs},${nowMs})`);
  sqlite.exec(`INSERT INTO chapters (id,series_id,number,title,pages,content,status,created_at)
    VALUES (9001,9001,1,'Bab 1',2,'','published',${nowMs})`);
  sqlite.query(`INSERT INTO chapters (id,series_id,number,title,pages,content,status,scheduled_at,created_at)
    VALUES (9002,9001,2,'Bab Early',2,'RAHASIA-EARLY','scheduled',?,?)`).run(nowMs + 86400000, nowMs);
  check("mobile bookmark set + list",
    (await mob("bookmarkSet", mTok, { seriesId: 9001, status: "Reading" })).ok
    && (await mob("bookmarks", mTok)).json.bookmarks.some((b: any) => b.series.id === 9001 && b.status === "Reading"));
  check("mobile progress set + list",
    (await mob("progressSet", mTok, { seriesId: 9001, chapterId: 9001, progress: 50 })).ok
    && (await mob("progressList", mTok)).json.history.some((h: any) => h.series.id === 9001 && h.progress === 50));
  const mComment = await mob("commentPost", mTok, { seriesId: 9001, body: "Komentar dari app" });
  check("mobile comment post + list",
    mComment.ok && (await mob("comments", mTok, { seriesId: 9001 })).json.comments
      .some((c: any) => c.id === mComment.json.comment.id && c.mine));
  const bobLogin = await mob("login", "", { identifier: "bob", password: STRONG, deviceName: "HP Bob" });
  check("mobile cannot delete another user's comment",
    (await mob("commentDelete", bobLogin.json.token, { commentId: mComment.json.comment.id })).status === 403);
  check("mobile comment like toggles",
    (await mob("commentLike", bobLogin.json.token, { commentId: mComment.json.comment.id })).json.liked === true);
  const early = await mob("chapter", mTok, { chapterId: 9002 });
  check("mobile early chapter content hidden from free user",
    early.status === 404 && !JSON.stringify(early).includes("RAHASIA-EARLY"));
  const serDetail = await mob("series", mTok, { seriesId: 9001 });
  check("mobile series lists early chapter locked without content",
    serDetail.json.chapters.some((c: any) => c.id === 9002 && c.locked && c.early));
  check("mobile extras without token 401", (await mob("extras", "")).status === 401);
  // Guest + granular (tahap 2): baca publik tanpa token, tulis 401,
  // early/18+ tidak bocor, notifications/recentComments ganti extras.
  check("guest home/search/series/chapter public ok",
    (await mob("home", "")).ok
    && (await mob("search", "", { query: "Mobile Tes" })).json.series
      .some((x: any) => x.id === 9001)
    && (await mob("series", "", { seriesId: 9001 })).json.chapters
      .some((c: any) => c.id === 9002 && c.locked)
    && (await mob("chapter", "", { chapterId: 9001 })).ok);
  check("guest early chapter + notifications + bookmarks blocked",
    (await mob("chapter", "", { chapterId: 9002 })).status === 404
    && (await mob("notifications", "")).status === 401
    && (await mob("bookmarks", "")).status === 401
    && (await mob("notificationRead", "", {})).status === 401);
  const guestRecent = await mob("recentComments", "", { limit: 20 });
  check("guest recentComments public only, no early leak",
    guestRecent.ok && guestRecent.json.comments
      .some((c: any) => c.seriesId === 9001)
    && !JSON.stringify(guestRecent.json).includes("RAHASIA-EARLY"));
  const notifs = await mob("notifications", mTok, { limit: 5 });
  check("granular notifications shape + unread + target string",
    notifs.ok && Array.isArray(notifs.json.notifications)
    && notifs.json.notifications.every((n: any) => typeof n.target === "string")
    && typeof notifs.json.unread === "number" && notifs.json.limit === 5);
  check("granular notificationRead all",
    (await mob("notificationRead", mTok, {})).ok
    && (await mob("notifications", mTok)).json.unread === 0);
  check("granular bookmarks status filter + total",
    (await mob("bookmarks", mTok, { status: "Reading", limit: 10 })).json
      .bookmarks.every((b: any) => b.status === "Reading")
    && typeof (await mob("bookmarks", mTok)).json.total === "number");
  const extras = await mob("extras", mTok);
  check("mobile extras has notifications/users/groups/lists/forum/leaderboard",
    extras.ok && Array.isArray(extras.json.notifications)
    && extras.json.users.some((u: any) => u.username === "bob")
    && Array.isArray(extras.json.groups) && Array.isArray(extras.json.lists)
    && Array.isArray(extras.json.communityPosts)
    && extras.json.leaderboard.length > 0 && extras.json.me.username === "alice"
    && !JSON.stringify(extras.json).includes("RAHASIA-EARLY"));
  const bobId = extras.json.users.find((u: any) => u.username === "bob").id;
  check("mobile act followUser toggles via web logic",
    (await mob("act", mTok, { kind: "followUser", payload: { id: bobId } })).ok
    && (await mob("extras", mTok)).json.followingUserIds.includes(bobId));
  check("mobile act pref saves setting",
    (await mob("act", mTok, { kind: "pref", payload: { key: "contentPrefs", value: "{\"types\":{\"Manga\":true}}" } })).ok
    && (await mob("extras", mTok)).json.prefs.contentPrefs.includes("Manga"));
  check("mobile act publish/admin kinds blocked",
    (await mob("act", mTok, { kind: "createSeries", payload: {} })).status === 400
    && (await mob("act", mTok, { kind: "deleteAccount", payload: {} })).status === 400);
  check("mobile act without token 401",
    (await mob("act", "", { kind: "followUser", payload: { id: bobId } })).status === 401);
  // Tahap 3: push register/unregister + bookmark import.
  const pushTok = "fcm-test-token-1234567890:APA91b";
  check("push guest blocked + invalid token rejected",
    (await mob("pushRegister", "", { pushToken: pushTok })).status === 401
    && (await mob("pushRegister", mTok, { pushToken: "x" })).status === 400);
  const pushReg = await mob("pushRegister", mTok, { pushToken: pushTok, platform: "android" });
  check("push register ok, server FCM off jujur (pushEnabled false)",
    pushReg.ok && pushReg.json.registered === true && pushReg.json.pushEnabled === false
    && (await mob("pushStatus", mTok)).json.devices === 1);
  check("push token tidak bocor ke extras/prefs",
    !JSON.stringify((await mob("extras", mTok)).json).includes(pushTok));
  // Token sama pindah akun (device ganti akun): alice kehilangan token.
  check("push token moves to other account",
    (await mob("pushRegister", bobLogin.json.token, { pushToken: pushTok })).ok
    && (await mob("pushStatus", mTok)).json.devices === 0
    && (await mob("pushStatus", bobLogin.json.token)).json.devices === 1);
  check("push unregister",
    (await mob("pushUnregister", bobLogin.json.token, { pushToken: pushTok })).ok
    && (await mob("pushStatus", bobLogin.json.token)).json.devices === 0);
  const imp = await mob("bookmarkImport", mTok, { bookmarks: [
    { seriesId: 9001, title: "Mobile Tes", status: "Favorite", note: "impor" },
    { seriesId: 424242, title: "Tidak Ada", status: "Reading" },
    { title: "Mobile Tes", status: "Favorite", note: "impor" },
  ] });
  check("bookmark import merge + skip unknown/dup",
    imp.ok && imp.json.added + imp.json.updated === 1 && imp.json.skipped === 2
    && (await mob("bookmarks", mTok)).json.bookmarks
      .some((x: any) => x.series.id === 9001 && x.status === "Favorite" && x.note === "impor"));
  // Pulihkan bookmark alice (assert detail di bawah mengharap Reading).
  await mob("bookmarkSet", mTok, { seriesId: 9001, status: "Reading" });
  check("bookmark import guest blocked + bad shape",
    (await mob("bookmarkImport", "", { bookmarks: [] })).status === 401
    && (await mob("bookmarkImport", mTok, {})).status === 400);
  check("mobile search genre+sort filter",
    (await mob("search", mTok, { query: "", genre: "Action", sort: "popular" }))
      .json.series.some((x: any) => x.id === 9001));
  const devs = await mob("devices", aliceTok);
  check("mobile devices visible from web session",
    devs.ok && devs.json.devices.some((d: any) => d.name === "POCO tes"));
  const devId = devs.json.devices.find((d: any) => d.name === "POCO tes").id;
  check("mobile revoke device then token 401",
    (await mob("revokeDevice", aliceTok, { deviceId: devId })).ok
    && (await mob("me", mTok)).status === 401);
  // Token kedaluwarsa: login lagi lalu paksa expiresAt lewat.
  const mLogin2 = await mob("login", "", { identifier: "alice", password: STRONG, deviceName: "HP lama" });
  const prefRow = sqlite.query("SELECT value FROM prefs WHERE user_id=? AND key='mobileTokens'").get(aliceId) as any;
  const devArr = JSON.parse(prefRow.value); devArr[devArr.length - 1].expiresAt = Date.now() - 1000;
  sqlite.query("UPDATE prefs SET value=? WHERE user_id=? AND key='mobileTokens'")
    .run(JSON.stringify(devArr), aliceId);
  check("mobile expired token 401", (await mob("me", mLogin2.json.token)).status === 401);
}


// --- mobile API v1.2: detail kaya, review, composer, moments, grup,
// badge/tema, avatar, filter lengkap, offline/TTS gate ---
{
  const mob = async (op: string, token = "", payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token, payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  const aTok = (await mob("login", "", { identifier: "alice", password: STRONG, deviceName: "v12 alice" })).json.token;
  const bTok = (await mob("login", "", { identifier: "bob", password: STRONG, deviceName: "v12 bob" })).json.token;
  const cTok = (await mob("login", "", { identifier: "carol", password: STRONG, deviceName: "v12 carol" })).json.token;
  const nowMs = Date.now();
  sqlite.exec(`UPDATE series SET alt_titles='Mobile Test Alt, MT', demographic='Shounen',
    tags='School', content_rating='Safe' WHERE id=9001`);
  sqlite.exec(`INSERT INTO characters (id,series_id,name,role,hue) VALUES (9001,9001,'Hero Tes','Main',200)`);
  sqlite.exec(`INSERT INTO series (id,title,type,status,genres,tags,synopsis,author,artist,year,hue,adult,approved,created_at,updated_at)
    VALUES (9002,'Novel Tes','Novel','Ongoing','Fantasy','','Sinopsis novel','Penulis','',2025,265,0,1,${nowMs},${nowMs})`);
  sqlite.query(`INSERT INTO chapters (id,series_id,number,title,pages,content,status,created_at)
    VALUES (9010,9002,1,'Bab Novel',0,?,'published',?)`)
    .run("Paragraf satu cerita.\n\nParagraf dua cerita.", nowMs);
  // PNG palsu cukup magic+IHDR (server sniff + baca dimensi dari header).
  const pngB64 = (w = 16, h = 16) => Buffer.from([
    0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,13,0x49,0x48,0x44,0x52,
    0,0,0,w,0,0,0,h,8,6,0,0,0,0,0,0,0]).toString("base64");

  const detail = await mob("series", aTok, { seriesId: 9001 });
  check("mobile v12 series detail rich fields",
    detail.ok && detail.json.series.altTitles.includes("MT")
    && detail.json.series.demographic === "Shounen"
    && detail.json.series.contentRating === "Safe"
    && detail.json.series.synopsisAutoTranslate === true
    && detail.json.characters[0]?.name === "Hero Tes"
    && Array.isArray(detail.json.sources) && detail.json.sources.length>0
    && Array.isArray(detail.json.similar) && Array.isArray(detail.json.relations)
    && detail.json.chapters[0].likeCount !== undefined
    && detail.json.chapters[0].commentCount !== undefined
    && detail.json.bookmark?.status === "Reading"
    && Array.isArray(detail.json.myLists));
  const novel = await mob("chapter", aTok, { chapterId: 9010 });
  check("mobile v12 novel chapter paragraphs + clean TTS text",
    novel.ok && novel.json.chapter.paragraphs.length === 2
    && novel.json.chapter.text.includes("Paragraf satu")
    && novel.json.chapter.chapters.length === 1
    && novel.json.chapter.offlineAvailable === false);
  check("mobile v12 search full filters + options",
    (await mob("search", aTok, { genres: ["Action"], demographic: "Shounen", sort: "Highest Rated" }))
      .json.series.some((x: any) => x.id === 9001)
    && !(await mob("search", aTok, { excludeGenres: ["Action"] }))
      .json.series.some((x: any) => x.id === 9001)
    && !(await mob("search", aTok, { excludeTags: ["School"] }))
      .json.series.some((x: any) => x.id === 9001)
    && (await mob("filters", "")).json.filters.demographics.includes("Shounen")
    && (await mob("filters", "")).json.filters.sorts.length === 18);

  // Review: tulis+rating, edit, daftar dgn rating penulis, hapus orang lain ditolak.
  const rev = await mob("reviewSet", aTok, { seriesId: 9001, score: 9, body: "Review alice bagus" });
  check("mobile v12 reviewSet writes review + rating",
    rev.ok && rev.json.myRating === 9 && rev.json.review.body.includes("alice"));
  const revEdit = await mob("reviewSet", aTok, { seriesId: 9001, body: "Review alice diedit" });
  const revList = await mob("reviews", bTok, { seriesId: 9001 });
  check("mobile v12 review edit + list authorRating/badge field",
    revEdit.ok && revList.json.reviews.some((r: any) =>
      r.body.includes("diedit") && r.authorRating === 9
      && Array.isArray(r.author.badges) && r.author.reputation !== undefined)
    && revList.json.rating === 9 && revList.json.ratingCount === 1);
  check("mobile v12 cannot delete another user's review",
    (await mob("reviewDelete", bTok, { commentId: rev.json.review.id })).status === 403);
  const carolRev = await mob("reviewSet", cTok, { seriesId: 9001, score: 7, body: "Review carol" });
  check("mobile v12 delete own review",
    carolRev.ok && (await mob("reviewDelete", cTok, { seriesId: 9001 })).ok
    && !(await mob("reviews", aTok, { seriesId: 9001 })).json.reviews
      .some((r: any) => r.body.includes("carol")));

  // Composer kaya: mention valid+invalid, poll+vote, gambar, GIF, balas.
  const mention = await mob("commentPost", aTok,
    { seriesId: 9001, body: "Halo @bob dan @tidakadauser123" });
  const bobExtras = await mob("extras", bTok);
  check("mobile v12 mention notifies valid user, invalid ignored",
    mention.ok && bobExtras.json.notifications
      .some((n: any) => /mentioned you/.test(n.text)));
  const poll = await mob("commentPost", aTok,
    { seriesId: 9001, body: "", poll: { question: "Pilih?", options: ["A", "B"], endsInHours: 24 } });
  const pollId = poll.json.comment?.poll?.id;
  check("mobile v12 poll comment + vote via act",
    poll.ok && pollId > 0
    && (await mob("act", bTok, { kind: "pollVote", payload: { pollId, optionIdx: 1 } })).ok
    && (await mob("comments", aTok, { seriesId: 9001 })).json.comments
      .find((c: any) => c.id === poll.json.comment.id)?.poll.options[1].votes === 1);
  check("mobile v12 invalid poll rejected",
    !(await mob("commentPost", aTok,
      { seriesId: 9001, body: "x", poll: { question: "?", options: ["A"] } })).ok);
  const imgComment = await mob("commentPost", aTok,
    { seriesId: 9001, body: "gambar", imageBase64: pngB64(), imageMimeType: "image/png" });
  check("mobile v12 comment image upload + imageUrl",
    imgComment.ok && !!imgComment.json.comment.imageUrl);
  check("mobile v12 comment image wrong type rejected",
    !(await mob("commentPost", aTok,
      { seriesId: 9001, body: "gambar", imageBase64: pngB64(), imageMimeType: "image/jpeg" })).ok);
  check("mobile v12 external markdown image rejected, GIPHY accepted",
    !(await mob("commentPost", aTok,
      { seriesId: 9001, body: "![x](https://evil.example.com/a.gif)" })).ok
    && (await mob("commentPost", aTok,
      { seriesId: 9001, body: "![gif](https://media.giphy.com/media/x/giphy.gif)" })).ok);
  const reply = await mob("commentPost", bTok,
    { parentId: mention.json.comment.id, body: "Balasan bob" });
  check("mobile v12 threaded reply inherits scope",
    reply.ok && reply.json.comment.parentId === mention.json.comment.id
    && reply.json.comment.seriesId === 9001);
  check("mobile v12 commentEdit own only",
    (await mob("act", aTok, { kind: "commentEdit",
      payload: { id: mention.json.comment.id, body: "Halo @bob (edit)" } })).ok
    && !(await mob("act", bTok, { kind: "commentEdit",
      payload: { id: mention.json.comment.id, body: "bajak" } })).ok);
  check("mobile v12 mentionSearch + composer flags",
    (await mob("mentionSearch", aTok, { query: "bo" })).json.users
      .some((u: any) => u.username === "bob")
    && (await mob("composer", aTok)).json.gifEnabled === false
    && !(await mob("act", aTok, { kind: "gifSearch", payload: { query: "cat" } })).ok);

  // Moments: buat, komentar moment, like, hapus orang lain ditolak, early tak bocor.
  const moment = await mob("act", aTok, { kind: "moment",
    payload: { seriesId: 9001, chapterId: 9001, pageIndex: 0, note: "Panel keren" } });
  const momentList = await mob("moments", bTok, { seriesId: 9001 });
  const momentId = momentList.json.moments.find((m: any) => m.note === "Panel keren")?.id;
  check("mobile v12 moment create + list with author badges",
    moment.ok && momentId > 0
    && Array.isArray(momentList.json.moments[0].author.badges));
  const mComment = await mob("commentPost", bTok, { momentId, body: "Komentar moment" });
  check("mobile v12 moment comments",
    mComment.ok && (await mob("comments", aTok, { momentId })).json.comments
      .some((c: any) => c.body === "Komentar moment")
    && (await mob("moments", aTok, { seriesId: 9001 })).json.moments
      .find((m: any) => m.id === momentId)?.commentCount === 1);
  check("mobile v12 moment like + delete other rejected",
    (await mob("act", bTok, { kind: "likeMoment", payload: { id: momentId } })).ok
    && !(await mob("act", bTok, { kind: "momentDelete", payload: { id: momentId } })).ok);
  check("mobile v12 moment on early chapter rejected for free user",
    !(await mob("act", aTok, { kind: "moment",
      payload: { seriesId: 9001, chapterId: 9002, note: "bocor" } })).ok);
  check("mobile v12 moment delete own cascades comments",
    (await mob("act", aTok, { kind: "momentDelete", payload: { id: momentId } })).ok
    && (await mob("comments", aTok, { momentId })).status === 404);

  // Avatar/banner: tipe salah ditolak, PNG valid diterima.
  check("mobile v12 avatar wrong type rejected, valid accepted",
    !(await mob("act", aTok, { kind: "avatarUpload",
      payload: { mimeType: "image/jpeg", dataBase64: pngB64() } })).ok
    && (await mob("act", aTok, { kind: "avatarUpload",
      payload: { mimeType: "image/png", dataBase64: pngB64() } })).ok
    && !!(await mob("me", aTok)).json.user.avatarUrl);
  check("mobile v12 profile banner upload",
    (await mob("act", aTok, { kind: "profileBannerUpload",
      payload: { mimeType: "image/png", dataBase64: pngB64() } })).ok
    && !!(await mob("me", aTok)).json.user.bannerUrl);

  // Tema 9 + pref akun; badge catalog + equip earned/locked.
  const themes = await mob("themes", aTok);
  check("mobile v12 nine site themes with tokens",
    themes.json.themes.length === 9
    && themes.json.themes[0].name === "Classic" && !!themes.json.themes[0].accent);
  check("mobile v12 theme pref set + invalid rejected",
    (await mob("act", aTok, { kind: "pref", payload: { key: "theme", value: "Jade" } })).ok
    && (await mob("me", aTok)).json.user.theme === "Jade"
    && !(await mob("act", aTok, { kind: "pref", payload: { key: "theme", value: "Nope" } })).ok);
  const badges = await mob("badges", aTok);
  check("mobile v12 badge catalog + slots",
    badges.ok && badges.json.catalog.length >= 30 && badges.json.slotLimit === 2);
  check("mobile v12 equip locked badge rejected, earned accepted",
    !(await mob("act", aTok, { kind: "pref",
      payload: { key: "equippedBadges", value: "superstar" } })).ok
    && (await mob("act", aTok, { kind: "pref",
      payload: { key: "equippedBadges", value: "keyboard-warrior" } })).ok
    && (await mob("me", aTok)).json.user.badges
      .some((b: any) => b.id === "keyboard-warrior" && b.tierName));

  // Grup: buat, invite, terima, role, posting, emoji, request uploader.
  const grp = await mob("act", aTok, { kind: "createGroup",
    payload: { name: "Grup Tes V12", description: "grup tes", type: "Friends" } });
  const grpId = (await mob("extras", aTok)).json.groups
    .find((g: any) => g.name === "Grup Tes V12")?.id;
  check("mobile v12 create group + invite + accept + role",
    grp.ok && grpId > 0
    && (await mob("act", aTok, { kind: "groupInvite",
      payload: { groupId: grpId, username: "bob", role: "Member" } })).ok);
  const inviteId = (await mob("extras", bTok)).json.groupInvites
    .find((i: any) => i.groupId === grpId)?.id;
  check("mobile v12 group invite accept + promote + post + detail",
    inviteId > 0
    && (await mob("act", bTok, { kind: "groupInviteRespond",
      payload: { id: inviteId, accept: true } })).ok
    && (await mob("act", aTok, { kind: "groupRole",
      payload: { groupId: grpId, userId: bobId, role: "Administrator" } })).ok
    && (await mob("act", bTok, { kind: "groupPost",
      payload: { groupId: grpId, title: "Halo grup", body: "posting grup" } })).ok
    && (await mob("group", aTok, { groupId: grpId })).json.posts
      .some((x: any) => x.title === "Halo grup")
    && (await mob("group", aTok, { groupId: grpId })).json.members
      .some((m: any) => m.role === "Administrator"));
  check("mobile v12 group emoji upload by leader + composer lists it",
    (await mob("act", aTok, { kind: "groupEmojiUpload",
      payload: { groupId: grpId, name: "wave_cat", mimeType: "image/png", dataBase64: pngB64() } })).ok
    && (await mob("composer", aTok, { groupId: grpId })).json.groupEmojis
      .some((e: any) => e.shortcode === ":wave_cat:"));
  check("mobile v12 request uploader group",
    (await mob("act", cTok, { kind: "requestUploaderGroup",
      payload: { name: "Scan Tes V12", description: "kami menerjemahkan manga" } })).ok);

  // Offline/TTS gate Premium; Premium dimatikan admin = terbuka.
  check("mobile v12 offline/listen premium gate for free user",
    !(await mob("act", aTok, { kind: "offlineDownload", payload: { chapterId: 9001 } })).ok
    && !(await mob("act", aTok, { kind: "listen", payload: { chapterId: 9010 } })).ok);
  sqlite.exec(`INSERT INTO site_settings (key,value) VALUES ('premiumEnabled','0')
    ON CONFLICT(key) DO UPDATE SET value='0'`);
  const offlineOff = await mob("act", aTok, { kind: "offlineDownload", payload: { chapterId: 9001 } });
  sqlite.exec(`UPDATE site_settings SET value='1' WHERE key='premiumEnabled'`);
  check("mobile v12 offline stays blocked when premium feature off (web parity)",
    !offlineOff.ok);

  // Profil publik + extras kaya + act terlarang tetap tertutup.
  const prof = await mob("profile", aTok, { username: "bob" });
  check("mobile v12 public profile with badges/groups",
    prof.ok && prof.json.user.username === "bob"
    && Array.isArray(prof.json.user.badges) && Array.isArray(prof.json.groups));
  const ex2 = await mob("extras", aTok);
  check("mobile v12 extras rich (comments/polls/emojis/themes)",
    Array.isArray(ex2.json.comments) && Array.isArray(ex2.json.polls)
    && Array.isArray(ex2.json.siteEmojis) && ex2.json.themes.length === 9
    && ex2.json.users[0].badges !== undefined);
  check("mobile v12 publish/admin act kinds still blocked",
    (await mob("act", aTok, { kind: "createSeries", payload: {} })).status === 400
    && (await mob("act", aTok, { kind: "createChapter", payload: {} })).status === 400
    && (await mob("act", aTok, { kind: "siteEmojiUpload", payload: {} })).status === 400
    && (await mob("act", aTok, { kind: "deleteAccount", payload: {} })).status === 400);
  // Bersihkan fixture blok ini supaya fixture lama di bawah (id grup
  // eksplisit, hitungan katalog) tidak tabrakan.
  sqlite.exec(`DELETE FROM group_emojis WHERE group_id=${grpId};
    DELETE FROM group_posts WHERE group_id=${grpId};
    DELETE FROM group_invites WHERE group_id=${grpId};
    DELETE FROM group_members WHERE group_id=${grpId};
    DELETE FROM groups_tbl WHERE id=${grpId};
    DELETE FROM uploader_group_applications WHERE name='Scan Tes V12';
    DELETE FROM chapters WHERE id=9010; DELETE FROM series WHERE id=9002;
    DELETE FROM characters WHERE id=9001;
    DELETE FROM prefs WHERE key IN ('theme','equippedBadges')
      AND user_id IN (SELECT id FROM users WHERE username='alice');
    UPDATE users SET avatar_blob_key=NULL, banner_blob_key=NULL
      WHERE username='alice';`);
}


// --- mobile upload: group-only Uploader+ (op upload* khusus) ---
{
  const mob = async (op: string, token = "", payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token, payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  const aTok = (await mob("login", "", { identifier: "alice", password: STRONG, deviceName: "upload alice" })).json.token;
  const bTok = (await mob("login", "", { identifier: "bob", password: STRONG, deviceName: "upload bob" })).json.token;
  const cTok = (await mob("login", "", { identifier: "carol", password: STRONG, deviceName: "upload carol" })).json.token;
  const pngB64 = Buffer.from([
    0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,13,0x49,0x48,0x44,0x52,
    0,0,0,16,0,0,0,16,8,6,0,0,0,0,0,0,0]).toString("base64");
  // Alice Leader grup Uploader, Bob Member biasa di grup yang sama,
  // Carol tanpa grup upload sama sekali.
  sqlite.query(`INSERT INTO groups_tbl (name,description,hue,type,owner_id,created_at)
    VALUES ('Upload Tes Scans','d',1,'Uploader',?,?)`).run(aliceId, Date.now());
  const upGid = (sqlite.query("SELECT id FROM groups_tbl WHERE name='Upload Tes Scans'").get() as any).id;
  sqlite.query("INSERT INTO group_members (group_id,user_id,role,joined_at) VALUES (?,?,'Leader',?)").run(upGid, aliceId, Date.now());
  sqlite.query("INSERT INTO group_members (group_id,user_id,role,joined_at) VALUES (?,?,'Member',?)").run(upGid, bobId, Date.now());

  const infoA = await mob("uploadInfo", aTok);
  const infoC = await mob("uploadInfo", cTok);
  check("mobile uploadInfo: uploader canUpload+limits, non-uploader cannot",
    infoA.ok && infoA.json.canUpload === true
    && infoA.json.groups.some((g: any) => g.id === upGid && g.role === "Leader")
    && infoA.json.limits.chapterMaxPages > 0
    && infoA.json.limits.coverMaxBytes === 4000000
    && infoA.json.types.includes("Novel")
    && infoC.ok && infoC.json.canUpload === false && infoC.json.groups.length === 0);
  check("mobile upload guest 401",
    (await mob("uploadInfo", "")).status === 401
    && (await mob("uploadCreateSeries", "", { title: "Guest Seri" })).status === 401);
  check("mobile upload non-uploader + plain Member 403 (group-only)",
    (await mob("uploadCreateSeries", cTok, { title: "Seri Carol" })).status === 403
    && (await mob("uploadCreateSeries", bTok, { title: "Seri Bob", groupId: upGid })).status === 403
    && (await mob("uploadPage", bTok, { groupId: upGid, uploadId: "bobup",
      index: 0, mimeType: "image/png", dataBase64: pngB64 })).status === 403
    && (await mob("uploadCreateChapter", cTok,
      { seriesId: 9001, number: 9, pageKeys: [] })).status === 403
    && !sqlite.query("SELECT id FROM series WHERE title IN ('Seri Carol','Seri Bob')").get());
  check("mobile upload sourceType user/official ditolak non-admin",
    (await mob("uploadCreateSeries", aTok,
      { title: "Seri Sendiri", sourceType: "user" })).status === 403
    && (await mob("uploadCreateSeries", aTok,
      { title: "Seri Official", sourceType: "official" })).status === 403);

  // Buat seri komik + cover dari app (alice belum trusted -> review).
  const made = await mob("uploadCreateSeries", aTok, {
    title: "Upload App Manga", type: "Manga", status: "Ongoing",
    genres: "Action", tags: "", synopsis: "Dari app", author: "Penulis",
    artist: "Artis", year: 2026, groupId: upGid,
    coverMimeType: "image/png", coverDataBase64: pngB64,
    candidateCoverUrl: "https://evil.example.com/x.png",
    externalSource: "Spoof" });
  const madeRow = sqlite.query(
    "SELECT approved,group_id,cover_blob_key,external_source FROM series WHERE title='Upload App Manga'").get() as any;
  // Cover manual menang: candidateCoverUrl jahat diabaikan (tidak
  // di-fetch), externalSource kini label kandidat yang disimpan.
  check("mobile uploadCreateSeries ok, cover manual menang atas candidate URL",
    made.ok && made.json.seriesId > 0 && made.json.series.coverUrl
    && madeRow.group_id === upGid && madeRow.approved === 0
    && !!madeRow.cover_blob_key && madeRow.external_source === "Spoof");
  check("mobile uploadCreateSeries cover bukan gambar ditolak",
    !(await mob("uploadCreateSeries", aTok, { title: "Cover Rusak",
      groupId: upGid, coverMimeType: "image/png",
      coverDataBase64: Buffer.from("bukan gambar").toString("base64") })).ok
    && !sqlite.query("SELECT id FROM series WHERE title='Cover Rusak'").get());

  // Halaman chapter: upload per file lalu createChapter.
  const page0 = await mob("uploadPage", aTok, { groupId: upGid,
    uploadId: "appup1", index: 0, mimeType: "image/png", dataBase64: pngB64 });
  const page1 = await mob("uploadPage", aTok, { groupId: upGid,
    uploadId: "appup1", index: 1, mimeType: "image/png", dataBase64: pngB64 });
  check("mobile uploadPage ok + pageKey milik uploader",
    page0.ok && page1.ok
    && page0.json.pageKey.includes("chapter-pages/" + aliceId + "/appup1/0")
    && !!page0.json.url);
  check("mobile uploadPage mime/magic/index salah ditolak",
    !(await mob("uploadPage", aTok, { groupId: upGid, uploadId: "appup1",
      index: 2, mimeType: "image/svg+xml", dataBase64: pngB64 })).ok
    && !(await mob("uploadPage", aTok, { groupId: upGid, uploadId: "appup1",
      index: 2, mimeType: "image/jpeg", dataBase64: pngB64 })).ok
    && !(await mob("uploadPage", aTok, { groupId: upGid, uploadId: "appup1",
      index: 99999, mimeType: "image/png", dataBase64: pngB64 })).ok
    && (await mob("uploadPage", aTok, { groupId: upGid, chapterId: 9001,
      uploadId: "appup1", index: 2, mimeType: "image/png",
      dataBase64: pngB64 })).status === 400);
  const chMade = await mob("uploadCreateChapter", aTok, {
    seriesId: made.json.seriesId, number: 1, title: "Bab App",
    groupId: upGid, intent: "publish",
    pageKeys: [page0.json.pageKey, page1.json.pageKey] });
  check("mobile uploadCreateChapter gambar -> review (belum trusted), halaman terurut",
    chMade.ok && chMade.json.chapter.status === "review"
    && chMade.json.chapter.pages === 2
    && chMade.json.chapter.groupId === upGid
    && (sqlite.query("SELECT COUNT(*) AS n FROM chapter_pages WHERE chapter_id=?")
      .get(chMade.json.chapterId) as any).n === 2);
  check("mobile uploadCreateChapter pageKey orang lain/dobel/nomor invalid ditolak",
    !(await mob("uploadCreateChapter", aTok, { seriesId: made.json.seriesId,
      number: 2, groupId: upGid,
      pageKeys: ["chapter-pages/" + bobId + "/appup1/0.png"] })).ok
    && !(await mob("uploadCreateChapter", aTok, { seriesId: made.json.seriesId,
      number: 2, groupId: upGid,
      pageKeys: [page0.json.pageKey, page0.json.pageKey] })).ok
    && (await mob("uploadCreateChapter", aTok, { seriesId: made.json.seriesId,
      number: -1, groupId: upGid, pageKeys: [page0.json.pageKey] })).status === 400
    && !(await mob("uploadCreateChapter", aTok, { seriesId: made.json.seriesId,
      number: 2, groupId: upGid, pageKeys: [] })).ok);

  // Novel: seri + chapter teks (HTML disanitasi handler web).
  const novel = await mob("uploadCreateSeries", aTok, {
    title: "Upload App Novel", type: "Novel", genres: "Fantasy",
    author: "Penulis", groupId: upGid });
  const novelCh = await mob("uploadCreateChapter", aTok, {
    seriesId: novel.json.seriesId, number: 1, title: "Bab Novel App",
    groupId: upGid, intent: "draft",
    content: "<p>Halo <b>dunia</b>.</p><script>alert(1)</script>" });
  const novelRow = sqlite.query("SELECT content,status FROM chapters WHERE id=?")
    .get(novelCh.json.chapterId) as any;
  check("mobile upload novel draft + HTML tersanitasi",
    novel.ok && novelCh.ok && novelCh.json.chapter.status === "draft"
    && novelRow.content.includes("Halo") && !novelRow.content.includes("<script"));
  check("mobile upload novel kosong ditolak",
    !(await mob("uploadCreateChapter", aTok, { seriesId: novel.json.seriesId,
      number: 2, groupId: upGid, content: "   " })).ok);

  // Antrean: info memuat queue; update draft->ready, publish-ready,
  // delete chapter antrean; chapter orang lain tidak bisa diubah.
  const infoQ = await mob("uploadInfo", aTok);
  check("mobile uploadInfo queue + mySeries",
    infoQ.json.queue.some((c: any) => c.id === novelCh.json.chapterId
      && c.seriesTitle === "Upload App Novel")
    && infoQ.json.mySeries.some((x: any) => x.id === made.json.seriesId));
  check("mobile uploadUpdateChapter orang lain ditolak",
    !(await mob("uploadUpdateChapter", bTok,
      { id: novelCh.json.chapterId, intent: "ready", groupId: upGid })).ok);
  check("mobile uploadUpdateChapter draft->ready + publishReady -> review",
    (await mob("uploadUpdateChapter", aTok,
      { id: novelCh.json.chapterId, intent: "ready", groupId: upGid }))
      .json.chapter.status === "ready"
    && (await mob("uploadPublishReady", aTok, { groupId: upGid })).ok
    && (sqlite.query("SELECT status FROM chapters WHERE id=?")
      .get(novelCh.json.chapterId) as any).status === "review");
  check("mobile uploadDeleteChapter antrean sendiri ok, orang lain ditolak",
    !(await mob("uploadDeleteChapter", bTok, { id: chMade.json.chapterId })).ok
    && (await mob("uploadDeleteChapter", aTok, { id: chMade.json.chapterId })).ok
    && !sqlite.query("SELECT id FROM chapters WHERE id=?").get(chMade.json.chapterId));
  // Act generik tetap tertutup untuk publish (hanya op upload*).
  check("mobile act generik createSeries/createChapter tetap 400",
    (await mob("act", aTok, { kind: "createSeries", payload: {} })).status === 400
    && (await mob("act", aTok, { kind: "chapterPageUpload", payload: {} })).status === 400);

  // Bersihkan fixture blok ini.
  sqlite.exec(`DELETE FROM chapter_pages WHERE chapter_id IN
      (SELECT id FROM chapters WHERE series_id IN
        (SELECT id FROM series WHERE title LIKE 'Upload App%'));
    DELETE FROM chapters WHERE series_id IN
      (SELECT id FROM series WHERE title LIKE 'Upload App%');
    DELETE FROM series WHERE title LIKE 'Upload App%';
    DELETE FROM group_members WHERE group_id=${upGid};
    DELETE FROM groups_tbl WHERE id=${upGid};`);
}


// --- mobile fase7 edit-series: update/art/karakter + integrations
// + announcement home + edit halaman chapter existing ---
{
  const mob = async (op: string, token = "", payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token, payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  const aTok = (await mob("login", "", { identifier: "alice", password: STRONG, deviceName: "fase7 alice" })).json.token;
  const bTok = (await mob("login", "", { identifier: "bob", password: STRONG, deviceName: "fase7 bob" })).json.token;
  const cTok = (await mob("login", "", { identifier: "carol", password: STRONG, deviceName: "fase7 carol" })).json.token;
  const admTok = (await mob("login", "", { identifier: "admin1", password: STRONG, deviceName: "fase7 admin" })).json.token;
  const pngB64 = Buffer.from([
    0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,13,0x49,0x48,0x44,0x52,
    0,0,0,16,0,0,0,16,8,6,0,0,0,0,0,0,0]).toString("base64");
  sqlite.query(`INSERT INTO groups_tbl (name,description,hue,type,owner_id,created_at)
    VALUES ('Fase7 Scans','d',1,'Uploader',?,?)`).run(aliceId, Date.now());
  const gid = (sqlite.query("SELECT id FROM groups_tbl WHERE name='Fase7 Scans'").get() as any).id;
  sqlite.query("INSERT INTO group_members (group_id,user_id,role,joined_at) VALUES (?,?,'Leader',?)").run(gid, aliceId, Date.now());
  sqlite.query("INSERT INTO group_members (group_id,user_id,role,joined_at) VALUES (?,?,'Member',?)").run(gid, bobId, Date.now());
  const made = await mob("uploadCreateSeries", aTok, {
    title: "Fase7 Edit Manga", type: "Manga", status: "Ongoing",
    genres: "Action", synopsis: "Awal", author: "Penulis", artist: "Artis",
    year: 2025, groupId: gid,
    coverMimeType: "image/png", coverDataBase64: pngB64 });
  const sid = made.json.seriesId;
  sqlite.query("UPDATE series SET featured=1 WHERE id=?").run(sid);

  check("mobile fase7 guest 401 keempat op edit",
    (await mob("uploadUpdateSeries", "", { id: sid, title: "X" })).status === 401
    && (await mob("uploadSeriesArt", "", { seriesId: sid, kind: "cover", remove: true })).status === 401
    && (await mob("uploadCharacterSave", "", { seriesId: sid, name: "X" })).status === 401
    && (await mob("uploadCharacterDelete", "", { seriesId: sid, characterId: 1 })).status === 401);
  check("mobile fase7 non-manager (Member biasa + tanpa grup) 403",
    (await mob("uploadUpdateSeries", bTok, { id: sid, title: "Bob Edit" })).status === 403
    && (await mob("uploadSeriesArt", cTok, { seriesId: sid, kind: "cover", remove: true })).status === 403
    && (await mob("uploadCharacterSave", bTok, { seriesId: sid, name: "Bob Char" })).status === 403
    && (await mob("uploadCharacterDelete", cTok, { seriesId: sid, characterId: 1 })).status === 403
    && (sqlite.query("SELECT title FROM series WHERE id=?").get(sid) as any).title === "Fase7 Edit Manga");

  const edited = await mob("uploadUpdateSeries", aTok, {
    id: sid, title: "Fase7 Edit Manga Kai", altTitles: ["F7 Kai", "Fase Tujuh"],
    type: "Manhwa", status: "Completed", author: "Penulis Baru",
    artist: "Artis Baru", genres: ["Action", "Drama"], tags: "School,Revenge",
    year: 2026, demographic: "Shounen", contentRating: "Safe",
    adult: false, synopsis: "Sinopsis baru", externalSource: "Manual",
    approved: true, featured: false, hidden: true, trendingPin: true,
    groupId: 99999, uploaderId: bobId });
  const erow = sqlite.query(
    "SELECT title,type,status,genres,approved,featured,hidden,trending_pin,group_id,uploader_id FROM series WHERE id=?")
    .get(sid) as any;
  check("mobile fase7 manager edit series ok, field admin tidak berubah",
    edited.ok && edited.json.series.title === "Fase7 Edit Manga Kai"
    && edited.json.series.genres.includes("Drama")
    && erow.type === "Manhwa" && erow.status === "Completed"
    && erow.approved === 0 && erow.featured === 1 && erow.hidden === 0
    && erow.trending_pin === 0 && erow.group_id === gid
    && erow.uploader_id === aliceId);
  check("mobile fase7 admin edit series ok + seri tak ada 404",
    (await mob("uploadUpdateSeries", admTok,
      { id: sid, synopsis: "Sinopsis admin" })).ok
    && (await mob("uploadUpdateSeries", aTok,
      { id: 987654, title: "Tidak Ada" })).status === 404);

  const char1 = await mob("uploadCharacterSave", aTok, {
    seriesId: sid, name: "Hero F7", role: "Main",
    description: "Tokoh utama", imageMimeType: "image/png",
    imageDataBase64: pngB64 });
  const cid = char1.json.characterId;
  check("mobile fase7 karakter tambah + gambar, duplikat ditolak",
    char1.ok && cid > 0 && !!char1.json.character.imageUrl
    && !(await mob("uploadCharacterSave", aTok,
      { seriesId: sid, name: "hero f7", role: "Supporting" })).ok);
  const charEdit = await mob("uploadCharacterSave", aTok, {
    seriesId: sid, characterId: cid, name: "Hero F7 Kai",
    role: "Supporting", description: "Diubah", removeImage: true });
  check("mobile fase7 karakter edit + removeImage",
    charEdit.ok && charEdit.json.character.name === "Hero F7 Kai"
    && charEdit.json.character.role === "Supporting"
    && charEdit.json.character.imageUrl === null);
  check("mobile fase7 karakter hapus: non-manager 403, manager ok",
    (await mob("uploadCharacterDelete", bTok,
      { seriesId: sid, characterId: cid })).status === 403
    && (await mob("uploadCharacterDelete", aTok,
      { seriesId: sid, characterId: cid })).ok
    && !sqlite.query("SELECT id FROM characters WHERE id=?").get(cid));
  // Karakter untuk cek mySeries di bawah.
  await mob("uploadCharacterSave", aTok,
    { seriesId: sid, name: "Side F7", role: "Supporting", description: "Sampingan" });

  const banner = await mob("uploadSeriesArt", aTok, {
    seriesId: sid, kind: "banner", mimeType: "image/png", dataBase64: pngB64 });
  check("mobile fase7 art banner upload + kind/mime salah ditolak",
    banner.ok && !!banner.json.bannerUrl && !!banner.json.coverUrl
    && (await mob("uploadSeriesArt", aTok,
      { seriesId: sid, kind: "poster", remove: true })).status === 400
    && !(await mob("uploadSeriesArt", aTok, { seriesId: sid, kind: "cover",
      mimeType: "image/gif", dataBase64: pngB64 })).ok);
  const artRemoved = await mob("uploadSeriesArt", aTok,
    { seriesId: sid, kind: "cover", remove: true });
  const bannerRemoved = await mob("uploadSeriesArt", admTok,
    { seriesId: sid, kind: "banner", remove: true });
  check("mobile fase7 art cover/banner remove (manager + admin)",
    artRemoved.ok && artRemoved.json.coverUrl === null
    && bannerRemoved.ok && bannerRemoved.json.bannerUrl === null);

  const info = await mob("uploadInfo", aTok);
  const mine = info.json.mySeries.find((x: any) => x.id === sid);
  check("mobile fase7 uploadInfo mySeries field edit + characters",
    !!mine && mine.altTitles.includes("F7 Kai")
    && mine.genres.includes("Action") && mine.tags.includes("School")
    && mine.synopsis === "Sinopsis admin" && mine.author === "Penulis Baru"
    && mine.artist === "Artis Baru" && mine.year === 2026
    && mine.demographic === "Shounen" && mine.contentRating === "Safe"
    && mine.aiAssistance === "" && mine.externalSource === "Manual"
    && mine.bannerUrl === null && mine.adult === false
    && mine.characters.length === 1
    && mine.characters[0].name === "Side F7"
    && mine.characters[0].description === "Sampingan"
    && "imageUrl" in mine.characters[0]);

  // Edit halaman chapter existing: uploadPage chapterId + pageItems.
  const pg0 = await mob("uploadPage", aTok, { groupId: gid,
    uploadId: "f7ch1", index: 0, mimeType: "image/png", dataBase64: pngB64 });
  const ch = await mob("uploadCreateChapter", aTok, {
    seriesId: sid, number: 1, title: "Bab F7", groupId: gid,
    intent: "draft", pageKeys: [pg0.json.pageKey] });
  const pgNew = await mob("uploadPage", aTok, { chapterId: ch.json.chapterId,
    uploadId: "f7ch1edit", index: 0, mimeType: "image/png", dataBase64: pngB64 });
  const chEdited = await mob("uploadUpdateChapter", aTok, {
    id: ch.json.chapterId, groupId: gid, intent: "keep",
    pageItems: [{ key: pgNew.json.pageKey }] });
  check("mobile fase7 edit halaman chapter existing via uploadPage+pageItems",
    pgNew.ok && pgNew.json.chapterId === ch.json.chapterId
    && chEdited.ok && chEdited.json.chapter.pages === 1
    && (sqlite.query("SELECT blob_key FROM chapter_pages WHERE chapter_id=?")
      .get(ch.json.chapterId) as any).blob_key === pgNew.json.pageKey
    && !(await mob("uploadPage", bTok, { chapterId: ch.json.chapterId,
      uploadId: "f7bob", index: 0, mimeType: "image/png",
      dataBase64: pngB64 })).ok);

  check("mobile fase7 act generik edit/hapus/kandidat tetap 400",
    (await mob("act", aTok, { kind: "updateSeries", payload: { id: sid } })).status === 400
    && (await mob("act", aTok, { kind: "deleteSeries", payload: { id: sid } })).status === 400
    && (await mob("act", aTok, { kind: "searchCandidates", payload: { query: "x" } })).status === 400
    && (await mob("act", aTok, { kind: "coverUpload", payload: { seriesId: sid } })).status === 400);

  const links = await mob("act", aTok, { kind: "integrationsSave",
    payload: { links: { anilist: "alice_f7", website: "https://example.com/alice",
      evil: "x", discord: "alice.f7" } } });
  const meAfter = await mob("me", aTok);
  check("mobile fase7 integrationsSave whitelist + me.links, invalid ditolak",
    links.ok && meAfter.json.user.links.anilist === "alice_f7"
    && meAfter.json.user.links.website === "https://example.com/alice"
    && !("evil" in meAfter.json.user.links)
    && !(await mob("act", aTok, { kind: "integrationsSave",
      payload: { links: { website: "http://example.com" } } })).ok
    && !(await mob("act", aTok, { kind: "integrationsSave",
      payload: { links: { anilist: "a b<script>" } } })).ok
    && (await mob("act", "", { kind: "integrationsSave",
      payload: { links: {} } })).status === 401);

  const setSetting = (k: string, v: string) => sqlite.query(
    "INSERT INTO site_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(k, v);
  setSetting("announcement", "Pengumuman F7"); setSetting("announcementOn", "1");
  setSetting("rulesText", "Aturan F7"); setSetting("guideText", "Panduan F7");
  setSetting("footerText", "Footer F7");
  const homeGuest = await mob("home", "");
  const extrasF7 = await mob("extras", aTok);
  check("mobile fase7 home guest announcement/docs + extras site sama",
    homeGuest.ok && homeGuest.json.announcement === "Pengumuman F7"
    && homeGuest.json.announcementOn === true
    && homeGuest.json.rulesText === "Aturan F7"
    && homeGuest.json.guideText === "Panduan F7"
    && homeGuest.json.footerText === "Footer F7"
    && extrasF7.json.site.announcement === "Pengumuman F7"
    && extrasF7.json.site.rulesText === "Aturan F7");
  sqlite.exec(`DELETE FROM site_settings WHERE key IN
      ('announcement','announcementOn','rulesText','guideText','footerText');
    DELETE FROM prefs WHERE key='integrations' AND user_id=${aliceId};
    DELETE FROM chapter_pages WHERE chapter_id IN
      (SELECT id FROM chapters WHERE series_id=${sid});
    DELETE FROM chapters WHERE series_id=${sid};
    DELETE FROM characters WHERE series_id=${sid};
    DELETE FROM series WHERE id=${sid};
    DELETE FROM group_members WHERE group_id=${gid};
    DELETE FROM groups_tbl WHERE id=${gid};`);
}

// --- reset password via link email: hash tersimpan, sekali pakai,
// kedaluwarsa, anti-enumerasi, email belum terhubung jujur ---
{
  const resetTok0 = await register("resetme");
  const forgot = async (email: string) => call("auth",
    { mode: "forgot", username: "", email, password: "", confirmPassword: "",
      code: "", token: "", ...(await solveCaptcha()) });
  // Email belum terhubung: pesan jujur, bukan pura-pura terkirim.
  const unconfigured = await forgot("resetme@example.com");
  check("forgot without email config fails honestly",
    !unconfigured.ok && /not connected/i.test(unconfigured.message));
  // Hubungkan Brevo palsu: tangkap request-nya, jangan keluar jaringan.
  const setSetting = (k: string, v: string) => sqlite.query(
    "INSERT INTO site_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(k, v);
  setSetting("emailProvider", "brevo"); setSetting("emailApiKey", "test-key");
  setSetting("emailSenderEmail", "noreply@example.com");
  setSetting("siteUrl", "https://suica.example.com");
  const sentMail: any[] = [];
  const realFetch = globalThis.fetch;
  let mailStatus = 201;
  globalThis.fetch = (async (url: any, init: any) => {
    sentMail.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    return new Response("{}", { status: mailStatus });
  }) as any;
  try {
    const known = await forgot("resetme@example.com");
    const unknown = await forgot("nobody@example.com");
    check("forgot is anti-enumeration (same answer, mail only for real account)",
      known.ok && unknown.ok && known.message === unknown.message
      && sentMail.length === 1
      && sentMail[0].body.to[0].email === "resetme@example.com");
    const link = /https:\/\/suica\.example\.com\/reset-password\?token=([A-Za-z0-9_-]+)/
      .exec(sentMail[0].body.textContent)?.[1] || "";
    const stored = (sqlite.query(
      "SELECT value FROM prefs WHERE user_id=? AND key='resetTokenHash'")
      .get(userId("resetme")) as any)?.value || "";
    check("reset link carries a token; only its hash is stored",
      link.length >= 32 && stored.length === 64 && stored !== link
      && !(await boot(resetTok0)).prefs.resetTokenHash);
    const tryReset = (token: string, password = "Newpass-456") => call("auth",
      { mode: "resetLink", username: "", email: "", password,
        confirmPassword: password, code: "", token });
    check("reset link rejects a wrong token",
      !(await tryReset("A".repeat(43))).ok);
    const info = await call("auth", { mode: "resetInfo", username: "",
      email: "", password: "", confirmPassword: "", code: "", token: link });
    check("resetInfo names the account (masked email) before reset",
      info.ok && JSON.parse(info.data).username === "resetme"
      && JSON.parse(info.data).emailMasked === "r***@example.com");
    const done = await tryReset(link);
    check("reset link sets the new password without auto sign-in",
      done.ok && !done.token && !(await boot(resetTok0)).me);
    check("reset link is single-use", !(await tryReset(link, "Other-789x")).ok);
    check("old password no longer works, new one does",
      !(await login("resetme")).ok && (await login("resetme", "Newpass-456")).ok);
    // Kedaluwarsa: minta link baru lalu mundurkan expiry-nya.
    await forgot("resetme@example.com");
    const link2 = /token=([A-Za-z0-9_-]+)/
      .exec(sentMail[sentMail.length - 1].body.textContent)?.[1] || "";
    sqlite.query("UPDATE prefs SET value=? WHERE user_id=? AND key='resetTokenExp'")
      .run(String(Date.now() - 1000), userId("resetme"));
    check("expired reset link is rejected", link2.length >= 32
      && !(await tryReset(link2, "Other-789x")).ok);
    // Forgot mobile: captcha slider + anti-enumerasi persis web.
    const mob = async (op: string, payload: unknown = {}) => {
      const r = await call("mobileApi", { op, token: "", payload: JSON.stringify(payload) });
      return { ...r, json: r.data ? JSON.parse(r.data) : null };
    };
    const solveMob = async () => {
      const c = await mob("captcha");
      await Bun.sleep(850);
      return { captchaId: c.json.id, captchaHoneypot: "", captchaHoldMs: 600 };
    };
    check("mobile forgot without captcha rejected",
      !(await mob("forgot", { email: "resetme@example.com" })).ok);
    const mailBefore = sentMail.length;
    const mKnown = await mob("forgot",
      { email: "resetme@example.com", ...(await solveMob()) });
    const mUnknown = await mob("forgot",
      { email: "nobody@example.com", ...(await solveMob()) });
    check("mobile forgot is anti-enumeration (same answer, mail only for real account)",
      mKnown.ok && mUnknown.ok && mKnown.message === mUnknown.message
      && sentMail.length === mailBefore + 1
      && sentMail[sentMail.length - 1].body.to[0].email === "resetme@example.com");
    // Provider Resend: endpoint + Bearer + from "Nama <email>", html+text.
    setSetting("emailProvider", "resend"); setSetting("emailResendApiKey", "re_test");
    const mailBeforeResend = sentMail.length;
    const resendForgot = await forgot("alice@example.com"); // email lain: kuota forgot resetme sudah habis di kasus Brevo
    const rm = sentMail[sentMail.length - 1];
    check("resend provider sends reset link via api.resend.com",
      resendForgot.ok && sentMail.length === mailBeforeResend + 1
      && rm.url === "https://api.resend.com/emails"
      && rm.headers.authorization === "Bearer re_test"
      && rm.body.from === "Suica <noreply@example.com>"
      && rm.body.to[0] === "alice@example.com"
      && /reset-password\?token=/.test(rm.body.text) && /Reset password/.test(rm.body.html));
    // Error Resend tampil jelas di test email admin (kuota 429).
    mailStatus = 429;
    const quotaTest = await call("admin", { token: adminTok, kind: "emailTest",
      payload: JSON.stringify({ to: "admin1@example.com" }) });
    check("resend quota error surfaces in admin test email",
      !quotaTest.ok && /Resend rejected.*429/.test(quotaTest.message)
      && /100 emails\/day/.test(quotaTest.message));
    mailStatus = 201;
    const okTest = await call("admin", { token: adminTok, kind: "emailTest",
      payload: JSON.stringify({ to: "admin1@example.com" }) });
    check("resend test email reports success via Resend",
      okTest.ok && /via Resend/.test(okTest.message));
    // Key Resend tersimpan masked, tidak bocor ke adminData.
    const adminDataResend = JSON.parse((await call("adminData", { token: adminTok })).data);
    check("resend api key is masked in adminData",
      adminDataResend.settings.emailResendApiKey.has === true
      && !JSON.stringify(adminDataResend.settings).includes("re_test"));
  } finally {
    globalThis.fetch = realFetch;
    for (const k of ["emailProvider", "emailApiKey", "emailResendApiKey", "emailSenderEmail", "siteUrl"])
      sqlite.query("DELETE FROM site_settings WHERE key=?").run(k);
  }
}

// --- adult gate ---
sqlite.exec(`INSERT INTO series (id,title,type,status,genres,tags,synopsis,author,artist,year,hue,adult,approved,created_at,updated_at)
  VALUES (1,'Adult Tale','Manga','Ongoing','Romance','18+','secret','A','B',2024,1,1,1,${Date.now()},${Date.now()}),
         (2,'Safe Tale','Manga','Ongoing','Action','','open','A','B',2024,1,0,1,${Date.now()},${Date.now()})`);
sqlite.exec(`INSERT INTO chapters (id,series_id,number,title,pages,status,created_at)
  VALUES (1,1,1,'adult ch',1,'published',${Date.now()}),(2,2,1,'draft ch',1,'draft',${Date.now()})`);
sqlite.query("INSERT INTO comments (user_id,series_id,kind,body,created_at) VALUES (?,1,'comment','adult comment',?)").run(bobId, Date.now());
sqlite.query("INSERT INTO moments (user_id,series_id,note,created_at) VALUES (?,1,'adult moment',?)").run(bobId, Date.now());
let data = await boot();
check("guest bootstrap hides adult series/chapters/comments/moments",
  !data.series.some((x: any) => x.id === 1) && !data.chapters.some((x: any) => x.id === 1)
  && !data.comments.some((c: any) => c.body === "adult comment")
  && !data.allMoments.some((m: any) => m.note === "adult moment"));
data = await boot(aliceTok);
check("signed-in without opt-in hides adult", !data.series.some((x: any) => x.id === 1));
check("comment on adult series rejected before opt-in",
  !(await act(aliceTok, "comment", { seriesId: 1, body: "hi" })).ok);
check("comment on draft chapter rejected",
  !(await act(aliceTok, "comment", { chapterId: 2, body: "hi" })).ok);
check("like on adult comment rejected before opt-in", !(await act(aliceTok, "likeComment",
  { id: (sqlite.query("SELECT id FROM comments WHERE body='adult comment'").get() as any).id })).ok);
await act(aliceTok, "adultOptIn", { confirm: true });
data = await boot(aliceTok);
check("adult opt-in reveals adult series", data.series.some((x: any) => x.id === 1));

// --- konfirmasi 18+ sekali + role karakter Main/Supporting ---
check("age popup only before first confirmation (local or account ack)",
  ageGateDecision({ localAck: false, accountAck: false, signedIn: true }) === "popup"
  && ageGateDecision({ localAck: true, accountAck: false, signedIn: true }) === "enable"
  && ageGateDecision({ localAck: false, accountAck: true, signedIn: true }) === "enable"
  && ageGateDecision({ localAck: true, accountAck: false, signedIn: false }) === "login"
  && ageGateDecision({ localAck: false, accountAck: false, signedIn: false }) === "popup");
check("character roles normalize to Main/Supporting only",
  normalizeCharacterRole("Protagonist") === "Main"
  && normalizeCharacterRole("Deuteragonist") === "Main"
  && normalizeCharacterRole("Main") === "Main"
  && normalizeCharacterRole("Supporting") === "Supporting"
  && normalizeCharacterRole("Antagonist") === "Supporting"
  && normalizeCharacterRole("Other") === "Supporting"
  && normalizeCharacterRole("") === "Supporting");

// --- moments dari reader: halaman/kutipan, spoiler, auth, hapus ---
sqlite.exec(`INSERT INTO chapters (id,series_id,number,title,pages,status,created_at)
  VALUES (4,2,3,'moment ch',3,'published',${Date.now()})`);
sqlite.exec(`INSERT INTO chapter_pages (chapter_id,idx,blob_key)
  VALUES (4,0,'pages/m0.jpg'),(4,1,'pages/m1.jpg'),(4,2,'pages/m2.jpg')`);
check("moment capture saves page + note + spoiler, image resolves to page",
  (await act(bobTok, "moment", { seriesId: 2, chapterId: 4, pageIndex: 1,
    note: "panel favorit", spoiler: true })).ok
  && (() => { const m = (sqlite.query(
      "SELECT * FROM moments WHERE note='panel favorit'").get() as any);
    return m.page_index === 1 && m.spoiler === 1; })());
{
  const bootBob = await boot(bobTok);
  const m = bootBob.allMoments.find((x: any) => x.note === "panel favorit");
  check("bootstrap moment carries page image + spoiler flag",
    !!m && m.imageUrl === "/blobs/pages/m1.jpg" && m.spoiler === true
    && bootBob.moments.some((x: any) => x.id === m.id));
  check("moment page outside chapter rejected",
    !(await act(bobTok, "moment", { seriesId: 2, chapterId: 4, pageIndex: 9 })).ok
    && !(await act(bobTok, "moment", { seriesId: 2, pageIndex: 0 })).ok);
  check("novel moment quote + spoiler off round-trips",
    (await act(bobTok, "moment", { seriesId: 2, chapterId: 4,
      quote: "kutipan novel", note: "catatan", spoiler: false })).ok
    && (await boot(bobTok)).allMoments.some((x: any) =>
      x.quote === "kutipan novel" && x.spoiler === false));
  check("guest cannot save a moment",
    !(await act("", "moment", { seriesId: 2, chapterId: 4, pageIndex: 0 })).ok);
  check("moment on adult series rejected before opt-in, ok after",
    !(await act(carolTok, "moment", { seriesId: 1, note: "adult capture" })).ok
    && (await act(aliceTok, "moment", { seriesId: 1, note: "adult capture" })).ok
    && !(await boot()).allMoments.some((x: any) => x.note === "adult capture")
    && (await boot(aliceTok)).allMoments.some((x: any) => x.note === "adult capture"));
  check("moment like toggles once per account (Top sort data)",
    (await act(carolTok, "likeMoment", { id: m.id })).ok
    && (sqlite.query("SELECT likes FROM moments WHERE id=?").get(m.id) as any).likes === 1
    && (await act(carolTok, "likeMoment", { id: m.id })).ok
    && (sqlite.query("SELECT likes FROM moments WHERE id=?").get(m.id) as any).likes === 0
    && !(await act("", "likeMoment", { id: m.id })).ok);
  check("moment downvote net score, upvote replaces, alias score/myVote",
    (await act(carolTok, "dislikeMoment", { id: m.id })).ok
    && (sqlite.query("SELECT likes FROM moments WHERE id=?").get(m.id) as any).likes === -1
    && (await boot(carolTok)).allMoments.find((x: any) => x.id === m.id)?.score === -1
    && (await boot(carolTok)).allMoments.find((x: any) => x.id === m.id)?.myVote === -1
    && (await act(carolTok, "likeMoment", { id: m.id })).ok
    && (sqlite.query("SELECT likes FROM moments WHERE id=?").get(m.id) as any).likes === 1
    && (await act(carolTok, "likeMoment", { id: m.id })).ok
    && (sqlite.query("SELECT likes FROM moments WHERE id=?").get(m.id) as any).likes === 0);
  check("only owner (or admin) deletes a moment",
    !(await act(carolTok, "momentDelete", { id: m.id })).ok
    && (await act(bobTok, "momentDelete", { id: m.id })).ok
    && !sqlite.query("SELECT id FROM moments WHERE id=?").get(m.id)
    && sqlite.query("SELECT id FROM chapter_pages WHERE chapter_id=4 AND idx=1").get());
}

// --- view counts: guest kehitung, anti dobel 30 menit per viewer ---
sqlite.exec(`INSERT INTO chapters (id,series_id,number,title,pages,status,created_at)
  VALUES (3,2,2,'safe ch',1,'published',${Date.now()})`);
const viewsOf=(table:string,id:number)=>
 (sqlite.query(`SELECT views FROM ${table} WHERE id=?`).get(id) as any).views;
check("guest seriesView counts once per viewer (repeat does not double)",
  (await act("", "seriesView", { id: 2, viewer: "guest-viewer-1" })).ok
  && (await act("", "seriesView", { id: 2, viewer: "guest-viewer-1" })).ok
  && viewsOf("series", 2) === 1);
check("a different guest viewer counts another series view",
  (await act("", "seriesView", { id: 2, viewer: "guest-viewer-2" })).ok
  && viewsOf("series", 2) === 2);
check("guest view never counts adult series",
  (await act("", "seriesView", { id: 1, viewer: "guest-viewer-3" })).ok
  && viewsOf("series", 1) === 0);
check("guest chapterView counts chapter + series once, repeat does not double",
  (await act("", "chapterView", { id: 3, viewer: "guest-viewer-4" })).ok
  && (await act("", "chapterView", { id: 3, viewer: "guest-viewer-4" })).ok
  && viewsOf("chapters", 3) === 1 && viewsOf("series", 2) === 3);
check("series page then chapter in same window does not double series view",
  (await act("", "seriesView", { id: 2, viewer: "guest-viewer-5" })).ok
  && (await act("", "chapterView", { id: 3, viewer: "guest-viewer-5" })).ok
  && viewsOf("series", 2) === 4 && viewsOf("chapters", 3) === 2);
check("guest view never counts draft chapter",
  (await act("", "chapterView", { id: 2, viewer: "guest-viewer-6" })).ok
  && viewsOf("chapters", 2) === 0);
check("signed-in seriesView counts too",
  (await act(aliceTok, "seriesView", { id: 2, viewer: "alice-viewer-1" })).ok
  && viewsOf("series", 2) === 5);
check("other signed-in kinds still require sign-in",
  !(await act("", "bookmark", { seriesId: 2, status: "Reading" })).ok);

// --- content preferences prefs: long JSON round-trips, never grants adult ---
const longPrefs = JSON.stringify({
  types: { Manga: true, Manhwa: false, Manhua: true, OEL: true, Other: true },
  format: { Comics: true, Novels: true },
  rating: { Safe: true, Suggestive: true, Erotica: true, Pornographic: true },
  excluded: Array.from({ length: 40 }, (_, i) => "Genre Number " + i),
});
check("OEL/Other removed from preferences, publish/search TYPES, bookmark/donut buckets",
  (() => { const app = readFileSync(join(ROOT, "client/src/App.tsx"), "utf8");
    const ct = app.match(/const CONTENT_TYPES[^;]+;/)?.[0] || "";
    return ct.includes('"Manga"') && !ct.includes('"OEL"') && !ct.includes('"Other"')
      && app.includes('const TYPES = ["Manga","Manhwa","Manhua","Novel"]')
      && !app.includes('[...TYPES,"Other"]') && !app.includes('typeLabel:TYPES.includes')
      && SERIES_TYPES.join(",") === "Manga,Manhwa,Manhua,Novel"
      && normalizeSeriesType("OEL") === "Manga" && normalizeSeriesType("Other") === "Manga"
      && normalizeSeriesType("whatever") === "Manga" && normalizeSeriesType("Novel") === "Novel"; })());
check("login/register inline validation (blur/touched/submit, aria, server mapping, no error toast)",
  (() => { const app = readFileSync(join(ROOT, "client/src/App.tsx"), "utf8");
    return app.includes("const validateAuthField=") && app.includes("const authInlineError=")
      && app.includes('onBlur={()=>authFieldBlur("username")}')
      && app.includes('onBlur={()=>authFieldBlur("email")}')
      && app.includes('onBlur={()=>authFieldBlur("password")}')
      && app.includes('onBlur={()=>authFieldBlur("confirmPassword")}')
      && app.includes('aria-describedby={authFieldErrors.username?"auth-username-error":undefined}')
      && app.includes('aria-describedby={authFieldErrors.email?"auth-email-error":undefined}')
      && app.includes("for(const f of authFieldsForMode())")
      && app.includes('if(m.includes("wrong username or password"))return["password","username"];')
      && app.includes('if(r.ok)showToast(r.message,"success");')
      && !app.includes('showToast(r.message,r.ok?"success":"error");\n   if(!r.ok&&r.data==="totp-required")'); })());
check("toast carries status icon (success check, error x, warn, info) + explicit r.ok kind",
  (() => { const app = readFileSync(join(ROOT, "client/src/App.tsx"), "utf8");
    return app.includes('success:"check2",error:"xCircle",warn:"warn",info:"info"')
      && app.includes('role={toast.kind==="error"?"alert":"status"}')
      && (app.match(/showToast\(r\.message,r\.ok\?"success":"error"\)/g) || []).length >= 20
      && !app.includes("showToast(r.message)"); })());
check("contentPrefs fixture exceeds old 500-char pref cap", longPrefs.length > 500);
check("long contentPrefs pref saves",
  (await act(bobTok, "pref", { key: "contentPrefs", value: longPrefs })).ok);
check("long contentPrefs round-trips untruncated",
  (await boot(bobTok)).prefs.contentPrefs === longPrefs);
check("adult ratings in contentPrefs do not reveal adult series without opt-in",
  !(await boot(bobTok)).series.some((x: any) => x.id === 1)
  && !(await boot(bobTok)).chapters.some((x: any) => x.id === 1));
check("invalid JSON contentPrefs rejected",
  !(await act(bobTok, "pref", { key: "contentPrefs", value: "{not json" })).ok
  && (await boot(bobTok)).prefs.contentPrefs === longPrefs);
const longLayout = JSON.stringify(Array.from({ length: 24 },
  (_, i) => ({ id: "section-" + i, on: i % 2 === 0 })));
check("long homeLayout pref round-trips untruncated",
  (await act(bobTok, "pref", { key: "homeLayout", value: longLayout })).ok
  && (await boot(bobTok)).prefs.homeLayout === longLayout);
check("empty homeLayout pref clears the saved layout",
  (await act(bobTok, "pref", { key: "homeLayout", value: "" })).ok
  && !(await boot(bobTok)).prefs.homeLayout);
check("adultOptIn still cannot be set via generic pref",
  !(await act(bobTok, "pref", { key: "adultOptIn", value: "1" })).ok
  && !(await boot(bobTok)).series.some((x: any) => x.id === 1));

// createSeries forces adult from 18+ genre
sqlite.exec(`INSERT INTO groups_tbl (id,name,description,hue,type,owner_id,created_at)
  VALUES (1,'Alice Scans','d',1,'Uploader',${aliceId},${Date.now()}),
         (2,'Secret Scans','d',1,'Scanlator',${bobId},${Date.now()})`);
sqlite.query("INSERT INTO group_members (group_id,user_id,role,joined_at) VALUES (1,?,'Leader',?)").run(aliceId, Date.now());
sqlite.query("INSERT INTO group_members (group_id,user_id,role,joined_at) VALUES (2,?,'Leader',?)").run(bobId, Date.now());
sqlite.query("UPDATE users SET trusted_uploader=1 WHERE id=?").run(aliceId);
const created = await act(aliceTok, "createSeries",
  { title: "Forced Adult", type: "Manga", genres: "18+,Action", tags: "", adult: false, groupId: 1 });
check("createSeries with 18+ genre forced adult",
  created.ok && (sqlite.query("SELECT adult FROM series WHERE title='Forced Adult'").get() as any).adult === 1);
// Parity hosted new-series: content rating tersimpan, tipe lama OEL
// dinormalisasi ke Manga, tahun
// kandidat tidak diketahui = 0, credit non-admin tetap butuh grup tapi
// boleh dipakai anggota grup (groupId series null seperti hosted).
const creditCreated = await act(aliceTok, "createSeries",
  { title: "Credit OEL", type: "OEL", genres: "Action", tags: "explicit",
    adult: false, contentRating: "Suggestive", year: 0,
    sourceType: "credit", sourceName: "Moonlight Scans" });
const creditRow = sqlite.query(
  "SELECT type,year,adult,content_rating,group_id FROM series WHERE title='Credit OEL'").get() as any;
check("createSeries legacy OEL normalized to Manga + explicit token + rating + year 0 + credit group null",
  creditCreated.ok && creditRow.type === "Manga" && creditRow.year === 0
  && creditRow.adult === 1 && creditRow.content_rating === "Suggestive"
  && creditRow.group_id === null);
{
  const creditId = Number(creditCreated.data);
  check("updateSeries legacy Other normalized to Manga",
    (await act(aliceTok, "updateSeries", { id: creditId, type: "Other" })).ok
    && (sqlite.query("SELECT type FROM series WHERE id=?").get(creditId) as any).type === "Manga");
  sqlite.exec(`INSERT INTO series (title,type,status,genres,tags,synopsis,author,artist,year,hue,adult,approved,created_at,updated_at)
    VALUES ('Legacy Other Tale','Other','Ongoing','Action','','old','A','B',2020,1,0,1,${Date.now()},${Date.now()})`);
  const legacyId = (sqlite.query("SELECT id FROM series WHERE title='Legacy Other Tale'").get() as any).id;
  const guestLegacy = (await boot()).series.find((x: any) => x.id === legacyId);
  const adminLegacyData = JSON.parse((await call("adminData", { token: adminTok })).data);
  check("legacy Other series stays visible as Manga in bootstrap + admin, no OEL/Other byType",
    guestLegacy?.type === "Manga"
    && adminLegacyData.series.find((x: any) => x.id === legacyId)?.type === "Manga"
    && adminLegacyData.stats.byType.every((x: any) => SERIES_TYPES.includes(x.type)));
  const apiKey = "sk-suica-legacy-type-test";
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(apiKey)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  sqlite.query("INSERT OR REPLACE INTO prefs (user_id,key,value) VALUES (?,'apiKeyHash',?)").run(carolId, hash);
  const apiSearch = JSON.parse((await call("publicApi",
    { apiKey, resource: "search", query: "Legacy Other", id: 0 })).data);
  check("public API search exposes legacy Other series as Manga",
    apiSearch.series?.[0]?.title === "Legacy Other Tale" && apiSearch.series[0].type === "Manga");
  sqlite.query("DELETE FROM prefs WHERE user_id=? AND key='apiKeyHash'").run(carolId);
  check("admin seriesUpdate legacy OEL normalized to Manga",
    (await call("admin", { token: adminTok, kind: "seriesUpdate",
      payload: JSON.stringify({ id: legacyId, fields: { type: "OEL" } }) })).ok
    && (sqlite.query("SELECT type FROM series WHERE id=?").get(legacyId) as any).type === "Manga");
}
check("credit without uploader group rejected",
  !(await act(carolTok, "createSeries",
    { title: "No Group Credit", sourceType: "credit", sourceName: "Moonlight Scans" })).ok);

// --- DM: participant, attest, block, legacy migration ---
check("DM without attestation rejected",
  !(await act(aliceTok, "post", { channel: `dm:${aliceId}:${bobId}`, body: "hi" })).ok);
await act(aliceTok, "dmAttest", { confirm: true });
await act(bobTok, "dmAttest", { confirm: true });
await act(carolTok, "dmAttest", { confirm: true });
check("DM via legacy username channel stored ID-based",
  (await act(aliceTok, "post", { channel: "dm:alice:bob", body: "hello bob" })).ok
  && (sqlite.query("SELECT channel FROM posts WHERE body='hello bob'").get() as any).channel === `dm:${Math.min(aliceId, bobId)}:${Math.max(aliceId, bobId)}`);
check("third party cannot post into DM",
  !(await act(carolTok, "post", { channel: `dm:${aliceId}:${bobId}`, body: "inject" })).ok);
check("third party cannot read DM", !(await boot(carolTok)).posts.some((p: any) => p.body === "hello bob"));
check("participant reads DM", (await boot(bobTok)).posts.some((p: any) => p.body === "hello bob"));
await act(bobTok, "block", { name: "alice" });
check("blocked DM rejected", !(await act(aliceTok, "post", { channel: `dm:${aliceId}:${bobId}`, body: "again" })).ok);
await act(bobTok, "block", { name: "alice" });
// legacy thread + rename reuse
sqlite.query("INSERT INTO posts (user_id,channel,body,created_at) VALUES (?,'dm:alice:carol','old secret',?)").run(aliceId, Date.now());
sqlite.query("INSERT INTO posts (user_id,channel,body,created_at) VALUES (?,'dm:alice:carol','old reply',?)").run(carolId, Date.now());
sqlite.query("UPDATE users SET username='carol2' WHERE id=?").run(carolId);
// Username lama dipakai ulang, email harus beda (email unik sekarang).
const newCarol = await call("auth", { mode: "register", username: "carol",
  profileName: "", email: "carol-baru@example.com", password: STRONG,
  confirmPassword: STRONG, code: "", ...(await solveCaptcha()) });
if (!newCarol.ok) throw new Error("register carol baru: " + newCarol.message);
const newCarolTok = newCarol.token as string;
check("username reuse cannot read legacy DM",
  !(await boot(newCarolTok)).posts.some((p: any) => p.body === "old secret"));
check("renamed original participant keeps legacy DM",
  (await boot(carolTok)).posts.some((p: any) => p.body === "old secret"));

// --- lists IDOR ---
await act(aliceTok, "createList", { name: "Alice list", isPublic: true, seriesId: 2 });
const listId = (sqlite.query("SELECT id FROM lists WHERE name='Alice list'").get() as any).id;
check("non-owner toggleListItem rejected", !(await act(bobTok, "toggleListItem", { listId, seriesId: 2 })).ok);
check("non-owner deleteList rejected", !(await act(bobTok, "deleteList", { id: listId })).ok);
check("list downvote net score, upvote replaces, alias score/myVote",
  (await act(bobTok, "dislikeList", { id: listId })).ok
  && (sqlite.query("SELECT likes FROM lists WHERE id=?").get(listId) as any).likes === -1
  && (await boot(bobTok)).lists.find((x: any) => x.id === listId)?.score === -1
  && (await boot(bobTok)).lists.find((x: any) => x.id === listId)?.myVote === -1
  && (await act(bobTok, "likeList", { id: listId })).ok
  && (sqlite.query("SELECT likes FROM lists WHERE id=?").get(listId) as any).likes === 1
  && (await act(bobTok, "likeList", { id: listId })).ok
  && (sqlite.query("SELECT likes FROM lists WHERE id=?").get(listId) as any).likes === 0);
check("list items intact after IDOR attempts",
  (sqlite.query("SELECT COUNT(*) n FROM list_items WHERE list_id=?").get(listId) as any).n === 1);
// Picker "Add series" di halaman list memakai aksi toggleListItem yang
// sama: owner bisa menambah ke list kosong, non-owner tetap ditolak.
await act(aliceTok, "createList", { name: "Alice empty list", isPublic: true });
const emptyListId = (sqlite.query("SELECT id FROM lists WHERE name='Alice empty list'").get() as any).id;
check("non-owner add series to empty list rejected",
  !(await act(bobTok, "toggleListItem", { listId: emptyListId, seriesId: 2 })).ok
  && (sqlite.query("SELECT COUNT(*) n FROM list_items WHERE list_id=?").get(emptyListId) as any).n === 0);
check("owner add series to empty list works",
  (await act(aliceTok, "toggleListItem", { listId: emptyListId, seriesId: 2 })).ok
  && (sqlite.query("SELECT COUNT(*) n FROM list_items WHERE list_id=? AND series_id=2").get(emptyListId) as any).n === 1);

// --- bookmark note + saved bookmark views ---
check("bookmark note without a bookmark rejected",
  !(await act(bobTok, "bookmarkNote", { seriesId: 2, note: "hi" })).ok);
await act(aliceTok, "bookmark", { seriesId: 2, status: "Reading" });
check("owner bookmark note saved + exposed in bootstrap",
  (await act(aliceTok, "bookmarkNote", { seriesId: 2, note: "lanjut bab 4" })).ok
  && (await boot(aliceTok)).bookmarks.find((b: any) => b.seriesId === 2)?.note === "lanjut bab 4");
check("non-owner cannot overwrite another user's bookmark note",
  !(await act(bobTok, "bookmarkNote", { seriesId: 2, note: "hacked" })).ok
  && (await boot(aliceTok)).bookmarks.find((b: any) => b.seriesId === 2)?.note === "lanjut bab 4");
check("bookmark note survives a status change, clears on demand",
  (await act(aliceTok, "bookmark", { seriesId: 2, status: "On Hold" })).ok
  && (await boot(aliceTok)).bookmarks.find((b: any) => b.seriesId === 2)?.note === "lanjut bab 4"
  && (await act(aliceTok, "bookmarkNote", { seriesId: 2, note: "" })).ok
  && (await boot(aliceTok)).bookmarks.find((b: any) => b.seriesId === 2)?.note === "");
await act(bobTok, "bookmark", { seriesId: 2, status: "Reading" });
await act(aliceTok, "rate", { seriesId: 2, score: 8 });
await act(bobTok, "rate", { seriesId: 2, score: 10 });
check("bootstrap bookmarkCount/rating from real rows (home rails)",
  await (async () => { const s2 = (await boot()).series.find((x: any) => x.id === 2);
    return s2.bookmarkCount >= 2 && s2.follows === s2.bookmarkCount
      && s2.ratingCount >= 2 && s2.rating >= 8; })());
const bmViews = JSON.stringify([{ name: "Bab baru", state: { q: "", view: "list",
  sort: "Updated", dir: "desc", f: { status: [], type: [], format: [], pub: [],
  genres: [], lists: [], options: ["unread"] } } }]);
check("bookmarkViews pref round-trips, invalid JSON rejected",
  (await act(aliceTok, "pref", { key: "bookmarkViews", value: bmViews })).ok
  && (await boot(aliceTok)).prefs.bookmarkViews === bmViews
  && !(await act(aliceTok, "pref", { key: "bookmarkViews", value: "{nope" })).ok);

// --- premium ---
check("self premium activation disabled", !(await act(aliceTok, "premium", { plan: "Monthly" })).ok);
check("gift premium disabled", !(await act(aliceTok, "giftPremium", { username: "bob", plan: "Monthly" })).ok);
check("no premium pref after attempts",
  !(await boot(aliceTok)).prefs.premium);
const grant = await call("admin", { token: adminTok, kind: "premiumGrant", payload: JSON.stringify({ id: bobId, plan: "Monthly" }) });
check("admin premium grant still works", grant.ok && !!(await boot(bobTok)).prefs.premium);

// --- email verification link: hash hidden, single-use, honest send ---
const verifyToken = "smoke-verify-token-0123456789abcdef";
const verifyHash = [...new Uint8Array(await crypto.subtle.digest(
  "SHA-256", new TextEncoder().encode(verifyToken)))]
  .map((x) => x.toString(16).padStart(2, "0")).join("");
sqlite.query("INSERT INTO prefs (user_id,key,value) VALUES (?,'verifyTokenHash',?),(?,'verifyTokenExp',?), (?,'apiKeyHash','deadbeef')")
  .run(aliceId, verifyHash, aliceId, String(Date.now() + 600000), aliceId);
data = await boot(aliceTok);
check("verifyTokenHash/apiKeyHash not exposed in prefs",
  !("verifyTokenHash" in data.prefs) && !("apiKeyHash" in data.prefs));
const verifyAuth = (token: string) => call("auth", {
  mode: "verifyLink", username: "", profileName: "", email: "", password: "",
  confirmPassword: "", code: "", token, captchaId: "", captchaHoneypot: "",
  captchaHoldMs: 0, turnstileToken: "" });
check("verify link with wrong token rejected",
  !(await verifyAuth("wrong-verify-token-0123456789abcdef")).ok);
check("verify link verifies email once",
  (await verifyAuth(verifyToken)).ok
  && (await boot(aliceTok)).prefs.emailVerified === "1");
check("verify link cannot be reused", !(await verifyAuth(verifyToken)).ok);
check("verifySend without email config fails honestly (no notification link)",
  !(await act(aliceTok, "verifySend", {})).ok
  && !(await boot(aliceTok)).notifications.some((n: any) => /verify-email/.test(n.text)));

// --- invite-only group content ---
sqlite.query("INSERT INTO group_posts (id,group_id,user_id,title,body,created_at) VALUES (1,2,?,'secret forum','x',?)").run(bobId, Date.now());
sqlite.query("INSERT INTO comments (user_id,group_id,kind,body,created_at) VALUES (?,2,'wall','secret wall',?)").run(bobId, Date.now());
sqlite.query("INSERT INTO posts (user_id,channel,body,created_at) VALUES (?,'group:2','secret chat',?)").run(bobId, Date.now());
data = await boot(aliceTok);
check("non-member cannot read invite-only chat/forum/wall",
  !data.posts.some((p: any) => p.body === "secret chat")
  && !data.groupPosts.some((p: any) => p.title === "secret forum")
  && !data.comments.some((c: any) => c.body === "secret wall"));
check("member reads invite-only content",
  (await boot(bobTok)).posts.some((p: any) => p.body === "secret chat"));
check("non-member forum reply rejected",
  !(await act(aliceTok, "comment", { groupPostId: 1, body: "reply" })).ok);

// --- pageKeys ---
sqlite.exec(`INSERT INTO site_settings (key,value) VALUES
  ('storageProvider','s3'),('storageS3PublicBaseUrl','https://cdn.example.com/base'),
  ('storageS3PathPrefix','suica'),('storageS3Bucket','bkt')`);
const chapter = (pageKeys: string[]) => act(aliceTok, "createChapter",
  { seriesId: 2, number: 99, title: "t", groupId: 1, intent: "draft", pageKeys });
check("pageKey traversal rejected", !(await chapter([`chapter-pages/${aliceId}/../secret.jpg`])).ok);
check("pageKey foreign host rejected",
  !(await chapter([`https://evil.example.com/base/suica/chapter-pages/${aliceId}/up1/0.jpg`])).ok);
check("pageKey other user rejected", !(await chapter([`chapter-pages/${bobId}/up1/0.jpg`])).ok);
check("pageKey encoded traversal rejected",
  !(await chapter([`https://cdn.example.com/base/suica/chapter-pages/${aliceId}/%2e%2e/0.jpg`])).ok);
check("pageKey wrong CDN prefix rejected",
  !(await chapter([`https://cdn.example.com/other/chapter-pages/${aliceId}/up1/0.jpg`])).ok);
check("own local pageKey accepted", (await chapter([`chapter-pages/${aliceId}/up1/0.jpg`])).ok);
check("own CDN pageKey accepted",
  (await chapter([`https://cdn.example.com/base/suica/chapter-pages/${aliceId}/up1/1.jpg`])).ok);

// --- storage helpers ---
const cfg = storageConfigFromFields({
  storageProvider: "s3", storageS3Bucket: "bkt", storageS3AccessKey: "ak",
  storageS3SecretKey: "sk", storageS3PublicBaseUrl: "https://cdn.example.com/base",
  storageS3PathPrefix: "suica",
});
let threw = false;
try { await deleteCloudObject(cfg, "https://evil.example.com/base/suica/x.jpg"); } catch { threw = true; }
check("deleteCloudObject rejects unknown host", threw);
check("cloudObjectSize unknown host is null (no SSRF fetch)",
  (await cloudObjectSize(cfg, "https://evil.example.com/x.jpg")) === null);
threw = false;
try {
  assertStorageTestOverrides({ storageS3Endpoint: "https://s3.example.com" },
    { storageS3Endpoint: "https://attacker.example.com" });
} catch { threw = true; }
check("storageTest host change without secret re-entry rejected", threw);
threw = false;
try {
  assertStorageTestOverrides({ storageS3Endpoint: "https://s3.example.com" },
    { storageS3Endpoint: "http://localhost:9000", storageS3SecretKey: "typed" });
} catch { threw = true; }
check("storageTest localhost MinIO with secret re-entry allowed", !threw);
threw = false;
try {
  assertStorageTestOverrides({}, { storageS3Endpoint: "http://169.254.169.254", storageS3SecretKey: "x" });
} catch { threw = true; }
check("storageTest metadata host blocked", threw);
check("cacheBusted appends probe query",
  cacheBusted("https://cdn.example.com/a.txt").startsWith("https://cdn.example.com/a.txt?suica-probe=")
  && cacheBusted("https://cdn.example.com/a.txt?x=1").includes("&suica-probe="));
// Bunny probe: upload + authenticated read-back succeed, public CDN 404s
// once (replication / cached 404) then serves — test must still pass and
// every public fetch must be cache-busted.
{
  const realFetch = globalThis.fetch;
  const publicFetches: string[] = [];
  let probeBody = "";
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = String(input);
    const method = init.method || "GET";
    if (url.startsWith("https://storage.bunnycdn.com/suica-uploads/storage-probe/")) {
      if (method === "PUT") { probeBody = new TextDecoder().decode(init.body); return new Response("", { status: 201 }); }
      if (method === "GET") return new Response(probeBody, { status: 200 });
      if (method === "DELETE") return new Response("", { status: 200 });
    }
    if (url.startsWith("https://suica-uploads.b-cdn.net/storage-probe/")) {
      publicFetches.push(url);
      return publicFetches.length === 1
        ? new Response("not found", { status: 404 })
        : new Response(probeBody, { status: 200 });
    }
    throw new Error("unexpected fetch " + url);
  }) as typeof fetch;
  try {
    const bunnyCfg = storageConfigFromFields({
      storageProvider: "bunny", storageBunnyZoneName: "suica-uploads",
      storageBunnyZonePassword: "pw", storageBunnyCdnHostname: "suica-uploads.b-cdn.net",
    });
    const result = await testProvider(bunnyCfg, "bunny");
    check("bunny probe passes after one public 404 (cache-busted retry)",
      result.ok && publicFetches.length === 2
      && publicFetches.every((u) => u.includes("suica-probe="))
      && result.steps.some((s) => s.includes("read back from Bunny zone")));
  } finally { globalThis.fetch = realFetch; }
}

// --- novel rich text: sanitizer allowlist, plain lama, group-only ---
const dirtyHtml = `<p onclick="alert(1)">Hi <strong>bold</strong> <em>it</em> <u>u</u> <s>s</s>`
  + `<script>alert(1)</script><iframe src="https://evil.example"></iframe></p>`
  + `<h2 style="color:red;text-align:center">Head</h2><blockquote>Quote</blockquote>`
  + `<ul><li>one</li><li>two</li></ul>`
  + `<p><a href="javascript:alert(1)">bad</a> <a href="https://example.com" onclick="x()">good</a></p>`
  + `<p><img src="https://evil.example/x.jpg" onerror="alert(1)">`
  + `<img src="/blobs/chapter-pages/1/up/0.jpg" alt="own">`
  + `<img src="data:image/svg+xml,<svg onload=alert(1)>"></p>`;
const cleanHtml = sanitizeNovelHtml(dirtyHtml);
check("sanitizer strips script/iframe/onclick/javascript/external+data img",
  !/script|iframe|onclick|onerror|javascript:|evil\.example|data:image/i.test(cleanHtml));
check("sanitizer keeps formatting, heading alignment, quote, list, safe link, own img",
  cleanHtml.includes("<strong>bold</strong>") && cleanHtml.includes("<em>it</em>")
  && cleanHtml.includes("<u>u</u>") && cleanHtml.includes("<s>s</s>")
  && cleanHtml.includes('<h2 style="text-align:center">Head</h2>')
  && cleanHtml.includes("<blockquote>Quote</blockquote>")
  && cleanHtml.includes("<li>one</li>")
  && cleanHtml.includes('href="https://example.com"')
  && cleanHtml.includes('src="/blobs/chapter-pages/1/up/0.jpg"'));
check("novel HTML mid-text/encoded/inline renders, not raw code",
  novelBlocks("Intro <p>Para <strong>bold</strong></p><p>Two</p>").map((b) => b.text).join("|") === "Intro|Para bold|Two"
  && novelBlocks("&lt;p&gt;Encoded&lt;/p&gt;&lt;p&gt;Two&lt;/p&gt;").map((b) => b.text).join("|") === "Encoded|Two"
  && novelBlocks('<span style="color:red">Span text</span>').map((b) => b.text).join("|") === "Span text"
  && !novelBlocks("Intro <p>Para</p>").some((b) => b.html.includes("&lt;p&gt;")));
check("novel HTML single/structural/namespace/double-encoded tags render, entities decode",
  novelBlocks("Line one<br>Line two").map((b) => b.text).join("|") === "Line one\nLine two"
  && novelBlocks("Hello <em>world").map((b) => b.text).join("|") === "Hello world"
  && novelBlocks("<table><tr><td>Cell</td></tr></table>").map((b) => b.text).join("|") === "Cell"
  && novelBlocks("<p>Word<o:p></o:p> text</p>").map((b) => b.text).join("|") === "Word text"
  && novelBlocks("&amp;lt;p&amp;gt;Hi&amp;lt;/p&amp;gt;").map((b) => b.text).join("|") === "Hi"
  && novelBlocks("<p>Line one&lt;br&gt;Line two</p>")[0]!.html === "<p>Line one<br>Line two</p>"
  && novelBlocks("Caf&eacute; &rarr; &alpha;")[0]!.text === "Café → α"
  && novelBlocks("Use &lt;div&gt; for layout")[0]!.text === "Use <div> for layout"
  && novelContentToText("&quot;Hi&quot; &mdash; ok") === '"Hi" — ok');
check("plain chapter text converts to paragraphs and stays readable",
  normalizeNovelContent("First <3 line\n\nSecond para") === "<p>First &lt;3 line</p><p>Second para</p>"
  && novelBlocks("Line one\nLine two").map((b) => b.text).join("|") === "Line one|Line two"
  && novelContentToText("<p>One <strong>two</strong></p><p>Three</p>") === "One two\n\nThree");

const novelSeries = await act(aliceTok, "createSeries",
  { title: "Rich Novel", type: "Novel", genres: "Fantasy", tags: "", adult: false, groupId: 1 });
check("group uploader creates novel series", novelSeries.ok);
const demoSeries = await act(aliceTok, "createSeries",
  { title: "Demo Series", type: "Manga", genres: "Action", tags: "School", demographic: "seinen", groupId: 1 });
const demoRow = sqlite.query("SELECT demographic FROM series WHERE id=?").get(Number(demoSeries.data)) as any;
check("demographic saved normalized, invalid rejected to empty",
  demoSeries.ok && demoRow.demographic === "Seinen"
  && (await act(aliceTok, "updateSeries", { id: Number(demoSeries.data), demographic: "Bogus" })).ok
  && (sqlite.query("SELECT demographic FROM series WHERE id=?").get(Number(demoSeries.data)) as any).demographic === "");
const novelSeriesId = Number(novelSeries.data);
const richChapter = await act(aliceTok, "createChapter", {
  seriesId: novelSeriesId, number: 1, title: "Rich", groupId: 1, intent: "publish",
  content: dirtyHtml + `<p><img src="https://cdn.example.com/base/suica/chapter-pages/${aliceId}/up/0.jpg" alt="cdn"></p>`,
});
const richRow = sqlite.query("SELECT content,pages,status FROM chapters WHERE id=?")
  .get(Number(richChapter.data)) as any;
check("createChapter stores sanitized HTML, keeps configured CDN img, counts blocks",
  richChapter.ok && richRow.status === "published"
  && !/script|iframe|onclick|javascript:|evil\.example/i.test(richRow.content)
  && richRow.content.includes("https://cdn.example.com/base/suica/chapter-pages/")
  && richRow.pages === novelBlocks(richRow.content, { allowedImageSrc: () => true }).length);
const cdnPrefixChapter = await act(aliceTok, "createChapter", {
  seriesId: novelSeriesId, number: 7, title: "CDN prefix", groupId: 1, intent: "draft",
  content: `<p>Text</p><p><img src="https://cdn.example.com/lama/chapter-pages/${aliceId}/up9/0.jpg" alt="own cdn"></p>`
    + `<p><img src="https://evil.example/chapter-pages/${aliceId}/up9/0.jpg" alt="foreign"></p>`,
});
const cdnPrefixRow = sqlite.query("SELECT content FROM chapters WHERE id=?")
  .get(Number(cdnPrefixChapter.data)) as any;
check("novel editor image on own CDN survives prefix change, foreign host stripped",
  cdnPrefixChapter.ok
  && cdnPrefixRow.content.includes("https://cdn.example.com/lama/chapter-pages/")
  && !cdnPrefixRow.content.includes("evil.example"));
check("non-group user cannot publish novel chapter",
  !(await act(carolTok, "createChapter",
    { seriesId: novelSeriesId, number: 2, groupId: 1, intent: "publish", content: "<p>x</p>" })).ok);
check("uploader of another group cannot publish under Alice's group",
  !(await act(bobTok, "createChapter",
    { seriesId: novelSeriesId, number: 2, groupId: 1, intent: "publish", content: "<p>x</p>" })).ok);
const plainChapter = await act(aliceTok, "createChapter", {
  seriesId: novelSeriesId, number: 2, title: "Plain", groupId: 1, intent: "draft",
  volume: 3, content: "Old plain paragraph.\n\nSecond paragraph.",
});
const plainRow = sqlite.query("SELECT content,pages,volume FROM chapters WHERE id=?")
  .get(Number(plainChapter.data)) as any;
check("plain novel chapter stored as paragraph HTML",
  plainChapter.ok && plainRow.content === "<p>Old plain paragraph.</p><p>Second paragraph.</p>"
  && plainRow.pages === 2 && plainRow.volume === 3);
const editedDraft = await act(aliceTok, "updateUploadChapter", {
  id: Number(plainChapter.data), intent: "keep", groupId: 1,
  content: `<p onclick="x()">Edited <strong>text</strong></p><script>alert(1)</script>`,
});
const editedRow = sqlite.query("SELECT content,pages,volume FROM chapters WHERE id=?")
  .get(Number(plainChapter.data)) as any;
check("queue edit sanitizes and preserves volume when not sent",
  editedDraft.ok && editedRow.content === "<p>Edited <strong>text</strong></p>"
  && editedRow.pages === 1 && editedRow.volume === 3);
const adminEdit = await call("admin", { token: adminTok, kind: "chapterUpdate",
  payload: JSON.stringify({ id: Number(richChapter.data),
    fields: { content: `<p>Admin <em>edit</em></p><iframe src="https://evil.example"></iframe>` } }) });
const adminRow = sqlite.query("SELECT content,pages FROM chapters WHERE id=?")
  .get(Number(richChapter.data)) as any;
check("admin chapter edit sanitizes novel HTML",
  adminEdit.ok && adminRow.content === "<p>Admin <em>edit</em></p>" && adminRow.pages === 1);
// Baris lama berisi HTML mentah berbahaya harus tersaring di bootstrap.
sqlite.query(`INSERT INTO chapters (series_id,number,title,pages,content,status,created_at)
  VALUES (?,9,'legacy',1,?,'published',?)`)
  .run(novelSeriesId, `<p>Legacy</p><script>alert(1)</script><p onclick="x()">text</p>`, Date.now());
const bootNovel = (await boot()).chapters.find((c: any) => c.seriesId === novelSeriesId && c.number === 9);
check("bootstrap sanitizes legacy raw novel HTML",
  !!bootNovel && !/script|onclick/i.test(bootNovel.content) && bootNovel.content.includes("Legacy"));

// --- group release edit/delete: leader + uploader only ---
sqlite.query("INSERT INTO group_members (group_id,user_id,role,joined_at) VALUES (1,?,'Uploader',?)").run(carolId, Date.now());
sqlite.query("INSERT INTO group_members (group_id,user_id,role,joined_at) VALUES (1,?,'Administrator',?)").run(bobId, Date.now());
sqlite.query("UPDATE users SET trusted_uploader=1 WHERE id=?").run(carolId);
const carolChapter = await act(carolTok, "createChapter", {
  seriesId: novelSeriesId, number: 5, title: "Carol release", groupId: 1, intent: "publish",
  content: "<p>Carol text</p>",
});
const carolChapterId = Number(carolChapter.data);
check("group uploader publishes release chapter",
  carolChapter.ok && (sqlite.query("SELECT status,uploader_id FROM chapters WHERE id=?").get(carolChapterId) as any).status === "published");
check("group Administrator (not leader/uploader) cannot edit release",
  !(await act(bobTok, "updateUploadChapter",
    { id: carolChapterId, intent: "keep", title: "Hijacked" })).ok);
check("group Administrator (not leader/uploader) cannot delete release",
  !(await act(bobTok, "deleteUploadChapter", { id: carolChapterId })).ok);
const leaderEdit = await act(aliceTok, "updateUploadChapter",
  { id: carolChapterId, intent: "keep", title: "Leader fixed title", content: "<p>Leader <strong>fix</strong></p><script>alert(1)</script>" });
const leaderRow = sqlite.query("SELECT title,content,status,uploader_id FROM chapters WHERE id=?").get(carolChapterId) as any;
check("group leader edits published release, stays published, sanitized",
  leaderEdit.ok && leaderRow.title === "Leader fixed title" && leaderRow.status === "published"
  && leaderRow.uploader_id === carolId && !/script/i.test(leaderRow.content));
const uploaderEdit = await act(carolTok, "updateUploadChapter",
  { id: carolChapterId, intent: "draft", title: "Uploader fixed title" });
const uploaderRow = sqlite.query("SELECT title,status FROM chapters WHERE id=?").get(carolChapterId) as any;
check("uploader edits own published release, cannot unpublish via intent",
  uploaderEdit.ok && uploaderRow.title === "Uploader fixed title" && uploaderRow.status === "published");
const carolChapter2 = await act(carolTok, "createChapter", {
  seriesId: novelSeriesId, number: 6, title: "Delete me", groupId: 1, intent: "publish",
  content: "<p>bye</p>",
});
const carolChapter2Id = Number(carolChapter2.data);
sqlite.query("INSERT INTO comments (user_id,series_id,chapter_id,kind,body,created_at) VALUES (?,?,?,'comment','on release',?)")
  .run(bobId, novelSeriesId, carolChapter2Id, Date.now());
check("uploader deletes own published release with cascade",
  (await act(carolTok, "deleteUploadChapter", { id: carolChapter2Id })).ok
  && !sqlite.query("SELECT id FROM chapters WHERE id=?").get(carolChapter2Id)
  && !sqlite.query("SELECT id FROM comments WHERE chapter_id=?").get(carolChapter2Id));
check("group leader deletes member's published release",
  (await act(aliceTok, "deleteUploadChapter", { id: carolChapterId })).ok
  && !sqlite.query("SELECT id FROM chapters WHERE id=?").get(carolChapterId));


// --- group release comic page edit: replace/remove/reorder/add, same
// editor path as queue/admin; leader + uploader only, stays published ---
const jpegB64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]).toString("base64");
const comicKeys = [0, 1, 2].map((i) => `chapter-pages/${carolId}/edit1/${i}.jpg`);
const comicChapter = await act(carolTok, "createChapter", {
  seriesId: 2, number: 7, title: "Comic release", groupId: 1, intent: "publish",
  content: "", pageKeys: comicKeys,
});
const comicId = Number(comicChapter.data);
const pageKeysOf = (id: number) =>
  (sqlite.query("SELECT blob_key FROM chapter_pages WHERE chapter_id=? ORDER BY idx").all(id) as any[])
    .map((r) => r.blob_key);
check("group uploader publishes comic release with pages",
  comicChapter.ok && pageKeysOf(comicId).join() === comicKeys.join());
check("group Administrator cannot page-edit release (reorder denied)",
  !(await act(bobTok, "updateUploadChapter", { id: comicId, intent: "keep",
    pageItems: [{ existingIdx: 2 }, { existingIdx: 1 }, { existingIdx: 0 }] })).ok
  && pageKeysOf(comicId).join() === comicKeys.join());
check("group Administrator cannot upload pages for release chapter",
  !(await act(bobTok, "chapterPageUpload", { chapterId: comicId, uploadId: "bobtry",
    index: 0, mimeType: "image/jpeg", dataBase64: jpegB64 })).ok);
// Leader replaces page 2, removes old page 2's neighbour order: final
// [old 3, replacement, old 1] = reorder + replace + remove in one save,
// while trying to unpublish / move group / change source (all ignored).
const leaderUpload = await act(aliceTok, "chapterPageUpload", { chapterId: comicId,
  uploadId: "leaderfix", index: 1, mimeType: "image/jpeg", dataBase64: jpegB64 });
check("group leader uploads replacement page for member's release",
  leaderUpload.ok && leaderUpload.data === `chapter-pages/${aliceId}/leaderfix/1.jpg`);
const leaderPageEdit = await act(aliceTok, "updateUploadChapter", {
  id: comicId, intent: "draft", groupId: 2, sourceType: "official", sourceName: "Official",
  title: "Comic release fixed", content: "dialogue line",
  pageItems: [{ existingIdx: 2 }, { key: leaderUpload.data }, { existingIdx: 0 }],
});
const comicRow = sqlite.query(
  "SELECT title,content,pages,status,group_id,uploader_id,source_type,source_name FROM chapters WHERE id=?")
  .get(comicId) as any;
check("leader page edit: reorder+replace+remove applied, stays published, group/uploader/source unchanged",
  leaderPageEdit.ok
  && pageKeysOf(comicId).join() === [comicKeys[2], leaderUpload.data, comicKeys[0]].join()
  && comicRow.pages === 3 && comicRow.status === "published"
  && comicRow.group_id === 1 && comicRow.uploader_id === carolId
  && comicRow.source_type === "group" && comicRow.title === "Comic release fixed"
  && comicRow.content === "dialogue line");
check("removed page blob deleted, kept pages not deleted",
  deletedBlobs.includes(comicKeys[1]!)
  && !deletedBlobs.includes(comicKeys[0]!) && !deletedBlobs.includes(comicKeys[2]!));
// Uploader adds a page at the end.
const uploaderUpload = await act(carolTok, "chapterPageUpload", { chapterId: comicId,
  uploadId: "caroladd", index: 3, mimeType: "image/jpeg", dataBase64: jpegB64 });
const uploaderPageEdit = await act(carolTok, "updateUploadChapter", { id: comicId,
  intent: "keep",
  pageItems: [{ existingIdx: 0 }, { existingIdx: 1 }, { existingIdx: 2 }, { key: uploaderUpload.data }] });
check("uploader adds page to own published release",
  uploaderUpload.ok && uploaderPageEdit.ok
  && pageKeysOf(comicId).join() === [comicKeys[2], leaderUpload.data, comicKeys[0], uploaderUpload.data].join()
  && (sqlite.query("SELECT pages,status FROM chapters WHERE id=?").get(comicId) as any).pages === 4);
// Editor komik tidak lagi mengirim content: simpan tanpa content harus
// diterima dan nilai content lama tidak terhapus.
check("comic edit-save without content preserves stored content",
  (sqlite.query("SELECT content FROM chapters WHERE id=?").get(comicId) as any).content === "dialogue line");
// Invalid page lists are rejected without touching the chapter.
const beforeInvalid = pageKeysOf(comicId).join();
check("removing every page rejected",
  !(await act(carolTok, "updateUploadChapter", { id: comicId, intent: "keep", pageItems: [] })).ok);
check("duplicate existing page rejected",
  !(await act(carolTok, "updateUploadChapter", { id: comicId, intent: "keep",
    pageItems: [{ existingIdx: 0 }, { existingIdx: 0 }] })).ok);
check("foreign existingIdx rejected",
  !(await act(carolTok, "updateUploadChapter", { id: comicId, intent: "keep",
    pageItems: [{ existingIdx: 99 }] })).ok);
check("another user's new page key rejected",
  !(await act(aliceTok, "updateUploadChapter", { id: comicId, intent: "keep",
    pageItems: [{ key: `chapter-pages/${bobId}/evil/0.jpg` }] })).ok);
check("pages intact after invalid page edits", pageKeysOf(comicId).join() === beforeInvalid);
// Admin uses the same pageItems path (plus volume/edition metadata).
const adminUpload = await act(adminTok, "chapterPageUpload", { chapterId: comicId,
  uploadId: "adminfix", index: 0, mimeType: "image/jpeg", dataBase64: jpegB64 });
check("admin uploads page for release chapter", adminUpload.ok);
const adminPageEdit = await call("admin", { token: adminTok, kind: "chapterUpdate",
  payload: JSON.stringify({ id: comicId, fields: { volume: 2, edition: "Color",
    pageItems: [{ existingIdx: 3 }, { existingIdx: 2 }, { existingIdx: 1 }, { key: adminUpload.data }] } }) });
const adminComicRow = sqlite.query("SELECT pages,volume,edition,status,content FROM chapters WHERE id=?")
  .get(comicId) as any;
check("admin chapter edit: same page replace/reorder path + volume/edition",
  adminPageEdit.ok
  && pageKeysOf(comicId).join() === [uploaderUpload.data, comicKeys[0], leaderUpload.data, adminUpload.data].join()
  && adminComicRow.pages === 4 && adminComicRow.volume === 2
  && adminComicRow.edition === "Color" && adminComicRow.status === "published");
check("admin comic edit-save without content preserves stored content",
  adminComicRow.content === "dialogue line");
const bootComic = (await boot(aliceTok)).chapters.find((c: any) => c.id === comicId);
check("bootstrap pageIdxs parallel pageUrls for the editor",
  !!bootComic && bootComic.pageUrls.length === 4
  && JSON.stringify(bootComic.pageIdxs) === "[0,1,2,3]");
check("bootstrap chapter carries uploading group name (null when not group)",
  !!bootComic && bootComic.groupName === "Alice Scans"
  && (await boot()).chapters.find((c: any) => c.number === 9)?.groupName === null);

// --- Edit Series + karakter seri: izin pengelola, gambar, hapus ---
// Seri baru tidak lagi mendapat karakter placeholder otomatis.
check("new series has no placeholder character",
  (sqlite.query("SELECT COUNT(*) n FROM characters WHERE series_id=?").get(novelSeriesId) as any).n === 0);
// Alice = leader grup pengelola novelSeries; Carol = Uploader grup yang
// sama; Bob = Administrator grup yang sama tapi bukan pengupload seri
// ini — canManageSeries: admin situs / uploaderId / anggota Uploader+
// grup seri, jadi ketiganya boleh; Dave (tanpa grup) tidak.
const charAdd = await act(aliceTok, "seriesCharacterSave",
  { seriesId: novelSeriesId, name: "Aria Thornvale", role: "Protagonist",
    imageDataBase64: jpegB64, imageMimeType: "image/jpeg" });
const ariaId = Number(charAdd.data);
const ariaRow = sqlite.query("SELECT name,role,image_blob_key FROM characters WHERE id=?")
  .get(ariaId) as any;
check("group leader adds character with image",
  charAdd.ok && ariaRow.name === "Aria Thornvale" && ariaRow.role === "Main"
  && String(ariaRow.image_blob_key).startsWith(`characters/${novelSeriesId}/${ariaId}/`));
const bootChars = (await boot()).characters.filter((c: any) => c.seriesId === novelSeriesId);
check("bootstrap exposes character name + imageUrl, never blob key",
  bootChars.length === 1 && bootChars[0].name === "Aria Thornvale"
  && bootChars[0].imageUrl === "/blobs/" + ariaRow.image_blob_key
  && !("imageBlobKey" in bootChars[0]));
check("duplicate character name rejected (case-insensitive)",
  !(await act(aliceTok, "seriesCharacterSave",
    { seriesId: novelSeriesId, name: "aria thornvale" })).ok);
check("blank character name rejected",
  !(await act(aliceTok, "seriesCharacterSave",
    { seriesId: novelSeriesId, name: "  " })).ok);
check("non-image character file rejected",
  !(await act(aliceTok, "seriesCharacterSave",
    { seriesId: novelSeriesId, name: "Fake Image", imageDataBase64:
      Buffer.from("not an image").toString("base64"), imageMimeType: "image/jpeg" })).ok);
// Carol (Uploader grup pengelola) boleh mengubah; gambar lama diganti.
const charEdit = await act(carolTok, "seriesCharacterSave",
  { seriesId: novelSeriesId, characterId: ariaId, name: "Aria Thornvale II",
    role: "Deuteragonist", imageDataBase64: jpegB64, imageMimeType: "image/jpeg" });
const ariaRow2 = sqlite.query("SELECT name,role,image_blob_key FROM characters WHERE id=?")
  .get(ariaId) as any;
check("group Uploader edits character, old image blob deleted",
  charEdit.ok && ariaRow2.name === "Aria Thornvale II" && ariaRow2.role === "Main"
  && ariaRow2.image_blob_key !== ariaRow.image_blob_key
  && deletedBlobs.includes(ariaRow.image_blob_key));
// Karakter seri lain tidak bisa diubah lewat seriesId yang salah.
check("character of another series rejected via wrong seriesId",
  !(await act(aliceTok, "seriesCharacterSave",
    { seriesId: 2, characterId: ariaId, name: "Hijacked" })).ok
  && (sqlite.query("SELECT name FROM characters WHERE id=?").get(ariaId) as any).name
    === "Aria Thornvale II");
// Dave belum terdaftar di titik ini; pakai user baru tanpa grup.
const erinTok = await register("erin");
check("outsider cannot add/edit/delete characters",
  !(await act(erinTok, "seriesCharacterSave",
    { seriesId: novelSeriesId, name: "Intruder" })).ok
  && !(await act(erinTok, "seriesCharacterSave",
    { seriesId: novelSeriesId, characterId: ariaId, name: "Hijacked" })).ok
  && !(await act(erinTok, "seriesCharacterDelete",
    { seriesId: novelSeriesId, characterId: ariaId })).ok);
// Edit Series metadata: pengelola boleh, orang luar tidak, field admin
// (approved/hidden/featured) tidak bisa diubah lewat jalur ini.
const seriesEditOk = await act(carolTok, "updateSeries",
  { id: novelSeriesId, title: "Rich Novel", synopsis: "Updated synopsis",
    approved: false, hidden: true, featured: true });
const novelRow = sqlite.query("SELECT synopsis,approved,hidden,featured FROM series WHERE id=?")
  .get(novelSeriesId) as any;
check("group Uploader edits series metadata, admin-only fields untouched",
  seriesEditOk.ok && novelRow.synopsis === "Updated synopsis"
  && novelRow.approved === 1 && novelRow.hidden === 0 && novelRow.featured === 0);
check("outsider cannot edit series metadata",
  !(await act(erinTok, "updateSeries", { id: novelSeriesId, title: "Hijacked" })).ok
  && (sqlite.query("SELECT title FROM series WHERE id=?").get(novelSeriesId) as any).title
    === "Rich Novel");
check("edit series to an existing title rejected",
  !(await act(aliceTok, "updateSeries", { id: novelSeriesId, title: "Safe Tale" })).ok);
// Hapus gambar saja, lalu hapus karakter (favorit + file ikut bersih).
check("removeImage clears character image and deletes blob",
  (await act(aliceTok, "seriesCharacterSave",
    { seriesId: novelSeriesId, characterId: ariaId, name: "Aria Thornvale II",
      role: "Deuteragonist", removeImage: true })).ok
  && (sqlite.query("SELECT image_blob_key FROM characters WHERE id=?").get(ariaId) as any)
    .image_blob_key === null
  && deletedBlobs.includes(ariaRow2.image_blob_key));
sqlite.query("INSERT INTO fav_chars (user_id,character_id) VALUES (?,?)").run(bobId, ariaId);
check("admin deletes character with favorites cascade",
  (await act(adminTok, "seriesCharacterDelete",
    { seriesId: novelSeriesId, characterId: ariaId })).ok
  && !sqlite.query("SELECT id FROM characters WHERE id=?").get(ariaId)
  && !sqlite.query("SELECT id FROM fav_chars WHERE character_id=?").get(ariaId));

// --- password strength + confirm + profile name + captcha ---
for (const [label, pw] of [["no uppercase", "password-123"], ["no lowercase", "PASSWORD-123"],
  ["no number", "Password-abc"], ["no symbol", "Password123"], ["too short", "Pa-1"]] as const) {
  const r = await call("auth", { mode: "register", username: "weakling", profileName: "",
    email: "w@example.com", password: pw, confirmPassword: pw, code: "" });
  check("weak password rejected (" + label + ")", !r.ok && /Password must contain/.test(r.message));
}
check("register confirm mismatch rejected server-side", !(await call("auth",
  { mode: "register", username: "mismatch", profileName: "", email: "m@example.com",
    password: STRONG, confirmPassword: "Password-124", code: "" })).ok);
check("register invalid profile name rejected", !(await call("auth",
  { mode: "register", username: "badname", profileName: "<script>alert(1)</script>",
    email: "b@example.com", password: STRONG, confirmPassword: STRONG, code: "" })).ok);
const daveTok = await register("dave", "Dave Reads");
{
  const dupUser = await call("auth", { mode: "register", username: "DAVE", profileName: "",
    email: "dave-other@example.com", password: STRONG, confirmPassword: STRONG, code: "",
    ...(await solveCaptcha()) });
  check("register duplicate username rejected (inline-mappable message)",
    !dupUser.ok && dupUser.message === "That username is taken.");
}
const daveId = userId("dave");
check("profile name stored + shown in bootstrap (me + users, username kept)",
  (sqlite.query("SELECT profile_name FROM users WHERE id=?").get(daveId) as any).profile_name === "Dave Reads"
  && (await boot(daveTok)).me.profileName === "Dave Reads"
  && (await boot()).users.find((u: any) => u.id === daveId)?.username === "dave");
check("profile name edit works", (await act(daveTok, "profile",
  { bio: "", profileName: "Dave the Reader" })).ok
  && (await boot(daveTok)).me.profileName === "Dave the Reader");
check("profile name invalid edit rejected",
  !(await act(daveTok, "profile", { bio: "", profileName: "x".repeat(41) })).ok);
check("blank profile name resets to username",
  (await act(daveTok, "profile", { bio: "", profileName: "  " })).ok
  && (await boot(daveTok)).me.profileName === "dave");
await act(daveTok, "profile", { bio: "", profileName: "Dave Reads" });

// slider captcha gates login
check("login without captcha rejected", !(await call("auth",
  { mode: "login", username: "dave", email: "", password: STRONG, code: "" })).ok);
check("login with unknown captcha token rejected", !(await call("auth",
  { mode: "login", username: "dave", email: "", password: STRONG, code: "",
    captchaId: "nope", captchaHoneypot: "", captchaHoldMs: 600 })).ok);
{
  const fast = JSON.parse((await call("captchaChallenge", {})).data);
  check("login submitted too fast after challenge rejected", !(await call("auth",
    { mode: "login", username: "dave", email: "", password: STRONG, code: "",
      captchaId: fast.id, captchaHoneypot: "", captchaHoldMs: 600 })).ok);
  const honey = await solveCaptcha();
  check("login with filled honeypot rejected", !(await call("auth",
    { mode: "login", username: "dave", email: "", password: STRONG, code: "",
      ...honey, captchaHoneypot: "https://spam.example" })).ok);
  const noDrag = await solveCaptcha();
  check("login without plausible drag/hold duration rejected", !(await call("auth",
    { mode: "login", username: "dave", email: "", password: STRONG, code: "",
      ...noDrag, captchaHoldMs: 10 })).ok);
  const good = await solveCaptcha();
  check("login with solved slider captcha works", (await call("auth",
    { mode: "login", username: "dave", email: "", password: STRONG, code: "", ...good })).ok);
  check("captcha challenge is single-use", !(await call("auth",
    { mode: "login", username: "dave", email: "", password: STRONG, code: "", ...good })).ok);
}
check("register without captcha rejected", !(await call("auth",
  { mode: "register", username: "nocaptcha", profileName: "", email: "n@example.com",
    password: STRONG, confirmPassword: STRONG, code: "" })).ok);

// change password: weak + mismatch rejected, strong + confirm works
check("changePassword weak rejected",
  !(await act(daveTok, "changePassword",
    { oldPassword: STRONG, newPassword: "password-456", confirmPassword: "password-456" })).ok);
check("changePassword confirm mismatch rejected server-side",
  !(await act(daveTok, "changePassword",
    { oldPassword: STRONG, newPassword: "Newpass-456", confirmPassword: "Newpass-457" })).ok);
check("changePassword strong + confirm works",
  (await act(daveTok, "changePassword",
    { oldPassword: STRONG, newPassword: "Newpass-456", confirmPassword: "Newpass-456" })).ok
  && (await login("dave", "Newpass-456")).ok);

// reset via link: weak + mismatch rejected, strong + confirm works;
// kode reset lama dari admin tidak lagi diterima.
{
  const linkToken = "dave-reset-link-token-0123456789abcdef";
  const digest = await crypto.subtle.digest("SHA-256",
    new TextEncoder().encode(linkToken));
  const hash = [...new Uint8Array(digest)]
    .map((x) => x.toString(16).padStart(2, "0")).join("");
  sqlite.query("INSERT INTO prefs (user_id,key,value) VALUES (?,'resetTokenHash',?),(?,'resetTokenExp',?)")
    .run(daveId, hash, daveId, String(Date.now() + 3600000));
  check("reset weak password rejected", !(await call("auth",
    { mode: "resetLink", username: "", email: "", password: "password-789",
      confirmPassword: "password-789", code: "", token: linkToken })).ok);
  check("reset confirm mismatch rejected", !(await call("auth",
    { mode: "resetLink", username: "", email: "", password: "Resetpass-789",
      confirmPassword: "Resetpass-790", code: "", token: linkToken })).ok);
  check("old admin reset code no longer works", !(await call("auth",
    { mode: "reset", username: "dave", email: "", password: "Resetpass-789",
      confirmPassword: "Resetpass-789", code: "654321" })).ok);
  check("reset strong + confirm works", (await call("auth",
    { mode: "resetLink", username: "", email: "", password: "Resetpass-789",
      confirmPassword: "Resetpass-789", code: "", token: linkToken })).ok);
}

// Turnstile: admin keys -> mode turnstile, secret masked/never public,
// siteverify mocked (real Cloudflare untested without keys)
const saveTs = await call("admin", { token: adminTok, kind: "saveSettings",
  payload: JSON.stringify({ patch: { turnstileSiteKey: "0x4AAAA-test-site",
    turnstileSecretKey: "0x4AAAA-test-secret-9999" } }) });
check("admin saves Turnstile keys", saveTs.ok);
const bootTs = await boot();
check("bootstrap exposes Turnstile mode + site key, never secret",
  bootTs.site.captchaMode === "turnstile"
  && bootTs.site.turnstileSiteKey === "0x4AAAA-test-site"
  && !JSON.stringify(bootTs).includes("test-secret"));
const adminTs = JSON.parse((await call("adminData", { token: adminTok })).data);
check("adminData Turnstile secret masked (has + last4 only)",
  adminTs.settings.turnstileSiteKey === "0x4AAAA-test-site"
  && adminTs.settings.turnstileSecretKey.has === true
  && adminTs.settings.turnstileSecretKey.last4 === "9999"
  && !JSON.stringify(adminTs).includes("test-secret"));
// --- feedback: guest boleh kirim, honeypot/validasi, admin saja yang baca ---
{
  const guestFb = await act("", "feedback",
    { category: "Bug", message: "Reader page jumps when images load on my phone.", name: "Guest Reader", email: "guest@example.com", page: "/feedback" });
  check("guest can send feedback without an account", guestFb.ok);
  const memberFb = await act(aliceTok, "feedback",
    { category: "Idea", message: "A reading streak widget would be lovely.", page: "/feedback" });
  check("member feedback tied to account", memberFb.ok);
  check("too-short feedback rejected",
    !(await act("", "feedback", { category: "Bug", message: "bad" })).ok);
  check("bad contact email rejected",
    !(await act("", "feedback", { category: "Bug", message: "Something broke on the series page.", email: "nope" })).ok);
  const honey = await act("", "feedback",
    { category: "Other", message: "Buy cheap followers now please visit spam.", website: "http://spam.example" });
  const fbRows = sqlite.query("SELECT category,message,user_id FROM feedback ORDER BY id").all() as any[];
  check("honeypot feedback silently dropped", honey.ok && fbRows.length === 2);
  check("feedback rows stored with guest/member split",
    fbRows[0].user_id === null && fbRows[1].user_id === aliceId);
  const adminFb = JSON.parse((await call("adminData", { token: adminTok })).data);
  check("admin reads feedback list + new count",
    adminFb.feedback.length === 2 && adminFb.stats.newFeedback === 2
    && adminFb.feedback.some((f: any) => f.username === "alice"));
  check("non-admin cannot read feedback via adminData",
    !(await call("adminData", { token: aliceTok })).ok);
  check("feedback never leaks into public bootstrap",
    !JSON.stringify(await boot()).includes("Reader page jumps"));
  const fbId = adminFb.feedback[0].id;
  check("admin marks feedback read",
    (await call("admin", { token: adminTok, kind: "feedbackRead", payload: JSON.stringify({ id: fbId }) })).ok);
  check("non-admin cannot delete feedback",
    !(await call("admin", { token: aliceTok, kind: "feedbackDelete", payload: JSON.stringify({ id: fbId }) })).ok);
  check("admin deletes feedback",
    (await call("admin", { token: adminTok, kind: "feedbackDelete", payload: JSON.stringify({ id: fbId }) })).ok
    && (sqlite.query("SELECT COUNT(*) AS n FROM feedback").get() as any).n === 1);
}
check("captchaChallenge reports turnstile mode",
  JSON.parse((await call("captchaChallenge", {})).data).mode === "turnstile");
{
  // Turnstile aktif: app tidak bisa register/forgot, diarahkan ke web
  // tanpa membocorkan secret dan tanpa melemahkan verifikasi.
  const mob = async (op: string, payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token: "", payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  const mCap = await mob("captcha");
  check("mobile captcha reports turnstile + registerViaWeb, no secret",
    mCap.ok && mCap.json.mode === "turnstile"
    && mCap.json.registerViaWeb === true
    && !JSON.stringify(mCap).includes("test-secret"));
  const mRegTs = await mob("register", { username: "mobturnstile", profileName: "",
    email: "mobturnstile@example.com", password: STRONG, confirmPassword: STRONG,
    captchaId: "x", captchaHoneypot: "", captchaHoldMs: 600 });
  check("mobile register under Turnstile directed to web, no account created",
    !mRegTs.ok && mRegTs.status === 400
    && mRegTs.json.registerViaWeb === true
    && !sqlite.query("SELECT id FROM users WHERE username='mobturnstile'").get());
  const mForgotTs = await mob("forgot", { email: "dave@example.com" });
  check("mobile forgot under Turnstile directed to web",
    !mForgotTs.ok && mForgotTs.status === 400
    && mForgotTs.json.registerViaWeb === true);
}
const realFetch = globalThis.fetch;
let siteverifyBody = "";
globalThis.fetch = (async (url: any, init: any) => {
  if (String(url).includes("challenges.cloudflare.com/turnstile/v0/siteverify")) {
    siteverifyBody = String(init?.body || "");
    const ok = siteverifyBody.includes("response=good-token");
    return new Response(JSON.stringify({ success: ok }), { status: 200,
      headers: { "content-type": "application/json" } });
  }
  return realFetch(url, init);
}) as typeof fetch;
try {
  check("Turnstile login without token rejected (fail closed)", !(await call("auth",
    { mode: "login", username: "dave", email: "", password: "Resetpass-789", code: "",
      turnstileToken: "" })).ok);
  check("Turnstile login with bad token rejected (mocked siteverify)", !(await call("auth",
    { mode: "login", username: "dave", email: "", password: "Resetpass-789", code: "",
      turnstileToken: "bad-token" })).ok);
  check("Turnstile login with good token works (mocked siteverify)", (await call("auth",
    { mode: "login", username: "dave", email: "", password: "Resetpass-789", code: "",
      turnstileToken: "good-token" })).ok
    && siteverifyBody.includes("secret=0x4AAAA-test-secret-9999"));
} finally { globalThis.fetch = realFetch; }
const clearTs = await call("admin", { token: adminTok, kind: "saveSettings",
  payload: JSON.stringify({ patch: { turnstileSecretKeyClear: true } }) });
check("clearing Turnstile secret falls back to slider",
  clearTs.ok && (await boot()).site.captchaMode === "slider"
  && (await boot()).site.turnstileSiteKey === "");

// --- Naver manhwa candidates: parser defensif + allowlist cover ---
{
  const live = parseNaverCandidates({ searchWebtoonResult: { totalCount: 1, searchViewList: [{
    titleId: 838432, titleName: "우렉 마지노", displayAuthor: "SIU",
    thumbnailUrl: "https://image-comic.pstatic.net/webtoon/838432/thumbnail/x.jpg",
    synopsis: "  외전   이야기 ", finished: false, adult: false, nineteen: true,
    genreList: [{ type: "FANTASY", description: "판타지" }],
  }] } });
  check("naver candidate parsed (manhwa/comic, source, externalId)",
    live.length === 1 && live[0].source === "Naver" && live[0].externalId === "838432"
    && live[0].type === "Manhwa" && live[0].format === "Comic" && live[0].author === "SIU");
  check("naver candidate status/adult/genre/synopsis/cover",
    live[0].status === "Ongoing" && live[0].adult === true && live[0].genres === "Fantasy"
    && live[0].synopsis === "외전 이야기"
    && live[0].coverUrl === "https://image-comic.pstatic.net/webtoon/838432/thumbnail/x.jpg");
  const variant = parseNaverCandidates({ searchWebtoonResult: { titleList: [
    { id: 7, title: "Alt Shape", author: "A", thumbnail: "http://image-comic.pstatic.net/x.jpg",
      finish: true, genreList: [{ description: "액션" }] },
    { id: 7, title: "Duplicate id" }, { titleName: "No id" }, null, "junk",
  ] } });
  check("naver variant shape + dedupe + http cover dropped",
    variant.length === 1 && variant[0].status === "Completed"
    && variant[0].genres === "Action" && variant[0].coverUrl === "");
  check("naver garbage/empty responses yield no candidates",
    parseNaverCandidates(null).length === 0 && parseNaverCandidates({}).length === 0
    && parseNaverCandidates({ searchWebtoonResult: { searchViewList: "nope" } }).length === 0);
  const en = parseWebtoonEnCandidates(
    '<a href="/en/fantasy/tower-of-god/list?title_no=95"><img src="https://webtoon-phinf.pstatic.net/x.jpg" alt="Tower of God"><p class="title">Tower of God</p><p class="author">SIU</p></a>'
    + '<a href="/en/canvas/foo/list?title_no=1"><p class="title">Canvas Foo</p></a>');
  const enFull = enrichWebtoonEnCandidate(en[0],
    '<p class="genre">Fantasy, Action</p><p class="summary">Climb &amp; survive.</p><span>COMPLETED</span>');
  check("webtoon EN originals candidate parsed + enriched, canvas skipped",
    en.length === 1 && en[0].source === "Naver Webtoon" && en[0].year === 0
    && enFull.genres === "Fantasy,Action" && enFull.synopsis === "Climb & survive."
    && enFull.status === "Completed" && !("detailUrl" in enFull));
  const anilist = parseAniListNovelCandidates({ data: { Page: { media: [{
    id: 123, title: { english: "Test Novel", romaji: "Tesuto", native: "テスト" },
    synonyms: ["Test Novel", "Alt Name"], description: "A <br>story &amp; more.",
    status: "FINISHED", startDate: { year: 2020 }, genres: ["Fantasy", "Ecchi"],
    tags: [{ name: "Magic", rank: 80 }, { name: "Spoiler Tag", rank: 99, isMediaSpoiler: true }],
    isAdult: false, coverImage: { extraLarge: "https://s4.anilist.co/file/x.jpg" },
    staff: { edges: [{ role: "Art", node: { name: { full: "Artist A" } } },
      { role: "Story", node: { name: { full: "Author A" } } }] },
  }, { id: 123, title: { english: "Duplicate" } }, { title: { english: "No id" } }] } } });
  check("anilist novel candidate parsed (novel, author, alt, cover)",
    anilist.length === 1 && anilist[0].source === "AniList" && anilist[0].type === "Novel"
    && anilist[0].format === "Novel" && anilist[0].author === "Author A"
    && anilist[0].altTitles === "Tesuto, テスト, Alt Name" && anilist[0].year === 2020
    && anilist[0].coverUrl === "https://s4.anilist.co/file/x.jpg");
  check("anilist status/rating/genres/tags/synopsis, spoiler tag dropped",
    anilist[0].status === "Completed" && anilist[0].contentRating === "Suggestive"
    && anilist[0].adult === false && anilist[0].genres === "Fantasy"
    && anilist[0].tags.includes("Magic") && !anilist[0].tags.includes("Spoiler Tag")
    && anilist[0].synopsis === "A story & more."
    && parseAniListNovelCandidates(null).length === 0);
const kitsu = parseKitsuNovelCandidates({ data: [{
    id: "42", type: "manga", attributes: {
      canonicalTitle: "Tesuto Novel", subtype: "novel", status: "finished",
      titles: { en: "Test Novel", en_jp: "Tesuto Novel", ja_jp: "テスト" },
      abbreviatedTitles: ["TN"], synopsis: "A <b>light</b> story &amp; more.",
      startDate: "2021-04-01", ageRating: "PG", nsfw: false,
      posterImage: { large: "https://media.kitsu.app/manga/poster_images/42/large.jpg" },
    }, relationships: {
      categories: { data: [{ id: "1", type: "categories" }] },
      genres: { data: [{ id: "2", type: "genres" }] },
    },
  }, { id: "42", type: "manga", attributes: { canonicalTitle: "Duplicate", subtype: "novel" } },
  { id: "43", type: "manga", attributes: { canonicalTitle: "Comic Only", subtype: "manga" } },
  { id: "44", type: "manga", attributes: { canonicalTitle: "Adult Novel", subtype: "novel",
      ageRating: "R18", nsfw: true } }],
    included: [
      { id: "1", type: "categories", attributes: { title: "Fantasy" } },
      { id: "2", type: "genres", attributes: { name: "Magic" } },
    ] });
  check("kitsu novel candidate parsed (novel only, alt, genre/tag, cover)",
    kitsu.length === 2 && kitsu[0].source === "Kitsu" && kitsu[0].externalId === "42"
    && kitsu[0].type === "Novel" && kitsu[0].format === "Novel"
    && kitsu[0].title === "Test Novel" && kitsu[0].altTitles.includes("TN")
    && kitsu[0].status === "Completed" && kitsu[0].year === 2021
    && kitsu[0].genres === "Fantasy" && kitsu[0].tags.includes("Magic")
    && kitsu[0].synopsis === "A light story & more."
    && kitsu[0].coverUrl === "https://media.kitsu.app/manga/poster_images/42/large.jpg");
  check("kitsu R18/nsfw is adult, garbage yields no candidates",
    kitsu[1].adult === true && kitsu[1].contentRating === "Pornographic"
    && parseKitsuNovelCandidates(null).length === 0
    && parseKitsuNovelCandidates({ data: "nope" }).length === 0);
  const syosetu = parseSyosetuCandidates([{ allcount: 2 }, {
    title: "テスト小説", ncode: "N1234AB", writer: "作者", story: " あらすじ  です ",
    genre: 201, keyword: "異世界 魔法", general_firstup: "2019-05-01 00:00:00",
    end: 1, isstop: 0, isr15: 1, istensei: 1,
  }, { title: "完結作", ncode: "n5678cd", writer: "B", story: "", genre: 102,
    keyword: "", general_firstup: "2021-01-01 00:00:00", end: 0, isstop: 0, isr15: 0 }]);
  check("syosetu candidates parsed (allcount skipped, genre/status/year)",
    syosetu.length === 2 && syosetu[0].source === "Syosetu"
    && syosetu[0].externalId === "n1234ab" && syosetu[0].type === "Novel"
    && syosetu[0].genres === "Fantasy" && syosetu[0].status === "Ongoing"
    && syosetu[0].year === 2019 && syosetu[1].status === "Completed"
    && syosetu[1].genres === "Romance");
  check("syosetu R15 is suggestive not adult, keywords become tags",
    syosetu[0].contentRating === "Suggestive" && syosetu[0].adult === false
    && syosetu[0].tags.includes("異世界") && syosetu[0].tags.includes("Reincarnation")
    && syosetu[0].synopsis === "あらすじ です"
    && parseSyosetuCandidates([{ allcount: 0 }]).length === 0
    && parseSyosetuCandidates(null).length === 0);
  const gbooks = parseGoogleBooksCandidates({ items: [{
    id: "gb1", volumeInfo: { title: "Book Novel", subtitle: "Vol. 1",
      authors: ["Writer G"], publishedDate: "2018-03-01",
      categories: ["Fiction / Fantasy", "Fiction / Romance"],
      description: "Desc <b>here</b>.", maturityRating: "NOT_MATURE",
      imageLinks: { thumbnail: "http://books.google.com/books/content?id=gb1" } },
  }, { id: "gb1", volumeInfo: { title: "Duplicate" } }, { volumeInfo: {} }] });
  check("google books novel candidate parsed (https cover, genres)",
    gbooks.length === 1 && gbooks[0].source === "Google Books"
    && gbooks[0].type === "Novel" && gbooks[0].author === "Writer G"
    && gbooks[0].year === 2018 && gbooks[0].genres === "Fantasy,Romance"
    && gbooks[0].coverUrl === "https://books.google.com/books/content?id=gb1"
    && gbooks[0].synopsis === "Desc here."
    && parseGoogleBooksCandidates(null).length === 0);
  check("candidate cover allowlist: known https hosts only",
    allowedCandidateCoverUrl("https://image-comic.pstatic.net/a.jpg") !== ""
    && allowedCandidateCoverUrl("https://uploads.mangadex.org/a.jpg") !== ""
    && allowedCandidateCoverUrl("https://covers.openlibrary.org/a.jpg") !== ""
    && allowedCandidateCoverUrl("https://webtoon-phinf.pstatic.net/a.jpg") !== ""
    && allowedCandidateCoverUrl("https://swebtoon-phinf.pstatic.net/a.jpg") !== ""
    && allowedCandidateCoverUrl("https://s4.anilist.co/a.jpg") !== ""
    && allowedCandidateCoverUrl("https://media.kitsu.app/a.jpg") !== ""
    && allowedCandidateCoverUrl("https://media.kitsu.app.evil.com/a.jpg") === ""
    && allowedCandidateCoverUrl("https://books.google.com/a.jpg") !== ""
    && allowedCandidateCoverUrl("https://s4.anilist.co.evil.com/a.jpg") === ""
    && allowedCandidateCoverUrl("http://image-comic.pstatic.net/a.jpg") === ""
    && allowedCandidateCoverUrl("https://evil.pstatic.net/a.jpg") === ""
    && allowedCandidateCoverUrl("https://image-comic.pstatic.net.evil.com/a.jpg") === ""
    && allowedCandidateCoverUrl("not a url") === "");
  const appSrc = readFileSync(join(ROOT, "client/src/App.tsx"), "utf8");
  check("series page shows Source label, no Uploaded by",
    !appSrc.includes("Uploaded by {") && appSrc.split("Source: {sourceLabel}").length === 3
    && appSrc.includes('||"Manual"') && appSrc.includes("Naver for manhwa"));
  const themeCss = readFileSync(join(ROOT, "client/src/theme.css"), "utf8");
  check("mobile bottom tab bar safe-area utilities defined in self-host CSS",
    themeCss.includes(".bottom-safe-offset-3{bottom:calc(.75rem + env(safe-area-inset-bottom))}")
    && appSrc.includes('className="tabbar fixed inset-x-3 bottom-safe-offset-3'));
  check("Source field editable in add + edit series, default Manual",
    appSrc.split('aria-label="Source"').length === 4
    && appSrc.includes('externalSource:"Manual"')
    && appSrc.includes('list="series-source-options"'));
}

// --- Community: forum create/adult filtering/permission + chat reply/reaction ---
{
  const erinTok = await register("commerin");
  check("forum safe post created by signed-in user",
    (await act(bobTok, "communityPost",
      { category: "Theories", title: "Who is the masked reader?", body: "My theory post.", adult: false })).ok);
  const safePost = sqlite.query(
    "SELECT id,public_id,category,adult FROM community_posts WHERE title='Who is the masked reader?'").get() as any;
  check("forum post gets opaque publicId + category kept",
    !!safePost && /^[A-Za-z0-9]{16}$/.test(safePost.public_id) && safePost.category === "Theories");
  check("guest reads safe forum post",
    (await boot()).communityPosts.some((x: any) => x.id === safePost.id));
  check("18+ forum post rejected without adult opt-in",
    !(await act(bobTok, "communityPost",
      { category: "General", title: "Adult thread", body: "x", adult: true })).ok);
  check("18+ forum post created after adult opt-in (alice)",
    (await act(aliceTok, "communityPost",
      { category: "General", title: "Adult only thread", body: "grown-up talk", adult: true })).ok);
  const adultPost = sqlite.query(
    "SELECT id FROM community_posts WHERE title='Adult only thread'").get() as any;
  check("guest + non-opted user cannot see 18+ forum post",
    !(await boot()).communityPosts.some((x: any) => x.id === adultPost.id)
    && !(await boot(bobTok)).communityPosts.some((x: any) => x.id === adultPost.id));
  await act(erinTok, "adultOptIn", { confirm: true });
  check("opted-in user with safeMode off sees 18+ forum post",
    (await boot(erinTok)).communityPosts.some((x: any) => x.id === adultPost.id));
  await act(erinTok, "pref", { key: "safeMode", value: "1" });
  check("safeMode on hides 18+ forum post again (server-side)",
    !(await boot(erinTok)).communityPosts.some((x: any) => x.id === adultPost.id));
  await act(erinTok, "pref", { key: "safeMode", value: "0" });
  check("like on invisible 18+ post rejected",
    !(await act(bobTok, "communityPostLike", { id: adultPost.id })).ok);
  check("forum like toggles + bookmark pref saved",
    (await act(aliceTok, "communityPostLike", { id: safePost.id })).ok
    && (sqlite.query("SELECT likes FROM community_posts WHERE id=?").get(safePost.id) as any).likes === 1
    && (await act(aliceTok, "communityPostSave", { id: safePost.id })).ok
    && ((await boot(aliceTok)).prefs.savedCommunityPosts || "").split(",").includes(String(safePost.id)));
  check("forum comment + reply stored with commentCount",
    (await act(aliceTok, "comment", { communityPostId: safePost.id, body: "Great theory" })).ok
    && (await boot()).communityPosts.find((x: any) => x.id === safePost.id)?.commentCount === 1);
  const forumComment = sqlite.query(
    "SELECT id FROM comments WHERE community_post_id=?").get(safePost.id) as any;
  check("forum comment reply inherits community scope",
    (await act(bobTok, "comment",
      { communityPostId: safePost.id, parentId: forumComment.id, body: "Agreed" })).ok
    && (sqlite.query("SELECT community_post_id FROM comments WHERE body='Agreed'").get() as any)
      .community_post_id === safePost.id);
  check("non-author cannot delete forum post, non-admin cannot pin",
    !(await act(aliceTok, "communityPostDelete", { id: safePost.id })).ok
    && !(await act(bobTok, "communityPostPin", { id: safePost.id })).ok);
  check("admin pin + close forum post; closed rejects replies",
    (await act(adminTok, "communityPostPin", { id: safePost.id })).ok
    && (await act(adminTok, "communityPostClose", { id: safePost.id })).ok
    && !(await act(aliceTok, "comment", { communityPostId: safePost.id, body: "late" })).ok);
  await act(adminTok, "communityPostClose", { id: safePost.id });
  // chat rooms: reply same-channel only, reactions whitelist + toggle
  check("chat message posted in general",
    (await act(bobTok, "post", { channel: "general", body: "hello room" })).ok);
  const chatMsg = sqlite.query("SELECT id FROM posts WHERE body='hello room'").get() as any;
  check("chat reply in same channel ok",
    (await act(aliceTok, "post",
      { channel: "general", body: "hi bob", parentId: chatMsg.id })).ok);
  check("chat reply to message in another channel rejected",
    !(await act(aliceTok, "post",
      { channel: "spoilers", body: "cross", parentId: chatMsg.id })).ok);
  check("reaction toggle on/off + whitelist enforced",
    (await act(aliceTok, "postReact", { id: chatMsg.id, emoji: "🔥" })).ok
    && (await boot()).posts.find((p: any) => p.id === chatMsg.id)
      ?.reactions?.["🔥"]?.includes(aliceId)
    && !(await act(aliceTok, "postReact", { id: chatMsg.id, emoji: "💣" })).ok
    && (await act(aliceTok, "postReact", { id: chatMsg.id, emoji: "🔥" })).ok
    && !(await boot()).posts.find((p: any) => p.id === chatMsg.id)?.reactions?.["🔥"]);
  const png1x1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  check("chat image: sniff mismatch rejected, valid PNG stored + exposed as imageUrl",
    !(await act(bobTok, "post", { channel: "general", body: "",
      imageBase64: png1x1, imageMimeType: "image/jpeg" })).ok
    && (await act(bobTok, "post", { channel: "general", body: "pic",
      imageBase64: png1x1, imageMimeType: "image/png" })).ok
    && !!(await boot()).posts.find((p: any) => p.body === "pic")?.imageUrl);
  check("announcements is admin-only",
    !(await act(bobTok, "post", { channel: "announcements", body: "fake news" })).ok
    && (await act(adminTok, "post", { channel: "announcements", body: "real news" })).ok);
  // report integration + auto-hide target type
  check("report communityPost accepted, own post rejected",
    (await act(aliceTok, "report",
      { targetType: "communityPost", targetId: safePost.id, reason: "spam" })).ok
    && !(await act(bobTok, "report",
      { targetType: "communityPost", targetId: safePost.id, reason: "mine" })).ok);
  // communityPostingEnabled gate covers forum + chat, admin exempt
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { communityPostingEnabled: false } }) });
  check("communityPostingEnabled off blocks forum + chat for users, not admin",
    !(await act(bobTok, "communityPost",
      { category: "Help", title: "Blocked post", body: "x", adult: false })).ok
    && !(await act(bobTok, "post", { channel: "general", body: "blocked" })).ok
    && (await act(adminTok, "post", { channel: "general", body: "admin still can" })).ok);
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { communityPostingEnabled: true } }) });
  // rich text forum post: sanitasi server, tag maks 3, kategori Reviews
  check("rich text forum post sanitized + tags capped at 3 (Reviews)",
    (await act(bobTok, "communityPost", { category: "Reviews",
      title: "Rich review thread",
      body: '<p><strong>Bold</strong> take</p><script>alert(1)</script>'
        + '<p><a href="javascript:alert(1)">bad link</a> '
        + '<img src="https://evil.example/x.png" onerror="alert(1)"></p>',
      tags: ["#Review", "Manga", "review", "Spoiler-free", "Extra"], adult: false })).ok
    && (() => { const row = sqlite.query(
        "SELECT body,tags FROM community_posts WHERE title='Rich review thread'").get() as any;
      return row && row.body.includes("<strong>Bold</strong>")
        && !/script|javascript:|onerror|evil\.example/.test(row.body)
        && row.tags.split(",").length === 3; })());
  const richPost = sqlite.query(
    "SELECT id FROM community_posts WHERE title='Rich review thread'").get() as any;
  check("bootstrap exposes tags array + score + sanitized body; plain old post unchanged",
(await boot()).communityPosts.find((x: any) => x.id === richPost.id)?.tags?.length === 3
    && (await boot()).communityPosts.find((x: any) => x.id === richPost.id)?.score === 0
    && !(await boot()).communityPosts.find((x: any) => x.id === richPost.id)?.body.includes("script")
    && (await boot()).communityPosts.find((x: any) => x.id === safePost.id)?.body === "My theory post.");
  // downvote: saling eksklusif dengan upvote (alice sudah upvote safePost)
  check("downvote replaces upvote (score -1, prefs exclusive)",
    (await act(aliceTok, "communityPostVote", { id: safePost.id, dir: -1 })).ok
    && (() => { const row = sqlite.query(
        "SELECT likes,dislikes FROM community_posts WHERE id=?").get(safePost.id) as any;
      return row.likes === 0 && row.dislikes === 1; })()
    && (await boot(aliceTok)).communityPosts.find((x: any) => x.id === safePost.id)?.score === -1
    && (await boot(aliceTok)).communityPosts.find((x: any) => x.id === safePost.id)?.upvotes === 0
    && (await boot(aliceTok)).communityPosts.find((x: any) => x.id === safePost.id)?.downvotes === 1
    && (await boot(aliceTok)).communityPosts.find((x: any) => x.id === safePost.id)?.myVote === -1
    && !(((await boot(aliceTok)).prefs.likedCommunityPosts || "").split(",").includes(String(safePost.id)))
    && ((await boot(aliceTok)).prefs.dislikedCommunityPosts || "").split(",").includes(String(safePost.id)));
  check("downvote toggles off, upvote via vote restores score",
    (await act(aliceTok, "communityPostVote", { id: safePost.id, dir: -1 })).ok
    && (await act(aliceTok, "communityPostVote", { id: safePost.id, dir: 1 })).ok
    && (await boot()).communityPosts.find((x: any) => x.id === safePost.id)?.score === 1);
  check("vote on invisible 18+ post rejected",
    !(await act(bobTok, "communityPostVote", { id: adultPost.id, dir: -1 })).ok);
  // follow user untuk feed Following
  check("followUser toggles + bootstrap followingUserIds, self-follow rejected",
    (await act(aliceTok, "followUser", { id: bobId })).ok
    && (await boot(aliceTok)).followingUserIds.includes(bobId)
    && !(await act(aliceTok, "followUser", { id: aliceId })).ok
    && (await act(aliceTok, "followUser", { id: bobId })).ok
    && !(await boot(aliceTok)).followingUserIds.includes(bobId));
  // angka + daftar followers/following di bootstrap publik
  check("follow counts + userFollows in bootstrap",
    (await act(aliceTok, "followUser", { id: bobId })).ok
    && (await act(bobTok, "followUser", { id: aliceId })).ok
    && await (async () => { const b = await boot();
      const bob = b.users.find((u: any) => u.id === bobId);
      const alice = b.users.find((u: any) => u.id === aliceId);
      return bob?.followerCount >= 1 && bob?.followingCount >= 1
        && alice?.followerCount >= 1 && alice?.followingCount >= 1
        && b.userFollows.some((f: any) => f.userId === aliceId && f.targetUserId === bobId)
        && b.userFollows.some((f: any) => f.userId === bobId && f.targetUserId === aliceId); })()
    && (await boot(aliceTok)).me.followerCount >= 1);
  // block memutus follow dua arah; follow saat block ditolak dua arah
  check("block severs follows both ways, follow rejected while blocked",
    (await act(aliceTok, "block", { name: "bob" })).ok
    && await (async () => { const b = await boot(aliceTok);
      return !b.followingUserIds.includes(bobId)
        && !b.userFollows.some((f: any) =>
          (f.userId === aliceId && f.targetUserId === bobId)
          || (f.userId === bobId && f.targetUserId === aliceId)); })()
    && !(await act(aliceTok, "followUser", { id: bobId })).ok
    && !(await act(bobTok, "followUser", { id: aliceId })).ok
    && (await act(aliceTok, "block", { name: "bob" })).ok // unblock
    && (await act(aliceTok, "followUser", { id: bobId })).ok
    && (await act(aliceTok, "followUser", { id: bobId })).ok); // unfollow bersih
  // room baru + pin pesan chat (admin saja)
  check("new chat rooms accepted, unknown channel rejected",
    (await act(bobTok, "post", { channel: "manga", body: "manga room hi" })).ok
    && !(await act(bobTok, "post", { channel: "nope-room", body: "x" })).ok);
  check("chat pin is admin-only and exposed in bootstrap",
    !(await act(bobTok, "postPin", { id: chatMsg.id })).ok
    && (await act(adminTok, "postPin", { id: chatMsg.id })).ok
    && (await boot()).posts.find((p: any) => p.id === chatMsg.id)?.pinned === 1);
  check("forum editor image upload returns blob URL, bad mime rejected",
    await (async () => {
      const good = await act(bobTok, "communityImageUpload",
        { imageBase64: png1x1, imageMimeType: "image/png" });
      const bad = await act(bobTok, "communityImageUpload",
        { imageBase64: png1x1, imageMimeType: "image/jpeg" });
      return good.ok && String(good.data).startsWith("/blobs/") && !bad.ok; })());
  check("author deletes own forum post (comments cascade)",
    (await act(bobTok, "communityPostDelete", { id: safePost.id })).ok
    && (sqlite.query("SELECT COUNT(*) n FROM comments WHERE community_post_id=?")
      .get(safePost.id) as any).n === 0);
}

// --- Premium benefits: early chapters, badge flag, offline/listen gate,
// priority requests, exclusive reader themes/fonts, 5x vault, ads toggle ---
{
  // bob is Premium (granted above); alice/carol are free.
  const now = Date.now();
  sqlite.exec(`INSERT INTO series (id,title,type,status,genres,tags,synopsis,author,artist,year,hue,adult,approved,created_at,updated_at)
    VALUES (900,'Early Tale','Novel','Ongoing','Fantasy','','early','A','B',2026,1,0,1,${now},${now})`);
  sqlite.query(`INSERT INTO chapters (id,series_id,number,title,pages,content,status,scheduled_at,uploader_id,created_at)
    VALUES (900,900,1,'open ch',1,'<p>open text</p>','published',NULL,?,?),
           (901,900,2,'early ch',1,'<p>early secret text</p>','scheduled',?,?,?)`)
    .run(aliceId, now, now + 86400000, aliceId, now);
  const guestBoot = await boot(), freeBoot = await boot(carolTok),
    premBoot = await boot(bobTok), adminBoot = await boot(adminTok),
    uploaderBoot = await boot(aliceTok);
  check("early chapter hidden from guest + free, visible to premium/admin/uploader",
    !guestBoot.chapters.some((c: any) => c.id === 901)
    && !freeBoot.chapters.some((c: any) => c.id === 901)
    && premBoot.chapters.some((c: any) => c.id === 901 && c.earlyAccess === true)
    && adminBoot.chapters.some((c: any) => c.id === 901)
    && uploaderBoot.chapters.some((c: any) => c.id === 901));
  check("early chapter content never reaches free/guest bootstrap",
    !JSON.stringify(freeBoot).includes("early secret text")
    && !JSON.stringify(guestBoot).includes("early secret text"));
  check("free cannot comment/like/history on early chapter, premium can comment",
    !(await act(carolTok, "comment", { chapterId: 901, body: "hi" })).ok
    && !(await act(carolTok, "likeChapter", { id: 901 })).ok
    && !(await act(carolTok, "history", { seriesId: 900, chapterId: 901, progress: 50 })).ok
    && (await act(bobTok, "comment", { chapterId: 901, body: "early!" })).ok);
  check("public premium flag only on premium users (badge source)",
    premBoot.users.find((u: any) => u.id === bobId)?.premium === true
    && premBoot.users.find((u: any) => u.id === carolId)?.premium === false
    && guestBoot.users.find((u: any) => u.id === bobId)?.premium === true);
  // Badge: katalog berikon, terkunci tidak bisa diaktifkan (server).
  check("badge catalog matches hosted: 35 badges, icon per badge, genre/type badges",
    badgeCatalog({}).length === 35
    && badgeCatalog({}).every(d => !!d.icon && !!d.id)
    && ["Forum Poster","Moment Maker","Daily Streak","Night Owl","Early Adopter",
      "Trusted Uploader","Manhwa Specialist","Action","Genre Explorer","Admin"]
      .every(name => badgeCatalog({}).some(d => d.name === name)));
  check("reputation matches hosted formula: scaled points, daily caps, chat per 5, max 10000",
    (() => { const day = new Date("2026-12-23T10:00:00Z");
      const rows = emptyRepRows();
      // 15 komentar hari sama (2 review): like 15, talk cap 10, review cap 3.
      for (let i = 0; i < 15; i++)
        rows.comments.push({ kind: i < 2 ? "review" : "comment", likes: 1, createdAt: day });
      // 5 thread hari sama: like 0, thread cap 3 x +2.
      for (let i = 0; i < 5; i++) rows.groupPosts.push({ likes: 0, createdAt: day });
      // 30 chat hari sama: +4 maks; wall cap 3 x +1; DM tidak dihitung.
      for (let i = 0; i < 30; i++)
        rows.posts.push({ channel: "general", parentId: null, likes: 0, createdAt: day });
      for (let i = 0; i < 5; i++)
        rows.posts.push({ channel: "wall:1", parentId: null, likes: 0, createdAt: day });
      rows.posts.push({ channel: "dm:1:2", parentId: null, likes: 99, createdAt: day });
      rows.momentLikes = 4; rows.groupsJoined = 20; rows.groupsLed = 9;
      const capped = emptyRepRows();
      capped.comments.push({ kind: "comment", likes: 99999, createdAt: day });
      // Like 75 + talk 50 + review ekstra 20 + thread 45 + wall 15 +
      // chat 20 + momen 20 + gabung grup cap 100 + leader cap 250 = 595.
      return reputationScore(rows) === 595
        && reputationScore(capped) === 10000
        && reputationScore(emptyRepRows()) === 0; })());
  check("badge icon changes significantly every tier",
    badgeCatalog({}).every(d => !d.icons
      || (d.icons.length === d.steps.length
        && new Set(d.icons).size === d.icons.length))
    && badgeCatalog({ reputation: 25 }).find(d => d.id === "reputation")?.icon === "sprout"
    && badgeCatalog({ reputation: 300 }).find(d => d.id === "reputation")?.icon === "wind"
    && badgeTierIcon(badgeCatalog({})[0], 99) === "infinity");
  check("username popup data: earned badge ids only, badgeStats counters, rarity",
    (() => { const bob = guestBoot.users.find((u: any) => u.id === bobId);
      return Array.isArray(bob?.earnedBadges) && bob.earnedBadges.includes("premium")
        && typeof bob?.badgeStats?.comments === "number"
        && typeof bob?.badgeStats?.reputation === "number"
        && typeof bob?.badgeStats?.chaptersRead === "number"
        && typeof bob?.badgeRarity?.premium === "number"; })());
  check("locked/unknown badges cannot be equipped, earned can",
    !validateEquippedBadges("Admin", {}, false).ok
    && !validateEquippedBadges("Nope Badge", {}, false).ok
    && !validateEquippedBadges("Reputation", {}, false).ok
    && validateEquippedBadges("Reputation", { reputation: 25 }, false).ok
    && !(await act(carolTok, "pref", { key: "equippedBadges", value: "Admin" })).ok
    && !(await act(carolTok, "pref", { key: "equippedBadges", value: "Superstar" })).ok
    && (await act(carolTok, "pref", { key: "equippedBadges", value: "Early Adopter" })).ok
    && (await boot()).users.find((u: any) => u.id === carolId)
      ?.equippedBadges?.join(",") === "early-adopter");
  check("premium badge equippable only by premium, slot limit enforced",
    !(await act(carolTok, "pref", { key: "equippedBadges", value: "Premium Member" })).ok
    && (await act(bobTok, "pref",
      { key: "equippedBadges", value: "Premium Member,Early Adopter" })).ok
    && validateEquippedBadges("Reputation,Keyboard Warrior",
      { comments: 5, reputation: 25 }, false).ok
    && !validateEquippedBadges("Reputation,Keyboard Warrior,Power Reader",
      { comments: 5, bookmarks: 9, reputation: 25 }, false).ok
    && validateEquippedBadges(
      "Reputation,Early Adopter,Keyboard Warrior,Power Reader,List Curator",
      { comments: 5, bookmarks: 9, lists: 2, reputation: 25, early: 1 }, true).ok
    && !validateEquippedBadges(
      "Reputation,Early Adopter,Keyboard Warrior,Power Reader,List Curator,Forum Poster",
      { comments: 5, bookmarks: 9, lists: 2, forumPosts: 2, reputation: 25, early: 1 }, true).ok);
  sqlite.query("INSERT INTO prefs (user_id,key,value) VALUES (?,?,?) ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value")
    .run(carolId, "equippedBadges", "Admin,Reading Streak,Early Adopter");
  check("badge overlimit copy matches plan (free 2 / premium 5)",
    (() => { const free = validateEquippedBadges(
        "Reputation,Keyboard Warrior,Power Reader",
        { comments: 5, bookmarks: 9, reputation: 25 }, false);
      const prem = validateEquippedBadges(
        "Reputation,Early Adopter,Keyboard Warrior,Power Reader,List Curator,Forum Poster",
        { comments: 5, bookmarks: 9, lists: 2, forumPosts: 2, reputation: 25, early: 1 }, true);
      return !free.ok && free.message.includes("Free accounts get 2 badge slots. Premium opens 5.")
        && !prem.ok && prem.message.includes("You have 5 badge slots. Unequip one first.")
        && !prem.message.includes("Premium opens"); })());
  check("rating score validated 1-10 integer, exp only first rating",
    !(await act(carolTok, "rate", { seriesId: 2, score: 9999 })).ok
    && !(await act(carolTok, "rate", { seriesId: 2, score: 0 })).ok
    && !(await act(carolTok, "rate", { seriesId: 2, score: 7.5 })).ok
    && !(await act(carolTok, "rate", { seriesId: 2, score: "x" })).ok
    && await (async () => {
      const expOf = () => (sqlite.query("SELECT exp FROM users WHERE id=?")
        .get(carolId) as any).exp;
      const before = expOf();
      const first = await act(carolTok, "rate", { seriesId: 2, score: 9 });
      const mid = expOf();
      const again = await act(carolTok, "rate", { seriesId: 2, score: 8 });
      const row = sqlite.query(
        "SELECT score FROM ratings WHERE user_id=? AND series_id=2").get(carolId) as any;
      return first.ok && again.ok && mid === before + 3
        && expOf() === mid && row.score === 8; })());
  check("legacy locked equipped badge filtered, legacy names map to stable id",
    (await boot()).users.find((u: any) => u.id === carolId)
      ?.equippedBadges?.join(",") === "early-adopter");
  check("offlineDownload premium-only + returns chapter payload",
    !(await act(carolTok, "offlineDownload", { chapterId: 900 })).ok
    && await (async () => { const r = await act(bobTok, "offlineDownload", { chapterId: 901 });
      const d = JSON.parse(r.data || "{}");
      return r.ok && d.chapterId === 901 && String(d.content).includes("early secret"); })());
  check("listen premium-only",
    !(await act(carolTok, "listen", { chapterId: 900 })).ok
    && (await act(bobTok, "listen", { chapterId: 900 })).ok
    && (await act(adminTok, "listen", { chapterId: 900 })).ok);
  check("exclusive reader theme/font pref rejected for free, ok for premium",
    !(await act(carolTok, "pref", { key: "reader", value: JSON.stringify({ novelTheme: "Velvet" }) })).ok
    && !(await act(carolTok, "pref", { key: "reader", value: JSON.stringify({ novelFont: "Elegant" }) })).ok
    && (await act(carolTok, "pref", { key: "reader", value: JSON.stringify({ novelTheme: "Sepia", novelFont: "Serif" }) })).ok
    && (await act(bobTok, "pref", { key: "reader", value: JSON.stringify({ novelTheme: "Velvet", novelFont: "Elegant" }) })).ok);
  // priority series requests: free first, premium later, admin sees premium first
  await act(carolTok, "requestSeries", { title: "Free Requested Series", type: "Manga" });
  const premReq = await act(bobTok, "requestSeries", { title: "Premium Requested Series", type: "Manga" });
  const adminReqs = JSON.parse((await call("adminData", { token: adminTok })).data).seriesRequests;
  check("premium series request flagged + sorted first for admin",
    premReq.ok && /Premium priority/.test(premReq.message)
    && adminReqs[0]?.title === "Premium Requested Series" && adminReqs[0]?.premium === true
    && adminReqs.find((r: any) => r.title === "Free Requested Series")?.premium === false);
  // saved media vault 5x: shrink base quota to 2, premium keeps 10, free keeps 2
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { savedMediaQuota: 2 } }) });
  for (let i = 0; i < 4; i++) {
    await act(bobTok, "moment", { seriesId: 900, note: "prem moment " + i });
    await act(carolTok, "moment", { seriesId: 900, note: "free moment " + i });
  }
  const countMoments = (uid: number) =>
    (sqlite.query("SELECT COUNT(*) n FROM moments WHERE user_id=? AND series_id=900").get(uid) as any).n;
  check("saved media vault quota 5x for premium (10 vs 2)",
    countMoments(bobId) === 4 && countMoments(carolId) === 2
    && (await boot(bobTok)).me.savedMediaQuota === 10
    && (await boot(carolTok)).me.savedMediaQuota === 2);
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { savedMediaQuota: 2000 } }) });
  // ads: default off, admin toggle + text round-trip via public site settings
  check("ads default off", (await boot()).site.adsEnabled === false);
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { adsEnabled: true, adText: "Smoke ad",
      adLink: "https://example.com/landing" } }) });
  check("ads toggle + ad text exposed to free/guest site settings",
    (await boot()).site.adsEnabled === true && (await boot()).site.adText === "Smoke ad"
    && (await boot()).site.adLink === "https://example.com/landing");
  const badAdLink = await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { adLink: "http://example.com/x" } }) });
  check("non-https ad link rejected", badAdLink.ok === false
    && (await boot()).site.adLink === "https://example.com/landing");
  // ads: image mode + reader placement settings round-trip; bad values rejected/clamped
  const badAdMode = await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { adMode: "script" } }) });
  const badAdImage = await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { adImageUrl: "http://example.com/b.png" } }) });
  check("bad ad mode + non-https ad image rejected", !badAdMode.ok && !badAdImage.ok);
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { adMode: "image",
      adImageUrl: "https://example.com/banner.png", adsReaderEnabled: true,
      adsBelowEnabled: false, adReaderEveryPages: 999, adReaderEveryParagraphs: 0 } }) });
  const imgSite = (await boot(carolTok)).site;
  check("image ad + placement settings exposed, intervals clamped 1-50",
    imgSite.adMode === "image" && imgSite.adImageUrl === "https://example.com/banner.png"
    && imgSite.adsReaderEnabled === true && imgSite.adsBelowEnabled === false
    && imgSite.adReaderEveryPages === 50 && imgSite.adReaderEveryParagraphs === 1);
  // ads: custom code sanitized server-side (script/iframe/on*/javascript: stripped)
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { adMode: "code", adReaderEveryPages: 5,
      adReaderEveryParagraphs: 8,
      adCode: '<div onclick="x()" style="text-align:center;background:url(javascript:x)">'
        + '<script>alert(1)</script><iframe src="https://evil.example"></iframe>'
        + '<a href="javascript:alert(1)">bad</a>'
        + '<a href="https://example.com/landing"><img src="https://example.com/b.png"'
        + ' alt="Sponsor" onerror="x()"></a>'
        + '<form action="https://evil.example"><input name="x"></form></div>' } }) });
  const codeSite = (await boot(carolTok)).site;
  check("custom ad code sanitized for free readers",
    codeSite.adMode === "code"
    && !/<script|<iframe|<form|<input|onclick|onerror|javascript:/i.test(codeSite.adCode)
    && codeSite.adCode.includes('href="https://example.com/landing"')
    && codeSite.adCode.includes('src="https://example.com/b.png"')
    && codeSite.adCode.includes("text-align:center")
    && codeSite.adCode.includes(">bad</a>") === false && codeSite.adCode.includes("bad"));
  // premium + admin bootstrap payloads carry no ad content at all
  const premSite = (await boot(bobTok)).site;
  const adminSite = (await boot(adminTok)).site;
  check("premium/admin payload has no ad code/image/link/text",
    premSite.adCode === "" && premSite.adImageUrl === "" && premSite.adLink === ""
    && premSite.adText === "" && adminSite.adCode === "" && adminSite.adText === "");
  // ...but adminData still returns the stored values for the Ads form
  const adminSettings = JSON.parse((await call("adminData", { token: adminTok })).data).settings;
  check("adminData keeps stored ad code for the Ads form",
    adminSettings.adCode.includes("https://example.com/landing")
    && adminSettings.adReaderEveryPages === 5);
  // disable premium feature: perks pause, status kept, early chapter
  // becomes normal content, grants/activation blocked; re-enable restores.
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { premiumEnabled: false } }) });
  const offGuest = await boot(), offBob = await boot(bobTok), offFree = await boot(carolTok);
  check("premium disabled: flag off, status kept, perks paused, early chapter open to all",
    offGuest.site.premiumEnabled === false
    && !!offBob.prefs.premium
    && offBob.users.find((u: any) => u.id === bobId)?.premium === false
    && offGuest.chapters.some((c: any) => c.id === 901 && c.earlyAccess === false)
    && offFree.chapters.some((c: any) => c.id === 901)
    && offBob.me.savedMediaQuota === 2000
    && offBob.site.adCode.includes("https://example.com/landing"));
  check("premium disabled: offline/listen/grant/activation blocked",
    !(await act(bobTok, "offlineDownload", { chapterId: 900 })).ok
    && !(await act(bobTok, "listen", { chapterId: 900 })).ok
    && !(await call("admin", { token: adminTok, kind: "premiumGrant",
      payload: JSON.stringify({ id: carolId, plan: "Monthly" }) })).ok
    && /disabled/.test((await act(carolTok, "premium", { plan: "Monthly" })).message));
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { premiumEnabled: true } }) });
  const onGuest = await boot(), onBob = await boot(bobTok);
  check("premium re-enabled: status applies again, early chapter gated again",
    onGuest.site.premiumEnabled === true
    && onBob.users.find((u: any) => u.id === bobId)?.premium === true
    && !onGuest.chapters.some((c: any) => c.id === 901)
    && (await act(bobTok, "listen", { chapterId: 900 })).ok);
  // ads: JavaScript mode needs explicit opt-in; tag stored raw for free
  // readers only, never sent to premium/admin bootstrap payloads
  const jsTag = '<script async src="https://ads.example.com/tag.js"></script>'
    + '<ins class="adsbygoogle"></ins>';
  const jsNoOptIn = await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { adMode: "js", adJsCode: jsTag } }) });
  check("javascript ad mode without opt-in rejected",
    jsNoOptIn.ok === false && (await boot(carolTok)).site.adMode === "code");
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { adMode: "js", adJsEnabled: true,
      adJsCode: jsTag, adReaderCloseSeconds: 999 } }) });
  const jsSite = (await boot(carolTok)).site;
  check("javascript ad tag exposed to free readers, countdown clamped to 60",
    jsSite.adMode === "js" && jsSite.adJsEnabled === true
    && jsSite.adJsCode === jsTag && jsSite.adReaderCloseSeconds === 60
    && jsSite.adCode === "");
  const jsPremSite = (await boot(bobTok)).site;
  const jsAdminSite = (await boot(adminTok)).site;
  check("premium/admin payload has no javascript ad tag",
    jsPremSite.adJsCode === "" && jsAdminSite.adJsCode === "");
  const jsAdminSettings = JSON.parse(
    (await call("adminData", { token: adminTok })).data).settings;
  check("adminData keeps stored javascript tag for the Ads form",
    jsAdminSettings.adJsCode === jsTag && jsAdminSettings.adReaderCloseSeconds === 60);
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { adReaderCloseSeconds: -5 } }) });
  check("reader ad countdown 0 = instant close (negative clamped to 0)",
    (await boot(carolTok)).site.adReaderCloseSeconds === 0);
  // srcdoc builder: CSP meta restricts, reporter token present, tag raw
  const srcDoc = buildAdSrcDoc(jsTag, "tok123");
  check("ad srcdoc carries restrictive CSP + resize reporter + raw tag",
    srcDoc.includes('http-equiv="Content-Security-Policy"')
    && srcDoc.includes("default-src 'none'")
    && srcDoc.includes("object-src 'none'")
    && srcDoc.includes("base-uri 'none'")
    && srcDoc.includes("suica-ad-resize") && srcDoc.includes("tok123")
    && srcDoc.includes(jsTag)
    && cleanAdJsCode("a\u0001b") === "ab");
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { adsEnabled: false, adText: "", adLink: "",
      adMode: "text", adImageUrl: "", adCode: "", adJsEnabled: false,
      adJsCode: "", adReaderCloseSeconds: 5, adsBelowEnabled: true } }) });
  check("ads toggle off again", (await boot()).site.adsEnabled === false);
}


// --- composer: emoji situs, poll, mention, GIF ---
{
  // PNG 32x32 minimal (header saja cukup untuk sniff + imageSize server).
  const png32 = Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,
    0,0,0,32,0,0,0,32,8,6,0,0,0,0,0,0,0]).toString("base64");
  check("site emoji upload rejected for non-admin",
    !(await act(aliceTok, "siteEmojiUpload",
      { name: "wave_cat", dataBase64: png32, mimeType: "image/png" })).ok);
  check("admin uploads site emoji",
    (await act(adminTok, "siteEmojiUpload",
      { name: "wave_cat", dataBase64: png32, mimeType: "image/png" })).ok);
  check("duplicate site emoji name rejected",
    !(await act(adminTok, "siteEmojiUpload",
      { name: "wave_cat", dataBase64: png32, mimeType: "image/png" })).ok);
  check("admin uploads second site emoji",
    (await act(adminTok, "siteEmojiUpload",
      { name: "wave_dog", dataBase64: png32, mimeType: "image/png" })).ok);
  let bootData = await boot();
  const waveCat = bootData.siteEmojis.find((e: any) => e.name === "wave_cat");
  check("bootstrap lists site emojis with blob urls",
    !!waveCat && waveCat.url.startsWith("/blobs/site-emojis/")
    && waveCat.animated === false
    && bootData.siteEmojis.some((e: any) => e.name === "wave_dog"));
  const waveDog = bootData.siteEmojis.find((e: any) => e.name === "wave_dog");
  check("site emoji delete rejected for non-admin",
    !(await act(aliceTok, "siteEmojiDelete", { id: waveDog.id })).ok);
  check("admin deletes site emoji",
    (await act(adminTok, "siteEmojiDelete", { id: waveDog.id })).ok
    && !(await boot()).siteEmojis.some((e: any) => e.name === "wave_dog"));

  // GIPHY: tanpa kunci pesan setup persis; kunci tidak pernah ke client.
  check("giphy disabled by default in bootstrap site",
    (await boot()).site.giphyEnabled === false);
  const noKey = await act(aliceTok, "gifSearch", { query: "cat" });
  check("gifSearch without key returns setup message",
    !noKey.ok && noKey.message ===
      "GIF search is not set up yet — an admin can add a GIPHY API key in Admin settings.");
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { giphyApiKey: "test-giphy-key-1234" } }) });
  bootData = await boot(aliceTok);
  check("giphyEnabled true after admin saves key, key never in bootstrap",
    bootData.site.giphyEnabled === true
    && !JSON.stringify(bootData).includes("test-giphy-key-1234"));
  const adminSettings = JSON.parse(
    (await call("adminData", { token: adminTok })).data).settings;
  check("adminData masks giphy key",
    adminSettings.giphyApiKey.has === true
    && adminSettings.giphyApiKey.last4 === "1234");
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { giphyApiKeyClear: true } }) });
  check("giphy key cleared via giphyApiKeyClear",
    (await boot()).site.giphyEnabled === false);

  // Poll lewat komentar (body kosong boleh bila poll valid).
  check("poll comment with empty body accepted",
    (await act(aliceTok, "comment", { seriesId: 2, body: "",
      poll: { question: "Best girl?", options: ["Yes", "No"],
        multiple: false, endsInHours: 24 } })).ok);
  bootData = await boot(bobTok);
  const singlePoll = bootData.polls.find(
    (x: any) => x.question === "Best girl?");
  check("bootstrap poll shape (options/votes/myVotes/endsAt)",
    !!singlePoll && singlePoll.ownerType === "comment"
    && singlePoll.options.length === 2
    && singlePoll.options[0].text === "Yes"
    && singlePoll.multiple === false && singlePoll.totalVotes === 0
    && Array.isArray(singlePoll.myVotes) && singlePoll.myVotes.length === 0
    && typeof singlePoll.endsAt === "number"
    && singlePoll.endsAt > Date.now());
  check("poll vote counted",
    (await act(bobTok, "pollVote",
      { pollId: singlePoll.id, optionIdx: 0 })).ok);
  let pollNow = (await boot(bobTok)).polls.find(
    (x: any) => x.id === singlePoll.id);
  check("single-choice vote visible in bootstrap",
    pollNow.myVotes.join() === "0" && pollNow.totalVotes === 1
    && pollNow.options[0].votes === 1);
  check("single-choice vote replaces previous option",
    (await act(bobTok, "pollVote",
      { pollId: singlePoll.id, optionIdx: 1 })).ok);
  pollNow = (await boot(bobTok)).polls.find((x: any) => x.id === singlePoll.id);
  check("replaced vote moves, total stays 1",
    pollNow.myVotes.join() === "1" && pollNow.totalVotes === 1
    && pollNow.options[0].votes === 0 && pollNow.options[1].votes === 1);
  check("voting same option toggles it off",
    (await act(bobTok, "pollVote",
      { pollId: singlePoll.id, optionIdx: 1 })).ok);
  pollNow = (await boot(bobTok)).polls.find((x: any) => x.id === singlePoll.id);
  check("toggled-off vote removed",
    pollNow.myVotes.length === 0 && pollNow.totalVotes === 0);
  check("invalid poll option index rejected",
    !(await act(bobTok, "pollVote",
      { pollId: singlePoll.id, optionIdx: 9 })).ok);

  // Poll multiple + validasi poll invalid menolak create.
  check("multiple-choice poll comment accepted",
    (await act(aliceTok, "comment", { seriesId: 2, body: "pick many",
      poll: { question: "Pick many", options: ["A", "B", "C"],
        multiple: true, endsInHours: null } })).ok);
  const multiPoll = (await boot(bobTok)).polls.find(
    (x: any) => x.question === "Pick many");
  await act(bobTok, "pollVote", { pollId: multiPoll.id, optionIdx: 0 });
  await act(bobTok, "pollVote", { pollId: multiPoll.id, optionIdx: 2 });
  pollNow = (await boot(bobTok)).polls.find((x: any) => x.id === multiPoll.id);
  check("multiple-choice keeps both votes, endsAt null",
    pollNow.myVotes.join() === "0,2" && pollNow.totalVotes === 2
    && pollNow.endsAt === null && pollNow.multiple === true);
  check("poll with one option rejected",
    !(await act(aliceTok, "comment", { seriesId: 2, body: "x",
      poll: { question: "Q", options: ["only"], multiple: false,
        endsInHours: null } })).ok);
  check("poll with duplicate options rejected",
    !(await act(aliceTok, "comment", { seriesId: 2, body: "x",
      poll: { question: "Q", options: ["Same", "same"], multiple: false,
        endsInHours: null } })).ok);
  check("poll with bad duration rejected",
    !(await act(aliceTok, "comment", { seriesId: 2, body: "x",
      poll: { question: "Q", options: ["A", "B"], multiple: false,
        endsInHours: 5 } })).ok);

  // Poll berakhir: vote ditolak.
  sqlite.query("UPDATE polls SET ends_at = ? WHERE id = ?")
    .run(Date.now() - 1000, multiPoll.id);
  check("vote on ended poll rejected",
    !(await act(carolTok, "pollVote",
      { pollId: multiPoll.id, optionIdx: 1 })).ok);

  // Poll owner tidak visible (forum 18+) tidak bocor ke guest.
  const adultPost = sqlite.query(
    `INSERT INTO community_posts (user_id,category,title,body,adult,created_at,updated_at)
     VALUES (?,'General','Adult poll thread','secret',1,?,?) RETURNING id`)
    .get(bobId, Date.now(), Date.now()) as { id: number };
  sqlite.query(
    `INSERT INTO polls (owner_type,owner_id,question,options,multiple,created_at)
     VALUES ('communityPost',?,'Adult poll?','["A","B"]',0,?)`)
    .run(adultPost.id, Date.now());
  check("guest bootstrap hides poll on 18+ forum post",
    !(await boot()).polls.some((x: any) => x.question === "Adult poll?"));

  // Hapus komentar owner -> poll + vote ikut hilang.
  await act(bobTok, "pollVote", { pollId: singlePoll.id, optionIdx: 0 });
  await act(aliceTok, "deleteComment", { id: singlePoll.ownerId });
  check("deleting owner comment deletes its poll and votes",
    !(await boot(bobTok)).polls.some((x: any) => x.id === singlePoll.id)
    && (sqlite.query("SELECT COUNT(*) AS n FROM poll_votes WHERE poll_id = ?")
      .get(singlePoll.id) as { n: number }).n === 0);

  // Mention: notif ke yang disebut, bukan diri sendiri, hormati blokir.
  const mentionCount = async (tok: string) =>
    (await boot(tok)).notifications
      .filter((n: any) => /mentioned you/.test(n.text)).length;
  const bobMentions0 = await mentionCount(bobTok);
  const aliceMentions0 = await mentionCount(aliceTok);
  await act(aliceTok, "comment",
    { seriesId: 2, body: "hi @bob and @alice, nice thread" });
  check("mention notifies mentioned user, not the sender",
    await mentionCount(bobTok) === bobMentions0 + 1
    && await mentionCount(aliceTok) === aliceMentions0);
  check("mention notification target is the series deep link",
    (await boot(bobTok)).notifications
      .find((n: any) => /mentioned you/.test(n.text))?.target
      === "suica://series/2");
  const carolMentions0 = await mentionCount(carolTok);
  await act(carolTok, "block", { name: "alice" });
  await act(aliceTok, "comment", { seriesId: 2, body: "hey @carol" });
  check("mention does not notify a user who blocked the sender",
    await mentionCount(carolTok) === carolMentions0);
  await act(carolTok, "block", { name: "alice" }); // unblock lagi
  // Reply + mention orang yang sama: satu notif saja (reply).
  await act(bobTok, "comment", { seriesId: 2, body: "parent comment here" });
  const parent = (await boot(bobTok)).comments
    .find((c: any) => c.body === "parent comment here");
  const bobNotifs0 = (await boot(bobTok)).notifications.length;
  await act(aliceTok, "comment",
    { parentId: parent.id, body: "@bob agreed!" });
  check("reply mention does not double-notify the parent author",
    (await boot(bobTok)).notifications.length === bobNotifs0 + 1);
  check("reply notification target is the series deep link",
    (await boot(bobTok)).notifications
      .find((n: any) => /replied to your comment/.test(n.text))?.target
      === "suica://series/2");

  // GIF markdown: hanya host GIPHY / blob sendiri; link biasa bebas.
  check("markdown image from non-giphy host rejected",
    !(await act(aliceTok, "comment",
      { seriesId: 2, body: "![x](https://evil.example.com/x.gif)" })).ok);
  check("markdown GIF from giphy host accepted",
    (await act(aliceTok, "comment",
      { seriesId: 2,
        body: "![GIF](https://media1.giphy.com/media/abc/giphy.gif)" })).ok);
  check("plain markdown link to any https site still allowed",
    (await act(aliceTok, "comment",
      { seriesId: 2, body: "[site](https://example.com/page)" })).ok);
  check("poll + GIF on community post accepted, title still required",
    (await act(aliceTok, "communityPost",
      { category: "General", title: "Poll thread", body: "",
        poll: { question: "Forum poll?", options: ["Up", "Down"],
          multiple: false, endsInHours: 6 } })).ok
    && (await boot()).polls.some(
      (x: any) => x.question === "Forum poll?"
        && x.ownerType === "communityPost")
    && !(await act(aliceTok, "communityPost",
      { category: "General", title: "", body: "x",
        poll: { question: "Q?", options: ["A", "B"], multiple: false,
          endsInHours: null } })).ok);
  // Poll juga menempel ke groupPost dan post chat.
  await act(aliceTok, "createGroup",
    { name: "Poll Club", description: "polls", type: "Friends" });
  const pollGroup = (await boot(aliceTok)).groups
    .find((g: any) => g.name === "Poll Club");
  check("poll on group post accepted",
    !!pollGroup && (await act(aliceTok, "groupPost",
      { groupId: pollGroup.id, title: "Group poll thread", body: "",
        poll: { question: "Group poll?", options: ["X", "Y"],
          multiple: false, endsInHours: 72 } })).ok
    && (await boot()).polls.some(
      (x: any) => x.question === "Group poll?"
        && x.ownerType === "groupPost"));
  check("poll on chat post accepted and votable",
    (await act(aliceTok, "post",
      { channel: "general", body: "chat poll @bob",
        poll: { question: "Chat poll?", options: ["1", "2"],
          multiple: true, endsInHours: 1 } })).ok);
  const chatPoll = (await boot(bobTok)).polls
    .find((x: any) => x.question === "Chat poll?");
  check("chat poll ownerType post + vote works",
    !!chatPoll && chatPoll.ownerType === "post"
    && (await act(bobTok, "pollVote",
      { pollId: chatPoll.id, optionIdx: 1 })).ok);
  await act(aliceTok, "postDeleteOwn", { id: chatPoll.ownerId });
  check("deleting chat post deletes its poll",
    !(await boot()).polls.some((x: any) => x.id === chatPoll.id));
}


// --- login Google langsung: mock token+JWKS, id_token RS256 asli ---
{
  const mob = async (op: string, token = "", payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token, payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  check("google start 404 while admin has not enabled it",
    (await googleAuthStart(ctx, "web")).status === 404
    && !(await boot()).site.googleEnabled);
  const G_SECRET = "test-google-secret-1234";
  const saveG = await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { googleAuthEnabled: true,
      googleClientId: "test-client.apps.googleusercontent.com",
      googleClientSecret: G_SECRET, siteUrl: "https://suica.example.com" } }) });
  check("admin saves google settings", saveG.ok);
  const adminSettings = JSON.parse(
    (await call("adminData", { token: adminTok })).data).settings;
  check("google secret masked for admin (has/last4, never raw)",
    adminSettings.googleClientSecret.has === true
    && adminSettings.googleClientSecret.last4 === "1234"
    && !JSON.stringify(adminSettings).includes(G_SECRET)
    && adminSettings.googleClientId === "test-client.apps.googleusercontent.com");
  check("public site exposes only googleEnabled flag, no secret/clientId",
    (await boot()).site.googleEnabled === true
    && !JSON.stringify(await boot()).includes(G_SECRET)
    && !JSON.stringify(await boot()).includes("test-client.apps"));
  // Mock Google: keypair RSA asli, JWKS + token endpoint; id_token
  // ditandatangani RS256 dan diverifikasi jalur produksi penuh.
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"]);
  const pubJwk: any = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  let nextClaims: any = null, tokenBody = "";
  setGoogleFetchForTests(async (input: string, init?: RequestInit) => {
    if (String(input).includes("oauth2/v3/certs"))
      return new Response(JSON.stringify({ keys: [
        { kty: "RSA", kid: "test-kid", n: pubJwk.n, e: pubJwk.e }] }),
        { headers: { "content-type": "application/json",
          "cache-control": "public, max-age=3600" } });
    if (String(input).includes("oauth2.googleapis.com/token")) {
      tokenBody = String(init?.body || "");
      const enc = (o: unknown) =>
        b64u(new TextEncoder().encode(JSON.stringify(o)));
      const head = enc({ alg: "RS256", kid: "test-kid", typ: "JWT" });
      const body = enc(nextClaims);
      const sig = new Uint8Array(await crypto.subtle.sign(
        "RSASSA-PKCS1-v1_5", pair.privateKey,
        new TextEncoder().encode(head + "." + body)));
      return new Response(JSON.stringify(
        { id_token: head + "." + body + "." + b64u(sig) }),
        { headers: { "content-type": "application/json" } });
    }
    return new Response("not found", { status: 404 });
  });
  // Satu putaran start->callback dengan profil Google tertentu.
  const googleRound = async (mode: "web" | "app", claims: any) => {
    const start = await googleAuthStart(ctx, mode);
    (ctx as any).googleBind = start.bind || "";
    if (!start.ok || !start.url) throw new Error("google start: " + start.message);
    const q = new URL(start.url).searchParams;
    nextClaims = { iss: "https://accounts.google.com",
      aud: "test-client.apps.googleusercontent.com",
      exp: Math.floor(Date.now() / 1000) + 600,
      nonce: q.get("nonce"), email_verified: true, ...claims };
    const redirect = await googleAuthCallback(ctx,
      { code: "mock-auth-code", state: q.get("state") || "" });
    return { start, q, redirect };
  };
  const param = (url: string, k: string) =>
    new URLSearchParams(url.split("?")[1] || "").get(k) || "";
  // Start URL: Authorization Code + PKCE S256 + state + nonce + redirect persis.
  {
    const { q } = await googleRound("web",
      { sub: "g-probe", email: "probe@example.com", name: "Probe" });
    check("google start url carries PKCE/state/nonce/redirect_uri",
      q.get("response_type") === "code"
      && q.get("code_challenge_method") === "S256"
      && (q.get("code_challenge") || "").length >= 43
      && (q.get("state") || "").length >= 20
      && (q.get("nonce") || "").length >= 20
      && q.get("redirect_uri") === "https://suica.example.com/api/auth/google/callback"
      && (q.get("scope") || "").includes("openid"));
    check("token exchange sends PKCE verifier + secret server-side",
      tokenBody.includes("code_verifier=")
      && tokenBody.includes("grant_type=authorization_code"));
  }
  check("google callback wrong state rejected",
    (await googleAuthCallback(ctx, { code: "x", state: "wrong-state-1234567890" }))
      .includes("googleError="));
  // User baru: akun dibuat, emailVerified, tanpa password, username unik.
  const newRound = await googleRound("web",
    { sub: "g-new", email: "newg@example.com", name: "New Google" });
  const newCode = param(newRound.redirect, "googleCode");
  check("google new user callback issues one-time web code", !!newCode);
  const newExchange = await call("googleExchange", { code: newCode });
  const newMe = (await boot(newExchange.token)).me;
  check("google new user signed in, linked, no password yet",
    newExchange.ok && newMe.username === "new.google"
    && newMe.googleLinked === true && newMe.hasPassword === false
    && (sqlite.query("SELECT value FROM prefs WHERE user_id=? AND key='emailVerified'")
      .get(newMe.id) as any)?.value === "1");
  check("google web code cannot be reused",
    !(await call("googleExchange", { code: newCode })).ok);
  {
    const bindRound = await googleRound("web",
      { sub: "g-new", email: "newg@example.com", name: "New Google" });
    const bindCode = param(bindRound.redirect, "googleCode");
    (ctx as any).googleBind = "browser-lain-0123456789abcdef";
    check("google code from another browser rejected (login CSRF bind)",
      !!bindCode && !(await call("googleExchange", { code: bindCode })).ok);
    (ctx as any).googleBind = "";
  }
  // google_sub cocok -> login akun yang sama walau email Google berubah.
  const subRound = await googleRound("web",
    { sub: "g-new", email: "moved@example.com", name: "New Google" });
  const subExchange = await call("googleExchange",
    { code: param(subRound.redirect, "googleCode") });
  check("google_sub match signs into same account",
    subExchange.ok
    && (await boot(subExchange.token)).me.username === "new.google");
  // Set password pertama tanpa password lama, lalu unlink, lalu relink.
  check("google account sets first password without old password",
    (await act(newExchange.token, "changePassword",
      { oldPassword: "", newPassword: STRONG, confirmPassword: STRONG })).ok
    && (await boot(newExchange.token)).me.hasPassword === true);
  check("unlink google allowed once account has password",
    (await act(newExchange.token, "googleUnlink", {})).ok
    && (await boot(newExchange.token)).me.googleLinked === false);
  const relink = await googleRound("web",
    { sub: "g-new", email: "newg@example.com", name: "New Google" });
  check("google login relinks verified email account",
    (await call("googleExchange",
      { code: param(relink.redirect, "googleCode") })).ok
    && (await boot(newExchange.token)).me.googleLinked === true);
  // Email cocok + terverifikasi -> tautkan ke akun password yang ada.
  // Kuota register/IP smoke sudah habis di tes sebelumnya: buat akun
  // password langsung di DB + sesi, semantiknya sama untuk taut Google.
  const mkUser = async (username: string) => {
    sqlite.query("INSERT INTO users (username,profile_name,email,pass_hash,role,hue,exp,created_at) VALUES (?,?,?,?, 'user',265,100,?)")
      .run(username, username, username + "@example.com",
        await Bun.password.hash(STRONG, { algorithm: "argon2id" }), Date.now());
    const tok = "smoke-" + username + "-token";
    sqlite.query("INSERT INTO sessions (token,user_id,created_at) VALUES (?,?,?)")
      .run(tok, userId(username), Date.now());
    return tok;
  };
  const gverifTok = await mkUser("gverif");
  sqlite.query("INSERT INTO prefs (user_id,key,value) VALUES (?,?, '1')")
    .run(userId("gverif"), "emailVerified");
  const verifRound = await googleRound("web",
    { sub: "g-verif", email: "gverif@example.com", name: "G Verif" });
  const verifExchange = await call("googleExchange",
    { code: param(verifRound.redirect, "googleCode") });
  check("google links to verified-email account",
    verifExchange.ok
    && (await boot(verifExchange.token)).me.username === "gverif"
    && (sqlite.query("SELECT google_sub FROM users WHERE username='gverif'")
      .get() as any).google_sub === "g-verif");
  // Email cocok belum verifikasi -> jangan tautkan.
  await mkUser("gunverif");
  const unverifRound = await googleRound("web",
    { sub: "g-unverif", email: "gunverif@example.com", name: "G Unverif" });
  check("google refuses to link unverified-email account",
    decodeURIComponent(param(unverifRound.redirect, "googleError"))
      .includes("belum terverifikasi")
    && !(sqlite.query("SELECT google_sub FROM users WHERE username='gunverif'")
      .get() as any).google_sub);
  // email_verified false dari Google -> tolak, tidak ada akun dibuat.
  const noVerif = await googleRound("web",
    { sub: "g-noverif", email: "noverif@example.com", name: "No Verif",
      email_verified: false });
  check("google email_verified=false rejected, no account",
    noVerif.redirect.includes("googleError=")
    && !sqlite.query("SELECT id FROM users WHERE email='noverif@example.com'").get());
  // Ban ditolak.
  sqlite.query("UPDATE users SET banned=1 WHERE username='new.google'").run();
  const banRound = await googleRound("web",
    { sub: "g-new", email: "newg@example.com", name: "New Google" });
  check("banned google account rejected",
    decodeURIComponent(param(banRound.redirect, "googleError"))
      .includes("diblokir"));
  sqlite.query("UPDATE users SET banned=0 WHERE username='new.google'").run();
  // TOTP: aktifkan di gverif, web + app harus lewat langkah authenticator.
  const totpOf = async (secret: string) => {
    const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0, val = 0; const bytes: number[] = [];
    for (const c of secret.toUpperCase().replace(/[^A-Z2-7]/g, "")) {
      val = (val << 5) | B32.indexOf(c); bits += 5;
      if (bits >= 8) { bytes.push((val >> (bits - 8)) & 255); bits -= 8; }
    }
    const counter = Math.floor(Date.now() / 30000);
    const msg = new Uint8Array(8); let n = counter;
    for (let i = 7; i >= 0; i--) { msg[i] = n & 255; n = Math.floor(n / 256); }
    const key = await crypto.subtle.importKey("raw",
      new Uint8Array(bytes), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg));
    const off = (sig[19] ?? 0) & 15;
    const code = (((sig[off] ?? 0) & 127) << 24) | ((sig[off + 1] ?? 0) << 16)
      | ((sig[off + 2] ?? 0) << 8) | (sig[off + 3] ?? 0);
    return String(code % 1000000).padStart(6, "0");
  };
  const setup = await act(gverifTok, "totpSetup", {});
  const totpSecret = JSON.parse(setup.data).secret as string;
  check("totp enable for google test account",
    (await act(gverifTok, "totpEnable", { code: await totpOf(totpSecret) })).ok);
  const totpWeb = await googleRound("web",
    { sub: "g-verif", email: "gverif@example.com", name: "G Verif" });
  const webPending = param(totpWeb.redirect, "googleTotp");
  check("google web TOTP account redirected to TOTP step, no session yet",
    !!webPending && !param(totpWeb.redirect, "googleCode"));
  check("google web TOTP wrong code rejected, pending survives",
    !(await call("googleTotp", { pendingCode: webPending, code: "000000" })).ok);
  sqlite.query("DELETE FROM prefs WHERE key='totpLastCounter'").run();
  const totpDone = await call("googleTotp",
    { pendingCode: webPending, code: await totpOf(totpSecret) });
  check("google web TOTP correct code issues session",
    totpDone.ok && !!totpDone.token
    && (await boot(totpDone.token)).me.username === "gverif");
  // App: deep link code sekali pakai -> exchange -> TOTP pending -> smt_.
  const totpApp = await googleRound("app",
    { sub: "g-verif", email: "gverif@example.com", name: "G Verif" });
  check("google app callback deep-links one-time code",
    totpApp.redirect.startsWith("suica://auth/google?code="));
  const appCode = param(totpApp.redirect, "code");
  const appExchange = await mob("googleExchange", "",
    { code: appCode, deviceName: "HP Google" });
  check("google app exchange asks TOTP with pendingCode, no token yet",
    !appExchange.ok && appExchange.json.totpRequired === true
    && !!appExchange.json.pendingCode && !appExchange.json.token);
  check("google app code cannot be reused",
    !(await mob("googleExchange", "", { code: appCode })).ok);
  check("google app TOTP wrong code rejected",
    !(await mob("googleTotp", "",
      { pendingCode: appExchange.json.pendingCode, totpCode: "000000" })).ok);
  sqlite.query("DELETE FROM prefs WHERE key='totpLastCounter'").run();
  const appDone = await mob("googleTotp", "",
    { pendingCode: appExchange.json.pendingCode,
      totpCode: await totpOf(totpSecret), deviceName: "HP Google" });
  check("google app TOTP correct code issues smt_ device token",
    appDone.ok && appDone.json.token.startsWith("smt_")
    && appDone.json.user.username === "gverif"
    && (await mob("me", appDone.json.token)).json.user.username === "gverif");
  // App user baru tanpa TOTP: exchange langsung token, sekali pakai.
  const appNew = await googleRound("app",
    { sub: "g-app", email: "appg@example.com", name: "App Google" });
  const appNewCode = param(appNew.redirect, "code");
  const appNewExchange = await mob("googleExchange", "",
    { code: appNewCode, deviceName: "HP App" });
  check("google app new user exchange issues smt_ token",
    appNewExchange.ok && appNewExchange.json.token.startsWith("smt_")
    && appNewExchange.json.user.username === "app.google");
  check("google app new-user code cannot be reused",
    !(await mob("googleExchange", "", { code: appNewCode })).ok);
  check("mobile captcha config reports googleEnabled",
    (await mob("captcha")).json.googleEnabled === true);
  setGoogleFetchForTests(null);
}


// --- security batch: revoke kredensial, email unik, Site URL
// fail-closed, role draft mobile, rate limit, cache bootstrap ---
{
  const origIp = ctx.ip;
  const mob = async (op: string, token = "", payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token, payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  const prefVal = (uid: number, key: string) =>
    (sqlite.query("SELECT value FROM prefs WHERE user_id=? AND key=?")
      .get(uid, key) as any)?.value as string | undefined;
  const setPrefRow = (uid: number, key: string, value: string) =>
    sqlite.query("INSERT INTO prefs (user_id,key,value) VALUES (?,?,?)")
      .run(uid, key, value);
  const sessAlive = (token: string) =>
    !!sqlite.query("SELECT token FROM sessions WHERE token=?").get(token);
  const sha = async (v: string) => [...new Uint8Array(await crypto.subtle
    .digest("SHA-256", new TextEncoder().encode(v)))]
    .map((x) => x.toString(16).padStart(2, "0")).join("");
  // User langsung di DB (kuota register/IP blok lama sudah habis):
  // dua sesi web + API key palsu; token mobile diterbitkan login asli.
  const mkSec = async (username: string, extra = "") => {
    sqlite.query(`INSERT INTO users (username,profile_name,email,pass_hash,role,hue,exp,created_at ${extra ? ",google_sub" : ""})
      VALUES (?,?,?,?, 'user',265,100,? ${extra ? ",?" : ""})`)
      .run(username, username, username + "@example.com",
        await Bun.password.hash(STRONG, { algorithm: "argon2id" }),
        Date.now(), ...(extra ? [extra] : []));
    const uid = userId(username);
    const tokA = "sec-" + username + "-a", tokB = "sec-" + username + "-b";
    sqlite.query("INSERT INTO sessions (token,user_id,created_at) VALUES (?,?,?),(?,?,?)")
      .run(tokA, uid, Date.now(), tokB, uid, Date.now());
    setPrefRow(uid, "apiKeyHash", "deadbeef");
    const m = await mob("login", "", { identifier: username, password: STRONG, deviceName: "HP " + username });
    if (!m.ok) throw new Error("mobile login " + username + ": " + m.message);
    return { uid, tokA, tokB, mTok: m.json.token as string };
  };
  const revokedAll = async (u: { uid: number; tokB: string; mTok: string }) =>
    !sessAlive(u.tokB) && (await mob("me", u.mTok)).status === 401
    && !prefVal(u.uid, "mobileTokens") && !prefVal(u.uid, "apiKeyHash");

  // Reset via link: semua kredensial lama mati, sesi baru hidup,
  // tanda passwordPreVerify bersih.
  {
    const u = await mkSec("secreset");
    const linkToken = "sec-reset-link-token-0123456789abcdef";
    setPrefRow(u.uid, "resetTokenHash", await sha(linkToken));
    setPrefRow(u.uid, "resetTokenExp", String(Date.now() + 3600000));
    setPrefRow(u.uid, "passwordPreVerify", "1");
    const done = await call("auth", { mode: "resetLink", username: "", email: "",
      password: "Resetpass-123", confirmPassword: "Resetpass-123", code: "", token: linkToken });
    check("reset link revokes sessions+mobile+api key, clears pre-verify flag, no auto-login",
      done.ok && !done.token && !sessAlive(u.tokA) && await revokedAll(u)
      && !prefVal(u.uid, "passwordPreVerify"));
  }
  // Ganti password (web): sesi sekarang hidup, sisanya mati,
  // link reset yang beredar dimatikan.
  {
    const u = await mkSec("secchg");
    setPrefRow(u.uid, "resetTokenHash", "abc123");
    setPrefRow(u.uid, "resetTokenExp", String(Date.now() + 3600000));
    const r = await act(u.tokA, "changePassword",
      { oldPassword: STRONG, newPassword: "Newpass-456", confirmPassword: "Newpass-456" });
    check("changePassword keeps current session, revokes others+mobile+api+reset link",
      r.ok && sessAlive(u.tokA) && await revokedAll(u)
      && !prefVal(u.uid, "resetTokenHash") && !prefVal(u.uid, "resetTokenExp"));
  }
  // Ganti password dari app: device yang dipakai tetap hidup,
  // device kedua mati.
  {
    const u = await mkSec("secmobchg");
    const second = await mob("login", "", { identifier: "secmobchg", password: STRONG, deviceName: "HP kedua" });
    const r = await mob("act", u.mTok, { kind: "changePassword",
      payload: { oldPassword: STRONG, newPassword: "Newpass-456", confirmPassword: "Newpass-456" } });
    check("mobile changePassword keeps current device, revokes other device",
      r.ok && (await mob("me", u.mTok)).ok
      && (await mob("me", second.json.token)).status === 401
      && !sessAlive(u.tokA) && !prefVal(u.uid, "apiKeyHash"));
  }
  // Aktifkan TOTP: sesi sekarang hidup, sisanya mati.
  {
    const u = await mkSec("sectotp");
    const setup = await act(u.tokA, "totpSetup", {});
    const secret = JSON.parse(setup.data).secret as string;
    const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0, val = 0; const bytes: number[] = [];
    for (const c of secret.toUpperCase().replace(/[^A-Z2-7]/g, "")) {
      val = (val << 5) | B32.indexOf(c); bits += 5;
      if (bits >= 8) { bytes.push((val >> (bits - 8)) & 255); bits -= 8; }
    }
    const counter = Math.floor(Date.now() / 30000);
    const msg = new Uint8Array(8); let n = counter;
    for (let i = 7; i >= 0; i--) { msg[i] = n & 255; n = Math.floor(n / 256); }
    const key = await crypto.subtle.importKey("raw", new Uint8Array(bytes),
      { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg));
    const off = (sig[19] ?? 0) & 15;
    const codeNum = ((((sig[off] ?? 0) & 127) << 24)
      | ((sig[off + 1] ?? 0) << 16) | ((sig[off + 2] ?? 0) << 8)
      | (sig[off + 3] ?? 0)) % 1000000;
    const code = String(codeNum).padStart(6, "0");
    const r = await act(u.tokA, "totpEnable", { code });
    check("totpEnable keeps current session, revokes others+mobile+api",
      r.ok && sessAlive(u.tokA) && await revokedAll(u));
  }
  // Lepas Google: sesi sekarang hidup, sisanya mati.
  {
    const u = await mkSec("secgoogle", "g-secgoogle");
    const r = await act(u.tokA, "googleUnlink", {});
    check("googleUnlink keeps current session, revokes others+mobile+api",
      r.ok && sessAlive(u.tokA) && await revokedAll(u)
      && !(sqlite.query("SELECT google_sub FROM users WHERE id=?").get(u.uid) as any).google_sub);
  }
  // Ban admin: semua kredensial mati.
  {
    const u = await mkSec("secban");
    const r = await call("admin", { token: adminTok, kind: "userBan",
      payload: JSON.stringify({ id: u.uid, banned: true }) });
    check("admin ban revokes sessions+mobile+api",
      r.ok && !sessAlive(u.tokA) && await revokedAll(u));
  }
  // changeEmail: email duplikat (case-insensitive) ditolak; ganti
  // email mematikan link reset lama.
  {
    const u = await mkSec("secmail");
    setPrefRow(u.uid, "resetTokenHash", "abc123");
    const dup = await act(u.tokA, "changeEmail",
      { email: "ALICE@example.com", password: STRONG });
    const okChange = await act(u.tokA, "changeEmail",
      { email: "secmail-baru@example.com", password: STRONG });
    check("changeEmail rejects duplicate email, clears reset link on change",
      !dup.ok && okChange.ok && !prefVal(u.uid, "resetTokenHash")
      && (sqlite.query("SELECT email FROM users WHERE id=?").get(u.uid) as any).email
        === "secmail-baru@example.com");
  }
  // Register web + mobile: email duplikat case-insensitive ditolak.
  ctx.ip = "198.51.100.21";
  {
    const dupWeb = await call("auth", { mode: "register", username: "secdupweb",
      profileName: "", email: "Alice@Example.com", password: STRONG,
      confirmPassword: STRONG, code: "", ...(await solveCaptcha()) });
    check("web register rejects duplicate email (case-insensitive)",
      !dupWeb.ok && /already registered/i.test(dupWeb.message)
      && !sqlite.query("SELECT id FROM users WHERE username='secdupweb'").get());
    const cap = await mob("captcha", "", {});
    await Bun.sleep(850);
    const dupMob = await mob("register", "", { username: "secdupmob", profileName: "",
      email: "ALICE@example.com", password: STRONG, confirmPassword: STRONG,
      captchaId: cap.json.id, captchaHoneypot: "", captchaHoldMs: 600 });
    check("mobile register rejects duplicate email (case-insensitive)",
      !dupMob.ok && dupMob.status === 400
      && /already registered/i.test(dupMob.message)
      && !sqlite.query("SELECT id FROM users WHERE username='secdupmob'").get());
  }
  // Site URL kosong: forgot/verify tidak mengirim link ber-host
  // request, pesan sama untuk email dikenal/tidak (anti-enumerasi).
  ctx.ip = "198.51.100.22";
  {
    const setSetting = (k: string, v: string) => sqlite.query(
      "INSERT INTO site_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(k, v);
    setSetting("emailProvider", "brevo"); setSetting("emailApiKey", "test-key");
    setSetting("emailSenderEmail", "noreply@example.com");
    sqlite.query("DELETE FROM site_settings WHERE key='siteUrl'").run();
    ctx.origin = "https://evil.example.com";
    const sentMail: any[] = [];
    const realFetch2 = globalThis.fetch;
    globalThis.fetch = (async (url: any, init: any) => {
      sentMail.push({ url: String(url), body: init?.body });
      return new Response("{}", { status: 201 });
    }) as any;
    try {
      const forgot = async (email: string) => call("auth",
        { mode: "forgot", username: "", email, password: "", confirmPassword: "",
          code: "", token: "", ...(await solveCaptcha()) });
      const known = await forgot("alice@example.com");
      const unknown = await forgot("nobody2@example.com");
      check("forgot with empty Site URL sends no link, same answer known/unknown",
        !known.ok && !unknown.ok && known.message === unknown.message
        && /Site URL/.test(known.message) && sentMail.length === 0);
      const verify = await act(aliceTok, "verifySend", {});
      check("verifySend with empty Site URL sends no link",
        !verify.ok && /Site URL/.test(verify.message) && sentMail.length === 0);
    } finally {
      globalThis.fetch = realFetch2;
      ctx.origin = undefined;
      for (const k of ["emailProvider", "emailApiKey", "emailSenderEmail"])
        sqlite.query("DELETE FROM site_settings WHERE key=?").run(k);
      setSetting("siteUrl", "https://suica.example.com");
    }
  }
  // Verifikasi email akun berpassword yang belum terverifikasi
  // menandai passwordPreVerify; user tidak bisa menghapus tanda itu;
  // akun yang sudah terverifikasi tidak ditandai.
  {
    const u = await mkSec("secpre");
    const vToken = "sec-verify-token-0123456789abcdef0123";
    setPrefRow(u.uid, "verifyTokenHash", await sha(vToken));
    setPrefRow(u.uid, "verifyTokenExp", String(Date.now() + 3600000));
    const v = await call("auth", { mode: "verifyLink", username: "", profileName: "",
      email: "", password: "", confirmPassword: "", code: "", token: vToken,
      captchaId: "", captchaHoneypot: "", captchaHoldMs: 0, turnstileToken: "" });
    const clearTry = await act(u.tokA, "pref", { key: "passwordPreVerify", value: "" });
    check("verifyLink flags pre-verify password, flag not user-clearable",
      v.ok && prefVal(u.uid, "emailVerified") === "1"
      && prefVal(u.uid, "passwordPreVerify") === "1" && !clearTry.ok
      && prefVal(u.uid, "passwordPreVerify") === "1");
    const vToken2 = "sec-verify-token-2-0123456789abcdef01";
    sqlite.query("DELETE FROM prefs WHERE user_id=? AND key IN ('emailVerified','passwordPreVerify')").run(aliceId);
    setPrefRow(aliceId, "emailVerified", "1");
    setPrefRow(aliceId, "verifyTokenHash", await sha(vToken2));
    setPrefRow(aliceId, "verifyTokenExp", String(Date.now() + 3600000));
    const v2 = await call("auth", { mode: "verifyLink", username: "", profileName: "",
      email: "", password: "", confirmPassword: "", code: "", token: vToken2,
      captchaId: "", captchaHoneypot: "", captchaHoldMs: 0, turnstileToken: "" });
    check("verifyLink on already-verified account sets no pre-verify flag",
      v2.ok && !prefVal(aliceId, "passwordPreVerify"));
  }
  // Mobile: Member biasa tidak bisa baca draft grup, Uploader bisa.
  {
    const member = await mkSec("secmember");
    const uploader = await mkSec("secuploader");
    const nowMs = Date.now();
    sqlite.query(`INSERT INTO groups_tbl (id,name,description,hue,type,owner_id,created_at)
      VALUES (9901,'Sec Scan','',265,'Scanlator',?,?)`).run(aliceId, nowMs);
    sqlite.query("INSERT INTO group_members (group_id,user_id,role) VALUES (9901,?,'Member'),(9901,?,'Uploader')")
      .run(member.uid, uploader.uid);
    sqlite.exec(`INSERT INTO series (id,title,type,status,genres,tags,synopsis,author,artist,year,hue,adult,approved,group_id,created_at,updated_at)
      VALUES (9901,'Sec Seri','Manga','Ongoing','Action','','Sinopsis','Penulis','',2026,265,0,1,9901,${nowMs},${nowMs})`);
    sqlite.exec(`INSERT INTO chapters (id,series_id,number,title,pages,content,status,group_id,created_at)
      VALUES (9901,9901,1,'Draft',1,'RAHASIA-DRAFT','draft',9901,${nowMs}),
             (9902,9901,2,'Review',1,'RAHASIA-REVIEW','review',9901,${nowMs}),
             (9903,9901,3,'Terbit',1,'isi terbit','published',9901,${nowMs})`);
    const memberDraft = await mob("chapter", member.mTok, { chapterId: 9901 });
    const memberReview = await mob("chapter", member.mTok, { chapterId: 9902 });
    const memberPub = await mob("chapter", member.mTok, { chapterId: 9903 });
    const uploaderDraft = await mob("chapter", uploader.mTok, { chapterId: 9901 });
    check("mobile plain Member cannot read draft/review, Uploader can, published open",
      memberDraft.status === 404 && memberReview.status === 404
      && !JSON.stringify(memberDraft).includes("RAHASIA")
      && memberPub.ok && uploaderDraft.ok
      && JSON.stringify(uploaderDraft.json).includes("RAHASIA-DRAFT"));
  }
  // Mobile login: spraying ke banyak akun dari satu IP kena bucket
  // per-IP (30 gagal/15 mnt) walau tiap akun di bawah batasnya.
  ctx.ip = "198.51.100.23";
  {
    let lastStatus = 0;
    for (let i = 0; i < 30; i++)
      lastStatus = (await mob("login", "",
        { identifier: "spray" + i, password: "Wrong-12345" })).status;
    const blocked = await mob("login", "",
      { identifier: "alice", password: STRONG });
    check("mobile login per-IP bucket blocks password spraying",
      lastStatus === 401 && blocked.status === 429);
  }
  // Bootstrap guest: cache 30 dtk + rate limit per IP.
  ctx.ip = "198.51.100.24";
  {
    clearGuestBootstrapCacheForTests();
    const first = await call("bootstrap", { token: "" });
    const nowMs = Date.now();
    sqlite.exec(`INSERT INTO series (id,title,type,status,genres,tags,synopsis,author,artist,year,hue,adult,approved,created_at,updated_at)
      VALUES (9902,'Cache Seri','Manga','Ongoing','Action','','Sinopsis','Penulis','',2026,265,0,1,${nowMs},${nowMs})`);
    const second = await call("bootstrap", { token: "" });
    clearGuestBootstrapCacheForTests();
    const third = await call("bootstrap", { token: "" });
    check("guest bootstrap cached briefly, fresh after clear",
      first.data === second.data && !second.data.includes("Cache Seri")
      && third.data.includes("Cache Seri"));
    sqlite.exec("DELETE FROM series WHERE id=9902");
    let threw = false;
    try {
      for (let i = 0; i < 305; i++) await call("bootstrap", { token: "" });
    } catch { threw = true; }
    check("guest bootstrap rate limited per IP", threw);
    clearGuestBootstrapCacheForTests();
  }
  ctx.ip = origIp;
}

// --- batch API-1: feed komunitas, unread per saluran, leaderboard,
// sort timeframe (views/rating/update dari data tercatat) ---
{
  const mob = async (op: string, token = "", payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token, payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  const aTok = (await mob("login", "", { identifier: "alice", password: STRONG, deviceName: "api1 alice" })).json.token;
  const bTok = (await mob("login", "", { identifier: "bob", password: STRONG, deviceName: "api1 bob" })).json.token;
  // Thread forum: bob (tag = judul seri 9001), alice, + pin/adult/hidden SQL.
  check("api1 forum post create via act",
    (await mob("act", bTok, { kind: "communityPost", payload: {
      category: "General", title: "Thread API1 Bob",
      body: "Halo **semua**, ini thread tes feed.", tags: ["Mobile Tes"] } })).ok
    && (await mob("act", aTok, { kind: "communityPost", payload: {
      category: "Theories", title: "Thread API1 Alice",
      body: "Teori dari alice.", tags: [] } })).ok);
  const nowMs = Date.now();
  sqlite.query(`INSERT INTO community_posts (user_id,category,title,body,tags,pinned,created_at,updated_at)
    VALUES (?,'General','Thread Pin API1','Isi pin.','',1,?,?)`).run(bobId, nowMs - 3600000, nowMs - 3600000);
  sqlite.query(`INSERT INTO community_posts (user_id,category,title,body,tags,adult,created_at,updated_at)
    VALUES (?,'General','Thread Adult API1','RAHASIA-ADULT','',1,?,?)`).run(bobId, nowMs, nowMs);
  sqlite.query(`INSERT INTO community_posts (user_id,category,title,body,tags,hidden,created_at,updated_at)
    VALUES (?,'General','Thread Hidden API1','RAHASIA-HIDDEN','',1,?,?)`).run(bobId, nowMs, nowMs);
  const feedGuest = await mob("communityFeed", "", { sort: "newest", limit: 50 });
  check("api1 feed guest ok, pin first, adult/hidden tidak bocor",
    feedGuest.ok && feedGuest.json.items[0].title === "Thread Pin API1"
    && feedGuest.json.items[0].pinned === true
    && !JSON.stringify(feedGuest.json).includes("RAHASIA-ADULT")
    && !JSON.stringify(feedGuest.json).includes("RAHASIA-HIDDEN"));
  const bobThread = feedGuest.json.items.find((x: any) => x.title === "Thread API1 Bob");
  check("api1 feed item shape: author/category/preview/vote/series terkait",
    !!bobThread && bobThread.author.username === "bob"
    && bobThread.category === "General"
    && bobThread.preview.includes("Halo semua")
    && bobThread.score === bobThread.likes - bobThread.dislikes
    && bobThread.myVote === 0 && typeof bobThread.commentCount === "number"
    && bobThread.series?.id === 9001);
  const page1 = await mob("communityFeed", "", { sort: "newest", limit: 1 });
  const page2 = await mob("communityFeed", "",
    { sort: "newest", limit: 1, cursor: page1.json.nextCursor });
  check("api1 feed cursor paging tanpa dobel",
    page1.json.hasMore === true && !!page1.json.nextCursor
    && page2.ok && page2.json.items.length === 1
    && page2.json.items[0].id !== page1.json.items[0].id);
  check("api1 feed hot + category filter + invalid ditolak",
    (await mob("communityFeed", "", { sort: "hot", limit: 5 })).ok
    && (await mob("communityFeed", "", { category: "Theories" })).json.items
      .every((x: any) => x.category === "Theories")
    && (await mob("communityFeed", "", { sort: "acak" })).status === 400
    && (await mob("communityFeed", "", { category: "Ngawur" })).status === 400
    && (await mob("communityFeed", "", { cursor: "bukan-cursor" })).status === 400);
  await mob("act", aTok, { kind: "communityPostVote",
    payload: { id: bobThread.id, dir: 1 } });
  const feedAlice = await mob("communityFeed", aTok, { limit: 50 });
  check("api1 feed myVote setelah vote",
    feedAlice.json.items.find((x: any) => x.id === bobThread.id)?.myVote === 1);
  // Unread per saluran: DM + grup + moment dari bob buat alice.
  sqlite.query(`INSERT INTO posts (user_id,channel,body,created_at) VALUES (?,?,?,?)`)
    .run(bobId, `dm:${Math.min(aliceId, bobId)}:${Math.max(aliceId, bobId)}`,
      "DM tes api1", nowMs);
  sqlite.query(`INSERT INTO groups_tbl (id,name,description,hue,type,owner_id,created_at)
    VALUES (9001,'Grup API1','',200,'Friends',?,?)`).run(bobId, nowMs);
  sqlite.query(`INSERT INTO group_members (group_id,user_id,role) VALUES (9001,?,'Member')`).run(aliceId);
  sqlite.query(`INSERT INTO posts (user_id,channel,body,created_at) VALUES (?,?,?,?)`)
    .run(bobId, "group:9001", "Chat grup tes api1", nowMs);
  sqlite.query(`INSERT INTO group_posts (group_id,user_id,category,title,body,created_at)
    VALUES (9001,?,'Discussion','Thread Grup API1','Isi',?)`).run(bobId, nowMs);
  sqlite.query(`INSERT INTO moments (user_id,series_id,note,created_at) VALUES (?,9001,'Moment tes api1',?)`)
    .run(bobId, nowMs);
  check("api1 unread guest 401", (await mob("unreadCounts", "")).status === 401);
  const un0 = await mob("unreadCounts", aTok);
  check("api1 unread per saluran dari data nyata",
    un0.ok && un0.json.forum >= 2 && un0.json.dm >= 1
    && un0.json.group >= 2 && un0.json.moments >= 1
    && un0.json.total === un0.json.forum + un0.json.dm
      + un0.json.group + un0.json.moments
    && typeof un0.json.notificationsUnread === "number");
  const unMark = await mob("unreadMark", aTok, { channel: "forum" });
  check("api1 unreadMark forum -> forum 0, saluran lain tetap",
    unMark.ok && unMark.json.forum === 0 && unMark.json.dm >= 1
    && !!unMark.json.seenAt.forum);
  await mob("act", bTok, { kind: "communityPost", payload: {
    category: "General", title: "Thread API1 Baru", body: "Baru lagi.", tags: [] } });
  check("api1 unread forum naik lagi setelah post baru",
    (await mob("unreadCounts", aTok)).json.forum === 1);
  // Account-scoping: mark milik bob tidak menyentuh penanda alice.
  await mob("unreadMark", bTok, { channel: "all" });
  check("api1 unreadMark akun lain tidak bocor (batch A)",
    (await mob("unreadCounts", aTok)).json.dm >= 1);
  const unAll = await mob("unreadMark", aTok, { channel: "all" });
  check("api1 unreadMark all -> semua 0 + channel invalid 400",
    unAll.ok && unAll.json.total === 0
    && (await mob("unreadMark", aTok, { channel: "ngawur" })).status === 400
    && (await mob("unreadMark", "", { channel: "all" })).status === 401);
  // Leaderboard reputasi total, tanpa delta karangan.
  const lb = await mob("leaderboard", "", { limit: 50 });
  check("api1 leaderboard guest ok, urut reputasi desc, delta jujur",
    lb.ok && lb.json.enabled === true && lb.json.users.length > 0
    && lb.json.users.every((x: any, i: number) =>
      x.rank === i + 1 && x.periodDelta === null
      && (i === 0 || lb.json.users[i - 1].reputation >= x.reputation))
    && lb.json.deltaAvailable === false && lb.json.myRank === null);
  const lbAlice = await mob("leaderboard", aTok, { limit: 2 });
  check("api1 leaderboard myRank + paging",
    lbAlice.json.myRank?.rank >= 1
    && typeof lbAlice.json.myRank.reputation === "number"
    && lbAlice.json.users.length === 2 && lbAlice.json.total >= 2);
  // --- series-extras + emailVerified + op komentar/post khusus ---
  sqlite.query("DELETE FROM prefs WHERE key='emailVerified' AND user_id IN (?,?)").run(aliceId, bobId);
  sqlite.query("INSERT INTO prefs (user_id,key,value) VALUES (?,'emailVerified','1')").run(aliceId);
  sqlite.exec("DELETE FROM characters WHERE series_id=9001");
  sqlite.exec("INSERT INTO characters (series_id,name,role,description,hue) VALUES (9001,'Hero Tes','Main','Pahlawan tes.',200)");
  sqlite.exec(`INSERT INTO series (id,title,type,status,genres,tags,synopsis,author,artist,year,hue,adult,approved,created_at,updated_at)
    VALUES (9903,'Mirip Tes','Manga','Ongoing','Action','','Sinopsis mirip','Lain','',2026,200,0,1,${nowMs},${nowMs})`);
  sqlite.query(`INSERT INTO lists (id,user_id,name,description,is_public,created_at)
    VALUES (9901,?,'List Publik Tes','',1,?)`).run(bobId, nowMs);
  sqlite.exec("INSERT INTO list_items (list_id,series_id) VALUES (9901,9001),(9901,9903)");
  sqlite.query(`INSERT INTO lists (id,user_id,name,description,is_public,created_at)
    VALUES (9902,?,'List Privat Tes','',0,?)`).run(bobId, nowMs);
  sqlite.exec("INSERT INTO list_items (list_id,series_id) VALUES (9902,9001)");
  await mob("reviewSet", bTok, { seriesId: 9001, score: 5, body: "Review bob biasa" });
  const extrasGuest = await mob("seriesExtras", "", { seriesId: 9001 });
  check("series-extras guest karakter+description+image",
    extrasGuest.ok && extrasGuest.json.characters.some((c: any) => c.name === "Hero Tes"
      && c.description === "Pahlawan tes." && c.seriesId === 9001
      && "image" in c && c.role === "Main"));
  check("series-extras guest moments+author emailVerified",
    extrasGuest.json.moments.some((m: any) => m.note === "Moment tes api1"
      && m.author.username === "bob" && m.author.emailVerified === false));
  check("series-extras topReviews rating tertinggi+verified",
    extrasGuest.json.topReviews[0]?.author.username === "alice"
    && extrasGuest.json.topReviews[0]?.authorRating === 9
    && extrasGuest.json.topReviews[0]?.author.emailVerified === true);
  check("series-extras similar genre/type",
    extrasGuest.json.similar.some((x: any) => x.id === 9903));
  check("series-extras featuredIn list publik saja",
    extrasGuest.json.featuredIn.some((l: any) => l.id === 9901
      && l.ownerName && l.ownerId === bobId && l.itemCount === 2 && "cover" in l)
    && !extrasGuest.json.featuredIn.some((l: any) => l.id === 9902));
  check("series-extras seri tak terlihat 404",
    (await mob("seriesExtras", "", { seriesId: 999999 })).status === 404);
  const meAlice = await mob("me", aTok);
  const bootAlice = await boot(aliceTok);
  check("emailVerified boolean di me/bootstrap users+me/leaderboard/feed/profile",
    meAlice.json.user.emailVerified === true
    && bootAlice.me.emailVerified === true
    && bootAlice.users.find((u: any) => u.username === "alice")?.emailVerified === true
    && bootAlice.users.find((u: any) => u.username === "bob")?.emailVerified === false
    && lb.json.users.every((x: any) => typeof x.user.emailVerified === "boolean")
    && feedGuest.json.items.every((x: any) => typeof x.author.emailVerified === "boolean")
    && (await mob("profile", "", { username: "alice" })).json.user.emailVerified === true
    && (await mob("group", "", { groupId: 9001 })).json.members
      .every((m: any) => typeof m.user.emailVerified === "boolean"));
  // Edit komentar khusus: sendiri ok, orang lain 403.
  const ownComment = await mob("commentPost", aTok, { seriesId: 9001, body: "Komentar edit tes" });
  const edited = await mob("commentEdit", aTok,
    { commentId: ownComment.json.comment.id, body: "Komentar sudah diedit" });
  check("mobile commentEdit sendiri ok + orang lain 403 + guest 401",
    edited.ok && edited.json.comment.body === "Komentar sudah diedit"
    && edited.json.comment.author.emailVerified === true
    && (await mob("commentEdit", bTok,
      { commentId: ownComment.json.comment.id, body: "bajak" })).status === 403
    && (await mob("commentEdit", "",
      { commentId: ownComment.json.comment.id, body: "x" })).status === 401);
  // Report groupPost + moment (targetType baru), sendiri ditolak.
  const gpRow = sqlite.query("SELECT id FROM group_posts WHERE group_id=9001 ORDER BY id DESC").get() as { id: number };
  const momentRow = sqlite.query("SELECT id FROM moments WHERE series_id=9001 ORDER BY id DESC").get() as { id: number };
  check("mobile report groupPost+moment ok, report sendiri ditolak",
    (await mob("report", aTok, { targetType: "groupPost", targetId: gpRow.id, reason: "tes" })).ok
    && (await mob("report", aTok, { targetType: "moment", targetId: momentRow.id, reason: "tes" })).ok
    && !(await mob("report", bTok, { targetType: "moment", targetId: momentRow.id, reason: "sendiri" })).ok);
  // Pin forum/chat: non-admin ditolak handler web, admin via act whitelist.
  const adminMobTok = (await mob("login", "", { identifier: "admin1", password: STRONG, deviceName: "extras admin" })).json.token;
  check("mobile pin forum admin ok, non-admin ditolak",
    !(await mob("communityPin", aTok, { postId: bobThread.id })).ok
    && (await mob("communityPin", adminMobTok, { postId: bobThread.id })).ok
    && (await mob("communityPin", adminMobTok, { postId: bobThread.id })).ok
    && (await mob("act", adminMobTok,
      { kind: "communityPostPin", payload: { id: bobThread.id } })).ok
    && (await mob("act", adminMobTok,
      { kind: "communityPostPin", payload: { id: bobThread.id } })).ok);
  // Post khusus (wall/chat) + moment khusus + pollVote/gifSearch gate.
  const wallPost = await mob("postCreate", aTok,
    { channel: "wall:alice", body: "Halo wall @bob" });
  check("mobile postCreate wall + author emailVerified + delete sendiri",
    wallPost.ok && wallPost.json.post.author.emailVerified === true
    && (await mob("postDelete", aTok, { postId: wallPost.json.post.id })).ok);
  const ownMoment = await mob("momentCreate", aTok,
    { seriesId: 9001, note: "Moment alice tes", spoiler: false });
  check("mobile momentCreate/like/delete khusus",
    ownMoment.ok && ownMoment.json.moment.author.emailVerified === true
    && (await mob("momentLike", bTok, { momentId: ownMoment.json.moment.id })).ok
    && (await mob("momentDelete", aTok, { momentId: ownMoment.json.moment.id })).ok);
  const voteWall = await mob("postCreate", aTok,
    { channel: "wall:alice", body: "Vote wall tes" });
  const voteDown = await mob("postDownvote", bTok,
    { postId: voteWall.json.post.id });
  const voteUp = await mob("postUpvote", bTok,
    { postId: voteWall.json.post.id });
  check("mobile post downvote/upvote net score + alias, delete sendiri",
    voteWall.ok && voteDown.ok && voteDown.json.score === -1
    && voteDown.json.likes === -1 && voteDown.json.myVote === -1
    && voteUp.ok && voteUp.json.score === 1 && voteUp.json.myVote === 1
    && (await mob("postDelete", aTok, { postId: voteWall.json.post.id })).ok);
  check("mobile gifSearch tanpa kunci error jujur, guest 401",
    !(await mob("gifSearch", aTok, { query: "kucing" })).ok
    && (await mob("gifSearch", "", { query: "kucing" })).status === 401
    && (await mob("pollVote", "", { pollId: 1, optionIdx: 0 })).status === 401);

  // Timeframe: view tercatat per hari, rating ber-timestamp.
  const viewer = "api1-viewer-12345678";
  await act("", "seriesView", { id: 9001, viewer });
  await act("", "seriesView", { id: 9001, viewer });
  const viewDays = sqlite.query(
    "SELECT COALESCE(SUM(views),0) AS n FROM series_view_days WHERE series_id=9001")
    .get() as { n: number };
  check("api1 seriesView tercatat sekali per viewer di series_view_days",
    viewDays.n === 1);
  const tfDay = await mob("search", "", {
    sort: "Most Viewed", timeframe: "day", limit: 50 });
  const tfWeek = await mob("search", "", {
    sort: "Most Viewed", timeframe: "week", limit: 50 });
  check("api1 timeframe views: periodViews nyata + flag cukup jujur",
    tfDay.ok && tfDay.json.timeframe.value === "day"
    && tfDay.json.timeframe.family === "views"
    && tfDay.json.series.find((x: any) => x.id === 9001)?.periodViews === 1
    && tfDay.json.timeframe.sufficientData === true
    && tfWeek.json.timeframe.sufficientData === false
    && !!tfWeek.json.timeframe.recordedSince);
  check("api1 rate menulis ratings.created_at",
    (await act(aliceTok, "rate", { seriesId: 9001, score: 9 })).ok
    && !!(sqlite.query(
      "SELECT created_at FROM ratings WHERE user_id=? AND series_id=9001")
      .get(aliceId) as any)?.created_at);
  const tfRating = await mob("search", "", {
    sort: "Highest Rated", timeframe: "week", limit: 50 });
  const periodAgg = sqlite.query(
    "SELECT COUNT(*) AS n, AVG(score) AS avg FROM ratings WHERE series_id=9001 AND created_at IS NOT NULL")
    .get() as { n: number; avg: number };
  check("api1 timeframe rating dari rating ber-timestamp saja",
    tfRating.ok && tfRating.json.timeframe.family === "rating"
    && tfRating.json.series.find((x: any) => x.id === 9001)?.periodRating
      === Math.round(periodAgg.avg * 10) / 10
    && tfRating.json.series.find((x: any) => x.id === 9001)?.periodRatingCount
      === periodAgg.n
    && tfRating.json.timeframe.sufficientData === false);
  const tfUpdate = await mob("search", "", {
    sort: "Recently Updated", timeframe: "month", limit: 50 });
  check("api1 timeframe update + all + invalid",
    tfUpdate.ok && tfUpdate.json.timeframe.family === "updated"
    && tfUpdate.json.timeframe.sufficientData === true
    && !!tfUpdate.json.series.find((x: any) => x.id === 9001)?.periodUpdatedAt
    && (await mob("search", "", { sort: "Most Viewed", timeframe: "all" }))
      .json.series.find((x: any) => x.id === 9001)?.periodViews
      === (await mob("search", "", { sort: "Most Viewed" }))
        .json.series.find((x: any) => x.id === 9001)?.views
    && (await mob("search", "", { timeframe: "tahun" })).status === 400);
}

// --- batch API-2: bookmark unread count, note, rating pribadi ---
// Semantik web: note maks 2000 + wajib bookmark sendiri (act
// bookmarkNote), rating bulat 1-10 tanpa hapus (act rate, tidak wajib
// bookmark). Unread = chapter published/scheduled yang terbaca akun
// ini (early scheduled hanya premium) dikurangi chapter_reads +
// history (cermin bmReadSet web minus localStorage); draft tidak ikut.
{
  const mob = async (op: string, token = "", payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token, payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  const aTok = (await mob("login", "", { identifier: "alice", password: STRONG, deviceName: "api2 alice" })).json.token;
  const bTok = (await mob("login", "", { identifier: "bob", password: STRONG, deviceName: "api2 bob" })).json.token;
  const cTok = (await mob("login", "", { identifier: "carol", password: STRONG, deviceName: "api2 carol" })).json.token;
  const nowMs = Date.now();
  sqlite.exec(`INSERT INTO series (id,title,type,status,genres,tags,synopsis,author,artist,year,hue,adult,approved,created_at,updated_at)
    VALUES (9201,'API2 Tes','Manga','Ongoing','Action','','Sinopsis','Penulis','',2026,265,0,1,${nowMs},${nowMs}),
           (9202,'API2 Kosong','Manga','Ongoing','Action','','Sinopsis','Penulis','',2026,265,0,1,${nowMs},${nowMs})`);
  sqlite.exec(`INSERT INTO chapters (id,series_id,number,title,pages,content,status,created_at)
    VALUES (9201,9201,1,'Bab 1',2,'','published',${nowMs}),
           (9202,9201,2,'Bab 2',2,'','published',${nowMs}),
           (9204,9201,4,'Bab Draft',2,'RAHASIA-DRAFT-API2','draft',${nowMs})`);
  sqlite.query(`INSERT INTO chapters (id,series_id,number,title,pages,content,status,scheduled_at,created_at)
    VALUES (9203,9201,3,'Bab Early',2,'RAHASIA-EARLY-API2','scheduled',?,?)`)
    .run(nowMs + 86400000, nowMs);
  check("api2 guest unread/note/rating 401",
    (await mob("bookmarkUnread", "")).status === 401
    && (await mob("bookmarkNote", "", { seriesId: 9201, note: "x" })).status === 401
    && (await mob("ratingSet", "", { seriesId: 9201, score: 8 })).status === 401);
  await mob("bookmarkSet", aTok, { seriesId: 9201, status: "Reading" });
  await mob("bookmarkSet", aTok, { seriesId: 9202, status: "Favorite" });
  await mob("progressSet", aTok, { seriesId: 9201, chapterId: 9201, progress: 50 });
  const bmA = await mob("bookmarks", aTok);
  const rowA = bmA.json.bookmarks.find((b: any) => b.series.id === 9201);
  check("api2 bookmarks unread: history=read, early/draft tidak ikut free",
    rowA?.chaptersTotal === 2 && rowA?.chaptersRead === 1
    && rowA?.unreadCount === 1 && rowA?.unread === 1
    && rowA?.nextChapter?.id === 9202 && rowA?.nextChapter?.number === 2
    && rowA?.myRating === null && !JSON.stringify(bmA.json).includes("RAHASIA"));
  check("api2 bookmarks totalUnread agregat abaikan filter status",
    bmA.json.totalUnread >= 1 && bmA.json.unreadSeries >= 1
    && (await mob("bookmarks", aTok, { status: "Favorite" })).json.totalUnread
      === bmA.json.totalUnread);
  const unA = await mob("bookmarkUnread", aTok);
  check("api2 bookmarkUnread items hanya yang unread + total sama",
    unA.ok && unA.json.totalUnread === bmA.json.totalUnread
    && unA.json.items.every((x: any) => x.unreadCount > 0)
    && unA.json.items.find((x: any) => x.seriesId === 9201)?.unreadCount === 1
    && !unA.json.items.some((x: any) => x.seriesId === 9202));
  // Bob premium: early scheduled terhitung; belum baca apa pun.
  await mob("bookmarkSet", bTok, { seriesId: 9201, status: "Reading" });
  const rowB = (await mob("bookmarks", bTok)).json.bookmarks
    .find((b: any) => b.series.id === 9201);
  check("api2 unread premium termasuk early, draft tetap tidak",
    rowB?.chaptersTotal === 3 && rowB?.chaptersRead === 0
    && rowB?.unreadCount === 3 && rowB?.nextChapter?.id === 9201);
  // Note: simpan, potong 2000, IDOR tanpa bookmark ditolak, clear.
  const noteSet = await mob("bookmarkNote", aTok, { seriesId: 9201, note: "lanjut bab 2" });
  check("api2 bookmarkNote simpan + tampil di bookmarks/series",
    noteSet.ok && noteSet.json.note === "lanjut bab 2"
    && (await mob("bookmarks", aTok)).json.bookmarks
      .find((b: any) => b.series.id === 9201)?.note === "lanjut bab 2"
    && (await mob("series", aTok, { seriesId: 9201 })).json.bookmark?.note === "lanjut bab 2"
    && (await mob("series", aTok, { seriesId: 9201 })).json.bookmark?.unreadCount === 1);
  check("api2 bookmarkNote tanpa bookmark ditolak, note pemilik utuh",
    (await mob("bookmarkNote", cTok, { seriesId: 9201, note: "hacked" })).status === 400
    && (await mob("bookmarks", aTok)).json.bookmarks
      .find((b: any) => b.series.id === 9201)?.note === "lanjut bab 2");
  check("api2 bookmarkNote wajib field note + potong 2000 + clear",
    (await mob("bookmarkNote", aTok, { seriesId: 9201 })).status === 400
    && (await mob("bookmarkNote", aTok, { seriesId: 9201, note: "x".repeat(2500) }))
      .json.note.length === 2000
    && (await mob("bookmarkNote", aTok, { seriesId: 9201, note: "" })).json.note === "");
  await mob("bookmarkNote", aTok, { seriesId: 9201, note: "tetap ada" });
  const bmSet2 = await mob("bookmarkSet", aTok, { seriesId: 9201, status: "On Hold" });
  check("api2 bookmarkSet ganti status pertahankan note + return note/myRating",
    bmSet2.ok && bmSet2.json.note === "tetap ada" && bmSet2.json.myRating === null);
  // Rating pribadi: tanpa bookmark boleh (carol di 9202), invalid ditolak.
  const rateA = await mob("ratingSet", aTok, { seriesId: 9201, score: 8 });
  const rateB = await mob("ratingSet", bTok, { seriesId: 9201, score: 10 });
  check("api2 ratingSet simpan + return myRating/rata-rata/jumlah",
    rateA.ok && rateA.json.myRating === 8
    && rateB.ok && rateB.json.myRating === 10
    && rateB.json.rating === 9 && rateB.json.ratingCount === 2
    && (await mob("bookmarks", aTok)).json.bookmarks
      .find((b: any) => b.series.id === 9201)?.myRating === 8
    && (await mob("series", aTok, { seriesId: 9201 })).json.myRating === 8);
  check("api2 ratingSet invalid ditolak (0/11/desimal/string), tanpa hapus",
    (await mob("ratingSet", aTok, { seriesId: 9201, score: 0 })).status === 400
    && (await mob("ratingSet", aTok, { seriesId: 9201, score: 11 })).status === 400
    && (await mob("ratingSet", aTok, { seriesId: 9201, score: 7.5 })).status === 400
    && (await mob("ratingSet", aTok, { seriesId: 9201, score: "x" })).status === 400
    && (await mob("series", aTok, { seriesId: 9201 })).json.myRating === 8);
  check("api2 ratingSet tanpa bookmark boleh, seri tak ada ditolak",
    (await mob("ratingSet", cTok, { seriesId: 9202, score: 6 })).ok
    && (await mob("ratingSet", cTok, { seriesId: 424242, score: 6 })).status === 400
    && (await mob("bookmarkNote", cTok, { seriesId: 424242, note: "x" })).status === 400);
  // Selesai bab 2 (>=90) -> chapter_reads, tapi bab 1 yang cuma
  // history 50% tetap unread (rumus web: read = selesai/manual +
  // history terakhir; server tidak mengarang bab lompatan terbaca).
  await mob("progressSet", aTok, { seriesId: 9201, chapterId: 9202, progress: 95 });
  check("api2 lompat bab: bab belum selesai tetap unread",
    (await mob("bookmarks", aTok)).json.bookmarks
      .find((b: any) => b.series.id === 9201)?.unreadCount === 1);
  await mob("progressSet", aTok, { seriesId: 9201, chapterId: 9201, progress: 95 });
  const rowA2 = (await mob("bookmarks", aTok)).json.bookmarks
    .find((b: any) => b.series.id === 9201);
  check("api2 unread habis setelah bab terakhir selesai",
    rowA2?.chaptersRead === 2 && rowA2?.unreadCount === 0
    && rowA2?.nextChapter === null
    && !(await mob("bookmarkUnread", aTok)).json.items
      .some((x: any) => x.seriesId === 9201));
}

// --- fase2: search cursor/facets/trending/year + searchEntities ---
{
  const mob = async (op: string, token = "", payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token, payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  const nowMs = Date.now();
  // Token unik Fase2Q di judul; genre/tag unik buat facets/trending.
  sqlite.exec(`INSERT INTO series (id,title,type,status,genres,tags,synopsis,author,artist,year,hue,views,adult,hidden,approved,created_at,updated_at)
    VALUES (9301,'Fase2Q Alpha','Manga','Ongoing','Fase2Genre,Romance','Fase2Tag,School','S','A','',2024,265,999999,0,0,1,${nowMs},${nowMs}),
           (9302,'Fase2Q Beta','Manhwa','Completed','Fase2Genre','Fase2Tag','S','A','',2025,265,10,0,0,1,${nowMs},${nowMs}),
           (9303,'Fase2Q Gamma','Manga','Ongoing','Romance','School','S','A','',2025,265,5,0,0,1,${nowMs},${nowMs}),
           (9304,'Fase2Q Hidden','Manga','Ongoing','Fase2Genre','Fase2Tag','S','A','',2024,265,999999,0,1,1,${nowMs},${nowMs})`);
  const ids = (r: any) => r.json.series.map((x: any) => x.id);
  check("fase2 search genre koma AND sama web, tag AND, type/status/year OR",
    JSON.stringify(ids(await mob("search", "", { q: "Fase2Q", genre: "Fase2Genre,Romance" }))) === "[9301]"
    && (await mob("search", "", { q: "Fase2Q", genre: "Fase2Genre" })).json.total === 2
    && JSON.stringify(ids(await mob("search", "", { q: "Fase2Q", tag: "Fase2Tag,School" }))) === "[9301]"
    && (await mob("search", "", { q: "Fase2Q", type: "Manga,Manhwa" })).json.total === 3
    && (await mob("search", "", { q: "Fase2Q", status: "Completed,Hiatus" })).json.total === 1
    && (await mob("search", "", { q: "Fase2Q", year: "2024,2025" })).json.total === 3
    && (await mob("search", "", { q: "Fase2Q", year: 2024 })).json.total === 1
    && !(await mob("search", "", { q: "Fase2Q" })).json.series
      .some((x: any) => x.id === 9304));
  // Cursor walk: 3 hasil, limit 2 -> 2+1, unik, habis null.
  const p1 = await mob("search", "", { q: "Fase2Q", sort: "Title A–Z", limit: 2 });
  const p2 = await mob("search", "", { q: "Fase2Q", sort: "Title A–Z", limit: 2, cursor: p1.json.nextCursor });
  check("fase2 search cursor pagination + total + limit cap + cursor rusak 400",
    p1.json.total === 3 && p1.json.series.length === 2 && !!p1.json.nextCursor
    && p2.json.series.length === 1 && p2.json.nextCursor === null
    && new Set([...ids(p1), ...ids(p2)]).size === 3
    && (await mob("search", "", { q: "Fase2Q", limit: 9999 })).json.limit === 100
    && (await mob("search", "", { q: "Fase2Q", cursor: "bukan-cursor!!" })).status === 400
    && (await mob("search", "", { q: "Fase2Q", limit: 1, offset: 1 })).json.series[0].id
      === ids(p1)[1]);
  const f = (await mob("search", "", { q: "Fase2Q" })).json;
  check("fase2 search facets atas hasil terfilter + genres alias + trending nyata",
    f.facets.genres.find((g: any) => g.name === "Fase2Genre")?.count === 2
    && f.facets.tags.find((g: any) => g.name === "Fase2Tag")?.count === 2
    && f.facets.statuses.find((g: any) => g.name === "Ongoing")?.count === 2
    && f.facets.years[0].name === "2025" && f.facets.years[0].count === 2
    && Array.isArray(f.genres) && f.genres.some((g: any) => g.name === "Fase2Genre")
    && f.trending.includes("Fase2Genre")
    && f.trending.every((t: any) => typeof t === "string"));
  // Entities: seed list publik/privat, grup, karakter visible/hidden,
  // user banned.
  sqlite.exec(`INSERT INTO lists (id,user_id,name,description,is_public,views,likes,created_at)
    VALUES (9301,${aliceId},'Fase2 List Publik','desc',1,7,3,${nowMs}),
           (9302,${aliceId},'Fase2 List Privat','RAHASIA-LIST',0,0,0,${nowMs})`);
  sqlite.exec(`INSERT INTO list_items (list_id,series_id) VALUES (9301,9301),(9301,9302)`);
  sqlite.exec(`INSERT INTO groups_tbl (id,name,description,hue,members,type,tag,followers,created_at)
    VALUES (9301,'Fase2 Grup','desc grup',265,42,'Friends','fase2',9,${nowMs})`);
  sqlite.exec(`INSERT INTO characters (id,series_id,name,role,description,hue)
    VALUES (9301,9301,'Fase2 Hero','Main','desc',265),
           (9302,9304,'Fase2 Hidden Hero','Main','RAHASIA-CHAR',265)`);
  sqlite.query(`INSERT INTO users (username,email,pass_hash,role,hue,exp,banned,created_at)
    VALUES ('fase2banned','fase2banned@example.com','x','user',265,0,1,?)`).run(nowMs);
  const eList = await mob("searchEntities", "", { kind: "list", q: "Fase2" });
  const eUser = await mob("searchEntities", "", { kind: "user", q: "fase2banned" });
  const eAlice = await mob("searchEntities", "", { kind: "user", q: "alice" });
  const eGroup = await mob("searchEntities", "", { kind: "group", q: "Fase2" });
  const eChar = await mob("searchEntities", "", { kind: "character", q: "Fase2" });
  check("fase2 entities guest publik saja: list privat/banned/karakter hidden absen, tanpa email",
    eList.json.total === 1 && eList.json.items[0].id === 9301
    && eList.json.items[0].seriesCount === 2
    && eList.json.items[0].subtitle.includes("@alice")
    && !JSON.stringify(eList.json).includes("RAHASIA-LIST")
    && eUser.json.total === 0
    && eAlice.json.items[0].username === "alice"
    && !JSON.stringify(eAlice.json).includes("@example.com")
    && !("email" in eAlice.json.items[0])
    && eGroup.json.items[0].id === 9301
    && eGroup.json.items[0].subtitle.includes("42 members")
    && eChar.json.total === 1 && eChar.json.items[0].seriesId === 9301
    && eChar.json.items[0].subtitle.includes("Fase2Q Alpha")
    && !JSON.stringify(eChar.json).includes("RAHASIA-CHAR"));
  const u1 = await mob("searchEntities", "", { kind: "user", limit: 2 });
  const u2 = await mob("searchEntities", "", { kind: "user", limit: 2, cursor: u1.json.nextCursor });
  check("fase2 entities cursor + limit cap 50 + kind rusak 400",
    u1.json.items.length === 2 && !!u1.json.nextCursor
    && u2.json.items.length >= 1
    && !u2.json.items.some((x: any) => u1.json.items.some((y: any) => y.id === x.id))
    && (await mob("searchEntities", "", { kind: "user", limit: 9999 })).json.limit === 50
    && (await mob("searchEntities", "", { kind: "series" })).status === 400
    && (await mob("searchEntities", "", { kind: "user", cursor: "@@@" })).status === 400);
}

// --- fase3 reader-plus: unmark chapter + sumber translasi reader ---
// Web unmark cuma localStorage; server: act unmarkChapter + op
// chapterUnmark hapus chapter_reads + history chapter itu milik
// sendiri (idempoten, tanpa gate visibilitas). Payload chapter
// membawa sources + target switch (nomor sama / terdekat, cermin
// switchSource web) dan sourceKey/sourceLabel per chapter.
{
  const mob = async (op: string, token = "", payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token, payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  const aTok = (await mob("login", "", { identifier: "alice", password: STRONG, deviceName: "fase3 alice" })).json.token;
  const bTok = (await mob("login", "", { identifier: "bob", password: STRONG, deviceName: "fase3 bob" })).json.token;
  const nowMs = Date.now();
  sqlite.exec(`INSERT INTO series (id,title,type,status,genres,tags,synopsis,author,artist,year,hue,adult,approved,created_at,updated_at)
    VALUES (9401,'Fase3 Tes','Manga','Ongoing','Action','','Sinopsis','Penulis','',2026,265,0,1,${nowMs},${nowMs})`);
  sqlite.exec(`INSERT INTO groups_tbl (id,name,description,hue,members,type,created_at)
    VALUES (9401,'Grup Fase3','desc',265,3,'Scanlator',${nowMs})`);
  sqlite.exec(`INSERT INTO chapters (id,series_id,number,title,pages,content,status,source_type,source_name,group_id,created_at)
    VALUES (9401,9401,1,'Bab 1 Official',2,'','published','official','',NULL,${nowMs}),
           (9402,9401,1,'Bab 1 ScanX',2,'','published','credit','ScanX',NULL,${nowMs}),
           (9403,9401,2,'Bab 2 Official',2,'','published','official','',NULL,${nowMs}),
           (9405,9401,1,'Bab 1 Grup',2,'','published','group','',9401,${nowMs})`);
  // Sumber di payload chapter: 3 sumber, target switch benar.
  const ch2 = await mob("chapter", aTok, { chapterId: 9403 });
  const srcOf = (k: string) => ch2.json.chapter.sources.find((x: any) => x.key === k);
  check("fase3 chapter sources + sourceKey/label + readByMe awal",
    ch2.ok && ch2.json.chapter.sourceKey === "official"
    && ch2.json.chapter.sourceLabel === "Official"
    && ch2.json.chapter.readByMe === false
    && ch2.json.chapter.sources.length === 3
    && srcOf("official").current === true
    && srcOf("official").hasCurrentNumber === true
    && srcOf("official").chapterId === 9403
    && srcOf("credit:scanx").label === "ScanX"
    && srcOf("credit:scanx").hasCurrentNumber === false
    && srcOf("credit:scanx").chapterId === 9402
    && srcOf("group:9401").label === "Grup Fase3"
    && srcOf("group:9401").chapterId === 9405
    && ch2.json.chapter.chapters.find((c: any) => c.id === 9405).groupName === "Grup Fase3"
    && ch2.json.chapter.chapters.find((c: any) => c.id === 9405).sourceKey === "group:9401"
    && ch2.json.chapter.chapters.find((c: any) => c.id === 9402).sourceLabel === "ScanX");
  const ser3 = await mob("series", aTok, { seriesId: 9401 });
  check("fase3 series chapters sourceKey sama sources chapter",
    ser3.json.chapters.find((c: any) => c.id === 9401).sourceKey === "official"
    && ser3.json.chapters.find((c: any) => c.id === 9402).sourceKey === "credit:scanx"
    && ser3.json.sources.map((x: any) => x.key).sort().join(",")
      === "credit:scanx,group:9401,official");
  // Unmark: alice+bob selesai bab 9401, alice unmark -> hanya dia.
  await mob("bookmarkSet", aTok, { seriesId: 9401, status: "Reading" });
  await mob("progressSet", aTok, { seriesId: 9401, chapterId: 9401, progress: 95 });
  await mob("progressSet", bTok, { seriesId: 9401, chapterId: 9401, progress: 95 });
  check("fase3 sebelum unmark readByMe + progress + unread",
    (await mob("chapter", aTok, { chapterId: 9401 })).json.chapter.readByMe === true
    && (await mob("series", aTok, { seriesId: 9401 })).json.progress?.chapterId === 9401
    && (await mob("series", aTok, { seriesId: 9401 })).json.bookmark?.unreadCount === 3);
  const un = await mob("chapterUnmark", aTok, { chapterId: 9401 });
  const serAfter = await mob("series", aTok, { seriesId: 9401 });
  check("fase3 chapterUnmark hapus read+progress sendiri, bob utuh",
    un.ok && un.json.chapterId === 9401 && un.json.readByMe === false
    && serAfter.json.chapters.find((c: any) => c.id === 9401).readByMe === false
    && serAfter.json.progress === null
    && serAfter.json.bookmark?.unreadCount === 4
    && (await mob("series", bTok, { seriesId: 9401 })).json.chapters
      .find((c: any) => c.id === 9401).readByMe === true
    && !sqlite.query("SELECT id FROM chapter_reads WHERE user_id=? AND chapter_id=9401").get(aliceId)
    && !!sqlite.query("SELECT id FROM chapter_reads WHERE user_id=? AND chapter_id=9401").get(bobId));
  // History chapter lain tidak ikut terhapus; idempoten; guest/invalid.
  await mob("progressSet", aTok, { seriesId: 9401, chapterId: 9403, progress: 50 });
  check("fase3 unmark chapter lain pertahankan history + idempoten",
    (await mob("chapterUnmark", aTok, { chapterId: 9402 })).ok
    && (await mob("chapterUnmark", aTok, { chapterId: 9401 })).ok
    && (await mob("chapterUnmark", aTok, { chapterId: 424242 })).ok
    && (await mob("series", aTok, { seriesId: 9401 })).json.progress?.chapterId === 9403);
  check("fase3 unmark guest 401 + chapterId invalid 400",
    (await mob("chapterUnmark", "", { chapterId: 9401 })).status === 401
    && (await mob("chapterUnmark", aTok, { chapterId: 0 })).status === 400
    && (await mob("chapterUnmark", aTok, {})).status === 400);
  // Act web + whitelist mobile act: jalur yang sama.
  await mob("progressSet", aTok, { seriesId: 9401, chapterId: 9401, progress: 95 });
  check("fase3 act web unmarkChapter + mobile act whitelist",
    (await act(aliceTok, "unmarkChapter", { chapterId: 9401 })).ok
    && (await mob("series", aTok, { seriesId: 9401 })).json.chapters
      .find((c: any) => c.id === 9401).readByMe === false
    && !(await act(aliceTok, "unmarkChapter", { chapterId: 0 })).ok);
  await mob("progressSet", aTok, { seriesId: 9401, chapterId: 9401, progress: 95 });
  check("fase3 mobile act unmarkChapter whitelisted",
    (await mob("act", aTok, { kind: "unmarkChapter", payload: { chapterId: 9401 } })).ok
    && (await mob("chapter", aTok, { chapterId: 9401 })).json.chapter.readByMe === false);
}

// --- fase4 API-3: statistik/kalender/streak, my, saved, liked ---
// Angka cermin Statistics web; visibilitas cermin bootstrap
// (hidden/18+/grup invite/DM orang lain tidak bocor), guest 401
// untuk op privat, activity profil publik dari server.
{
  const mob = async (op: string, token = "", payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token, payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  // Register web kena rate limit IP dari blok sebelumnya; seed
  // langsung dengan hash alice (password sama STRONG).
  sqlite.exec(`INSERT INTO users (username,email,pass_hash,role,hue,exp,created_at)
    SELECT 'fase4user','fase4user@example.com',pass_hash,'user',265,0,${Date.now()} FROM users WHERE username='alice'`);
  sqlite.exec(`INSERT INTO users (username,email,pass_hash,role,hue,exp,created_at)
    SELECT 'fase4other','fase4other@example.com',pass_hash,'user',265,0,${Date.now()} FROM users WHERE username='alice'`);
  const fId = userId("fase4user"), oId = userId("fase4other");
  const fTok = (await mob("login", "", { identifier: "fase4user", password: STRONG, deviceName: "fase4" })).json.token;
  const oTok = (await mob("login", "", { identifier: "fase4other", password: STRONG, deviceName: "fase4 other" })).json.token;
  const nowMs = Date.now(), DAYMS = 86400000;
  const ins = (sql: string, ...args: unknown[]) =>
    sqlite.query(sql).run(...(args as never[]));
  ins(`INSERT INTO series (id,title,type,status,genres,tags,synopsis,author,artist,year,hue,adult,hidden,approved,created_at,updated_at) VALUES
    (9501,'Fase4 Manga','Manga','Ongoing','Action,Drama','TagA,TagB','S','P','',2026,265,0,0,1,${nowMs},${nowMs}),
    (9502,'Fase4 Novel','Novel','Ongoing','Romance','TagA','S','P','',2026,265,0,0,1,${nowMs},${nowMs}),
    (9503,'Fase4 Hidden','Manga','Ongoing','Action','','S','P','',2026,265,0,1,1,${nowMs},${nowMs}),
    (9504,'Fase4 Adult','Manga','Ongoing','Action','','S','P','',2026,265,1,0,1,${nowMs},${nowMs})`);
  ins(`INSERT INTO chapters (id,series_id,number,title,pages,content,status,scheduled_at,created_at) VALUES
    (9501,9501,1,'Bab 1',2,'','published',NULL,${nowMs}),
    (9502,9502,1,'Bab Novel 1',2,'','published',NULL,${nowMs}),
    (9503,9503,1,'Bab Hidden',2,'','published',NULL,${nowMs}),
    (9504,9504,1,'Bab Adult',2,'','published',NULL,${nowMs}),
    (9505,9501,2,'Bab Early',2,'','scheduled',${nowMs + 7 * DAYMS},${nowMs})`);
  ins(`INSERT INTO groups_tbl (id,name,description,hue,members,type,created_at) VALUES
    (9501,'Grup Fase4 Scan','desc',265,3,'Scanlator',${nowMs}),
    (9502,'Grup Fase4 Friends','desc',265,3,'Friends',${nowMs})`);
  ins(`INSERT INTO bookmarks (user_id,series_id,status,updated_at) VALUES
    (${fId},9501,'Reading',${nowMs}),(${fId},9502,'Completed',${nowMs}),
    (${fId},9503,'Reading',${nowMs}),(${fId},9504,'Reading',${nowMs})`);
  ins(`INSERT INTO history (user_id,series_id,chapter_id,progress,updated_at) VALUES
    (${fId},9501,9501,95,${nowMs}),(${fId},9502,9502,50,${nowMs})`);
  ins(`INSERT INTO ratings (user_id,series_id,score,created_at) VALUES
    (${fId},9501,8,${nowMs}),(${fId},9502,10,${nowMs}),(${fId},9503,2,${nowMs})`);
  // Streak: selesai hari ini, kemarin, 2 hari lalu + satu terisolasi.
  ins(`INSERT INTO chapter_reads (user_id,chapter_id,finished_at) VALUES
    (${fId},9501,${nowMs}),(${fId},9502,${nowMs - DAYMS}),
    (${fId},9505,${nowMs - 2 * DAYMS}),(${fId},9503,${nowMs - 10 * DAYMS})`);
  // Post kalender jam 18:30 UTC 5 hari lalu: tanggal WIB = besoknya.
  const calBase = new Date(nowMs - 5 * DAYMS);
  const calT = Date.UTC(calBase.getUTCFullYear(), calBase.getUTCMonth(),
    calBase.getUTCDate(), 18, 30);
  const calKeyUtc = new Date(calT).toISOString().slice(0, 10);
  const calKeyWib = new Date(calT + 420 * 60000).toISOString().slice(0, 10);
  ins(`INSERT INTO comments (id,user_id,series_id,kind,body,hidden,likes,parent_id,created_at) VALUES
    (9501,${fId},9501,'comment','komentar fase4',0,5,NULL,${nowMs}),
    (9502,${fId},9501,'review','review fase4',0,7,NULL,${nowMs}),
    (9503,${fId},9501,'comment','komentar hidden sendiri',1,1,NULL,${nowMs}),
    (9504,${fId},9503,'comment','komentar seri hidden',0,9,NULL,${nowMs}),
    (9505,${fId},9504,'comment','komentar seri adult',0,9,NULL,${nowMs}),
    (9506,${oId},9501,'comment','komentar orang lain',0,3,NULL,${nowMs}),
    (9507,${oId},9501,'comment','komentar hidden orang lain',1,3,NULL,${nowMs}),
    (9508,${oId},9501,'comment','balasan orang lain',0,0,9501,${nowMs}),
    (9509,${fId},9501,'comment','balasan sendiri',0,0,9501,${nowMs}),
    (9510,${oId},9504,'comment','komentar adult orang lain',0,0,NULL,${nowMs})`);
  ins(`INSERT INTO posts (id,user_id,channel,body,hidden,likes,created_at) VALUES
    (9501,${fId},'general','post fase4',0,2,${nowMs}),
    (9502,${fId},'dm:${fId}:${oId}','dm sendiri',0,0,${nowMs}),
    (9503,${fId},'wall:fase4other','wall post',0,0,${nowMs}),
    (9504,${fId},'group:9501','chat grup scanlator',0,0,${nowMs}),
    (9505,${fId},'general','post kalender',0,0,${calT}),
    (9506,${oId},'dm:${oId}:${fId}','dm masuk',0,0,${nowMs}),
    (9507,${oId},'dm:${oId}:${aliceId}','dm orang lain',0,0,${nowMs})`);
  ins(`INSERT INTO community_posts (id,user_id,category,title,body,adult,hidden,likes,created_at,updated_at) VALUES
    (9501,${fId},'General','Thread fase4','isi thread',0,0,4,${nowMs},${nowMs}),
    (9502,${oId},'General','Thread orang lain','isi',0,0,6,${nowMs},${nowMs}),
    (9503,${oId},'General','Thread adult','isi',1,0,6,${nowMs},${nowMs})`);
  ins(`INSERT INTO group_posts (id,group_id,user_id,category,title,body,likes,created_at) VALUES
    (9501,9502,${fId},'Discussion','Post grup friends','isi',1,${nowMs}),
    (9502,9501,${fId},'Discussion','Post grup scanlator','isi',1,${nowMs})`);
  ins(`INSERT INTO lists (id,user_id,name,description,is_public,likes,created_at) VALUES
    (9501,${fId},'List publik fase4','',1,3,${nowMs}),
    (9502,${fId},'List privat fase4','',0,0,${nowMs}),
    (9503,${oId},'List privat orang lain','',0,0,${nowMs}),
    (9504,${oId},'List publik orang lain','',1,2,${nowMs})`);
  ins(`INSERT INTO list_items (list_id,series_id) VALUES
    (9501,9501),(9501,9502),(9502,9501),(9504,9501)`);
  ins(`INSERT INTO moments (id,user_id,series_id,chapter_id,note,quote,likes,created_at) VALUES
    (9501,${fId},9501,9501,'catatan','kutipan passage fase4 yang panjang',2,${nowMs}),
    (9502,${fId},9501,NULL,'pendek','',0,${nowMs}),
    (9503,${fId},9503,NULL,'note moment seri hidden yang panjang sekali','',0,${nowMs}),
    (9504,${oId},9501,NULL,'moment orang lain','',1,${nowMs})`);
  ins(`INSERT INTO liked_chapters (user_id,chapter_id) VALUES
    (${fId},9501),(${fId},9502),(${fId},9505),(${fId},9503),(${oId},9501)`);
  const setPrefRow = (key: string, value: string) =>
    ins(`INSERT INTO prefs (user_id,key,value) VALUES (${fId},?,?)`, key, value);
  setPrefRow("savedCommunityPosts", "9501,9502,9503");
  setPrefRow("savedGroupPosts", "9501,9502");
  setPrefRow("savedComments", "9501,9506,9507");
  setPrefRow("savedPosts", "9501,9506,9507");
  setPrefRow("savedLists", "9501,9503,9504");

  const stats = await mob("profileStats", fTok, {});
  const sj = stats.json;
  check("fase4 profileStats ringkasan cermin web + tersaring visibilitas",
    stats.ok && sj.userId === fId && sj.utcOffsetMinutes === 420
    && sj.summary.seriesRead === 2 && sj.summary.bookmarks === 2
    && sj.summary.comments === 4 && sj.summary.posts === 2
    && sj.summary.reviews === 1 && sj.summary.ratingsGiven === 2
    && sj.summary.averageRating === 9 && sj.summary.lists === 2
    && sj.summary.chaptersFinished === 4
    && sj.types.map((x: any) => x.type + ":" + x.count).join(",") === "Manga:1,Novel:1"
    && sj.statuses.map((x: any) => x.status).join(",") === "Reading,Completed"
    && sj.genres[0].name === "Action" && sj.reading.novels === 1
    && sj.reading.seriesFinished === 1);
  check("fase4 streak current/longest/badge + kalender 364 hari",
    sj.streak.current === 3 && sj.streak.longest === 3
    && sj.streak.badgeStreak === 3 && sj.streak.todayRead === true
    && sj.calendar.length === 364
    && sj.calendar[sj.calendar.length - 1].total >= 5
    && sj.readingChart.days7.length === 7
    && sj.readingChart.days30.length === 30
    && sj.readingChart.months12.length === 12
    && sj.recentActivity.some((a: any) => a.kind === "read" && a.seriesId === 9501)
    && sj.recentActivity.some((a: any) => a.kind === "bookmark"));
  const statsUtc = await mob("profileStats", fTok, { utcOffsetMinutes: 0, days: 30 });
  const calWib = sj.calendar.find((d: any) => d.date === calKeyWib);
  const calUtc = statsUtc.json.calendar.find((d: any) => d.date === calKeyUtc);
  const calUtcWrong = statsUtc.json.calendar.find((d: any) => d.date === calKeyWib);
  check("fase4 kalender bucket offset perangkat (WIB vs UTC)",
    calKeyWib !== calKeyUtc && calWib?.posts === 1
    && calUtc?.posts === 1 && (calUtcWrong?.posts || 0) === 0
    && statsUtc.json.calendar.length === 30);
  check("fase4 profileStats akun lain tidak bisa diminta + param rusak 400",
    (await mob("profileStats", fTok, { userId: oId })).json.userId === fId
    && (await mob("profileStats", oTok, {})).json.summary.comments === 3
    && (await mob("profileStats", fTok, { utcOffsetMinutes: 999 })).status === 400);
  const myC = await mob("myComments", fTok, {});
  check("fase4 myComments total/stats/konteks + filter kind/source",
    myC.ok && myC.json.total === 4 && myC.json.stats.score === 13
    && myC.json.stats.reviews === 1 && myC.json.stats.repliesReceived === 2
    && myC.json.comments[0].context.seriesTitle === "Fase4 Manga"
    && (await mob("myComments", fTok, { kind: "review" })).json.total === 1
    && (await mob("myComments", fTok, { kind: "reply" })).json.total === 1
    && (await mob("myComments", fTok, { source: "chapters" })).json.total === 0
    && (await mob("myComments", fTok, { kind: "bogus" })).status === 400
    && !JSON.stringify(myC.json).includes("seri hidden")
    && !JSON.stringify(myC.json).includes("seri adult"));
  const myP = await mob("myPosts", fTok, {});
  check("fase4 myPosts ember web + thread/grup, DM/wall/grup invite absen",
    myP.ok && myP.json.totals.posts === 2 && myP.json.totals.threads === 1
    && myP.json.totals.groupPosts === 1 && myP.json.totals.reviews === 1
    && myP.json.threads[0].title === "Thread fase4"
    && myP.json.groupPosts[0].groupName === "Grup Fase4 Friends"
    && !JSON.stringify(myP.json).includes("dm sendiri")
    && !JSON.stringify(myP.json).includes("scanlator")
    && (await mob("myPosts", fTok, { sort: "bogus" })).status === 400);
  const saved = await mob("saved", fTok, {});
  check("fase4 saved semua ember + visibilitas ulang (adult/hidden/privat/DM orang)",
    saved.ok && saved.json.totals.threads === 2
    && saved.json.totals.groupPosts === 1
    && saved.json.totals.comments === 2
    && saved.json.totals.posts === 2
    && saved.json.totals.lists === 2
    && saved.json.totals.passages === 1
    && saved.json.passages[0].id === 9501
    && saved.json.threads.every((x: any) => x.savedByMe)
    && !JSON.stringify(saved.json).includes("Thread adult")
    && !JSON.stringify(saved.json).includes("hidden orang lain")
    && !JSON.stringify(saved.json).includes("privat orang lain")
    && !JSON.stringify(saved.json).includes("dm orang lain")
    && (await mob("saved", fTok, { sort: "top" })).json.threads[0].id === 9502);
  const liked = await mob("likedChapters", fTok, {});
  check("fase4 likedChapters hanya terbaca + urutan like + likeCount",
    liked.ok && liked.json.total === 2
    && liked.json.items[0].chapterId === 9502
    && liked.json.items[1].chapterId === 9501
    && liked.json.items[1].likeCount === 2
    && liked.json.items[1].series.title === "Fase4 Manga"
    && (await mob("likedChapters", fTok, { sort: "oldest" })).json.items[0].chapterId === 9501
    && (await mob("likedChapters", fTok, { sort: "bogus" })).status === 400);
  const profGuest = await mob("profile", "", { userId: oId });
  const actKinds = profGuest.json.activity.map((a: any) => a.kind);
  check("fase4 profile activity publik dari server (guest, tanpa DM/adult/email)",
    profGuest.ok && actKinds.includes("comment")
    && actKinds.includes("thread") && actKinds.includes("moment")
    && actKinds.includes("list")
    && !JSON.stringify(profGuest.json.activity).includes("dm orang lain")
    && !JSON.stringify(profGuest.json.activity).includes("adult orang lain")
    && !JSON.stringify(profGuest.json).includes("@example.com")
    && profGuest.json.activity[0].createdAt >= profGuest.json.activity[profGuest.json.activity.length - 1].createdAt);
  const profSelf = await mob("profile", fTok, { userId: fId, activityLimit: 50 });
  check("fase4 profile activity sendiri tanpa riwayat baca/bookmark privat",
    profSelf.json.activity.length > 0
    && profSelf.json.activity.every((a: any) => a.kind !== "read" && a.kind !== "bookmark")
    && profSelf.json.activity.some((a: any) => a.kind === "review"));
  check("fase4 op privat guest 401 semua",
    (await mob("profileStats")).status === 401
    && (await mob("myComments")).status === 401
    && (await mob("myPosts")).status === 401
    && (await mob("saved")).status === 401
    && (await mob("likedChapters")).status === 401);
}


// --- fase5 grup kelola + komunitas dalam ---
// Edit grup/post (leader/admin/owner), chat mute/search (pref web
// commMutedRooms), DM requests (pref dmAccepted, decline=block web),
// follower/following publik. Otorisasi/privasi tiap op baru.
{
  const mob = async (op: string, token = "", payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token, payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  const nowMs = Date.now();
  for (const name of ["f5lead", "f5mod", "f5mem", "f5out", "f5dm", "f5ban"])
    sqlite.exec(`INSERT INTO users (username,email,pass_hash,role,hue,exp,created_at)
      SELECT '${name}','${name}@example.com',pass_hash,'user',265,0,${nowMs} FROM users WHERE username='alice'`);
  const leadId = userId("f5lead"), modId = userId("f5mod"), memId = userId("f5mem");
  const outId = userId("f5out"), dmId = userId("f5dm"), banId = userId("f5ban");
  sqlite.exec(`UPDATE users SET banned=1 WHERE id=${banId}`);
  const leadTok = (await mob("login", "", { identifier: "f5lead", password: STRONG, deviceName: "fase5" })).json.token;
  const modTok = (await mob("login", "", { identifier: "f5mod", password: STRONG, deviceName: "fase5" })).json.token;
  const memTok = (await mob("login", "", { identifier: "f5mem", password: STRONG, deviceName: "fase5" })).json.token;
  const outTok = (await mob("login", "", { identifier: "f5out", password: STRONG, deviceName: "fase5" })).json.token;
  const ins = (sql: string, ...args: unknown[]) =>
    sqlite.query(sql).run(...(args as never[]));
  ins(`INSERT INTO groups_tbl (id,name,description,hue,members,type,tag,link,translates,owner_id,created_at) VALUES
    (9601,'Grup Fase5 Friends','desc awal',265,3,'Friends','awal','','',${leadId},${nowMs}),
    (9602,'Grup Fase5 Scan','desc scan',265,2,'Scanlator','scan','','',${leadId},${nowMs})`);
  ins(`INSERT INTO group_members (group_id,user_id,role,joined_at) VALUES
    (9601,${leadId},'Leader',${nowMs}),(9601,${modId},'Administrator',${nowMs}),
    (9601,${memId},'Member',${nowMs}),(9602,${leadId},'Leader',${nowMs}),
    (9602,${memId},'Uploader',${nowMs})`);
  const dmLeadOut = "dm:" + Math.min(leadId, outId) + ":" + Math.max(leadId, outId);
  const dmLeadDm = "dm:" + Math.min(leadId, dmId) + ":" + Math.max(leadId, dmId);
  const dmMemOut = "dm:" + Math.min(memId, outId) + ":" + Math.max(memId, outId);
  ins(`INSERT INTO posts (id,user_id,channel,body,hidden,likes,created_at) VALUES
    (9601,${leadId},'general','kucingfase5 dari lead',0,0,${nowMs}),
    (9602,${outId},'general','kucingfase5 dari out',0,0,${nowMs + 1}),
    (9603,${banId},'general','kucingfase5 dari banned',0,0,${nowMs + 2}),
    (9604,${outId},'general','kucingfase5 hidden out',1,0,${nowMs + 3}),
    (9605,${leadId},'general','kucingfase5 hidden lead',1,0,${nowMs + 4}),
    (9606,${outId},'${dmLeadOut}','kucingfase5 dm out ke lead',0,0,${nowMs + 5}),
    (9607,${dmId},'${dmLeadDm}','halo lead pertama',0,0,${nowMs + 6}),
    (9608,${dmId},'${dmLeadDm}','halo lead kedua',0,0,${nowMs + 7}),
    (9609,${memId},'group:9602','kucingfase5 chat scanlator',0,0,${nowMs + 8}),
    (9610,${memId},'group:9601','kucingfase5 chat friends',0,0,${nowMs + 9})`);
  ins(`INSERT INTO community_posts (id,user_id,category,title,body,adult,hidden,likes,created_at,updated_at) VALUES
    (9601,${leadId},'General','Thread fase5','isi awal',0,0,0,${nowMs},${nowMs}),
    (9602,${outId},'General','Thread out fase5','isi out',0,0,0,${nowMs},${nowMs})`);
  ins(`INSERT INTO group_posts (id,group_id,user_id,category,title,body,likes,created_at) VALUES
    (9601,9601,${memId},'Discussion','Post grup fase5','isi grup',0,${nowMs}),
    (9602,9602,${memId},'Discussion','Post scan fase5','isi scan',0,${nowMs})`);
  ins(`INSERT INTO user_follows (user_id,target_user_id,created_at) VALUES
    (${memId},${leadId},${nowMs}),(${outId},${leadId},${nowMs + 1}),
    (${banId},${leadId},${nowMs + 2}),(${leadId},${memId},${nowMs + 3}),
    (${leadId},${outId},${nowMs + 4}),(${dmId},${memId},${nowMs + 5})`);
  ins(`INSERT INTO blocked (user_id,name) VALUES (${memId},'f5out')`);
  const mact = (token: string, kind: string, payload: unknown) =>
    mob("act", token, { kind, payload });

  // groupUpdate: leader+administrator boleh, member/outsider tidak.
  const guLead = await mact(leadTok, "groupUpdate", { groupId: 9601,
    name: "Grup Fase5 Baru", description: "desc baru", tag: "baru",
    link: "https://example.com/grup", translates: "Manga A" });
  const guMod = await mact(modTok, "groupUpdate", { groupId: 9601, description: "desc mod" });
  check("fase5 groupUpdate leader/administrator ok, member/outsider/link/name invalid ditolak",
    guLead.ok && guLead.json.group.name === "Grup Fase5 Baru"
    && guLead.json.group.tag === "baru" && guLead.json.group.translates === "Manga A"
    && guMod.ok
    && !(await mact(memTok, "groupUpdate", { groupId: 9601, name: "Bajak" })).ok
    && !(await mact(outTok, "groupUpdate", { groupId: 9601, name: "Bajak" })).ok
    && !(await mact(leadTok, "groupUpdate", { groupId: 9601, link: "http://example.com" })).ok
    && !(await mact(leadTok, "groupUpdate", { groupId: 9601, name: "  " })).ok
    && (await mob("group", leadTok, { groupId: 9601 })).json.group.description === "desc mod");

  // communityPostEdit: owner/admin, validasi create, sanitasi HTML.
  const ce = await mact(leadTok, "communityPostEdit", { id: 9601,
    title: "Thread fase5 edit", category: "Theories",
    tags: ["#Kucing", "kucing", "Teori"],
    body: "<p>isi <b>baru</b></p><script>alert(1)</script>" });
  check("fase5 communityPostEdit owner/admin ok, orang lain/judul/body invalid ditolak",
    ce.ok && ce.json.post.title === "Thread fase5 edit"
    && ce.json.post.category === "Theories"
    && ce.json.post.tags.join(",") === "Kucing,Teori"
    && !ce.json.post.body.includes("script")
    && !(await mact(memTok, "communityPostEdit", { id: 9601, title: "Bajak thread" })).ok
    && !(await mact(leadTok, "communityPostEdit", { id: 9601, title: "ab" })).ok
    && !(await mact(leadTok, "communityPostEdit", { id: 9601, body: "" })).ok
    && (await act(adminTok, "communityPostEdit", { id: 9602, title: "Thread out diedit admin", category: "Bogus" })).ok);

  // groupPostEdit: author + manager grup, outsider tidak.
  const ge = await mact(memTok, "groupPostEdit", { id: 9601,
    title: "Post grup fase5 edit", body: "isi grup baru", category: "Question", tag: "tanya" });
  check("fase5 groupPostEdit author/manager ok, outsider ditolak, kategori bogus fallback",
    ge.ok && ge.json.post.category === "Question" && ge.json.post.tag === "tanya"
    && (await mact(modTok, "groupPostEdit", { id: 9601, category: "Bogus" })).json.post.category === "Discussion"
    && !(await mact(outTok, "groupPostEdit", { id: 9601, title: "Bajak" })).ok
    && !(await mact(outTok, "groupPostEdit", { id: 9602, title: "Bajak scan" })).ok
    && (await mact(leadTok, "groupPostEdit", { id: 9602, title: "Post scan diedit lead" })).ok
    && !(await mact(memTok, "groupPostEdit", { id: 9601, title: "" })).ok);

  // chatMute: pref web commMutedRooms, channel divalidasi.
  const mute1 = await mact(leadTok, "chatMute", { channel: "general", muted: true });
  await mact(leadTok, "chatMute", { channel: "group:9602", muted: true });
  await mact(leadTok, "chatMute", { channel: dmLeadDm, muted: true });
  const extrasLead = await mob("extras", leadTok);
  check("fase5 chatMute persisten pref web + extras mutedChannels, channel invalid ditolak",
    mute1.ok && mute1.json.muted === true
    && extrasLead.json.mutedChannels.includes("general")
    && extrasLead.json.mutedChannels.includes("group:9602")
    && extrasLead.json.mutedChannels.includes(dmLeadDm)
    && String(extrasLead.json.prefs.commMutedRooms).includes("general")
    && !(await mact(leadTok, "chatMute", { channel: "wall:f5lead", muted: true })).ok
    && !(await mact(leadTok, "chatMute", { channel: "bogus", muted: true })).ok
    && !(await mact(leadTok, "chatMute", { channel: dmMemOut, muted: true })).ok
    && !(await mact(outTok, "chatMute", { channel: "group:9602", muted: true })).ok
    && (await mact(leadTok, "chatMute", { channel: "general", muted: false })).json.mutedChannels.includes("general") === false);

  // chatSearch room publik: hidden/banned/block tersaring, guest ok.
  const csLead = await mob("chatSearch", leadTok, { channel: "general", q: "kucingfase5" });
  const csMem = await mob("chatSearch", memTok, { channel: "general", q: "kucingfase5" });
  const csGuest = await mob("chatSearch", "", { channel: "general", q: "kucingfase5" });
  const csPage = await mob("chatSearch", leadTok, { channel: "general", q: "kucingfase5", limit: 1 });
  const csPage2 = await mob("chatSearch", leadTok, { channel: "general", q: "kucingfase5", limit: 1, cursor: csPage.json.nextCursor });
  check("fase5 chatSearch publik hidden/banned/block + guest + cursor",
    csLead.ok && csLead.json.total === 3
    && csMem.json.total === 1 && csGuest.json.total === 2
    && !JSON.stringify(csLead.json).includes("dari banned")
    && !JSON.stringify(csLead.json).includes("hidden out")
    && csLead.json.items[0].author.username === "f5lead"
    && "pinned" in csLead.json.items[0] && "reactions" in csLead.json.items[0]
    && csPage.json.items.length === 1 && !!csPage.json.nextCursor
    && csPage2.json.items[0].id !== csPage.json.items[0].id
    && (await mob("chatSearch", leadTok, { channel: "general", cursor: "@@@" })).status === 400
    && (await mob("chatSearch", leadTok, { channel: "bogus", q: "x" })).status === 400);

  // chatSearch DM/grup: otorisasi persis baca chat.
  check("fase5 chatSearch DM peserta saja + grup invite member saja + friends publik",
    (await mob("chatSearch", leadTok, { channel: dmLeadOut, q: "kucingfase5" })).json.total === 1
    && (await mob("chatSearch", memTok, { channel: dmLeadOut, q: "kucingfase5" })).status === 403
    && (await mob("chatSearch", "", { channel: dmLeadOut, q: "kucingfase5" })).status === 401
    && (await mob("chatSearch", memTok, { channel: "group:9602", q: "kucingfase5" })).json.total === 1
    && (await mob("chatSearch", outTok, { channel: "group:9602", q: "kucingfase5" })).status === 403
    && (await mob("chatSearch", "", { channel: "group:9602", q: "kucingfase5" })).status === 403
    && (await mob("chatSearch", "", { channel: "group:9601", q: "kucingfase5" })).json.total === 1);

  // Pin/reaksi penuh: otorisasi web tidak dilonggarkan, payload ikut.
  const pinBad = await mob("postPin", memTok, { postId: 9601 });
  const pinOk = await mob("postPin", "", {});
  const reactOk = await mob("postReact", memTok, { postId: 9601, emoji: "🔥" });
  const reactBad = await mob("postReact", memTok, { postId: 9601, emoji: "💣" });
  await act(adminTok, "postPin", { id: 9601 });
  const csPin = await mob("chatSearch", leadTok, { channel: "general", q: "dari lead" });
  check("fase5 postPin admin saja + postReact emoji penuh di payload search",
    !pinBad.ok && pinOk.status === 401 && reactOk.ok && !reactBad.ok
    && csPin.json.items[0].pinned === true
    && csPin.json.items[0].reactions["🔥"].includes(memId));

  // profileFollows: publik, banned/block tersaring, followingByMe.
  const folGuest = await mob("profileFollows", "", { userId: leadId, kind: "followers" });
  const folLead = await mob("profileFollows", leadTok, { userId: leadId, kind: "followers" });
  const folMem = await mob("profileFollows", memTok, { userId: leadId, kind: "followers" });
  const folBlocked = await mob("profileFollows", outTok, { userId: memId, kind: "followers" });
  const followingGuest = await mob("profileFollows", "", { userId: leadId, kind: "following" });
  check("fase5 profileFollows guest/banned/block/followingByMe/kind+target invalid",
    folGuest.ok && folGuest.json.total === 2
    && folGuest.json.items.every((x: any) => x.followingByMe === false
      && "verified" in x && Array.isArray(x.badges) && !("email" in x))
    && folLead.json.items.every((x: any) => x.followingByMe === true)
    && folMem.json.total === 1 && folMem.json.items[0].username === "f5mem"
    && folBlocked.json.total === 0 && folBlocked.json.items.length === 0
    && followingGuest.json.total === 2
    && (await mob("profileFollows", "", { userId: leadId, kind: "bogus" })).status === 400
    && (await mob("profileFollows", "", { userId: 424242, kind: "followers" })).status === 404);

  // DM requests: extras turunan dmAccepted, accept persisten,
  // decline = block web (follow putus, request hilang).
  const reqNames = extrasLead.json.dmRequests.map((x: any) => x.username);
  const reqDm = extrasLead.json.dmRequests.find((x: any) => x.username === "f5dm");
  const acceptDm = await mact(leadTok, "dmRequestRespond", { userId: dmId, accept: true });
  const extrasAfterAccept = await mob("extras", leadTok);
  const declineOut = await mact(leadTok, "dmRequestRespond", { userId: outId, accept: false });
  const extrasAfterDecline = await mob("extras", leadTok);
  check("fase5 dmRequests extras + accept dmAccepted + decline block web",
    reqNames.includes("f5dm") && reqNames.includes("f5out")
    && reqDm.messageCount === 2 && reqDm.preview === "halo lead kedua"
    && reqDm.channel === dmLeadDm
    && acceptDm.ok && acceptDm.json.accepted === true
    && !extrasAfterAccept.json.dmRequests.some((x: any) => x.username === "f5dm")
    && !(await mact(leadTok, "dmRequestRespond", { userId: dmId, accept: true })).ok
    && !(await mact(leadTok, "dmRequestRespond", { userId: memId, accept: true })).ok
    && declineOut.ok && declineOut.json.blocked === true
    && extrasAfterDecline.json.dmRequests.length === 0
    && extrasAfterDecline.json.blocked.includes("f5out")
    && (await mob("profileFollows", "", { userId: leadId, kind: "followers" })).json.total === 1);
}


// --- fase6 akun: recovery, standing, device, push test ---
// resetPassword/verifyEmail redeem token link di app (semantik web),
// verifyResend, accountStanding (tanpa warning karangan), revoke
// device lain, pushTest/status jujur tanpa Firebase.
{
  const mob = async (op: string, token = "", payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token, payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  const sha = async (v: string) => [...new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)))]
    .map((x) => x.toString(16).padStart(2, "0")).join("");
  const pref = (uid: number, k: string) => (sqlite.query(
    "SELECT value FROM prefs WHERE user_id=? AND key=?").get(uid, k) as any)?.value || "";
  const setPref = (uid: number, k: string, v: string) => {
    sqlite.query("DELETE FROM prefs WHERE user_id=? AND key=?").run(uid, k);
    if (v) sqlite.query("INSERT INTO prefs (user_id,key,value) VALUES (?,?,?)").run(uid, k, v);
  };
  const setSetting = (k: string, v: string) => sqlite.query(
    "INSERT INTO site_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(k, v);
  const delSetting = (k: string) =>
    sqlite.query("DELETE FROM site_settings WHERE key=?").run(k);
  const nowMs = Date.now();
  for (const name of ["f6reset", "f6ban", "f6ver"])
    sqlite.exec(`INSERT INTO users (username,email,pass_hash,role,hue,exp,created_at)
      SELECT '${name}','${name}@example.com',pass_hash,'user',265,0,${nowMs} FROM users WHERE username='alice'`);
  const resetId = userId("f6reset"), banId6 = userId("f6ban"), verId = userId("f6ver");
  sqlite.exec(`UPDATE users SET banned=1 WHERE id=${banId6}`);

  // resetPassword: token salah/lemah tidak membakar token asli;
  // sukses menerbitkan smt_ baru + mencabut semua kredensial lama.
  const oldDev = await mob("login", "", { identifier: "f6reset", password: STRONG, deviceName: "HP lama" });
  sqlite.query("INSERT INTO sessions (token,user_id,created_at) VALUES (?,?,?)")
    .run("f6-web-session", resetId, nowMs);
  setPref(resetId, "apiKeyHash", "deadbeef");
  setPref(resetId, "pushTokens", JSON.stringify([{ token: "f6-push-token-0123456789", platform: "android", updatedAt: nowMs }]));
  const rToken = "f6-reset-token-0123456789abcdef012345";
  setPref(resetId, "resetTokenHash", await sha(rToken));
  setPref(resetId, "resetTokenExp", String(nowMs + 3600000));
  setPref(resetId, "passwordPreVerify", "1");
  const weakTry = await mob("resetPassword", "", { token: rToken, password: "weak", confirmPassword: "weak" });
  const badTry = await mob("resetPassword", "", { token: "f6-reset-token-salah-0123456789abcde", password: "Newpass-789", confirmPassword: "Newpass-789" });
  const resetDone = await mob("resetPassword", "", { token: rToken, password: "Newpass-789", confirmPassword: "Newpass-789", deviceName: "HP baru" });
  check("fase6 resetPassword redeem: tanpa auto-login, kredensial lama+push+api mati, token sekali pakai",
    !weakTry.ok && !badTry.ok && resetDone.ok
    && !resetDone.json.token && resetDone.json.username === "f6reset"
    && (await mob("me", oldDev.json.token)).status === 401
    && !sqlite.query("SELECT token FROM sessions WHERE token='f6-web-session'").get()
    && !pref(resetId, "apiKeyHash") && !pref(resetId, "pushTokens")
    && !pref(resetId, "passwordPreVerify") && !pref(resetId, "resetTokenHash")
    && !(await mob("resetPassword", "", { token: rToken, password: "Newpass-789", confirmPassword: "Newpass-789" })).ok
    && !(await mob("login", "", { identifier: "f6reset", password: STRONG })).ok
    && (await mob("login", "", { identifier: "f6reset", password: "Newpass-789" })).ok);

  // resetPassword kedaluwarsa/banned: pesan generik yang sama.
  const expToken = "f6-reset-expired-0123456789abcdef0123";
  setPref(verId, "resetTokenHash", await sha(expToken));
  setPref(verId, "resetTokenExp", String(nowMs - 1000));
  const banToken = "f6-reset-banned-0123456789abcdef01234";
  setPref(banId6, "resetTokenHash", await sha(banToken));
  setPref(banId6, "resetTokenExp", String(nowMs + 3600000));
  const expTry = await mob("resetPassword", "", { token: expToken, password: "Newpass-789", confirmPassword: "Newpass-789" });
  const banTry = await mob("resetPassword", "", { token: banToken, password: "Newpass-789", confirmPassword: "Newpass-789" });
  check("fase6 resetPassword expired/banned generik + token dibakar",
    !expTry.ok && !banTry.ok && expTry.message === banTry.message
    && !pref(verId, "resetTokenHash") && !pref(banId6, "resetTokenHash"));

  // verifyEmail redeem + verifyResend jujur (email mati, lalu mock Brevo).
  const verTok = (await mob("login", "", { identifier: "f6ver", password: STRONG, deviceName: "HP ver" })).json.token;
  const resendOff = await mob("verifyResend", verTok);
  check("fase6 verifyResend guest 401 + email belum terhubung jujur",
    (await mob("verifyResend", "")).status === 401
    && !resendOff.ok && resendOff.json.sent === false
    && resendOff.json.emailVerified === false
    && resendOff.json.emailConfigured === false);
  const sentMail: any[] = [];
  const realFetch6 = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    sentMail.push({ url: String(url), body: String(init?.body || "") });
    return new Response("{}", { status: 201 });
  }) as any;
  try {
    setSetting("emailProvider", "brevo"); setSetting("emailApiKey", "test-key");
    setSetting("emailSenderEmail", "noreply@example.com");
    setSetting("emailVerificationRequired", "1");
    const standingRestricted = await mob("accountStanding", verTok);
    const resend = await mob("verifyResend", verTok);
    check("fase6 accountStanding restricted email-unverified + verifyResend terkirim tanpa token bocor",
      standingRestricted.ok && standingRestricted.json.status === "restricted"
      && standingRestricted.json.banned === false
      && standingRestricted.json.warnings.length === 0
      && standingRestricted.json.restrictions[0].code === "email-unverified"
      && resend.ok && resend.json.sent === true
      && sentMail.length === 1 && sentMail[0].body.includes("/verify-email?token=")
      && !JSON.stringify(resend.json).includes("token="));
    const vToken = "f6-verify-token-0123456789abcdef01234";
    setPref(verId, "verifyTokenHash", await sha(vToken));
    setPref(verId, "verifyTokenExp", String(Date.now() + 3600000));
    const expBefore = (sqlite.query("SELECT exp FROM users WHERE id=?").get(verId) as any).exp;
    const vDone = await mob("verifyEmail", "", { token: vToken });
    const expAfter = (sqlite.query("SELECT exp FROM users WHERE id=?").get(verId) as any).exp;
    const resendAgain = await mob("verifyResend", verTok);
    const standingGood = await mob("accountStanding", verTok);
    check("fase6 verifyEmail redeem sekali pakai + preVerify + EXP + standing good + resend sudah-verified no-op",
      vDone.ok && vDone.json.emailVerified === true && vDone.json.alreadyVerified === false
      && pref(verId, "emailVerified") === "1" && pref(verId, "passwordPreVerify") === "1"
      && expAfter === expBefore + 20
      && !(await mob("verifyEmail", "", { token: vToken })).ok
      && resendAgain.ok && resendAgain.json.sent === false
      && resendAgain.json.emailVerified === true && sentMail.length === 1
      && standingGood.json.status === "good"
      && standingGood.json.restrictions.length === 0
      && standingGood.json.devices >= 1
      && !JSON.stringify(standingGood.json).includes("hash"));
  } finally {
    globalThis.fetch = realFetch6;
    for (const k of ["emailProvider", "emailApiKey", "emailSenderEmail", "emailVerificationRequired"])
      delSetting(k);
  }
  check("fase6 accountStanding guest 401",
    (await mob("accountStanding", "")).status === 401);

  // devices tanpa hash + revokeOtherDevices: current hidup, lain mati;
  // dari sesi web semua device mobile mati.
  const devA = await mob("login", "", { identifier: "f6ver", password: STRONG, deviceName: "HP A" });
  const devB = await mob("login", "", { identifier: "f6ver", password: STRONG, deviceName: "HP B" });
  const devList = await mob("devices", devA.json.token);
  const revokeOthers = await mob("revokeOtherDevices", devA.json.token);
  check("fase6 devices tanpa hash/token + revokeOtherDevices current hidup lain mati",
    devList.ok && devList.json.devices.length >= 3
    && !JSON.stringify(devList.json).includes("hash")
    && devList.json.devices.some((d: any) => d.current)
    && revokeOthers.ok && revokeOthers.json.revoked >= 2
    && revokeOthers.json.devices.length === 1
    && (await mob("me", devA.json.token)).ok
    && (await mob("me", devB.json.token)).status === 401
    && (await mob("revokeOtherDevices", "")).status === 401);
  sqlite.query("INSERT INTO sessions (token,user_id,created_at) VALUES (?,?,?)")
    .run("f6-web-session-2", verId, Date.now());
  const revokeFromWeb = await mob("revokeOtherDevices", "f6-web-session-2");
  check("fase6 revokeOtherDevices dari sesi web mencabut semua device mobile",
    revokeFromWeb.ok && revokeFromWeb.json.revoked === 1
    && revokeFromWeb.json.devices.length === 0
    && (await mob("me", devA.json.token)).status === 401);

  // Push: status tanpa token, test jujur belum terhubung, lalu
  // terhubung-tapi-gagal-kirim (mock OAuth gagal) tanpa Firebase asli.
  const devC = await mob("login", "", { identifier: "f6ver", password: STRONG, deviceName: "HP C" });
  const pushTok6 = "f6-push-token-abcdef0123456789:APA91b";
  await mob("pushRegister", devC.json.token, { pushToken: pushTok6, platform: "android" });
  const status6 = await mob("pushStatus", devC.json.token);
  const testOff = await mob("pushTest", devC.json.token);
  check("fase6 pushStatus platforms/lastRegisteredAt tanpa token + pushTest belum terhubung jujur",
    status6.ok && status6.json.pushEnabled === false && status6.json.devices === 1
    && status6.json.platforms.android === 1 && !!status6.json.lastRegisteredAt
    && !JSON.stringify(status6.json).includes(pushTok6)
    && !testOff.ok && testOff.json.pushEnabled === false
    && testOff.json.sent === 0
    && (await mob("pushTest", "")).status === 401);
  globalThis.fetch = (async () => new Response("{}", { status: 500 })) as any;
  try {
    setSetting("pushEnabled", "1"); setSetting("fcmProjectId", "f6-test-project");
    setSetting("fcmServiceAccount", JSON.stringify({
      client_email: "f6@f6-test-project.iam.gserviceaccount.com",
      private_key: "-----BEGIN PRIVATE KEY-----\ninvalid\n-----END PRIVATE KEY-----\n",
      project_id: "f6-test-project" }));
    const testFail = await mob("pushTest", devC.json.token);
    check("fase6 pushTest terhubung tapi kirim gagal = 502 sent 0 failed 1",
      !testFail.ok && testFail.status === 502
      && testFail.json.pushEnabled === true
      && testFail.json.sent === 0 && testFail.json.failed === 1);
  } finally {
    globalThis.fetch = realFetch6;
    for (const k of ["pushEnabled", "fcmProjectId", "fcmServiceAccount"]) delSetting(k);
  }
}


// --- sisa fitur: iklan reader app, admin app, kandidat, hapus kuat,
//     resetInfo + appAuth mobile PKCE (push dikecualikan) ---
{
  const mob = async (op: string, token = "", payload: unknown = {}) => {
    const r = await call("mobileApi", { op, token, payload: JSON.stringify(payload) });
    return { ...r, json: r.data ? JSON.parse(r.data) : null };
  };
  const sha = async (v: string) => [...new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)))]
    .map((x) => x.toString(16).padStart(2, "0")).join("");
  const nowMs = Date.now();
  const mkSeries = (id: number, title: string) => sqlite.exec(
    `INSERT INTO series (id,title,type,status,genres,tags,synopsis,author,artist,year,hue,adult,approved,group_id,created_at,updated_at)
     VALUES (${id},'${title}','Manga','Ongoing','Action','','Sinopsis','Penulis','',2026,265,0,1,1,${nowMs},${nowMs})`);
  const seriesExists = (id: number) =>
    !!sqlite.query("SELECT id FROM series WHERE id=?").get(id);
  mkSeries(9950, "Sisa Ads Seri");
  sqlite.exec(`INSERT INTO chapters (id,series_id,number,title,pages,content,status,created_at)
    VALUES (9950,9950,1,'Bab Iklan',6,'','published',${nowMs})`);
  const mAlice = (await mob("login", "", { identifier: "alice", password: STRONG, deviceName: "Sisa Alice" })).json.token;
  const mAdmin = (await mob("login", "", { identifier: "admin1", password: STRONG, deviceName: "Sisa Admin" })).json.token;
  const mBob = (await mob("login", "", { identifier: "bob", password: STRONG, deviceName: "Sisa Bob" })).json.token;
  const mCarol = (await mob("login", "", { identifier: "carol", password: STRONG, deviceName: "Sisa Carol" })).json.token;

  // Iklan reader: guest/free dapat payload, Premium/admin null total.
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { adsEnabled: true, adsReaderEnabled: true,
      adMode: "text", adText: "Iklan sisa", adLink: "https://example.com/sisa",
      adReaderCloseSeconds: 7, adReaderEveryPages: 3, adReaderEveryParagraphs: 4 } }) });
  const guestCh = await mob("chapter", "", { chapterId: 9950 });
  const freeCh = await mob("chapter", mCarol, { chapterId: 9950 });
  const premCh = await mob("chapter", mBob, { chapterId: 9950 });
  const adminCh = await mob("chapter", mAdmin, { chapterId: 9950 });
  check("sisa ads chapter guest/free dapat iklan + countdown/every",
    guestCh.json.chapter.ads?.text === "Iklan sisa"
    && guestCh.json.chapter.ads.closeSeconds === 7
    && guestCh.json.chapter.ads.everyPages === 3
    && guestCh.json.chapter.ads.everyParagraphs === 4
    && freeCh.json.chapter.ads?.text === "Iklan sisa");
  check("sisa ads Premium/admin ads null + snippet tidak di payload",
    premCh.json.chapter.ads === null && adminCh.json.chapter.ads === null
    && !JSON.stringify(premCh.json).includes("Iklan sisa")
    && !JSON.stringify(adminCh.json).includes("Iklan sisa"));
  const jsTag = '<script async src="https://ads.example.com/sisa.js"></script>';
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { adMode: "js", adJsEnabled: true, adJsCode: jsTag } }) });
  const guestJs = await mob("chapter", "", { chapterId: 9950 });
  const premJs = await mob("chapter", mBob, { chapterId: 9950 });
  check("sisa ads mode js opt-in hanya guest/free, Premium bersih",
    guestJs.json.chapter.ads?.mode === "js" && guestJs.json.chapter.ads.jsEnabled === true
    && guestJs.json.chapter.ads.jsCode === jsTag && premJs.json.chapter.ads === null
    && !JSON.stringify(premJs.json).includes("sisa.js"));
  await call("admin", { token: adminTok, kind: "saveSettings",
    payload: JSON.stringify({ patch: { adsEnabled: false, adMode: "text",
      adJsEnabled: false, adJsCode: "", adText: "", adLink: "" } }) });
  check("sisa ads mati -> chapter ads null",
    (await mob("chapter", "", { chapterId: 9950 })).json.chapter.ads === null);

  // Admin app: guest 401, non-admin 403, ringkasan tanpa secret/email.
  check("sisa admin guest 401 + non-admin 403 semua op",
    (await mob("adminSummary", "")).status === 401
    && (await mob("adminSummary", mAlice)).status === 403
    && (await mob("adminReports", mAlice)).status === 403
    && (await mob("adminReportAction", mAlice, { id: 1, action: "resolve" })).status === 403);
  const summary = await mob("adminSummary", mAdmin);
  check("sisa admin summary hitungan+flags tanpa secret/email/settings",
    summary.ok && typeof summary.json.stats.users === "number"
    && typeof summary.json.stats.openReports === "number"
    && typeof summary.json.flags.emailConfigured === "boolean"
    && !/brevoApiKey|resendApiKey|passHash|@example\.com|"settings"/.test(JSON.stringify(summary.json)));

  // Pengaturan situs app: non-admin 403, tanpa secret, secret di
  // patch diabaikan whitelist, simpan non-secret bekerja.
  check("admin settings non-admin 403 + tanpa secret",
    (await mob("adminSettings", mAlice)).status === 403
    && (await mob("adminSaveSettings", mAlice,
      { patch: { tagline: "x" } })).status === 403
    && !/emailApiKey|turnstileSecretKey|googleClientSecret|fcmServiceAccount|storageS3SecretKey/
      .test(JSON.stringify((await mob("adminSettings", mAdmin)).json)));
  const savedSettings = await mob("adminSaveSettings", mAdmin,
    { patch: { tagline: "Tagline dari app", emailApiKey: "JANGAN" } });
  check("admin settings simpan tagline, secret patch diabaikan",
    savedSettings.ok
    && savedSettings.json.settings.tagline === "Tagline dari app"
    && !JSON.stringify(savedSettings.json).includes("JANGAN"));
  // Continue 100% hilang dari home; chapter upload sendiri tetap
  // masuk chapter_reads (tab Read + streak jalan).
  const adminId = (sqlite.query(
    "SELECT id FROM users WHERE username='admin1'").get() as any).id;
  sqlite.query("UPDATE chapters SET uploader_id=? WHERE id=9950")
    .run(adminId);
  await mob("progressSet", mAdmin,
    { seriesId: 9950, chapterId: 9950, progress: 100 });
  const homeAfter = await mob("home", mAdmin);
  const statsAfter = await mob("profileStats", mAdmin, {});
  check("continue 100% hilang + chapter sendiri read/streak",
    !homeAfter.json.continueReading.some(
      (x: any) => x.chapterId === 9950)
    && !!(sqlite.query(
      "SELECT id FROM chapter_reads WHERE user_id=? AND chapter_id=9950")
      .get(adminId))
    && statsAfter.json.streak.todayRead === true
    && statsAfter.json.streak.current >= 1);

  // Report queue app: preview judul seri, resolve, unhide komentar.
  const repSeries = await act(carolTok, "report",
    { targetType: "series", targetId: 9950, reason: "sisa tes" });
  const openReports = await mob("adminReports", mAdmin, { status: "open" });
  const repRow = openReports.json.reports.find((r: any) =>
    r.targetType === "series" && r.targetId === 9950);
  check("sisa adminReports open preview judul + reporter",
    repSeries.ok && repRow?.preview === "Sisa Ads Seri"
    && repRow.reporterProfileName === "carol" && repRow.targetHidden === false);
  const auditBefore = (sqlite.query(
    "SELECT COUNT(*) n FROM audit_log").get() as any).n;
  check("sisa adminReportAction resolve + audit log bertambah",
    (await mob("adminReportAction", mAdmin,
      { id: repRow.id, action: "resolve" })).ok
    && (sqlite.query("SELECT status FROM reports WHERE id=?")
      .get(repRow.id) as any).status === "resolved"
    && (sqlite.query("SELECT COUNT(*) n FROM audit_log")
      .get() as any).n > auditBefore);
  const cmt = await act(aliceTok, "comment",
    { chapterId: 9950, body: "komentar sisa unhide" });
  const cmtId = (sqlite.query(
    "SELECT id FROM comments WHERE body='komentar sisa unhide'")
    .get() as any).id;
  await act(bobTok, "report",
    { targetType: "comment", targetId: cmtId, reason: "sisa unhide" });
  // Auto-hide sesudah report (report target tak terlihat ditolak).
  sqlite.query("UPDATE comments SET hidden=1 WHERE id=?").run(cmtId);
  const cmtRep = (await mob("adminReports", mAdmin, { status: "open" }))
    .json.reports.find((r: any) =>
      r.targetType === "comment" && r.targetId === cmtId);
  check("sisa adminReports targetHidden + unhide bekerja",
    cmt.ok && cmtRep?.targetHidden === true
    && (await mob("adminReportAction", mAdmin,
      { id: cmtRep.id, action: "unhide" })).ok
    && (sqlite.query("SELECT hidden FROM comments WHERE id=?")
      .get(cmtId) as any).hidden === 0);
  check("sisa adminReportAction aksi di luar allowlist ditolak",
    !(await mob("adminReportAction", mAdmin,
      { id: cmtRep.id, action: "saveSettings" })).ok);

  // Kandidat eksternal: guest 401, non-uploader 403 tanpa jaringan,
  // cover URL host jahat ditolak eksplisit, allowlist persis.
  const mMobreg = (await mob("login", "", { identifier: "mobreg", password: STRONG, deviceName: "Sisa Mobreg" })).json.token;
  check("sisa kandidat guest 401 + non-uploader 403",
    (await mob("uploadSearchCandidates", "", { query: "Naruto" })).status === 401
    && (await mob("uploadSearchCandidates", mMobreg, { query: "Naruto" })).status === 403);
  const badCover = await mob("uploadCreateSeries", mAlice, {
    title: "Sisa Cover Jahat", type: "Manga", status: "Ongoing",
    genres: "Action", groupId: 1,
    candidateCoverUrl: "https://evil.example/cover.png" });
  check("sisa cover URL host di luar allowlist ditolak + seri tidak dibuat",
    badCover.status === 400 && /host/i.test(badCover.message)
    && !sqlite.query("SELECT id FROM series WHERE title='Sisa Cover Jahat'").get());
  check("sisa allowedCandidateCoverUrl persis https+host katalog",
    !!allowedCandidateCoverUrl("https://uploads.mangadex.org/covers/x.jpg")
    && !allowedCandidateCoverUrl("http://uploads.mangadex.org/covers/x.jpg")
    && !allowedCandidateCoverUrl("https://uploads.mangadex.org.evil.example/x.jpg")
    && !allowedCandidateCoverUrl("https://user:pass@uploads.mangadex.org/x.jpg")
    && !allowedCandidateCoverUrl("https://127.0.0.1/x.jpg"));

  // Hapus seri konfirmasi kuat: app, admin seriesDelete, report series.
  mkSeries(9952, "Sisa Hapus App");
  check("sisa uploadDeleteSeries judul salah ditolak, seri utuh",
    !(await mob("uploadDeleteSeries", mAlice,
      { id: 9952, confirmTitle: "Salah", password: STRONG })).ok
    && seriesExists(9952));
  check("sisa uploadDeleteSeries password salah ditolak, seri utuh",
    !(await mob("uploadDeleteSeries", mAlice,
      { id: 9952, confirmTitle: "Sisa Hapus App", password: "salah-123" })).ok
    && seriesExists(9952));
  check("sisa uploadDeleteSeries judul+password benar berhasil",
    (await mob("uploadDeleteSeries", mAlice,
      { id: 9952, confirmTitle: "Sisa Hapus App", password: STRONG })).ok
    && !seriesExists(9952));
  mkSeries(9953, "Sisa Hapus Admin");
  check("sisa admin seriesDelete tanpa konfirmasi kuat ditolak",
    !(await call("admin", { token: adminTok, kind: "seriesDelete",
      payload: JSON.stringify({ id: 9953 }) })).ok && seriesExists(9953));
  check("sisa admin seriesDelete konfirmasi kuat berhasil",
    (await call("admin", { token: adminTok, kind: "seriesDelete",
      payload: JSON.stringify({ id: 9953, confirmTitle: "Sisa Hapus Admin",
        password: STRONG }) })).ok && !seriesExists(9953));
  mkSeries(9954, "Sisa Hapus Report");
  await act(carolTok, "report",
    { targetType: "series", targetId: 9954, reason: "sisa hapus" });
  const delRep = (await mob("adminReports", mAdmin, { status: "open" }))
    .json.reports.find((r: any) =>
      r.targetType === "series" && r.targetId === 9954);
  check("sisa report deleteContent seri tanpa konfirmasi kuat ditolak",
    !(await mob("adminReportAction", mAdmin,
      { id: delRep.id, action: "deleteContent" })).ok
    && seriesExists(9954));
  check("sisa report deleteContent seri konfirmasi kuat berhasil",
    (await mob("adminReportAction", mAdmin,
      { id: delRep.id, action: "deleteContent",
        confirmTitle: "Sisa Hapus Report", password: STRONG })).ok
    && !seriesExists(9954));

  // resetInfo mobile: username+email tersamar, token tidak dibakar,
  // reset sesudahnya tanpa auto-login (tanpa token di respons).
  const verId2 = userId("f6ver");
  const infoToken = "sisa-reset-token-0123456789abcdef0123";
  sqlite.query("DELETE FROM prefs WHERE user_id=? AND key IN ('resetTokenHash','resetTokenExp')").run(verId2);
  sqlite.query("INSERT INTO prefs (user_id,key,value) VALUES (?,'resetTokenHash',?),(?,'resetTokenExp',?)")
    .run(verId2, await sha(infoToken), verId2, String(nowMs + 3600000));
  const rInfo = await mob("resetInfo", "", { token: infoToken });
  check("sisa resetInfo username+email tersamar, token utuh",
    rInfo.ok && rInfo.json.username === "f6ver"
    && rInfo.json.emailMasked.includes("*")
    && !rInfo.json.emailMasked.startsWith("f6ver@")
    && !!sqlite.query("SELECT value FROM prefs WHERE user_id=? AND key='resetTokenHash'").get(verId2));
  const rDone = await mob("resetPassword", "",
    { token: infoToken, password: "Newpass-789", confirmPassword: "Newpass-789" });
  check("sisa reset sesudah resetInfo berhasil tanpa auto-login",
    rDone.ok && !rDone.json.token && rDone.json.username === "f6ver");

  // appAuth mobile PKCE: verifier salah membakar kode, benar -> smt_.
  const aState = "sisa-appauth-state-0123456789ab";
  const aVerifier = "sisa-appauth-verifier-0123456789abcdef";
  const aChallenge = await sha(aVerifier);
  const issuedA = await call("appAuthCode",
    { token: aliceTok, state: aState, challenge: aChallenge });
  check("sisa appAuthExchange mobile verifier salah ditolak + kode hangus",
    issuedA.ok
    && !(await mob("appAuthExchange", "",
      { code: issuedA.data, state: aState, verifier: "verifier-salah-0123456789abcdef" })).ok
    && !(await mob("appAuthExchange", "",
      { code: issuedA.data, state: aState, verifier: aVerifier })).ok);
  const issuedB = await call("appAuthCode",
    { token: aliceTok, state: aState, challenge: aChallenge });
  const exchangedB = await mob("appAuthExchange", "",
    { code: issuedB.data, state: aState, verifier: aVerifier,
      deviceName: "Sisa appAuth" });
  check("sisa appAuthExchange mobile verifier benar -> smt_ + user",
    exchangedB.ok && exchangedB.json.token.startsWith("smt_")
    && exchangedB.json.user.username === "alice"
    && (await mob("me", exchangedB.json.token)).json.user.username === "alice");
}

// --- auth rate limiter (last: locks bob's login) ---
for (let i = 0; i < 10; i++)
  await login("bob", "Wrong-password-1");
const locked = await call("auth", { mode: "login", username: "bob", email: "", password: STRONG, code: "" });
check("login rate limited after 10 failures", !locked.ok && /Too many/.test(locked.message));

// --- real server: installer dbPath, headers, traversal ---
// --- batch keamanan B-E (audit #9/#17/#22/#23/#25/#31-35/#37-53/#56-62) ---
{
  // #22 PKCE appAuth: kode terikat verifier app, interceptor deep link
  // yang hanya dapat code+state tidak bisa menukar.
  const state = "pkce-state-0123456789abcdef";
  const verifier = "pkce-verifier-0123456789abcdef0123456789";
  const digest = await crypto.subtle.digest("SHA-256",
    new TextEncoder().encode(verifier));
  const challenge = [...new Uint8Array(digest)]
    .map((x) => x.toString(16).padStart(2, "0")).join("");
  const issued = await call("appAuthCode",
    { token: aliceTok, state, challenge });
  check("appAuth PKCE: exchange without verifier rejected",
    issued.ok && !(await call("appAuthExchange",
      { code: issued.data, state })).ok);
  const issued2 = await call("appAuthCode",
    { token: aliceTok, state, challenge });
  check("appAuth PKCE: exchange with verifier works",
    (await call("appAuthExchange",
      { code: issued2.data, state, verifier })).ok);

  // #48/#61 nama grup unik + kredit tidak menyamar.
  const g1 = await act(aliceTok, "createGroup",
    { name: "BatchBE Team", type: "Friends", description: "x" });
  const g2 = await act(bobTok, "createGroup",
    { name: "batchbe team", type: "Friends", description: "y" });
  check("createGroup duplicate name (case-insensitive) rejected",
    g1.ok && !g2.ok);

  // #32 report target tak terlihat / milik sendiri ditolak.
  const adultSer = sqlite.query(
    "SELECT id FROM series WHERE adult=1 LIMIT 1").get() as any;
  if (adultSer) {
    const rep1 = await act(carolTok, "report",
      { targetType: "series", targetId: adultSer.id, reason: "x" });
    check("report adult series reporter cannot view rejected", !rep1.ok);
  }
  check("report own user rejected",
    !(await act(aliceTok, "report",
      { targetType: "user", targetId: aliceId, reason: "x" })).ok);
  check("report nonexistent comment rejected",
    !(await act(aliceTok, "report",
      { targetType: "comment", targetId: 99999999, reason: "x" })).ok);

  // #37 reviewNote tidak bocor ke guest lewat bootstrap.
  sqlite.query("UPDATE chapters SET review_note='catatan-reviewer-rahasia' WHERE id=(SELECT MIN(id) FROM chapters WHERE status='published')").run();
  const guestBoot = await boot();
  check("bootstrap guest chapters carry no reviewNote",
    !JSON.stringify(guestBoot.chapters).includes("catatan-reviewer-rahasia"));
  sqlite.query("UPDATE chapters SET review_note='' WHERE review_note='catatan-reviewer-rahasia'").run();

  // #56/#57 unique index ada + duplikat langsung ditolak DB.
  const idx = (sqlite.query(
    "SELECT name FROM sqlite_master WHERE type='index'").all() as any[])
    .map((r) => r.name);
  check("unique indexes batch D present",
    ["users_username_lower_unique", "users_email_lower_unique",
     "groups_name_lower_unique", "bookmarks_user_series_unique",
     "ratings_user_series_unique", "prefs_user_key_unique",
     "source_votes_user_series_unique", "chapter_reads_user_chapter_unique",
     "chapter_pages_chapter_idx_unique"].every((n) => idx.includes(n)));
  let dupThrew = false;
  try {
    sqlite.query("INSERT INTO users (username,email,pass_hash,role,hue,exp,created_at) VALUES ('ALICE','lain@example.com','x','user',265,0,?)")
      .run(Date.now());
  } catch { dupThrew = true; }
  check("duplicate username (case-insensitive) rejected by DB", dupThrew);

  // #52/#51 metadata host + downgrade skema storage test.
  check("metadata host trailing-dot/IPv6/ECS blocked",
    isMetadataHost("metadata.google.internal.")
    && isMetadataHost("[fd00:ec2::254]")
    && isMetadataHost("169.254.170.2")
    && !isMetadataHost("storage.bunnycdn.com"));
  let downgradeThrew = false;
  try {
    assertStorageTestOverrides(
      { storageBunnyRegionEndpoint: "https://storage.bunnycdn.com" },
      { storageBunnyRegionEndpoint: "http://storage.bunnycdn.com" });
  } catch { downgradeThrew = true; }
  check("storage test https->http same host needs secret re-entry",
    downgradeThrew);

  // #60 publicApi adult via genre/tag/rating tidak bocor.
  const apiKey = "sk-suica-batchbe-test-key-0123456789";
  const keyDigest = await crypto.subtle.digest("SHA-256",
    new TextEncoder().encode(apiKey));
  const keyHash = [...new Uint8Array(keyDigest)]
    .map((x) => x.toString(16).padStart(2, "0")).join("");
  sqlite.query("INSERT INTO prefs (user_id,key,value) VALUES (?,'apiKeyHash',?) ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value")
    .run(aliceId, keyHash);
  sqlite.query(`INSERT INTO series (title,type,status,genres,tags,synopsis,author,artist,year,hue,adult,content_rating,hidden,approved,created_at,updated_at)
    VALUES ('BatchBE Adult Genre','Manga','Ongoing','Erotica','','x','a','',2020,212,0,'Safe',0,1,?,?)`)
    .run(Date.now(), Date.now());
  const pub = await call("publicApi",
    { apiKey, resource: "search", query: "BatchBE Adult Genre", id: 0 });
  check("publicApi hides adult-by-genre series",
    pub.ok && JSON.parse(pub.data).series.length === 0);
  sqlite.query("DELETE FROM series WHERE title='BatchBE Adult Genre'").run();

  // #49 re-auth: 10 gagal -> terkunci walau password benar berikutnya.
  const reauthTok = (await login("carol")).token as string;
  let locked = false;
  for (let i = 0; i < 11; i++) {
    const r = await act(reauthTok, "changeUsername",
      { username: "carol", password: "salah-" + i });
    if (!r.ok && /Too many password attempts/.test(r.message)) locked = true;
  }
  check("password re-verification rate limited after failures", locked);

  // #34 kuota orphan page upload tercatat.
  const uploadsBefore = (sqlite.query(
    "SELECT COUNT(*) AS n FROM chapter_page_uploads").get() as any).n;
  check("chapter_page_uploads table exists for orphan quota",
    typeof uploadsBefore === "number");
}

const dataDir = mkdtempSync(join(tmpdir(), "suica-smoke-"));
const port = 18787;
const proc = Bun.spawn(["bun", "run", "server/src/index.ts"], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(port), SUICA_DATA_DIR: dataDir },
  stdout: "ignore", stderr: "ignore",
});
try {
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(base + "/install")).ok) break; } catch { /* wait */ }
    await Bun.sleep(200);
  }
  const installPage = await fetch(base + "/install");
  check("installer sends nosniff + CSP",
    installPage.headers.get("x-content-type-options") === "nosniff"
    && (installPage.headers.get("content-security-policy") || "").includes("frame-ancestors 'none'"));
  const badPath = await (await fetch(base + "/install/api/test-db", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ dbPath: "../../tmp/evil.db" }),
  })).json() as any;
  check("installer dbPath outside data dir rejected", badPath.ok === false);
  const badUser = await (await fetch(base + "/install/api/install", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ dbPath: "data/suica.db", siteName: "S", username: "a:b", email: "a@example.com", password: STRONG }),
  })).json() as any;
  check("installer colon username rejected", badUser.ok === false);
  const weakInstall = await (await fetch(base + "/install/api/install", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ dbPath: "data/suica.db", siteName: "S", username: "rootadmin", email: "a@example.com", password: "password-123" }),
  })).json() as any;
  check("installer weak admin password rejected", weakInstall.ok === false);
  const installed = await (await fetch(base + "/install/api/install", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ dbPath: "data/suica.db", siteName: "S", username: "rootadmin", email: "a@example.com", password: STRONG }),
  })).json() as any;
  check("installer happy path works", installed.ok === true);
  const home = await fetch(base + "/");
  check("app sends CSP + nosniff",
    (home.headers.get("content-security-policy") || "").includes("default-src 'self'")
    && home.headers.get("x-content-type-options") === "nosniff");
  check("app CSP allows https frames for sandboxed ad creatives only",
    (home.headers.get("content-security-policy") || "").includes("frame-src https:")
    && (home.headers.get("content-security-policy") || "")
      .includes("script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com"));
  const traversal = await fetch(base + "/blobs/..%2fsuica.config.json");
  check("blob traversal 404", traversal.status === 404);
  const missingAsset = await fetch(base + "/main-deadbeef.js");
  check("missing asset is a real 404, not SPA HTML",
    missingAsset.status === 404
    && !(missingAsset.headers.get("content-type") || "").includes("text/html"));
  const spaRoute = await fetch(base + "/series/some-slug");
  check("SPA route still falls back to index.html",
    spaRoute.status === 200
    && (spaRoute.headers.get("content-type") || "").includes("text/html"));
  const challenge = await (await fetch(base + "/actions", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "captchaChallenge", args: {} }),
  })).json() as any;
  const challengeData = JSON.parse(challenge.data);
  check("installed site issues slider captcha challenge",
    challengeData.mode === "slider" && !!challengeData.id);
  const noCaptcha = await (await fetch(base + "/actions", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "auth", args: { mode: "login", username: "rootadmin", email: "", password: STRONG, code: "" } }),
  })).json() as any;
  check("installed admin login without captcha rejected", noCaptcha.ok === false);
  await Bun.sleep(850);
  const loginRes = await (await fetch(base + "/actions", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "auth", args: { mode: "login", username: "rootadmin", email: "", password: STRONG, code: "",
      captchaId: challengeData.id, captchaHoneypot: "", captchaHoldMs: 600, turnstileToken: "" } }),
  })).json() as any;
  check("installed admin can sign in with slider captcha (argon2id)", loginRes.ok === true);
  // REST mobile register aman: captcha -> register -> /me; tanpa
  // captcha ditolak; forgot tanpa captcha ditolak.
  const mPost = async (path: string, body: unknown, token = "") => {
    const r = await fetch(base + path, { method: "POST",
      headers: { "content-type": "application/json",
        ...(token ? { authorization: "Bearer " + token } : {}) },
      body: JSON.stringify(body) });
    return { status: r.status, json: await r.json() as any };
  };
  const restCap = await mPost("/api/mobile/captcha", {});
  check("REST mobile captcha issues slider challenge",
    restCap.status === 200 && restCap.json.data.mode === "slider"
    && !!restCap.json.data.id);
  const restNoCap = await mPost("/api/mobile/register",
    { username: "restnocap", email: "restnocap@example.com",
      password: STRONG, confirmPassword: STRONG });
  check("REST mobile register without captcha rejected",
    restNoCap.status === 400 && restNoCap.json.ok === false);
  await Bun.sleep(850);
  const restReg = await mPost("/api/mobile/register",
    { username: "restreg", profileName: "Rest Reg",
      email: "restreg@example.com", password: STRONG,
      confirmPassword: STRONG, deviceName: "HP Rest",
      captchaId: restCap.json.data.id, captchaHoneypot: "",
      captchaHoldMs: 600 });
  check("REST mobile register with slider captcha issues smt_ token",
    restReg.status === 200 && restReg.json.ok === true
    && restReg.json.data.token.startsWith("smt_")
    && restReg.json.data.user.username === "restreg");
  const restMe = await (await fetch(base + "/api/mobile/me",
    { headers: { authorization: "Bearer " + restReg.json.data.token } }))
    .json() as any;
  check("REST mobile register token works on /me",
    restMe.ok === true && restMe.data.user.username === "restreg");
  const restForgot = await mPost("/api/mobile/forgot",
    { email: "restreg@example.com" });
  check("REST mobile forgot without captcha rejected",
    restForgot.status === 400 && restForgot.json.ok === false);
  // Batch API-1 REST: feed/leaderboard guest, unread wajib token,
  // search timeframe.
  const restFeed = await (await fetch(base + "/api/mobile/community-feed?sort=hot&limit=5")).json() as any;
  const restLb = await (await fetch(base + "/api/mobile/leaderboard?limit=5")).json() as any;
  const restUnread = await fetch(base + "/api/mobile/unread");
  const restTf = await (await fetch(base + "/api/mobile/search?sort=Most%20Viewed&timeframe=week")).json() as any;
  const restExtras404 = await fetch(base + "/api/mobile/series-extras?seriesId=999999");
  check("REST series-extras guest route hidup (404 seri kosong)",
    restExtras404.status === 404);
  const restUploadGuest = await fetch(base + "/api/mobile/upload/info");
  check("REST upload/info guest 401 (route hidup, bukan 404 unknown)",
    restUploadGuest.status === 401);
  check("REST api1 feed/leaderboard guest + unread 401 + timeframe",
    restFeed.ok === true && Array.isArray(restFeed.data.items)
    && restLb.ok === true && Array.isArray(restLb.data.users)
    && restUnread.status === 401
    && restTf.ok === true && restTf.data.timeframe.value === "week");
  // Batch API-2 REST: route hidup (bukan 404 unknown), guest 401,
  // token valid: unread kosong ok, note/rating seri tak ada 400.
  const restTok = restReg.json.data.token;
  const restBmUnreadGuest = await fetch(base + "/api/mobile/bookmarks/unread");
  const restBmUnread = await (await fetch(base + "/api/mobile/bookmarks/unread",
    { headers: { authorization: "Bearer " + restTok } })).json() as any;
  const restNote = await mPost("/api/mobile/bookmarks/note",
    { seriesId: 424242, note: "x" }, restTok);
  const restRating = await mPost("/api/mobile/rating",
    { seriesId: 424242, score: 8 }, restTok);
  check("REST api2 bookmarks/unread|note + rating route hidup",
    restBmUnreadGuest.status === 401
    && restBmUnread.ok === true && restBmUnread.data.totalUnread === 0
    && restNote.status === 400 && restRating.status === 400);
  // Fase2 REST: search-entities guest + search year koma/cursor.
  const restEnt = await (await fetch(base
    + "/api/mobile/search-entities?kind=user&q=restreg")).json() as any;
  const restSearch = await (await fetch(base
    + "/api/mobile/search?year=2024,2025&limit=5")).json() as any;
  const restBadCursor = await fetch(base + "/api/mobile/search?cursor=@@@");
  check("REST fase2 search-entities guest + search year/nextCursor/trending/facets",
    restEnt.ok === true && restEnt.data.items[0]?.username === "restreg"
    && !JSON.stringify(restEnt).includes("@example.com")
    && restSearch.ok === true && Array.isArray(restSearch.data.trending)
    && !!restSearch.data.facets && "nextCursor" in restSearch.data
    && restBadCursor.status === 400);
  // Fase3 REST: chapter/unmark route hidup, guest 401, idempoten ok.
  const restUnmarkGuest = await mPost("/api/mobile/chapter/unmark", { chapterId: 1 });
  const restUnmark = await mPost("/api/mobile/chapter/unmark",
    { chapterId: 424242 }, restTok);
  check("REST fase3 chapter/unmark guest 401 + token ok idempoten",
    restUnmarkGuest.status === 401
    && restUnmark.status === 200 && restUnmark.json.ok === true
    && restUnmark.json.data.readByMe === false);
  // Fase4 REST: route hidup, guest 401, token valid ok.
  const restStatsGuest = await fetch(base + "/api/mobile/profile/stats");
  const restStats = await (await fetch(base
    + "/api/mobile/profile/stats?days=30&utcOffsetMinutes=420",
    { headers: { authorization: "Bearer " + restTok } })).json() as any;
  const restMy = await Promise.all(["my/comments", "my/posts", "my/saved",
    "my/liked-chapters"].map(async (path) => (await fetch(
      base + "/api/mobile/" + path,
      { headers: { authorization: "Bearer " + restTok } })).json() as any));
  check("REST fase4 profile/stats + my/* guest 401 + token ok",
    restStatsGuest.status === 401 && restStats.ok === true
    && restStats.data.calendar.length === 30
    && restMy.every((r) => r.ok === true));

  // Fase5 REST: chat/search + profile/follows route hidup.
  const restChatGuest = await (await fetch(base
    + "/api/mobile/chat/search?channel=general&q=halo")).json() as any;
  const restChatDmGuest = await fetch(base
    + "/api/mobile/chat/search?channel=dm:1:2&q=halo");
  const restFollows = await (await fetch(base
    + "/api/mobile/profile/follows?userId=1&kind=followers")).json() as any;
  check("REST fase5 chat/search + profile/follows guest semantics",
    restChatGuest.ok === true && Array.isArray(restChatGuest.data.items)
    && restChatDmGuest.status === 401
    && restFollows.ok === true && Array.isArray(restFollows.data.items)
    && restFollows.data.total === 0);

  // Fase6 REST: route hidup, guest semantics, token invalid generik.
  const restStandingGuest = await fetch(base + "/api/mobile/account/standing");
  const restStanding = await (await fetch(base + "/api/mobile/account/standing",
    { headers: { authorization: "Bearer " + restTok } })).json() as any;
  const restResetBad = await mPost("/api/mobile/reset-password",
    { token: "rest-reset-token-salah-0123456789abcd", password: STRONG, confirmPassword: STRONG });
  const restVerifyBad = await mPost("/api/mobile/verify-email",
    { token: "rest-verify-token-salah-0123456789abc" });
  const restResendGuest = await mPost("/api/mobile/verify/resend", {});
  const restPushTest = await mPost("/api/mobile/push/test", {}, restTok);
  const restRevokeOthers = await mPost("/api/mobile/devices/revoke-others", {}, restTok);
  check("REST fase6 standing/reset/verify/resend/push-test/revoke-others route hidup",
    restStandingGuest.status === 401
    && restStanding.ok === true && restStanding.data.status === "good"
    && restResetBad.status === 400 && restVerifyBad.status === 400
    && restResendGuest.status === 401
    && restPushTest.status === 400 && restPushTest.json.data.pushEnabled === false
    && restRevokeOthers.status === 200 && restRevokeOthers.json.ok === true);

  // Fase7 REST: route edit-series hidup (guest 401, bukan 404),
  // home guest membawa announcement/docs.
  const restF7 = await Promise.all([
    mPost("/api/mobile/upload/series/update", { id: 1, title: "X" }),
    mPost("/api/mobile/upload/series/art", { seriesId: 1, kind: "cover", remove: true }),
    mPost("/api/mobile/upload/character", { seriesId: 1, name: "X" }),
    mPost("/api/mobile/upload/character/delete", { seriesId: 1, characterId: 1 }),
  ]);
  const restHome = await (await fetch(base + "/api/mobile/home")).json() as any;
  check("REST fase7 upload edit-series guest 401 + home announcement/docs",
    restF7.every((r) => r.status === 401)
    && restHome.ok === true && "announcement" in restHome.data
    && "announcementOn" in restHome.data && "rulesText" in restHome.data
    && "guideText" in restHome.data && "footerText" in restHome.data);
  check("home card latestChapterAt ada (published terbaru / null)",
    [...restHome.data.latest, ...restHome.data.catalog].every(
      (c: any) => "latestChapterAt" in c
        && (c.latestChapterAt === null
          || !Number.isNaN(Date.parse(c.latestChapterAt)))));

  // Sisa fitur REST: route admin/kandidat/hapus guest 401 (hidup,
  // bukan 404), reset-info/app-auth token buruk 400.
  const restSisa = await Promise.all([
    mPost("/api/mobile/admin/summary", {}),
    mPost("/api/mobile/admin/reports", { status: "open" }),
    mPost("/api/mobile/admin/reports/action", { id: 1, action: "resolve" }),
    mPost("/api/mobile/upload/candidates", { query: "Naruto" }),
    mPost("/api/mobile/upload/series/delete", { id: 1 }),
  ]);
  const restResetInfo = await mPost("/api/mobile/reset-info",
    { token: "token-buruk-0123456789abcdef0123456789" });
  const restAppAuth = await mPost("/api/mobile/app-auth/exchange",
    { code: "kode-buruk", state: "state-buruk-0123456789" });
  check("REST sisa admin/kandidat/hapus guest 401 + reset-info 400 + app-auth 401",
    restSisa.every((r) => r.status === 401)
    && restResetInfo.status === 400 && restAppAuth.status === 401);
} finally {
  proc.kill();
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
