-- Gambar karakter seri (opsional): di-upload dari Edit Series oleh
-- pengelola seri (admin / uploader grup), disimpan seperti cover seri
-- (blob lokal atau URL cloud). Kosong = tampil inisial nama.
ALTER TABLE characters ADD COLUMN image_blob_key text;
