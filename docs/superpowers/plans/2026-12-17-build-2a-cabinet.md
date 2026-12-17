# Build 2a: a kitchen cabinet — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Brian starts a face-frame kitchen cabinet from the Cases shelf and changes it by clicking on the drawing. The cabinet is one piece holding a plywood case on a toe-kick base, a face frame, and doors and drawers in its openings. Sizes follow live, drawer boxes are sized from their slides, hinges and slides are Hardware shelf data, and the cut list is grouped by block.

**Architecture:**
- **A block has its own box.** Today every block's box is the piece. A block's box can now be measured from the piece, from another block or from an opening, by anchors and number expressions. The evaluator treats each block as a node in its dependency order, like a board.
  - An anchor to a block (`blk_…`) reads that block's own box.
  - An anchor to an opening (`opn_…`) reads the opening's rectangle.
- **Numbers belong to a block.** Names are unique within a block. A link or rule reads its own block's numbers first, then its parents', then the piece's.
- **Two new block types:** `case` and `drawer_box`. The `frame` block gains a face frame use, and sections gain fills that hold child blocks (door, pair, drawer, fixed front) or adjustable shelves.
- **Cabinet edits.** Every cabinet edit is a pure function in `@tenon/core` returning one batch of ordinary ops, as in build 1. `withNames` also reconciles hinges and slide supports. The screen and the connector call the same functions.
- **The server** seeds the Cases shelf and the new hardware entries, builds built-in starters fresh from How I build when one is started, and gains the Hardware page's routes and the cabinet tools.
- **The screen** reads every block, picks parts, blocks and openings, and adds the opening, drawer and case cards. It also gets the Fronts toggle, the cut list by block, the Hardware page and the Cases and Drawers topics on How I build.

**Tech Stack:**
- TypeScript 5.7 and zod in `@tenon/core`.
- Express 5, better-sqlite3 and `@modelcontextprotocol/sdk` in `@tenon/server`.
- React 18, zustand 5, vitest 2, jsdom and @testing-library/react 16 in `@tenon/web`.

**Spec:**
- `docs/superpowers/specs/2026-12-17-cabinets-design.md` (2a, all of §5, §7, §9 and §10). Binding.
- Background:
  - `docs/superpowers/specs/2026-12-16-furniture-knowledge-design.md` §5 and §6;
  - `docs/superpowers/specs/2026-12-16-coverage-map.md`;
  - build 1's plan and build notes in `docs/superpowers/plans/2026-12-16-build-1-doors*.md`.

## Global Constraints

- **Toolchain:**
  - Git Bash on Windows. Run `export PATH="$HOME/tools/node22:$PATH"` and call pnpm as `corepack pnpm@9.15.9` (with `PUPPETEER_SKIP_DOWNLOAD=1` for installs).
  - `@tenon/core` resolves to `core/dist`, so run `corepack pnpm@9.15.9 --filter @tenon/core build` before web or server tests.
  - Typecheck with `corepack pnpm@9.15.9 --filter @tenon/core --filter @tenon/server --filter @tenon/web typecheck`.
  - Run tests per package with `cd packages/<pkg> && corepack pnpm@9.15.9 exec vitest run <path>`.
  - After a test run, run `git checkout -- packages/core/src/eval/__tests__/__snapshots__/joints.golden.test.ts.snap` and `rm -rf packages/server/-p`.
  - Line endings are mixed. Match the file's own.
- **Branch:** all work goes on `cabinets`, branched from `main` at the commit that holds this plan. Never push, merge into `main` or deploy: those need Brian's explicit OK.
- **No Anthropic API key** anywhere.
- **The engine owns every number and every refusal.**
  - The screen formats what `evaluateRules`, `blockBoxes`, `generateCutlist`, `validateOps` and the edit functions give it.
  - It never works out a size, a position, a count, a slide length or a hinge count itself.
- **One edit = one batch = one undo step.**
  - Every edit function has the shape `(model, …args, shop, ids) => Op[]`. Its `model` is evaluated, and `[]` means nothing to change.
  - Every create op carries an explicit id from the `IdMaker`. Ids in add ops never contain `__`.
  - `invertOps` must invert every batch. A batch that can't be inverted is a bug.
  - Screen edits go through `useCommit` and connector edits through `commitEdit`, as in build 1. Those already reach other windows; nothing in this plan writes a model another way.
- **Existing pieces don't change.**
  - The cut list rows, materials, totals and rule errors of every stored door stay identical. `packages/core/src/rules/__tests__/door.golden.test.ts` keeps every expected number. `CutlistResult.totalCost` stays materials only.
  - No stored document is converted. Every new field has a default that means "as before": a block's box `{kind:'piece'}`, `parent` null, an anchor `of:'piece'`, a hardware type's new fields derived from its `kind`.
- **Frame of reference for a cabinet** (as for a door):
  - x across (left to right);
  - y up;
  - z front to back, with `min` the back and `max` the front.
- **Inches:**
  - Use `frac` and `inT` from `designer/model/inches.ts` on screen and `fmtInches` in core messages.
  - Use the ″ glyph (U+2033) and the minus sign (U+2212).
- **The look:**
  - New designer UI uses the `.dz` classes in `designer/designer.css`: `section.card`, `.cardhead`, `.sub`, `.place`, `.ch`, `.btn`, `.lnk`, `.segs`, `.seg`, `.step`, `.sb` and `.chip`.
  - New app pages copy `pages/HowIBuildPage.tsx`'s structure and `ui/kit` controls.
  - Copy in quotes in this plan is exact.
- **Phone is read-only.** Every new control is hidden when `readOnly` (from `useIsMobile()`).
- **Refusals:**
  - On screen, refusals are in shop words, never an op or field name.
  - A connector refusal may name a field (`block`).
- **A new migration needs three changes:**
  - add it to `REQUIRED_MIGRATIONS` in `packages/server/src/db.ts`;
  - update the counts in `packages/server/src/db.test.ts` (`needs 8`, the file list, `user_version` 8);
  - on Windows, copy it into `packages/server/dist/migrations` by hand after a build.
- **Common-practice figures:**
  - Every How I build default and every starting hardware figure in this plan is common practice.
  - The How I build page and the Hardware page mark each one "Common practice: check against your own, and the maker's sheet". The words "and the maker's sheet" appear on hardware only.

## Review Focus

Most likely first:

1. **Undo of a fill restores the exact cabinet.** Example: a drawer replaced by a pair of doors, then undone. Expected: the same boards, ids, child blocks, numbers, hardware placements and slide supports come back, and redo matches the forward edit.
   - Tests: Tasks 11 and 12 (`roundTrip`, a deep compare of model before and after).
2. **A cabinet resized until something can't fit.** Examples:
   - a drawer bank 9″ deep, where no slide length fits;
   - a 10″ base cabinet with a pair of doors;
   - five drawers in a 12″ tall opening.

   Expected: a refusal in shop words naming the part, the cabinet unchanged, and no NaN on the drawing, the cards or the cut list.
   - Tests: Tasks 1, 12 and 22.
3. **Two blocks with the same number name.** The face frame and a door each have a `stile_w`.
   - Changing one never moves the other.
   - A connector `set_number` with no `block`, on a name two blocks have, is refused, naming both blocks.
   - Tests: Tasks 2 and 22.
4. **Stored doors open with identical cut lists.** That includes doors with hand-made free boards, pulls on a former copy rail, and numbers Claude made with no block.
   - Tests: Task 3 (golden and the starter docs before and after) and Task 15 (convertDocs and the library on a v7 database).
5. **Someone else changes the cabinet while something is picked.** Claude replaces the drawer Brian has picked with a pair of doors.
   - Expected: the pick, the card and the numbers column fall back to the cabinet, and the "changed" toast shows.
   - Tests: Task 18.

---

## Decisions this plan makes

The design leaves these to the builder (§8). They are decided here, and every task holds to them.

**D1. Record shapes.**
- **A block's box** is `{kind:'piece'}`, or `{kind:'axes', x, y, z}` with one box rule per axis:
  - `span`: `from` and `to` anchors, and `extend` (two number expressions);
  - `at`: the `mine` edge goes to an anchor plus `offset`, with a `size`;
  - `longest`: the longest of `lengths` that fits between two anchors less `clear`, put against `to`.

  Box offsets, extends, sizes and clears are number expressions (build 1's `NumberExpr`), so they can be negative, and they read the block's scope.
- **The block base** gains:
  - `parent`, the block it sits in (null: the piece);
  - `shares`, for a pair's second door, which has no numbers of its own and reads its partner's.
- **Block types:**
  - `frame` gains `use: 'door' | 'face_frame'`;
  - `slab` is unchanged;
  - new `case`: sides, bottom, back, top or stretchers, nailer, base parts, slide supports, and an interior section tree;
  - new `drawer_box`: sides, front, back, bottom and slide spacers, with no interior.
- **Fills.** A section's fill is one of:
  - `panel` or `glass` (doors);
  - `open`, `door`, `pair`, `drawer` or `fixed` (face frame openings);
  - `open` or `shelves` (case interiors).

  Every fill names an opening (`opn_`), so child blocks can anchor to it. Door, pair, drawer and fixed fills name their child blocks. Hinge and slide fills carry a copy of their hardware entry.
- **Numbers** keep `NamedNumber.block` as their owner, and the key becomes (block, name).
- **Hardware types** gain:
  - `what` (an open word: hinge, slide, pull, knob, hanger, runners);
  - `mount`;
  - `slide` and `hinge` specs;
  - `holes`;
  - `key`, the stable starter key.

  `kind` becomes an open word and stays as the icon. A placement gains `placed_by`, the block whose fill placed it.

**D2. No conversion.** A stored door's anchors are `piece`, and its block's box is the piece, so its parts evaluate exactly as before. A door placed into a cabinet is rebased as it is copied (Task 5). `CURRENT_DOC_VERSION` stays 3.

**D3. One wood.** The face frame, the doors, the fixed and drawer fronts take the cabinet's wood: the face frame's left stile's species. A door placed in a cabinet is re-timbered to it. Glass is not wood and keeps its own species.

**D4. Cabinet geometry.** Every part's placement is in the table below. Starters and tests use these exact values: 18″ base cabinet with a drawer over a door (B18), piece 18 × 34½ × 24, How I build defaults.

| Part (block) | Placement | B18 cut size (l × w × t) |
|---|---|---|
| Case box | piece box, x in by `ff_overhang` each side, front z in by `ff_t` | x 0.25–17.75, y 0–34.5, z 0–23.25 |
| Left side (case) | x at case min; y from Base front's top to case max (to case min with no base or notched); z case span | 30½ × 23¼ × ¾ ×2, right side mirrored about the case |
| Bottom (case) | x between sides, dado both ends; top face level with the face frame bottom rail's top; z from Back's front face to case front | 16½ × 23 × ¾ |
| Back (case) | x between sides in rabbets (`back_rabbet` deep, `back_t` wide); y the sides' full height; z at case min | 30½ × 16¾ × ¼ |
| Front and back stretcher (case, top = stretchers) | x between sides, dado; y at case max; z at case front, and against the Back | 16½ × 3½ × ¾ ×2 |
| Solid top (case, top = solid) | x between sides, dado; y at case max; z from Back to case front | (wall cabinet) |
| Nailer (case) | x between sides, butt with screws; top against the back stretcher's (or top's) underside; z against the Back | 16 × 3½ × ¾ |
| Base front (case, base = separate) | x case span; y case min, `base_h` tall; z front face `base_setback` behind the piece front | 17½ × 4 × ¾ |
| Base back (case) | as Base front, z at case min | 17½ × 4 × ¾ |
| Base rails (case) | x at case min, mirrored; z between Base back and Base front, butt with screws | 19½ × 4 × ¾ ×2 |
| Toe kick (case, base = notched) | x between sides; y case min, `base_h` tall; z as Base front | |
| Face frame box | x case span grown by `ff_overhang` each side; y case span raised by `base_h` at the bottom (no base: not raised); z from case front, `ff_t` thick | x 0–18, y 4–34.5, z 23.25–24 |
| Stiles, rails, dividers (face frame) | build 1's frame, against the face frame box, butt joints with pocket screws, no grooves | stiles 30½ × 1½ × ¾ ×2; rails 15 × 1½ × ¾ ×3 |
| Opening (face frame section) | the rectangle between its four bounding parts | drawer 15 × 5 (y 28–33); door 15 × 21 (y 5.5–26.5) |
| Door box (overlay) | opening grown by `overlay` each side; z from the face frame front, `door_t` thick | x 1–17, y 5–27, z 24–24.75 |
| Door box (inset) | opening shrunk by `inset_gap` each side; z back from the face frame front, `door_t` thick | |
| Pair (overlay) | left door from opening min to opening mid, grown `overlay` at min and shrunk `pair_gap`/2 at mid; the right one mirrored | (wall W3030) |
| Drawer front | as a door box | 16 × 6 × ¾ slab (x 1–17, y 27.5–33.5) |
| Drawer box | x opening less `side_clear` each side; y opening less `bottom_clear` and `top_clear`; z `longest` slide length that fits from the drawer front's back face to the Back's front face, less `back_clear` | x 2–16, y 28.5–32.5, z 2–24 (22″ slide) |
| Drawer box front | box x span, y span, at box front, `box_t` thick | 14 × 4 × ½ |
| Drawer sides | at box min x, mirrored; z from box back to the box front's back face, half-blind dovetails | 21⅞ × 4 × ½ ×2 |
| Drawer back | between sides in dadoes (`box_dado_d`); y from bottom's top face to box max; z `back_in` from box back | 13½ × 3¼ × ½ |
| Drawer bottom | between sides in grooves (`box_dado_d`); y `bottom_up` above box min; z from back's back face into the front's groove | 21¼ × 13½ × ¼ |
| Slide spacer | between the case side's inner face and the opening's edge (only where that gap is more than 1/32″); 2″ tall, centred on the box's height; z from box back to case front | 21¼ × 2 × ½ ×2 |
| Slide support (case) | behind a face frame mullion, one for each drawer beside it: as wide as the mullion, 3″ tall centred on that drawer box's height, z from the Back's front face to the face frame's back face. Supports at one mullion whose heights overlap are one board covering both | (B36: 23 × 3 × 1½) |
| Adjustable shelves (case section) | x section span less `shelf_clear` each end; z from Back to case front less `shelf_setback`; y spaced evenly | (W3030: 27⅞ × 10 × ¾ ×2) |
| Runner (wooden runners slide) | ¾ × ¾ under each box side, top level with the opening's bottom edge, z from the Back to the face frame's back face | |

Notes on the table:
- The back sits in rabbets in the sides only and runs their full height. The bottom, the stretchers, the top and the nailer stop at its front face, and it is nailed to their back edges. (This is my call. Spec §5.2 says "rabbets in the sides, top and bottom".)
- The separate base is front, back and two end rails, with no middle rail.
- Slide supports, spacers and runners are solid, in the cabinet's wood. The cut list gives each its true thickness.

The wall cabinet W3030 (30 × 30 × 12, no base, solid top, a pair, two adjustable shelves):
- face frame x 0–30, y 0–30; opening 27 × 27;
- doors 13 15/16 × 28 each (x 1–14.9375 and 15.0625–29);
- shelves 27⅞ × 10 at y 10.25–11 and 19.75–20.5.

The 36″ base cabinet B36 (two drawers over a pair):
- upper openings 15¾ wide each, a mullion at x 17.25–18.75;
- drawer boxes 14¾ wide;
- one Slide support 23 × 3 × 1½ behind the mullion. Both drawers' slides screw to it: their supports would sit in the same place, so they are one board (my call; spec §10 7b says each drawer has one);
- doors 16 15/16 × 22.

The drawer bank DB18:
- three rails split the face frame with graduated spacing, 1″ step, from the top;
- openings from the top: 4¼, 5¼, 6¼, 7¼.

**D5. Numbers each block owns**, with labels and How I build sources:
- **Case** (`case`):
  - `case_t` "Case stock";
  - `back_t` "Back thickness";
  - `back_rabbet` "Back rabbet depth";
  - `dado_d` "Dado depth";
  - `stretcher_w` "Stretcher width";
  - `base_h` "Base height";
  - `base_setback` "Toe-kick depth";
  - `nailer_w` "Nailer width";
  - `ff_t` "Face frame thickness";
  - `ff_overhang` "Face frame overhang";
  - `shelf_clear` "Shelf end clearance";
  - `shelf_setback` "Shelf setback".
- **Face frame** (`frame`, use `face_frame`):
  - `stile_w` "Stile width";
  - `top_rail_w` "Top rail width";
  - `bottom_rail_w` "Bottom rail width";
  - `mid_rail_w`, then build 1's split numbers.
- **Door in an opening:**
  - its door numbers (copied from the Doors shelf entry);
  - `door_t` "Door thickness";
  - `overlay` "Overlay" or `inset_gap` "Gap";
  - for the left door of a pair, `pair_gap` "Gap between the doors".
- **Drawer box:**
  - `box_t` "Box stock";
  - `bottom_t` "Bottom thickness";
  - `bottom_up` "Bottom up from the edge";
  - `box_dado_d` "Dado and groove depth";
  - `back_in` "Back in from the end";
  - `side_clear`, `top_clear`, `bottom_clear` and `back_clear` "Slide side clearance" and the rest, copied from the slide entry with source `block`.
- **Drawer front:** `door_t` and the fit number, as a door.

**D6. Connector tool names:**
- `get_cabinet`
- `fill_opening`
- `set_fit`
- `set_hinged`
- `set_door_style`
- `set_drawer`
- `set_case`
- `set_shelves`
- `set_opening_size`
- `update_hardware_entry`
- `copy_hardware_entry`

`save_to_library` gains `block_id` (Task 16).

**D7. Picking** is `{part}`, `{hw}`, `{block}` or `{opening: {block, section}}`. A card's first line steps up one level: part → its block → the block it sits in → the cabinet (Task 17).

---

## File structure

```
packages/core/src/
  rules/blocks/schema.ts       box rules, BlockBox, parent/shares, fills, case and drawer_box types       (Task 1)
  rules/blockBoxes.ts          Box3, blockBoxes, boxSizeFromNumbers                                     (Task 1)
  rules/anchors.ts, evaluate.ts, links.ts, schema.ts   block nodes, opening anchors, mirror about, -name links (Task 1)
  rules/scope.ts               scopes: boardScopes, scopeChain, findNumber, numberKey                   (Task 2)
  rules/numberRules.ts, links.ts, ops.ts, validate.ts, invert.ts, validators.ts   scoped numbers         (Task 2)
  rules/blocks/tree.ts         blockBoards, blockOfBoard, childBlocks, topBlocks, holderOf, blockWords  (Task 3)
  rules/blocks/frame.ts, split.ts, arrange.ts, fill.ts, names.ts   against their block                  (Task 3)
  rules/hidden.ts              rabbet, dovetail, box joint ends                                          (Task 4)
  rules/blocks/place.ts        placeDoorOps, extractDoor                                                 (Task 5)
  rules/schema.ts, rules/hardware.ts, rules/starters/hardware.ts   hardware as data                     (Task 6)
  shop.ts, rules/starters/sources.ts   Cases, Drawers, cabinet door values; Sources                    (Task 7)
  rules/blocks/case.ts         makeCabinetOps (case + face frame), setCaseTop/Back/Base/Joint            (Tasks 8, 9)
  rules/blocks/kits.ts         SectionKit: door, face frame, case; setShelves, setOpeningSize            (Task 10)
  rules/blocks/openingFill.ts  setOpeningFill, setFit, setHinged, setDoorStyle, hingeOps, hingeNote      (Task 11)
  rules/blocks/drawer.ts       drawer fills, setDrawerSlide/Joint/Front, slideSupportOps                 (Task 12)
  cutlist/groups.ts            groups by block, hardware rows, block notes                               (Task 13)
  rules/starters/cabinets.ts   five starter cabinets; buildStarter                                       (Task 14)
packages/server/
  migrations/008_cabinets.sql  1/4″ plywood species                                                      (Task 15)
  src/lib/library.ts, sources.ts, modelService.ts, howIBuild.ts, routes/library.ts                       (Task 15)
  src/mcp/cabinetTools.ts      the cabinet tools                                                          (Task 16)
packages/web/src/
  designer/model/cabinet.ts    readCabinet; Door per block                                               (Task 17)
  designer/ui/BlockLine.tsx, OpeningCard.tsx, DrawerCard.tsx, CaseCard.tsx; NumbersColumn by block      (Task 18)
  designer/drawing/cabinetScene.ts; StageBar Fronts; Shelf.tsx (Doors and Cases); SaveStyle               (Task 19)
  designer/model/cutView.ts, ui/CutPanel.tsx, model/why.ts                                               (Task 20)
  pages/HowIBuildPage.tsx, pages/HardwarePage.tsx, lib/hardwareApi.ts                                    (Task 21)
  designer/__tests__/cabinet.acceptance.test.tsx                                                         (Task 22)
```

---
### Task 1: A block's own box, and anchors to blocks and openings

**Files:**
- Create:
  - `packages/core/src/rules/blockBoxes.ts`;
  - `packages/core/src/rules/__tests__/blockBoxes.test.ts`.
- Modify:
  - `rules/blocks/schema.ts`: `BoxAxisSchema`, `BlockBoxSchema`, and `parent` and `shares` on the block base;
  - `rules/numberRules.ts`: export `NumberExprSchema` and `evalExpr`;
  - `rules/schema.ts`:
    - `AnchorSchema.of` also takes `opn_…`;
    - the mirror placement gains `about`;
    - `LinksSchema` values may start with `-`;
  - `rules/anchors.ts`: `locateAnchor` reads block boxes and openings;
  - `rules/evaluate.ts`: block nodes, `mirror` about a block, the new codes, `boxes` and explain;
  - `rules/links.ts`: negated links;
  - `rules/openings.ts`, `rules/repeat.ts`: pass `boxOf` through;
  - `rules/validate.ts`: refusals for unknown block and opening anchors, `about`, and box rules naming what isn't there;
  - `rules/index.ts`, `src/index.ts`: exports.
- Web: make every switch on `ExplainTerm.kind` and `AxisExplain.rule` compile (`designer/model/why.ts`, `designer/drawing/dims.ts`). The new terms show as plain numbers until Task 20.

**Interfaces:**
- Produces:
  ```ts
  // rules/blocks/schema.ts
  export const BoxAxisSchema   // discriminated on rule
    // { rule:'span', from: Anchor, to: Anchor, extend: [NumberExpr, NumberExpr] (default [0,0]) }
    // { rule:'at', mine:'min'|'max'|'mid', to: Anchor, offset: NumberExpr (default 0), size: NumberExpr }
    // { rule:'longest', mine:'min'|'max', to: Anchor, room_to: Anchor, clear: NumberExpr (default 0),
    //   lengths: number[] (each > 0, ascending; [] = the whole room) }
  export const BlockBoxSchema  // { kind:'piece' } | { kind:'axes', x: BoxAxis, y: BoxAxis, z: BoxAxis }
  export type BoxAxis; export type BlockBox
  // block base: parent: blk_ | null (default null); shares: blk_ | null (default null)

  // rules/numberRules.ts
  export const NumberExprSchema: z.ZodType<NumberExpr>
  export function evalExpr(e: NumberExpr, read: (name: string) => number, size: (axis: 0|1|2) => number): number

  // rules/blockBoxes.ts
  export type Box3 = { min: [number, number, number]; max: [number, number, number] }
  export function blockBoxes(model: Model): Map<string, Box3>   // of an evaluated model; a block whose box can't be worked out is left out
  export function boxSizeFromNumbers(model: Model, blockId: string, axis: 0 | 1 | 2): number  // NaN when it needs a board's place

  // rules/anchors.ts
  export function locateAnchor(model, find, anchor, i, boxOf?: (blockId: string) => Box3 | undefined): Located | AnchorMiss
  // AnchorMiss gains { miss: 'off_plane'; opening: string }

  // rules/evaluate.ts
  // RuleErrorCode gains 'RULE_NO_LENGTH_FITS' | 'RULE_BOX_TOO_SMALL'
  // RuleResult gains boxes: Record<string, Box3>
  // ExplainTerm gains
  //   { kind:'block'; block: string; axis; at; value }      an anchor on a block's box
  //   { kind:'opening'; opening: string; axis; at; value }   an anchor on an opening
  //   { kind:'expr'; text: string; value: number }           a box's extend, offset, size or clear
  //   { kind:'lengths'; lengths: number[]; room: number; value: number }
  // AxisExplain.rule gains 'longest'. Explain keys include block ids.
  ```
- Placement `{kind:'mirror', of, axis, about: blk_ | null (default null)}`. It reflects across the middle of `about`'s box, or the piece's when null. Since a board's `pos` is its centre, `pos' = min + max − pos`.
- A link value `-name` sets the field to the negative of `name`.
- Box expressions read named numbers by name from `piece.numbers` in this task. Task 2 makes them read the block's scope.
- A `blk_` anchor reads that block's own box. A block whose box is `{kind:'piece'}` reads the piece's box, exactly as before.
- An `opn_` anchor on a rect opening reads its rectangle on the opening's plane axes: `min`, `max` and `mid`. On the third axis it misses with `off_plane`, and the evaluator words that as `RULE_UNKNOWN_ANCHOR`: `` `${what}'s ${axis word} is set against ${opening name}, but an opening has no depth: set it against a part or a block.` ``
  - `repeat_gaps` openings can't be anchors. They miss as unknown.
- **The evaluator orders blocks with boards.**
  - The dependency graph holds the ruled boards and every block whose box is `axes`.
  - A board depends on the blocks and openings its anchors name, and on its mirror's `about`.
  - An opening dependency means the boards its own anchors name.
  - A block depends on what its box rules name.
  - A cycle through a block is `RULE_CYCLE`, naming the block by its name with the boards.
- **`longest`:**
  - room = |to − room_to| − clear;
  - value = the longest of `lengths` ≤ room + 1e-9 (the room itself when `lengths` is `[]`);
  - its `mine` edge sits on `to` and it runs `value` toward `room_to`.
  - With no length that fits, it gives `RULE_NO_LENGTH_FITS`: `` `${block name} has no length that fits: ${fmtInches(room)} of room once ${fmtInches(clear)} is kept clear, and the shortest is ${fmtInches(lengths[0])}. Make the cabinet deeper or pick a shorter slide.` ``
- A box axis whose max ≤ min + 1e-9 gives `RULE_BOX_TOO_SMALL`: `` `${block name} has no room: it would be ${fmtInches(max − min)} ${['wide','tall','deep'][i]}. Make its opening larger or its fit smaller.` ``
- **A block that fails** leaves every board that depends on it unevaluated, as a failed board does today.

- [ ] **Step 1: Write the failing tests** in `blockBoxes.test.ts`. Build a piece 18 × 34½ × 24 with numbers `ff_overhang` 0.25, `ff_t` 0.75, `base_h` 4 and `base_setback` 3, then:
  - `'a block measured from the piece by numbers'`: block Case, box x span(piece) extend `[−ff_overhang, −ff_overhang]` (as `{op:'sub',a:0,b:{n:'ff_overhang'}}`), y span(piece), z span(piece) extend `[0, −ff_t]`. `boxes[case]` is x 0.25–17.75, y 0–34.5, z 0–23.25.
  - `'a board against a block reads the block's own box'`: a board x `at('min', {of:case, at:'min'})` has its min at 0.25. A block whose box is `{kind:'piece'}` still reads 0.
  - `'a block measured from another block'`: Face frame, x span(case) extend `[ff_overhang, ff_overhang]`, y span(case) extend `[−base_h, 0]`, z at min of case's max size `ff_t`. Box x 0–18, y 4–34.5, z 23.25–24.
  - `'an opening is an anchor, and so is its middle'`: in `makeFrameDoorOps(shakerSpec('S', [15, 30, 0.75]))`, a block x span(opening min, opening mid) extend `[0.5, −0.0625]` is x 1.75–7.4375.
  - `'an opening has no depth'`: a z anchor on the opening gives `RULE_UNKNOWN_ANCHOR`, and the msg contains "an opening has no depth".
  - `'blocks and boards evaluate in the order they depend on each other'`: a board listed first and placed against a block that spans an opening still lands at 1.75.
  - `'a cycle through a block is refused'`: block B's box is set against board P, and P is set against B. `RULE_CYCLE` msg names both.
  - `'mirror about a block'`: left board x 0.25–1.0 against the case, and its mirror about the case is x 17.0–17.75. With `about` null it mirrors about the piece, as before.
  - `'the longest length that fits'`: room from z 0.25 to 24, clear 1, lengths 10–24 by 2 → 22, box z 2–24. `explain[blk].z.rule === 'longest'` and the value is 22. With lengths `[]` the box is 22.75 long.
  - `'no length fits, in words'`: a 9″ room with lengths from 10 gives `RULE_NO_LENGTH_FITS`, and the msg starts "<name> has no length that fits: 8″ of room".
  - `'a box with no room is refused'`: an opening 1″ wide shrunk 0.5 each side gives `RULE_BOX_TOO_SMALL`, and the msg contains "would be 0″ wide".
  - `'a negated link follows the number's negative'`: z `at('max', piece max)` with `links {'place.z.offset': '-base_setback'}` puts the board's front face at 21.
  - `'blockBoxes of an evaluated model gives the evaluator's boxes'`.
- [ ] **Step 2: Run the tests.** Run `cd packages/core && corepack pnpm@9.15.9 exec vitest run src/rules/__tests__/blockBoxes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as above.
  - `blockBoxes` evaluates the `axes` blocks in parent-first order against the evaluated boards. It is the function the evaluator's block nodes use, so the two can't disagree.
  - `validate.ts` refuses:
    - an anchor naming a block or an opening the model lacks;
    - an `about` that isn't a block.

    Each in the style of the existing unknown-anchor refusals.
- [ ] **Step 4: Run the tests.** Run all core tests (`door.golden.test.ts` unchanged), build core, then typecheck all three packages. Expected: PASS and clean.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): a block has its own box; anchors to blocks and openings"`.

---

### Task 2: Numbers belong to a block

**Files:**
- Create:
  - `packages/core/src/rules/scope.ts`;
  - `packages/core/src/rules/blocks/tree.ts` (`blockBoards`, `blockOfBoard`, `blockById`; Task 3 adds the rest);
  - `packages/core/src/rules/__tests__/scope.test.ts`.
- Modify every reader of `piece.numbers` by name. Each moves to `findNumber` with the reader's scope:
  - `rules/numberRules.ts`
  - `rules/links.ts` (`linkedNumber` gains a scope)
  - `rules/ops.ts` (`set_number`, `remove_number`)
  - `rules/validate.ts` (lines reading `piece.numbers`: `setNumberRefusal`, `removeNumberRefusal`, `knownNumbers`, `setLinksRefusals`)
  - `validators.ts`
  - `invert.ts`
  - `rules/blocks/split.ts` (`numberValue`, `hasNumber` and `freeK` read the block's scope)
  - `rules/blocks/arrange.ts`
  - `rules/blocks/fill.ts`
  - `rules/blocks/names.ts`
  - `rules/blocks/validate.ts`
  - `cutlist/notes.ts`
  - `eval/solids.ts`
- Web: compile only.

**Interfaces:**
- Produces:
  ```ts
  // rules/blocks/tree.ts
  export function blockBoards(block: Block): string[]          // every board the record names (fills, stops, dividers, case and drawer parts)
  export function blockOfBoard(model: Model): Map<string, string> // board id → the block that names it
  export function blockById(model: Model, id: string): Block | undefined

  // rules/scope.ts
  export type Scope = string | null                              // a block id; null is the piece
  export function scopeOfBoard(model: Model, boardId: string): Scope
  export function scopeOfJoint(model: Model, j: Pick<Joint, 'a' | 'b'>): Scope  // a's block, else b's
  export function scopeChain(model: Model, scope: Scope): Scope[]  // [scope, its shares, its parent's chain…, null]
  export function findNumber(model: Model, scope: Scope, name: string): NamedNumber | undefined
  export function numbersOwnedBy(model: Model, scope: Scope): NamedNumber[]
  export const numberKey = (n: Pick<NamedNumber, 'block' | 'name'>): string => `${n.block ?? ''}:${n.name}`
  ```
- **`findNumber`** walks `scopeChain` and returns the first number owned by that scope with that name.
  - When `scope` is null and nothing matches, it falls back to the one number in the piece with that name, if there is exactly one. Stored doors' free boards read their door's numbers this way.
- **Who reads what:**
  - a board's links read its block's scope;
  - a joint's links read `scopeOfJoint`;
  - a number's rule reads the number's own `block`;
  - a block's box expressions read the block's scope.
- **`{size: i}`** in a rule reads the box of the scope's block: `boxSizeFromNumbers`, or the piece's size for the piece or a `piece` box.
  - If that is NaN, the rule gives `RULE_BAD_RULE`: `` `${label} reads ${block name}'s ${'width'|'height'|'depth'}, which follows its opening: type a value instead.` ``
  - `resolveNumberRules` counts the names a size reads, through the box's expressions, as what the rule depends on.
- **`set_number`:**
  - `block` given (a block or null) keys the number by (block, name). Its existing meaning (the owner) is the same field.
  - `block` left out means:
    - the one number with that name;
    - a new number owned by the piece when there is none;
    - a refusal when there are several: `` `${label} is in ${listNames(block names)}: give the block (blk_…) of the one to change.` ``
  - `remove_number` gains an optional `block`, with the same rule.
  - `invertOne` writes `block` into every inverse.

- [ ] **Step 1: Write the failing tests** in `scope.test.ts`. Build boards and blocks by hand with Task 1's boxes.
  - `'each block reads its own stile width'`: two blocks own `stile_w` 2 and 3, and a board in each links `dims.w`. The widths are 2 and 3.
  - `'a block reads its parents' numbers'`: a child block's box reads `ff_overhang` owned by its parent.
  - `'a pair's second door reads its partner's numbers'`: `shares` set, no numbers of its own, and its board's `dims.w` link reads the partner's `stile_w`.
  - `'the piece's numbers are read by every block'`: a number with block null.
  - `'a free board reads a block's number by a name only one block has'`: the stored-door fallback.
  - `'a free board can't tell two blocks' numbers apart'`: `RULE_BAD_LINK`, and the msg names both blocks.
  - `'{size: 2} reads the block's own depth'`: `tenon_t` = ⅓ × `{size:2}`, `near16`, in a block whose box is 0.75 deep gives 0.25. In the piece (1¾″) it gives 0.5625.
  - `'{size: 0} of a block sized by its opening is refused'`: the msg ends "follows its opening: type a value instead."
  - `'set_number with no block on a name two blocks have is refused'`: the exact msg is `Stile width is in Left door and Right door: give the block (blk_…) of the one to change.`
  - `'set_number with a block changes that block's number only'`, and `'remove_number with a block'`.
  - `'undo restores the right block's number'`: `invertOps` of `set_number` and `remove_number` with blocks.
  - `'a door's numbers work as before with no block given'`: `set_number {name:'stile_w', value:3}` on the Shaker starter.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.** Order `resolveNumberRules` by `numberKey`. Refusal and error messages that name a number keep its label. Where two blocks hold the label, add the block's name: "Stile width (Face frame)".
- [ ] **Step 4: Run the tests.** Run all core tests (`door.golden.test.ts` and the starters tests unchanged), build core, then run all web tests and typecheck. Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): numbers belong to a block"`.

---

### Task 3: Doors placed against their own block; readers that walk every block

**Files:**
- Modify:
  - `rules/blocks/frame.ts`:
    - `makeFrameDoorOps` and `makeSlabDoorOps` take `at`;
    - every `face('piece', …)` becomes the block, `THROUGH` becomes `through(blk)`, and the right stile mirrors about the block;
    - `frameBlock(model, id?)`;
  - `rules/blocks/split.ts`, `arrange.ts`, `fill.ts`: dividers, stops and glass run through their block, not the piece. `openDoor` reads the block by id, as it does today;
  - `rules/blocks/names.ts`: the passage-door test reads the block's box height (`blockBoxes(after)`), and `kind === 'butt_hinge'` is left for Task 6;
  - `rules/blocks/tree.ts`: `childBlocks`, `topBlocks`, `blockWords`, `holderOf`;
  - `rules/starters/index.ts`: the builders' `frame` getter uses `frameBlock(model)`.
- Test:
  - `rules/blocks/__tests__/inBox.test.ts`;
  - the existing frame, split, arrange, fill and starters tests keep passing.

**Interfaces:**
- Produces:
  ```ts
  export type BlockAt = { box: BlockBox; parent: string | null; shares?: string | null }
  export const PIECE_AT: BlockAt                          // { box: {kind:'piece'}, parent: null }
  export const through = (blk: string): AxisRule          // span(face(blk,'min'), face(blk,'max'))
  export function makeFrameDoorOps(spec: FrameDoorSpec, shop: ShopDefaults, ids?: IdMaker, at?: BlockAt): Op[]
  export function makeSlabDoorOps(spec: {...}, ids?: IdMaker, at?: BlockAt): Op[]
  export function frameBlock(model: Model, id?: string): FrameBlock | null   // that frame; else the first top-level door frame
  // rules/blocks/tree.ts
  export function childBlocks(model: Model, id: string): Block[]   // blocks whose parent is id
  export function topBlocks(model: Model): Block[]                 // parent null
  export function holderOf(model: Model, id: string): { block: Block; section: Section } | null  // the section whose fill holds this block
  export function blockWords(model: Model, id: string): string     // the block's name as cards and the cut list say it
  ```
- `set_piece_size` is sent only when `at.box.kind === 'piece'`. `spec.size` stays: it is the size the parts start at.
- Doors made fresh anchor to their block, so a new starter's parts name `blk_…` where a stored one names `piece`. Both evaluate the same.
- `blockWords`:
  - a top-level block gives its `name`;
  - a block held by a face frame section gives its role word, then the section's words without " section": "Door, lower", "Left door, lower", "Drawer, top", "Drawer box, top", "Fixed front, top";
  - Task 11 fills in the role words.

- [ ] **Step 1: Write the failing tests** in `inBox.test.ts`:
  - `'a door made in a box has the same parts as the same door on its own'`: piece 40 × 40 × 2, and the Shaker spec 15 × 30 × ¾ made with `at.box` = x at min of piece offset 5 size 15, y offset 3 size 30, z at min size 0.75. Its `generateCutlist` rows equal the stand-alone Shaker door's (names, sizes, qty), and every board sits 5 right and 3 up of the stand-alone one.
  - `'a door made in a box sets no piece size'`.
  - `'a mullion in a boxed door runs through the door, not the piece'`: `splitSection` with mullions, and the mullion's z extent is 0–0.75.
  - `'glass in a boxed door'`: `setSectionFill` glass, held `rabbet_first`. The stops lie within the door's z.
  - `'frameBlock finds the frame named, else the first top-level door'`.
  - `'a passage door is one taller than 6′8″ by its own box'`: a 30 × 82 door inside a 100″ tall piece names its lock rail; a 30 × 40 door in the same piece doesn't.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests.** Run all core tests. `door.golden.test.ts` keeps every value, and the nine starters build. Then build core and run all web and server tests. Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): a door's parts are placed against its own block"`.

---

### Task 4: Hidden lengths for rabbets, dovetails and box joints

**Files:**
- Modify: `packages/core/src/rules/hidden.ts`
- Test: `packages/core/src/rules/__tests__/hidden.test.ts`

**Interfaces:**
- `engagementAt` gains three joint types. For each, the explain `number` is the joint's linked param where it has one.
  - **rabbet:**
    - span board is `b` (let into `a`'s rabbet): the rabbet `depth` (default `a.dims.t / 2`), and `number` is the joint's `params.depth` link;
    - span board is `a`: the rabbet `width` (default `b.dims.t`).
  - **dovetail:**
    - span board is `b` (the tails): through, `a`'s extent along the span; half-blind, that less `lap` (default `a.dims.t / 4`);
    - span board is `a` (the pins): `b`'s extent along the span.
  - **box_joint:** the mate's extent along the span, either way.
- The `RULE_SPAN_JOINT_UNSUPPORTED` msg names the joints that do set a hidden length: "Use a mortise and tenon, a housing, a rabbet, a dovetail, a box joint or a butt joint there, or set ${span}'s length yourself."

- [ ] **Step 1: Write the failing tests**, each a span board between two anchors with the joint at both ends:
  - `'a back in rabbets runs the rabbet depth into each side'`: sides ¾, back ¼ between them in rabbets with `params.depth` linked to `back_rabbet` 0.375. With the inner faces 16 apart, the back is 16.75.
  - `'a rabbeted part spanning to its mate runs the rabbet's width'`: 0.25 past each face.
  - `'a half-blind tail board hides the pin board's thickness less the lap'`: a ½″ front with the default lap gives 0.375.
  - `'a through tail board hides the whole thickness'`: 0.5.
  - `'a pin board spanning between tail boards hides each one's thickness'`.
  - `'a box joint hides the mate's thickness either way'`.
  - `'the explain carries the rabbet depth's number'`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): hidden lengths for rabbets, dovetails and box joints"`.

---

### Task 5: Placing a door into a piece, and taking one out

**Files:**
- Create: `packages/core/src/rules/blocks/place.ts`, `packages/core/src/rules/blocks/__tests__/place.test.ts`
- Modify: `rules/blocks/index.ts`

**Interfaces:**
- Consumes: Task 1's boxes, Task 2's scopes, Task 3's `BlockAt`.
- Produces:
  ```ts
  export type PlaceInto = BlockAt & {
    name: string
    wood?: string                 // species for every board but glass (D3)
    numbers?: SetNumberOp[]       // numbers the fill adds to the new block (door_t, overlay, …); their block is filled in
  }
  export function placeDoorOps(model: Model, door: Model, into: PlaceInto, ids: IdMaker): { ops: Op[]; block: string }
  export function extractDoor(model: Model, blockId: string, id: string, name: string): Model
  ```
- **`door`** is a stand-alone door: a model with exactly one top-level frame or slab block. Otherwise `placeDoorOps` throws "That library entry isn't a door: it holds N blocks."
- **Every id is fresh:**
  - the block, its sections, boards, edge grooves, joints and openings;
  - hardware placements without `placed_by`.

  The record's references (parts, sections, fills, `renamed`, links' targets, joints' `a`/`b`) are remapped to match. Generated boards and joints are skipped.
- **Anchors are rebased.** `piece` and the door's own block id become the new block. Mirrors get `about` = the new block.
- **Numbers.**
  - The door's numbers become `set_number` ops owned by the new block, keeping label, group, rule, follows and source.
  - The door's `piece.size[2]` becomes `door_t` "Door thickness" (source `piece`) unless `into.numbers` gives it.
  - `into.numbers` are added owned by the new block.
- **The record** gets `into.box`, `parent`, `shares` and `name`.
- **`extractDoor`** takes an evaluated model and gives a stand-alone door:
  - the block and everything it names, with its pulls (not `placed_by` hardware);
  - its box becomes `{kind:'piece'}`, with `parent` and `shares` null;
  - `piece.size` = the block's evaluated box size;
  - `door_t`, `overlay`, `inset_gap` and `pair_gap` are dropped;
  - a `shares` door gets its partner's numbers copied in;
  - `piece.from` is null, and the model gets `id` and `name`;
  - anchors to the block stay: a `piece` box reads the same.

- [ ] **Step 1: Write the failing tests:**
  - `'the Shaker door placed twice: no id is shared'`: two placements into one piece, in boxes side by side. Every id in the model is unique, and each door's cut list rows equal the stand-alone door's at the box size.
  - `'a placed door anchors to its new block, mirrors about it, and owns its numbers'`.
  - `'the door's thickness becomes its own number'`: `door_t` 0.75, owned by the new block.
  - `'a placed door takes the cabinet's wood, but glass keeps its own'`: the Glass over panel starter placed with `wood: 'spc_hard_maple'`.
  - `'undo of a placement takes away everything it made'`: `invertOps` round trip, deep-equal.
  - `'a door taken out is a door on its own with the same cut list'`: extract from a piece, then its rows equal the placed door's rows, `piece.size` is the box, and there is no `door_t` or `overlay`.
  - `'out and in again keeps the parts'`: extract, then place into the same box size, gives equal rows.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): place a door into a piece with fresh ids, and take one out"`.

---

### Task 6: Hardware is data

**Files:**
- Modify:
  - `rules/schema.ts`: `HardwareTypeSchema`, `HardwarePlacementSchema.placed_by`;
  - `rules/ops.ts`: the input and patch schemas follow;
  - `rules/hardware.ts`: measured from the block's box; `slideLength`, `hingeCount`, `isHinge`, `holeNotes`;
  - `rules/blocks/names.ts`: "Hinge stile" keys on `isHinge`;
  - `rules/starters/hardware.ts`: keys for the six, and four new entries.
- Web: compile only (HardwareTray `ICONS`, hardwarePlace `PLACE_NOTES`/`ROUND`, doorScene `ROUND` fall back for unknown kinds: the knob icon and a box).
- Test: `packages/core/src/rules/__tests__/hardwareData.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const SlideSpecSchema  // { side_clear, top_clear, bottom_clear, back_clear: number ≥ 0;
                                //   lengths: number[] (each > 0, ascending; [] = any length);
                                //   bottom_recess: number ≥ 0 | null (default null) }
  export const HingeSpecSchema  // { overlays: number[] (≥ 0; 0 means inset); gap: number ≥ 0;
                                //   counts: { up_to: number | null; count: int ≥ 1 }[] (ascending; the last up_to null);
                                //   from_ends: number ≥ 0; cup_from_edge: number ≥ 0 }
  export const HoleSchema       // { what: string; dia: number > 0; depth: number > 0; note: string }
  // HardwareTypeSchema (strict, preprocessed so a stored type reads as before):
  //   name; kind: open word /^[a-z][a-z0-9_]*$/ (the icon); what: open word; mount: 'face'|'edge'|'between';
  //   size; unit_cost; supplier; slide: SlideSpec | null; hinge: HingeSpec | null; holes: Hole[] (default []);
  //   key: string | null (default null)
  // HardwarePlacementSchema gains placed_by: blk_ | null (default null)
  export function slideLength(slide: SlideSpec, room: number): number | null
  export function hingeCount(hinge: HingeSpec, height: number): number
  export const isHinge = (t: HardwareType): boolean => t.what === 'hinge'
  export function holeNotes(t: HardwareType, count: number, f: (n: number) => string): string[]
  ```
- **A stored type without `what` or `mount`** gets them from its kind:

  | kind | what | mount |
  |---|---|---|
  | butt_hinge | hinge | edge |
  | knob | knob | face |
  | bar_pull, flush_pull, edge_pull | pull | face |
  | pocket_hanger | hanger | edge |

- **`hardwareBox`** measures `u` and `v` from the box of the block that names the placement's board (`blockBoxes`), else from the piece's box as now.
- **`STARTER_HARDWARE`** keeps the six, in order, with keys `pocket_hanger`, `flush_pull`, `edge_pull`, `butt_hinge`, `knob`, `bar_pull`. It adds four more:

  | key | name | kind / what / mount | cost | spec |
  |---|---|---|---|---|
  | `slide_side_full` | "Side-mount slide, full extension" | side_slide / slide / between | 18 | side 0.5, top 0.5, bottom 0.5, back 1, lengths 10–24 by 2, no recess |
  | `slide_under` | "Undermount slide, full extension" | under_slide / slide / between | 45 | side 0.3125, top 0.25, bottom 0.5, back 0.25, lengths 9, 12, 15, 18, 21, recess 0.5 |
  | `hinge_ff_half` | "Concealed hinge, face frame, 1/2″ overlay" | concealed_hinge / hinge / face | 6 | overlays [0.5], gap 0.125, counts ≤40: 2, ≤60: 3, else 4; from ends 3; cup from edge 0.875 |
  | `hinge_inset` | "Concealed hinge, inset" | concealed_hinge / hinge / face | 7 | overlays [0], gap 0.0625, the same counts, from ends 3, cup from edge 0.875 |

  - Both hinges carry the hole `{what:'hinge cup', dia: 1.375, depth: 0.5, note:'35 mm cup'}`.
  - Both slides carry `{what:'slide screws', dia: 0.15625, depth: 0.5, note:"per the maker's sheet"}`.
  - A slide's cost is per drawer (a pair of slides).
- `holeNotes` gives, for example, "Hinge cup: 1 3/8″ hole, 1/2″ deep (35 mm cup) ×2".

- [ ] **Step 1: Write the failing tests:**
  - `'a stored hardware type reads as before, with what and mount from its kind'`: each of the six old shapes.
  - `'slideLength picks the longest that fits'`: 22.75 → 22; 9 → null; lengths `[]` → 22.75.
  - `'hingeCount: 2 up to 40″, 3 up to 60″, 4 above'`: 39.9 → 2, 40 → 2, 40.1 → 3, 60 → 3, 61 → 4.
  - `'a pull on a door in a box is measured from the door's box'`: Task 3's boxed door with a pull `u` 3 from min sits at 5 + 3.
  - `'a concealed hinge names its stile the Hinge stile'`.
  - `'every starter entry parses, and its key is its own'`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests** (the existing hardware tests unchanged), build core, then run web tests and typecheck. Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): hardware entries carry what they are, how they mount and their clearances"`.

---

### Task 7: How I build for cases and drawers

**Files:**
- Modify: `packages/core/src/shop.ts`
- Create:
  - `packages/core/src/rules/starters/sources.ts`;
  - `packages/core/src/__tests__/shop.test.ts` (or extend the existing shop test).
- Web: `lib/howIBuildApi.ts`'s `ShopPatch` gains `cases?` and `drawers?` (types only; the page is Task 21).

**Interfaces:**
- `ShopDefaultsSchema` gains these fields, exactly. Each is `.default()`ed, and each object is `.strict().default({})`.
  - **doors** gains:
    - `cabinet_fit: 'overlay' | 'inset' = 'overlay'`
    - `overlay = 0.5`
    - `inset_gap = 0.0625`
    - `pair_gap = 0.125`
    - `cabinet_door: lib_ id | null = null` (null: the built-in Shaker cabinet door)
    - `hinge: lib_ id | null = null` (null: the built-in hinge for the fit)
  - **cases:**
    - `stock = 'spc_bb_ply_34'`
    - `stock_t = 0.75`
    - `back: 'inset' | 'full' = 'inset'`
    - `back_stock = 'spc_ply_14'`
    - `back_t = 0.25`
    - `back_rabbet = 0.375`
    - `full_back_stock = 'spc_bb_ply_12'`
    - `full_back_t = 0.5`
    - `joint: CaseJoint = 'dado'`
    - `dado_d = 0.25`
    - `stretcher_w = 3.5`
    - `base: 'separate' | 'notched' = 'separate'`
    - `base_h = 4`
    - `base_setback = 3`
    - `nailer_w = 3.5`
    - `ff_t = 0.75`
    - `ff_stile_w = 1.5`
    - `ff_rail_w = 1.5`
    - `ff_joint: 'pocket_screws' | 'mt' | 'loose' | 'dowels' = 'pocket_screws'`
    - `ff_overhang = 0.25`
    - `shelf_clear = 0.0625`
    - `shelf_setback = 1`
  - **drawers:**
    - `stock = 'spc_hard_maple'`
    - `stock_t = 0.5`
    - `bottom_stock = 'spc_ply_14'`
    - `bottom_t = 0.25`
    - `bottom_up = 0.5`
    - `dado_d = 0.25`
    - `back_in = 0.5`
    - `front_joint: 'half_blind' | 'through' | 'box' | 'rabbet' | 'dowels' = 'half_blind'`
    - `back_joint: 'dado' | 'through' | 'box' | 'rabbet' = 'dado'`
    - `front: 'applied' | 'integral' = 'applied'`
    - `slide: lib_ id | null = null` (null: the side-mount slide)
    - `runner_side = 0.03125`
    - `runner_top = 0.0625`
  - `export type CaseJoint = 'dado' | 'rabbet' | 'screws' | 'dowels' | 'pocket_screws' | 'dovetails'`
- Produces, in `rules/starters/sources.ts`:
  ```ts
  export type Sources = { door: Model; hinge: HardwareType; slide: HardwareType }
  export function builtInSources(shop: ShopDefaults): Sources
  //   door: the Shaker cabinet door starter built fresh from shop;
  //   hinge: STARTER_HARDWARE key 'hinge_ff_half' ('hinge_inset' when doors.cabinet_fit is 'inset');
  //   slide: key 'slide_side_full'
  export function woodenRunners(shop: ShopDefaults): HardwareType
  //   key 'runners', name 'Wooden runners', kind/what 'runners', mount 'between', cost 0,
  //   slide { side_clear: runner_side, top_clear: runner_top, bottom_clear: 0, back_clear: 0, lengths: [], bottom_recess: null }
  ```
- The server and the screen replace a source with a library entry when How I build names one by id (Tasks 15 and 19).

- [ ] **Step 1: Write the failing tests:**
  - `'How I build defaults are the cabinets design's table'`: each value above.
  - `'a stored How I build with only joints and doors reads with the new defaults'`.
  - `'built-in sources: the Shaker cabinet door, the face-frame hinge, the side-mount slide'`. Inset fit gives `hinge_inset`.
  - `'wooden runners take How I build's clearances'`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests, build core, typecheck.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): How I build for cases and drawers"`.

---

### Task 8: The cabinet: a case and its face frame

**Files:**
- Modify:
  - `rules/blocks/schema.ts`:
    - the `case` block type;
    - `FrameBlock.use`;
    - the fills `open`, `door`, `pair`, `drawer`, `fixed` and `shelves`. Their makers come in Tasks 10 to 12, so this task only parses them;
  - `rules/blocks/tree.ts`: `blockBoards` for `case`;
  - `rules/blocks/frame.ts`: `partRoles` for `case` and for face frame sections;
  - `rules/blocks/names.ts`: `partNames` for `case` and the face frame;
  - `rules/blocks/validate.ts`: `blockRefusals` for the new types.
- Create:
  - `packages/core/src/rules/blocks/case.ts` (`makeCabinetOps`);
  - `packages/core/src/rules/blocks/__tests__/cabinet.golden.test.ts`.

**Interfaces:**
- Produces:
  ```ts
  // schema
  // FrameBlock gains use: 'door' | 'face_frame' (default 'door')
  // CaseBlock: { ...base, type: 'case',
  //   parts: { side_l, side_r, bottom: brd; back: brd | null; top: brd | null; stretchers: [brd, brd] | null;
  //            nailer: brd | null; base: brd[] (default []); supports: { mullion: brd; board: brd }[] (default []) },
  //   choices: { top: 'stretchers' | 'solid'; back: 'inset' | 'full'; base: 'separate' | 'notched' | 'none'; joint: CaseJoint },
  //   root: Section }
  // Fill gains:
  //   { kind:'open', opening }
  //   { kind:'door', opening, block: blk, fit: 'overlay'|'inset', hinged: 'left'|'right', hinge: HardwareType }
  //   { kind:'pair', opening, blocks: [blk, blk], fit, hinge: HardwareType }
  //   { kind:'drawer', opening, front: blk, box: blk, fit, attached: 'applied'|'integral', slide: HardwareType }
  //   { kind:'fixed', opening, block: blk, fit }
  //   { kind:'shelves', opening, boards: brd[] }

  // rules/blocks/case.ts
  export type CabinetSpec = { name: string; size: [number, number, number]; wood: string;
                              top: 'stretchers' | 'solid'; base: 'separate' | 'notched' | 'none'; nailer: boolean }
  export function makeCabinetOps(spec: CabinetSpec, shop: ShopDefaults, ids?: IdMaker): Op[]
  ```
- **`makeCabinetOps`** turns an empty piece into one batch:
  - `set_piece_size`;
  - the case block's numbers (D5, from `shop.cases`, source `how_i_build`);
  - its parts per D4, in `shop.cases.stock` (`back_stock` for the back);
  - its joints:
    - dado = `housing` (`a` = side, `params.depth` linked to `dado_d`);
    - back = `rabbet` (`a` = side, `depth` linked to `back_rabbet`, `width` linked to `back_t`);
    - nailer and base = `butt` with `fastener: 'screw'`;
  - the face frame block: `use: 'face_frame'`, `parent` = the case, box per D4;
  - the face frame's numbers: `stile_w`, `top_rail_w` and `bottom_rail_w` from `ff_stile_w` and `ff_rail_w`;
  - its stiles and rails in `spec.wood`, `butt` with `fastener: 'pocket_screw'` for the default `ff_joint`, with no grooves;
  - a root section filled `open`, with its opening;
  - the case's root section filled `open`, its opening between the sides, the bottom and the top (or the front stretcher);
  - both `set_block`s.
- `spec.base` and `spec.top` are what make a starter a base or a wall cabinet. The values (stock, joint, base height) come from How I build (spec §5.10).
- **Names:**
  - "Left side", "Right side", "Bottom", "Back", "Top", "Front stretcher", "Back stretcher", "Nailer";
  - "Base front", "Base back", "Left base rail", "Right base rail", "Toe kick";
  - face frame parts use build 1's frame names.
- **`blockRefusals`:**
  - every named part exists;
  - a fill's kind suits its block (`panel` and `glass` only in a door frame; `open`, `door`, `pair`, `drawer` and `fixed` only in a face frame; `open` and `shelves` only in a case);
  - each child block named by a fill exists and has that fill's block as its `parent`;
  - no `parent` chain loops.

  Each is in shop words, for example: "A face frame opening can't hold a panel: give it a door, a drawer or nothing."

- [ ] **Step 1: Write the failing tests** in `cabinet.golden.test.ts`:
  - `'B18 case and face frame: every part's cut size'`: the D4 table's B18 rows, without the drawer and door (the face frame split comes in Task 10, so use a cabinet with no middle rail: rails ×2). Also the case box and face frame box values.
  - `'B18 joints'`:
    - bottom housings ×2 and stretcher housings ×4, each with depth 0.25;
    - back rabbets ×2;
    - nailer butts ×2, with screws;
    - base butts ×4;
    - face frame pocket screws ×4.
  - `'a wall cabinet: solid top, no base'`: piece 30 × 30 × 12. Sides 30 × 11¼, top 28½ × 11 (x between sides in dadoes; z from Back to case front), face frame y 0–30, bottom's top face at 1.5.
  - `'notched sides run to the floor with a toe kick'`: sides 34½ tall; Toe kick 16 × 4 × ¾ with its front face at z 21.
  - `'widen to 21″ and the case and face frame follow'`: `set_piece_size [21, 34.5, 24]`. The face frame rails are 18, the bottom 19½ and the back 19¾.
  - `'every number is the case's or the face frame's, from How I build'`.
  - `'a face frame opening can't hold a panel'`: a `set_block` putting a panel fill in a face frame section is refused with that msg.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.** The B18 joint and board counts must stay within `MAX_BOARDS`.
- [ ] **Step 4: Run all core tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): the cabinet: a case on a toe-kick base and a face frame"`.

---
### Task 9: The case's choices and the face frame's joint

**Files:**
- Modify: `packages/core/src/rules/blocks/case.ts`
- Test: `packages/core/src/rules/blocks/__tests__/caseChoices.test.ts`

**Interfaces:**
- Consumes: Task 8's `CaseBlock` and `makeCabinetOps`; Task 4's hidden lengths.
- Produces:
  ```ts
  export function setCaseTop(model: Model, caseId: string, top: 'stretchers' | 'solid', shop: ShopDefaults, ids: IdMaker): Op[]
  export function setCaseBack(model: Model, caseId: string, back: 'inset' | 'full', shop: ShopDefaults, ids: IdMaker): Op[]
  export function setCaseBase(model: Model, caseId: string, base: 'separate' | 'notched' | 'none', shop: ShopDefaults, ids: IdMaker): Op[]
  export function setCaseJoint(model: Model, caseId: string, joint: CaseJoint, ids: IdMaker): Op[]
  export function setFaceFrameJoint(model: Model, ffId: string, joint: 'pocket_screws' | 'mt' | 'loose' | 'dowels', shop: ShopDefaults, ids: IdMaker): Op[]
  ```
- **The rules:**
  - Each edit changes `choices` and only the parts the choice owns. Parts it keeps keep their ids.
  - **`setCaseTop`** swaps the solid top and the two stretchers. Every anchor, opening bound and joint that named the old top part names the new one: the solid top, or the front stretcher. That covers the nailer, the interior's opening, and the partitions' and shelves' spans and dadoes. The back stretcher comes and goes.
  - **`setCaseBack`:**
    - `full`: the back covers the sides' back edges. It is x across the case box, at case min, `back_t` set to `full_back_t` in `full_back_stock`, and screwed (`butt`, `screw`) to each side. The sides, the bottom, the top and the stretchers start at its front face.
    - `inset` restores D4.
  - **`setCaseBase`:**
    - `separate` and `none` per D4;
    - `notched`: the sides run to case min, plus a Toe kick;
    - the face frame box's y extend follows: `[−base_h, 0]` with a base or notched sides, `[0, 0]` with none.
  - **`setCaseJoint`** sets the joint of the bottom, the top or stretchers, and the fixed shelves into the sides and partitions:

    | choice | joint |
    |---|---|
    | `dado` | `housing`, depth linked to `dado_d` |
    | `rabbet` | `rabbet` where the part meets a side's end (the solid top, the stretchers); `housing` elsewhere |
    | `screws`, `dowels`, `pocket_screws` | `butt` with `screw`, `dowel` or `pocket_screw` |
    | `dovetails` | through `dovetail` (`a` = side) where the part meets a side's end; `housing` elsewhere |

  - **`setFaceFrameJoint`** sets every stile-to-rail and divider joint of the face frame:

    | choice | joint |
    |---|---|
    | `pocket_screws` | `butt` with `pocket_screw` |
    | `mt` | `mortise_tenon`; `tenon_len` and `tenon_t` made in the face frame's scope from How I build's rules if missing, and each divider's tenon by `splitTenonOps` |
    | `loose` | `mortise_tenon` with `loose: true` |
    | `dowels` | `butt` with `dowel` |

- [ ] **Step 1: Write the failing tests** (B18 from Task 8):
  - `'a solid top instead of stretchers'`:
    - the Top is 16½ × 23;
    - the nailer sits under it;
    - the interior's opening reaches its underside;
    - the back stretcher is gone;
    - back to stretchers restores the ids of the parts kept.
  - `'a full back: the sides start in front of it'`: sides 30½ × 22¾, back 17½ × 30½ × ½, two screwed butts.
  - `'no base: the sides and the face frame run to the floor'`: sides 34½, stiles 34½, and the bottom's top face at 1.5.
  - `'notched sides'`: Toe kick 16 × 4 × ¾.
  - `'screwed case: the bottom runs between the sides'`: bottom 16.
  - `'dovetailed case: the top is dovetailed, the bottom stays in dadoes'`: solid top first.
  - `'mortise-and-tenon face frame'`: `tenon_len` follows How I build's rule in the face frame's scope (0.6 × 1.5 rounded down to 1/16 = 0.875), so the rails are 16.75; with `loose`, the rails are 15.
  - `'every choice is one undo step'`: `roundTrip` for each.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): the case's top, back, base and joints, and the face frame's joint"`.

---

### Task 10: Splitting any block's sections; adjustable shelves; an opening's size

**Files:**
- Create:
  - `packages/core/src/rules/blocks/kits.ts`;
  - `packages/core/src/rules/blocks/__tests__/kits.test.ts`.
- Modify:
  - `rules/blocks/split.ts`, `arrange.ts`, `fill.ts`: `openDoor` becomes `openBlock`, which takes a frame (either use) or a case. Every place that makes a divider, its width number, its joints, or a new section's fill, or that clears or moves a fill, asks the block's kit;
  - `rules/blocks/frame.ts`: `sectionPlaces` takes a case too (its root bounds from the kit);
  - `rules/blocks/index.ts`.

**Interfaces:**
- Produces:
  ```ts
  export type Laid = Door & { block: FrameBlock | CaseBlock; kit: SectionKit }   // Door is split.ts's, widened
  export type FillHooks = {
    fillNew(laid: Laid, template: Fill, bounds: SectionBounds, opening: string): { ops: Op[]; fill: Fill }
    clear(laid: Laid, fill: Fill): Op[]
    move(laid: Laid, fill: Fill, toOpening: string): Op[]   // rewrite what anchors to its old opening
  }
  export type SectionKit = {
    rootBounds(block: FrameBlock | CaseBlock): SectionBounds
    widthNumber(laid: Laid, place: SectionPlace, dir: 'rails' | 'mullions', k: number): Num
    divider(laid: Laid, place: SectionPlace, dir: 'rails' | 'mullions', width: Num, rule: AxisRule): { board: BoardInput; joints: JointInput[] }
    emptyFill: Fill['kind']                      // what a new section holds with nothing to copy
  }
  export function kitOf(block: Block): SectionKit
  export function registerFill(kind: Fill['kind'], hooks: FillHooks): void   // Tasks 11 and 12 register theirs
  export function openBlock(model: Model, blockId: string, shop: ShopDefaults, ids: IdMaker): Laid | null
  export function setShelves(model: Model, caseId: string, sectionId: string, count: number, shop: ShopDefaults, ids: IdMaker): Op[]
  export function setOpeningSize(model: Model, blockId: string, sectionId: string, size: number, shop: ShopDefaults, ids: IdMaker): Op[]
  ```
- **The three kits:**
  - **Door** (frame, use `door`): today's code moved without change. Panels and glass register as fill hooks.
  - **Face frame** (frame, use `face_frame`):
    - dividers in the frame's wood, ungrooved, through the face frame block;
    - joints copy the face frame's rail joint (pocket screws by default);
    - rail widths follow `mid_rail_w` (made following `stile_w`), and mullions follow `stile_w`;
    - a new section copies the fill of the section being split, or of its nearest sibling of the same size, through that fill kind's hooks;
    - `open` is registered here: it makes a rect opening and holds nothing.
  - **Case:**
    - the root bounds are Left side, Right side, Bottom, and the Top or Front stretcher;
    - a rails divider is a fixed shelf ("Shelf"), laid flat, `case_t` thick, x between its bounds, and z from the Back's front face to the case front;
    - a mullions divider is a partition ("Partition"), standing, `case_t` thick, y between its bounds, and z the same;
    - both are housed per the case's joint choice (`housing` for dado), in the case stock;
    - the width number `div_w_<k>` follows `case_t`, labelled "Shelf thickness" or "Partition thickness";
    - `open` and `shelves` are its fills.
- **`setShelves`:**
  - count 0 fills the section `open`;
  - count ≥ 1 fills it `shelves` with that many "Adjustable shelf" boards, each:
    - x span(opening min, max), with links `place.x.extend.0` and `.1` → `-shelf_clear`;
    - y `divide` index k of count between the opening's min and max, even;
    - z span(Back max, case max), with link `place.z.extend.1` → `-shelf_setback`;
    - `case_t` thick, in the case stock.
- **`setOpeningSize`** sets one divider bounding the section with `setDividerPosition`, so the section's size along the split is `size` and the rest of the row keeps its spacing (build 1's nesting):
  - for the row's last section, the divider below or left of it;
  - otherwise, the divider above or right of it.

  A refused size keeps the cabinet as it was.

- [ ] **Step 1: Write the failing tests** in `kits.test.ts` (B18 and W3030 cabinets from Task 8, every fill `open`):
  - `'a rail splits the face frame'`:
    - split rails ×1, then spacing `{kind:'openings', sizes:[5], from:'max'}`;
    - the Middle rail is 15 × 1½ × ¾, ungrooved, with two pocket-screwed butts;
    - the openings are 5 and 21 tall;
    - both are `open`.
  - `'a mullion splits a face frame opening'`: B36's upper opening gives two openings 15¾ wide.
  - `'a fixed shelf and a partition in the case'`:
    - in W3030, a shelf is x 28½ (between the sides in dadoes) and z 11 deep;
    - a partition in the lower section stands between the bottom and the shelf, in dadoes.
  - `'two adjustable shelves'`: W3030, 27⅞ × 10 × ¾, at y 10.25–11 and 19.75–20.5.
  - `'the drawer bank's top opening set to 5″'`: three rails graduated, step 1, from max. `setOpeningSize` of the top section to 5 gives the top 5, and below it 5, 6, 7 from the top.
  - `'splitting an open opening gives open openings'`.
  - `'do the same in the other openings'`: B18 with both openings `open`. Split the drawer opening with one mullion, then `sameInSiblings`: the door opening gets a mullion too, and all four openings are 6¾ wide.
  - `'every door split, arrange and fill test still passes'`: run `split.test.ts`, `arrange.test.ts`, `fill.test.ts` and `door.golden.test.ts` unchanged.
  - `'each edit is one undo step'`: `roundTrip`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.** Move the door's code into its kit first, run the existing tests, then add the other kits.
- [ ] **Step 4: Run all core tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): face frame openings and case interiors split like a door's panels"`.

---

### Task 11: Doors, pairs and fixed fronts in an opening

**Files:**
- Create:
  - `packages/core/src/rules/blocks/openingFill.ts`;
  - `packages/core/src/rules/blocks/__tests__/openingFill.test.ts`.
- Modify:
  - `rules/blocks/names.ts`: `withNames` appends `hingeOps(after)`; block names follow `blockWords`;
  - `rules/blocks/tree.ts`: `blockWords` role words;
  - `rules/blocks/index.ts`.

**Interfaces:**
- Consumes:
  - `placeDoorOps`, `extractDoor` (Task 5);
  - `Sources` (Task 7);
  - `hingeCount`, `isHinge` (Task 6);
  - `registerFill` (Task 10).
- Produces:
  ```ts
  export type OpeningChoice =
    | { kind: 'open' } | { kind: 'door'; hinged?: 'left' | 'right' } | { kind: 'pair' } | { kind: 'drawer' } | { kind: 'fixed' }
  export function setOpeningFill(model: Model, ffId: string, sectionId: string, choice: OpeningChoice, sources: Sources, shop: ShopDefaults, ids: IdMaker): Op[]
  export function setFit(model: Model, ffId: string, sectionId: string, fit: 'overlay' | 'inset', shop: ShopDefaults, ids: IdMaker): Op[]
  export function setHinged(model: Model, ffId: string, sectionId: string, side: 'left' | 'right'): Op[]
  export function setDoorStyle(model: Model, ffId: string, sectionId: string, door: Model, ids: IdMaker): Op[]
  export function hingeOps(model: Model, ids?: IdMaker): Op[]
  export function hingeNote(model: Model, ffId: string, sectionId: string): string | null
  export function fillBlocks(fill: Fill): string[]                 // the child blocks a fill holds
  export function clearFillOps(model: Model, fill: Fill): Op[]     // its blocks, everything they name, their numbers and hardware, recursively
  ```
- **`setOpeningFill`** clears the section's fill and makes the new one. The new fill's `fit` comes from `shop.doors.cabinet_fit`.
  - **door:**
    - `placeDoorOps(sources.door)` into a box per D4 for the fit, in the cabinet's wood;
    - numbers `overlay` or `inset_gap` (How I build);
    - `hinged` (default `'left'`);
    - `hinge: sources.hinge`.
  - **pair:**
    - the left door is placed from opening min to opening mid, with `pair_gap` made in its scope;
    - the right door is placed with `shares` = the left door, from mid to max, and no numbers;
    - the hinges go on the outer stiles.
  - **fixed:** a slab ("Fixed front") placed as a door, with no hinges.
  - **open:** the fill record only.
  - **drawer:** the hook Task 12 registers. A kind with no hook registered throws `Error('no fill hook for drawer')`: a programming error, not a refusal, and gone once Task 12 lands.
- **Block words:**
  - "Door, lower", "Left door, lower", "Right door, lower", "Fixed front, top";
  - with a root section: "Door", "Left door".
- **`hingeOps`** reconciles the hinges for every door and pair fill (`placed_by` = the door's block):
  - the count is `hingeCount(fill.hinge.hinge, door box height)`;
  - they go on the hinge stile's back face, or on the slab's back face at the hinge edge;
  - the first and last are `from_ends` from the door's ends, and the rest are spaced evenly between, all measured from the door's box;
  - each is `cup_from_edge` from the hinge edge;
  - it keeps existing ids in order, adds and removes to match, and moves those that are off;
  - build 1's names then read "Hinge stile" and "Lock stile".
- **`hingeNote`:**
  - an overlay fit whose overlay is not in the hinge's `overlays` gives `` `This hinge gives a ${list} overlay; the door laps ${fmtInches(overlay)}.` ``;
  - an inset fit with a hinge whose overlays lack 0 gives `"This hinge is for an overlay door; this door is inset."`;
  - otherwise null.
- **The other edits:**
  - `setFit` rewrites the child blocks' box rules and their fit number, keeping everything else, the hinge included.
  - `setHinged` changes `hinged`. `hingeOps` moves the hinges and the names follow.
  - `setDoorStyle` swaps the door (both, for a pair) for `door`, keeping the fit, the side and the fit numbers.
- **The registered hooks** for `door`, `pair` and `fixed`:
  - `fillNew` copies the template's style (`extractDoor` of its block, then `placeDoorOps`);
  - `clear` is `clearFillOps`;
  - `move` rewrites the child blocks' anchors from the old opening to the new one.

- [ ] **Step 1: Write the failing tests** (B18 from Task 10's first test, with `builtInSources(SHOP_DEFAULTS)`):
  - `'a door in the lower opening'`:
    - the box is x 1–17, y 5–27, z 24–24.75;
    - its rows equal a stand-alone Shaker door 16 × 22 × ¾;
    - its name is "Door, lower";
    - two hinges sit on the left stile, 3″ from its ends;
    - the stiles are "Hinge stile" and "Lock stile".
  - `'widen to 21″ and the door follows'`: 19 wide.
  - `'the door's own stile width changes that door only'`: `set_number` with the door's block. The face frame's stile is unchanged.
  - `'inset: flush with the face frame, with its gap, and the hinge note'`: the box is x 1.5625–16.4375, y 5.5625–26.4375, z 23.25–24. `hingeNote` is "This hinge is for an overlay door; this door is inset." Nothing is refused.
  - `'a pair shares one set of numbers'`:
    - W3030's doors are 13 15/16 wide each;
    - the left door's `stile_w` changes both;
    - the right door owns no numbers;
    - the hinges are on the outer stiles.
  - `'a door over 40″ gets a third hinge, and loses it when shorter'`: via `withNames` on `set_piece_size`.
  - `'another door style keeps the fit and the side'`: Two panels side by side.
  - `'a fixed front'`: a slab 16 × 6 × ¾ with no hinges.
  - `'nothing: the door and everything it brought are gone'`.
  - `'undo of a fill brings back the exact cabinet'`: a door replaced by a pair, then `invertOps`, deep-equal (Review Focus 1).
  - `'splitting an opening that holds a door gives each new opening a door of that style'`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): doors, pairs and fixed fronts in a face frame opening"`.

---

### Task 12: Drawers

**Files:**
- Create:
  - `packages/core/src/rules/blocks/drawer.ts`;
  - `packages/core/src/rules/blocks/__tests__/drawer.test.ts`.
- Modify:
  - `rules/blocks/schema.ts`: the `drawer_box` block type;
  - `rules/blocks/tree.ts`, `frame.ts` (`partRoles`), `names.ts` (`partNames`; `withNames` appends `slideSupportOps(after)`), `validate.ts`;
  - `rules/blocks/index.ts`.

**Interfaces:**
- Produces:
  ```ts
  // DrawerBoxBlock: { ...base, type: 'drawer_box',
  //   parts: { side_l, side_r, back, bottom: brd; front: brd | null; spacers: brd[] (default []); runners: brd[] (default []) },
  //   choices: { front_joint: Shop['drawers']['front_joint']; back_joint: Shop['drawers']['back_joint'] } }
  export function setDrawerSlide(model: Model, ffId: string, sectionId: string, slide: HardwareType, shop: ShopDefaults, ids: IdMaker): Op[]
  export function setDrawerJoint(model: Model, ffId: string, sectionId: string, end: 'front' | 'back', joint: string, ids: IdMaker): Op[]
  export function setDrawerFront(model: Model, ffId: string, sectionId: string,
    change: { attached?: 'applied' | 'integral'; style?: Model | 'slab' }, shop: ShopDefaults, ids: IdMaker): Op[]
  export function slideSupportOps(model: Model, ids?: IdMaker): Op[]
  export function drawerBoxWhy(model: Model, explain: Explain, boxId: string): { w: string; h: string; d: string }
  ```
- **A drawer fill** (registered for `setOpeningFill`'s `drawer`) makes:
  - **the front:** a slab "Drawer front" placed like a door, or a door style;
  - **the box:** a `drawer_box` block (parent = the face frame), boxed per D4:
    - the `longest` rule's `to` is the front's back face (applied) or its front face (integral);
    - its `room_to` is the case's Back front face;
    - its `lengths` are the slide's.

    Its numbers come from `shop.drawers` and the slide's clearances (source `block`). Its parts are per D4, in `shop.drawers.stock`, with the bottom in `bottom_stock`.
  - **the joints:**
    - front: `half_blind` → `dovetail` half-blind (`a` = front, `b` = side); `through` → through dovetail; `box` → `box_joint`; `rabbet` → `rabbet` (`a` = front); `dowels` → `butt` dowel;
    - back: `dado` → `housing` (`a` = side, depth `box_dado_d`), and the others as at the front;
    - the bottom: `housing` into both sides and the front.
  - **integral:** the box has no front part; the sides join the front's board.
  - **slide spacers,** one per side of the opening. What stands behind each edge decides:
    - the edge is a face frame stile: the case side;
    - the edge is a mullion: a case partition whose x extent lies within the mullion's ± ½″ and spans the drawer's height.

    The spacer runs between that part's face and the opening's edge, and is made only when that gap is more than 1/32″. With nothing behind a mullion, the case gets a slide support (below).
  - **runners** (slide `what: 'runners'`): two Runner boards per D4.
  - `fill.slide` is a copy of the slide entry.
- **`slideSupportOps`** reconciles `case.parts.supports`:
  - one support for each drawer box beside a face frame mullion with no partition behind it, per D4, 3″ tall and centred on that box's height;
  - supports at one mullion whose heights overlap become one board covering both;
  - a support goes when no drawer needs it any more, and its id is kept while one still does.
- **The other edits:**
  - `setDrawerSlide` replaces `fill.slide`, the clearance numbers and the `longest` lengths, then makes the spacers again.
  - `setDrawerJoint` changes one end's joints.
  - `setDrawerFront` swaps the front's style or how it is attached.
- **`drawerBoxWhy`** gives the words for each of the box's sizes:
  - w: `"14: the opening's 15 less 1/2″ each side for the slide"`;
  - h: `"4: the opening's 5 less 1/2″ at the top and 1/2″ at the bottom"`;
  - d: `"22: the longest slide that fits 22 3/4″ (23 3/4″ less 1″ kept clear at the back), in 2″ steps"`.

  The step is said only when the lengths are evenly stepped. With runners: `"23 3/4: the room behind the front"`.

- [ ] **Step 1: Write the failing tests** (B18 with the door from Task 11):
  - `'a drawer in the top opening'`:
    - every D4 drawer row: front 16 × 6 × ¾, box parts, spacers ×2 21¼ × 2 × ½;
    - joints: half-blind ×2, dado back ×2, bottom grooves ×3;
    - names "Drawer front, top" and "Drawer box, top".
  - `'widen to 21″: the box is the opening less 1″'`: 17.
  - `'the box is as deep as the longest slide that fits'`: `explain[box].z` is `longest` with value 22, and `drawerBoxWhy(...).d` is the text above.
  - `'an undermount slide resizes the box'`: x 1.8125–16.1875 (14⅜), y 28.5–32.75, z 3–24 (21″).
  - `'a 9″ deep cabinet has no slide that fits'`: `set_piece_size [18, 34.5, 9]` is refused, the msg starts "Drawer box, top has no length that fits", and the model is unchanged.
  - `'two drawers side by side share one slide support'`:
    - B36: one Slide support 23 × 3 × 1½ behind the mullion;
    - spacers only at the case sides;
    - remove one drawer and the support stays; remove both and it goes.
  - `'drawers at different heights by one mullion each get a support'`: a face frame split by one full-height mullion, each side split by rails ×1, all four openings drawers, the left even and the right with its top opening set to 5. Every drawer box's height centre lies within a support's height, and no two supports overlap.
  - `'a partition behind the mullion takes the slide instead'`: B36 with a case partition, centred. No support; spacers ⅜″ thick at the mullion.
  - `'an integral front'`: the box has no front part, and the sides are dovetailed into the front's board.
  - `'wooden runners'`: two Runners ¾ × ¾, box clearances 1/32″ and 1/16″, and the box runs the whole room (23¾).
  - `'four drawers to five: the new opening gets a drawer like the rest'`: DB18 `setSplitCount` 3 → 4.
  - `'undo of a drawer fill brings back the exact cabinet, supports too'`: `roundTrip`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): drawers sized from their opening and their slide"`.

---

### Task 13: The cut list, grouped by block

**Files:**
- Create:
  - `packages/core/src/cutlist/groups.ts`;
  - `packages/core/src/cutlist/__tests__/groups.test.ts`.
- Modify: `cutlist/cutlist.ts` (`generateCutlist` returns the new fields), `src/index.ts`.

**Interfaces:**
- Produces:
  ```ts
  export interface CutlistGroup { key: string; name: string; count: number; blocks: string[]; rows: CutlistRow[]; notes: string[] }
  export interface CutlistHardwareRow { key: string; name: string; what: string; count: number;
    unitCost: number | null; cost: number | null; supplier: string | null; notes: string[] }
  // CutlistResult gains groups: CutlistGroup[]; hardware: CutlistHardwareRow[]; hardwareCost: number
  ```
- `rows`, `materials`, `totalCost` and `warnings` are unchanged.
- **Groups, in this order:**
  1. Case;
  2. Base (the case's base parts);
  3. Face frame;
  4. then each child block in section order, each drawer as one group of its front, box, spacers and runners.
  - Slide supports are in the Case group.
  - Boards in no block go under "Other parts", and glass under "Glass".
  - A stand-alone door is one group.
- **Identical blocks** (same type, and rows equal in name, size, species, qty and notes) share one group:
  - `count` is N;
  - `name` is the role word: "Door", "Drawer", "Fixed front";
  - `rows` are for one block.
- **Hardware:**
  - every placement, by `type.key ?? kind + name`;
  - plus one slide per drawer fill whose slide `what` is `slide` (runners aren't hardware);
  - each row has its count, `unitCost`, cost (null when unknown) and supplier, with `notes` from `holeNotes`;
  - `hardwareCost` is the sum of the known costs.
- **Group notes:**
  - Case:
    - with adjustable shelves: `"Shelf-pin holes: 1/4″, two rows on each side, 1 1/2″ from the front and the back, for 2 adjustable shelves."`;
    - with notched sides: `"Notched sides: cut a ${base_h} × ${base_setback} toe-kick notch at the front of each side (not drawn)."`;
    - with an inset back: `"Back: nail it to the bottom, the stretchers and the nailer."`;
  - Face frame: `"Fix to the case with glue and pocket screws from inside the case."`;
  - Fixed front: `"Held by clips: no box behind it."`;
  - a door with concealed hinges: its hinges' `holeNotes`.

- [ ] **Step 1: Write the failing tests:**
  - `'a door on its own is one group with today's rows'`: the Shaker starter.
  - `'B18's groups'`: Case, Base, Face frame, "Door, lower", "Drawer, top", in that order, each with its D4 rows.
  - `'W3030's pair is one group, Door ×2'`.
  - `'B36's two drawers are Drawer ×2'`.
  - `'hardware is counted and costed'`: B18 has hinges ×2 at $6 each ($12), side-mount slides ×1 ($18), and `hardwareCost` 30.
  - `'the notes'`: shelf pins (W3030), hinge cups (B18 door), the face frame's fixing, notched sides.
  - `'rows, materials and totals of every starter door are unchanged'`: compare against the existing cut list tests' expectations.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): the cut list grouped by block, with hardware and notes"`.

---

### Task 14: Five starter cabinets, made fresh from How I build

**Files:**
- Create: `packages/core/src/rules/starters/cabinets.ts`
- Modify:
  - `rules/starters/index.ts`: `StarterPiece.shelf`, `buildStarterPieces(shop, sources)`, `buildStarter`;
  - `rules/__tests__/starters.test.ts`.

**Interfaces:**
- Produces:
  ```ts
  export type StarterPiece = { shelf: 'doors' | 'cases'; key: string; name: string; doc: Model }
  export function buildStarterPieces(shop?: ShopDefaults, sources?: Sources): StarterPiece[]   // the nine doors, then the five cabinets
  export function buildStarter(key: string, shop: ShopDefaults, sources: Sources): StarterPiece // one, fresh; throws for an unknown key
  ```
- `sources` defaults to `builtInSources(shop)`.
- Cabinet starters' `apply` runs `withNames` on each edit's ops, so hinges, supports and names are in the stored doc. Door starters are built exactly as now.
- **The cabinets**, in shelf order, each wood = `sources.door`'s lead board species (D3):

  | key | id | name | size | build |
  |---|---|---|---|---|
  | `base_drawer_door` | `mdl_base_drawer_door` | "Base cabinet, drawer over door" | 18 × 34½ × 24 | stretchers, separate base, nailer; one rail, openings `[5]` from max; top: drawer; lower: door hinged left |
  | `base_drawers_pair` | `mdl_base_drawers_pair` | "Base cabinet, two drawers over a pair" | 36 × 34½ × 24 | as above; the upper opening split by one mullion, a drawer in each; lower: pair |
  | `drawer_bank` | `mdl_drawer_bank` | "Drawer bank, four drawers" | 18 × 34½ × 24 | three rails, graduated step 1 from max; a drawer in each |
  | `sink_base` | `mdl_sink_base` | "Sink base, fixed front over a pair" | 36 × 34½ × 24 | one rail `[5]` from max; top: fixed front; lower: pair |
  | `wall_pair` | `mdl_wall_pair` | "Wall cabinet, a pair and two shelves" | 30 × 30 × 12 | solid top, no base, nailer; pair; case interior: two adjustable shelves |

- [ ] **Step 1: Write the failing tests:**
  - `'the five cabinets build with nothing refused, at their sizes'`: the D4 values for B18, W3030 and B36, and DB18's openings 4¼, 5¼, 6¼, 7¼ from the top.
  - `'each cabinet stays within the board limit'`.
  - `'a cabinet started with an undermount slide in How I build uses it'`: `buildStarter('drawer_bank', shop, {...builtIn, slide: slide_under})`, and each box is 14⅜ wide.
  - `'a door starter follows How I build'`: `tenon_len_fraction` 0.5 gives the Three-panel door's tenons at 0.5 × stile width.
  - `'buildStarter gives what buildStarterPieces holds'`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests, build core, typecheck.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): five starter cabinets"`.

---

### Task 15: The server: the Cases shelf, new hardware, fresh starters, the Hardware page's routes

**Files:**
- Create:
  - `packages/server/migrations/008_cabinets.sql`;
  - `packages/server/src/lib/sources.ts`.
- Modify:
  - `src/db.ts`, `src/db.test.ts`;
  - `src/lib/library.ts`: `STARTERS_VERSION` 3, seeding, `starter_key` on list items, clearing it on replace;
  - `src/lib/modelService.ts`: `createModel` builds a built-in starter fresh;
  - `src/lib/howIBuild.ts`: `SETTINGS` for cases and drawers, and checks on library ids;
  - `src/routes/library.ts`: hardware edit and copy, saving a door out of a cabinet, saving a cabinet to Cases.
  - Tests: `src/lib/library.test.ts`, `src/routes/library.test.ts`, `src/lib/convertDocs.test.ts`, `src/lib/howIBuild.test.ts`, `src/routes/models.test.ts`.

**Interfaces:**
- Consumes: `buildStarterPieces`, `buildStarter` (Task 14); `builtInSources`, `Sources` (Task 7); `extractDoor` (Task 5); `HardwareTypeSchema` (Task 6).
- **Migration 008** adds the species `spc_ply_14`: 'Plywood 1/4"', kind `sheet`, cost 35.00, thicknesses `'["1/4"]'`, note `'per sheet 4x8'`. Its other columns follow `spc_bb_ply_12`'s row in 001.
- **`seedStarterLibrary`**, at version < 3, in one transaction:
  - inserts each door and case starter whose `(shelf, starter_key)` isn't on its shelf;
  - gives each stored hardware item whose name equals a `STARTER_HARDWARE` entry's, and has no key, that key (the `starter_key` column and the doc's `key`);
  - inserts each `STARTER_HARDWARE` key not yet on the shelf;
  - records version 3.

  Brian's own items and deleted starters are left alone.
- **`GET /api/library`** items carry `starter_key`.
- **`resolveSources(shop): Sources`** (lib/sources.ts) uses the How I build ids where they name an entry on the right shelf:
  - `doors.cabinet_door` on the Doors shelf;
  - `doors.hinge` a hardware entry with `what: 'hinge'`;
  - `drawers.slide` one with `what` `slide` or `runners`.

  Anything else falls back to `builtInSources`, with one log line.
- **`createModel(name, jobId, fromLibraryId)`:** when the item has a `starter_key` on the doors or cases shelf, the doc is `buildStarter(key, getHowIBuild(), resolveSources(getHowIBuild())).doc`, with `piece.from` set as now. Otherwise it copies the doc as now.
- **`saveToLibrary`:**
  - with `replaceId`, clears that item's `starter_key`;
  - takes `blockId`: `extractDoor` of that block, saved to `doors`;
  - refuses `doors` for a model with a case: "That piece is a cabinet: save it to the Cases shelf, or save one of its doors.";
  - refuses `cases` for one without a case: "Only a cabinet goes on the Cases shelf."
- **Routes:**
  - `PUT /api/library/:id/hardware` `{ hardware_type: Partial<HardwareType> }`:
    - only on the hardware shelf;
    - the merge is checked with `HardwareTypeSchema`;
    - returns the item;
    - 400 with the schema's words;
    - changes no model.
  - `POST /api/library/:id/copy` `{ name }`: a new hardware item, `key` null, `starter_key` null. 201.
  - `POST /api/library` gains `block_id`.
- **How I build `PUT`** accepts `cases` and `drawers`. An id in `doors.cabinet_door`, `doors.hinge` or `drawers.slide` that isn't on the right shelf is a 400: "That door isn't on the Doors shelf." or "That isn't a hinge on the Hardware shelf." (and the same for a slide).

- [ ] **Step 1: Write the failing tests:**
  - `'a new database has nine doors, five cases and ten hardware entries'`.
  - `'a version 2 database gains the five cases and four hardware entries, once, and its six get keys'`.
  - `'a deleted cabinet starter stays deleted'`.
  - `'starting a built-in starter builds it fresh from How I build'`: put `drawers.slide` = the undermount item's id. `createModel` from the drawer bank gives 14⅜″ wide boxes, and a model started before is unchanged.
  - `'Brian's own saved cabinet is copied as it was'`.
  - `'editing a hardware entry changes it, and no model'`: the side-mount's side clearance to 0.4375.
  - `'copying a hardware entry'`.
  - `'saving a door out of a cabinet puts it on the Doors shelf, on its own'`: it parses, has one top-level block, and its cut list equals the door's rows in the cabinet.
  - `'a cabinet saves to Cases and not to Doors'`, with the msgs above.
  - `'How I build takes cases and drawers, and refuses an id on the wrong shelf'`.
  - `db.test.ts`: `needs 8`, the file list, and `user_version` 8.
  - `convertDocs.test.ts`: a version 7 database starts with every stored door's cut list unchanged.
- [ ] **Step 2: Run the tests.** Run `cd packages/server && corepack pnpm@9.15.9 exec vitest run`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the server tests** after building core. Then build the server and copy the migrations into `dist/migrations` by hand. Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(server): the Cases shelf, hardware entries with clearances, fresh starters"`.

---

### Task 16: The connector's cabinet tools

**Files:**
- Create:
  - `packages/server/src/mcp/cabinetTools.ts` (`registerCabinetTools`);
  - `packages/server/src/lib/cabinetLayout.ts` (`getCabinet`).
- Modify:
  - `src/mcp/server.ts`: register the tools; `save_to_library` gains `block_id`; the `get_door_layout` text says "door or cabinet";
  - `src/lib/doorLayout.ts`: `frameWithSection` and `frameWithDivider` also search case blocks (build 1's layout tools then work in a case interior and a face frame).
- Test: `packages/server/src/mcp/cabinetTools.test.ts`

**Interfaces:**
- Every tool but the hardware ones takes `model_id` and `expected_rev`. Each builds its ops with the core function through `commitEdit`, which runs `withNames`. Each passes `getHowIBuild()` and `resolveSources(getHowIBuild())`, as the layout tools do.

  | tool | arguments | core |
  |---|---|---|
  | `get_cabinet` | `model_id` | (read) `getCabinet(model)`: each block with its words, type, box size, numbers and choices; each opening with its section id, size, fill, fit, hinge side, hinge or slide name; the hinge notes |
  | `fill_opening` | `section_id`, `holds: 'open'\|'door'\|'pair'\|'drawer'\|'fixed'`, `hinged?` | `setOpeningFill` |
  | `set_fit` | `section_id`, `fit` | `setFit` |
  | `set_hinged` | `section_id`, `side` | `setHinged` |
  | `set_door_style` | `section_id`, `library_id` (Doors shelf) | `setDoorStyle` |
  | `set_drawer` | `section_id`, `slide_library_id?`, `front_joint?`, `back_joint?`, `attached?`, `front_style?: library_id \| 'slab'` | `setDrawerSlide`, `setDrawerJoint`, `setDrawerFront`, in one batch |
  | `set_case` | `top?`, `back?`, `base?`, `joint?`, `face_frame_joint?` | Task 9's edits, in one batch |
  | `set_shelves` | `section_id`, `count` (0–12) | `setShelves` |
  | `set_opening_size` | `section_id`, `size_in` | `setOpeningSize` |
  | `update_hardware_entry` | `library_id`, `patch` | Task 15's route logic |
  | `copy_hardware_entry` | `library_id`, `name` | Task 15's route logic |

- Each tool finds its face frame or case by `section_id`. A section in no such block replies: "No opening or case section has that id. get_cabinet lists them."

- [ ] **Step 1: Write the failing tests:**
  - `'make a sink base'`: `create_model` from the Sink base starter, then `get_cabinet` lists a fixed front over a pair.
  - `'fill an opening'`: B18's lower opening holds a pair, and the reply carries the new rev.
  - `'a refused edit says why in shop words'`: `set_opening_size` 40″.
  - `'set_number with no block on a shared name is refused naming both blocks'`: via `apply_model_ops`.
  - `'build 1's split_section works in a case interior'`.
  - `'save a door out of a cabinet'`: `save_to_library` with `block_id`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the server tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(server): connector tools for cabinets"`.

---
### Task 17: The screen reads a cabinet

**Files:**
- Create:
  - `packages/web/src/designer/model/cabinet.ts`;
  - `packages/web/src/designer/__tests__/cabinet.test.ts`.
- Modify:
  - `designer/model/door.ts`: `readDoor(model, blockId?)`; `roleOf` sees only that block's boards;
  - `designer/model/doorOps.ts`: `frameOf(model)` becomes `frameOf(model, blockId)`;
  - `designer/screenStore.ts`: the pick type;
  - `designer/ui/transitions.ts`: `pickBlock`, `pickOpening`;
  - `designer/ui/useDesignerData.ts`: `cabinet`, and `door` = the door of the picked part's block;
  - `designer/ui/Card.tsx`, `DividerCard.tsx`, `NumbersColumn.tsx`, `cutView.ts`: take their block from the `Door` they are given, never `blocks[0]` or `frameBlock(model)` with no id.
  - Test fixtures `designer/__tests__/fixtures.ts`: `cabinet(key)`, from core's `buildStarter`.

**Interfaces:**
- Produces:
  ```ts
  export type CabinetBlock = { id: string; type: Block['type']; use: 'door' | 'face_frame' | null; words: string; parent: string | null; box: Box3 | null }
  export type CabinetOpening = { block: string; section: string; opening: string; words: string;
    rect: { min: [number, number]; max: [number, number] }; fill: Fill }     // block: the face frame or the case
  export type Cabinet = { caseId: string; faceFrameId: string; blocks: CabinetBlock[]; openings: CabinetOpening[];
    blockOfPart: Map<string, string> }
  export function readCabinet(model: Model): Cabinet | null          // null when the piece has no case block
  export function readDoor(model: Model, blockId?: string): Door | null  // that frame or slab block; default the first top-level door
  export function doorOfPart(model: Model, partId: string): Door | null
  // screenStore pick: { part: string } | { hw: string } | { block: string } | { opening: { block: string; section: string } } | null
  ```
- `CabinetBlock.box` and `CabinetOpening.rect` come from `blockBoxes` and `resolveOpenings` of the evaluated model. The screen never works them out.
- **When the model changes under a pick** (undo, another window, the connector), a pick of a part, block or opening that is gone falls back:
  - to the nearest block still there, else to nothing;
  - with the existing "changed" toast.

- [ ] **Step 1: Write the failing tests** in `cabinet.test.ts`:
  - `'readCabinet: the blocks of the base cabinet, with their words'`: Case, Face frame, "Door, lower", "Drawer front, top" and "Drawer box, top", plus two openings with their rects.
  - `'readCabinet of a door is null, and readDoor of a door is as before'`: run the existing `door.test.ts`.
  - `'readDoor of a door in a cabinet holds that door's parts only'`.
  - `'doorOfPart finds the door of a stile in a cabinet'`.
  - `'a pick of a block that is gone falls back to the cabinet'`.
- [ ] **Step 2: Run the tests.** Run `cd packages/web && corepack pnpm@9.15.9 exec vitest run src/designer/__tests__/cabinet.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all web tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(web): the designer reads every block of a cabinet"`.

---

### Task 18: The cabinet's cards and the numbers column by block

**Files:**
- Create:
  - `designer/ui/BlockLine.tsx`, `OpeningCard.tsx`, `DrawerCard.tsx`, `CaseCard.tsx`, `FaceFrameCard.tsx`;
  - `lib/useCabinetSources.ts`;
  - `designer/__tests__/cabinetCards.test.tsx`.
- Modify:
  - `designer/ui/Card.tsx`: routing by pick;
  - `NumbersColumn.tsx`: by block;
  - `RailCard.tsx` and `model/doorOps.ts` (`jointKindOps`): a face frame rail's joint choices;
  - `useBlockEdit.ts`: the build function also gets `sources`;
  - `DividerCard.tsx`: its words follow the block. "Do the same in the other opening" / "…other 2 openings" on a face frame, "…other space" / "…other 2 spaces" in a case, and "panel" as now on a door. On a case the divider's card says "Shelf" or "Partition".

**Interfaces:**
- Consumes:
  - core edits from Tasks 9 to 12;
  - `hingeNote` and `drawerBoxWhy`;
  - `readCabinet` and `doorOfPart` (Task 17).
- **`useCabinetSources(): { sources: Sources; loading: boolean }`** resolves How I build's ids the way the server does (Task 15):
  - from `getLibraryItem` for the door;
  - from the hardware shelf list for the hinge and the slide;
  - falling back to `builtInSources(shop)`.
- **`useBlockEdit`'s `build`** becomes `(model, shop, ids, sources) => Op[]`. It waits for sources as it waits for How I build.
- **Card routing:**
  - a part pick shows its part card. A door's parts and the face frame's parts use build 1's cards with the block's `Door`. A case or drawer box part shows the plain part card.
  - a block pick shows that block's card: a door's card, `DrawerCard`, `CaseCard` or `FaceFrameCard`.
  - an opening pick shows `OpeningCard`. With nothing picked on a cabinet, the cabinet's card shows: its name, its overall size, and "Pick a part, an opening or the case."
- **`BlockLine`** is the first line of every card in a cabinet.
  - A part card's title is "Left stile · Door, lower", and its link "‹ Door, lower" picks the block.
  - A block card's link steps to its parent, "‹ Face frame", then "‹ Cabinet".
- **`OpeningCard`** for a face frame section. Exact words:
  - title "Opening · lower" ("Opening" for the root);
  - `.sub` "15 × 21";
  - "Holds" with segments "Door", "Pair", "Drawer", "Fixed", "Nothing";
  - "Fit" with "Overlay 1/2″" and "Inset 1/16″" (the values are the fill's numbers, or How I build's for a new fill);
  - "Hinged" with "Left" and "Right" (door only);
  - "Door style" as a select of the Doors shelf (door, pair, fixed);
  - the hinge note as a `.sub` line;
  - "Divide this opening" with "Add a rail" and "Add a mullion";
  - "Opening height" or "Opening width", an inch field calling `setOpeningSize` (only when the section is in a split).
- **For a case section,** the same card is titled "Inside · lower" (root: "Inside") and shows:
  - "Holds" with "Nothing" and "Adjustable shelves", plus a count stepper (`setShelves`);
  - "Divide this space" with "Add a shelf" and "Add a partition".
- **`DrawerCard`:**
  - title "Drawer · top";
  - "Box 14 × 4 × 22 (from the opening and the slide)", where each size opens the why with `drawerBoxWhy`'s words;
  - "Slide": a select of the hardware entries with `what` `slide`, plus "Wooden runners";
  - "Front" with "Applied" and "Integral";
  - "Front joint" chips: "Half-blind dovetails", "Through dovetails", "Box joints", "Rabbet", "Dowels";
  - "Back joint" chips: "Dado", "Through dovetails", "Box joints", "Rabbet";
  - "Front style": a select of "Slab" and the Doors shelf;
  - the link "This opening".
- **`CaseCard`:**
  - "Top": "Stretchers", "Solid top";
  - "Back": "Inset 1/4″", "Full 1/2″";
  - "Base": "Separate base", "Notched sides", "None";
  - "Case joints" chips: "Dado", "Rabbet", "Screws", "Dowels", "Pocket screws", "Dovetails";
  - the note "Notched sides are drawn plain until shapes come." when notched;
  - the link "The inside".
- **`FaceFrameCard`:**
  - "Joint" chips: "Pocket screws", "Mortise and tenon", "Loose tenons", "Dowels";
  - the note "Fixed to the case with glue and pocket screws from inside the case."
- **A door's card in a cabinet** adds:
  - "This opening";
  - "Save this door as a new style", which sends `saveToLibrary({shelf:'doors', name, model_id, block_id})` from a name field;
  - the toast "Saved to the Doors shelf."
- **The numbers column:**
  - "Size" (the cabinet's overall size);
  - then the numbers owned by the picked part's block, or the picked block, under a heading of its words. A pair's second door shows its partner's. With nothing picked, the case's.
  - Rows are keyed by `numberKey`, and `set_number` carries `block`.
  - Build 1's filters (split-owned, tenon, middle rail) apply per block.
- Every control is hidden on the phone.

- [ ] **Step 1: Write the failing tests** in `cabinetCards.test.tsx`, with `renderScreen` and the B18, W3030 and B36 fixtures:
  - `'a stile of the door says "Left stile · Door, lower" and steps up to the door, the face frame and the cabinet'`.
  - `'the opening card puts a pair in the lower opening in one undo step'`.
  - `'inset shows the hinge note and refuses nothing'`.
  - `'the drawer card's slide picker resizes the box'`: undermount gives "Box 14 3/8 × 4 1/4 × 21".
  - `'the case card changes the top, the back and the base'`.
  - `'the numbers column shows the picked block's numbers and changes only that block's'`: the door's stile width 2¼ → 2½, and the face frame's stile stays 1½.
  - `'Claude replaces the picked drawer: the pick falls back to the cabinet and the changed toast shows'` (Review Focus 5).
  - `'on the phone the cards have no controls'`.
  - `'a face frame divider offers "Do the same in the other opening"'`: B36's mullion card.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all web tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(web): opening, drawer, case and face frame cards; numbers by block"`.

---

### Task 19: Drawing a cabinet; fronts shown or hidden; the Cases shelf

**Files:**
- Create:
  - `designer/drawing/cabinetScene.ts`;
  - `designer/ui/Shelf.tsx` (from `DoorsShelf.tsx`);
  - `designer/__tests__/cabinetStage.test.tsx`.
- Modify:
  - `designer/ui/Stage.tsx`: the cabinet branch, opening picks, the empty-piece prompt;
  - `StageBar.tsx`: Fronts;
  - `screenStore.ts`: `fronts: boolean` (default true);
  - `TopBar.tsx`: "Doors shelf" and "Cases shelf";
  - `SaveStyle.tsx`: the shelf by piece;
  - `model/fillOps.ts`: a built-in starter is built fresh.

**Interfaces:**
- Produces:
  ```ts
  export function drawCabinet(model: Model, cabinet: Cabinet, opts: SceneOpts & { fronts: boolean }): Shape[]
  ```
- **What it draws:**
  - every board, as `drawGeneric` does. Door blocks are drawn through `drawDoor` with their `Door`, so panels and glass look as on a door;
  - with `fronts` false, no board of a door, pair, fixed-front or drawer-front block is drawn;
  - each `open` face frame opening, and each case section when fronts are hidden, as a faint outline shape with `data-opening="<block>:<section>"`. A click on it picks the opening;
  - hardware, with hinges and pulls.
- **The StageBar toggle** is "Hide the fronts" / "Show the fronts" (cabinets only).
- **The empty piece:**
  - the prompt is "This piece is empty. Start from the Doors shelf or the Cases shelf.", with two buttons;
  - `Shelf` takes `shelf: 'doors' | 'cases'`;
  - on an empty piece, an item with a `starter_key` is built fresh with `buildStarter(key, shop, sources)` before `fillOps`. Brian's own items are copied as now.
- **Saving:** `SaveStyle` saves to `cases` when the piece has a case block, and to `doors` otherwise. Its words follow: "Save to the Cases shelf".

- [ ] **Step 1: Write the failing tests:**
  - `'the cabinet draws every board and the open opening's outline, and the outline picks the opening'`.
  - `'hiding the fronts hides the doors and the drawer fronts only, and the inside can be picked'`.
  - `'an empty piece starts a cabinet from the Cases shelf in one undo step, from How I build'`: with How I build's slide set to the undermount entry, the drawer box is 14⅜ wide.
  - `'a cabinet saves to the Cases shelf'`.
  - `'a door still draws and starts as before'`: run the existing stage and shelf tests.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all web tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(web): draw a cabinet, hide its fronts, start one from the Cases shelf"`.

---

### Task 20: The cut list by block, and why a drawer box is the size it is

**Files:**
- Modify:
  - `designer/model/cutView.ts`;
  - `designer/ui/CutPanel.tsx`;
  - `designer/model/why.ts` (block box terms);
  - `designer/ui/WhyPopover.tsx`;
  - `ui/CutlistTable.tsx` and `ui/DesignerShell.tsx`: the classic designer's cut list shows the same groups, Glass and Hardware (spec §5.8). It takes `CutlistResult` whole instead of `rows`.
- Test: `designer/__tests__/cabinetCut.test.tsx`, `ui/CutlistTable.test.tsx`

**Interfaces:**
- Consumes: `CutlistResult.groups`, `.hardware` and `.hardwareCost` (Task 13); `ExplainTerm` `block`, `opening`, `expr` and `lengths` (Task 1); `drawerBoxWhy` (Task 12).
- **`cutView`** takes the cabinet or the door. Its rows come from `cut.groups`, so each `CutRowView` gains `groupKey` and `CutView` gains:
  ```ts
  groups: { key: string; title: string; rows: CutRowView[]; notes: string[] }[]
  ```
  - A group's title is its name, with " ×N" when `count` > 1.
  - A door on its own has one group and no heading, so it looks as today.
- **`CutPanel`:**
  - one heading and table body per group, then Glass, then the group notes;
  - Hardware from `cut.hardware`: name, count, each and cost, with the line "Hardware $30.00";
  - the client-side `hardwareRows(model)` goes.
- **`whyForAxis`** explains a block's box from its explain:
  - an opening anchor reads "the opening's left edge";
  - an expr term reads its text;
  - `longest` reads as `drawerBoxWhy`'s depth words.

- [ ] **Step 1: Write the failing tests:**
  - `'B18's cut panel: Case, Base, Face frame, Door, lower, Drawer, top, then Hardware $30.00'`.
  - `'W3030: Door ×2, and the shelf-pin note'`.
  - `'a door's cut panel is as before'`: run the existing cut panel tests.
  - `'the why of the box's depth'`: reads "22: the longest slide that fits 22 3/4″ (23 3/4″ less 1″ kept clear at the back), in 2″ steps".
  - `'a cut row in a group still picks its part'`.
  - In `CutlistTable.test.tsx`: `'the classic cut list groups a cabinet by block, with Hardware'` (B18), and its existing door tests unchanged.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all web tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(web): the cut list grouped by block, with hardware and the drawer box's why"`.

---

### Task 21: How I build for cases and drawers; the Hardware page

**Files:**
- Create:
  - `packages/web/src/pages/HardwarePage.tsx`;
  - `packages/web/src/lib/hardwareApi.ts`;
  - `packages/web/src/pages/__tests__/hardware.test.tsx`.
- Modify:
  - `pages/HowIBuildPage.tsx`;
  - `lib/howIBuildApi.ts`;
  - `router.tsx` (route `/hardware`; `NAV` gains "Hardware" after "How I build");
  - `ui/ModelMenu.tsx` and `ui/CommandPalette.tsx` (a "Hardware" entry);
  - `pages/__tests__/howIBuild.test.tsx`.

**Interfaces:**
- **`hardwareApi`:**
  - `updateHardwareEntry(id, patch): Promise<LibraryItem>`;
  - `copyHardwareEntry(id, name): Promise<LibraryItem>`.

  These call Task 15's routes.
- **How I build gains:**
  - **Doors:** "Cabinet door fit" (Overlay / Inset), "Overlay", "Inset gap", "Gap between a pair", "Cabinet door style" (a select of the Doors shelf, "Shaker cabinet door (built in)" for null), "Hinge" (a select of the hinges on the Hardware shelf).
  - **Cases:** every `cases` value of Task 7, with words:
    - "Case stock", "Back", "Back thickness", "Back rabbet depth";
    - "Case joints", "Dado depth", "Stretcher width";
    - "Base", "Base height", "Toe-kick depth", "Nailer width";
    - "Face frame thickness", "Face frame stile width", "Face frame rail width", "Face frame joint", "Face frame overhang";
    - "Shelf end clearance", "Shelf setback".

    Stock is a select of species: sheet goods for the case and its back.
  - **Drawers:** "Box stock", "Box thickness", "Bottom", "Bottom thickness", "Bottom up from the edge", "Dado and groove depth", "Back in from the end", "Front joint", "Back joint", "Front attached", "Slide" (a select of the slides on the Hardware shelf, plus "Wooden runners"), "Runner side clearance", "Runner top clearance".
  - Each section ends with the note "Common practice: check against your own. A change reaches new parts only."
- **The Hardware page** lists the hardware shelf, grouped by `what`: "Hinges", "Slides", "Pulls and knobs", "Other". Each entry shows its name, cost and supplier, and opens to edit:
  - **slides:** "Side clearance", "Top clearance", "Bottom clearance", "Back clearance", "Lengths" (a text field, "10, 12, 14, 16, 18, 20, 22, 24"), "Bottom recess";
  - **hinges:** "Overlays", "Gap", "Hinges per door" (as "2 up to 40″, 3 up to 60″, 4 above", edited as three rows), "From the ends", "Cup from the edge".
  - Each field saves its own `PUT`, with "Saving…" and "Not saved: …" as How I build does.
  - "Copy" asks for a name and adds the copy.
  - The page's note: "Common practice: check against your own, and the maker's sheet. A change reaches new drawers and doors only."
- The phone shows both pages read-only.

- [ ] **Step 1: Write the failing tests:**
  - `'How I build shows the Cases and Drawers topics and saves one value'`.
  - `'the Hardware page edits the side-mount slide's side clearance'`.
  - `'the Hardware page copies an entry'`.
  - `'the nav has Hardware'`.
  - `'read-only on the phone'`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all web tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(web): How I build for cases and drawers, and the Hardware page"`.

---

### Task 22: Acceptance: the cabinets design's "done when", and the build notes

**Files:**
- Create:
  - `packages/web/src/designer/__tests__/cabinet.acceptance.test.tsx`;
  - `docs/superpowers/plans/2026-12-17-build-2a-cabinet-build-notes.md`.
- Modify: `AGENT_HANDOFF.md`: a "Deploying build 2a" section.

**Interfaces:**
- Consumes everything above. This task adds tests and docs only. A failure it finds is fixed in the task that owns the code, in this task's commits, naming that task.
- The test drives the screen as Brian would: `renderScreen` with `MockedApis` that hold the library and How I build. These are the steps of spec §10, each asserted on the screen's text and the model:
  1. Start "Base cabinet, drawer over door" on an empty piece, then change its width from 18 to 21. The face frame's rails are 18, the openings 18 wide, the door 19, the drawer front 19, and the drawer box 17 × 4 × 22.
  2. Change the door's stile width 2¼ → 2½. The door's rails shorten by ½″, and the face frame's stiles stay 1½.
  3. Switch the door to inset. It is 17⅞ wide (the 18″ opening less 1/16″ each side), the hinge note shows, and nothing is refused.
  4. On the drawer bank, go from four drawers to five, graduated. Then set the top opening to 5″: the top drawer's front is 6 tall.
  5. On the wall cabinet:
     - hide the fronts, pick the inside, set two adjustable shelves;
     - the cut list has groups Case, Face frame and "Door ×2";
     - Hardware shows hinges ×4 with cost;
     - the shelf-pin and hinge-cup notes show.
  6. Back on the first cabinet (21″ wide), change the drawer's slide to undermount: the box is the opening less 5/16″ each side (17⅜).
  7. Undo every step back to the start and redo it. Each model equals the one recorded at that step.
  - 7a. On the Hardware page, set the side-mount's side clearance to 7/16″. On How I build, set the slide to undermount. Start a new drawer bank: its boxes are 14⅜ wide, and the bank started in step 4 is unchanged.
  - 7b. Save B18's door as "My cabinet door". Start the 36″ base cabinet, and pick "My cabinet door" as the pair's Door style. The cut list's Case group has one Slide support, which both drawers' slides screw to (D4, B36).
- Every step checks that the screen's text has no "NaN" and no refusal.
- Steps 8 and 9 are covered by Task 16's `'make a sink base'` and by Tasks 3 and 15's stored-door tests. The test file says so in a comment.
- **The build notes** follow build 1's: every ruling made while building, every deferred minor, and the test counts.
- **"Deploying build 2a"** follows "Deploying build 1":
  - back up the database;
  - copy `008_cabinets.sql` into `dist/migrations` by hand;
  - expect `seedStarterLibrary` to log the five cases and four hardware entries once;
  - rehearse on copies of the live database with `compare-cutlists.mjs`: 0 rows differ for every stored model and library item.

- [ ] **Step 1: Write the acceptance test.**
- [ ] **Step 2: Run it.** Run `cd packages/web && corepack pnpm@9.15.9 exec vitest run src/designer/__tests__/cabinet.acceptance.test.tsx`. Fix what fails in the owning task's code.
- [ ] **Step 3: Run everything.**
  - Build core.
  - Run core, server and web tests.
  - Typecheck all three packages.
  - Build the web.

  Expected: all PASS. Record the counts in the build notes.
- [ ] **Step 4: Write the build notes and the deploy section.**
- [ ] **Step 5: Commit** with `git commit -m "test(web): cabinets acceptance; build 2a notes and deploy steps"`.
