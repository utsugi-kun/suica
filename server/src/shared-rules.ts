// Aturan kecil yang dipakai server dan client supaya tidak beda tafsir:
// role karakter hanya Main/Supporting, dan konfirmasi umur 18+ cukup
// sekali (tersimpan di perangkat dan/atau akun).

// Role karakter lama dipetakan ke dua role baru; data lama tidak hilang,
// hanya labelnya yang diseragamkan saat dibaca/ditulis/dimigrasi.
export const CHARACTER_ROLES = ["Main", "Supporting"] as const;
export type CharacterRole = (typeof CHARACTER_ROLES)[number];
export function normalizeCharacterRole(role: unknown): CharacterRole {
  const r = String(role || "").trim().toLowerCase();
  return r === "main" || r === "protagonist" || r === "deuteragonist"
    ? "Main"
    : "Supporting";
}

// Kunci localStorage untuk tanda "sudah pernah konfirmasi 18+".
export const AGE_ACK_KEY = "suica-age-ack";

// Keputusan saat pembaca menekan toggle 18+: popup hanya bila belum
// pernah konfirmasi di perangkat ini maupun di akunnya. Sudah konfirmasi
// tapi belum login -> langsung ajak login (server tetap yang menjaga
// gerbang 18+, ack lokal tidak pernah membuka konten sendiri).
export type AgeGateDecision = "popup" | "enable" | "login";
export function ageGateDecision(input: {
  localAck: boolean;
  accountAck: boolean;
  signedIn: boolean;
}): AgeGateDecision {
  if (!input.localAck && !input.accountAck) return "popup";
  return input.signedIn ? "enable" : "login";
}

// ---------- Badge ----------
// Katalog satu sumber untuk client + server. Badge hanya bisa
// diaktifkan (equip) bila sudah earned; server menolak nama terkunci,
// tidak dikenal, duplikat, atau melebihi slot. Di samping username
// badge tampil ikon saja, sesudah EXP: @username EXP [ikon...].
export type BadgeStats = {
  exp: number; reputation: number; comments: number; bookmarks: number;
  chaptersRead: number; lists: number; specialistType: string;
  specialistCount: number; completed: number; ratings: number;
  forumPosts: number; moments: number; groups: number; groupLeader: number;
  uploads: number; streak: number; genres: number; accountDays: number;
  premium: boolean; admin: boolean;
};
export const emptyBadgeStats = (): BadgeStats => ({
  exp: 0, reputation: 0, comments: 0, bookmarks: 0, chaptersRead: 0,
  lists: 0, specialistType: "", specialistCount: 0, completed: 0,
  ratings: 0, forumPosts: 0, moments: 0, groups: 0, groupLeader: 0,
  uploads: 0, streak: 0, genres: 0, accountDays: 0,
  premium: false, admin: false,
});
export type BadgeDef = {
  name: string; category: string; desc: string; icon: string; chip: string;
  value: number; steps: [number, string][]; earned: boolean;
};
const badgeDef = (
  category: string, name: string, desc: string, icon: string, chip: string,
  value: number, steps: [number, string][],
): BadgeDef => ({
  category, name, desc, icon, chip, value, steps,
  earned: steps.length > 0 && value >= (steps[0]?.[0] ?? Infinity),
});
export function badgeCatalog(raw: Partial<BadgeStats> | null | undefined): BadgeDef[] {
  const s = { ...emptyBadgeStats(), ...(raw || {}) };
  const specialist = s.specialistType
    ? `${s.specialistType} Specialist` : "Type Specialist";
  return [
    badgeDef("REPUTATION", "Reputation", "Earned, never given.", "heart", "#fb7185", s.reputation,
      [[0, "Awakened"], [50, "Ascended"], [200, "Transcended"], [500, "Mythic"]]),
    badgeDef("ACTIVITY", "Keyboard Warrior", "Always has something to say.", "keyboard", "#f59e0b", s.comments,
      [[1, "First Words"], [10, "Chatterbox"], [50, "Debater"], [200, "Keyboard Warrior"]]),
    badgeDef("ACTIVITY", "Power Reader", "The shelves never stay full for long.", "book", "#8b7cf6", s.bookmarks,
      [[5, "Avid Reader"], [25, "Bookworm"], [100, "Power Reader"], [200, "Bibliophile"]]),
    badgeDef("ACTIVITY", "Read Time", "Hours disappear here.", "clock", "#14b8a6", s.chaptersRead,
      [[10, "Committed"], [50, "Master Reader"], [100, "Immortal"], [500, "Legend"]]),
    badgeDef("ACTIVITY", "List Curator", "Taste, written down.", "list", "#e93d82", s.lists,
      [[1, "First List"], [3, "Curator"], [10, "Tastemaker"], [25, "List Curator"]]),
    badgeDef("ACTIVITY", "Superstar", "A name people know.", "star", "#facc15", s.exp,
      [[500, "Popular"], [2000, "Famous"], [10000, "Celebrity"], [50000, "Superstar"]]),
    badgeDef("READING", specialist,
      s.specialistType === "Manga" ? "Right to left, every time."
        : s.specialistType === "Novel" ? "Words first, pictures in your head."
        : "Full color, top to bottom.",
      "sparkle", "#38bdf8", s.specialistCount,
      [[1, "Reader"], [10, "Fan"], [30, "Specialist"], [100, "Devotee"]]),
    badgeDef("READING", "Series Finisher", "Endings matter.", "trophy", "#34d399", s.completed,
      [[1, "Finished One"], [5, "Completionist"], [20, "Marathoner"], [50, "Series Finisher"]]),
    badgeDef("READING", "Critic", "Stars with opinions.", "pencil", "#fb7185", s.ratings,
      [[1, "First Rating"], [10, "Reviewer"], [50, "Critic"], [200, "Tastemaker"]]),
    badgeDef("READING", "Reading Streak", "Back again tomorrow.", "flame", "#fb923c", s.streak,
      [[3, "Warm-up"], [7, "One Week"], [14, "Two Weeks"], [30, "Unbroken"]]),
    badgeDef("READING", "Genre Explorer", "No shelf left unexplored.", "compass", "#22d3ee", s.genres,
      [[3, "Curious"], [5, "Explorer"], [8, "Wanderer"], [12, "Cartographer"]]),
    badgeDef("COMMUNITY", "Forum Voice", "Threads know this name.", "megaphone", "#a78bfa", s.forumPosts,
      [[1, "First Thread"], [10, "Regular"], [50, "Voice"], [200, "Forum Voice"]]),
    badgeDef("COMMUNITY", "Moment Hunter", "Panels worth keeping.", "camera", "#f472b6", s.moments,
      [[1, "First Clip"], [10, "Collector"], [50, "Curator"], [200, "Moment Hunter"]]),
    badgeDef("COMMUNITY", "Group Regular", "Finds a crew, stays a while.", "users", "#60a5fa", s.groups,
      [[1, "Joined"], [3, "Regular"], [10, "Social"], [25, "Group Regular"]]),
    badgeDef("CONTRIBUTION", "Chapter Uploader", "New chapters, thanks to them.", "upload", "#34d399", s.uploads,
      [[1, "First Upload"], [10, "Uploader"], [50, "Provider"], [200, "Chapter Uploader"]]),
    badgeDef("CONTRIBUTION", "Group Leader", "Leads a scanlator/uploader group.", "crown", "#fbbf24", s.groupLeader,
      [[1, "Leader"], [3, "Captain"], [5, "Guildmaster"], [10, "Group Leader"]]),
    badgeDef("MILESTONES", "Veteran Reader", "Here for the long story.", "history", "#94a3b8", s.accountDays,
      [[30, "Settled In"], [90, "Regular"], [180, "Veteran"], [365, "Old Guard"]]),
    badgeDef("SPECIAL", "Premium Member", "Premium member.", "gem", "#f5b83d", s.premium ? 1 : 0,
      [[1, "Premium"]]),
    badgeDef("SPECIAL", "Admin", "Site admin.", "shield", "#f87171", s.admin ? 1 : 0,
      [[1, "Admin"]]),
  ];
}
// Nama badge lama dipetakan ke katalog baru supaya pref lama tidak
// hilang; "Level N" sengaja tidak dipetakan (level diganti EXP).
export function normalizeBadgeName(name: unknown): string {
  const n = String(name || "").trim();
  if (n === "Bookworm") return "Power Reader";
  if (n === "Premium") return "Premium Member";
  if (/^(Diamond|Platinum|Gold|Silver|Bronze) Uploader$/.test(n) || n === "Uploader")
    return "Chapter Uploader";
  return n;
}
export function parseEquippedBadges(value: unknown): string[] {
  const rows = Array.isArray(value) ? value : String(value || "").split(",");
  return [...new Set(rows.map(normalizeBadgeName).filter(Boolean))];
}
export const badgeSlotLimit = (premium: boolean) => premium ? 7 : 2;
// Validasi equip: semua nama harus dikenal + earned + dalam slot.
// Mengembalikan daftar ternormalisasi, atau pesan error.
export function validateEquippedBadges(
  value: unknown, stats: Partial<BadgeStats> | null | undefined, premium: boolean,
): { ok: true; badges: string[] } | { ok: false; message: string } {
  const badges = parseEquippedBadges(value);
  const catalog = new Map(badgeCatalog(stats).map(d => [d.name, d]));
  for (const name of badges) {
    const def = catalog.get(name);
    if (!def) return { ok: false, message: `Unknown badge: ${name}.` };
    if (!def.earned)
      return { ok: false, message: `${name} is still locked and cannot be shown yet.` };
  }
  const limit = badgeSlotLimit(premium);
  if (badges.length > limit)
    return { ok: false, message: premium
      ? `You can show up to ${limit} badges.`
      : `Free accounts can show ${limit} badges. Premium adds 5 more slots.` };
  return { ok: true, badges };
}
