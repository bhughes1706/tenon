# Designer slice 1, part B: the drawing-first screen — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the designer screen Brian approved on 2026-12-14 as the real screen at `/designer/:modelId`. It sits on part A's rules engine, so Brian can build, resize, joint, fit hardware to and save his pocket door without touching code. That is the rest of slice 1's acceptance.

**Architecture:**
- The approved mockup is the reference implementation. Its drawing is an orthographic SVG painter, and this plan ports it to TypeScript modules.
- What the mockup computed for itself now comes from the engine:
  - sizes from `evaluateRules`;
  - joint bands from `jointLayout`;
  - panel fit from `fitPanel`;
  - cut rows from `generateCutlist`;
  - hardware boxes from `hardwareBox`;
  - refusals from `validateOps`.
- One bridge, `readDoor`, reads a model as a door: stiles, rails, panels, slab and joint kinds.
- Screen-only state lives in a small zustand store. Every edit is a batch of ops through the existing `modelStore.dispatch`, which now validates on the client first.
- The old designer stays reachable at `/designer/:modelId/classic`. The old three.js viewport still renders thumbnails and `render_view`.

**Tech Stack:**
- TypeScript 5.7, React 18, zustand 5, vitest 2 with jsdom and @testing-library/react 16;
- `@tenon/core`, part A;
- `@fontsource-variable/instrument-sans`, a new dependency.

**Spec:** `docs/superpowers/specs/2026-12-13-new-designer-design.md`: §5.4 (screen side), §5.5, §5.6 (screen side), §5.7 (doors only), §5.8, §9 slice 1.
- The approved screen: `docs/superpowers/plans/2026-12-13-designer-rules-engine.md`, section "The screen this engine serves (approved 2026-12-14)" (lines 66–190). Its look replaces spec §5.5's look.
- The mockup: `docs/superpowers/mockups/2026-12-14-designer/Main.dc.html`.
  - `node run.cjs Main.dc.html` runs its 234 checks.
  - `digest.md` beside it lists every region, interaction, piece of copy, colour and check.
  - **Every task reads the digest sections it names.**
- Part A's build notes: `docs/superpowers/plans/2026-12-13-designer-rules-engine-build-notes.md` (rulings 10, 23 and 28, and the "Part B must…" minors).

**Scope note:**
- Slice 1 is doors, so the door-specific parts of the screen (numbers column rules, middle rails, close-up, story stick) work on doors that `readDoor` recognises.
- Any other model opens in a plain generic mode: the drawing, picking, sizes, the cut list, and a link to the classic designer.
- Not in this plan:
  - job styles and swapping a style (slice 2);
  - the command palette's designer commands (⌘K opens the palette with today's global commands);
  - dark mode for this screen (it is light-only);
  - deleting the classic designer (after Brian has used the new one).

## Global Constraints

- **Toolchain:**
  - Node ≥ 22, pnpm 9. On the Windows PC: `export PATH="$HOME/tools/node22:$PATH"` and run pnpm as `corepack pnpm@9.15.9`.
  - `@tenon/core` resolves to `core/dist`, so run `corepack pnpm@9.15.9 --filter @tenon/core build` before web tests.
  - Typecheck with `corepack pnpm@9.15.9 --filter @tenon/core --filter @tenon/server --filter @tenon/web typecheck`; a bare `pnpm -r` fails on this PC.
  - Run web tests with `cd packages/web && corepack pnpm@9.15.9 exec vitest run <path>`.
  - Vitest rewrites `joints.golden.test.ts.snap` with LF line endings: `git checkout --` it.
- **No core changes.**
  - This plan changes only `packages/web` and, in Task 17, two docs.
  - If a task finds the engine can't give it something, it stops and reports. It never computes the missing value itself.
- **The engine owns every number and every refusal.**
  - The screen never works out a board size, a rail length, a panel blank, movement, bearing, a cut row's count or size, or a hardware box. It reads them from:
    - `evaluateRules` (`.model`, `.explain`, `.errors`);
    - `generateCutlist`;
    - `fitPanel`;
    - `jointLayout`;
    - `hardwareBox` and `hardwareWarnings`;
    - `validateOps`.
  - The screen formats and arranges those values.
  - Engine refusal text (`validateOps` errors and rule errors) and hardware warnings are shown verbatim.
  - **Ruling:** the cut list's `PANEL_SHALLOW_IN_GROOVE` warning is written for the connector and names op fields (`sawn: "quarter"`), so the screen shows the digest's sentence instead, built from `fitPanel`'s numbers (Tasks 5 and 12). Cost if wrong: two wordings of one problem, the screen's and Claude's.
  - The screen writes its own copy only where the engine says nothing: parse errors, haunch pre-checks, labels, notes, facts, hints. That copy is taken verbatim from the digest.
  - Three cases the mockup never met get new copy, fixed here:
    - "This piece is empty. Start from a door on the Doors shelf." (empty model);
    - "Claude or another window changed this piece." (remote edit);
    - "This piece was deleted." (404).
  - Species names come from the species table ("White Oak"). Show them in sentence case at the start of a line ("White oak.") and lower case mid-sentence ("…, white oak.").
- **One edit = one batch = one undo step.**
  - Every change goes through `useCommit` (Task 9) → `modelStore.dispatch(ops)`.
  - Create ops carry explicit ids (`makeBoardId`, `makeJointId`, `makeOpeningId`, `makeHardwarePlacementId` from `@tenon/core`), or `invertOps` drops the undo.
  - Never send `generated` boards or joints by id: edit the source.
- **Door frame of reference:**
  - x across the door, y up, z through the thickness (`max` = front face);
  - stiles stand along y, rails run along x;
  - `readDoor` returns `null` for anything else.
- **Numbers on screen:**
  - inches to 1/32″ through `frac`/`inT` (Task 1);
  - the ″ glyph (U+2033) and − (U+2212);
  - stacked fractions in chips and cut cells;
  - no ″ in the cut list or the story stick.
- **Look** (digest §7):
  - fonts, colours, radii and heights exactly as listed;
  - Instrument Sans from `@fontsource-variable/instrument-sans`, bundled so the PWA works offline;
  - the screen's CSS is one scoped stylesheet, `designer/designer.css`: every selector sits under `.dz` and the colours are custom properties on `.dz`.
  - This departs from the app's inline-style habit on purpose: the mockup's stylesheet ports almost line for line.
- **Must not break:**
  - `/designer/:modelId?render=…&hl=…` still renders `RenderShell` (thumbnails, `render.png` and MCP `render_view` screenshot its first `<canvas>`);
  - the `lazy()` designer chunk;
  - `ModelThumb`;
  - `connectEvents`' own-write echo check;
  - the job page's `from_drawing` hardware lines;
  - the MCP `OpResult` semantics.
- **Tests:**
  - The drawing is SVG, so the whole screen runs in jsdom.
  - Component tests use `@testing-library/react` through the harness from Task 9.
  - `src/test/setup.ts` (Task 9) polyfills `ResizeObserver` and `matchMedia`.
  - The stage uses 772 × 756 when it measures 0 × 0.
- **No Anthropic API key** anywhere.

## Review Focus

Most likely first:

1. **A model that isn't a door**: a v1 model of free boards, a new empty model, or a door Claude built turned on its side. Expected: the screen opens, draws the boards, picks them, shows their sizes and cut list, and offers the Doors shelf and the classic designer. It never throws. Tests in Task 1 (`readDoor` → null) and Task 11 (generic stage).
2. **Someone else edits the open piece.** Claude, through the connector, changes the model mid-session (SSE `model_changed`). Expected: the model refreshes. The pick, close-up, why popover and refusal are cleared when the thing they point at is gone, and a toast says the piece changed. Tests in Task 3 (store) and Task 11 (stage clean-up).
3. **Clicks faster than the server.** Expected:
   - five quick stepper clicks give five validated steps, each against the latest model;
   - the posts reach the server in order with matching `expected_rev`;
   - none is lost or doubled;
   - there are five undo steps.
   Test in Task 3.
4. **Nonsense or extreme input**: `−3`, `0`, `1000`, `5½`, an empty string, or a count of `1.5`. Expected: a parse message or an engine refusal. The door is unchanged and there is no NaN in the drawing, labels or cut list. Tests in Task 10.
5. **The server refuses what the client accepted** (a stale model or version skew). Expected: the screen reloads the server's model, shows the refusal or a toast, and clears history (it no longer matches). Test in Task 3.

---

## File structure

```
packages/web/src/
  designer/
    model/                      pure, no React
      inches.ts                 frac, inT, parseIn, parseNum, r32, up16            (Task 1)
      door.ts                   readDoor → Door | null                             (Task 1)
      doorOps.ts                op builders for every door edit; haunchRefusal     (Task 2)
      fixes.ts                  fixFor(RuleError) → { label, ops } | null           (Task 2)
      why.ts                    explain → why trees; haunch / bearing / movement    (Task 4)
      affected.ts               partsUsing(number) for hover lighting               (Task 4)
      cutView.ts                engine cut list → screen rows, notes, bf line       (Task 5)
      storyStick.ts             stile layout rows from jointLayout                  (Task 5)
      changes.ts                describeChanges (what changed in the cut list)      (Task 5)
      jointFacts.ts             "What you see" facts                                (Task 5)
      hardwarePlace.ts          pointer → hardware placement, snapping, card words  (Task 15)
    drawing/                    pure, no React
      projection.ts             cam, project, faces, shade, mix, sortShapes, fitView (Task 6)
      doorScene.ts              whole-door shapes, apart, hidden tenons, decals     (Task 6)
      genericScene.ts           any model's boards as boxes                         (Task 6)
      jointScene.ts             close-up solids with real holes, hatching           (Task 7)
      dims.ts                   dimension labels per state; label placement         (Task 8)
    ui/
      DesignerScreen.tsx  TopBar.tsx  Toast.tsx  useCommit.ts  useDesignerData.ts   (Task 9)
      NumbersColumn.tsx  Refusal.tsx  WhyPopover.tsx  Tokens.tsx  Inches.tsx
      InlineInch.tsx                                                                (Task 10)
      Stage.tsx  StageBar.tsx  StageLabels.tsx                                      (Task 11)
      Card.tsx  RailCard.tsx  PanelCard.tsx  NoteEditor.tsx                         (Task 12)
      CutPanel.tsx  StoryStick.tsx  ChangeStrip.tsx                                 (Task 13)
      JointBar.tsx  JointCard.tsx                                                   (Task 14)
      HardwareTray.tsx  HardwareCard.tsx                                            (Task 15)
      DoorsShelf.tsx  SaveStyle.tsx                                                 (Task 16)
    screenStore.ts                                                                  (Task 9)
    designer.css                                                                    (Task 9, grows per task)
    __tests__/  fixtures.ts (Task 1)  harness.tsx (Task 9)  one test file per module or component
  lib/modelStore.ts             MODIFY  client validation, refusals, post queue, histories   (Task 3)
  lib/libraryApi.ts             NEW     library REST client                                  (Task 3)
  lib/jobsApi.ts                MODIFY  createModel gains from_library_id                    (Task 3)
  lib/useIsMobile.ts            NEW     moved out of router.tsx                              (Task 17)
  ui/ModelMenu.tsx              NEW     lifted out of DesignerShell.tsx                       (Task 9)
  pages/DesignerPage.tsx, router.tsx    MODIFY  new screen; /designer/:modelId/classic       (Task 9)
  test/setup.ts                 NEW;  vitest.config.ts  MODIFY (setupFiles)                  (Task 9)
docs/AGENT_HANDOFF.md, docs/tenon-spec-v0.4.md   MODIFY                                     (Task 17)
```

Port references used below: `M:a–b` = lines a–b of `docs/superpowers/mockups/2026-12-14-designer/Main.dc.html`; `D§n` = section n of `digest.md` beside it; `run.cjs #n` = check n listed in D§9.

---

### Task 1: Inches and reading a model as a door

**Files:**
- Create: `packages/web/src/designer/model/inches.ts`, `packages/web/src/designer/model/door.ts`, `packages/web/src/designer/__tests__/fixtures.ts`
- Test: `packages/web/src/designer/__tests__/inches.test.ts`, `packages/web/src/designer/__tests__/door.test.ts`

**Interfaces:**
- Consumes: `@tenon/core`: `Model`, `Board`, `Joint`, `buildStarterPieces`, `validateOps`, `applyOps`, `worldAABB`, `Vec3`.
- Produces:
  ```ts
  // inches.ts
  export function frac(x: number): { whole: string; num: number; den: number; s: string }
  export function inT(x: number): string                      // frac(x).s + '″'
  export function parseIn(s: string): number                  // NaN when refused
  export function parseNum(s: string): number                 // NaN when refused
  export function r32(x: number): number
  export function up16(x: number): number
  // door.ts
  export type RailWhich = 'top' | 'bottom' | 'mid'
  export type JointKind = 'mt' | 'twin' | 'stub' | 'loose' | 'butt'
  export type PartRole = 'stile' | 'rail' | 'panel' | 'slab' | 'other'
  export interface DoorPart {
    id: string; name: string; role: PartRole
    which: RailWhich | 'left' | 'right' | null
    copyOf: string | null; mirrorOf: string | null   // generated source / mirror source
    source: string                                   // id an edit of this part goes to
    box: { min: Vec3; max: Vec3 }; board: Board
  }
  export interface DoorRail {
    which: RailWhich; ids: string[]                  // source first, then copies in index order
    joints: { left: string; right: string }          // the source rail's two joint ids
    kind: JointKind; through: boolean; haunchLen: number | null
  }
  export interface Door {
    kind: 'frame' | 'slab'; name: string; size: [number, number, number]
    nums: Record<string, number>; species: string
    stileL: string | null; stileR: string | null; rails: DoorRail[]   // top, bottom, mid order; mid only when present
    panels: string[]; panelSource: string | null; slab: string | null
    parts: DoorPart[]; partById: Record<string, DoorPart>
  }
  export function readDoor(model: Model): Door | null
  export function railOf(door: Door, which: RailWhich): DoorRail | null
  // fixtures.ts (tests only)
  export function starter(name: 'Three-panel door' | 'Shaker cabinet door' | 'Slab door',
    opts?: { name?: string; fromLibraryId?: string }): Model   // evaluated; piece.from set when fromLibraryId given
  export function change(model: Model, ops: unknown[]): Model  // validateOps → throw on refusal → applyOps(v.ops).model
  export function refused(model: Model, ops: unknown[]): ValidationResult
  ```

- [ ] **Step 1: Write the failing tests.**
  - `inches.test.ts`:
    - every example in D§2.1 (accepted and refused) and D§6;
    - `run.cjs #42–43`;
    - `parseNum('1.5') === 1.5`, `parseNum('1 1/2')` is NaN.
  - `door.test.ts`:
    - **Three-panel door:**
      - `kind 'frame'`, `stileL 'brd_stile_l'`, `stileR 'brd_stile_r'`;
      - `rails.map(r => [r.which, r.kind])` = `[['top','mt'],['bottom','twin'],['mid','mt']]`;
      - the mid rail's `ids` = `['brd_rail_mid','brd_rail_mid__1']`;
      - `panels` = `['brd_panel','brd_panel__1','brd_panel__2']`;
      - `partById['brd_rail_mid__1']` has `copyOf 'brd_rail_mid'`, `source 'brd_rail_mid'`, `name 'Middle rail 2'`;
      - `partById['brd_stile_r']` has `mirrorOf 'brd_stile_l'` and `which 'right'`;
      - `nums.stile_w === 5`, `size` = `[42, 80, 1.75]`.
    - **Shaker cabinet door:** every rail `'stub'`; no mid rail.
    - **Slab door:** `kind 'slab'`, `slab 'brd_slab'`, no rails.
    - **After the remove-middle-rail batch** (Task 2 builds it; here, inline the golden batch from `core/src/rules/__tests__/door.golden.test.ts:71-86`): no mid rail, one panel.
    - **Joint params:**
      - `{loose:true}` on both top joints → top kind `'loose'`;
      - `through:true` → `through` true;
      - `haunch_len 1.25` → `haunchLen 1.25`.
    - **`null` for:**
      - `makeEmptyModel`;
      - a v1 model with one free board;
      - the three-panel door with every board turned `rot [90,0,0]` by hand (build it with `set_placement null` first).
- [ ] **Step 2: Run, expect FAIL** (modules missing). `cd packages/web && corepack pnpm@9.15.9 exec vitest run src/designer/__tests__/inches.test.ts src/designer/__tests__/door.test.ts`
- [ ] **Step 3: Implement `inches.ts`** by porting `M:789-830` (`r32`, `up16`, `frac`, `inT`, `parseIn`, `parseNum`) to typed functions.
- [ ] **Step 4: Implement `readDoor`.** The recognition rules:
  - **The piece:** it must be set (`model.piece` non-null).
  - **Slab:** exactly one non-generated board. It is `kind 'panel'` without `panel_fit`, and its placement is `axes` with all three axes `span` from piece `min` to piece `max`.
  - **Stiles:**
    - `stileL` = the board whose placement is `axes` with `x` an `at` rule anchored to `{of:'piece', at:'min'}` and its length along world y (`localAxisAlong(board, 1) === 0`);
    - `stileR` = a board whose placement is `{kind:'mirror', of: stileL, axis:'x'}`.
  - **Rails:** boards whose `x` is a `span` between the two stiles' inner faces.
    - `top`: its `y` is `at`, `mine:'max'`, to the piece max.
    - `bottom`: its `y` is `at`, `mine:'min'`, to the piece min.
    - `mid`: its `y` is a `repeat`.
    - Copies (`generated.from`) follow their source.
  - **Panels:** boards with `fills` placement, plus their copies.
  - **Joint kind** comes from the rail's joint with stileL (`a`) and the rail (`b`):
    - `type 'butt'` → `'butt'`;
    - for `mortise_tenon`: `loose` → `'loose'`, `stub` → `'stub'`, `twin` → `'twin'`, else `'mt'`.
  - **Species:** `stileL`'s species, or the slab's.
  - **Not a door:** anything that doesn't match (or a rail with no joint to either stile) returns `null`.
  - **Every part:** `box` = `worldAABB(board)`, and `source` is `copyOf ?? mirrorOf ?? id`.
- [ ] **Step 5: Run the two test files, expect PASS.**
- [ ] **Step 6: Commit** `feat(web): read a model as a door; inch formatting and parsing`.

---

### Task 2: Op builders for every door edit, and fixes for refusals

**Files:**
- Create: `packages/web/src/designer/model/doorOps.ts`, `packages/web/src/designer/model/fixes.ts`
- Test: `packages/web/src/designer/__tests__/doorOps.test.ts`, `packages/web/src/designer/__tests__/fixes.test.ts`

**Interfaces:**
- Consumes: Task 1 (`Door`, `readDoor`, `railOf`, fixtures); `@tenon/core` `Op`, `RuleError`, `jointLayout`, `make*Id`.
- Produces (all pure; every create op carries an explicit id):
  ```ts
  export type SizeKey = 'size.0' | 'size.1' | 'size.2'      // piece width, height, thickness
  export function numberOps(model: Model, key: string | SizeKey, value: number): Op[]   // set_piece_size or set_number
  export function jointKindOps(model: Model, door: Door, which: RailWhich, kind: JointKind): Op[]
  export function throughOps(model: Model, door: Door, on: boolean): Op[]
  export function haunchOps(door: Door, which: 'top' | 'bottom', len: number | null): Op[]
  export function haunchRefusal(model: Model, door: Door, which: 'top' | 'bottom', v: number): string | null
  export function haunchDefault(model: Model, door: Door, which: 'top' | 'bottom'): number   // U/4, read from jointLayout
  export function speciesOps(model: Model, species: string): Op[]
  export function panelOps(model: Model, door: Door,
    patch: { sawn?: 'flat' | 'quarter'; cut_at?: 'dry' | 'mid' | 'humid'; grain?: 'across' | 'updown'; strips?: number }): Op[]
  export function shapeNoteOps(door: Door, partId: string, note: string | null): Op[]
  export function removeMiddleRailOps(model: Model, door: Door): Op[]
  export function addMiddleRailOps(model: Model, door: Door): Op[]
  export function stepMiddleRailsOps(model: Model, door: Door, dir: -1 | 1): Op[]
  // fixes.ts
  export interface Fix { label: string; ops: Op[] }
  export function fixFor(e: RuleError, model: Model, door: Door | null): Fix | null
  ```

- [ ] **Step 1: Write the failing tests.** Each builds ops on a fixture, then runs `change()` (so `validateOps` must accept the batch) and asserts the engine's result.
  - **`jointKindOps` on the three-panel top rail:**
    - `'stub'` → top rail `dims.l` 33;
    - `'loose'` → 32, and the cut list gains a loose-tenon row with finished `{l: 5.9375, w: 3.375, t: 0.5}`;
    - `'butt'` → 32, both top joints `type 'butt'`;
    - `'mt'` from butt → 38 again, with the joints' links back to `tenon_len` / `tenon_t` and `haunch 'square'`;
    - `'twin'` → `params.twin` true.
  - **On the Shaker** (no tenon numbers), `'mt'` adds `tenon_len` = floor to 1/16 of 0.6 × stile width (1 5/16) and `tenon_t` = round to 1/16 of thickness ÷ 3 (1/4), labelled "Tenon length" / "Tenon thickness" in group "Joints", then links them.
  - **`throughOps(true)`:** top rail 42, every tenon or double joint `through: true`; `false` → 38.
  - **`haunchOps('top', 1.25)`:** `jointLayout` haunch band starts 78.75 (`run.cjs #25`); `null` → band back to 78.875.
  - **`haunchRefusal`:**
    - `0.1` → "A haunch under 1/8″ won’t fill the groove. For no haunch, pick a stub tenon or a loose tenon.";
    - bottom `9` → "A 9″ haunch leaves only 1/2″ for the two tenons and the stub between them. Keep the haunch 8 3/8″ or less.";
    - `1.25` on top → `null`.
  - **`speciesOps('spc_black_cherry')`:** every non-generated, non-mirror board changes species; the right stile follows its mirror.
  - **`panelOps`:**
    - `{cut_at:'humid'}` → panel blank width 19 11/32 (`fitPanel` on the evaluated panel, white oak 10.5/5.6, swing 4);
    - `{grain:'updown'}` → the source panel's `transform.rot` is `[0,0,90]`, sent without dims;
    - `{strips: 1}` → `glue_up null`; `{strips: 5}` → `glue_up.strips 5`;
    - `{sawn:'quarter'}` → movement 3/16.
  - **`shapeNoteOps`:** on `'brd_panel__1'` it writes `shape_note` on `brd_panel`; on `'brd_stile_r'` it writes on `brd_stile_l` (a mirror's note follows its source, part A ruling); `null` clears it.
  - **`removeMiddleRailOps`:** same op kinds in the same order as the golden `REMOVE_MIDDLE_RAIL` batch. Result: no middle rail, one panel 32 × 65. `invertOps` of it, applied, restores the three-panel door's boards.
  - **`addMiddleRailOps`** on that result:
    - one middle rail (`mid_rails` 1), joints copying the top rail's kind with `haunch 'none'`, two panels;
    - the new rail links `dims.w`→`mid_rail_w` and `place.y.count`→`mid_rails`.
  - **`stepMiddleRailsOps`:** `-1` at 2 → `set_number mid_rails 1`; `-1` at 1 → the remove batch; `+1` → 3.
  - **`fixFor`:**
    - `RULE_TENON_TOO_LONG` from `set_number tenon_len 5` → `{label: 'Make it a through tenon', ops: throughOps(...true)}`;
    - the same code on a loose rail → `null`;
    - `RULE_BAD_COUNT` from `mid_rails 0` → `{label: 'Remove the middle rail'}`, whose ops leave one panel;
    - `RULE_SPAN_TOO_SHORT` → `null`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** How each builder works:
  - **`jointKindOps`** changes both joints of the rail's source (copies follow).
    - Between `mortise_tenon` kinds it sends one `update_joint` per joint. It sets `twin`, `stub` and `loose` to the chosen kind and `haunch` (`'square'` for top/bottom on mt/twin, `'none'` otherwise).
    - It never touches the linked `depth` / `thickness`.
    - To or from `butt`, it sends `remove_joint` + `add_joint` with fresh `makeJointId()` ids and, for `mortise_tenon`, `links {'params.depth':'tenon_len','params.thickness':'tenon_t'}` when those numbers exist.
  - **`throughOps`** patches only joints whose kind is mt or twin.
  - **`haunchOps`** sends `update_joint {haunch_len}` on both joints of that rail, or `haunch_len: null` to reset.
  - **`haunchRefusal`** follows D§3.5. U comes from `jointLayout` (rail width less the far shoulder). The room is 1/2″, or 1 1/8″ for double tenons.
  - **`panelOps`:** grain turns the source panel with `update_board {transform:{pos, rot}}` alone, never with dims (build-notes Task 7 minor). Cut-at and sawn patch `panel_fit` / `sawn` on the source panel, sending `panel_fit` whole with its linked values unchanged.
  - **`removeMiddleRailOps`** builds the golden batch with a fresh opening id.
  - **`addMiddleRailOps`** reverses it, all in one batch:
    - `add_board` the rail: name "Middle rail", species and thickness from the top rail, y `repeat` between the bottom rail's max and the top rail's min, x span between the stiles, z span the piece, grooves top and bottom linked to `groove_d` / `groove_w`;
    - `add_joint` × 2;
    - `add_opening` `repeat_gaps`;
    - `set_placement` of the panel;
    - `remove_opening` of the rect;
    - `set_number mid_rails 1`.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): door edit op builders and refusal fixes`.

---

### Task 3: The store validates first, keeps refusals, posts in order and remembers history per piece

**Files:**
- Modify: `packages/web/src/lib/modelStore.ts`, `packages/web/src/lib/jobsApi.ts`
- Create: `packages/web/src/lib/libraryApi.ts`
- Test: `packages/web/src/lib/modelStore.test.ts`, `packages/web/src/lib/libraryApi.test.ts`

**Interfaces:**
- Consumes: `@tenon/core` `validateOps`, `RuleError`, `OpResult`; `clientOps.invertOps`, `applyOpsLocal`; `modelApi`.
- Produces:
  ```ts
  // modelStore additions
  export interface Refusal { errors: string[]; ruleErrors: RuleError[]; n: number }
  export type CommitKind = 'edit' | 'undo' | 'redo' | 'load' | 'remote'
  refusal: Refusal | null
  commit: { n: number; kind: CommitKind }        // bumped on every model change
  dismissRefusal(): void
  dispatch(ops: Op[]): Promise<boolean>          // unchanged signature
  // libraryApi.ts
  export interface LibrarySummary { id: string; shelf: string; name: string; thumbnail: string | null;
    created_at: string | null; updated_at: string | null; hardware_type?: HardwareType }
  export interface LibraryItem { id: string; shelf: string; name: string; doc: unknown; thumbnail: string | null;
    created_at: string | null; updated_at: string | null }
  export function listLibrary(shelf?: 'doors' | 'cases' | 'drawers' | 'parts' | 'hardware'): Promise<LibrarySummary[]>
  export function getLibraryItem(id: string): Promise<LibraryItem>
  export function saveToLibrary(body: { shelf: string; name: string; model_id: string; replace_id?: string }): Promise<LibraryItem>
  // jobsApi
  createModel(data: { name: string; job_id?: string; from_library_id?: string })
  ```

- [ ] **Step 1: Write the failing tests** in `modelStore.test.ts`. Use `vi.mock('./modelApi.js')` and drive the store with `useModelStore.setState({modelId, model: starter('Three-panel door'), …})`.
  - **A refused batch** (`set_number stile_w 22`):
    - returns false and never calls `applyModelOps`;
    - `model` is unchanged;
    - `refusal.ruleErrors[0].code` is `'RULE_SPAN_TOO_SHORT'`;
    - `undoStack` keeps its earlier entry;
    - `error` holds the joined strings, so the classic designer still shows them.
  - **An accepted batch:**
    - posts `{expected_rev, ops: v.ops}`;
    - pushes one undo entry;
    - bumps `commit` to `{kind:'edit'}`;
    - clears `refusal`.
  - **Five rapid dispatches** while each post resolves after 20 ms:
    - five posts, in order, with `expected_rev` 1, 2, 3, 4, 5;
    - `undoStack.length` 5;
    - the final `model.piece.numbers` value equals the fifth step (Review Focus 3).
  - **A 422 from the server after client validation passed:**
    - the store refetches the model;
    - `refusal` comes from the response's `rule_errors` / `errors`;
    - undo and redo are cleared (Review Focus 5).
  - **A 409:** the store refetches, clears history, and toasts "Model updated externally — undo history cleared" (today's text).
  - **A 404 body `{error:'not found'}`:** no TypeError; `error` is "This piece was deleted."
  - **Undo / redo:** `commit.kind` is `'undo'` / `'redo'`.
  - **An SSE `model_changed` from another writer:** `commit.kind` is `'remote'` (extend the existing `connectEvents` test path, or add one with a fake `EventSource`).
  - **History per piece:**
    - load piece A, make 2 edits, load piece B, load A again (the server rev still equals A's last rev) → A's two undo entries are back;
    - if the rev moved, they are not.
  - **The undo stack keeps at most 80 entries.**
  - `libraryApi.test.ts` mocks `fetch`:
    - each function hits the right method, path and body (see the server map below);
    - a non-2xx response throws with the server's `error` text.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
  - **`dispatch`:**
    - run `validateOps(ops, before)` first;
    - when not ok, set `refusal`, set `error` to the joined strings, and return false;
    - when ok, apply `v.ops` (not the raw ops) through `applyOpsLocal` and queue the post.
  - **Posts** run one at a time through a promise chain kept in the store's closure. Each post carries the `expected_rev` of the model it was applied to.
  - **Responses:**
    - On a 404 body (no `errors` array), set `error: 'This piece was deleted.'` and stop.
    - On a non-ok `OpResult`, keep today's resync, and fill `refusal` from `rule_errors` / `errors`.
  - **History:**
    - keep `histories: Record<modelId, {rev, undo, redo}>`;
    - `load(id)` saves the outgoing model's stacks there and restores the incoming one's when `rev` matches;
    - cap each stack at 80.
  - **`commit`:** bump it on load, edit, undo, redo and remote refresh.
  - **Server endpoints** (all exist; `packages/server/src/routes/library.ts`):
    - `GET /api/library[?shelf=]` → `LibrarySummary[]`;
    - `GET /api/library/:id` → `LibraryItem`;
    - `POST /api/library {shelf, name, model_id, replace_id?}` → 201 or 200 with the item;
    - `POST /api/models {name, job_id?, from_library_id?}` → 201 with the row.
- [ ] **Step 4: Run the new tests, `src/lib/clientOps.test.ts`, then the whole web suite. Expect PASS.**
- [ ] **Step 5: Commit** `feat(web): validate edits on the client, keep refusals, post in order, history per piece; library client`.

---

### Task 4: Why a size follows, and which parts a number moves

**Files:**
- Create: `packages/web/src/designer/model/why.ts`, `packages/web/src/designer/model/affected.ts`
- Test: `packages/web/src/designer/__tests__/why.test.ts`, `packages/web/src/designer/__tests__/affected.test.ts`

**Interfaces:**
- Consumes: Task 1; `@tenon/core` `evaluateRules`, `Explain`, `ExplainTerm`, `FittedPanel`, `alignedExtent`, `localAxisAlong`, `applyOps`, `validateOps`.
- Produces:
  ```ts
  export type Unit = 'in' | 'n' | 'pct'
  export type Tok =
    | { t: 'num'; v: number; label: string; kind: 'yours' | 'follows' | 'const' | 'result'; unit: Unit;
        key?: string /* a number name or SizeKey */; why?: Why | null }
    | { t: 'op'; s: '+' | '−' | '×' | '÷' | '(' | ')' }
  export interface Why { title: string; result: number; unit: Unit; tokens: Tok[] }
  export function whyForAxis(model: Model, explain: Explain, door: Door | null, boardId: string,
    axis: 'x' | 'y' | 'z', title: string): Why | null
  export function railLengthWhy(model: Model, explain: Explain, door: Door, railId: string): Why
  export function haunchWhy(model: Model, door: Door, which: 'top' | 'bottom'): Why
  export function bearingWhy(fitted: FittedPanel, opening: number, shrinkPct: number, swing: number): Why
  export function partsUsing(model: Model, key: string): string[]      // affected.ts
  ```

- [ ] **Step 1: Write the failing tests** against the three-panel door. The expected trees are D§2.5's, with captions as below.
  - **Top rail length** (`railLengthWhy`): result 38; tokens `[32 follows "between the stiles"] + [3 yours "tenon" key tenon_len] + [3 yours "tenon" key tenon_len]`. The 32's `why` has title "Between the stiles" and tokens `[42 yours "door width" key size.0] − [5 yours "stile" key stile_w] − [5 yours "stile" key stile_w]`.
  - **Bottom rail:** captions "double tenons". **Stub** (after `jointKindOps 'stub'`): `[1/2 yours "stub tenon, as deep as the groove" key groove_d]`.
  - **Through:** `[5 follows "through tenon, the stile width"]`, whose why is titled "Through tenon length" with tokens `[5 yours "stile width"]`.
  - **Loose and butt:** each end is `[0 const "loose tenon, square end"]` / `[0 const "butt joint"]`.
  - **The panel's y** (`whyForAxis(... 'brd_panel','y','Opening height')`): result 18.333…; tokens `( [80 "door height"] − [5 "top rail"] − [10 "bottom rail"] − [10 follows "2 middle rails"] ) ÷ [3 follows "panels"]`.
    - The 10 drills to "Middle rails together" `[2 yours "middle rails"] × [5 yours "middle rail width"]`.
    - The 3 drills to "Panels" `[2 yours "middle rails"] + [1 const]`.
    - After the remove batch: `[80] − [5] − [10]` = 65, no division.
  - **The panel's x** titled "Opening width": `[42] − [5] − [5]`.
  - **Stile length:** `[80 yours "door height"]`. **Stile thickness:** `[1 3/4 yours "door thickness"]`.
  - **`haunchWhy('top')`:** `1 1/8 = ( [5 yours "top rail width"] − [1/2 yours "groove depth"] ) ÷ [4 const]`.
  - **`bearingWhy`:** `11/32 = [1/2 yours "groove depth"] − [5/16 follows "movement"] ÷ [2 const]`. The movement drills to "Movement, rounded up to 1/16″": `[18 11/32 follows "across the grain"] × [10.5% const "shrinkage"] ÷ [30 const] × [4% const "swing"]`, and the "across the grain" token has no `why`.
  - **Exact sums:** for every `+`/`−`-only tree above, the sum of the terms, each rounded with `r32`, equals the result rounded with `r32`.
  - **Generic** (a v1 model with a free board): `whyForAxis` → `null`. For a placed board that `readDoor` doesn't know, the tokens are the explain terms. Anchors appear as follows tokens captioned "{board name} {edge word}", where the edge word for min/max is left/right edge (x), bottom/top edge (y) and back/front face (z).
  - **`affected.test.ts`:**
    - `'size.0'` → contains the rails, panels and right stile, not the left stile;
    - `'stile_w'` → stiles, rails, panels;
    - `'mid_rails'` → middle rails and panels;
    - `'tenon_t'` → stiles and every rail with a tenon joint (via joint links);
    - `'groove_d'` → stiles, rails, panels.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
  - **`edgeExpr(anchor, axis)`** writes an anchor's coordinate as signed tokens:
    - piece `min` → nothing;
    - piece `max` → `+ size` (yours, "door width / height / thickness");
    - a board's edge, by that board's explain rule on the axis:
      - `at`: the mine edge = edgeExpr(its anchor) + its offset term; the other edge adds or subtracts its size along the axis (yours, captioned with the part's role word "stile", "top rail" or "bottom rail", when that dim is linked to a number; follows otherwise);
      - `mirror`: `+ piece size − edgeExpr(source, opposite edge)`;
      - anything else is not decomposed: one follows token for the coordinate.
  - A span's clear distance = edgeExpr(to) − edgeExpr(from), with zero terms dropped.
  - Gap terms from a repeat become the "N middle rails" and "panels" tokens.
  - Engagement terms take their captions from the rail's joint kind (D§2.5).
  - **`partsUsing`:**
    - nudge the number (or piece size) by 1/16 through `validateOps` + `applyOps` and collect every board whose `worldAABB` moved by more than 1e-9 (copies included);
    - add boards whose own links name the number;
    - add both boards of every joint whose links name it;
    - memoise per `model` object.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): why trees from explain; parts a number moves`.

---

### Task 5: The cut list as the screen shows it, the story stick, what changed, and joint facts

**Files:**
- Create: `packages/web/src/designer/model/cutView.ts`, `storyStick.ts`, `changes.ts`, `jointFacts.ts` (all in `designer/model/`)
- Test: one test file each in `designer/__tests__/`

**Interfaces:**
- Consumes: Tasks 1, 4; `@tenon/core` `generateCutlist`, `CutlistResult`, `fitPanel`, `jointLayout`, `MTLayoutSummary`; web `buildCutlistOpts`.
- Produces:
  ```ts
  export interface CutRowView { key: string; name: string; partId: string; qty: number;
    l: number; w: number; t: number; notes: string[]; warn: string | null; boardIds: string[] }
  export interface CutView { sub: string; rows: CutRowView[]; bfLine: string; swingLine: string }
  export function cutView(model: Model, door: Door | null, cut: CutlistResult,
    species: Record<string, CutlistSpecies>, swing: number): CutView
  export interface StickRow { name: string; edges: [number, number]; mortises: [number, number][] }
  export function storyStick(model: Model, door: Door): { note: string; rows: StickRow[] }
  export function describeChanges(oldRows: CutRowView[], newRows: CutRowView[]): string[]
  export interface Fact { k: string; v: string; bad?: boolean }
  export function jointFacts(model: Model, door: Door, which: RailWhich,
    species: Record<string, CutlistSpecies>, swing: number): Fact[]
  ```

- [ ] **Step 1: Write the failing tests** (three-panel door unless noted; copy from D§5, D§3.8).
  - **`cutView`:**
    - row keys in order `stiles, railTop, railBottom, mids, panels`;
    - names "Stiles", "Top rail", "Bottom rail", "Middle rails", "Panels";
    - sizes from the engine: stiles 2 × 80 × 5 × 1 3/4, rails 38, mids qty 2, panels qty 3, l 32 7/8, w 19 1/32, t 1/2 — this is the fitted blank, not a per-strip width. Ruling: the screen shows the whole blank and says "Glued from 4 strips"; the per-strip width stays in the printed cut list.
    - the top rail notes are exactly `["32″ between shoulders", "Tenon 3 3/8″ wide, 3″ long, 1/2″ thick; haunch 1 1/8″ wide, 1/2″ long, at each end", "Groove 1/2″ wide, 1/2″ deep along the bottom edge"]`;
    - the bottom rail's end note is "Two tenons each 2 3/8″ wide, 3″ long, 1/2″ thick; haunch 2 3/8″ wide; 2 3/8″ stub between, 1/2″ long, at each end";
    - the stile notes;
    - the panel notes include "Pin each panel at mid-height through each stile, so it stays centred and keeps 11/32″ in every groove" and "Sized for stock cut dry, as in a heated shop in winter; allows 5/16″ for movement, flat-sawn";
    - `groove_d 0.375` → panels `warn` "At its driest it sits 7/32″ into each groove; it needs at least 1/4″. Try quartersawn stock, a deeper groove or narrower panels." (`run.cjs #38`). This is the digest's sentence from `fitPanel`'s bearing, in place of the engine's `PANEL_SHALLOW_IN_GROOVE` text (Global Constraints ruling); the row shows it exactly when the engine raises that warning for one of the row's boards;
    - `groove_d 0.375` with `sawn 'quarter'` → no warn (`run.cjs #39`);
    - a loose top rail → a row `loose-top` named "Loose tenons for the top rail", qty 2, l 5 15/16, w 3 3/8;
    - `sub` = "White oak. Frame from 1 3/4″ stock, panels 1/2″ thick.";
    - `bfLine` = "About {net bf, 1 decimal} board feet of white oak, before waste." with the engine's `materials` net board feet;
    - `swingLine` = "Panels allow for a 4% seasonal swing in the wood's moisture. Change it in Settings.";
    - slab: one row "Door" with the note "Glued from 3 strips";
    - a non-door model: engine rows in engine order, named after their first board, with the engine's notes verbatim.
  - **`storyStick`:** the four rows in D§5 exactly (Bottom rail `0 to 10`, mortises `[2 3/8, 4 3/4]`, `[7 1/8, 9 1/2]` … Top rail `75 to 80`, `[75 1/2, 78 7/8]`), and the note text. All stubs → mortises empty, so the screen shows "None".
  - **`describeChanges`:** every example in D§2.13, plus `run.cjs #191`.
  - **`jointFacts`:**
    - top: `run.cjs #189` ("3 3/8″ wide, 3″ long, 1/2″ thick"; Haunch "1 1/8″ wide"; End of the stile "1 1/8″"; "If it isn’t pinned" bad);
    - `tenon_t 0.375`: `run.cjs #190` ("Tenon thickness" bad and "Haunch and groove" bad);
    - stub, loose and butt variants per D§3.8.
    - Fix of mockup gap 6: on a top rail with double tenons, "End of the stile" measures from the highest tenon band, not the lowest.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
  - **`cutView`** maps each engine row to a role through its first board (`door.partById`). The loose-tenon rows are the ones whose notes start with "loose tenon:". It orders by the D§5 key order and writes notes with the D§5 templates.
  - Numbers come from `jointLayout` (bands, `tenonThk`, depth), `fitPanel` (movement, bearing, rabbet) and the rows' finished sizes.
  - **Port sources:**
    - `describeChanges` from `M:1376-1393`;
    - `jointFacts` from `M:1250-1286`;
    - `stileLayout` from `M:938-946`;
    - the note templates from `endNote` / `railRowsInfo` / `cutRows` (`M:911-984`).
  - In each port, replace the mockup's `tenonSpec` with `jointLayout(stileL board, rail board, joint params)` and its `panelInfo` with `fitPanel`.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): screen cut list, story stick, change list and joint facts from the engine`.

---

### Task 6: Drawing the whole door

**Files:**
- Create: `packages/web/src/designer/drawing/projection.ts`, `doorScene.ts`, `genericScene.ts`
- Test: `packages/web/src/designer/__tests__/projection.test.ts`, `doorScene.test.ts`

**Interfaces:**
- Consumes: Task 1 (`Door`); `@tenon/core` `jointLayout`, `hardwareBox`, `worldOBB`; web `speciesColor`.
- Produces:
  ```ts
  export interface Cam { r: Vec3; u: Vec3; v: Vec3 }
  export function cam(yaw: number, pitch: number): Cam
  export interface Face { pts: Vec3[]; n: Vec3; part: string; axis: 0 | 1 | 2; sign: 1 | -1 }
  export interface Shape { id: string; kind: 'part' | 'hw' | 'tenon' | 'loose' | 'cut' | 'gap'; faces: Face[];
    rgb: [number, number, number]; stroke: string; strokeW: number; hatch?: { ang: number; gap: number } }
  export interface Projected { s: number; ox: number; oy: number }
  export function project(p: Vec3, c: Cam, pr: Projected): [number, number]
  export function boxFaces(min: Vec3, max: Vec3, part: string): Face[]
  export function prismFaces(c: Vec3, axis: 0 | 1 | 2, r: number, h: number, n: number, part: string): Face[]
  export function sortShapes(shapes: Shape[], c: Cam): Shape[]
  export function fitView(shapes: Shape[], c: Cam, stage: { w: number; h: number },
    pad: { top: number; side: number; bottom: number }, prev?: number): Projected
  export function shade(rgb: [number, number, number], lum: number): string
  export interface DoorDrawOpts { apart: boolean; pick: { part?: string; hw?: string } | null;
    hoverPart: string | null; lit: Set<string>; dropFace: { part: string; axis: number; sign: number } | null }
  export interface DoorDrawing { shapes: Shape[]; hidden: [Vec3, Vec3][]; decals: Shape[]; badges: { part: string; at: Vec3; text: string }[] }
  export function drawDoor(model: Model, door: Door, o: DoorDrawOpts): DoorDrawing
  export function drawGeneric(model: Model, o: DoorDrawOpts): DoorDrawing
  ```

- [ ] **Step 1: Write the failing tests.**
  - **`projection.test.ts`:**
    - `cam(0,0)` → `r [1,0,0]`, `u [0,1,0]`, `v [0,0,1]`;
    - `boxFaces` gives 6 faces with outward normals;
    - `sortShapes` puts a box in front after a box behind it (Corner view);
    - `fitView` on the three-panel door at 772 × 756, Corner `(30, 14)`, gives a scale with every corner inside the padded stage (D§2.6);
    - `prev` is kept unless the scene stops fitting or could grow more than 1.8×.
  - **`doorScene.test.ts`** (three-panel door unless noted):
    - Corner view: more than 20 visible faces;
    - `apart` (`run.cjs #76`): more than 40;
    - Front, Side, Top views of the slab door: 2, 1 and 3 faces (`run.cjs #83–86`);
    - every face is tagged with its part id, axis and sign;
    - picking the top rail without apart gives hidden segments for its tenons (more than 0; the mockup draws 12, `run.cjs #49`), and the loose variant draws the loose tenons;
    - apart: stiles move ±5.5 on x, panels +4.25 on z (D§2.7), rails stay, and tenon shapes stick out of the rail ends with the band widths from `jointLayout`;
    - a part with a `shape_note` gives a badge at the centre of its front face, copies take their source's note, and the text is "Shaped later: {note}";
    - hardware from `model.hardware` draws at `hardwareBox` (flush pull → 20-sided prism);
    - `drawGeneric` on a v1 model with one rotated free board gives one shape with 6 faces at its `worldOBB` corners (Review Focus 1).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
  - **Port sources:**
    - `cam`, `dot`, `boxFaces`, `prismFaces` from `M:1017-1053`;
    - `shade`, `mix`, `corners`, `orderPair`, `sortShapes` from `M:1320-1363`;
    - the fit rule from D§2.6;
    - the door branch of the scene block from `M:1643-1757` (whole door, not `inJoint`).
  - **Inputs:** boxes come from `door.parts[].box`. Tenon boxes come from `jointLayout` bands (port `tenonBoxes` / `bandZ`, `M:1075-1093`, with bands in place of `tenonSpec`).
  - **Wood colours:** `speciesColor(species)` for the frame; the panel colour is that × 0.96.
  - **Styling** follows D§7.3: outline widths, lilac pick `[204,192,247]`, lit `#6A50DA`, groove decals, strip glue lines.
  - **Hidden edges** are line segments; the Stage draws them `#56606B`, 1.4px, dash "5 4".
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): orthographic door drawing ported from the approved mockup`.

---

### Task 7: The joint close-up's solids

**Files:**
- Create: `packages/web/src/designer/drawing/jointScene.ts`
- Test: `packages/web/src/designer/__tests__/jointScene.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 6; `@tenon/core` `jointLayout`, `fitPanel`.
- Produces:
  ```ts
  export type JointMode = 'apart' | 'together' | 'cut'
  export interface Block { piece: 'stile' | 'rail' | 'panel' | 'loose' | 'gap'; min: Vec3; max: Vec3; tag?: 'tenon' }
  export interface JointScene { blocks: Block[]; shapes: Shape[]; dashed: [Vec3, Vec3][];
    meta: { sx: number; sIn: number; rx0: number; bearing: number; short: boolean; horiz: boolean } }
  export function jointScene(model: Model, door: Door, which: RailWhich, mode: JointMode,
    species: Record<string, CutlistSpecies>, swing: number): JointScene
  export function hatchPath(poly: [number, number][], ang: number, gap: number): string
  ```

- [ ] **Step 1: Write the failing tests**, porting `run.cjs #89–188` (D§9.5).
  - **For each variant, every rail and every mode:**
    - no two blocks overlap;
    - the pieces include stile, rail and panel;
    - more than 20 faces;
    - in `cut` mode every block has `max.z ≤ T/2`.
  - **The variants are built with Task 2's op builders:**
    1. three-panel;
    2. a 3/8 groove;
    3. all stub;
    4. butt top/bottom with twin middle and a 1/4 panel;
    5. all loose;
    6. through;
    7. a 3/4 rabbeted panel;
    8. a 5/8 tenon in a 1/2 groove with haunch top 1.5;
    9. Shaker;
    10. Shaker with a 1/4 groove.
  - **Pinned values:**
    - three-panel top, apart → `meta.sx === -4`;
    - the stile's outer face edges total `2·(sy1 − sy0) + 2T` (no seams);
    - top, cut → no rail edge at x = stile_w between 75.5 and 78.875;
    - through, together → a rail block tagged `tenon` with `min.x === 0`;
    - loose top, apart → one loose block at x 2…8, `sIn 1`, `rx0 9`, and two mortise boxes;
    - `hatchPath` on a 40 × 40 square at π/4 with a 6px gap gives at least 8 `M` commands.
  - **Short bearing:** the default door with `groove_d 0.375` → `meta.short` true, and a `gap` block fills the empty groove.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** by porting `M:1094-1245` (`uniqSorted`, `grid`, `inR`, `gridPiece`, `jointScene`, `hatchPath`) and the close-up part of `M:1643-1757`.
  - Replace the mockup's own inputs with the engine's:
    - band positions and lengths from `jointLayout(stileL, rail, params)`;
    - groove depth and width from the stile's `edge_grooves[0]`;
    - stile and rail widths from the boxes;
    - the panel's driest size, bearing and rabbet from `fitPanel` on the source panel;
    - the loose depth from the joint's `depth`.
  - Geometry rules are in D§3.3.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): joint close-up solids with real holes and section hatching`.

---

### Task 8: Dimension labels and where they go

**Files:**
- Create: `packages/web/src/designer/drawing/dims.ts`
- Test: `packages/web/src/designer/__tests__/dims.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 4, 6, 7.
- Produces:
  ```ts
  export type LabelKind = 'yours' | 'follows' | 'short'
  export interface Dim { id: string; a: Vec3; b: Vec3; off: Vec3; level: number; kind: LabelKind; value: number;
    title: string; key?: string /* number name, SizeKey, 'haunch:top'… */; editHw?: { id: string; axis: 'u' | 'v' };
    why?: Why | null; stepper?: string /* stepper name, close-up only */; under?: boolean }
  export type PickState = { part?: string; hw?: string } | null
  export function doorDims(model: Model, door: Door | null, explain: Explain, pick: PickState): Dim[]
  export function jointDims(model: Model, door: Door, which: RailWhich, mode: JointMode, scene: JointScene,
    species: Record<string, CutlistSpecies>, swing: number): Dim[]
  export interface PlacedLabel { dim: Dim; x: number; y: number; w: number; h: number; leader: [number, number, number, number] | null }
  export function placeLabels(dims: Dim[], shapes: Shape[], c: Cam, pr: Projected, stage: { w: number; h: number }): PlacedLabel[]
  ```

- [ ] **Step 1: Write the failing tests.**
  - **Nothing picked:** 3 labels, Width, Height and Thickness, all `yours`, keys `size.0`, `size.1`, `size.2` (`run.cjs #45`).
  - **Top rail picked:** 5 labels with values `[3, 3, 32, 38, 5]` (`run.cjs #49`). The 32 and 38 are `follows`, with the Task 4 whys. The 3s are `yours`, key `tenon_len`, title "Tenon length".
  - **Variants:**
    - stub → `yours`, key `groove_d`, title "Stub tenon length (the groove depth)";
    - through → `follows`, title "Through tenon length";
    - loose → no end labels.
  - **Stile:** "Stile length" follows, Stile width yours, "Stile thickness" follows.
  - **Panel:** "Opening width" and "Opening height" follow, Panel thickness is yours.
  - **Hardware** (flush pull at u 1.5 / v 36 on the left stile front): two `yours` labels titled "From the left edge of the door" and "From the bottom of the door", with `editHw` axes `u` and `v`.
  - **A free board in a non-door model:** l, w and t labels are `yours` when not linked, and edit through `update_board` dims.
  - **`jointDims`, top rail, apart** (`run.cjs #196–200`):
    - steppers exactly for `groove_d`, `groove_w`, `haunch:top`, `panel_t`, `tenon_len`, `tenon_t`;
    - the `tenon_len` stepper is named "Tenon length, all rails";
    - the haunch is `follows` at 1 1/8;
    - the `stile_w` chip has no stepper;
    - the bearing is `follows` at 11/32;
    - `cut` mode drops `groove_w`, `panel_t` and `tenon_t` (`run.cjs #217`);
    - `groove_d 0.375` → bearing `short` at 7/32 with `under` false (`run.cjs #210`).
  - **`placeLabels`** at 772 × 756 for the close-up (`run.cjs #201–202`): every label inside the stage (y − h/2 ≥ 56), no two overlapping, and moved labels get a leader.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** by porting the dimensions block `M:1758-1892` and the placement block `M:1893-1935`.
  - Label size estimates follow D§3.4 (the measured DOM sizes are not available in jsdom, so keep the estimates).
  - Values and kinds come from the engine: a dimension is `yours` when the size is linked to a number or is the piece size, and `follows` otherwise, with its `why` from Task 4.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): dimension labels and label placement for the door and the close-up`.

---

### Task 9: The screen's shell, top bar, routes and test harness

**Files:**
- Create:
  - `packages/web/src/designer/screenStore.ts`
  - `packages/web/src/designer/designer.css`
  - `packages/web/src/designer/ui/DesignerScreen.tsx`, `TopBar.tsx`, `Toast.tsx`, `useCommit.ts`, `useDesignerData.ts`
  - `packages/web/src/designer/__tests__/harness.tsx`
  - `packages/web/src/ui/ModelMenu.tsx`
  - `packages/web/src/test/setup.ts`
- Modify: `packages/web/src/pages/DesignerPage.tsx`, `packages/web/src/router.tsx`, `packages/web/src/ui/DesignerShell.tsx` (import the lifted `ModelMenu`), `packages/web/vitest.config.ts`, `packages/web/package.json`
- Test: `packages/web/src/designer/__tests__/shell.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–5; `useModelStore`, `useAppCtx`, `useSpecies`, `buildCutlistOpts`, `getJob`, `libraryApi`.
- Produces:
  ```ts
  // screenStore.ts (zustand)
  export interface ScreenState {
    pick: { part: string } | { hw: string } | null
    hoverNum: string | null; hoverPart: string | null; hoverRow: string | null
    editing: { key: string; src: 'col' | 'draw'; lid?: string } | { hw: string; axis: 'u' | 'v' } | null
    why: { x: number; y: number; stack: Why[] } | null
    localRefusal: { msg: string; key: string | null } | null
    refusalKey: string | null                 // the row a store refusal belongs to
    view: { yaw: number; pitch: number }; apart: boolean
    joint: { which: RailWhich; yaw: number; pitch: number } | null; jointMode: JointMode
    armed: string | null; shelfOpen: boolean; saveOpen: boolean; noteEdit: boolean
    toast: { msg: string; n: number } | null
    flash: { keys: string[]; n: number } | null; changed: { items: string[]; n: number } | null
    set(p: Partial<ScreenState>): void; reset(): void   // reset = on piece change
    showToast(msg: string): void
  }
  // useDesignerData.ts
  export interface DesignerData { model: Model | null; result: RuleResult | null; door: Door | null;
    cut: CutlistResult | null; cutRows: CutView | null; species: Record<string, CutlistSpecies>; swing: number }
  export function useDesignerData(): DesignerData
  // useCommit.ts
  export function useCommit(): (ops: Op[], opts?: { key?: string; toast?: string }) => Promise<boolean>
  // harness.tsx (tests)
  export function renderScreen(model: Model, opts?: { job?: { id: string; title: string; models: ModelMeta[] };
    library?: LibrarySummary[] }): { user: UserEvent; api: MockedApis }
  ```

- [ ] **Step 1: Write the failing tests** in `shell.test.tsx` with the harness and the three-panel door named "Pocket door", from the Three-panel door, in job "Front hall".
  - **Regions** (aria labels from D§1): the top bar shows "Tenon", the job "Front hall", and a tabs nav "Doors in this job" with the current piece `aria-current`.
  - **The saved line:** "Saved in the Front hall job" when idle; "Saving…" while a post is pending; "Saved" when the piece is in no job; "Not saved: {error}" after a network error.
  - **Undo / Redo** buttons are disabled with empty stacks.
  - **The menu** (lifted `ModelMenu`) gains "Open in the classic designer", which navigates to `/designer/:id/classic`.
  - **Routes:**
    - `/designer/:id?render=iso` still renders `RenderShell`;
    - `/designer/:id/classic` renders `DesignerShell`.
  - **An empty model:** the stage shows "This piece is empty. Start from a door on the Doors shelf." and a "Doors shelf" button.
  - **`useCommit`** (exercised through a tiny test component):
    - on success it clears `why`, `editing`, `noteEdit`, `localRefusal` and `refusalKey`, sets `changed` / `flash` from `describeChanges` (set width 36 → "Top rail: 32″ long (was 38″)" first), and keeps the pick if the part still exists;
    - on refusal it sets `refusalKey`, closes `editing`, and leaves the model unchanged.
  - **Piece changes:**
    - `commit.kind` `'remote'` with the picked part gone → pick, joint and why cleared, plus a toast "Claude or another window changed this piece." (Review Focus 2);
    - `'undo'` / `'redo'` → pick, why, refusal, editing and the strip cleared, with no flash.
  - **Toast:** shows for 2800 ms; only the latest toast's timer clears it.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
  - **Dependency:** add `@fontsource-variable/instrument-sans` (`corepack pnpm@9.15.9 --filter @tenon/web add @fontsource-variable/instrument-sans`) and import it in `DesignerScreen.tsx`, so the font ships only in the designer chunk. If the package has a width-axis file, import that one (the brand uses `font-stretch: 80%`).
  - **`designer.css`:** port the mockup's stylesheet `M:12-216` under `.dz`, with its colours as custom properties on `.dz` (D§7.2). Each later task ports the classes it needs if they are missing.
  - **`DesignerScreen`** is the grid from D§1:
    - rows 56 / 1fr / 88;
    - columns 264 / 1fr / 404;
    - one column at ≤ 1100px.
    Later tasks fill its slots.
  - **`DesignerPage({classic?})`:** the `?render` query → `RenderShell`; `classic` → `DesignerShell`; otherwise `DesignerScreen`. Add the `classic` route to `router.tsx` with the same `lazy` import.
  - **The top bar's job and tabs:**
    - `jobId` → `getJob(jobId)` gives the title and `models`;
    - tab clicks navigate to `/designer/:otherId`;
    - the screen calls `load(modelId)` and `connectEvents()` the way `DesignerShell` does today.
  - **`useDesignerData`** memoises `evaluateRules(model)`, `readDoor(model)`, `generateCutlist(model, buildCutlistOpts(species, settings))` and `cutView(...)` per model object. `swing` = `settings.seasonal_mc_swing ?? 4`.
  - **`test/setup.ts`** polyfills `ResizeObserver` and `matchMedia`; register it in `vitest.config.ts`.
  - **The harness** mocks `modelApi`, `jobsApi`, `libraryApi`, `speciesApi` and `api.getSettings`.
    - Species: `spc_white_oak` "White Oak" (tan 10.5, rad 5.6) and `spc_black_cherry` "Black Cherry" (tan 7.1, rad 3.7), both solid, `cost_bf 6.5`.
    - Settings: the defaults, with `seasonal_mc_swing` 4. It renders `AppContextProvider` → `MemoryRouter` → the designer routes, and returns `userEvent` plus the mocks.
- [ ] **Step 4: Run** `shell.test.tsx`, then the whole web suite, then typecheck. Expect PASS.
- [ ] **Step 5: Commit** `feat(web): designer screen shell, top bar, routes, commit hook and test harness`.

---

### Task 10: Your numbers, typing them, refusals and the why popover

**Files:**
- Create: `packages/web/src/designer/ui/NumbersColumn.tsx`, `Refusal.tsx`, `WhyPopover.tsx`, `Tokens.tsx`, `Inches.tsx`, `InlineInch.tsx`
- Modify: `DesignerScreen.tsx`, `designer.css`
- Test: `packages/web/src/designer/__tests__/numbers.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–4, 9.
- Produces:
  ```ts
  export function Inches(p: { v: number; mark?: boolean }): JSX.Element          // stacked fraction; mark adds ″
  export function InlineInch(p: { value: number; ariaLabel?: string; labelledBy?: string; count?: boolean;
    small?: boolean; onCommit(v: number): void; onCancel(): void; onParseError(msg: string): void }): JSX.Element
  export function Tokens(p: { why: Why; onYours(key: string): void; onDrill(w: Why): void; inertFollows?: boolean }): JSX.Element
  export function WhyPopover(): JSX.Element | null
  export function Refusal(): JSX.Element | null
  export function NumbersColumn(): JSX.Element
  ```

- [ ] **Step 1: Write the failing tests** (harness; copy from D§1.2, D§2.1, D§2.5, D§2.14, D§2.15).
  - **The column:**
    - groups Size, Frame, Panels, "Joints, the same on every rail" in order, with the lede "Every other size on the door follows from these.";
    - the Width chip has the aria label "Width, 42″. Click to change.";
    - magnifiers exist only on the five joint sizes ("See the tenon length on a joint up close");
    - Middle rails shows −, a count chip and +.
  - **Typing:**
    - type `36` into Width + Enter → `set_piece_size [36,80,1.75]` dispatched; the mids row reads 32;
    - typing the same value just closes the input;
    - Escape cancels without a commit.
  - **Parse errors** show as a refusal with no fix:
    - `5½` → "Tenon reads inches, like 41 1/2, 41-1/2 or 41.5.";
    - a count `1/2` → "Type a whole number, like 2.".
  - **Refusals:**
    - type `22` for Stile width → a refusal showing "**Not changed.**" plus the engine's `RULE_SPAN_TOO_SHORT` message, with an OK button and no fix; the Stile width row has the `bad` class;
    - type `5` for Tenon length → the fix "Make it a through tenon"; clicking it commits through, the top rail becomes 42, and the refusal clears;
    - type `0` for Middle rails → the fix "Remove the middle rail"; clicking it leaves one panel.
  - **Middle rails:**
    - − twice → no refusal, the "None" row with "Add one", and the toast "Removed the middle rail: the door has one panel now. Undo brings it back." (`run.cjs #59`);
    - Undo → 1 middle rail (`#60`);
    - "Add one" → 1 middle rail.
  - **Column visibility (D§1.2):**
    - all butt → "Butt joints add no hidden length." and no tenon rows;
    - through → "Through tenons: they run the full 5″ stile width." in place of Tenon length;
    - stubs → the stub note.
  - **Hover:** hovering the Stile width row sets `hoverNum` to `stile_w` and gives the row `.hot`.
  - **The why popover**, opened by storing a why in `screenStore`:
    - shows the result chip, the tokens with captions, and the footer copy;
    - a follows token pushes, and "Back" pops;
    - a violet token closes the popover and starts editing that number;
    - Escape closes it.
  - **Escape order** with several things open follows D§2.14.
  - **Nonsense** (Review Focus 4): `-3`, `0`, `1000` for Width and an empty string each end in a refusal or parse message. The model's boards are unchanged and no `NaN` appears in the rendered text.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
  - **Typing:** a typed value goes through `numberOps` + `useCommit` with `key` = the number name. Middle rails and "Add one" use `stepMiddleRailsOps` / `addMiddleRailOps`.
  - **The refusal** shows `localRefusal` or the store's `refusal`. Its fix comes from `fixFor(refusal.ruleErrors[0], …)`. "OK" calls `dismissRefusal` and clears `localRefusal`.
  - **Port sources:**
    - markup from `M:241-282` (column), `M:372-396` (why) and the refusal block;
    - logic from `M:1936-1990` (tokens and the numbers column);
    - edit handling from `M:1485-1515`.
  - **Joint sizes:** a joint size typed from the column (or a violet token) while no close-up is open also opens the close-up (`screenStore.joint`) for `whichFor(key)` (`M:1527-1538`). Task 14 draws it, so here assert only the store change.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): your numbers column, typing, refusals with fixes, why popover`.

---

### Task 11: The stage: drawing, turning, picking and sizes on the drawing

**Files:**
- Create: `packages/web/src/designer/ui/Stage.tsx`, `StageBar.tsx`, `StageLabels.tsx`
- Modify: `DesignerScreen.tsx`, `designer.css`
- Test: `packages/web/src/designer/__tests__/stage.test.tsx`

**Interfaces:**
- Consumes: Tasks 4, 6, 8, 9, 10.
- Produces: `Stage()` rendering `<section class="stage" aria-label="The door">` with one `<svg role="img">` and the HTML overlays. Each face `<path>` carries `data-part`, `data-axis` and `data-sign`. `screenStore.view`, `apart`, `pick` and `hoverPart` are driven from it.

- [ ] **Step 1: Write the failing tests** (harness, three-panel door; D§1.3, D§2.3–2.7).
  - **The SVG** has the aria label "Drawing of the pocket door. Drag to turn it; click a part to pick it.", and more than 20 face paths.
  - **The stage bar:** "Corner" is pressed; clicking "Front" sets yaw 0 / pitch 0 and presses Front.
  - **"Pull the parts apart"** toggles `apart`: more than 40 paths, and no undo entry.
  - **Dragging:** pointer down, move 40px right, then up → yaw +18, no pick. Moving down raises the pitch. The pitch is clamped to −12…88.
  - **Picking:**
    - a click (pointer down + up, < 4px) on a `data-part="brd_rail_top"` path → picks the top rail, 5 label chips, two pins "See the top rail joint up close";
    - a click on the background → unpicks.
  - **White labels:** clicking the 38 label opens the why popover titled "Top rail length".
  - **Violet labels:** clicking the 3 (Tenon length) label shows an inline input. Typing `3 1/4` + Enter commits `set_number tenon_len 3.25`, and the top rail label reads 38 1/2.
  - **Hover:** hovering the Width row lights every part `partsUsing('size.0')` returns (their stroke is `#6A50DA`).
  - **Badges:** a `shape_note` on the top rail gives a badge titled "Shaped later: {note}".
  - **Hints:** the default hint is D§1.3's; with a rail picked it is the rail hint.
  - **Generic mode** (Review Focus 1): a v1 model with two free boards draws two shapes. Clicking one picks it and shows l / w / t labels, and typing its length sends `update_board` dims.
  - **A remote change** (Review Focus 2) that removes the picked middle rail copy (`mid_rails` 2 → 1 from the server) clears the pick with no error.
  - **Reduced motion:** with `prefers-reduced-motion`, a commit redraws at once. Otherwise the first frame after a commit draws interpolated boxes (test with fake timers: the top rail's drawn length at t = 160 ms lies strictly between old and new).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
  - **Port sources:** markup `M:283-340` and `M:397-404`; the pointer handlers in the mockup class; the scene and labels from Tasks 6 and 8.
  - **Fit and refit** follow D§2.6, with a `ResizeObserver` on the section.
  - **The commit animation** is 320 ms with ease-out cubic (D§2.13), skipped under reduced motion.
  - **Picking:** pointer events on paths pick; `elementFromPoint` is used only by the tray (Task 15).
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): the stage — drawing, views, orbit, picking and sizes on the drawing`.

---

### Task 12: The card for what's picked

**Files:**
- Create: `packages/web/src/designer/ui/Card.tsx`, `RailCard.tsx`, `PanelCard.tsx`, `NoteEditor.tsx`
- Modify: `DesignerScreen.tsx`, `designer.css`
- Test: `packages/web/src/designer/__tests__/card.test.tsx`

**Interfaces:**
- Consumes: Tasks 2, 4, 5, 9, 10, 11.
- Produces: `Card()` in the side column; it is replaced by `JointCard` (Task 14) when the close-up is open.

- [ ] **Step 1: Write the failing tests** (copy from D§4).
  - **Nothing picked:**
    - title "Pocket door";
    - sub "42″ × 80″ × 1 3/4″, white oak. Started from the Three-panel door on the Doors shelf.";
    - the place line;
    - "Wood" as a `Select` of the solid species. Ruling: a select, because the app has more than two species (the mockup has two buttons). Choosing Black Cherry dispatches `speciesOps('spc_black_cherry')`, and the strip names the panels' new width.
  - **A stile:** sub "White oak, 1 3/4″ thick" and the place copy; the right stile's text is "Mirrors the left stile. Change either one and both change."
  - **A rail:**
    - the "Both ends" joint grid with five buttons labelled and "adds" per D§4.3 ("Adds 3″ at each end");
    - choosing Stub dispatches `jointKindOps(… 'stub')`, the top rail row reads 33, and the strip says "Top rail: 33″ long (was 38″)" (`run.cjs #55–56`), then the close-up opens (`screenStore.joint.which === 'top'`);
    - choosing the current kind only opens the close-up;
    - the middle rail card has "How many" − / chip / +;
    - "See this joint up close" is there.
  - **A panel:**
    - Stock, "Cut when the stock is", "Grain runs" and "Glued from" ± per D§4.4;
    - three equations: Across the grain `18 11/32 + 2 × 1/2 − 5/16 = 19 1/32`, Along the grain `32 + 2 × 1/2 − 1/8 = 32 7/8`, and Movement;
    - the five across-grain numbers satisfy `n0 + n1·n2 − n3 = n4` (`run.cjs #64`);
    - Humid removes the "−" operator, and the cut-at text reads "…cut humid, as in a summer shop.";
    - Quartersawn → movement 3/16;
    - the bearing line reads "At its driest it still sits 11/32″ into each groove. Pin it at mid-height through each stile: unpinned, it could drop and leave 3/16″ in the top groove.";
    - 4 × Undo restores grain, cut-at and sawn (`run.cjs #65–69`).
  - **The slab:** the "Door" title and the strips stepper (1…12, doing nothing at the limits).
  - **The note editor:**
    - "Add a “shaped later” note, for an arch or curve the drawing can’t show" → an input labelled "Shaped later note" with the placeholder from D§2.16;
    - "Save note" → `shapeNoteOps` → "Shaped later: Arched, 1 1/2 rise" shown, with Change and Remove;
    - on "Middle rail 2" the note saves on "Middle rail".
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** by porting the card markup `M:405-579` and `M:1991-2082`.
  - The panel equations use `Tokens` with inert follows tokens and `fitPanel` values: across = opening rounded to 1/32 + 2 × groove depth − movement × (1, ½, 0).
  - Every choice commits through Task 2's builders.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): the picked part's card with joints, panel fit and notes`.

---

### Task 13: What you'll cut

**Files:**
- Create: `packages/web/src/designer/ui/CutPanel.tsx`, `StoryStick.tsx`, `ChangeStrip.tsx`
- Modify: `DesignerScreen.tsx`, `designer.css`
- Test: `packages/web/src/designer/__tests__/cutPanel.test.tsx`

**Interfaces:**
- Consumes: Tasks 5, 9, 11.
- Produces: `CutPanel()` (`section aria-label="What you'll cut"`) and `ChangeStrip()` (sticky, `role="status"`).

- [ ] **Step 1: Write the failing tests** (D§5, D§2.13).
  - **The table:**
    - the columns Part / No. / Length / Width / Thick;
    - 5 rows for the three-panel door, with no ″ in the size cells;
    - the notes under each name;
    - the panels' warning shown in orange when `groove_d` is 3/8.
  - **Rows and parts:**
    - clicking "Panels" picks `brd_panel` and closes the close-up;
    - hovering a row lights its parts (`hoverRow`);
    - the picked part's row has `.picked`.
  - **After a change** (width 36):
    - the changed rows carry a flash class, and the flash flag clears after 1300 ms;
    - the strip "What changed in the cut list" lists at most 3 items, then "and {n} more";
    - the strip clears after 7000 ms;
    - an undo clears it with no flash;
    - under reduced motion there is no flash class.
  - **The story stick** has 4 rows with D§5's values, or "None" when every joint is a stub.
  - **The hardware list:**
    - empty: "Nothing on the door yet. Drag hardware from the bottom of the screen onto a face.";
    - with two flush pulls, front and back: one row "Flush cup pull, 2″ round", 2, "Left stile, front; Left stile, back", with the note "From the drawing".
  - **The board-feet line and the swing line**, with a "Settings" link to `/settings`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** by porting the markup `M:580-657` and `M:2083-2117`. Row data comes from `useDesignerData().cutRows`.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): live cut list with flashes, what-changed strip, story stick and hardware list`.

---

### Task 14: The joint close-up

**Files:**
- Create: `packages/web/src/designer/ui/JointBar.tsx`, `JointCard.tsx`
- Modify: `Stage.tsx`, `StageLabels.tsx`, `NumbersColumn.tsx`, `DesignerScreen.tsx`, `designer.css`
- Test: `packages/web/src/designer/__tests__/closeUp.test.tsx`

**Interfaces:**
- Consumes: Tasks 2, 5, 7, 8, 10–12.
- Produces: the close-up mode of the stage and the card. `screenStore.joint` = `{which, yaw, pitch}`; `jointMode` is remembered between openings.

- [ ] **Step 1: Write the failing tests**, porting `run.cjs #192–231` (D§9.6) onto the harness.
  - **Entry points:**
    - the magnifier on Groove depth opens the top-rail joint without typing;
    - clicking the Tenon length chip opens it and types in the column;
    - the rail card's joint choice opens it;
    - the pins open it;
    - opening resets the view to yaw −32, pitch 22.
  - **The joint bar:**
    - "Whole door", Apart / Together / Cut in half, the views, and "Next joint" (aria "Next: bottom rail");
    - the card title "Top rail into the left stile" and its sub, per D§3.7.
  - **Steppers:**
    - exactly six, named;
    - + on Tenon length → `set_number tenon_len 3.0625`; still in the close-up; the top rail row reads 38 1/8 and the strip shows; − → 3;
    - + on Haunch width → `update_joint` on both top joints with `haunch_len 1.1875`; the label is yours; "Back to a quarter of the rail (1 1/8″)" resets it.
  - **Groove depth:** − twice → 3/8; the bearing label is short at 7/32 and a fact is bad.
  - **Panel thickness:** + to 9/16 → no refusal, and a fact reads "Rabbeted on the front…".
  - **Through:**
    - typing `5` for Tenon length → the refusal with "Make it a through tenon" → the card shows Through pressed, the top rail reads 42, and there is no Tenon length stepper (a follows "5" instead);
    - Blind → 38.
  - **Modes:** Together → dashed paths; Cut in half → no groove width, panel thickness or tenon thickness labels.
  - **Views:** Front in the close-up sets the joint's pitch to 0 and leaves the door's pitch at 14.
  - **Next joint:** bottom (Double pressed), then mid (sub "Every middle rail meets the stiles the same way.", no haunch), then back to top.
  - **Joint choices:** Stub → no Tenon length label; Loose → a Tenon length label and a cut row "Loose tenons for the top rail".
  - **Leaving:** Escape, "Whole door", picking a cut row and pressing a tray item all leave the close-up.
  - **Hover:** hovering the Tenon length row rings its stepper, and the reverse.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** by porting the markup `M:341-371` and the close-up branches of `renderVals` (`M:1764-1808`, `M:2009-2050`).
  - Steppers send `numberOps(key, round((v ± 1/16) × 16) / 16)` (D§2.2), or `haunchOps` after `haunchRefusal` passes (a haunch refusal goes to `localRefusal` with key `haunch:{which}`).
  - Blind / Through uses `throughOps`, keyed `tenon_len`.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): joint close-up with steppers, joint choices, through tenons and facts`.

---

### Task 15: Hardware on the door

**Files:**
- Create: `packages/web/src/designer/model/hardwarePlace.ts`, `packages/web/src/designer/ui/HardwareTray.tsx`, `HardwareCard.tsx`
- Modify: `Stage.tsx`, `Card.tsx`, `DesignerScreen.tsx`, `designer.css`
- Test: `packages/web/src/designer/__tests__/hardwarePlace.test.ts`, `hardware.test.tsx`

**Interfaces:**
- Consumes: Tasks 1, 2, 6, 8, 9, 11, 12; `@tenon/core` `HardwareType`, `HardwarePlacementInput`, `hardwareBox`, `hardwareWarnings`, `STARTER_HARDWARE`, `makeHardwarePlacementId`; `listLibrary('hardware')`.
- Produces:
  ```ts
  export interface FaceHit { part: string; axis: 0 | 1 | 2; sign: 1 | -1; point: Vec3 }
  export function placeFromHit(model: Model, door: Door | null, hit: FaceHit, type: HardwareType):
    { ops: Op[] } | { refusal: string }
  export function otherFaceOps(model: Model, placementId: string): Op[] | null      // null when a twin already sits there
  export function hardwareWords(model: Model, door: Door | null, placementId: string): { sub: string; place: string }
  export function hardwareDistanceOps(model: Model, placementId: string, axis: 'u' | 'v', dist: number): Op[]
  export function trayNote(t: HardwareType): { name: string; note: string; round: boolean }
  ```

- [ ] **Step 1: Write the failing tests.**
  - **`hardwarePlace.test.ts`:**
    - a flush pull hit on the left stile's front at (2.2, 36.9) → one `add_hardware` with face `'front'`, `u {from:'min', dist: 2.5}` (snapped to the stile's centre line) and `v {from:'min', dist: 36}` (snapped to 36), with its `hardwareBox` centred at x 2.5, y 36 (`run.cjs #70`);
    - a bar pull on the top rail at (20, 77.5) → `u {min, 20}`, `v {min, 77.5}`, snapped to the rail centre;
    - an edge pull on the right stile's outer edge at x 40 → face by the stile's rotation (the mirror's local `top`), `u` along y and `v` = the thickness centred `{from:'min', dist: 0.875}`;
    - a hit on a panel, or on "Middle rail 2" (a copy) → `{refusal}` equal to the first error `validateOps` gives for that `add_hardware`. Ruling: the engine's text, not the mockup's "…is a copy of…" line, because the engine owns refusals. Cost if wrong: one less specific message on copies;
    - `otherFaceOps` → a twin with `face 'back'`, then `null` once it exists (`run.cjs #72–73`);
    - `hardwareWords` → sub "On the left stile, front face", place "36″ up from the bottom of the door, 2 1/2″ from the left edge of the door." (`run.cjs #71`);
    - `trayNote` splits "Flush cup pull, 2″ round" into "Flush cup pull" + "2″ round"; a pocket hanger's note is "Top edge" and an edge pull's is "Leading edge".
  - **`hardware.test.tsx`:**
    - the tray lists the library's hardware shelf in order, or `STARTER_HARDWARE` when the request fails;
    - Enter on an item arms it (`aria-pressed`) and Escape disarms it (`run.cjs #77–78`);
    - the armed hint text;
    - clicking a stile face while armed places one item, picks it and shows its card;
    - "Put one on the other face too" adds the twin with the toast "Put a flush cup pull on the back face too, in the same place.";
    - a cup at (2.5, 7) shows the card warning: the engine's `HARDWARE_OVER_TENON` message for that one placement (`hardwareWarnings` on a model holding only that placement);
    - "Take it off the door" removes it and unpicks;
    - clicking a hardware distance label types it and sends `update_hardware`;
    - a drag (pointer down on an item, move > 5px, release over a face path found with a mocked `document.elementFromPoint`) places it, with the ghost "Place: flush cup pull" while dragging;
    - pressing a tray item closes the close-up.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
  - **The hit's local face:** the world axis and sign go back through the board's rotation to its local face name (`left`/`right`/`bottom`/`top`/`back`/`front` = local X−, X+, Y−, Y+, Z−, Z+).
  - **u and v** are the face's two in-plane world axes in x, y, z order, measured from the piece box (part A ruling 23).
  - **Snapping** follows D§2.12:
    - on a stile, x snaps to its centre line, then to the door's centre, within 0.75″, measured from the nearer edge;
    - y snaps to 36″ within 1.5″, else to a rail's centre line within 0.75″, measured from the bottom;
    - the thickness axis is centred;
    - every distance is rounded to 1/16″ and kept ≥ 0.
  - **Port sources:** the tray markup `M:658-670`, the logic in `M:1549-1597` and the tray block `M:2136-2318`.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): hardware tray, placing and snapping, hardware card`.

---

### Task 16: The Doors shelf and "Save as a new style"

**Files:**
- Create: `packages/web/src/designer/ui/DoorsShelf.tsx`, `SaveStyle.tsx`
- Modify: `TopBar.tsx`, `DesignerScreen.tsx`, `designer.css`
- Test: `packages/web/src/designer/__tests__/shelf.test.tsx`

**Interfaces:**
- Consumes: Tasks 3, 6, 9; `listLibrary('doors')`, `getLibraryItem`, `saveToLibrary`, `createModel`.
- Produces: the shelf dialog and the save popover, opened from the top bar.

- [ ] **Step 1: Write the failing tests** (D§2.9, D§2.10).
  - **The shelf:**
    - "Doors shelf" opens the dialog with its lede, naming the job;
    - three starter items, each with a front-view picture labelled "{name}, front view", a size line and the button "Start a new door from this";
    - the size lines are "42 × 80 × 1 3/4″, white oak" (Three-panel door) and "15 × 30 × 3/4″, black cherry" (Shaker cabinet door);
    - the item the open door came from is tagged "Your open door started from this";
    - items whose names are not starter names are tagged "Saved by you".
  - **Starting a door:**
    - "Start a new door from this" on Slab door calls `createModel({name: 'Slab door', job_id, from_library_id})`, then navigates to the new id;
    - the toast reads "Started a new door from Slab door in the Front hall job. Your other doors are in the tabs at the top.";
    - the shelf closes, and the screen state is reset.
  - **Closing:** Escape, "Close" and a scrim click each close the shelf.
  - **Save as a new style:**
    - the popover is prefilled "Pocket door, 42 × 80" with the label "Name on the Doors shelf" and the fine print;
    - Enter calls `saveToLibrary({shelf:'doors', name, model_id})` and toasts "Saved “Pocket door, 42 × 80” to the Doors shelf.";
    - an empty name does nothing;
    - Escape or Cancel closes it;
    - it is not an undo step;
    - a failed save shows the server's error text in the toast.
  - **The empty-model state's "Doors shelf" button** opens the shelf.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** by porting the markup `M:671-711` and `M:2118-2135`.
  - **Pictures:** draw `drawDoor` (or `drawGeneric`) at yaw 0 / pitch 0, 2.7 px per inch, standing on the 7px ledge (D§2.9). Fetch each item's doc with `getLibraryItem`.
  - **"Saved by you"** = the name is not in `buildStarterPieces().map(p => p.name)`.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): Doors shelf and save as a new style`.

---

### Task 17: Phone, the acceptance walk, and the docs

**Files:**
- Create: `packages/web/src/lib/useIsMobile.ts`, `packages/web/src/designer/__tests__/acceptance.test.tsx`
- Modify: `packages/web/src/router.tsx` (import `useIsMobile`), `DesignerScreen.tsx`, `NumbersColumn.tsx`, `Stage.tsx`, `Card.tsx`, `designer.css`, `docs/AGENT_HANDOFF.md`, `docs/tenon-spec-v0.4.md`
- Test: `packages/web/src/designer/__tests__/phone.test.tsx`, `acceptance.test.tsx`

**Interfaces:**
- Consumes: everything above.
- Produces: `useIsMobile(): boolean` (< 768px; moved from `router.tsx`), and a read-only screen on phones.

- [ ] **Step 1: Write the failing tests.**
  - **`phone.test.tsx`** (`matchMedia('(max-width: 767px)')` matches):
    - the stage, card and cut list are stacked;
    - there is no tray and no numbers column;
    - chips render as text, not buttons;
    - picking a part still shows its sizes and card, with no choice buttons, steppers or note editor;
    - the drawing still turns.
  - **`acceptance.test.tsx`** walks spec §9 slice 1 on the harness with the real engine (only the network is mocked):
    1. Start from the Three-panel door on the shelf (the created model is the starter with `piece.from` set).
    2. It opens at 42 × 80 × 1 3/4. The bottom rail shows Double tenons, and there are 2 middle rails and 3 panels. Type height 84, then 80 again: both are accepted.
    3. Type width 36. The rails read 32 and the panels' length reads 26 7/8; the strip lists them.
    4. Place 2 pocket door hangers on the top rail's top edge at 6″ from each side. Place flush cup pulls on the leading stile's front and back at 36″, and an edge pull on its edge. The hardware list has 3 rows; the posted ops carry the hardware.
    5. The cut list shows the panels "Glued from 4 strips" and "allows 5/16″ for movement".
    6. Resize to the 15 × 30 cabinet door in `door.golden.test.ts` ("resized to a 15 x 30 cabinet door"). Type the parts first, then the door, because the other order passes through refused states (a 3″ tenon in a 2 1/4″ stile):
       1. tenon length 1 1/4;
       2. tenon thickness 1/4;
       3. stile width 2 1/4;
       4. top rail 2 1/4;
       5. bottom rail 2 3/4;
       6. middle rail 2 1/4;
       7. middle rails − (to 1);
       8. panel thickness 1/4;
       9. groove width 1/4;
       10. groove depth 3/8;
       11. width 15;
       12. height 30;
       13. thickness 3/4.
       - Every step is accepted with no refusal.
       - At the end: rails 13 long (3 rows: top, bottom, 1 middle), 2 panels with blanks from the engine, the bottom rail still on double tenons.
    7. Save as a new style named "Cabinet door, 15 × 30" → `saveToLibrary` is called with that name and the model id.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** the phone layout, a `readOnly` flag from `useIsMobile` passed through the screen.
- [ ] **Step 4: Update the docs.**
  - `AGENT_HANDOFF.md`: the new screen's layout in `packages/web/src/designer`; `/designer/:id/classic`; the SVG drawing (not three.js) and why; how to run its tests.
  - Spec v0.4: §12 now says dimensioned interactive drawings are in; §11.3 notes that thumbnails still come from the three.js `RenderShell`.
- [ ] **Step 5: Run the whole suite.**
  - Build core, typecheck all three packages, then run the core, server and web tests. Expect PASS, with the core and server counts unchanged from main (525 / 1 skipped, 90).
  - Then `corepack pnpm@9.15.9 --filter @tenon/web build`: it must succeed, and the designer chunk must include the font files.
- [ ] **Step 6: Commit** `feat(web): phone view, acceptance walk, docs`.

---

## After this plan

- **Brian's own check.** The acceptance walk passes in jsdom, but the drawing, the label placement and the fonts need a real browser. The controller runs the server and the Vite dev server and walks the acceptance list in Chrome at 1440 × 900 and 1366 × 768. Brian then tries it himself.
- **Deploy** (with Brian's OK) per `AGENT_HANDOFF.md`. Part A's notes apply:
  - copy migrations 004–006 into `dist/migrations` by hand;
  - back up `tenon.db` first;
  - schema 3 → 6.
- **Then, with Brian:**
  - delete the classic designer once he's happy;
  - slice 2 (cases, job styles, swapping a style) gets its own plan.
