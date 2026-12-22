ALTER TABLE series ADD COLUMN content_rating TEXT NOT NULL DEFAULT '';
UPDATE series SET content_rating = 'Erotica' WHERE adult = 1 AND content_rating = '';
