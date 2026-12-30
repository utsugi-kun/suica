-- Target navigasi notifikasi (deep link app, mis. suica://chapter/12).
-- Kosong = tidak ada tujuan khusus (notifikasi lama + kategori akun/admin).
ALTER TABLE notifications ADD COLUMN target TEXT NOT NULL DEFAULT '';
