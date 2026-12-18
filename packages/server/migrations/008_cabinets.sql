-- The kitchen cabinet (build 2a, Task 15): its back and its drawer bottoms are cut from 1/4" plywood,
-- which How I build names by id (cases.back_stock, drawers.bottom_stock). The Cases shelf is already
-- allowed by 006's CHECK, so this adds only the species. OR IGNORE: a row of that id (his own) stays.
INSERT OR IGNORE INTO species VALUES
  ('spc_ply_14', 'Plywood 1/4"', NULL, 'sheet', NULL, NULL, NULL, NULL, 35.00, '["1/4"]', NULL, 'per sheet 4x8');
