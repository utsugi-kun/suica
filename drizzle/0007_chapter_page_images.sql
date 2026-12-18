CREATE TABLE chapter_pages (
  id integer PRIMARY KEY AUTOINCREMENT,
  chapter_id integer NOT NULL,
  idx integer NOT NULL,
  blob_key text NOT NULL
);
--> statement-breakpoint
CREATE INDEX chapter_pages_chapter_idx ON chapter_pages (chapter_id, idx);
