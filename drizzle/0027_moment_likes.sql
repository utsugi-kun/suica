-- Like moment (sortir Top di tab Moments series/profil).
ALTER TABLE moments ADD COLUMN likes INTEGER NOT NULL DEFAULT 0;
