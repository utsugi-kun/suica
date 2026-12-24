// Router URL shareable Suica: memetakan state `view` App ke path asli
// (History API) dan sebaliknya, supaya link bisa dibagikan dan dibuka
// langsung (deep link). Desain ini portabel untuk hosted: cukup sediakan
// lookup publicId dari data bootstrap yang sama.
//
// Series/chapter/grup/post/list/user memakai ID publik acak (opaque,
// kolom public_id di DB, 16 karakter base62): /series/<publicId>,
// /series/<publicId>/chapter/<publicId>. Bukan slug judul dan bukan id
// numerik internal. Link lama numerik (/series/123, juga bentuk slug
// lama /series/123-judul) tetap di-parse sebagai view legacy; App
// me-resolve-nya ke entitas yang sama lalu replaceState ke URL opaque.

export interface RouteView {
  name: string;
  // Id numerik internal (view hasil resolve / legacy numerik).
  id?: number | string;
  seriesId?: number;
  chapterId?: number;
  groupId?: number;
  section?: string;
  // ID publik opaque dari URL yang belum di-resolve ke id numerik:
  // publicId = entitas utama view (series/group/post/list/user, atau
  // series pada reader), chapterPublicId = chapter pada reader,
  // groupPublicId = grup pada groupPost.
  publicId?: string;
  chapterPublicId?: string;
  groupPublicId?: string;
}

export type PublicIdKind = "series" | "chapter" | "group" | "groupPost" | "list" | "user" | "communityPost";

// Lookup publicId dari data yang sudah dimuat App (id numerik -> opaque).
// Boleh berupa objek per-jenis, atau satu fungsi (jenis, id) => publicId.
export type RouteLookup =
  | {
      seriesPublicId?: (id: number) => string | undefined | null;
      chapterPublicId?: (id: number) => string | undefined | null;
      groupPublicId?: (id: number) => string | undefined | null;
      groupPostPublicId?: (id: number) => string | undefined | null;
      listPublicId?: (id: number) => string | undefined | null;
      userPublicId?: (id: number) => string | undefined | null;
      communityPostPublicId?: (id: number) => string | undefined | null;
    }
  | ((kind: PublicIdKind, id: number) => string | undefined | null);

// Section profil yang dikenal App (PROFILE_SECTIONS di App.tsx).
// Slug URL = slugify(section), mis. "Public profile" -> public-profile.
export const PROFILE_SECTIONS = [
  "Overview", "Statistics", "Public profile", "Settings", "Integrations",
  "Developers", "Account standing", "Premium", "Preferences", "Experiments",
  "Badges", "Bookmarks", "My lists", "My groups", "Saved lists", "Saved",
  "Moments", "Saved media", "Offline library", "History", "Liked chapters",
  "Favorite characters", "Notifications", "My comments", "My posts",
  "Blocked users", "Sign out",
] as const;

// Dokumen statis App (DOCS di App.tsx); URL-nya huruf kecil: /doc/rules.
export const DOC_IDS = ["Rules", "Guide", "Privacy", "Changelog", "Install"] as const;

// Ubah teks bebas jadi slug URL aman (hanya untuk section profil & doc,
// bukan untuk entitas): huruf kecil, aksen dibuang, selain a-z0-9 jadi "-".
export function slugify(text: string | undefined | null): string {
  if (!text) return "";
  return String(text)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

// Segmen URL adalah publicId opaque bila 12-32 karakter alfanumerik
// (server membuat 16 karakter base62). Id numerik legacy jauh lebih
// pendek dari itu, jadi keduanya tidak tertukar.
export function isOpaqueId(segment: string | undefined | null): boolean {
  return !!segment && /^[A-Za-z0-9]{12,32}$/.test(segment);
}

// Ambil publicId dari lookup; kosong bila data belum termuat / tak ada.
function lookupPublicId(
  lookup: RouteLookup | undefined,
  kind: PublicIdKind,
  id: number | string | undefined,
): string {
  if (!lookup || id == null || !Number.isFinite(Number(id))) return "";
  try {
    const raw =
      typeof lookup === "function"
        ? lookup(kind, Number(id))
        : kind === "series"
          ? lookup.seriesPublicId?.(Number(id))
          : kind === "chapter"
            ? lookup.chapterPublicId?.(Number(id))
            : kind === "group"
              ? lookup.groupPublicId?.(Number(id))
              : kind === "groupPost"
                ? lookup.groupPostPublicId?.(Number(id))
                : kind === "list"
                  ? lookup.listPublicId?.(Number(id))
                  : kind === "communityPost"
                    ? lookup.communityPostPublicId?.(Number(id))
                    : lookup.userPublicId?.(Number(id));
    return raw && isOpaqueId(raw) ? raw : "";
  } catch {
    return ""; // lookup gagal tidak boleh menggagalkan navigasi
  }
}

// Segmen entitas untuk path: publicId opaque bila diketahui; bila belum
// (data belum termuat) jatuh ke id numerik legacy, yang nanti di-
// replaceState App ke URL opaque begitu data tiba.
function entitySegment(
  lookup: RouteLookup | undefined,
  kind: PublicIdKind,
  numericId: number | string | undefined,
  knownPublicId?: string,
): string {
  return knownPublicId || lookupPublicId(lookup, kind, numericId) || String(numericId ?? "");
}

// View -> path. View tak dikenal / notFound jatuh ke "/" (beranda).
export function pathForView(view: RouteView, lookup?: RouteLookup): string {
  if (!view || typeof view.name !== "string") return "/";
  switch (view.name) {
    case "home":
      return "/";
    case "explore":
      return "/explore";
    case "foryou":
      return "/for-you";
    case "series":
      return view.id != null || view.publicId
        ? `/series/${entitySegment(lookup, "series", view.id, view.publicId)}`
        : "/";
    // Edit Series: /series/<publicId>/edit (form metadata + karakter).
    case "seriesEdit":
      return view.id != null || view.publicId
        ? `/series/${entitySegment(lookup, "series", view.id, view.publicId)}/edit`
        : "/";
    case "reader": {
      const chapter = entitySegment(lookup, "chapter", view.chapterId, view.chapterPublicId);
      if (!chapter) return "/";
      const series = entitySegment(lookup, "series", view.seriesId, view.publicId);
      // Tanpa series yang diketahui, chapter tetap bisa dibuka sendiri.
      return series ? `/series/${series}/chapter/${chapter}` : `/chapter/${chapter}`;
    }
    case "groups":
      return "/groups";
    case "group":
      return view.id != null || view.publicId
        ? `/group/${entitySegment(lookup, "group", view.id, view.publicId)}`
        : "/groups";
    case "groupPost": {
      const post = entitySegment(lookup, "groupPost", view.id, view.publicId);
      const group = entitySegment(lookup, "group", view.groupId, view.groupPublicId);
      return post && group ? `/group/${group}/post/${post}` : "/groups";
    }
    case "lists":
      return "/lists";
    case "list":
      return view.id != null || view.publicId
        ? `/list/${entitySegment(lookup, "list", view.id, view.publicId)}`
        : "/lists";
    case "community":
      return "/community";
    // Detail post forum komunitas: /community/post/<publicId>.
    case "communityPost":
      return view.id != null || view.publicId
        ? `/community/post/${entitySegment(lookup, "communityPost", view.id, view.publicId)}`
        : "/community";
    case "leaderboard":
      return "/leaderboard";
    case "premium":
      return "/premium";
    case "feedback":
      return "/feedback";
    case "upload":
      return "/upload";
    case "seriesRequest":
      return "/request-series";
    case "admin":
      return "/admin";
    case "resetPassword":
      return "/reset-password";
    case "verifyEmail":
      return "/verify-email";
    case "profile": {
      // Overview adalah section bawaan: /profile saja, tanpa slug.
      const section = view.section || "Overview";
      return section === "Overview" ? "/profile" : `/profile/${slugify(section)}`;
    }
    case "userProfile":
      return view.id != null || view.publicId
        ? `/user/${entitySegment(lookup, "user", view.id, view.publicId)}`
        : "/";
    case "doc":
      return view.id != null ? `/doc/${slugify(String(view.id))}` : "/";
    default:
      return "/";
  }
}

// Klasifikasi segmen entitas dari URL: opaque, legacy numerik
// ("123" / "123-slug-lama"), atau tidak valid (null).
type EntityRef = { publicId: string } | { numericId: number };
function parseEntitySegment(segment: string | undefined): EntityRef | null {
  if (!segment) return null;
  if (isOpaqueId(segment)) return { publicId: segment };
  const m = /^(\d{1,11})(?:-.*)?$/.exec(segment);
  if (!m) return null;
  const id = Number(m[1]);
  return Number.isSafeInteger(id) && id > 0 ? { numericId: id } : null;
}

// Path -> view, atau null bila path tidak dikenal (App menampilkan 404).
// View entitas opaque membawa publicId (belum di-resolve); view legacy
// numerik membawa id numerik. Query string/hash diabaikan, slash di
// akhir ditoleransi.
export function parsePath(pathname: string): RouteView | null {
  if (typeof pathname !== "string") return null;
  const clean = pathname.split(/[?#]/)[0] || "/";
  let segments: string[];
  try {
    segments = clean.split("/").filter(Boolean).map((s) => decodeURIComponent(s));
  } catch {
    return null; // persen-encoding rusak -> anggap tidak dikenal
  }
  if (segments.length === 0) return { name: "home" };
  const [head, a, b, c] = segments as [string, string?, string?, string?];
  const lower = head.toLowerCase();

  // Rute satu segmen tanpa parameter.
  if (segments.length === 1) {
    switch (lower) {
      case "explore": return { name: "explore" };
      case "for-you":
      case "foryou": return { name: "foryou" };
      case "groups": return { name: "groups" };
      case "lists": return { name: "lists" };
      case "community": return { name: "community" };
      case "leaderboard": return { name: "leaderboard" };
      case "premium": return { name: "premium" };
      case "feedback": return { name: "feedback" };
      case "upload": return { name: "upload" };
      case "request-series":
      case "series-request": return { name: "seriesRequest" };
      case "admin": return { name: "admin" };
      // Link reset password dari email: /reset-password?token=...
      case "reset-password": return { name: "resetPassword" };
      // Link verifikasi email: /verify-email + token di query.
      case "verify-email": return { name: "verifyEmail" };
      case "profile": return { name: "profile", section: "Overview" };
      default: return null;
    }
  }

  if (lower === "series") {
    const series = parseEntitySegment(a);
    if (!series) return null;
    if (segments.length === 2)
      return "publicId" in series
        ? { name: "series", publicId: series.publicId }
        : { name: "series", id: series.numericId };
    // /series/<opaque>/edit (legacy numerik juga diterima)
    if (segments.length === 3 && b?.toLowerCase() === "edit")
      return "publicId" in series
        ? { name: "seriesEdit", publicId: series.publicId }
        : { name: "seriesEdit", id: series.numericId };
    // /series/<opaque>/chapter/<opaque> (legacy numerik juga diterima)
    if (segments.length === 4 && b?.toLowerCase() === "chapter") {
      const chapter = parseEntitySegment(c);
      if (!chapter) return null;
      return {
        name: "reader",
        ...("publicId" in series
          ? { publicId: series.publicId }
          : { seriesId: series.numericId }),
        ...("publicId" in chapter
          ? { chapterPublicId: chapter.publicId }
          : { chapterId: chapter.numericId }),
      };
    }
    return null;
  }
  if (lower === "chapter" && segments.length === 2) {
    // Chapter mandiri: series-nya diketahui setelah resolve data.
    const chapter = parseEntitySegment(a);
    if (!chapter) return null;
    return "publicId" in chapter
      ? { name: "reader", chapterPublicId: chapter.publicId }
      : { name: "reader", chapterId: chapter.numericId };
  }
  if (lower === "group") {
    const group = parseEntitySegment(a);
    if (!group) return null;
    if (segments.length === 2)
      return "publicId" in group
        ? { name: "group", publicId: group.publicId }
        : { name: "group", id: group.numericId };
    // /group/<opaque>/post/<opaque>
    if (segments.length === 4 && b?.toLowerCase() === "post") {
      const post = parseEntitySegment(c);
      if (!post) return null;
      return {
        name: "groupPost",
        ...("publicId" in post ? { publicId: post.publicId } : { id: post.numericId }),
        ...("publicId" in group
          ? { groupPublicId: group.publicId }
          : { groupId: group.numericId }),
      };
    }
    return null;
  }
  if (lower === "community" && segments.length === 3 && a?.toLowerCase() === "post") {
    const post = parseEntitySegment(b);
    if (!post) return null;
    return "publicId" in post
      ? { name: "communityPost", publicId: post.publicId }
      : { name: "communityPost", id: post.numericId };
  }
  if (lower === "list" && segments.length === 2) {
    const list = parseEntitySegment(a);
    if (!list) return null;
    return "publicId" in list
      ? { name: "list", publicId: list.publicId }
      : { name: "list", id: list.numericId };
  }
  if (lower === "user" && segments.length === 2) {
    const user = parseEntitySegment(a);
    if (!user) return null;
    return "publicId" in user
      ? { name: "userProfile", publicId: user.publicId }
      : { name: "userProfile", id: user.numericId };
  }
  if (lower === "profile" && segments.length === 2) {
    const slug = slugify(a);
    const section = PROFILE_SECTIONS.find((s) => slugify(s) === slug);
    return section ? { name: "profile", section } : null;
  }
  if (lower === "doc" && segments.length === 2) {
    const slug = slugify(a);
    const id = DOC_IDS.find((d) => slugify(d) === slug);
    return id ? { name: "doc", id } : null;
  }
  return null;
}

// Bentuk hash "#/series/<publicId>" (paritas link hosted): kembalikan
// path-nya, atau null bila hash bukan rute (mis. jangkar "#doc-...").
export function hashRoutePath(hash: string | undefined | null): string | null {
  if (!hash || !hash.startsWith("#/")) return null;
  return hash.slice(1) || "/";
}

// View awal dari lokasi browser: hash rute didahulukan (link hosted),
// lalu pathname; tidak dikenal -> view notFound (App render halaman 404).
export function viewFromLocation(
  loc: { pathname: string; hash?: string } = window.location,
): RouteView {
  const hashPath = hashRoutePath(loc.hash);
  const parsed = parsePath(hashPath ?? loc.pathname);
  return parsed ?? { name: "notFound" };
}

// Dua view dianggap sama bila tujuannya sama persis (id numerik dan
// publicId dibandingkan apa adanya; App me-resolve view opaque ke id
// numerik dulu sebelum membandingkan dengan view internal).
export function isSameView(a: RouteView | null | undefined, b: RouteView | null | undefined): boolean {
  if (!a || !b || a.name !== b.name) return false;
  const norm = (v: RouteView) => ({
    id: v.id != null ? String(v.id).toLowerCase() : "",
    seriesId: v.seriesId ?? "",
    chapterId: v.chapterId ?? "",
    groupId: v.groupId ?? "",
    publicId: v.publicId ?? "",
    chapterPublicId: v.chapterPublicId ?? "",
    groupPublicId: v.groupPublicId ?? "",
    section: v.name === "profile" ? v.section || "Overview" : "",
  });
  const x = norm(a);
  const y = norm(b);
  return (
    x.id === y.id &&
    x.seriesId === y.seriesId &&
    x.chapterId === y.chapterId &&
    x.groupId === y.groupId &&
    x.publicId === y.publicId &&
    x.chapterPublicId === y.chapterPublicId &&
    x.groupPublicId === y.groupPublicId &&
    x.section === y.section
  );
}
