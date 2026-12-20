-- Catatan pribadi per bookmark (halaman Bookmarks): teks bebas milik
-- pemilik bookmark, dipertahankan saat status baca diganti.
ALTER TABLE bookmarks ADD COLUMN note TEXT NOT NULL DEFAULT '';
