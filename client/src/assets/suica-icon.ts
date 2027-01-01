// Ikon bawaan Suica (logo AA kucing hitam + favicon/og fallback).
// Di-embed sebagai data URI WebP 256px karena snapshot push GitHub
// hanya menerima file teks UTF-8; PNG biner tidak bisa ikut commit.
// Custom logo/favicon Admin tetap menang (logoUrl/faviconUrl || ikon ini).
const suicaIcon =
  "data:image/webp;base64," +
  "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" +
  "AA==";
export default suicaIcon;
