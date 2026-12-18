// Suica self-host server (Bun + SQLite).
// First run: open /install — WordPress-style wizard (requirements check,
// database, site name, admin account, migrations, lock). The database
// starts completely empty: no dummy series, users, or comments are seeded.
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, unlinkSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { Actions } from "./actions";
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

// Same password hash the app itself uses (see actions.ts).
function hash(p: string) { let h = 5381; for (let i = 0; i < 200; i++) { for (const c of p) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; } return "h" + h.toString(36); }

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

function makeCtx(): Ctx {
  const cfg = readConfig()!;
  const { db } = openDb(cfg.dbPath);
  return {
    db: () => db as never,
    blobs: {
      async put(key, bytes) {
        const path = join(BLOB_DIR, normalize(key));
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, bytes);
      },
      async getUrl(key) { return "/blobs/" + key; },
      async delete(key) { try { unlinkSync(join(BLOB_DIR, normalize(key))); } catch { /* already gone */ } },
      async size(key) {
        try { return statSync(join(BLOB_DIR, normalize(key))).size; } catch { return null; }
      },
    },
    invalidateQueries() { /* self-host: clients refetch on their own */ },
  };
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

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
<label>Admin password (min. 6 characters)</label><input id="password" type="password" autocomplete="new-password">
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

function resolveDbPath(input: string): string {
  const p = (input || "data/suica.db").trim();
  return p.startsWith("/") ? p : join(ROOT, p);
}

async function handleInstall(req: Request, url: URL): Promise<Response> {
  if (isInstalled()) return json({ ok: false, message: "Suica is already installed. The installer is locked." }, 403);
  if (url.pathname === "/install" && req.method === "GET")
    return new Response(INSTALL_HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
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
    if (username.length < 3 || username.length > 30) return json({ ok: false, message: "Admin username must be 3–30 characters." }, 400);
    if (!email.includes("@")) return json({ ok: false, message: "Enter a valid admin email address." }, 400);
    if (password.length < 6) return json({ ok: false, message: "Admin password must be at least 6 characters." }, 400);
    const bad = requirements().filter((r) => !r.ok);
    if (bad.length) return json({ ok: false, message: "Requirements not met: " + bad.map((r) => r.name).join(", ") }, 400);
    try {
      const dbPath = resolveDbPath(body.dbPath || "");
      const { sqlite } = openDb(dbPath); // runs migrations on an empty database
      const existing = sqlite.query("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as { n: number };
      if (existing.n > 0) return json({ ok: false, message: "This database already has an admin account. Refusing to reinstall over it." }, 409);
      sqlite.query("INSERT INTO users (username, email, pass_hash, role, hue, exp, created_at) VALUES (?, ?, ?, 'admin', 265, 100, ?)")
        .run(username, email, hash(password), Date.now());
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

Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/install")) return handleInstall(req, url);
    if (!isInstalled()) return Response.redirect(new URL("/install", url).toString(), 307);

    if (url.pathname === "/actions" && req.method === "POST") {
      const body = await req.json().catch(() => null) as { action?: string; args?: unknown } | null;
      const def = body?.action ? (Actions as Record<string, any>)[body.action] : null;
      if (!def) return json({ ok: false, message: "Unknown action." }, 404);
      try {
        const args = def.request.parse(body!.args ?? {});
        const result = await def.handler(makeCtx(), args);
        return json(result);
      } catch (e) {
        return json({ ok: false, message: e instanceof Error ? e.message : "Action failed." }, 500);
      }
    }

    if (url.pathname.startsWith("/blobs/")) {
      const path = join(BLOB_DIR, normalize(decodeURIComponent(url.pathname.slice("/blobs/".length))));
      if (!path.startsWith(BLOB_DIR) || !existsSync(path)) return new Response("Not found", { status: 404 });
      return new Response(Bun.file(path));
    }

    // Static client (SPA fallback to index.html)
    const rel = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
    const filePath = join(CLIENT_DIST, normalize(rel));
    if (filePath.startsWith(CLIENT_DIST) && existsSync(filePath)) {
      const ext = filePath.slice(filePath.lastIndexOf("."));
      return new Response(Bun.file(filePath), { headers: { "content-type": MIME[ext] || "application/octet-stream" } });
    }
    const index = join(CLIENT_DIST, "index.html");
    if (existsSync(index)) return new Response(Bun.file(index), { headers: { "content-type": "text/html" } });
    return new Response("Client not built. Run: bun run build", { status: 500 });
  },
});

console.log(isInstalled() ? `Suica running on http://localhost:${PORT}` : `Suica not installed yet — open http://localhost:${PORT}/install`);
