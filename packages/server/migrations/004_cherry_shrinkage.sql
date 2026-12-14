-- Black cherry's tangential shrinkage was seeded at 8.2%; the USDA Wood Handbook gives
-- 7.1% tangential (and 3.7% radial, which 001 already has). Panel movement now sizes the
-- blank from this figure (core cutlist/panel.ts), so it matters. Only the seeded value is
-- corrected: a species row whose figure Brian has edited since is left alone.
UPDATE species SET shrink_tan_pct = 7.1 WHERE id = 'spc_black_cherry' AND shrink_tan_pct = 8.2;
