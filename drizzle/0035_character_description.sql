-- Deskripsi karakter seri (opsional, diisi pengelola seri di Edit
-- Series): tampil di halaman seri web + series-extras app. Baris lama
-- kosong, tidak dikarang dari sumber luar.
ALTER TABLE characters ADD COLUMN description text NOT NULL DEFAULT '';
