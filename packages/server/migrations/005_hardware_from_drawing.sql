-- Hardware on parts: the designer's drawing keeps the job's hardware list in step with it
-- (src/lib/hardwareSync.ts). A row it wrote is marked, so each sync can rewrite exactly its own
-- rows and leave the ones entered by hand (0, the default) alone.
ALTER TABLE hardware ADD COLUMN from_drawing INTEGER NOT NULL DEFAULT 0;
