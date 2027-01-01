// Suica self-host server (Bun + SQLite).
// First run: open /install — WordPress-style wizard (requirements check,
// database, site name, admin account, migrations, lock). The database
// starts completely empty: no dummy series, users, or comments are seeded.
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, unlinkSync } from "node:fs";
import {
  activeCloud, activeCloudProblem, assertStorageTestOverrides, cloudObjectSize, deleteCloudObject,
  isCloudStored, mimeForKey, putToProvider, storageConfigFromFields,
  testProvider, verifyPublicUrl, type StorageConfig,
} from "./storage";
import { dirname, join, normalize, resolve, sep } from "node:path";
import { Actions, googleAuthCallback, googleAuthStart, newPublicId, passwordProblem } from "./actions";
import type { Ctx } from "./sdk";

const ROOT = join(import.meta.dir, "..", "..");
const DATA_DIR = process.env.SUICA_DATA_DIR || join(ROOT, "data");
const CONFIG_PATH = join(DATA_DIR, "suica.config.json");
const LOCK_PATH = join(DATA_DIR, "installed.lock");
const BLOB_DIR = join(DATA_DIR, "blobs");
const CLIENT_DIST = join(ROOT, "client", "dist");
const PORT = Number(process.env.PORT) || 3000;

interface Config { siteName: string; dbPath: string; installedAt: string }

function readConfig(): Config | null {
  try { return JSON.parse(readFileSync(CONFIG_PATH, "utf8")); } catch { return null; }
}
const isInstalled = () => existsSync(LOCK_PATH) && !!readConfig();

// Same password hashing the app itself uses (see actions.ts): argon2id.
const hashPassword = (p: string) => Bun.password.hash(p, { algorithm: "argon2id" });
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;

function migrationFiles(): string[] {
  const dir = join(ROOT, "drizzle");
  return readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((f) => join(dir, f));
}

function runMigrations(sqlite: Database) {
  sqlite.exec("CREATE TABLE IF NOT EXISTS __suica_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  const done = new Set((sqlite.query("SELECT name FROM __suica_migrations").all() as { name: string }[]).map((r) => r.name));
  for (const file of migrationFiles()) {
    const name = file.split("/").pop()!;
    if (done.has(name)) continue;
    const sql = readFileSync(file, "utf8");
    for (const stmt of sql.split("--> statement-breakpoint")) {
      const s = stmt.trim();
      if (s) sqlite.exec(s);
    }
    sqlite.query("INSERT INTO __suica_migrations (name, applied_at) VALUES (?, ?)").run(name, Date.now());
  }
}

let dbHandle: { sqlite: Database; db: ReturnType<typeof drizzle> } | null = null;
function openDb(dbPath: string) {
  if (dbHandle) return dbHandle;
  mkdirSync(dirname(dbPath), { recursive: true });
  const sqlite = new Database(dbPath);
  sqlite.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  runMigrations(sqlite);
  dbHandle = { sqlite, db: drizzle(sqlite) };
  return dbHandle;
}

// Cloud storage config lives in site_settings (Admin Dashboard > Storage),
// read fresh from SQLite so admin changes apply without a restart.
function readStorageConfig(sqlite: Database): StorageConfig {
  try {
    const rows = sqlite.query(
      "SELECT key, value FROM site_settings WHERE key LIKE 'storage%'",
    ).all() as { key: string; value: string }[];
    return storageConfigFromFields(Object.fromEntries(rows.map((r) => [r.key, r.value])));
  } catch {
    return storageConfigFromFields({});
  }
}

function localBlobPath(key: string): string | null {
  const base = resolve(BLOB_DIR);
  const path = resolve(base, "." + sep + normalize(key));
  return path.startsWith(base + sep) ? path : null;
}
function writeLocal(key: string, bytes: Uint8Array) {
  const path = localBlobPath(key);
  if (!path) throw new Error("Invalid blob key.");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
}

function googleBindOf(req: Request): string {
  const m = /(?:^|;\s*)suica_google_bind=([A-Za-z0-9_-]{16,128})/.exec(
    req.headers.get("cookie") || "");
  return m ? m[1]! : "";
}
function makeCtx(ip?: string, origin?: string, googleBind?: string): Ctx {
  const cfg = readConfig()!;
  const { db, sqlite } = openDb(cfg.dbPath);
  return {
    ip,
    origin,
    googleBind,
    db: () => db as never,
    blobs: {
      // New uploads go to the active cloud provider when one is configured
      // and the DB then stores the public URL. On any cloud failure the
      // file is saved locally instead and the caller gets an honest note
      // to show the uploader. Empty/disabled storage = local, as before.
      async put(key, bytes, opts) {
        const config = readStorageConfig(sqlite);
        const cloud = activeCloud(config);
        if (cloud) {
          try {
            const stored = await putToProvider(config, cloud, key, bytes, opts?.contentType || mimeForKey(key));
            return { stored, provider: cloud };
          } catch (e) {
            writeLocal(key, bytes);
            return {
              stored: key, provider: "local" as const,
              note: "Cloud storage (" + (cloud === "s3" ? "S3" : "Bunny") + ") upload failed (" +
                (e instanceof Error ? e.message : String(e)).slice(0, 160) +
                "), so this file was saved to local storage instead. An admin can check Admin Dashboard > Storage and migrate it later.",
            };
          }
        }
        writeLocal(key, bytes);
        const problem = activeCloudProblem(config);
        return problem
          ? { stored: key, provider: "local" as const, note: problem + ", so this file was saved to local storage instead." }
          : { stored: key, provider: "local" as const };
      },
      async getUrl(stored) { return isCloudStored(stored) ? stored : "/blobs/" + stored; },
      async delete(stored) {
        if (isCloudStored(stored)) {
          await deleteCloudObject(readStorageConfig(sqlite), stored);
          return;
        }
        const path = localBlobPath(stored);
        if (path) try { unlinkSync(path); } catch { /* already gone */ }
      },
      async size(stored) {
        if (isCloudStored(stored)) return cloudObjectSize(readStorageConfig(sqlite), stored);
        const path = localBlobPath(stored);
        if (!path) return null;
        try { return statSync(path).size; } catch { return null; }
      },
      storageConfig() { return readStorageConfig(sqlite); },
      async storageTest(provider, overrides) {
        // Test the form values the admin just typed (unsaved secrets
        // included); empty fields fall back to the saved settings.
        const rows = sqlite.query(
          "SELECT key, value FROM site_settings WHERE key LIKE 'storage%'",
        ).all() as { key: string; value: string }[];
        const fields: Record<string, string> = Object.fromEntries(rows.map((r) => [r.key, r.value]));
        // Never send the saved secret to a different host than it was
        // saved for; a changed endpoint needs the secret re-entered.
        assertStorageTestOverrides(fields, overrides || {});
        for (const [k, v] of Object.entries(overrides || {})) {
          if (k.startsWith("storage") && typeof v === "string" && v.trim()) fields[k] = v.trim();
        }
        return testProvider(storageConfigFromFields(fields), provider);
      },
      async putCloud(key, bytes, contentType) {
        const config = readStorageConfig(sqlite);
        const cloud = activeCloud(config);
        if (!cloud) throw new Error(activeCloudProblem(config) || "No cloud storage provider is active. Choose S3 or Bunny in Admin Dashboard > Storage and save first.");
        return putToProvider(config, cloud, key, bytes, contentType || mimeForKey(key));
      },
      async readLocal(key) {
        if (isCloudStored(key)) return null;
        const path = localBlobPath(key);
        if (!path || !existsSync(path)) return null;
        return new Uint8Array(readFileSync(path));
      },
      async deleteLocal(key) {
        const path = localBlobPath(key);
        if (path) try { unlinkSync(path); } catch { /* already gone */ }
      },
      verifyPublicUrl,
    },
    invalidateQueries() { /* self-host: clients refetch on their own */ },
  };
}

const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "x-frame-options": "SAMEORIGIN",
  "cross-origin-opener-policy": "same-origin",
};
// connect-src juga mengizinkan dua API terjemahan sinopsis tanpa kunci
// (MyMemory + cadangan Google gtx) yang dipanggil client saat bahasa = ID.
// frame-src https: dibutuhkan tag iklan JS (Admin > Ads): iframe jaringan
// iklan bersarang di dalam iframe sandbox srcdoc mewarisi frame-src
// parent, jadi tanpa ini creative berbentuk iframe diblokir. Script-src
// halaman utama tidak berubah dan sandbox tanpa allow-same-origin tetap
// mengisolasi kode iklan dari origin Suica.
const APP_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; " +
  "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; " +
  "media-src 'self' blob: https: http:; font-src 'self' data:; connect-src 'self' https://challenges.cloudflare.com https://api.mymemory.translated.net https://translate.googleapis.com; " +
  "frame-src https: https://challenges.cloudflare.com; " +
  "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'";
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...SECURITY_HEADERS,
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'" },
  });

// ---------- installer ----------
function requirements() {
  mkdirSync(DATA_DIR, { recursive: true });
  let dataWritable = false;
  try { const probe = join(DATA_DIR, ".write-probe"); writeFileSync(probe, "ok"); unlinkSync(probe); dataWritable = true; } catch { /* not writable */ }
  return [
    { name: "Bun runtime", ok: true, detail: "Bun " + Bun.version },
    { name: "Data directory writable (" + DATA_DIR + ")", ok: dataWritable, detail: dataWritable ? "writable" : "not writable — fix permissions" },
    { name: "Database migrations present", ok: migrationFiles().length > 0, detail: migrationFiles().length + " migration files" },
    { name: "Client build present", ok: existsSync(join(CLIENT_DIST, "index.html")), detail: existsSync(join(CLIENT_DIST, "index.html")) ? "client/dist built" : "run: bun run build" },
  ];
}

const INSTALL_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Install Suica</title>
<style>body{background:#171717;color:#f5f5f5;font-family:Inter,system-ui,sans-serif;margin:0;padding:24px}
.card{max-width:560px;margin:40px auto;background:#202020;border:1px solid #333;border-radius:16px;padding:28px}
h1{margin:0 0 4px;font-size:28px}.sub{color:#a3a3a3;margin:0 0 20px}
h2{font-size:16px;margin:24px 0 10px}label{display:block;font-size:13px;color:#d4d4d4;margin:12px 0 4px}
input{width:100%;box-sizing:border-box;background:#2b2b2b;border:1px solid #333;border-radius:10px;padding:10px 12px;color:#f5f5f5}
button{background:linear-gradient(135deg,#1d6fe0,#38a3f8);color:#fff;border:0;border-radius:10px;padding:11px 18px;font-weight:600;cursor:pointer;margin-top:18px}
button.ghost{background:#2b2b2b;border:1px solid #333}
.req{display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #2c2c2c;font-size:14px}
.ok{color:#4ade80}.bad{color:#fca5a5}#msg{margin-top:14px;font-size:14px;white-space:pre-wrap}</style></head>
<body><div class="card"><h1>Install Suica</h1><p class="sub">Clean install — the database starts empty, no dummy content.</p>
<h2>1. Requirements</h2><div id="reqs">Checking…</div>
<h2>2. Database</h2><label>SQLite database path</label>
<input id="dbPath" value="data/suica.db"><button class="ghost" id="testDb" type="button">Test connection</button>
<h2>3. Site &amp; admin account</h2>
<label>Site name</label><input id="siteName" value="Suica">
<label>Admin username</label><input id="username" autocomplete="username">
<label>Admin email</label><input id="email" type="email" autocomplete="email">
<label>Admin password (min. 8 characters, with uppercase, lowercase, a number, and a symbol)</label><input id="password" type="password" autocomplete="new-password">
<button id="install" type="button">Install Suica</button><div id="msg"></div></div>
<script>
const $=id=>document.getElementById(id);
fetch('/install/api/requirements').then(r=>r.json()).then(d=>{
 $('reqs').innerHTML=d.requirements.map(r=>'<div class="req"><span>'+r.name+'</span><span class="'+(r.ok?'ok':'bad')+'">'+(r.ok?'✓ ':'✗ ')+r.detail+'</span></div>').join('');});
$('testDb').onclick=async()=>{const r=await fetch('/install/api/test-db',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({dbPath:$('dbPath').value})});
 const d=await r.json();$('msg').textContent=d.message;$('msg').className=d.ok?'ok':'bad';};
$('install').onclick=async()=>{$('install').disabled=true;$('msg').textContent='Installing…';
 const r=await fetch('/install/api/install',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({dbPath:$('dbPath').value,siteName:$('siteName').value,username:$('username').value,email:$('email').value,password:$('password').value})});
 const d=await r.json();$('msg').textContent=d.message;$('msg').className=d.ok?'ok':'bad';
 if(d.ok)setTimeout(()=>location.href='/',900);else $('install').disabled=false;};
</script></body></html>`;

// The installer may only create the database inside the data directory
// (no arbitrary paths). "data/suica.db" stays the default spelling.
function resolveDbPath(input: string): string {
  const raw = (input || "data/suica.db").trim().replace(/\\/g, "/");
  const base = resolve(DATA_DIR);
  const rel = raw.startsWith("/") ? raw : raw.replace(/^data\//, "");
  const path = resolve(base, "." + sep + normalize(rel.startsWith("/") ? rel.slice(1) : rel));
  // Absolute input is accepted only when it already points inside DATA_DIR.
  const abs = raw.startsWith("/") ? resolve(raw) : path;
  const chosen = raw.startsWith("/") ? abs : path;
  if (!chosen.startsWith(base + sep) || !/\.(db|sqlite|sqlite3)$/i.test(chosen))
    throw new Error("Database path must be a .db file inside the data directory (" + base + "), e.g. data/suica.db.");
  return chosen;
}

async function handleInstall(req: Request, url: URL): Promise<Response> {
  if (isInstalled()) return json({ ok: false, message: "Suica is already installed. The installer is locked." }, 403);
  if (url.pathname === "/install" && req.method === "GET")
    return new Response(INSTALL_HTML, { headers: {
      "content-type": "text/html; charset=utf-8", ...SECURITY_HEADERS,
      "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    } });
  if (url.pathname === "/install/api/requirements")
    return json({ ok: true, requirements: requirements() });
  if (url.pathname === "/install/api/test-db" && req.method === "POST") {
    const body = await req.json().catch(() => ({})) as { dbPath?: string };
    try {
      const path = resolveDbPath(body.dbPath || "");
      mkdirSync(dirname(path), { recursive: true });
      const probe = new Database(path);
      probe.exec("CREATE TABLE IF NOT EXISTS __suica_probe (x INTEGER)");
      probe.exec("DROP TABLE __suica_probe");
      probe.close();
      return json({ ok: true, message: "Database connection OK: " + path });
    } catch (e) {
      return json({ ok: false, message: "Database test failed: " + (e instanceof Error ? e.message : String(e)) });
    }
  }
  if (url.pathname === "/install/api/install" && req.method === "POST") {
    const body = await req.json().catch(() => ({})) as Record<string, string>;
    const siteName = (body.siteName || "Suica").trim() || "Suica";
    const username = (body.username || "").trim();
    const email = (body.email || "").trim();
    const password = body.password || "";
    if (!USERNAME_RE.test(username)) return json({ ok: false, message: "Admin username must be 3–30 characters: letters, numbers, dot, dash, or underscore." }, 400);
    if (!email.includes("@")) return json({ ok: false, message: "Enter a valid admin email address." }, 400);
    const pwProblem = passwordProblem(password);
    if (pwProblem) return json({ ok: false, message: pwProblem }, 400);
    const bad = requirements().filter((r) => !r.ok);
    if (bad.length) return json({ ok: false, message: "Requirements not met: " + bad.map((r) => r.name).join(", ") }, 400);
    try {
      const dbPath = resolveDbPath(body.dbPath || "");
      const { sqlite } = openDb(dbPath); // runs migrations on an empty database
      const existing = sqlite.query("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as { n: number };
      if (existing.n > 0) return json({ ok: false, message: "This database already has an admin account. Refusing to reinstall over it." }, 409);
      // Admin pertama juga langsung dapat public_id untuk URL profilnya.
      sqlite.query("INSERT INTO users (public_id, username, profile_name, email, pass_hash, role, hue, exp, created_at) VALUES (?, ?, ?, ?, ?, 'admin', 265, 100, ?)")
        .run(newPublicId(), username, username, email, await hashPassword(password), Date.now());
      sqlite.query("INSERT INTO site_settings (key, value) VALUES ('siteName', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(siteName);
      mkdirSync(DATA_DIR, { recursive: true });
      const cfg: Config = { siteName, dbPath, installedAt: new Date().toISOString() };
      writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 });
      writeFileSync(LOCK_PATH, cfg.installedAt + "\n");
      return json({ ok: true, message: "Suica installed. Admin account '" + username + "' created on an empty database. Redirecting…" });
    } catch (e) {
      return json({ ok: false, message: "Install failed: " + (e instanceof Error ? e.message : String(e)) }, 500);
    }
  }
  return json({ ok: false, message: "Not found." }, 404);
}

// ---------- app ----------
const MIME: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".json": "application/json", ".woff2": "font/woff2" };

// Kompresi gzip untuk teks/JSON (JS 848 KB -> ~227 KB di jaringan HP).
// Hasil gzip aset statis di-cache di memori per path+ukuran; gambar yang
// sudah terkompresi (jpg/png/webp) dilewati. Tanpa ini HP mengunduh
// bundle mentah setiap kunjungan pertama.
const GZIP_TYPES = /^(text\/|application\/json|image\/svg)/;
const gzipCache = new Map<string, Uint8Array>();
async function maybeGzip(req: Request, res: Response): Promise<Response> {
  if (!/\bgzip\b/.test(req.headers.get("accept-encoding") || "")) return res;
  const type = res.headers.get("content-type") || "";
  if (!GZIP_TYPES.test(type) || res.headers.has("content-encoding")) return res;
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > 2_000_000)
    return new Response(buf as never, { status: res.status, headers: res.headers });
  if (buf.length < 1024)
    return new Response(buf as never, { status: res.status, headers: res.headers });
  // Kunci cache dari hash isi: index.html hasil build baru sering sama
  // panjangnya (hash bundle sama-sama 8 karakter), jadi path+panjang
  // saja bisa menyajikan gzip basi yang menunjuk bundle lama.
  const key = req.method === "GET"
    ? new URL(req.url).pathname + ":" + Bun.hash(buf).toString(36) : "";
  let gz = key ? gzipCache.get(key) : undefined;
  if (!gz) {
    gz = Bun.gzipSync(buf);
    if (key) { if (gzipCache.size > 64) gzipCache.clear(); gzipCache.set(key, gz!); }
  }
  const headers = new Headers(res.headers);
  headers.set("content-encoding", "gzip");
  headers.set("vary", "Accept-Encoding");
  headers.delete("content-length");
  return new Response(gz! as never, { status: res.status, headers });
}

// Bind aman: sebelum terinstall, installer (/install) belum punya
// auth, jadi default hanya loopback. Sesudah terinstall default
// semua interface supaya deployment lama (systemd + reverse proxy /
// Cloudflare Worker ke port ini) tidak putus. HOST menimpa keduanya:
// HOST=127.0.0.1 di belakang reverse proxy lokal, HOST=0.0.0.0 di
// container Docker (port mapping loopback yang menjaga dari luar).
const HOST = process.env.HOST || (isInstalled() ? "0.0.0.0" : "127.0.0.1");
Bun.serve({
  hostname: HOST,
  port: PORT,
  // Largest legit request is one chapter page (admin cap 25 MB, base64 in
  // JSON). Anything bigger is rejected before it is buffered.
  maxRequestBodySize: 48 * 1024 * 1024,
  async fetch(req, server) { return maybeGzip(req, await handleRequest(req, server)); },
});

// Origin publik request (X-Forwarded-Proto/Host dari reverse proxy).
// Link email/Google tidak memakai ini lagi: hanya Site URL admin.
function publicOrigin(req: Request, url: URL): string {
  const fwdHost = (req.headers.get("x-forwarded-host") || "").split(",")[0]!.trim();
  const fwdProto = (req.headers.get("x-forwarded-proto") || "").split(",")[0]!.trim();
  return /^[A-Za-z0-9.-]+(?::\d+)?$/.test(fwdHost)
    ? (fwdProto === "http" ? "http" : "https") + "://" + fwdHost
    : url.origin;
}

// Batas body sebelum JSON.parse (audit #50): default 8 MB; hanya
// upload halaman chapter (base64 s.d. cap admin 25 MB) yang boleh
// 48 MB, dan body besar dibatasi 2 konkurensi per IP. Rate kasar
// per IP untuk endpoint API sebelum handler/auth jalan.
const ipHits = new Map<string, number[]>();
const bigBodyInFlight = new Map<string, number>();
function apiRateOk(ip: string): boolean {
  const now = Date.now();
  const hits = (ipHits.get(ip) || []).filter((x) => now - x < 60000);
  if (hits.length >= 900) { ipHits.set(ip, hits); return false; }
  hits.push(now); ipHits.set(ip, hits);
  if (ipHits.size > 5000) for (const [k, v] of ipHits)
    if (!v.some((x) => now - x < 60000)) ipHits.delete(k);
  return true;
}
async function readJsonCapped(req: Request, ip: string,
  bigAllowed: boolean): Promise<{ value: any; status?: number }> {
  const declared = Number(req.headers.get("content-length")) || 0;
  const cap = bigAllowed ? 48 * 1024 * 1024 : 8 * 1024 * 1024;
  if (declared > cap) return { value: null, status: 413 };
  const big = declared > 8 * 1024 * 1024;
  if (big && (bigBodyInFlight.get(ip) || 0) >= 2)
    return { value: null, status: 429 };
  if (big) bigBodyInFlight.set(ip, (bigBodyInFlight.get(ip) || 0) + 1);
  try {
    const reader = req.body?.getReader();
    if (!reader) return { value: null };
    const chunks: Uint8Array[] = []; let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.length;
      // Body tanpa content-length yang melewati 8 MB hanya diteruskan
      // bila awalnya memang act chapterPageUpload (kind ada di ~300
      // byte pertama dari client); selain itu putus di sini.
      const limit = bigAllowed && total > 8 * 1024 * 1024
        && !/"kind"\s*:\s*"chapterPageUpload"/.test(
          new TextDecoder().decode(chunks[0] || value).slice(0, 512))
        ? 8 * 1024 * 1024 : cap;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        return { value: null, status: 413 };
      }
      chunks.push(value);
    }
    const buf = new Uint8Array(total); let off = 0;
    for (const c of chunks) { buf.set(c, off); off += c.length; }
    try { return { value: JSON.parse(new TextDecoder().decode(buf)) }; }
    catch { return { value: null }; }
  } finally {
    if (big) bigBodyInFlight.set(ip,
      Math.max(0, (bigBodyInFlight.get(ip) || 1) - 1));
  }
}

async function handleRequest(req: Request, server: Bun.Server<undefined>): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/install")) return handleInstall(req, url);
    if (!isInstalled()) return Response.redirect(new URL("/install", url).toString(), 307);

    // Login Google langsung: start -> redirect Google (Authorization
    // Code + PKCE), callback -> redirect web /?googleCode=... atau deep
    // link app suica://auth/google?code=... (kode sekali pakai saja,
    // token sesi/device tidak pernah lewat URL). Logika di actions.ts.
    if (url.pathname === "/api/auth/google/start" && req.method === "GET") {
      const mode = url.searchParams.get("mode") === "app" ? "app" : "web";
      const r = await googleAuthStart(
        makeCtx(server.requestIP(req)?.address, publicOrigin(req, url),
          googleBindOf(req)), mode,
        url.searchParams.get("challenge") || undefined);
      if (!r.ok || !r.url) return json({ ok: false, message: r.message }, r.status);
      const headers: Record<string, string> = {
        ...SECURITY_HEADERS, location: r.url, "cache-control": "no-store" };
      // Cookie ikatan initiator (audit #9): HttpOnly + SameSite=Lax
      // supaya ikut redirect balik dari Google, 10 menit (TTL state).
      if (r.bind) headers["set-cookie"] = "suica_google_bind=" + r.bind
        + "; Path=/; Max-Age=600; HttpOnly; SameSite=Lax"
        + (publicOrigin(req, url).startsWith("https://") ? "; Secure" : "");
      return new Response(null, { status: 302, headers });
    }
    if (url.pathname === "/api/auth/google/callback" && req.method === "GET") {
      const redirect = await googleAuthCallback(
        makeCtx(server.requestIP(req)?.address, publicOrigin(req, url),
          googleBindOf(req)),
        { code: url.searchParams.get("code") || undefined,
          state: url.searchParams.get("state") || undefined,
          error: url.searchParams.get("error") || undefined });
      return new Response(null, { status: 302, headers: {
        ...SECURITY_HEADERS, location: redirect, "cache-control": "no-store" } });
    }

    // REST mobile API: pemetaan tipis ke action mobileApi (kontrak sama
    // dengan hosted). Token device lewat Authorization: Bearer smt_...
    if (url.pathname.startsWith("/api/mobile/")) {
      const route = url.pathname.slice("/api/mobile/".length);
      const OPS: Record<string, string> = {
        "login": "login", "logout": "logout", "me": "me", "home": "home",
        "captcha": "captcha", "register": "register", "forgot": "forgot",
        "search": "search", "search-entities": "searchEntities", "series": "series", "series-extras": "seriesExtras", "chapter": "chapter",
        "bookmarks": "bookmarks", "bookmark": "bookmarkSet",
        "bookmarks/unread": "bookmarkUnread",
        "bookmarks/note": "bookmarkNote", "rating": "ratingSet",
        "progress": req.method === "POST" ? "progressSet" : "progressList",
        "chapter/unmark": "chapterUnmark",
        "comments": req.method === "POST" ? "commentPost" : "comments",
        "comments/delete": "commentDelete", "comments/like": "commentLike",
        "comments/dislike": "commentDislike", "comments/edit": "commentEdit",
        "comments/upvote": "commentUpvote", "comments/downvote": "commentDownvote",
        "report": "report", "polls/vote": "pollVote", "gif/search": "gifSearch",
        "posts": "postCreate", "posts/delete": "postDelete",
        "posts/react": "postReact", "posts/like": "postLike",
        "posts/dislike": "postDislike", "posts/upvote": "postUpvote",
        "posts/downvote": "postDownvote",
        "posts/pin": "postPin",
        "community/pin": "communityPin", "community/close": "communityClose",
        "group-posts/pin": "groupPostPin", "group-posts/close": "groupPostClose",
        "moments/create": "momentCreate", "moments/delete": "momentDelete",
        "moments/like": "momentLike", "moments/dislike": "momentDislike",
        "moments/upvote": "momentUpvote", "moments/downvote": "momentDownvote",
        "reviews": req.method === "POST" ? "reviewSet" : "reviews",
        "reviews/delete": "reviewDelete",
        "moments": req.method === "POST" ? "momentCreate" : "moments", "composer": "composer",
        "mention-search": "mentionSearch", "themes": "themes",
        "badges": "badges", "profile": "profile", "group": "group",
        "profile/stats": "profileStats", "my/comments": "myComments",
        "chat/search": "chatSearch", "profile/follows": "profileFollows",
        "my/posts": "myPosts", "my/saved": "saved",
        "my/liked-chapters": "likedChapters",
        "filters": "filters",
        "devices": "devices", "devices/revoke": "revokeDevice",
        "google/exchange": "googleExchange", "google/totp": "googleTotp",
        "extras": "extras", "act": "act",
        "notifications": "notifications",
        "notifications/read": "notificationRead",
        "notifications/delete": "notificationDelete",
        "recent-comments": "recentComments",
        "community-feed": "communityFeed", "unread": "unreadCounts",
        "unread/mark": "unreadMark", "leaderboard": "leaderboard",
        "push/register": "pushRegister", "push/unregister": "pushUnregister",
        "push/status": "pushStatus", "push/test": "pushTest",
        "reset-password": "resetPassword", "verify-email": "verifyEmail",
        "verify/resend": "verifyResend", "account/standing": "accountStanding",
        "devices/revoke-others": "revokeOtherDevices", "bookmarks/import": "bookmarkImport",
        "upload/info": "uploadInfo", "upload/series": "uploadCreateSeries",
        "upload/page": "uploadPage", "upload/chapter": "uploadCreateChapter",
        "upload/chapter/update": "uploadUpdateChapter",
        "upload/publish-ready": "uploadPublishReady",
        "upload/chapter/delete": "uploadDeleteChapter",
        "upload/series/update": "uploadUpdateSeries",
        "upload/series/art": "uploadSeriesArt",
        "upload/character": "uploadCharacterSave",
        "upload/character/delete": "uploadCharacterDelete",
        "upload/candidates": "uploadSearchCandidates",
        "upload/series/delete": "uploadDeleteSeries",
        "admin/summary": "adminSummary", "admin/reports": "adminReports",
        "admin/reports/action": "adminReportAction",
        "admin/settings": "adminSettings",
        "admin/settings/save": "adminSaveSettings",
        "reset-info": "resetInfo", "app-auth/exchange": "appAuthExchange",
      };
      const op = OPS[route];
      if (!op) return json({ ok: false, message: "Unknown mobile endpoint." }, 404);
      const ip = server.requestIP(req)?.address || "unknown";
      if (!apiRateOk(ip))
        return json({ ok: false, message: "Too many requests. Wait a minute and try again." }, 429);
      let body: Record<string, unknown> = {};
      if (req.method === "POST") {
        const read = await readJsonCapped(req, ip, op === "uploadPage");
        if (read.status === 413)
          return json({ ok: false, message: "That request is too large." }, 413);
        if (read.status === 429)
          return json({ ok: false, message: "Too many large uploads at once. Wait a moment and try again." }, 429);
        body = (read.value || {}) as Record<string, unknown>;
      }
      const query = Object.fromEntries(url.searchParams.entries());
      const payload: Record<string, unknown> = { ...query, ...body };
      for (const k of ["seriesId", "chapterId", "commentId", "parentId", "progress", "id", "momentId", "listId", "groupId", "groupPostId", "communityPostId", "userId", "limit", "offset", "score", "yearMin", "yearMax", "chapterMin", "chapterMax", "postId", "pollId", "optionIdx", "optionIndex", "targetId", "pageIndex", "index", "number", "volume", "days", "utcOffsetMinutes", "activityLimit", "characterId", "year"])
        if (payload[k] !== undefined) payload[k] = Number(payload[k]) || 0;
      if (payload.id && !payload.seriesId && op === "series") payload.seriesId = payload.id;
      if (payload.id && !payload.chapterId && op === "chapter") payload.chapterId = payload.id;
      if (payload.id && !payload.userId && op === "profile") payload.userId = payload.id;
      if (payload.id && !payload.groupId && op === "group") payload.groupId = payload.id;
      const auth = req.headers.get("authorization") || "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      try {
        const def = (Actions as Record<string, any>).mobileApi;
        const result = await def.handler(
          makeCtx(ip, publicOrigin(req, url), googleBindOf(req)),
          def.request.parse({ op, token, payload: JSON.stringify(payload) }));
        let data: unknown = null;
        try { data = result.data ? JSON.parse(result.data) : null; } catch { data = result.data; }
        return json({ ok: result.ok, message: result.message, data }, result.status || 200);
      } catch (e) {
        return json({ ok: false, message: e instanceof Error ? e.message : "Mobile API failed." }, 500);
      }
    }

    if (url.pathname === "/actions" && req.method === "POST") {
      const ip = server.requestIP(req)?.address || "unknown";
      if (!apiRateOk(ip))
        return json({ ok: false, message: "Too many requests. Wait a minute and try again." }, 429);
      const read = await readJsonCapped(req, ip, true);
      if (read.status === 413)
        return json({ ok: false, message: "That request is too large." }, 413);
      if (read.status === 429)
        return json({ ok: false, message: "Too many large uploads at once. Wait a moment and try again." }, 429);
      const body = read.value as { action?: string; args?: unknown } | null;
      const def = body?.action ? (Actions as Record<string, any>)[body.action] : null;
      if (!def) return json({ ok: false, message: "Unknown action." }, 404);
      try {
        const args = def.request.parse(body!.args ?? {});
        const result = await def.handler(
          makeCtx(ip, publicOrigin(req, url), googleBindOf(req)), args);
        return json(result);
      } catch (e) {
        return json({ ok: false, message: e instanceof Error ? e.message : "Action failed." }, 500);
      }
    }

    if (url.pathname.startsWith("/blobs/")) {
      let key = "";
      try { key = decodeURIComponent(url.pathname.slice("/blobs/".length)); }
      catch { return new Response("Not found", { status: 404, headers: SECURITY_HEADERS }); }
      const path = localBlobPath(key);
      if (!path || !existsSync(path))
        return new Response("Not found", { status: 404, headers: SECURITY_HEADERS });
      const ext = path.slice(path.lastIndexOf(".")).toLowerCase();
      const inline = [".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext);
      return new Response(Bun.file(path), { headers: {
        ...SECURITY_HEADERS,
        "content-type": inline ? (MIME[ext] || "application/octet-stream") : "application/octet-stream",
        "content-disposition": inline ? "inline" : "attachment",
        // Uploaded files are inert when opened directly, even SVG/HTML.
        "content-security-policy": "default-src 'none'; sandbox",
        // Kunci blob selalu unik (UUID), jadi aman di-cache lama di HP:
        // cover/halaman chapter tidak diunduh ulang tiap kunjungan.
        "cache-control": "public, max-age=31536000, immutable",
      } });
    }

    // Static client (SPA fallback to index.html). Sibling-prefix safe:
    // the resolved path must be inside CLIENT_DIST, not merely share a
    // string prefix with it (client/dist-evil).
    let rel = "index.html";
    try { rel = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1)); }
    catch { rel = "index.html"; }
    const distBase = resolve(CLIENT_DIST);
    const filePath = resolve(distBase, "." + sep + normalize(rel));
    if (filePath.startsWith(distBase + sep) && existsSync(filePath) && statSync(filePath).isFile()) {
      const ext = filePath.slice(filePath.lastIndexOf("."));
      if (ext === ".html") {
        // index.html menunjuk bundle ber-hash terbaru: selalu revalidasi,
        // tapi ETag membuat revalidasi jadi 304 kecil, bukan unduh ulang.
        const st = statSync(filePath);
        const etag = '"' + st.size + "-" + Math.floor(st.mtimeMs) + '"';
        const headers = { ...SECURITY_HEADERS, "content-type": "text/html",
          "content-security-policy": APP_CSP, "cache-control": "no-cache", etag };
        if (req.headers.get("if-none-match") === etag)
          return new Response(null, { status: 304, headers });
        return new Response(Bun.file(filePath), { headers });
      }
      // Nama file hasil build selalu ber-hash konten, jadi isinya tidak
      // pernah berubah di URL yang sama: cache immutable setahun.
      return new Response(Bun.file(filePath), { headers: {
        ...SECURITY_HEADERS,
        "content-type": MIME[ext] || "application/octet-stream",
        "cache-control": "public, max-age=31536000, immutable",
      } });
    }
    // Aset yang hilang harus 404 beneran, bukan fallback HTML SPA:
    // bundle/gambar basi yang dibalas 200 text/html membuat browser
    // gagal parse diam-diam dan cache menyimpan HTML sebagai aset.
    // Hanya ekstensi aset dikenal; rute SPA (tanpa ekstensi) tetap
    // jatuh ke index.html di bawah.
    if (/\.(js|mjs|css|map|json|jpe?g|png|webp|gif|svg|ico|woff2?|ttf|mp4|webm)$/i.test(rel))
      return new Response("Not found", { status: 404, headers: {
        ...SECURITY_HEADERS, "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
      } });
    const index = join(CLIENT_DIST, "index.html");
    if (existsSync(index)) {
      const st = statSync(index);
      const etag = '"' + st.size + "-" + Math.floor(st.mtimeMs) + '"';
      const headers = { ...SECURITY_HEADERS, "content-type": "text/html",
        "cache-control": "no-cache", "content-security-policy": APP_CSP, etag };
      if (req.headers.get("if-none-match") === etag)
        return new Response(null, { status: 304, headers });
      return new Response(Bun.file(index), { headers });
    }
    return new Response("Client not built. Run: bun run build", { status: 500, headers: SECURITY_HEADERS });
}

console.log(isInstalled() ? `Suica running on http://${HOST}:${PORT}` : `Suica not installed yet — open http://localhost:${PORT}/install (bound to ${HOST})`);
