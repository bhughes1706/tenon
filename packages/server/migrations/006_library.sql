-- The library (designer part A, Task 11): pieces and hardware types kept for reuse. A piece's
-- doc is a model document with its generated copies left out (rev 0, no job); a hardware item's
-- doc is one hardware type. Making a model from an item copies the doc, so nothing here is ever
-- read back by a model made from it (src/lib/library.ts).
CREATE TABLE library_items (
  id TEXT PRIMARY KEY, shelf TEXT NOT NULL CHECK (shelf IN ('doors','cases','drawers','parts','hardware')),
  name TEXT NOT NULL, doc TEXT NOT NULL, thumbnail TEXT, created_at TEXT, updated_at TEXT);
