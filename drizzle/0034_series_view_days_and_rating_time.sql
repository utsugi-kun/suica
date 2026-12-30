-- Batch API-1: pencatatan views per hari + waktu rating, supaya sort
-- timeframe (hari/minggu/bulan) dihitung dari data tercatat, bukan
-- perkiraan. Baris lama tidak di-backfill: views historis per periode
-- memang tidak pernah tercatat, rating lama created_at-nya NULL
-- (periode tidak diketahui) dan tidak ikut hitungan periode.
-- day = tanggal UTC 'YYYY-MM-DD' saat view terhitung (claimView lulus).
CREATE TABLE IF NOT EXISTS series_view_days (
  series_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (series_id, day)
);
--> statement-breakpoint
ALTER TABLE ratings ADD COLUMN created_at INTEGER;
