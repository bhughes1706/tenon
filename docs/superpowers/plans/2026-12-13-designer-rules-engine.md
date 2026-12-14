# Designer slice 1, part A: the rules engine, library and connector — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Parts that remember where they go, evaluated into today's flat boards. Plus the panel movement fix, stub tenons, hardware on parts, and a library seeded with starter doors. Brian's three-panel pocket door can then be built, resized and saved entirely through ops (REST or the MCP connector).

**Architecture:**
- A rules layer is added to the model document: the piece's main sizes and named numbers, a placement on each board, links from fields to named numbers, openings, and hardware placements.
- A pure evaluator in `core` (`evaluateRules`) rewrites rule-driven board sizes and positions and regenerates repeated copies. Every downstream consumer keeps reading `model.boards` and `model.joints` unchanged.
- Op application moves into `core` so validation can apply and evaluate a batch before it's accepted.
- Part B (a separate plan, after this one) builds the new drawing-first screen on top.

**Tech Stack:** TypeScript 5.7, zod 3, vitest; pnpm 9 monorepo (`@tenon/core`, `@tenon/server`, `@tenon/web`); better-sqlite3; MCP SDK (`McpServer.registerTool`).

**Spec:** `docs/superpowers/specs/2026-12-13-new-designer-design.md` (sections 5.1–5.4, 5.6, 5.8, 6, 7, 7b, 9 slice 1). Product spec: `docs/tenon-spec-v0.4.md`.

**Scope note:** the spec's slice 1 also includes the new screen; that is part B. Job styles (spec 5.4) move to slice 2: the pocket-door test never uses one style twice, and a model made from a library item is already the job's own copy. "Fills" supports only the groove fit here; inset, overlay and pair are slice 2.

## Global Constraints

- **Toolchain:** Node ≥ 22, pnpm 9.
  - On the Windows PC: `export PATH="$HOME/tools/node22:$PATH"` and run pnpm as `corepack pnpm@9.15.9`.
  - Vitest rewrites `*.snap` with LF; if `git status` shows a snapshot changed only in line endings, `git checkout --` it.
- **Server and web test the built core.** `@tenon/core` resolves to `core/dist/index.js` (`core/package.json`, no source alias), so server and web tests run against whatever core was last built.
  - After any core change, run `corepack pnpm@9.15.9 --filter @tenon/core build` before server or web tests.
  - Every Step 4 that runs more than core: build core, then `corepack pnpm@9.15.9 -r typecheck`, then the tests.
- **Schemas:** every `core` object schema is `.strict()`.
- **Errors must teach** (spec §11.4): each error names the part and says what to change.
- **`core` is pure:** no DOM, no Node APIs.
- **Coordinates:**
  - Units are decimal inches; world is Y-up.
  - Board local frame: X = length, Y = width, Z = thickness; `transform.pos` is the board's centre.
  - The piece's outside box spans `[0, size[0]] × [0, size[1]] × [0, size[2]]` in world coordinates.
- **Ruled boards must be axis-aligned:** `isAxisAligned(board)` from `geometry/aabb.ts`.
- **Engine performance contract** (spec §6): ≤ 100 boards and ≤ 200 joints per model. Brian kept the 100-board cap (2026-12-14).
- **Movement:**
  - coefficient = shrink% ÷ 100 ÷ 30;
  - seasonal swing setting `seasonal_mc_swing`, default 4;
  - the movement is rounded **up** to 1/16″ and the opening to the nearest 1/32″ before anything is summed, so a shown sum always equals the cut list;
  - minimum bearing in each groove ¼″.
- **Joints:**
  - stub-tenon tolerance 1/64″;
  - non-stub mortise and tenon keeps `MT_MIN_ENGAGEMENT` = ½″;
  - through tenons are allowed (Brian, 2026-12-14). On a ruled joint, a blind tenon (`through` not `true`) whose depth reaches or passes the mortised board's width is refused, with a fix to make it through. `through: true` makes the tenon's length follow that width. A tenon can never be longer than the board it enters.
  - The screen calls `twin: true` "Double tenons" (Brian, 2026-12-14); the engine param keeps its name.
  - Loose tenons are in (Brian, 2026-12-14): `loose: true` on `mortise_tenon` (Task 2). The rail stops at the stile, both boards are mortised `depth` deep, and the loose tenon is a cut-list row of its own, 1/16″ shorter than its two mortises together so it can't bottom out.
- **Ids:**
  - New prefixes: `opn_` (openings), `hwp_` (hardware placements), `lib_` (library items).
  - Generated copies use `<sourceId>__<k>` (`k` ≥ 1) and are recognised by their `generated` field, never by the id.
  - Ids supplied on creation (`add_board`, `add_joint`, `add_opening`, `add_hardware` with an explicit id) may not contain `__`. Server-made ids are exempt: nanoid's alphabet includes `_`, so about 1.8% of them contain `__`.
- **Versions:** new models are created with `doc_version: 2`. A v1 document loads with every board free (`place: null`) and behaves exactly as before.
- **No Anthropic API key** anywhere.

## Review Focus

Most likely first:

1. **Impossible sizes.** For example, stiles wider than half the door make a rail's span ≤ 0. Expected: the batch is refused with `RULE_SPAN_TOO_SHORT`, naming the rail and both anchors. Never NaN or negative dims. Test in Task 5.
2. **Removing something still in use.** Removing a board that anchors, mirrors, opens or holds hardware for others, or a named number still linked. Expected: refused, listing every dependent by name. Test in Task 7.
3. **Old models.** A v1 document with no rules round-trips through validate, apply and cut list unchanged. Existing ops on free boards behave as before. Test in Task 7.
4. **Library edits after use.** Saving over or deleting a library item after a model was made from it. Expected: that model is byte-for-byte unchanged. Test in Task 11.
5. **Bad repeat counts.** A repeat count of 0, negative or fractional, directly or through a named number. Expected: refused with a message that says to remove the middle rail for a single panel. Test in Task 6.

---

## The screen this engine serves (approved 2026-12-14)

Brian approved an interactive mockup of the designer screen on 2026-12-14 ("I think this is awesome"). Part B builds it. This plan must give it everything it reads.

- **Mockup:** canvas "Tenon designer, fresh take", https://claude.ai/artifact/4P1vrHgASuKsNnz2x6W7uJ (press Play).
- **Source copy:** `docs/superpowers/mockups/2026-12-14-designer/`.
  - `Main.dc.html` holds the whole screen and its logic.
  - `node run.cjs Main.dc.html` checks this plan's golden numbers and every interaction against a stand-in runtime.
- **Look:** it replaces spec §5.5's look:
  - graphite top bar `#20252B`, cool grey stage `#E3E7EB`, panels `#F7F8F9`;
  - violet `#5B3FD1` = your numbers and the picked part; white chips = sizes that follow;
  - orange-red `#C2410C` = problems, `#FFE7A3` = flash on change;
  - Instrument Sans, inch fractions stacked, to 1/32″.

**Layout** (after the 2026-12-14 review round):
- **Top bar:**
  - the job's name and the piece's name, with the job's other pieces beside it;
  - where it came from ("Your copy of Three-panel door from the Doors shelf");
  - "Saved in *job*": every change is saved as it is made;
  - Undo, Redo, Doors shelf, and "Save as a new style" as a secondary button.
- **Left, "Your numbers":**
  - The piece's named numbers in groups (Size, Frame, Panels, Joints), as violet chips. Clicking any violet number types it.
  - The joint sizes say they apply to every rail. Each has a magnifier button that opens the joint close-up.
  - Middle rails has − and +, and "Add one" when there are none. − at one middle rail removes it.
  - Hovering a number lights up the parts that use it, and its stepper in the close-up; hovering a stepper lights up its row.
- **Middle:** the door as a 3D drawing.
  - Drag it to turn it; Corner, Front, Side and Top snap the view; "Pull the parts apart" separates them.
  - Clicking a part picks it and puts its sizes on the drawing. A violet size is one of your numbers: click it to change it.
  - A white size follows from others. Click it to see the arithmetic, and click a number inside to go a step further. Every term in a sum is shown to 1/32″ and the terms add up to the result exactly.
  - Hidden edges are grey dashes, never violet.
- **Right:** the picked part's card, then "What you'll cut".
  - Card contents by part:
    - nothing picked: the door's wood (species);
    - a rail: the joint at its ends;
    - a panel: how it's sawn, which way the grain runs, how many strips, how dry the stock is when it's cut, its three equations and its bearing (centred when pinned, and at the top edge if it isn't);
    - hardware: its distances from the door's edges, and "Put one on the back too";
    - any part: a "shaped later" note, for an arch or curve Tenon can't draw yet.
  - "What you'll cut" is always live; rows that change flash, and a pinned "what changed" strip names them even when the list is scrolled away.
    - Rail rows say "*N* between shoulders" and where the grooves run.
    - Panels whose grain runs across the door say to pin each panel at mid-height through each stile.
    - A stile layout (story stick) lists, from the bottom of the stile, each rail's edges and its mortises.
    - The hardware list sits under it.
- **Bottom:** the hardware tray. Drag an item onto a face, or click it (or press Enter or Space on it) and then click a face.
  - Positions are measured from the door's edges: from the left or right edge, and up from the bottom.
  - A drop snaps to the stile's centre line, and to 36″ from the bottom.
  - Hardware that sits over a tenon gets a warning that says how deep its recess can go.
- **Refusals:** shown in orange over the drawing. Each says what to change and offers a fix where there is one ("Remove the middle rail", "Make it a through tenon").
- **Escape** closes the topmost popover, refusal or dialog.
- **Doors shelf:** a door taken from the shelf opens as a new piece in the job; the open piece stays as it was.

**The joint close-up.** A woodworker trusts the eye, so joint sizes are judged by looking at the joint, not only by reading numbers.
- **Opens from:**
  - the magnifier button on a joint-size row (Tenon length, Tenon thickness, Groove depth, Groove width, Panel thickness);
  - a rail's joint choice;
  - the round buttons at a picked rail's ends.
- **One bar** over the drawing: back to the whole door, Apart / Together / Cut in half, the views, and Next joint. The joint's name is the card's title.
- **Shows:** the left stile, a short piece of the rail and the corner of the panel, large. The groove and the mortise are real holes. The default view looks at the rail's end, so even a stub tenon shows. There are three modes:
  - **Apart:** the stile is pulled 1″ past the tenon; the mortise inside the stile shows as grey dashes.
  - **Together:** the hidden tenon is grey dashes.
  - **Cut in half:** a section at mid-thickness, with cut faces hatched. A rail and its own tenon read as one piece (no line between them); a loose tenon is its own piece.
- **Joint choices**, compact in one row: Tenon, Double tenons, Stub tenon, Loose tenon, Butt joint ("needs fasteners"). For a tenon: Blind or Through.
- **Steppers:** each joint size has − and + steps of 1/16″ on the drawing, with its name on the stepper, kept inside the stage and off the joint. Every step is one validated op, so a refusal shows at once. The sizes:
  - tenon length and tenon thickness (every rail);
  - groove depth, groove width, panel thickness;
  - haunch width (this rail): a white number following a quarter of the rail until you step it, then violet with "Back to a quarter of the rail".
- **Bearing:** the panel is drawn at its driest. Its bearing in the across-grain grooves is a white number. When it's short, the number turns orange, and the gap is marked orange.
- **"What you see":**
  - the tenon into the stile, its width, and what's left behind it;
  - tenon thickness and the cheeks beside it;
  - the haunch, and the wood left at the stile's end;
  - the walls beside the groove;
  - panel play, or the rabbeted tongue when the panel is thicker than the groove;
  - the bearing, pinned and unpinned.
- **Next joint:** steps top → bottom → middle rail. The right end mirrors the left.

### What the screen reads from part A

| On the screen | Comes from |
|---|---|
| Named numbers with labels and groups, typed or stepped | Task 4 `NamedNumber` (with `group`), Task 7 `set_number` |
| "Your copy of … from the Doors shelf" | Task 4 `piece.from`, Task 11 |
| Middle rails count; its refusal and fix "remove the middle rail"; − at one removes it | Task 6 `RULE_BAD_COUNT`; Task 7 `ruleErrors`; Task 10 tests the remove-the-middle-rail batch and its undo |
| Sizes that follow, resized live | Tasks 5 and 6 `evaluateRules` |
| The arithmetic behind a white size | Tasks 5 and 6 `explain` |
| Refusals that name parts, with a fix where there is one | Tasks 5–7 (`ruleErrors`); Part B maps codes to fix buttons |
| Rail length changing with the joint (tenon, double, stub, loose, butt, through) | Task 5 `spanEndEngagement`, Task 2 stub and loose |
| Through tenons; "Make it a through tenon" | Task 5 `RULE_TENON_TOO_LONG`, `through: true` |
| Tenon thickness as its own number | Task 10 starters (`tenon_t` → joint `thickness`); Task 2 warnings |
| Haunch width, tenon width, mortise positions, stile layout | Task 2 `jointLayout`; a step sets `haunch_len` on both of that rail's joints in one `update_joint` batch, and clearing it goes back to a quarter |
| Rail rows "*N* between shoulders" | Task 2 (`notes.ts`) |
| Panel card: sawn, movement, blank, bearing pinned and unpinned, shallow warning, moisture when cut | Task 1 (`sawn`, `panel_fit.cut_at`, `movement`, `movementGap`, `bearing`, `bearingUnpinned`, `PANEL_SHALLOW_IN_GROOVE`) |
| A panel thicker than its groove (rabbeted tongue); refusal when it would stand proud | Task 1 (rabbet note), Task 6 (placement, `RULE_PANEL_PROUD`) |
| "Pin each panel at mid-height" | Task 1 (cut-list note when the panel moves up and down) |
| Grain direction and strip count on the panel; species of the door | Task 7 (quarter turn of a `fills` panel allowed; `update_board`) |
| Hardware on a face, measured from the door's edges; back face; warning over a tenon | Task 9 (`u`/`v` from the piece box, `HARDWARE_OVER_TENON`) |
| Hardware refused on a panel | Task 9 |
| Doors shelf (opens as a new piece in the job), "Save as a new style" | Task 11 |
| "Saved in *job*", the job's pieces | existing models API (`job_id`); Part B |
| "Shaped later" note | Task 4 `shape_note` |
| Undo and redo | Task 8 |
| Loose tenon: the rail stops at the stile, mortises in both, its own cut-list row | Task 2 (`loose: true`, `jointLayout`, notes, cut-list row), Task 5 (`spanEndEngagement` 0, `RULE_TENON_TOO_LONG`) |
| Butt joint "needs fasteners", snapping, Escape, the one bar, compact joint choices, named steppers, grey hidden lines, the "what changed" strip | Part B only |

### Decided after the review (2026-12-14)

1. **Fix buttons are Part B.** The fix for a bad middle-rail count is a four-op batch (add a `rect` opening between the bottom and top rails, re-point the panel to it, remove the old opening, remove the rail) that the evaluator cannot cheaply invent. In part A, Task 7 returns `ruleErrors: RuleError[]` beside the error strings, and Task 10 tests that batch and its undo, because Task 7 refuses removing the rail on its own.
2. **Why a size follows** is part A: `evaluateRules` also returns `explain`, the terms it used for each driven board axis (Tasks 5 and 6). It already has them in hand.
3. **Refusals** are part A; the engine refuses none of them today:
   - a groove as deep as the board it is cut into is wide: Task 5, `RULE_GROOVE_TOO_DEEP`;
   - a blind tenon as long as the stile is wide: Task 5, `RULE_TENON_TOO_LONG`, with the fix "make it through". Through tenons are allowed (Brian, 2026-12-14);
   - a panel thicker than its groove is **no longer refused**: its edge is rabbeted on the front to a tongue as thick as the groove is wide, the rabbet groove depth + 1/8″ wide, with the panel's back face on the groove's back wall (Task 1 note, Task 6 placement). Task 6 refuses it only when it would stand proud of the frame's front face (`RULE_PANEL_PROUD`).
4. **Joint layout: the engine changes** (Task 2), and the mockup now follows it. Each width shoulder is at least the rail's own groove depth on a grooved edge; the haunch defaults to a quarter of the usable width (a third of the tenon's width); double tenons split the rest into thirds, and with a haunch the middle third stays as a groove-deep stub. The haunch and that stub are as thick as the tenon (a stub-tenon joint, by contrast, is as thick as the groove). Middle rails have no haunch. Pinned in Task 10 for the pocket door:
   - **top rail (5″):** ½″ shoulder at the panel edge, 3⅜″ tenon, 1⅛″ haunch at the top;
   - **bottom rail (10″):** from the bottom, 2⅜″ haunch, 2⅜″ tenon, 2⅜″ groove-deep stub, 2⅜″ tenon, ½″ shoulder;
   - **middle rails (5″):** ½″ shoulders, 4″ tenon, no haunch.
5. **Joint facts** are derived on screen (Part B), reading Task 2's `jointLayout` for the haunch, the tenon's width and the mortise positions:
   - "walls beside the groove" = (thickness − groove width) ÷ 2;
   - "panel play" = (groove width − panel thickness) ÷ 2.
6. **Loose tenons: yes (Brian, 2026-12-14).** The engine has no loose-tenon type (`JOINT_PARAM_SCHEMAS` has butt, rabbet, housing, half_lap, bridle, mortise_tenon, box_joint, dovetail, miter), so Task 2 adds a `loose: true` flag on `mortise_tenon`.
   - Both boards get mortises `depth` deep. The tenon's band is the one a haunched tenon would have, but no haunch is cut (the groove shows at the stile's end unless it is stopped or plugged).
   - `spanEndEngagement` returns 0, so the rail is cut to the span (Task 5).
   - The cut list gets one row of loose-tenon stock per size: 2 × depth − 1/16″ long, as wide as the tenon band, as thick as the tenon, in the rail's species. The 1/16″ is my call (2026-12-14), so the tenon can't bottom out before the shoulders close; the mockup shows 5 15/16″ for two 3″ mortises.
7. **"Double tenons"** is the screen's name for `twin: true` (Brian, 2026-12-14).

---

## File structure

```
packages/core/src/
  apply.ts                 NEW  applyOps (moved from server; used by server, web, validateOps)
  rules/
    schema.ts              NEW  Anchor, AxisRule, Placement, Opening, NamedNumber, Piece, Links,
                                generated markers, HardwareType, HardwarePlacement
    links.ts               NEW  link paths + applyLinks
    hidden.ts              NEW  spanEndEngagement (hidden length a joint adds to a span end)
    openings.ts            NEW  resolveOpenings
    evaluate.ts            NEW  evaluateRules (order, at/span/repeat/mirror/fills, copies)
    ops.ts                 NEW  rule op schemas + applyRuleOp
    hardware.ts            NEW  hardwareBox
    starters/
      threePanelDoor.ts    NEW  op list (data) for the starter three-panel door
      shakerCabinetDoor.ts NEW  op list for a one-panel stub-tenon cabinet door
      slabDoor.ts          NEW  op list for a slab door
      hardware.ts          NEW  STARTER_HARDWARE (HardwareType[])
      index.ts             NEW  buildStarterPieces()
    index.ts               NEW  re-exports
    __tests__/             NEW  one test file per module + door.golden.test.ts
  geometry/jointLayout.ts  NEW  mortise-and-tenon width layout from two plain boards (no Manifold),
                                grooveFacing; used by the carve, preconditions, notes and the screen
  board.ts, joint.ts, model.ts (makeEmptyModel moves here), ops.ts, validators.ts, settings.ts,
  common.ts, ids.ts, index.ts                                                                    MODIFY
  cutlist/panel.ts, cutlist/cutlist.ts, cutlist/notes.ts                                         MODIFY
  geometry/preconditions.ts, eval/joints/mortiseTenon.ts                                        MODIFY
packages/server/
  migrations/004_cherry_shrinkage.sql       NEW  (Task 1)
  migrations/005_hardware_from_drawing.sql  NEW  (Task 9)
  migrations/006_library.sql                NEW  (Task 11)
  src/lib/applyOps.ts          DELETE (re-export from core)
  src/lib/library.ts           NEW  library CRUD + seeding
  src/lib/hardwareSync.ts      NEW  drawing → job hardware rows
  src/routes/library.ts        NEW
  src/lib/modelService.ts, src/routes/models.ts, src/mcp/server.ts, src/index.ts   MODIFY
packages/web/src/lib/clientOps.ts   MODIFY (use core applyOps; inverses for new ops)
packages/web/src/lib/cutlist.ts, speciesApi.ts, api.ts                  MODIFY (Task 1: radial shrinkage, swing)
packages/web/src/ui/AddBoardDialog.tsx, JointDialog.tsx                 MODIFY (new required fields)
docs/tenon-spec-v0.4.md             MODIFY (Task 11)
```

---

### Task 1: Panel movement allowance from a seasonal swing

**Files:**
- Modify:
  - `packages/core/src/cutlist/panel.ts`, `packages/core/src/cutlist/cutlist.ts:62-130`, `packages/core/src/board.ts` (`BoardSchema`, `PanelFitSchema`), `packages/core/src/settings.ts`, `packages/core/src/common.ts` (WarningCode);
  - `packages/server/src/lib/modelService.ts` (`loadCutlistOpts`);
  - the browser builds its own cut-list options: `packages/web/src/lib/cutlist.ts:17` (passes only tangential shrinkage), `packages/web/src/lib/speciesApi.ts:10` (the `Species` type has no radial field; `/api/species` already returns the column), `packages/web/src/lib/api.ts` (`Settings` gains `seasonal_mc_swing`).
- Create: `packages/server/migrations/004_cherry_shrinkage.sql`.
- Test: `packages/core/src/cutlist/__tests__/panel.test.ts` (new), `packages/core/src/cutlist/__tests__/cutlist.test.ts`, `packages/server/src/lib/modelService.test.ts`, `packages/web/src/lib/cutlist.test.ts:15`.

**Interfaces:**
- Produces:
  - `BoardSchema.sawn: 'flat' | 'quarter'` (default `'flat'`).
  - `PanelFitSchema` gains:
    - `cut_at: 'dry' | 'mid' | 'humid'` (default `'dry'`, confirmed by Brian 2026-12-14): how dry the stock is when the panel is cut. The blank leaves out the whole movement when cut dry, half of it in between, none of it when cut humid.
    - `groove_width?: number`: the frame groove's width, so the cut list can say when the panel's edge needs a rabbet.
  - `CutlistSpecies.shrink_rad_pct?: number`.
  - `CutlistOpts.mcSwing?: number` (default 4).
  - `SETTINGS_DEFAULTS.seasonal_mc_swing = 4`.
  - `fitPanel(board: Board, species: CutlistSpecies | undefined, mcSwing?: number): FittedPanel`. `FittedPanel` gains:
    - `movement`: the full seasonal movement across the grain, rounded **up** to 1/16″, computed from the opening rounded to the nearest 1/32″;
    - `movementGap`: what the blank leaves out, `movement × (1, ½, 0)` for `cut_at` dry, mid, humid;
    - `bearing`: groove depth − movement ÷ 2, the panel centred (pinned) at its driest; 0 when not applicable;
    - `bearingUnpinned`: groove depth − movement, the bearing at the top when an unpinned panel settles onto the bottom groove; it can be negative (the panel would leave the top groove);
    - `crossGrainVertical: boolean`: the cross-grain axis maps to world Y, so the panel moves up and down;
    - `rabbet: { tongue: number; width: number } | null`: when `t > groove_width`, the front edges are rabbeted to a tongue `groove_width` thick and groove depth + 1/8″ wide.
  - Blank sizes: across the grain = opening₃₂ + 2 × groove depth − `movementGap`; along the grain = opening₃₂ + 2 × groove depth − 1/8″ (1/16″ clearance at each end so the shoulders close).
  - `WarningCode.PANEL_SHALLOW_IN_GROOVE`.
- Cut-list notes on a panel row:
  - when `crossGrainVertical`: "pin each panel at mid-height through each stile so it stays centred; unpinned it can settle and leave *bearingUnpinned* in the top groove";
  - when `rabbet`: "rabbet the front edges to a *tongue* tongue, *width* wide".
- **Species data:** the seed has black cherry at 8.2% tangential (`server/migrations/001_init.sql:23`). The USDA Wood Handbook gives 7.1% tangential and 3.7% radial; white oak's 10.5 / 5.6 is right. Migration `004_cherry_shrinkage.sql`: `UPDATE species SET shrink_tan_pct = 7.1 WHERE id = 'spc_black_cherry' AND shrink_tan_pct = 8.2;` (a value Brian has edited is left alone).

- [ ] **Step 1: Write the failing tests** in `panel.test.ts`, with white oak `{ shrink_tan_pct: 10.5, shrink_rad_pct: 5.6 }`:
  - **`flat-sawn white oak, 32 in across the grain`:** a `panel` board, `grain: 'x'`, dims `{ l: 20, w: 32, t: 0.5 }`, `panel_fit: { groove_depth: 0.375 }`. The raw movement is 32 × 10.5 ÷ 100 ÷ 30 × 4 = 0.448. Expect:
    - `movement` = 0.5 (0.448 rounded up to 8/16) and `movementGap` = 0.5;
    - `w` = 32 + 0.75 − 0.5 = 32.25 and `l` = 20 + 0.75 − 0.125 = 20.625;
    - `bearing` = 0.375 − 0.25 = 0.125 and `bearingUnpinned` = 0.375 − 0.5 = −0.125.
  - **`quartersawn uses radial shrinkage`:** the same board with `sawn: 'quarter'`. Raw 32 × 5.6 ÷ 3000 × 4 = 0.2389, so `movement` = 0.25 and `bearing` = 0.375 − 0.125 = 0.25 exactly.
  - **`swing scales the movement`:** `mcSwing` 2 gives raw 0.224, so `movement` = 0.25.
  - **`moisture when cut`:** `cut_at: 'mid'` gives `w` = 32.5 and `cut_at: 'humid'` gives 32.75; `bearing` stays 0.125 for all three.
  - **`opening rounds to 1/32 before summing`:** dims `{ l: 32, w: 55/3, t: 0.5 }`, groove 0.5, white oak flat. The opening rounds to 18 11/32 = 18.34375; raw movement 18.34375 × 0.014 = 0.2568, rounded up to 5/16. Expect `w` = 18.34375 + 1 − 0.3125 = 19.03125 (19 1/32), `l` = 32 + 1 − 0.125 = 32.875, `bearing` = 0.34375 (11/32), `bearingUnpinned` = 0.1875 (3/16).
  - **`a panel thicker than its groove gets a rabbet`:** t 0.75, `groove_width` 0.5, groove depth 0.5 gives `rabbet` `{ tongue: 0.5, width: 0.625 }`; t 0.5 gives `null`.
  - **`species without shrinkage gets no movement`:** `movement` 0; only the 1/8″ end clearance applies, along the grain.
  - In `cutlist.test.ts`:
    - **`warns when a panel sits under 1/4 in each groove`:** `generateCutlist` on a model holding the flat-sawn board emits `PANEL_SHALLOW_IN_GROOVE` naming the board. The quartersawn one (exactly 1/4″) does not.
    - **`a panel that moves up and down says to pin it`:** a panel whose cross-grain axis is world Y has the pin note; turned a quarter about Z (`rot [0,0,90]`), it does not.
    - **`a thick panel says to rabbet its edge`.**
  - In `web/src/lib/cutlist.test.ts:15`, the expected species entry gains `shrink_rad_pct`, and `buildCutlistOpts` passes `mcSwing` from settings.
  - In `modelService.test.ts`, **`cherry shrinkage is corrected`:** after the migrations, `spc_black_cherry` has `shrink_tan_pct` 7.1.

- [ ] **Step 2: Run** `corepack pnpm@9.15.9 --filter @tenon/core exec vitest run src/cutlist`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.**
  - **Movement:** raw = opening₃₂ across the grain × (pct ÷ 100 ÷ 30) × mcSwing, where `pct` is `shrink_rad_pct` for `sawn: 'quarter'` and `shrink_tan_pct` otherwise; `movement = ceil(raw × 16) ÷ 16`.
  - **Vertical or not:** map the cross-grain local axis to world with the board's rotation (`eulerXYZToMat3` in `geometry/aabb.ts`).
  - **Warning:** in `generateCutlist`, emit `PANEL_SHALLOW_IN_GROOVE` when `bearing < 0.25 − 1e-9`. The message names the board, gives the bearing as a fraction, and suggests quartersawn stock, a deeper groove or narrower panels.
  - **Settings and species:** add `seasonal_mc_swing: z.number().positive()` to `SettingsSchema`. `loadCutlistOpts` selects `shrink_rad_pct` and passes `mcSwing` from settings, falling back to `SETTINGS_DEFAULTS`. Mirror both in the web's `buildCutlistOpts`.
  - **Old copy:** update the panel.ts header comment (it still quotes the 60% rule), and any `PANEL_MOVEMENT` text that quotes it.

- [ ] **Step 4: Run** the core cut list tests; build core; `corepack pnpm@9.15.9 -r typecheck`; then `corepack pnpm@9.15.9 --filter @tenon/server exec vitest run src/lib/modelService.test.ts` and `corepack pnpm@9.15.9 --filter @tenon/web exec vitest run src/lib/cutlist.test.ts`. Expected: PASS. Fix any existing cut list expectations that encoded the old gap; each changed expectation must match the new formula by hand calculation.

- [ ] **Step 5: Commit** `fix(cutlist): panel movement from a seasonal moisture swing, flat vs quartersawn, moisture when cut`.

---

### Task 2: Stub and loose tenons, and the door's tenon layout

**Files:**
- Create: `packages/core/src/geometry/jointLayout.ts`
- Modify: `packages/core/src/joint.ts` (`MortiseTenonParamsSchema`, and the comment at `:74`), `packages/core/src/geometry/preconditions.ts:134-146`, `packages/core/src/eval/joints/mortiseTenon.ts` (`layout`, `governingGroove`), `packages/core/src/cutlist/notes.ts:99-135`, `packages/core/src/cutlist/cutlist.ts` (loose-tenon rows), `packages/core/src/common.ts` (WarningCode), `packages/core/src/index.ts`
- Test: `packages/core/src/geometry/__tests__/preconditions.test.ts`, `packages/core/src/geometry/__tests__/jointLayout.test.ts` (new), `packages/core/src/eval/__tests__/evaluate.test.ts`, `packages/core/src/cutlist/__tests__/notes.test.ts`, `packages/core/src/cutlist/__tests__/cutlist.test.ts`

**Interfaces:**
- Produces: `MortiseTenonParams.stub: boolean` and `MortiseTenonParams.loose: boolean` (both default `false`; `checkJointPrecondition` refuses both on one joint).
- Semantics when `stub` is true:
  - Engagement must equal the depth of board `a`'s edge groove on the edge that `b` enters, within 1/64″. The ½″ minimum does not apply.
  - Tenon thickness defaults to that groove's width (an explicit `thickness` still wins).
  - `width_shoulders` is treated as `[0, 0]` (a full-width tenon) and `haunch` as `'none'`, whatever was passed.
  - `depth` and `through` are ignored: a joint switched to stub while its depth is linked to 3″ is still mortised only groove-deep.
- **The door's tenon layout** (decided 2026-12-14, see "Decided after the review" item 4). These change `layout()` for every mortise and tenon, stub or not:
  - **Shoulders:** each width shoulder is at least the depth of `b`'s own edge groove on that edge. Today the rail's own ½″ groove cuts ⅛″ off a tenon with the default ⅜″ shoulder, and the mortise is ⅛″ wider than the tenon.
  - **Haunch width:** unchanged, `haunch_len` defaulting to U/4, which is a third of the tenon's width (L = (U − L) ÷ 3). The comment at `joint.ts:74` says "1/3 tenon width"; reword it to say both, so nobody "fixes" the code to U/3.
  - **Double tenons with a haunch:** the middle third is no longer cut right back. It stays as a stub as long as the haunch (the groove depth) and as thick as the tenon, like the haunch itself.
  - No existing snapshot has a grooved rail (`eval/__tests__/joints.golden.test.ts:52-79`), so the snapshots stay the same.
- `export function jointLayout(a: Board, b: Board, params: MortiseTenonParams): MTLayoutSummary | null`, in `geometry/jointLayout.ts`, works from two plain boards (no Manifold, no `BoardSolid` from the evaluator):
  - `MTLayoutSummary = { tenonBands: Band[]; gapBand: Band | null; haunchBand: Band | null; tenonThk: number; depth: number; through: boolean; stub: boolean; loose: boolean; shoulders: { lo: number; hi: number } }`, in world coordinates along the rail's width.
  - The carve's `layout()`, `checkJointPrecondition` (for the stub's groove), `notes.ts` and the screen all use it, so the cut list no longer re-derives the layout on its own. Today `notes.ts` approximates it and would print a through mortise for a stub.
  - `grooveFacing(a: Board, b: Board)` replaces `governingGroove`'s need for a `BoardSolid`. It lives in `geometry/`, not in `eval/joints/`: `mortiseTenon.ts:16` already imports `CONTACT_TOL` from `preconditions.ts`, so `preconditions.ts` importing `mortiseTenon.ts` would be circular. Manifold is not the issue: `mortiseTenon.ts` and `util.ts` import none, and `preconditions.ts:18` already imports from `eval/joints`.
- **Warnings** (lint, not refusals):
  - the existing `HAUNCH_GROOVE_MISMATCH` already fires when the tenon's thickness differs from the groove's width on a haunched joint; keep it;
  - new `TENON_THIN_FOR_STOCK` when the tenon is thinner than a quarter of `b`'s thickness, naming both and suggesting a thickness.
- **Cut-list notes** (`notes.ts`): a board with mortise-and-tenon ends gets "*N* between shoulders", where *N* is its length less the tenon depth at each end.
- **Loose tenons** (`loose: true`; "Decided after the review" item 6):
  - The boards touch instead of overlapping: the rail's end sits on the stile's edge. `checkJointPrecondition` takes the loose path first. An overlap along the insertion axis over `CONTACT_TOL` fails ("for a loose tenon, cut the top rail to meet the left stile"); the ½″ minimum does not apply; `depth` is required, since there is no engagement to default from; a depth that reaches the far side of either board fails, naming it.
  - `jointLayout` gives the band a haunched tenon would have (shoulders past the groove, the haunch's width left uncut), with `loose: true` and `haunchBand` and `gapBand` null. `twin`, `through`, `wedged` and `drawbore` are ignored; `haunch` only moves the band.
  - The carve cuts two mortises, each the band × the tenon thickness: `depth` into the stile from the contact face, and `depth` into the rail's end. Nothing is cut off the rail's cheeks or shoulders.
  - `notes.ts`: the rail gets "mortise each end *d* deep for a loose tenon *w* wide, *t* thick"; the stile's mortise note gives *d* deep, never through.
  - `cutlist.ts`: after the boards, one row per distinct loose tenon: the rail's species, `l` = 2 × depth − 1/16, `w` = the band's width, `t` = the tenon's thickness; `qty` = how many joints share it; note "loose tenon: glued into two *d*-deep mortises, 1/16″ short so it can't bottom out"; `boardIds` = the rails it serves. It takes the same rough allowances and board feet as any solid row.

- [ ] **Step 1: Write the failing tests.**
  - **`stub tenon of 3/8 into a 3/8 groove passes`:** a ¾″ stile with an edge groove `{ edge, depth: 0.375, width: 0.25 }` facing the rail; the rail overlaps it by 0.375.
  - **`stub tenon must match the groove depth`:** a 0.5 overlap fails. The reason contains "stub tenon" and the groove depth.
  - **`stub tenon needs a groove`:** no groove fails, and the reason says to add an edge groove.
  - **`non-stub 3/8 still fails`:** the ½″ minimum still applies.
  - **`stub ignores depth and through`:** `stub: true` with `depth: 3` lays out a mortise 0.375 deep, and its cut-list notes say 0.375 deep, not through.
  - In `evaluate.test.ts`, **`stub tenon is full width and groove thick`:** carve the passing pair. The rail's cut bounding box over the engagement region equals the rail's full width × 0.25 thick.
  - In `jointLayout.test.ts`, on the pocket door's corners (a 5″ stile, 1¾″ thick, with a ½ × ½ groove; tenon depth 3, thickness ½):
    - **`top rail: shoulder at the groove, haunch at the top`:** a 5″ rail grooved ½″ on its bottom edge, `haunch: 'square'`. From the bottom: shoulder ½, tenon 3⅜, haunch 1⅛ (U = 4½, L = U/4).
    - **`bottom rail: double tenons with a stub between`:** a 10″ rail grooved on its top edge, `haunch: 'square'`, `twin: true`. From the bottom: haunch 2⅜, tenon 2⅜, stub 2⅜ (groove-deep, tenon-thick), tenon 2⅜, shoulder ½.
    - **`middle rail: shoulders both sides, no haunch`:** a 5″ rail grooved on both edges, `haunch: 'none'`: shoulders ½ and ½, one tenon 4.
    - **`thin tenon for the stock warns`:** a ¼″ tenon in 1¾″ stock gives `TENON_THIN_FOR_STOCK`.
  - In `notes.test.ts`, **`rails say their length between shoulders`:** a 38″ rail with 3″ tenons at both ends has "32 between shoulders".
  - Loose tenons, on the same stile with a 32″ top rail (5″, grooved ½″ on its bottom edge) whose end touches the stile's edge, `haunch: 'square'`, `thickness: 0.5`, `loose: true`, `depth: 3`:
    - in `preconditions.test.ts`, **`loose tenon needs touching boards`:** the rail overlapping the stile by ½″ fails, and the reason says to cut the rail to meet the stile; touching passes;
    - **`loose tenon needs a depth`:** no `depth` fails;
    - **`loose tenon can't pass the stile`:** `depth: 5` into the 5″ stile fails, naming the stile;
    - in `jointLayout.test.ts`, **`loose tenon: the haunched band, no haunch`:** one band from ½ to 3⅞ above the rail's bottom edge, `haunchBand` null;
    - in `evaluate.test.ts`, **`loose tenon mortises both boards`:** the stile loses 3⅜ × ½ × 3 from its edge and the rail loses the same from its end; the rail keeps its 32″ length and its cheeks;
    - in `cutlist.test.ts`, **`loose tenons get their own row`:** with the joint at both ends, one row of qty 2, finished 5 15/16 × 3⅜ × ½, in the rail's species, with the "can't bottom out" note.

- [ ] **Step 2: Run** `corepack pnpm@9.15.9 --filter @tenon/core exec vitest run src/geometry src/eval src/cutlist`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.**
  - Add `stub: z.boolean().default(false)` and `loose: z.boolean().default(false)` to the schema.
  - Write `geometry/jointLayout.ts` (`jointLayout`, `grooveFacing`), moving the width layout out of `mortiseTenon.ts` with the shoulder and double-tenon changes above. The carve's `layout()` calls it.
  - In `checkJointPrecondition`, the `mortise_tenon` branch takes the stub path first, finding the groove with `grooveFacing`.
  - `notes.ts` builds its mortise, tenon and haunch notes from `jointLayout`, and adds "between shoulders".
  - The loose path: precondition, carve (two mortises), notes, and the loose-tenon rows in `generateCutlist`.
  - Export `jointLayout` and `MTLayoutSummary` from the core index.

- [ ] **Step 4: Run** the full core suite: `corepack pnpm@9.15.9 --filter @tenon/core test`. Expected: PASS, golden snapshots unchanged.

- [ ] **Step 5: Commit** `feat(joints): stub and loose tenons, shoulders past the rail's groove, a pure joint layout`.

---

### Task 3: Op application lives in core

**Files:**
- Create: `packages/core/src/apply.ts` (moved from `packages/server/src/lib/applyOps.ts`)
- Modify: `packages/core/src/index.ts`, `packages/server/src/lib/modelService.ts`, `packages/web/src/lib/clientOps.ts`
- Delete: `packages/server/src/lib/applyOps.ts`
- Test: `packages/core/src/__tests__/apply.test.ts` (new)

**Interfaces:**
- Produces:
  - `export type ApplyResult = { model: Model; applied: string[] }`.
  - `export function applyOps(model: Model, ops: Op[]): ApplyResult`. Same behaviour as the server's today: deep copy, assigns missing ids, `rev += 1`, sets `meta.updated_at`.
  - The argument order is deliberately flipped: the server's is `applyOps(ops, model)` (`server/src/lib/applyOps.ts:12`). Update every caller; the type checker finds them because `Op[]` and `Model` don't overlap.
  - Web `applyOpsLocal(model, ops)` becomes `applyOps(model, ops).model`.

- [ ] **Step 1: Write the failing test** `apply.test.ts`.
  - **`assigns ids and bumps rev`:** `add_board` without an id gets a `brd_` id listed in `applied`; `rev` goes up by 1.
  - **`does not mutate its input`:** the input model is unchanged afterwards.

- [ ] **Step 2: Run** `corepack pnpm@9.15.9 --filter @tenon/core exec vitest run src/__tests__/apply.test.ts`. Expected: FAIL (no export).

- [ ] **Step 3: Move the code.**
  - Move the server's `applyOps` into `core/src/apply.ts` and export it from the core index.
  - The server imports it from `@tenon/core`.
  - The web `applyOpsLocal` delegates to it. Keep the web's private `applyOne` as a one-line wrapper over core (`applyOps(m, [op])`, copied back into `m`): `invertOps` (`clientOps.ts:195`) applies one op at a time to its working copy, so it cannot simply be deleted.

- [ ] **Step 4: Run** build core, `corepack pnpm@9.15.9 -r typecheck`, then `corepack pnpm@9.15.9 -r test`. Expected: PASS everywhere.

- [ ] **Step 5: Commit** `refactor: one op applier in core for server, web and validation`.

---

### Task 4: The rules schema

**Files:**
- Create: `packages/core/src/rules/schema.ts`, `packages/core/src/rules/index.ts`
- Modify:
  - `packages/core/src/board.ts`, `model.ts`, `ids.ts`, `index.ts`;
  - **both** joint bases: the stored one in `packages/core/src/joint.ts:157` (used by `jointVariants`) and the strict op-input one in `packages/core/src/ops.ts:19` (`jointInputBase`);
  - `packages/core/src/cutlist/notes.ts`;
  - `makeEmptyModel` moves from `packages/server/src/lib/modelService.ts:21` to `packages/core/src/model.ts` (Task 10's `buildStarterPieces` needs it in core) and writes `doc_version: 2`; the server imports it;
  - the web builds board and model literals that will lack the new fields: `packages/web/src/ui/AddBoardDialog.tsx:37` (a `Board`) and `packages/web/src/ui/JointDialog.tsx:160` (a `Model`). Fill the new fields with their defaults.
- Test: `packages/core/src/rules/__tests__/schema.test.ts`, `packages/web/src/lib/clientOps.test.ts`

**Interfaces** (produced; later tasks use these names exactly):

```ts
// rules/schema.ts
AnchorSchema       = { of: 'piece' | brd_id, at: 'min' | 'max' | 'mid' }                    // a world-axis coordinate of a board's extent or the piece box
AxisRuleSchema     = discriminatedUnion('rule', [
  { rule: 'at', mine: 'min'|'max'|'mid', to: Anchor, offset: number (default 0) },        // position only; size = the board's dim on this axis
  { rule: 'span', from: Anchor, to: Anchor },                                             // position + size; hidden lengths added at each end
  { rule: 'repeat', count: int ≥ 1, from: Anchor, to: Anchor } ])                         // count copies, equal gaps between from, copies, to
PlacementSchema    = discriminatedUnion('kind', [
  { kind: 'axes', x: AxisRule, y: AxisRule, z: AxisRule },
  { kind: 'mirror', of: brd_id, axis: 'x'|'y'|'z' },
  { kind: 'fills', opening: opn_id, fit: 'groove', across?: AxisRule } ])                 // `across` = rule for the axis normal to the opening;
                                                                                          // omitted → placed on the frame's groove (Task 6)
OpeningSchema      = discriminatedUnion('kind', [
  { id: opn_id, name, kind: 'rect', plane: 'xy'|'xz'|'yz', lo: [Anchor, Anchor], hi: [Anchor, Anchor] },
  { id: opn_id, name, kind: 'repeat_gaps', of: brd_id } ])                               // the count+1 gaps of that board's repeat
NamedNumberSchema  = { name: /^[a-z][a-z0-9_]*$/, label: string(min 1), value: number,
                       group?: string(min 1) }                                            // the screen's groups: Size, Frame, Panels, Joints
PieceSchema        = { size: [w, h, d] (positive), numbers: NamedNumber[] (default []),
                       from: { library_id: lib_id, name: string } | null (default null) } // "Your copy of … from the Doors shelf"
LinksSchema        = record(path string, number name)                                     // default {}
BoardGeneratedSchema = { from: brd_id, index: int ≥ 1 } | null
JointGeneratedSchema = { from: jnt_id, index: int ≥ 1 } | null
HardwareTypeSchema = { name, kind: 'butt_hinge'|'knob'|'bar_pull'|'pocket_hanger'|'flush_pull'|'edge_pull',
                       size: [u, v, out] (positive), unit_cost: number ≥ 0 | null (default null), supplier: string | null (default null) }
HardwarePlacementSchema = { id: hwp_id, type: HardwareType, on: brd_id,
                       face: 'left'|'right'|'bottom'|'top'|'back'|'front',               // board-local X−, X+, Y−, Y+, Z−, Z+
                       u: { from: 'min'|'max', dist: number ≥ 0 }, v: { from: 'min'|'max', dist: number ≥ 0 } }
                                                                                          // measured from the door's edges (Task 9)
// types: Anchor, AxisRule, Placement, Opening, NamedNumber, Piece, Links, HardwareType, HardwarePlacement
```

- **New board fields** (all with defaults, so v1 documents still parse):
  - `place: Placement | null = null`
  - `links: Links = {}`
  - `generated: BoardGenerated = null`
  - `sawn` (already added in Task 1)
  - `shape_note: string | null = null`
- **New joint fields**, on both joint bases: `links: Links = {}`, `generated: JointGenerated = null`.
  - Undo re-sends a stored joint through the strict input base (`web/src/lib/clientOps.ts:141,163`). With the fields only on the stored base, undoing a removed joint would be rejected on every model, v1 included.
  - On input (`add_joint`, and `add_board`, whose `BoardInputSchema` extends the stored `BoardSchema` at `ops.ts:9`), a non-null `generated` is refused: copies are made only by the evaluator.
- **New model fields:** `piece: Piece | null = null`, `openings: Opening[] = []`, `hardware: HardwarePlacement[] = []`.
- **New id helpers:** `makeOpeningId()`, `makeHardwarePlacementId()`, `makeLibraryId()`.

- [ ] **Step 1: Write the failing tests** in `schema.test.ts`:
  - **`a v1 document parses with rules defaulted`:** reuse the `BOARD_A` shape from `modelService.test.ts`. Expect `place` null, `links` `{}`, `piece` null, `openings` `[]`.
  - **`placements parse`:** one `axes` placement with each axis rule, one `mirror`, one `fills` with `across` and one without.
  - **`repeat count must be a whole number of at least 1`:** 0 and 1.5 are rejected.
  - **`strict: unknown keys rejected`:** an extra key on an Anchor fails.
  - **`numbers carry a group; the piece remembers where it came from`.**
  - **`a stored joint re-sent as input is accepted`:** a joint parsed by the stored schema, with `links` set, parses through `JointInputSchema`. With `generated` set, it is refused.
  - **`shape note shows in the cut list notes`:** a board with `shape_note: 'arched top rail, 1-1/2 in rise'` has a note "Shaped later: arched top rail, 1-1/2 in rise" in `generateCutlist`.
  - In `clientOps.test.ts`, **`undo re-adds a removed joint`:** remove a joint that has `links`, invert, apply; the joint is back, with its links.

- [ ] **Step 2: Run** `corepack pnpm@9.15.9 --filter @tenon/core exec vitest run src/rules src/cutlist`. Expected: FAIL.

- [ ] **Step 3: Implement** the schemas exactly as listed, the joint fields on both bases, the cut list note in `notes.ts`, and the `makeEmptyModel` move.

- [ ] **Step 4: Run** build core, `corepack pnpm@9.15.9 -r typecheck`, then `corepack pnpm@9.15.9 -r test`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(core): rules schema — placements, named numbers, links, openings, hardware`.

---

### Task 5: Evaluator, part 1 — links, at, span, mirror, hidden lengths

**Files:**
- Create: `packages/core/src/rules/links.ts`, `packages/core/src/rules/hidden.ts`, `packages/core/src/rules/evaluate.ts`
- Test: `packages/core/src/rules/__tests__/links.test.ts`, `hidden.test.ts`, `evaluate.test.ts`

**Interfaces:**
- Consumes: Task 4 schemas; `worldAABB`, `isAxisAligned` (`geometry/aabb.ts`).
- Produces:

```ts
export type RuleErrorCode = 'RULE_NO_PIECE' | 'RULE_UNKNOWN_NUMBER' | 'RULE_BAD_LINK' | 'RULE_UNKNOWN_ANCHOR'
  | 'RULE_NOT_AXIS_ALIGNED' | 'RULE_CYCLE' | 'RULE_SPAN_TOO_SHORT' | 'RULE_TENON_DEPTH_MISSING'
  | 'RULE_TENON_TOO_LONG' | 'RULE_GROOVE_TOO_DEEP'
  | 'RULE_SPAN_JOINT_UNSUPPORTED' | 'RULE_STUB_NO_GROOVE' | 'RULE_REPEAT_NEEDS_SPAN' | 'RULE_OPENING_EMPTY'
  | 'RULE_FILL_NEEDS_PANEL_FIT' | 'RULE_PANEL_PROUD' | 'RULE_BAD_COUNT' | 'RULE_TOO_MANY_BOARDS'
export type RuleError = { code: RuleErrorCode; msg: string; boards?: string[]; joints?: string[] }

// Why a size follows: the terms the evaluator used for each driven axis of a board.
export type ExplainTerm =
  | { kind: 'piece'; axis: 'x'|'y'|'z'; at: 'min'|'max'|'mid'; value: number }
  | { kind: 'anchor'; board: string; at: 'min'|'max'|'mid'; value: number }
  | { kind: 'number'; name: string; value: number }
  | { kind: 'engagement'; joint: string; end: 'lo'|'hi'; value: number }   // a tenon, stub or housing
  | { kind: 'gap'; count: number; value: number }                          // repeats and fills (Task 6)
export type AxisExplain = { rule: 'at'|'span'|'repeat'|'mirror'|'fills'; value: number; terms: ExplainTerm[] }
export type Explain = Record<string, Partial<Record<'x'|'y'|'z', AxisExplain>>>

export type RuleResult = { model: Model; errors: RuleError[]; explain: Explain }

// links.ts
export function isLinkPath(target: 'board' | 'joint', path: string): boolean
export function applyLinks(model: Model): RuleResult
// hidden.ts
export function spanEndEngagement(model: Model, spanBoard: Board, anchorBoard: Board): number | RuleError
// evaluate.ts
export function evaluateRules(model: Model): RuleResult   // pure; returns a new model
```

**Link paths:**
- Boards: `dims.l`, `dims.w`, `dims.t`, `edge_grooves.<i>.depth`, `edge_grooves.<i>.width`, `edge_grooves.<i>.offset`, `panel_fit.groove_depth`, `panel_fit.groove_width`, `place.<x|y|z>.offset`, `place.<x|y|z>.count`, `place.across.offset`.
- Joints: `params.<key>` for any numeric param of the joint's type.
- A link whose number is missing gives `RULE_UNKNOWN_NUMBER`.
- A `count` link to a value that isn't a whole number ≥ 1 gives `RULE_BAD_COUNT`.

**Evaluation order and rules:**

1. Strip generated boards and joints.
2. `applyLinks`.
3. Topologically order the ruled boards by their dependencies: anchor boards, mirror sources, and for `fills` the boards behind its opening. A cycle gives `RULE_CYCLE`, naming every board in it.
4. Evaluate each ruled board in that order, against the already-evaluated state.

- **The piece box:** an anchor `{ of: 'piece', at }` is `0`, `size[axis]` or `size[axis] / 2`.
- **Board anchors:** an anchor `{ of: id, at }` reads `worldAABB` of that board (already evaluated). A board that is not axis-aligned gives `RULE_NOT_AXIS_ALIGNED`.
- **`at`:** sets the board's centre on that axis so that its `mine` edge sits at `anchor + offset`. Its size on the axis is the local dim mapped there by its rotation.
- **`span`:** the extent is `[lo − e_lo, hi + e_hi]`.
  - `lo` is the value of `from` and `hi` the value of `to`, **as given, not sorted**. Sorting would accept an impossible span: with `stile_w = 22` on a 42″ door the anchors are 22 and 20, and sorted, `hi − lo` would be 2.
  - `e` is `spanEndEngagement` at the end whose anchor names a board (0 for the piece).
  - It sets the mapped local dim. If `hi − lo ≤ 0`, the result is `RULE_SPAN_TOO_SHORT`.
- **`spanEndEngagement`:** finds the single joint between the two boards (two joints gives `RULE_SPAN_JOINT_UNSUPPORTED`).
  - no joint, or `butt`: 0;
  - `mortise_tenon` with the span board as `b`:
    - if `loose`: 0, the rail stops at the stile. A depth that reaches or passes the anchor board's extent along the span axis gives `RULE_TENON_TOO_LONG` with no through fix ("make the loose tenon shorter than 5″");
    - if `stub`: the depth of the anchor board's edge groove facing the span board, else `RULE_STUB_NO_GROOVE`;
    - else if `through: true`: the anchor board's extent along the span axis (the tenon runs to its far edge);
    - else `params.depth`, else `RULE_TENON_DEPTH_MISSING` ("set a tenon length on …"). A depth that reaches or passes the anchor board's extent along the span axis (within 1/64″) gives `RULE_TENON_TOO_LONG`: "A 5″ tenon on the top rail would come out the far side of the 5″ left stile. Make the tenon shorter than 5″, or make it a through tenon."
  - `housing` with the span board as `b`: `params.depth ?? anchor.dims.t / 3`;
  - any other type: `RULE_SPAN_JOINT_UNSUPPORTED`, naming the type.
- **Grooves:** after links, an edge groove on a ruled board whose depth reaches the board's dimension it is cut into (the width for an edge on `top` or `bottom`) gives `RULE_GROOVE_TOO_DEEP`, naming the board and the largest depth that fits.
- **`mirror`:** copies the source's `dims`, `species`, `kind`, `grain`, `sawn`, `edge_grooves`, `edge_profiles`, `panel_fit`, `glue_up` and `shape_note`, and keeps the source's rotation.
  - The centre is reflected across the piece's mid plane on `axis`: `c' = size[axis] − c`.
  - Feature sides are swapped along the local axis that maps to `axis`: X swaps `left`↔`right`, Y swaps `top`↔`bottom`, Z swaps `front`↔`back` on `face`.
- **Joints:** rule evaluation never adds, removes or reorders user joints.
- **Explain:** every driven axis records the terms it used. For the pocket door's top rail on X: `span`, value 38, terms anchor (left stile max, 5), anchor (right stile min, 37), engagement 3, engagement 3. The screen shows "38 = 32 + 3 + 3" and, one step further, "32 = 42 − 5 − 5" from the stiles' own explain.

- [ ] **Step 1: Write the failing tests.**
  - **`links.test.ts`:**
    - `dims.w follows stile_w`;
    - `an unknown number is refused` (`RULE_UNKNOWN_NUMBER`);
    - `isLinkPath accepts listed paths and refuses others` (e.g. `transform.pos.0` refused).
  - **`hidden.test.ts`:**
    - `mortise and tenon adds its depth` (depth 3 → 3);
    - `missing tenon depth is refused`;
    - `butt adds nothing`;
    - `stub adds the groove depth` (0.375);
    - `a through tenon adds the stile's width` (5);
    - `a loose tenon adds nothing` (0), and `a loose tenon as deep as the stile is refused` (`RULE_TENON_TOO_LONG`, no through fix);
    - `a blind tenon as long as the stile is refused` (depth 5 into a 5″ stile gives `RULE_TENON_TOO_LONG`, and the message says to make it through);
    - `bridle is unsupported` (`RULE_SPAN_JOINT_UNSUPPORTED`).
  - **`evaluate.test.ts`**, using a frame fixture built in the test: piece `[42, 80, 1.75]`; left stile `at x min 0`, `span y piece`, `at z min 0`, rot `[0,0,90]`, `dims.w` linked to `stile_w = 5`; right stile mirrors it on `x`; top rail spans from the left stile's max to the right stile's min, with an M&T of depth 3 at each end.
    - **`stiles land at the piece edges`:** the left stile's world X extent is [0, 5] and the right stile's is [37, 42].
    - **`a span between stiles includes both tenons`:** the top rail's `dims.l` is 32 + 2 × 3 = 38, and its X extent is [2, 40].
    - **`explain gives the rail's sum`:** the top rail's X explain is `span`, 38, with the two anchors (5 and 37) and two engagements of 3.
    - **`mirror swaps the groove side`:** a groove on the left stile's `bottom` edge appears on the right stile's `top` edge.
    - **`changing the number moves everything`:** with `stile_w = 4`, the rail's `dims.l` is 34 + 6 = 40.
    - **`cycles are refused`:** A at B, B at A gives `RULE_CYCLE` listing both names.
    - **`impossible span is refused`** (Review Focus 1): `stile_w = 22` gives `RULE_SPAN_TOO_SHORT` (from 22 to 20), naming the rail and both stiles. No board in the returned model has non-positive or NaN dims.
    - **`a groove as deep as the stile is refused`:** a 5″ groove on the 5″ stile gives `RULE_GROOVE_TOO_DEEP`.
    - **`evaluating twice changes nothing`:** `evaluateRules(evaluateRules(m).model)` deep-equals `evaluateRules(m)`.
    - **`free boards are untouched`:** a v1 board's dims and transform are identical after evaluation.
    - **`every rule error names a part and says what to change`:** for each error the tests in this task and Task 6 produce, `boards` (or `joints`) is non-empty, `msg` contains each named part's name, and `msg` contains one of "Make", "Set", "Use", "Remove", "Keep", "Add".

- [ ] **Step 2: Run** `corepack pnpm@9.15.9 --filter @tenon/core exec vitest run src/rules`. Expected: FAIL.

- [ ] **Step 3: Implement** `applyLinks`, `spanEndEngagement` and `evaluateRules` for `axes` (`at`/`span`) and `mirror`, with `explain`. Positions write `transform.pos` (the centre); rotations are never changed. A board whose placement is `fills`, or whose axes include `repeat`, is skipped until Task 6.

- [ ] **Step 4: Run** the same command. Expected: PASS.

- [ ] **Step 5: Commit** `feat(rules): evaluator — named numbers, at/span/mirror, joint hidden lengths`.

---

### Task 6: Evaluator, part 2 — repeats, openings, fills

**Files:**
- Create: `packages/core/src/rules/openings.ts`
- Modify: `packages/core/src/rules/evaluate.ts`
- Test: `packages/core/src/rules/__tests__/openings.test.ts`, `evaluate.test.ts`

**Interfaces:**
- Produces:

```ts
export type ResolvedOpening = { id: string; index: number; plane: 'xy'|'xz'|'yz'; min: [number, number]; max: [number, number] }
export function resolveOpenings(model: Model): { openings: ResolvedOpening[]; errors: RuleError[] }   // on an evaluated model
```

**Repeats:**
- A `repeat` axis rule places `count` copies of the board (thickness on that axis `s`) between `from` and `to`, with equal gaps `g = (span − count × s) / (count + 1)`. `g ≤ 0` gives `RULE_SPAN_TOO_SHORT`.
- The source board takes position 0 (the one nearest `from`).
- Copies `k = 1..count−1` are output boards with id `<sourceId>__<k>`, name `<source name> <k+1>` and `generated: { from, index: k }`. Every other field is copied from the evaluated source.
- Each joint on the source is copied for each copy: id `<jointId>__<k>`, the source id replaced by the copy id, `generated` set.
- The board's other axes must include exactly one `span`, otherwise `RULE_REPEAT_NEEDS_SPAN`. That span gives the openings' cross bounds.
- A count that would take the evaluated model past the 100-board contract gives `RULE_TOO_MANY_BOARDS`, naming the repeating board and the largest count that fits.

**Openings:**
- **`rect`:** resolves `lo` and `hi` anchors on the plane's two axes, giving one opening, index 0.
- **`repeat_gaps` of board R:** yields `count + 1` openings in order from `from`. On the repeat axis, the bounds run between `from`, each copy's edges and `to`. On the cross axis, the bounds are R's span anchors (the clear distance, without hidden lengths). The plane is the repeat axis plus the span axis.
- Any opening with a size ≤ 0 gives `RULE_OPENING_EMPTY`.

**Fills:**
- The board must be `kind: 'panel'` with `panel_fit`, else `RULE_FILL_NEEDS_PANEL_FIT`.
- For opening index 0 the board itself is the panel; for each further index `k` a generated copy `<panelId>__<k>`.
- Each panel's dims along the plane axes equal the opening size (the `panel_fit` convention: dims are the opening). Its centre on those axes is the opening's centre.
- **Its third axis** follows `across` when given. When `across` is omitted, the panel sits on the frame's groove: find the edge groove facing the opening on a board around it (`grooveFacing`, Task 2), and its band across the door (the groove's centre ± width ÷ 2).
  - A panel no thicker than the groove is centred on the groove.
  - A thicker panel has its back face on the groove's back wall; its front edges are rabbeted down to the groove's width (Task 1's cut-list note).
  - A panel whose front face would then stand past the frame's front face gives `RULE_PANEL_PROUD`: "A 1 1/4″ panel would stand 1/8″ proud of the door's front. Make the panel 1 1/8″ or thinner, or move the groove back."
- **Explain:** the panel's plane axes record the opening (for `repeat_gaps`: the door height, the rails and the count, so the screen can show "(80 − 5 − 10 − 2 × 5) ÷ 3").

**Count changes:** change a repeat count and re-evaluate, and copies, generated joints and panels appear or disappear to match.

- [ ] **Step 1: Write the failing tests.**
  - **`openings.test.ts`:**
    - **`rect opening between stile and rail edges`:** gives the expected min and max.
    - **`repeat gaps on the three-panel frame`:** the Task 5 frame plus a bottom rail (`at y min 0`, w 10), a middle rail repeating 2 between the bottom rail's max (10) and the top rail's min (75), w 5, spanning the stiles. Expect three openings, each 32 wide and 18.333 tall (`toBeCloseTo(55/3, 4)`), at y [10, 28.333], [33.333, 51.667], [56.667, 75].
  - **`evaluate.test.ts`:**
    - **`repeat makes copies and joints`:** with count 2 there is one generated rail `brd_rail_mid__1` centred at y ≈ 54.1667, and two generated joints.
    - **`a panel fills every gap`:** a `panel` with `fills` `repeat_gaps` gives 3 panels, each with dims 32 × 18.333 and `generated` set on 2 of them.
    - **`the panel sits on the groove`:** with no `across`, a ½″ panel in the ½″ groove of a 1¾″ frame spans z [0.625, 1.125]. A ¾″ panel spans [0.625, 1.375]. A 1¼″ panel is refused with `RULE_PANEL_PROUD` (0.625 + 1.25 = 1.875 > 1.75).
    - **`count 3 adds a fourth panel; back to 2 removes it`.**
    - **`count through a named number`:** `mid_rails = 3` linked to `place.y.count` gives 4 panels.
    - **`bad counts are refused`** (Review Focus 5): 0, −1 and 1.5 via the number each give `RULE_BAD_COUNT`. The message says "to have a single panel, remove the middle rail".
    - **`too many copies are refused`:** `mid_rails = 60` gives `RULE_TOO_MANY_BOARDS`.
    - **`a 100-board model evaluates quickly`:** a frame with a repeat that brings the model to 100 boards evaluates without errors in under 500 ms (a guard against something quadratic, not a benchmark).
    - **`no collisions in the evaluated door`:** `recomputeWarnings(evaluated)` has no `UNRESOLVED_COLLISION` and no `JOINT_PRECONDITION_FAILED`. The frame has M&T joints (depth 3, linked thickness 0.5) on all rail ends and ½″ grooves on the inner edges.

- [ ] **Step 2: Run** `corepack pnpm@9.15.9 --filter @tenon/core exec vitest run src/rules`. Expected: FAIL.

- [ ] **Step 3: Implement** repeats, `resolveOpenings` and fills inside `evaluateRules`. Order: a `fills` board depends on its opening's boards, and a `repeat_gaps` opening depends on R.

- [ ] **Step 4: Run** the core suite: `corepack pnpm@9.15.9 --filter @tenon/core test`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(rules): repeats, openings and panels that fill them`.

---

### Task 7: Rule ops and validation

**Files:**
- Create: `packages/core/src/rules/ops.ts`
- Modify: `packages/core/src/ops.ts` (`OpSchema` union, exported op types), `packages/core/src/apply.ts`, `packages/core/src/validators.ts` (`ValidationResult`), `packages/core/src/common.ts` (`OpResult`), `packages/server/src/lib/modelService.ts`, `packages/server/src/mcp/server.ts:315-322` (the `apply_model_ops` description lists ops by name)
- Test: `packages/core/src/rules/__tests__/ops.test.ts`, `packages/core/src/validators.test.ts`, `packages/server/src/lib/modelService.test.ts`

**Interfaces:**
- **New ops** (in `OpSchema`, so REST and `apply_model_ops` accept them):
  - `set_piece_size { size: [w,h,d] }`: creates `piece` when null.
  - `set_number { name, value, label?, group? }`: `label` is required when creating.
  - `remove_number { name }`.
  - `set_placement { id: brd_id, place: Placement | null }`: `null` frees the board, keeping its current evaluated dims and transform as literals.
  - `set_links { target: brd_id | jnt_id, links: record(path, name | null) }`: `null` removes a link.
  - `add_opening { opening (id optional) }`, `remove_opening { id }`.
  - `add_hardware`, `update_hardware`, `remove_hardware` are defined in Task 9.
  - Add every new op to the `apply_model_ops` description in `mcp/server.ts`.
- **Clearing a joint param:** in an `update_joint` params patch, `null` removes that key, so an optional param goes back to its default (the screen's "Back to a quarter of the rail" clears `haunch_len`). Today `applyOps` merges the patch as-is (`server/src/lib/applyOps.ts:91-105`) and the per-type validation would reject `null`.
- `export function applyRuleOp(m: Model, op: RuleOp, applied: string[]): void`, called from `applyOps`.
- `applyOps` ends with `evaluateRules`. If that reports errors, `applyOps` still returns the model, but validation (below) will already have refused the batch.
- `ValidationResult` and `OpResult` gain `rule_errors: RuleError[]` beside the error strings, so the screen can offer a fix by code ("Remove the middle rail", "Make it a through tenon") without parsing text. The fixes themselves are Part B.

**Validation** (`validateOps`):

- **Step 2, referential checks on the sim state:**
  - Every new op's ids must exist.
  - Ids supplied on creation must not contain `__` (Global Constraints). Server-made ids are not checked.
  - Any op naming a generated board or joint (by its `generated` field) is refused: "*X* is copy *k* of *Y*; change *Y* instead".
  - `transform_board` on a board with `place` is refused, naming the rule and saying to set it free first.
  - `update_board` is refused, naming the rule or number to change instead, when it sets:
    - `transform`, except a quarter turn of a `fills` panel about the opening's normal (the screen's "grain runs across / up and down"; the panel re-fills its opening);
    - a dim that is driven (span, fills, mirror);
    - any path that is linked (`dims.w` linked to `stile_w`, `edge_grooves.0.depth` linked to `groove_d`, …);
    - on a mirror, any field it copies from its source (Task 5's list).
  - `update_joint` that sets a linked param is refused, naming the number to change instead.
  - `remove_board` of a board referenced by another's anchors, mirror, opening, `repeat_gaps` or hardware is refused, listing every dependent by name.
  - `remove_number` that is still linked is refused, listing the users.
  - `set_links` with a path for which `isLinkPath` fails is refused.
- **New step, before the joint preconditions:** apply the batch with `applyOps` and run `evaluateRules`. Any `RuleError` makes `ok: false`, with errors as `` `${code}: ${msg}` `` and the `RuleError`s themselves in `rule_errors`.
- **Step 3** (joint preconditions) then reads board geometry from that evaluated model instead of rebuilding it from the ops.

- [ ] **Step 1: Write the failing tests.**
  - **`ops.test.ts`:**
    - `set_number creates then updates`;
    - `set_placement null keeps evaluated geometry`;
    - `set_links null removes`;
    - `add_opening assigns opn_ id`;
    - `update_joint with a null param clears it`: `haunch_len: 1.25` then `haunch_len: null` leaves no `haunch_len` key, and the layout goes back to U/4.
  - **`validators.test.ts`:**
    - **`ops on generated copies are refused`:** the message contains "change Middle rail instead".
    - **`a server id with __ is not a copy`:** a board with id `brd__x1__y2` and `generated: null` can be updated; `add_board` with that explicit id is refused.
    - **`moving a ruled board is refused`.**
    - **`a fills panel can turn a quarter`:** `update_board` with the panel's `rot` turned 90° about the opening's normal is accepted; any other rotation is refused.
    - **`driven dim edit is refused`:** e.g. `update_board` on the rail's `dims.l`.
    - **`linked fields are refused`:** `update_board` setting the stile's linked `dims.w`, `update_joint` setting a linked `params.depth`, and `update_board` setting a mirror's `edge_grooves` each name the number or source to change instead.
    - **`removing a referenced board lists dependents`** (Review Focus 2): remove the left stile; the error names the top rail, bottom rail, middle rail, right stile and the panel.
    - **`removing a linked number lists users`.**
    - **`a batch whose evaluation fails is refused whole`:** `set_number stile_w 22` together with an unrelated `set_model_meta` gives `ok: false` with the model unchanged, and `rule_errors[0].code` is `RULE_SPAN_TOO_SHORT`.
    - **`a rail and its joint can be added in one batch`:** `add_board` with a span placement, then `add_joint` (M&T, depth 3) between it and a stile, passes the preconditions because the evaluation gives the overlap first.
    - **`v1 documents are unaffected`** (Review Focus 3): a v1 fixture run through `validateOps` + `applyOps` with an `update_board` rename has every other field of every board identical. `evaluateRules` on the fixture returns its boards unchanged, with no errors.
  - **`modelService.test.ts`, `rule ops commit through REST pipeline`:** `applyOpsCommit` with `set_piece_size` + `set_number` + `set_placement` returns 200, and `loadModel` shows the evaluated dims. A refused batch returns `rule_errors`.

- [ ] **Step 2: Run** `corepack pnpm@9.15.9 --filter @tenon/core test`, build core, and `corepack pnpm@9.15.9 --filter @tenon/server test`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** the op schemas, `applyRuleOp`, and the validation changes described above.

- [ ] **Step 4: Run** build core, `corepack pnpm@9.15.9 -r typecheck`, then `corepack pnpm@9.15.9 -r test`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(ops): rule ops, refusals that name what to change, evaluate before accept`.

---

### Task 8: Undo for the new ops (web)

**Files:**
- Modify: `packages/web/src/lib/clientOps.ts` (`invertOne`)
- Test: `packages/web/src/lib/clientOps.test.ts`

**Interfaces:**
- **Inverses** (each computed against the state just before the op):
  - `set_piece_size` → the previous size. When the piece was null, return `[]`: creating a piece is not undoable.
  - `set_number` → the previous value (and label and group, if those changed), or `remove_number` if it was created.
  - `remove_number` → `set_number` with the old value, label and group.
  - `set_placement` → the previous placement, or the previous literal dims and transform via `set_placement null` + `update_board`.
  - `set_links` → the previous values (`null` where there was none).
  - `add_opening` ↔ `remove_opening`.
  - `update_joint` (existing): a param that had no value before is restored with `null` (Task 7), not `undefined`, which JSON drops, so undoing a first `haunch_len` step really clears it.
  - The three hardware ops are added in Task 9.

- [ ] **Step 1: Write the failing test.** **`undo round-trips each rule op`:** for each op, `applyOpsLocal(applyOpsLocal(m, [op]), invertOps([op], m))` deep-equals `m`, ignoring `rev` and `meta.updated_at`.

- [ ] **Step 2: Build core, then run** `corepack pnpm@9.15.9 --filter @tenon/web exec vitest run src/lib/clientOps.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the inverses.

- [ ] **Step 4: Run** the same command. Expected: PASS.

- [ ] **Step 5: Commit** `feat(web): undo for rule ops`.

---

### Task 9: Hardware on parts

**Files:**
- Create: `packages/core/src/rules/hardware.ts`, `packages/server/src/lib/hardwareSync.ts`, `packages/server/migrations/005_hardware_from_drawing.sql`
- Modify: `packages/core/src/rules/ops.ts`, `packages/core/src/validators.ts`, `packages/core/src/common.ts` (WarningCode), `packages/web/src/lib/clientOps.ts`, `packages/server/src/lib/modelService.ts` (`applyOpsCommit`, `updateModelMeta`, `deleteModel`)
- Test: `packages/core/src/rules/__tests__/hardware.test.ts`, `packages/server/src/lib/hardwareSync.test.ts`

**Interfaces:**
- **Ops:**
  - `add_hardware { placement (id optional) }`
  - `update_hardware { id, patch: Partial<Omit<HardwarePlacement,'id'>> }`
  - `remove_hardware { id }`
  - `on` must name an existing, non-generated board. Removing that board is refused (Task 7 dependents).
  - `on` naming a floating panel (`kind: 'panel'` with `panel_fit`) is refused: "Hardware goes on a stile, a rail or a slab door, not on a panel: the panel moves in its grooves."
- **Where hardware sits.** Positions are measured from the **door's** edges, not the part's, as a woodworker lays them out ("1½″ from the edge, 36″ up").
  - `u` and `v` run along the face's in-plane axes. The face's in-plane axes in local order are: normal X → (Y, Z); normal Y → (X, Z); normal Z → (X, Y). Each maps to a world axis through the board's rotation.
  - `dist` is measured from the piece box's `min` or `max` on that world axis to the item's centre. A model with no `piece` (v1, or free boards) measures from the board's own face edges, as before.
  - The same item on the back face is a second placement with `face: 'back'`; the screen's "Put one on the back too" adds it.
  - Snapping (to the stile's centre line, to 36″ up) is the screen's job; the engine stores what it is given.
- `export function hardwareBox(model: Model, p: HardwarePlacement): { center: Vec3; size: Vec3; normal: Vec3 }`:
  - The box sits on the face: its centre is offset outward by `size[2] / 2`.
  - Everything is returned in world coordinates.
- **Warning** `HARDWARE_OVER_TENON`: the item's footprint on its face overlaps a mortise-and-tenon on the board it sits on (the joint's tenon bands from `jointLayout`, Task 2). The message names the item and the joint, and says how deep a recess can go before it reaches the tenon: the board's thickness less the tenon's thickness, halved (5/8″ on the pocket door).
- `export function syncDrawingHardware(db, modelId: string): void` keeps the job's hardware list in step with the drawing. It runs:
  - after every successful `applyOpsCommit` for a model whose `job_id` is set;
  - when a model's `job_id` changes (`updateModelMeta`): it removes the old job's drawing rows for that model and writes the new job's;
  - when a model is made from a library item into a job (Task 11);
  - when a model is deleted (`deleteModel`): its `from_drawing = 1` rows are deleted, not orphaned. Today `deleteModel` nulls `hardware.model_id`, which keeps hand-entered rows; keep that for them.
  - Each run deletes that model's rows with `from_drawing = 1`, then inserts one row per distinct `(type.kind, type.name)`: `item = name`, `qty = count`, `unit = 'ea'`, `unit_cost`, `supplier`, `from_drawing = 1`.
- **Migration** `005_hardware_from_drawing.sql`: `ALTER TABLE hardware ADD COLUMN from_drawing INTEGER NOT NULL DEFAULT 0;`. Its own file, because the runner is forward-only by version number (`server/src/db.ts:41`): a migration once run is never edited.

- [ ] **Step 1: Write the failing tests.**
  - **`flush pull 1-1/2 in from the door's edge, 36 in up, on the front face`:** a door piece `[42, 80, 1.75]`; the left stile `[5 wide, 80 long, 1.75]`, rot `[0,0,90]`, at x [0, 5]; a flush pull on `front`, `u` from `min` 1.5, `v` from `min` 36. Expect `center` = [1.5, 36, 1.75 + 0.0625] and `normal` = [0, 0, 1]. The same pull with `u` from `max` 40.5 lands at the same centre (42 − 40.5 = 1.5). (1½″ rather than 2½″: 2½″ is the stile's centre and could not tell `min` from `max`.)
  - **`measured from the door, not the part`:** the same pull on the right stile with `u` from `max` 1.5 has its centre at x = 40.5.
  - **`pocket hanger on the top edge`:** the normal points +Y.
  - **`hardware on a panel is refused`.**
  - **`a pull over a tenon warns`:** a flush pull on the left stile at 5″ up (over the bottom rail's lower tenon, which runs from 2⅜″ to 4¾″ up, and the pull is 2″ round) gives `HARDWARE_OVER_TENON` with 5/8″ in the message; at 36″ up it does not.
  - **`hardware lines follow the drawing`** (server): two flush pulls and one edge pull give rows `qty 2` and `qty 1` with `from_drawing = 1`. Removing one pull gives `qty 1`. A hand-entered row survives. Moving the model to another job moves its drawing rows. Deleting the model deletes its drawing rows and keeps the hand-entered one.
  - **`hardware ops undo`** (web): extend the Task 8 round-trip test.

- [ ] **Step 2: Run** the core, server and web tests for these files. Expected: FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run** build core, `corepack pnpm@9.15.9 -r typecheck`, then `corepack pnpm@9.15.9 -r test`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: hardware placed on parts, kept in step with the job's hardware list`.

---

### Task 10: Starter doors and the pocket-door golden test

**Files:**
- Create: `packages/core/src/rules/starters/threePanelDoor.ts`, `shakerCabinetDoor.ts`, `slabDoor.ts`, `hardware.ts`, `index.ts`
- Test: `packages/core/src/rules/__tests__/door.golden.test.ts`

**Interfaces:**
- `export const THREE_PANEL_DOOR_OPS: unknown[]` (and `SHAKER_CABINET_DOOR_OPS`, `SLAB_DOOR_OPS`): plain JSON-shaped op lists. They are data: the starter library is built with the app's own ops.
- `export function buildStarterPieces(): { shelf: 'doors'; name: string; doc: Model }[]`: applies each list to `makeEmptyModel` (moved to core in Task 4) through `validateOps` + `applyOps`, and throws if any is refused.
- `export const STARTER_HARDWARE: HardwareType[]`:

| name | kind | size [u, v, out] |
|---|---|---|
| Pocket door hanger | pocket_hanger | [3, 1.5, 1.5] |
| Flush cup pull, 2″ round | flush_pull | [2, 2, 0.125] |
| Edge pull | edge_pull | [1, 3.5, 0.125] |
| Butt hinge, 3″ | butt_hinge | [3, 1, 0.125] |
| Knob, 1¼″ | knob | [1.25, 1.25, 1.125] |
| Bar pull, 5″ | bar_pull | [5.5, 0.5, 1.25] |

**Three-panel door** (piece `[42, 80, 1.75]`, `spc_white_oak`):
- **Numbers** (the door's width, height and thickness are the piece size, shown in the Size group):

| name | label | group | value |
|---|---|---|---|
| stile_w | Stile width | Frame | 5 |
| top_rail_w | Top rail width | Frame | 5 |
| bottom_rail_w | Bottom rail width | Frame | 10 |
| mid_rails | Middle rails | Frame | 2 |
| mid_rail_w | Middle rail width | Frame | 5 |
| panel_t | Panel thickness | Panels | 0.5 |
| groove_d | Groove depth | Panels | 0.5 |
| groove_w | Groove width | Panels | 0.5 |
| tenon_len | Tenon length | Joints | 3 |
| tenon_t | Tenon thickness | Joints | 0.5 |

- There is no frame-thickness number: every frame board's `z` is a `span` from the piece's min to its max, so the door's one Thickness drives them.
- **Parts:**
  - Left stile: as in Task 5, with an inner-edge groove.
  - Right stile: mirror.
  - Top rail: `at y max piece`, groove on its bottom edge.
  - Bottom rail: `at y min piece`, groove on its top edge.
  - Middle rail: repeat `mid_rails` between the bottom rail's max and the top rail's min, grooves on both edges.
  - All rail ends are M&T with `depth` linked to `tenon_len` and `thickness` linked to `tenon_t`.
    - Top and bottom rails: `haunch: 'square'`. The bottom rail's joints also have `twin: true` (double tenons).
    - Middle rails: `haunch: 'none'`.
  - Grooves: depth linked to `groove_d`, width to `groove_w`.
  - Panel: `kind 'panel'`, `grain: 'x'` (across the door), `panel_fit.groove_depth` linked to `groove_d` and `panel_fit.groove_width` to `groove_w`, `t` linked to `panel_t`, `glue_up { strips: 4 }`. It fills the `repeat_gaps` opening of the middle rail, with no `across`: it sits on the groove (Task 6).
- **Shaker cabinet door** (piece `[15, 30, 0.75]`, `spc_black_cherry`):
  - Numbers: stile_w 2.25, top_rail_w 2.25, bottom_rail_w 2.75 (Frame); panel_t 0.25, groove_d 0.375, groove_w 0.25 (Panels).
  - Stub tenons at every rail end, one panel in a `rect` opening.
  - Panel `grain: 'x'` with rot `[0,0,90]`, so the grain runs up the door. Not `grain: 'y'`: the cut list splits strips and applies widths on `w` whatever the grain (`core/src/cutlist/cutlist.ts:115-125`).
- **Slab door:** piece `[15, 30, 0.75]`, one `spc_black_cherry` board filling the piece box (`at` on x, y and z), `glue_up { strips: 3 }`.

- [ ] **Step 1: Write the failing golden tests** (`door.golden.test.ts`, using `generateCutlist` and `fitPanel` with white oak `{ shrink_tan_pct: 10.5, shrink_rad_pct: 5.6 }` and cherry `{ shrink_tan_pct: 7.1, shrink_rad_pct: 3.7 }`, `mcSwing` 4):
  - **`three-panel door, 42 x 80`:**
    - stiles 80 × 5 × 1.75;
    - rails 38 long (top 5, bottom 10, two middle 5), and the top rail's notes say "32 between shoulders";
    - 3 panels of opening 32 × 18.333;
    - each panel's blank, from `fitPanel` (cut dry): the opening across rounds to 18 11/32; movement 18.34375 × 10.5 ÷ 100 ÷ 30 × 4 = 0.2568, rounded up to 5/16;
      - `w` (across) = 18 11/32 + 1 − 5/16 = 19 1/32 (`toBe(19.03125)`);
      - `l` (along) = 32 + 1 − 1/8 = 32 7/8;
      - `bearing` = 1/2 − 5/32 = 11/32, `bearingUnpinned` = 1/2 − 5/16 = 3/16;
    - the cut-list panel row is the strips: 3 panels × 4 strips = qty 12, finished 32 7/8 × 19 1/32 ÷ 4 = 4.7578125 × 0.5, with the pin note;
    - the joint layouts (`jointLayout`, Task 2): top rail ½″ shoulder, 3⅜″ tenon, 1⅛″ haunch; bottom rail 2⅜″ haunch, 2⅜″ tenon, 2⅜″ stub, 2⅜″ tenon, ½″ shoulder; middle rails ½″ shoulders and a 4″ tenon, no haunch;
    - no `PANEL_SHALLOW_IN_GROOVE`;
    - `recomputeWarnings` has no `UNRESOLVED_COLLISION` and no `JOINT_PRECONDITION_FAILED`.
  - **`width 36 makes the rails and panels follow`:** rails 32 long, panels 26 wide.
  - **`three middle rails make four panels`:** 4 panels, each (65 − 15) ÷ 4 = 12.5 tall.
  - **`resized to a 15 x 30 cabinet door`**, as **one** batch: now that a long blind tenon is refused, a resize done number by number passes through refused states (stile width 2.25 while the tenon is still 3).
    - Ops: `set_piece_size [15, 30, 0.75]`, then set_number stile_w 2.25, top_rail_w 2.25, bottom_rail_w 2.75, mid_rail_w 2.25, mid_rails 1, panel_t 0.25, groove_d 0.375, groove_w 0.25, tenon_len 1.25, tenon_t 0.25.
    - Expect: every rail 10.5 + 2 × 1.25 = 13 long; 2 panels, each opening 10.5 × 11.375; no rule errors; no `JOINT_PRECONDITION_FAILED`.
    - And: the first two ops alone followed by `set_number stile_w 2.25` are refused with `RULE_TENON_TOO_LONG`.
  - **`Shaker cabinet door with stub tenons`:** rails 10.5 + 0.75 = 11.25. The panel's blank (cherry, cut dry): movement 10.5 × 7.1 ÷ 100 ÷ 30 × 4 = 0.0994, rounded up to 1/8;
    - `w` (across) = 10.5 + 0.75 − 0.125 = 11 1/8;
    - `l` (along) = 25 + 0.75 − 0.125 = 25 5/8;
    - `bearing` = 3/8 − 1/16 = 5/16; no pin note (the panel moves sideways);
    - no `JOINT_PRECONDITION_FAILED`.
  - **`removing the middle rail`:** the batch the screen's fix button sends, on the three-panel door:
    - `add_opening` a `rect` from the left stile's max and the bottom rail's max to the right stile's min and the top rail's min;
    - `set_placement` the panel to fill it;
    - `remove_opening` the `repeat_gaps` opening;
    - `remove_board` the middle rail.
    - Expect one panel of opening 32 × 65 and no errors.
    - Its undo lives with `invertOps` in the web package: in `packages/web/src/lib/clientOps.test.ts`, **`undo brings the middle rail back`** applies the batch to the starter door from `buildStarterPieces()`, then `invertOps` of the batch, and gets the door with three panels back, deep-equal apart from `rev` and `meta.updated_at`. Build core first.
  - **`starters build without refusals`:** `buildStarterPieces()` returns 3 docs, each `doc_version` 2.

- [ ] **Step 2: Run** `corepack pnpm@9.15.9 --filter @tenon/core exec vitest run src/rules/__tests__/door.golden.test.ts`. Expected: FAIL.

- [ ] **Step 3: Write the op lists and `buildStarterPieces`.** If a golden number disagrees, re-check the op list against the tables above before touching the evaluator.

- [ ] **Step 4: Run** the core suite: `corepack pnpm@9.15.9 --filter @tenon/core test`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(rules): starter doors built from ops + pocket-door golden test`.

---

### Task 11: The library, REST and the connector

**Files:**
- Create: `packages/server/src/lib/library.ts`, `packages/server/src/routes/library.ts`, `packages/server/src/lib/library.test.ts`, `packages/server/migrations/006_library.sql`
- Modify:
  - `packages/server/src/index.ts` (mount `/api/library`, seed on start);
  - `packages/server/src/lib/modelService.ts` (`createModel(name, jobId?, fromLibraryId?)`);
  - `packages/server/src/routes/models.ts` (POST accepts `from_library_id`);
  - `packages/server/src/mcp/server.ts`;
  - `docs/tenon-spec-v0.4.md`.

**Interfaces:**
- **Table** (migration `006_library.sql`, its own file; the runner never re-runs or edits a migration):

```sql
CREATE TABLE library_items (
  id TEXT PRIMARY KEY, shelf TEXT NOT NULL CHECK (shelf IN ('doors','cases','drawers','parts','hardware')),
  name TEXT NOT NULL, doc TEXT NOT NULL, thumbnail TEXT, created_at TEXT, updated_at TEXT);
```

- **`library.ts`:**
  - `listLibrary(shelf?)`, `getLibraryItem(id)`, `deleteLibraryItem(id)`, `renameLibraryItem(id, name)`.
  - `saveToLibrary({ shelf, name, modelId?, hardwareType?, replaceId? })`: exactly one of `modelId` or `hardwareType`. A piece doc is stored with generated boards and joints removed, `rev: 0`, and `job_id` not carried. `replaceId` overwrites that item.
  - `seedStarterLibrary()`: when `library_items` is empty, inserts `buildStarterPieces()` and one `hardware` item per `STARTER_HARDWARE` entry.
- **`createModel(name, jobId?, fromLibraryId?)`:** copies the item's doc (ids kept, a new `mdl_` id, `rev 0`, a fresh `meta`), sets `piece.from` to `{ library_id, name }` (the screen's "Your copy of … from the Doors shelf"), and runs `evaluateRules`. It refuses a hardware item. With a `jobId`, it runs `syncDrawingHardware` (Task 9).
  - The screen's "Use this door" calls it with the open job's id, so a shelf door opens as a **new piece in the job**; the piece that was open is not touched.
- **REST:**
  - `GET /api/library?shelf=`
  - `GET /api/library/:id`
  - `POST /api/library` `{ shelf, name, model_id? , hardware_type?, replace_id? }`
  - `PATCH /api/library/:id` `{ name }`
  - `DELETE /api/library/:id`
  - `POST /api/models` `{ name, job_id?, from_library_id? }`
- **MCP** (input schemas from core zod, same `registerTool` pattern):
  - `list_library { shelf? }`
  - `get_library_item { id }`
  - `save_to_library { shelf, name, model_id?, hardware_type?, replace_id? }`
  - `create_model` gains `from_library_id?`

- [ ] **Step 1: Write the failing tests** in `library.test.ts` (temp-dir SQLite, as in `modelService.test.ts`):
  - **`seeds three doors and six hardware types once`:** a second call inserts nothing.
  - **`a model made from the three-panel door evaluates`:** `createModel('Pocket door', null, id)` gives a model with 3 panels, `piece.from.name` "Three-panel door", and `getCutlist` returns rows.
  - **`a door from the shelf is a new piece in the job`:** with a job holding one model, `createModel('Shaker cabinet door', jobId, shakerId)` leaves the first model byte-for-byte unchanged and the job with two models.
  - **`library edits never reach a model made earlier`** (Review Focus 4): create a model from an item, then save over the item with `replaceId` and delete it. `loadModel` deep-equals the model as first created.
  - **`saving strips generated copies`:** the stored doc has no board with `generated` set.
  - **`save needs exactly one source`:** both or neither of `modelId` and `hardwareType` throws with a teaching message.

- [ ] **Step 2: Run** build core, then `corepack pnpm@9.15.9 --filter @tenon/server exec vitest run src/lib/library.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the table, `library.ts`, the routes, `createModel` from a library item, the MCP tools, and seeding on server start.

- [ ] **Step 4: Run** build core, `corepack pnpm@9.15.9 -r typecheck`, then `corepack pnpm@9.15.9 -r test`. Expected: PASS.

- [ ] **Step 5: Update the spec.** In `docs/tenon-spec-v0.4.md`:
  - **§12:** strike "Constraint solver / mate-driven assembly" and "Dimensioned shop drawings", each with a one-line pointer to `docs/superpowers/specs/2026-12-13-new-designer-design.md` §8.
  - **§4.1:** add the new ops.
  - **§3:** add the new fields.
  - **§3.4:** replace the movement formula (seasonal swing, rounded up to 1/16″, moisture when cut, 1/16″ end clearance).

- [ ] **Step 6: Commit** `feat(server): library with starter doors, create-from-library, MCP tools`.

---

## After this plan

- **Part B** is a separate plan: the drawing-first screen, covering spec 5.5, 5.7 and the screen side of 5.4 and 5.6.
  - It is the remaining half of slice 1's acceptance, where Brian does it all without touching code.
  - It builds the approved mockup described in "The screen this engine serves", including the joint close-up and the 2026-12-14 review changes marked "Part B only" there.
  - It maps `rule_errors` codes to fix buttons, derives the joint facts from `jointLayout`, and builds the stile layout (story stick) from it.
- **Deploy:** this plan can ship alone. The old designer keeps working on free boards, and Claude can build the pocket door through the connector. Deploy with Brian's OK, per `AGENT_HANDOFF.md` and the Windows deploy notes.
  - Migrations 004, 005 and 006 must be hand-copied into `dist/migrations` on Windows builds.
  - **Rollback** needs the pre-migrate backup (`pre-migrate-*.db` in the data folder, written before the first pending migration): the old build's strict schemas reject the new fields, so the old code cannot read a database the new code has written.
