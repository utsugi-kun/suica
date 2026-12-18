// Security regression smoke tests (bun run test:smoke).
// Exercises the actions directly against a throwaway SQLite DB, plus a
// real server subprocess for installer/headers/traversal checks.
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Actions } from "../server/src/actions";
import {
  assertStorageTestOverrides, cloudObjectSize, deleteCloudObject,
  storageConfigFromFields,
} from "../server/src/storage";
import type { Ctx } from "../server/src/sdk";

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
const ctx: Ctx = {
  ip: "203.0.113.7",
  db: () => db as never,
  blobs: {
    async put(key) { return { stored: key, provider: "local" as const }; },
    async getUrl(stored) { return /^https?:\/\//.test(stored) ? stored : "/blobs/" + stored; },
    async delete() { /* recorded nowhere; pageKeys must reject before this */ },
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
const boot = async (token = "") => JSON.parse((await call("bootstrap", { token })).data);
const register = async (username: string) => {
  const r = await call("auth", { mode: "register", username, email: username + "@example.com", password: "password-123", code: "" });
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
  { mode: "register", username: "eve:alice", email: "e@example.com", password: "password-123", code: "" })).ok);
check("short password rejected", !(await call("auth",
  { mode: "register", username: "shorty", email: "s@example.com", password: "short", code: "" })).ok);
function legacyHash(p: string) { let h = 5381; for (let i = 0; i < 200; i++) for (const c of p) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return "h" + h.toString(36); }
sqlite.query("INSERT INTO users (username,email,pass_hash,role,hue,exp,created_at) VALUES ('legacy','l@example.com',?,'user',265,0,?)")
  .run(legacyHash("legacy-pass"), Date.now());
check("legacy djb2 login works once", (await call("auth",
  { mode: "login", username: "legacy", email: "", password: "legacy-pass", code: "" })).ok);
check("legacy hash upgraded to argon2id", hashOf("legacy").startsWith("$argon2id$"));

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
const newCarolTok = await register("carol");
check("username reuse cannot read legacy DM",
  !(await boot(newCarolTok)).posts.some((p: any) => p.body === "old secret"));
check("renamed original participant keeps legacy DM",
  (await boot(carolTok)).posts.some((p: any) => p.body === "old secret"));

// --- lists IDOR ---
await act(aliceTok, "createList", { name: "Alice list", isPublic: true, seriesId: 2 });
const listId = (sqlite.query("SELECT id FROM lists WHERE name='Alice list'").get() as any).id;
check("non-owner toggleListItem rejected", !(await act(bobTok, "toggleListItem", { listId, seriesId: 2 })).ok);
check("non-owner deleteList rejected", !(await act(bobTok, "deleteList", { id: listId })).ok);
check("list items intact after IDOR attempts",
  (sqlite.query("SELECT COUNT(*) n FROM list_items WHERE list_id=?").get(listId) as any).n === 1);

// --- premium ---
check("self premium activation disabled", !(await act(aliceTok, "premium", { plan: "Monthly" })).ok);
check("gift premium disabled", !(await act(aliceTok, "giftPremium", { username: "bob", plan: "Monthly" })).ok);
check("no premium pref after attempts",
  !(await boot(aliceTok)).prefs.premium);
const grant = await call("admin", { token: adminTok, kind: "premiumGrant", payload: JSON.stringify({ id: bobId, plan: "Monthly" }) });
check("admin premium grant still works", grant.ok && !!(await boot(bobTok)).prefs.premium);

// --- codes: not in prefs, attempts, expiry ---
sqlite.query("INSERT INTO prefs (user_id,key,value) VALUES (?,'verifyCode','123456'),(?,'verifyCodeExp',?), (?,'apiKeyHash','deadbeef')")
  .run(aliceId, aliceId, String(Date.now() + 600000), aliceId);
data = await boot(aliceTok);
check("verifyCode/apiKeyHash not exposed in prefs",
  !("verifyCode" in data.prefs) && !("apiKeyHash" in data.prefs));
for (let i = 0; i < 5; i++) await act(aliceTok, "verifyCheck", { code: "000000" });
check("verify code locked after 5 attempts", !(await act(aliceTok, "verifyCheck", { code: "123456" })).ok);
check("verifySend without email config fails honestly (no notification code)",
  !(await act(aliceTok, "verifySend", {})).ok
  && !(await boot(aliceTok)).notifications.some((n: any) => /\d{6}/.test(n.text)));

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

// --- auth rate limiter (last: locks bob's login) ---
for (let i = 0; i < 10; i++)
  await call("auth", { mode: "login", username: "bob", email: "", password: "wrong-password", code: "" });
const locked = await call("auth", { mode: "login", username: "bob", email: "", password: "password-123", code: "" });
check("login rate limited after 10 failures", !locked.ok && /Too many/.test(locked.message));

// --- real server: installer dbPath, headers, traversal ---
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
    body: JSON.stringify({ dbPath: "data/suica.db", siteName: "S", username: "a:b", email: "a@example.com", password: "password-123" }),
  })).json() as any;
  check("installer colon username rejected", badUser.ok === false);
  const installed = await (await fetch(base + "/install/api/install", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ dbPath: "data/suica.db", siteName: "S", username: "rootadmin", email: "a@example.com", password: "password-123" }),
  })).json() as any;
  check("installer happy path works", installed.ok === true);
  const home = await fetch(base + "/");
  check("app sends CSP + nosniff",
    (home.headers.get("content-security-policy") || "").includes("default-src 'self'")
    && home.headers.get("x-content-type-options") === "nosniff");
  const traversal = await fetch(base + "/blobs/..%2fsuica.config.json");
  check("blob traversal 404", traversal.status === 404);
  const login = await (await fetch(base + "/actions", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "auth", args: { mode: "login", username: "rootadmin", email: "", password: "password-123", code: "" } }),
  })).json() as any;
  check("installed admin can sign in (argon2id)", login.ok === true);
} finally {
  proc.kill();
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
