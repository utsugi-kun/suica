-- Source seri: seri yang ditambah manual (tanpa fetch katalog eksternal)
-- default-nya "Manual", bukan kosong/MangaDex. Seri hasil fetch
-- (MangaDex/Naver/Open Library) tidak diubah; pengelola bisa mengganti
-- Source kapan saja dari Edit Series.
UPDATE series SET external_source = 'Manual'
 WHERE trim(coalesce(external_source, '')) = '';
