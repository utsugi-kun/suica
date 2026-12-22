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
