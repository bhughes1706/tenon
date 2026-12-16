-- The nine starter doors (build 1, door layouts, Task 12): each starter on the Doors shelf carries
-- the key core's buildStarterPieces gives it ('three_panel', 'slab', ...), so seeding can tell the
-- starters from the pieces Brian saved, and add only the ones that are missing. NULL for anything
-- he saved, and for the three starters the first seeding made (seedStarterLibrary replaces those).
ALTER TABLE library_items ADD COLUMN starter_key TEXT;
