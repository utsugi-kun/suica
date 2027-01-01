// Cloud storage for uploads (self-host only): S3-compatible (AWS S3,
// Cloudflare R2, Backblaze B2, MinIO, ...) via manual SigV4 signing, and
// Bunny Storage via its HTTP API. No SDK dependency. When no provider is
// active/configured, uploads stay in local data/blobs (see index.ts).
// Stored DB value for a cloud object is its public URL; for a local object
// it is the plain blob key (e.g. "covers/3/uuid.jpg").

export type StorageProvider = "local" | "s3" | "bunny";

export interface StorageConfig {
  provider: StorageProvider;
  s3: {
    endpoint: string; region: string; bucket: string;
    accessKey: string; secretKey: string;
    publicBaseUrl: string; pathPrefix: string;
  };
  bunny: {
    zoneName: string; zonePassword: string;
    regionEndpoint: string; cdnHostname: string; pathPrefix: string;
  };
}

export const STORAGE_DEFAULTS: StorageConfig = {
  provider: "local",
  s3: { endpoint: "", region: "", bucket: "", accessKey: "", secretKey: "", publicBaseUrl: "", pathPrefix: "" },
  bunny: { zoneName: "", zonePassword: "", regionEndpoint: "", cdnHostname: "", pathPrefix: "" },
};

// Build the config from flat site-settings fields (same key names in the
// site_settings table and in actions.ts SiteSettings).
export function storageConfigFromFields(f: Record<string, string | undefined>): StorageConfig {
  const g = (k: string) => (f[k] || "").trim();
  const provider = g("storageProvider");
  return {
    provider: provider === "s3" || provider === "bunny" ? provider : "local",
    s3: {
      endpoint: g("storageS3Endpoint"), region: g("storageS3Region"),
      bucket: g("storageS3Bucket"), accessKey: g("storageS3AccessKey"),
      secretKey: g("storageS3SecretKey"), publicBaseUrl: g("storageS3PublicBaseUrl"),
      pathPrefix: cleanPrefix(g("storageS3PathPrefix")),
    },
    bunny: {
      zoneName: g("storageBunnyZoneName"), zonePassword: g("storageBunnyZonePassword"),
      regionEndpoint: g("storageBunnyRegionEndpoint"), cdnHostname: g("storageBunnyCdnHostname"),
      pathPrefix: cleanPrefix(g("storageBunnyPathPrefix")),
    },
  };
}

export function cleanPrefix(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").replace(/\/{2,}/g, "/")
    .split("/").filter((seg) => seg && seg !== "." && seg !== "..").join("/");
}

export const isCloudStored = (stored: string) => /^https?:\/\//i.test(stored);

export function s3Configured(c: StorageConfig): boolean {
  return !!(c.s3.bucket && c.s3.accessKey && c.s3.secretKey && (c.s3.endpoint || c.s3.region));
}
export function bunnyConfigured(c: StorageConfig): boolean {
  // The CDN pull-zone hostname is required: without it there is no public
  // URL to store, and the storage endpoint itself needs the zone password.
  return !!(c.bunny.zoneName && c.bunny.zonePassword && c.bunny.cdnHostname);
}
export function providerConfigured(c: StorageConfig, p: "s3" | "bunny"): boolean {
  return p === "s3" ? s3Configured(c) : bunnyConfigured(c);
}
// The provider new uploads go to, or null for local (disabled, or the
// selected provider is still missing required fields).
export function activeCloud(c: StorageConfig): "s3" | "bunny" | null {
  if (c.provider === "local") return null;
  return providerConfigured(c, c.provider) ? c.provider : null;
}
export function activeCloudProblem(c: StorageConfig): string | null {
  if (c.provider === "local" || providerConfigured(c, c.provider)) return null;
  return c.provider === "s3"
    ? "S3 storage is selected but incomplete (bucket, access key, secret key, and endpoint or region are required)"
    : "Bunny storage is selected but incomplete (zone name, zone password, and CDN pull zone hostname are required)";
}

const trimSlash = (u: string) => u.replace(/\/+$/, "");
function withScheme(u: string): string {
  const v = trimSlash(u.trim());
  if (/^https?:\/\//i.test(v)) return v;
  // Bare public hosts are https even with a port (audit #51: kredensial
  // storage tidak boleh turun ke plaintext hanya karena ada :443/:8443).
  // Plain http hanya loopback/LAN (MinIO lokal) atau skema yang memang
  // diketik admin secara eksplisit.
  const host = v.split("/")[0]!.toLowerCase();
  const local = /^(localhost|127\.|192\.168\.|10\.|\[::1\])/.test(host)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host.endsWith(".local")
    || host.endsWith(".local:") || /\.local:\d+$/.test(host);
  return (local ? "http://" : "https://") + v;
}
// Baca body respons provider dengan batas byte (audit #53).
async function readCapped(res: Response, maxBytes: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = []; let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return new TextDecoder().decode(
        Uint8Array.from(chunks.flatMap((c) => [...c])).slice(0, maxBytes));
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total); let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return new TextDecoder().decode(out);
}
const encodeKeyPath = (key: string) => key.split("/").map(encodeURIComponent).join("/");

function s3Endpoint(c: StorageConfig): string {
  if (c.s3.endpoint) return withScheme(c.s3.endpoint);
  const region = /^[a-z0-9-]+$/i.test(c.s3.region) ? c.s3.region : "us-east-1";
  return "https://s3." + region + ".amazonaws.com";
}
// Hosts that must never receive storage credentials or probe fetches.
const METADATA_HOSTS = new Set([
  "169.254.169.254", "169.254.170.2", "169.254.170.23",
  "metadata.google.internal", "metadata.goog",
  "100.100.100.200", "fd00:ec2::254",
]);
export function isMetadataHost(hostname: string): boolean {
  // Normalisasi trailing-dot + bracket IPv6 (audit #52):
  // metadata.google.internal. dan [fd00:ec2::254] tetap terblokir.
  const h = hostname.toLowerCase().trim()
    .replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  return METADATA_HOSTS.has(h);
}
function hostOf(value: string): string {
  if (!value.trim()) return "";
  try { return new URL(withScheme(value)).host.toLowerCase(); } catch { return ""; }
}
// Storage Test must not exfiltrate the saved secret: if the admin typed a
// different endpoint/public host (or bucket/zone) than the saved one, the
// matching secret has to be re-entered for that target instead of falling
// back to the stored one. Metadata hosts are always blocked; a private /
// localhost MinIO endpoint is allowed only as an explicit override with
// the secret re-entered (or as the already-saved configuration).
export function assertStorageTestOverrides(
  stored: Record<string, string>, overrides: Record<string, string>,
): void {
  const originOf = (value: string) => {
    if (!value.trim()) return "";
    try { return new URL(withScheme(value)).origin.toLowerCase(); }
    catch { return ""; }
  };
  // Skema ikut dibandingkan (audit #51): https -> http di host yang
  // sama tetap butuh secret diketik ulang.
  const changed = (key: string) => {
    const v = (overrides[key] || "").trim();
    return !!v && originOf(v) !== originOf(stored[key] || "");
  };
  const secretTyped = (key: string) => !!(overrides[key] || "").trim();
  for (const key of ["storageS3Endpoint", "storageS3PublicBaseUrl",
    "storageBunnyRegionEndpoint", "storageBunnyCdnHostname"]) {
    const v = (overrides[key] || "").trim();
    if (!v) continue;
    let hostname = "";
    try { hostname = new URL(withScheme(v)).hostname; } catch {
      throw new Error(key + " is not a valid hostname or URL.");
    }
    if (isMetadataHost(hostname))
      throw new Error(key + " points at a cloud metadata address, which is blocked.");
  }
  // Region picks the AWS endpoint host when no endpoint is typed.
  const regionChanged = !!(overrides.storageS3Region || "").trim()
    && (overrides.storageS3Region || "").trim() !== (stored.storageS3Region || "").trim()
    && !(overrides.storageS3Endpoint || "").trim() && !(stored.storageS3Endpoint || "").trim();
  if ((changed("storageS3Endpoint") || changed("storageS3PublicBaseUrl") || regionChanged)
    && !secretTyped("storageS3SecretKey"))
    throw new Error("The S3 endpoint/public host changed from the saved settings, so the saved secret key will not be sent to it. Re-enter the S3 secret key for this test, or save the new settings first.");
  if ((changed("storageBunnyRegionEndpoint") || changed("storageBunnyCdnHostname"))
    && !secretTyped("storageBunnyZonePassword"))
    throw new Error("The Bunny endpoint/CDN host changed from the saved settings, so the saved zone password will not be sent to it. Re-enter the zone password for this test, or save the new settings first.");
  const bucketChanged = !!(overrides.storageS3Bucket || "").trim()
    && (overrides.storageS3Bucket || "").trim() !== (stored.storageS3Bucket || "").trim();
  if (bucketChanged && changed("storageS3Endpoint") && !secretTyped("storageS3SecretKey"))
    throw new Error("Re-enter the S3 secret key to test a different bucket on a different endpoint.");
  const zoneChanged = !!(overrides.storageBunnyZoneName || "").trim()
    && (overrides.storageBunnyZoneName || "").trim() !== (stored.storageBunnyZoneName || "").trim();
  if (zoneChanged && !secretTyped("storageBunnyZonePassword"))
    throw new Error("The Bunny zone name changed from the saved settings, so the saved zone password will not be used for it. Re-enter the zone password for this test.");
}
function bunnyEndpoint(c: StorageConfig): string {
  return c.bunny.regionEndpoint ? withScheme(c.bunny.regionEndpoint) : "https://storage.bunnycdn.com";
}
function objectKey(c: StorageConfig, p: "s3" | "bunny", key: string): string {
  const prefix = p === "s3" ? c.s3.pathPrefix : c.bunny.pathPrefix;
  return prefix ? prefix + "/" + key : key;
}

export function publicUrlFor(c: StorageConfig, p: "s3" | "bunny", key: string): string {
  const obj = encodeKeyPath(objectKey(c, p, key));
  if (p === "bunny") return withScheme(c.bunny.cdnHostname) + "/" + obj;
  if (c.s3.publicBaseUrl) return withScheme(c.s3.publicBaseUrl) + "/" + obj;
  // Derived public URL (path-style). Works when the bucket is public;
  // R2 needs a public base URL (r2.dev or a custom domain) instead.
  return s3Endpoint(c) + "/" + encodeURIComponent(c.s3.bucket) + "/" + obj;
}

// ---------- SigV4 (S3) ----------
async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const buf = await crypto.subtle.digest("SHA-256", bytes as any);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hmac(key: Uint8Array | string, msg: string): Promise<Uint8Array> {
  const raw = typeof key === "string" ? new TextEncoder().encode(key) : key;
  const k = await crypto.subtle.importKey("raw", raw as any, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)));
}

async function s3Request(
  c: StorageConfig, method: string, objKey: string,
  body?: Uint8Array, contentType?: string,
): Promise<Response> {
  const endpoint = s3Endpoint(c);
  const url = new URL(endpoint + "/" + encodeURIComponent(c.s3.bucket) + "/" + encodeKeyPath(objKey));
  const region = c.s3.region || "us-east-1";
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = await sha256Hex(body ?? new Uint8Array(0));
  const headers: Record<string, string> = {
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  if (contentType) headers["content-type"] = contentType;
  const signedHeaders = Object.keys(headers).sort().join(";");
  const canonicalHeaders = Object.keys(headers).sort().map((k) => k + ":" + headers[k]!.trim() + "\n").join("");
  const canonicalRequest = [method, url.pathname, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const scope = dateStamp + "/" + region + "/s3/aws4_request";
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256Hex(canonicalRequest)].join("\n");
  let k = await hmac("AWS4" + c.s3.secretKey, dateStamp);
  k = await hmac(k, region); k = await hmac(k, "s3"); k = await hmac(k, "aws4_request");
  const signature = [...await hmac(k, stringToSign)].map((b) => b.toString(16).padStart(2, "0")).join("");
  headers.authorization =
    "AWS4-HMAC-SHA256 Credential=" + c.s3.accessKey + "/" + scope +
    ", SignedHeaders=" + signedHeaders + ", Signature=" + signature;
  // Redirect tidak diikuti (audit #62): target redirect tidak pernah
  // divalidasi ulang, dan header kredensial tidak boleh bocor ke host
  // lain. Endpoint storage yang benar tidak me-redirect API-nya.
  return fetch(url.toString(), {
    method, headers, body: body as any, redirect: "error",
    signal: AbortSignal.timeout(60000),
  });
}

// ---------- Bunny Storage ----------
function bunnyRequest(
  c: StorageConfig, method: string, objKey: string,
  body?: Uint8Array, contentType?: string,
): Promise<Response> {
  const url = bunnyEndpoint(c) + "/" + encodeURIComponent(c.bunny.zoneName) + "/" + encodeKeyPath(objKey);
  const headers: Record<string, string> = { AccessKey: c.bunny.zonePassword };
  if (contentType) headers["content-type"] = contentType;
  return fetch(url, { method, headers, body: body as any, redirect: "error", signal: AbortSignal.timeout(60000) });
}

async function expectOk(res: Response, what: string): Promise<void> {
  if (res.ok) { await res.body?.cancel().catch(() => undefined); return; }
  const text = await readCapped(res, 8192).catch(() => "");
  throw new Error(what + " failed (" + res.status + ")" + (text ? ": " + text.replace(/\s+/g, " ").slice(0, 200) : ""));
}

// Upload one object to a specific provider. Throws on failure (no fallback
// here — the caller decides). Returns the public URL to store in the DB.
export async function putToProvider(
  c: StorageConfig, p: "s3" | "bunny", key: string, bytes: Uint8Array, contentType?: string,
): Promise<string> {
  const obj = objectKey(c, p, key);
  const res = p === "s3"
    ? await s3Request(c, "PUT", obj, bytes, contentType || "application/octet-stream")
    : await bunnyRequest(c, "PUT", obj, bytes, contentType || "application/octet-stream");
  await expectOk(res, (p === "s3" ? "S3" : "Bunny") + " upload");
  return publicUrlFor(c, p, key);
}

// Which provider a stored public URL belongs to (by host), if recognisable.
function providerOfUrl(c: StorageConfig, stored: string): "s3" | "bunny" | null {
  let host = "";
  try { host = new URL(stored).host.toLowerCase(); } catch { return null; }
  const hosts = (u: string) => { try { return u ? new URL(withScheme(u)).host.toLowerCase() : ""; } catch { return ""; } };
  if (host && host === hosts(c.bunny.cdnHostname)) return "bunny";
  if (host && (host === hosts(c.s3.publicBaseUrl) || host === hosts(s3Endpoint(c)))) return "s3";
  return null;
}

// Recover the object key (prefix + logical key) from a stored public URL.
function objectKeyFromUrl(c: StorageConfig, p: "s3" | "bunny", stored: string): string {
  let path = "";
  try { path = decodeURIComponent(new URL(stored).pathname).replace(/^\/+/, ""); } catch { return stored; }
  const base = p === "bunny" ? c.bunny.cdnHostname : c.s3.publicBaseUrl;
  if (base) {
    try {
      const basePath = decodeURIComponent(new URL(withScheme(base)).pathname).replace(/^\/+|\/+$/g, "");
      if (basePath && (path === basePath || path.startsWith(basePath + "/")))
        path = path.slice(basePath.length).replace(/^\/+/, "");
    } catch { /* keep path */ }
  } else if (p === "s3" && c.s3.bucket && path.startsWith(c.s3.bucket + "/")) {
    path = path.slice(c.s3.bucket.length + 1);
  }
  return path;
}

// A stored URL may only address objects under the configured prefix (when
// one is set) and never with traversal segments.
function checkedObjectKey(c: StorageConfig, p: "s3" | "bunny", stored: string): string {
  const obj = objectKeyFromUrl(c, p, stored);
  if (!obj || obj.split("/").some((seg) => seg === ".." || seg === "." || seg.includes("\\")))
    throw new Error("Refusing to address a cloud object with an unsafe key.");
  const prefix = p === "s3" ? c.s3.pathPrefix : c.bunny.pathPrefix;
  if (prefix && obj !== prefix && !obj.startsWith(prefix + "/"))
    throw new Error("Refusing to address a cloud object outside the configured path prefix.");
  return obj;
}

async function deleteFromProvider(c: StorageConfig, p: "s3" | "bunny", stored: string): Promise<void> {
  const obj = checkedObjectKey(c, p, stored);
  const res = p === "s3" ? await s3Request(c, "DELETE", obj) : await bunnyRequest(c, "DELETE", obj);
  // 404 = already gone; deleting is best-effort cleanup.
  if (res.status === 404) { await res.body?.cancel().catch(() => undefined); return; }
  await expectOk(res, (p === "s3" ? "S3" : "Bunny") + " delete");
}

// Delete a cloud object by its stored public URL. Tries the provider the
// URL belongs to; if the host is unknown (settings changed since upload),
// tries every configured provider. Throws only if all attempts fail.
export async function deleteCloudObject(c: StorageConfig, stored: string): Promise<void> {
  // Unknown host = not one of this site's configured clouds. Never guess a
  // provider for it: a crafted stored URL must not turn into a signed
  // DELETE against an arbitrary bucket/object.
  const known = providerOfUrl(c, stored);
  if (!known) throw new Error("Refusing to delete a cloud object on an unconfigured host.");
  if (!providerConfigured(c, known)) throw new Error(known + " is not configured");
  await deleteFromProvider(c, known, stored);
}

export async function cloudObjectSize(c: StorageConfig, stored: string): Promise<number | null> {
  const known = providerOfUrl(c, stored);
  if (!known || !providerConfigured(c, known)) return null;
  try {
    const obj = checkedObjectKey(c, known, stored);
    const res = known === "s3" ? await s3Request(c, "HEAD", obj) : await bunnyRequest(c, "HEAD", obj);
    const len = Number(res.headers.get("content-length"));
    await res.body?.cancel().catch(() => undefined);
    if (res.ok && Number.isFinite(len) && len >= 0) return len;
    if (known === "bunny") {
      // Some Bunny region endpoints answer HEAD poorly; fall back to a
      // GET on the configured storage endpoint (body cancelled, not read).
      const get = await bunnyRequest(c, "GET", obj);
      const glen = Number(get.headers.get("content-length"));
      await get.body?.cancel().catch(() => undefined);
      if (get.ok && Number.isFinite(glen) && glen >= 0) return glen;
    }
  } catch { /* missing or unsafe key */ }
  return null;
}

// Cache-busting query so a CDN edge that cached a 404 for a just-uploaded
// object (Bunny pull zones do this while replication catches up) cannot
// mask the real origin answer during verification.
export function cacheBusted(url: string): string {
  return url + (url.includes("?") ? "&" : "?") + "suica-probe=" + crypto.randomUUID();
}

// Verify a public URL serves the object (HEAD, then GET). Used after
// migration uploads before the local copy is removed.
export async function verifyPublicUrl(url: string): Promise<boolean> {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || isMetadataHost(u.hostname)) return false;
  } catch { return false; }
  for (const method of ["HEAD", "GET"] as const) {
    try {
      const res = await fetch(cacheBusted(url), { method, redirect: "error", signal: AbortSignal.timeout(20000) });
      const ok = res.ok;
      await res.body?.cancel().catch(() => undefined);
      if (ok) return true;
    } catch { /* try next */ }
  }
  return false;
}

// Authenticated read-back of a just-uploaded object, straight from the
// provider API. Distinguishes "upload landed in the zone/bucket" from
// "the public CDN hostname serves that zone/bucket".
async function readBackFromProvider(
  c: StorageConfig, p: "s3" | "bunny", key: string,
): Promise<string | null> {
  try {
    const obj = objectKey(c, p, key);
    const res = p === "s3" ? await s3Request(c, "GET", obj) : await bunnyRequest(c, "GET", obj);
    if (!res.ok) { await res.body?.cancel().catch(() => undefined); return null; }
    return await readCapped(res, 65536);
  } catch { return null; }
}

export interface StorageTestResult {
  ok: boolean; provider: "s3" | "bunny"; message: string;
  steps: string[]; publicUrl: string;
}

// Probe: upload a small text file, fetch its public URL without auth and
// check the content, then delete the probe object.
export async function testProvider(c: StorageConfig, p: "s3" | "bunny"): Promise<StorageTestResult> {
  const label = p === "s3" ? "S3" : "Bunny";
  const steps: string[] = [];
  if (!providerConfigured(c, p)) {
    return {
      ok: false, provider: p, publicUrl: "", steps,
      message: label + " is not fully configured yet. Fill in all required fields, save, then test again.",
    };
  }
  for (const raw of p === "s3" ? [c.s3.endpoint, c.s3.publicBaseUrl] : [c.bunny.regionEndpoint, c.bunny.cdnHostname]) {
    if (raw && isMetadataHost((() => { try {
      return new URL(withScheme(raw)).hostname; } catch { return ""; } })()))
      return { ok: false, provider: p, publicUrl: "", steps, message: label + " endpoint points at a cloud metadata address, which is blocked." };
  }
  const token = "suica-storage-probe-" + crypto.randomUUID();
  const key = "storage-probe/" + crypto.randomUUID() + ".txt";
  let publicUrl = "";
  try {
    publicUrl = await putToProvider(c, p, key, new TextEncoder().encode(token + "\n"), "text/plain");
    steps.push("Probe uploaded to " + label + ".");
  } catch (e) {
    return {
      ok: false, provider: p, publicUrl, steps,
      message: label + " probe upload failed: " + (e instanceof Error ? e.message : String(e)),
    };
  }
  // Read the probe back through the provider API first: if this succeeds
  // the upload path/zone is right and any public failure is the CDN
  // hostname not serving this zone (or replication still catching up).
  const readBack = await readBackFromProvider(c, p, key);
  const readBackOk = !!readBack && readBack.includes(token);
  steps.push(readBackOk
    ? "Probe read back from " + label + " " +
      (p === "bunny" ? "zone \"" + c.bunny.zoneName + "\"" : "bucket \"" + c.s3.bucket + "\"") + "."
    : "Probe could not be read back from " + label + " — check the " +
      (p === "bunny" ? "zone name and region endpoint match the zone's main region."
                     : "bucket and endpoint/region."));
  let publicOk = false;
  let publicDetail = "";
  // Bunny replication + pull-zone propagation can lag a few seconds after
  // upload (or after Save Origin), and edges may cache the first 404 —
  // cache-bust every attempt and back off for ~20s total.
  for (const delayMs of [0, 1000, 3000, 6000, 10000]) {
    if (publicOk) break;
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    try {
      const res = await fetch(cacheBusted(publicUrl), { redirect: "error", signal: AbortSignal.timeout(20000) });
      const text = await readCapped(res, 65536).catch(() => "");
      publicOk = res.ok && text.includes(token);
      publicDetail = res.ok
        ? (publicOk ? "" : "public URL answered but with unexpected content")
        : "public URL answered " + res.status;
    } catch (e) {
      publicDetail = "public URL could not be fetched (" + (e instanceof Error ? e.message : String(e)) + ")";
    }
  }
  steps.push(publicOk
    ? "Public URL verified: " + publicUrl
    : "Public URL check failed: " + publicDetail + " (" + publicUrl + "). " +
      (p === "s3"
        ? "Make the bucket public or set a Public base URL / CDN that serves the bucket (R2: enable the r2.dev subdomain or a custom domain)."
        : "The probe exists in zone \"" + c.bunny.zoneName + "\" but hostname \"" +
          hostOf(c.bunny.cdnHostname) + "\" does not serve it. In Bunny, open that pull zone → Origin, " +
          "set Origin type to Storage Zone \"" + c.bunny.zoneName + "\", click Save Origin, wait a minute, " +
          "purge the pull zone cache, then test again. Also confirm the zone name above is exactly the " +
          "storage zone the pull zone points at (not just the pull zone's name)."));
  try {
    await deleteCloudObject(c, publicUrl);
    steps.push("Probe object deleted.");
  } catch (e) {
    steps.push("Probe object could not be deleted (" + (e instanceof Error ? e.message : String(e)) +
      "); remove " + key + " manually.");
  }
  return {
    ok: publicOk, provider: p, publicUrl, steps,
    message: publicOk
      ? label + " storage works: probe uploaded, public URL verified, probe deleted."
      : label + " upload works, but the public URL is not readable yet. " + steps[2],
  };
}

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  gif: "image/gif", svg: "image/svg+xml", txt: "text/plain",
};
export function mimeForKey(key: string): string {
  const ext = key.split(".").pop()?.toLowerCase() || "";
  return MIME_BY_EXT[ext] || "application/octet-stream";
}
