# Build 1: doors of any layout, on the furniture foundation — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Brian can lay out any frame-and-panel door by clicking on the drawing. He can split any panel with rails or mullions, set a divider's position, hold glass three ways, and name and rename parts, with every new part starting from his "How I build" page. All of this sits on the block foundation that cabinets and tables will reuse.

**Architecture:**
- **The engine.** It gains:
  - live number rules under named numbers;
  - a `divide` axis rule (each divider is its own board, spaced evenly, graduated or by set openings);
  - span `extend`;
  - a **block record** on the model: a Frame (stiles, top and bottom rail, and a tree of sections, each split or filled) or a Slab. The record names real boards; the boards keep their rules, so the evaluator, cut list, joints, hardware and undo work as they do today.
- **Layout edits.** These are pure functions in `@tenon/core` that turn one edit into one batch of ordinary ops plus a `set_block`. The screen and the MCP connector both call them.
- **"How I build".** These are shop defaults stored by the server and passed into every edit.
- **Existing doors.** The server converts them to the block form at start-up. The screen reads the block record instead of recognising a door from its boards.

**Tech Stack:**
- TypeScript 5.7 and zod in `@tenon/core`.
- Express 5 and better-sqlite3 in `@tenon/server`, with `@modelcontextprotocol/sdk`.
- React 18, zustand 5, vitest 2, jsdom and @testing-library/react 16 in `@tenon/web`.

**Spec:**
- `docs/superpowers/specs/2026-12-16-furniture-knowledge-design.md`: build 1 in §6, and §5.1, §5.2, §5.5 and §10.
- `docs/superpowers/specs/2026-12-16-door-layouts-design.md`: all of it. §8 and §9a record the answers to its review.
- Test cases: `docs/superpowers/specs/2026-12-16-coverage-map.md`, the three door rows.
- Background: `docs/superpowers/specs/2026-12-13-new-designer-design.md`, and the part B build notes `docs/superpowers/plans/2026-12-15-designer-screen-build-notes.md`.

## Global Constraints

- **Toolchain:**
  - Git Bash on Windows. Run `export PATH="$HOME/tools/node22:$PATH"` and call pnpm as `corepack pnpm@9.15.9`.
  - `@tenon/core` resolves to `core/dist`, so run `corepack pnpm@9.15.9 --filter @tenon/core build` before web or server tests.
  - Typecheck with `corepack pnpm@9.15.9 --filter @tenon/core --filter @tenon/server --filter @tenon/web typecheck`.
  - Run tests per package with `cd packages/<pkg> && corepack pnpm@9.15.9 exec vitest run <path>`.
  - After a test run, run `git checkout -- packages/core/src/eval/__tests__/__snapshots__/joints.golden.test.ts.snap` and `rm -rf packages/server/-p`.
- **Branch:** all work goes on `furniture-knowledge`. Never push, merge into `main` or deploy: those need Brian's explicit OK.
- **No Anthropic API key** anywhere.
- **The engine owns every number and every refusal.**
  - The screen formats what `evaluateRules`, `generateCutlist`, `fitPanel`, `jointLayout` and `validateOps` give it.
  - It never works out a size, a position or a count itself.
  - Layout edits live in `@tenon/core`, never in the web package.
- **One edit = one batch = one undo step.**
  - Every create op carries an explicit id, from the `IdMaker` passed to each edit function.
  - `invertOps` must invert every new op kind. A batch that can't be inverted is a bug, not a silent no-undo.
  - Never send a generated board or joint by id.
- **`invertOps` moves into the engine** in Task 1: `packages/core/src/invert.ts`, `invertOps(ops: Op[], before: Model): Op[]`, the same signature it has today. `packages/web/src/lib/clientOps.ts` re-exports it, so the web's imports don't change. Every later task's inverse cases go in core's `invertOne`.
- **Ids:**
  - ids given in add ops never contain `__` (that is the existing rule).
  - Converted docs keep their old ids, including the `<id>__<k>` ids of former repeat copies, which become ordinary boards with `generated: null` (Task 10). Only `generated` marks a copy; the evaluator strips by that field, never by the id.
  - Block ids use the prefix `blk_` and section ids `sec_` (Task 3).
- **Door frame of reference:**
  - x is across the door, y is up, and z is through the thickness (`min` = back face, `max` = front face).
  - Stiles and mullions stand along y; rails run along x.
  - Every frame part spans the piece's z.
- **The look:**
  - New designer UI uses the `.dz` classes in `designer/designer.css`: `section.card`, `.cardhead`, `.sub`, `.place`, `.ch`, `.btn`, `.lnk`, `.segs`, `.seg`, `.step`, `.sb` and `.chip`.
  - New app pages copy `pages/SettingsPage.tsx`'s inline styles and app tokens.
  - Copy in quotes in this plan is exact.
- **Phone is read-only.** Every new control is hidden when `readOnly` (from `useIsMobile()`).
- **Inches:** use `frac` and `inT` from `designer/model/inches.ts` on screen and `fmtInches` in core messages, the ″ glyph U+2033, and the minus sign U+2212.
- **Golden values don't move.** `packages/core/src/rules/__tests__/door.golden.test.ts` keeps every expected number. Only the steps that change a rail count or remove a rail switch to the new edit functions.
- **A new migration needs three changes:**
  - add it to `REQUIRED_MIGRATIONS` in `packages/server/src/db.ts`;
  - update the counts in `packages/server/src/db.test.ts`;
  - on Windows, copy it into `packages/server/dist/migrations` by hand after a build.

## Review Focus

Most likely first:

1. **Undo and redo of every layout edit restore the exact model.** That means the same boards, ids, joints, openings, numbers, hardware and block record, including after a split that removed nested splits.
   - Tests: Tasks 7, 8 and 9 (a `roundTrip` helper that deep-compares).
2. **A layout edit the door can't take.** Examples:
   - five mullions in a 12″ cabinet door;
   - a split that would pass 100 boards;
   - narrowing a middle rail until mullion tenons meet.

   Expected: a refusal in shop words, the door unchanged, and no NaN in the drawing, labels or cut list.
   - Tests: Tasks 4, 7 and 16.
3. **Converting doors that were edited by hand.** Examples:
   - a pocket door whose middle rail was removed with the fix;
   - a door with hardware on a former copy rail (`brd_rail_mid__1`);
   - a renamed part;
   - free boards Claude built.

   Expected: the door is converted with ids, hardware and names kept, or left as plain boards. It is never broken.
   - Tests: Task 10.
4. **Someone else changes the layout while a part is picked.** Claude removes the mullion Brian has picked, through the connector.
   - Expected: the pick, the divider card and any close-up are cleared, and the "changed" toast shows.
   - Tests: Task 16.
5. **The server starts twice on a converted database, or restarts halfway through converting.**
   - Expected: conversion runs once (per `doc_version`), the backup is made once, and starters are not duplicated or brought back after Brian deletes one.
   - Tests: Task 12.

---

## File structure

```
packages/core/src/
  invert.ts                   invertOps, moved here from web lib/clientOps.ts                         (Task 1)
  rules/numberRules.ts        NumberExpr, NumberRule, evalNumberRule, resolveNumberRules, ruleText (Task 1)
  rules/divide.ts             divideLayout, divide explain terms                                      (Task 2)
  rules/blocks/schema.ts      Spacing, Fill, Split, Section, Block schemas                            (Task 3)
  rules/blocks/validate.ts    blockRefusals (end-state checks)                                       (Task 3)
  rules/tenons.ts             tenonsMeet → RuleError[]                                               (Task 4)
  shop.ts                     ShopDefaultsSchema, SHOP_DEFAULTS, rule builders                       (Task 5)
  rules/blocks/frame.ts       makeFrameDoorOps, makeSlabDoorOps, section helpers, roles              (Task 6)
  rules/blocks/names.ts       partNames, nameOps                                                     (Task 6)
  rules/blocks/split.ts       splitSection, setSplitCount, removeSplit                               (Task 7)
  rules/blocks/arrange.ts     setDividerPosition, spaceEvenly, setSplitSpacing, sameInSiblings      (Task 8)
  rules/blocks/fill.ts        setSectionFill (panel, glass three ways)                               (Task 9)
  rules/blocks/convert.ts     upgradeDoc                                                             (Task 10)
  rules/blocks/index.ts       re-exports; exported from src/index.ts                                (Tasks 3–10)
  rules/starters/*            nine starters built with the edit functions                            (Task 11)
packages/server/
  migrations/007_starters_and_glass.sql                                                              (Task 12)
  src/lib/convertDocs.ts      runs upgradeDoc over stored docs at start, with a backup               (Task 12)
  src/lib/howIBuild.ts, src/routes/howIBuild.ts                                                      (Task 12)
  src/mcp/server.ts           layout tools                                                           (Task 13)
packages/web/src/
  designer/model/door.ts      readDoor reads the block record; DoorRail becomes a joint group        (Task 14)
  lib/howIBuildApi.ts, lib/useHowIBuild.ts, pages/HowIBuildPage.tsx                                  (Task 15)
  designer/ui/useBlockEdit.ts, DividerCard.tsx; PanelCard.tsx gains Divide and Holds                 (Task 16)
  designer/ui/GlassCard.tsx;  CutPanel glass group                                                   (Task 17)
  designer/ui/RenamePart.tsx; WhyPopover rules; JointBar, StoryStick                                 (Task 18)
  designer/__tests__/layouts.acceptance.test.tsx                                                     (Task 19)
```

---

### Task 1: Number rules that keep following

**Files:**
- Create:
  - `packages/core/src/rules/numberRules.ts`, `packages/core/src/rules/__tests__/numberRules.test.ts`;
  - `packages/core/src/invert.ts`, moved from `packages/web/src/lib/clientOps.ts` (`invertOps`, `invertOne` and their helpers), exported from `src/index.ts`;
  - `packages/core/src/__tests__/invert.test.ts`.
- Modify:
  - `packages/core/src/rules/schema.ts`: `NamedNumberSchema`;
  - `packages/core/src/rules/ops.ts`: `set_number`;
  - `packages/core/src/rules/links.ts`: `applyLinks` resolves rules first;
  - `packages/core/src/rules/evaluate.ts`: `RuleErrorCode`;
  - `packages/core/src/rules/validate.ts`: `set_number` refusals;
  - `packages/core/src/rules/index.ts`: exports;
  - `packages/web/src/lib/clientOps.ts`: drop the moved code and `export { invertOps } from '@tenon/core'`. Its existing tests keep passing through the re-export.

**Interfaces:**
- Produces:
  ```ts
  export type NumberExpr =
    | number
    | { n: string }                 // a named number
    | { size: 0 | 1 | 2 }           // the piece's width, height, thickness
    | { op: 'add' | 'sub' | 'mul' | 'div' | 'min' | 'max'; a: NumberExpr; b: NumberExpr }
  export type NumberRule = { expr: NumberExpr; round: 'none' | 'down16' | 'near16' }
  export const NumberRuleSchema: z.ZodType<NumberRule>
  export function evalNumberRule(rule: NumberRule, model: Model): number | { missing: string[] }
  export function resolveNumberRules(model: Model): { model: Model; errors: RuleError[] }
  export function ruleText(rule: NumberRule, labelOf: (name: string) => string): string
  ```
- `NamedNumberSchema` gains three fields:
  - `rule: NumberRuleSchema.nullable().default(null)`;
  - `follows: z.boolean().default(true)`;
  - `block: idSchema('blk_').nullable().default(null)`, the block that owns it. It is set by Tasks 6 to 10;
  - `source: z.enum(['how_i_build', 'piece', 'block']).nullable().default(null)`, where its starting value came from (furniture design §5.5: the piece's own value, then How I build, then the block's built-in default). The why popover shows it (Task 18).
- A number **follows** when `rule !== null && follows`. Its `value` is then recomputed on every evaluation, and the evaluated model stores the computed value.
- `set_number` becomes `{ name, value?, rule?: NumberRule | null, follows?: boolean, label?, group?, block? }`. The rules:
  - At least one of `value`, `rule` or `follows` must be given.
  - A new number needs `label` and either `value` or `rule`.
  - `value` alone on a rule number sets `follows: false`. The number becomes yours and keeps its rule.
  - `follows: true` recomputes the value from the rule.
  - `rule` sets the rule and `follows: true`.
  - `rule: null` drops the rule.
- New `RuleErrorCode` values are `RULE_NUMBER_LOOP` and `RULE_BAD_RULE`.

- [ ] **Step 1: Write the failing tests** in `numberRules.test.ts`:
  - `'a rule computes its value: 0.6 × stile width rounded down to 1/16'`: a door with `stile_w` 4.5 and `tenon_len` with rule `{expr:{op:'mul',a:0.6,b:{n:'stile_w'}},round:'down16'}`. After `evaluateRules`, `tenon_len` is `2.6875`.
  - `'a following number moves when what it follows moves'`: `set_number {name:'stile_w', value:5}` makes `tenon_len` `3`.
  - `'typing a value makes it yours and it stops following'`: `set_number {name:'tenon_len', value:2.5}` gives `follows === false` and the value `2.5` stays after `stile_w` changes.
  - `'follow the rule again'`: `set_number {name:'tenon_len', follows:true}` brings the value back to the rule's.
  - `'size refs read the piece'`: `{op:'mul',a:{size:2},b:1/3}` with `near16` on a door 1¾″ thick gives `0.5625`.
  - `'a loop is refused naming every number in it'`: `a` follows `b` and `b` follows `a`. `validateOps` gives rule error code `RULE_NUMBER_LOOP`, and the msg contains both labels and "type a value into one of them".
  - `'a rule naming a missing number is refused'`: code `RULE_BAD_RULE`, and the msg names the missing number.
  - `'links carry the computed value into boards'`: a joint linked `params.depth → tenon_len` gets `2.6875`.
  - `'ruleText'`: the expected outputs are
    - `"0.6 × stile width, rounded down to 1/16″"`;
    - `"the smaller of tenon length and (top rail width − 1/4″) ÷ 2, rounded down to 1/16″"`;
    - `"stile width"` for `{expr:{n:'stile_w'},round:'none'}`.

    The text conventions: a literal in `mul` is a plain factor, a literal in `div` is a plain divisor, and a literal in `add`, `sub`, `min` or `max` is inches. Labels are lower-cased mid-sentence.
- In `invert.test.ts`, add `'set_number on a rule number inverts to its rule, follows and value'`. Typing a value onto a following number, then inverting, restores `follows:true`, the rule and the old value.
- [ ] **Step 2: Run the tests.** Run `cd packages/core && corepack pnpm@9.15.9 exec vitest run src/rules/__tests__/numberRules.test.ts`. Expected: FAIL (the module is missing).
- [ ] **Step 3: Implement.**
  - `resolveNumberRules` orders the following numbers by what they read (Tarjan, as `orderRuledBoards` does). A cycle gives one `RULE_NUMBER_LOOP` with msg `` `${labels joined with ", " and "and"} follow each other in a loop: type a value into one of them.` ``.
  - `applyLinks` calls `resolveNumberRules` first and returns its errors with its own.
  - `round`: `down16` is `Math.floor(v*16+1e-9)/16` and `near16` is `Math.round(v*16)/16`.
  - Division by zero, or a non-finite or non-positive result, gives `RULE_BAD_RULE` with msg `` `${label} can't be worked out from its rule (${ruleText}): type a value instead.` ``.
  - `invertOne` for `set_number` restores the whole previous record: value, label, group, rule, follows, block and source.
- [ ] **Step 4: Run the tests.** Run all core tests, build core, then run the web `src/lib/clientOps.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): named numbers can follow a rule"` (paths as listed).

---

### Task 2: Dividers spaced by a rule, and spans that run past their anchors

**Files:**
- Create: `packages/core/src/rules/divide.ts`, `packages/core/src/rules/__tests__/divide.test.ts`
- Modify:
  - `rules/schema.ts`: `AxisRuleSchema` gains `divide`, and `span` gains `extend`;
  - `rules/evaluate.ts`: `anchorsOf`, `evaluateAxes`, `placeAcross` and the explain;
  - `rules/validate.ts`: `anchorsOf`, `ruleWords` and `drivenDims`;
  - `rules/repeat.ts`: `repeatAxes` and `repeatCount` ignore `divide`;
  - `rules/hidden.ts`: `divide` is not a span, so it has no engagement;
  - `rules/links.ts`: the new paths.
- Web: make every exhaustive switch on `.rule` compile. In `designer/model/door.ts`, `designer/model/why.ts` and `designer/drawing/dims.ts`, treat `divide` like `repeat` for display. Task 14 replaces door.ts.

**Interfaces:**
- Produces:
  ```ts
  export const SpacingSchema  // discriminated on kind
    // { kind: 'even' }
    // { kind: 'graduated'; step?: number (≥0); ratio?: number (>0); from: 'min' | 'max' }  exactly one of step, ratio
    // { kind: 'openings'; sizes: number[] (each >0, length = count); from: 'min' | 'max' }
  export type Spacing = z.infer<typeof SpacingSchema>
  // AxisRule gains:
  //   { rule: 'divide'; index: number (int ≥0); count: number (int ≥1); from: Anchor; to: Anchor; spacing: Spacing }
  //   span gains extend: [number, number] (default [0, 0]): how far the board runs past `from` and `to` (negative = short of)
  export function divideLayout(from: number, to: number, count: number, size: number, spacing: Spacing):
    { lo: number[]; openings: number[] } | { problem: 'too_short' | 'bad_spacing'; need: number }
  ```
- `lo[k]` is divider k's min coordinate. `openings` are the count+1 gaps in order from `from`.
  - **Even:** the same arithmetic as `repeatLayout`.
  - **Graduated with a step:** opening `i`, counted from the `from` side, is `o0 + i·step`.
  - **Graduated with a ratio:** opening `i` is `o0·ratio^i`.
  - **Openings:** the given sizes are the first `count` openings from the `from` side, and the last opening takes what's left.
  - `from: 'max'` counts openings from the max end.
- The evaluator calls `divideLayout` with the placed board's own size along the axis. The dividers of one split share one width number (Task 7), so every divider in a split sees the same layout.
- New link paths:
  - `place.<axis>.extend.0|1`;
  - `place.<axis>.spacing.step|ratio`;
  - `place.<axis>.spacing.sizes.<i>`.
- The rule error is `RULE_DIVIDE_TOO_SHORT`, with msg `` `There isn't room for ${count} × ${fmtInches(size)} between ${fromName} and ${toName} (${fmtInches(span)}): use fewer or narrower parts.` ``
- Explain for `divide` is the same shape as `repeat` (`[from anchor, to anchor, {kind:'gap'} copies, {kind:'gap'} division]`), with the `index`'s own position as `value`.

- [ ] **Step 1: Write the failing tests** in `divide.test.ts`:
  - `'even matches repeat: the pocket door middle rails'`: `divideLayout(10, 75, 2, 5, {kind:'even'})` gives `lo` `[28.333…, 51.666…]` (to 1e-9) and openings of `18.333…` each.
  - `'graduated by a step from the top'`: `divideLayout(0, 30, 2, 1, {kind:'graduated', step:1, from:'max'})` gives openings `[8.333…, 9.333…, 10.333…]` read from the bottom, with the smallest opening at the top.
  - `'graduated by a ratio'`: the sum of openings plus dividers equals the span, and each opening is `ratio` times the one before it from the `from` side.
  - `'set openings from the top, the last takes the rest'`: `divideLayout(0, 30, 2, 1, {kind:'openings', sizes:[5,6], from:'max'})` gives openings from the bottom `[17, 6, 5]`.
  - `'too short'`: `divideLayout(0, 10, 5, 2.25, {kind:'even'})` gives `{problem:'too_short', need: 11.25}`.
  - `'a divide-placed rail evaluates in a door, with explain'`: two boards with `divide` index 0 and 1 between the bottom rail's max and the top rail's min reproduce the pocket door's golden middle-rail y positions. `explain[id].y.rule === 'divide'`.
  - `'span extend runs a board past its anchors'`: x span between the stiles with `extend:[0.5,0.5]` is 1″ longer than without it, and a negative extend shortens it. `place.x.extend.0` linked to a number follows the number.
  - `'divide refusal in words'`: five 2.25″ dividers in a 10″ section give `RULE_DIVIDE_TOO_SHORT`, and the msg starts with "There isn't room for 5 × 2 1/4″".
- [ ] **Step 2: Run the tests.** Run `vitest run src/rules/__tests__/divide.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `divideLayout` and wire `divide` and `extend` through every place listed under Files.
- [ ] **Step 4: Run the tests.** Run all core tests, then build core and typecheck all three packages. Expected: PASS, and typecheck clean.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): divide spacing rule and span extend"`.

---

### Task 3: The block record

**Files:**
- Create:
  - `packages/core/src/rules/blocks/schema.ts`, `validate.ts`, `index.ts`;
  - `packages/core/src/rules/blocks/__tests__/blocks.test.ts`.
- Modify:
  - `packages/core/src/model.ts`: `blocks`, `doc_version`, and `CURRENT_DOC_VERSION = 3`;
  - `packages/core/src/ids.ts`: `makeBlockId` and `makeSectionId`;
  - `rules/schema.ts`: `AnchorSchema.of` accepts `blk_` ids;
  - `rules/anchors.ts`: `locateAnchor` resolves a block's box;
  - `rules/ops.ts`: `set_block` and `remove_block`;
  - `apply.ts`;
  - `validators.ts`: calls `blockRefusals` after simulating the batch;
  - `board.ts`: `kind` becomes `z.enum(['board', 'sheet', 'panel', 'glass'])`;
  - `src/index.ts`;
  - `src/invert.ts`: invert `set_block` and `remove_block`.

**Interfaces:**
- Produces, in `rules/blocks/schema.ts`:
  ```ts
  export const FillSchema   // discriminated on kind
    // { kind: 'panel'; board: brd_; opening: opn_ }
    // { kind: 'glass'; board: brd_; opening: opn_; held: 'rout_after' | 'rabbet_first' | 'in_groove'; stops: brd_[] (length 0 or 4) }
  export const SplitSpacingSchema  // Spacing | { kind: 'set'; at: numberName }   ('set' only with one divider)
  export const SplitSchema  // { dir: 'rails' | 'mullions'; dividers: brd_[] (min 1); spacing: SplitSpacing;
                            //   width: numberName; tenon: numberName | null; sections: Section[] (= dividers + 1) }
  export const SectionSchema // { id: sec_; split: Split | null; fill: Fill | null }   exactly one non-null
  export const BlockSchema   // discriminated on type
    // { id: blk_; type: 'frame'; name: string; box: { kind: 'piece' };
    //   parts: { stile_l: brd_; stile_r: brd_; rail_top: brd_; rail_bottom: brd_ }; root: Section; renamed: brd_[] (default []) }
    // { id: blk_; type: 'slab'; name: string; box: { kind: 'piece' }; parts: { slab: brd_ }; renamed: brd_[] (default []) }
  export type Block, Section, Split, Fill, SplitSpacing
  export type FrameBlock = Extract<Block, { type: 'frame' }>
  ```
- `ModelSchema` gains `blocks: z.array(BlockSchema).default([])`. `makeEmptyModel` writes `doc_version: 3`.
- New ops:
  - `{ op: 'set_block'; block: Block }` adds, or replaces by id.
  - `{ op: 'remove_block'; id: blk_ }`.
- In `invertOne`:
  - `set_block` inverts to the previous record, or to `remove_block` if the block was new;
  - `remove_block` inverts to `set_block` of the old record.
- An anchor `{of:'blk_…', at}` resolves to the block's box. In build 1, `box.kind` is always `'piece'`, so it resolves to the piece's box. An unknown block gives `RULE_UNKNOWN_ANCHOR`.
- `blockRefusals(before: Model, after: Model): string[]` (`rules/blocks/validate.ts`) checks the end state of the batch. It refuses when:
  - a named board, opening or number is missing;
  - a board appears twice across all blocks;
  - a section has neither or both of `split` and `fill`;
  - `sections.length !== dividers.length + 1`;
  - `'set'` spacing has more than one divider;
  - a panel fill's board is not `kind:'panel'`, or a glass fill's board is not `kind:'glass'`.

  Messages:
  - a board in `before`'s block that is gone from `after`: `` `${name} is part of the door's layout: pick it on the door and use Remove there.` ``
  - anything else: `` `The door's layout names ${id}, which isn't in the piece.` ``

- [ ] **Step 1: Write the failing tests** in `blocks.test.ts`:
  - `'a frame block parses, round-trips, and an old doc without blocks loads with blocks []'`.
  - `'set_block then remove_block, both invert'`: apply each, then apply `invertOps(ops, before)`, and the model deep-equals `before`.
  - `'removing a board the block names is refused in shop words'`: `remove_board` of a divider without a `set_block` gives an error containing "is part of the door's layout".
  - `'a block anchor resolves to the piece box'`: a board `at mine 'min' to {of: blk, at:'min'}` sits at 0.
  - `'two sections both filled and split are refused'`, `'set spacing with two dividers is refused'` and `'a panel fill on a non-panel board is refused'`.
  - `'glass is a board kind'`: `BoardSchema.parse({…kind:'glass'})` passes.
- [ ] **Step 2: Run the tests.** Run `vitest run src/rules/blocks`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use `z.lazy` for the recursive section. Export everything from `rules/blocks/index.ts` and from `src/index.ts`.
- [ ] **Step 4: Run the tests.** Run all core tests, then build core and typecheck. Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): block records on the model"`.

---

### Task 4: Tenons that would meet inside a part

**Files:**
- Create: `packages/core/src/rules/tenons.ts`, `packages/core/src/rules/__tests__/tenons.test.ts`
- Modify:
  - `rules/evaluate.ts`: call `tenonsMeet` after placement, and add `RULE_TENONS_MEET`;
  - `geometry/jointLayout.ts`: expose each mortise's world box in `MTLayoutSummary` if it is not already there.

**Interfaces:**
- Produces `tenonsMeet(model: Model): RuleError[]`. For each board, it takes every enabled, blind `mortise_tenon` joint where the board is the mortised one (`a`) and gets its mortise box from `jointLayout`. Any two boxes from different joints that overlap with positive volume give one error, whether the tenons come from opposite edges or the same edge (door design §5.4). A twin tenon's two mortises belong to one joint and never count. The error has `boards: [a, b1, b2]` and `joints: [j1, j2]`, with msg `` `The tenons from ${b1} and ${b2} would meet inside ${a}: make ${a} wider or the tenons shorter (each ${fmtInches(max)} or less).` `` Here `max` is the largest equal length that leaves no overlap, rounded down to 1/16.
- Stubs and loose tenons count too; through tenons are exempt.

- [ ] **Step 1: Write the failing tests:**
  - `'two blind tenons from opposite edges of a 3″ rail, 1 1/2″ each, meet'`: the error, with "each 1 3/8″ or less".
  - `'1 3/8″ each leaves room: no error'`.
  - `'two tenons from the same edge whose mortises overlap meet'`.
  - `'a twin tenon does not meet itself'`.
  - `'tenons into different parts never meet'`.
  - `'the golden doors have none'`: all three current starters give no error.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): refuse tenons that would meet inside a part"`.

---

### Task 5: How I build: the shop's defaults

**Files:**
- Create: `packages/core/src/shop.ts`, `packages/core/src/__tests__/shop.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- Produces:
  ```ts
  export const ShopDefaultsSchema = z.object({
    joints: z.object({
      tenon_t_fraction: z.number().gt(0).lt(1).default(1 / 3),     // of the stock thickness, to the nearest 1/16
      tenon_len_fraction: z.number().gt(0).lte(1).default(0.6),    // of the stile width, rounded down to 1/16
      double_tenon_over: z.number().positive().default(6),         // a new rail wider than this gets double tenons
      divider_tenon_clear: z.number().nonnegative().default(0.25), // gap left between tenons meeting from both sides
    }).strict().default({}),
    doors: z.object({
      mullion_w: z.union([z.literal('stile'), z.number().positive()]).default('stile'),
      glass_held: z.enum(['rout_after', 'rabbet_first', 'in_groove']).default('rout_after'),
      glass_t: z.number().positive().default(0.125),
      glass_clear: z.number().nonnegative().default(0.0625),       // each side
      panel_cut_at: z.enum(['dry', 'mid', 'humid']).default('dry'),
    }).strict().default({}),
  }).strict()
  export type ShopDefaults = z.infer<typeof ShopDefaultsSchema>
  export const SHOP_DEFAULTS: ShopDefaults
  export function tenonLenRule(shop: ShopDefaults): NumberRule        // down16(fraction × stile_w)
  export function tenonThickRule(shop: ShopDefaults): NumberRule      // near16(fraction × size.2)
  export function dividerTenonRule(shop: ShopDefaults, intoWidths: string[]): NumberRule
      // down16(min(tenon_len, (min(intoWidths…) − clear) ÷ 2))
  export function mullionWidthRule(shop: ShopDefaults): NumberRule    // {n:'stile_w'} or the fixed value
  ```

- [ ] **Step 1: Write the failing tests:**
  - `'defaults parse from {}'`, with the values above.
  - `'a partial object keeps the other defaults'`.
  - Unknown keys are refused.
  - Each rule builder's `evalNumberRule` on the pocket door (stile 5, rails 5, 1¾ thick):
    - tenon length `3`;
    - tenon thickness `0.5625`;
    - divider tenon into the 5″ rails `2.375`;
    - mullion width `5`.
  - `ruleText` of `dividerTenonRule(SHOP_DEFAULTS, ['top_rail_w','mid_rail_w'])` reads "the smaller of tenon length and (the smaller of top rail width and middle rail width − 1/4″) ÷ 2, rounded down to 1/16″".
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): How I build shop defaults and their rules"`.

---

### Task 6: The Frame block: making a door, sections, roles and names

**Files:**
- Create:
  - `packages/core/src/rules/blocks/frame.ts`, `names.ts`;
  - `packages/core/src/rules/blocks/__tests__/frame.test.ts`, `names.test.ts`;
  - `packages/core/src/rules/blocks/__tests__/helpers.ts`. It holds three helpers:
    - `change(m, ops)`: validate, apply, and throw on a refusal;
    - `roundTrip(m, ops)`: apply the ops, then apply `invertOps(ops, m)`, and expect the result to deep-equal `m` (rev aside);
    - tests take stable ids from `seqIds` (below).
  - `packages/core/src/rules/blocks/__tests__/legacy/`: frozen copies of today's `THREE_PANEL_DOOR_OPS`, `SHAKER_CABINET_DOOR_OPS` and `SLAB_DOOR_OPS` files, used only as test input. Tasks 6, 7 and 10 compare against them, because Task 11 replaces the starters.
- Modify: `rules/blocks/validate.ts`. `blockRefusals` also refuses a divider that isn't anchored to its own section. Along its length it must span its section's two bounds across the split. Across, it must be placed by `divide` between the other two bounds, or by `at` to the block's box for a `'set'` split. Message: `` `The door's layout puts ${name} in a section it isn't fixed to.` ``

**Interfaces:**
- Consumes: Tasks 1, 2, 3 and 5.
- Produces:
  ```ts
  export type IdMaker = (prefix: 'brd_' | 'jnt_' | 'opn_' | 'egv_' | 'blk_' | 'sec_') => string
  export const randomIds: IdMaker                    // uses the make*Id helpers
  export function seqIds(tag: string): IdMaker       // brd_<tag>_1, brd_<tag>_2, … (per prefix); for starters and tests
  export type FrameDoorSpec = {
    name: string; size: [number, number, number]; species: string
    numbers: { stile_w: number; top_rail_w: number; bottom_rail_w: number; panel_t: number; groove_d: number; groove_w: number }
    joint: 'mt' | 'stub'                             // the door's rail joint; 'mt' makes tenon_len / tenon_t numbers from How I build rules
    through?: boolean
  }
  export function makeFrameDoorOps(spec: FrameDoorSpec, shop: ShopDefaults, ids?: IdMaker): Op[]
  export function makeSlabDoorOps(spec: { name: string; size: [number, number, number]; species: string; strips?: number }, ids?: IdMaker): Op[]
  export function frameBlock(model: Model): Extract<Block, { type: 'frame' }> | null   // the model's frame, if any
  export function findSection(block: FrameBlock, id: string): { section: Section; parent: Section | null; index: number } | null
  export type SectionBounds = { left: string; right: string; bottom: string; top: string }   // board ids
  export function sectionBounds(block: FrameBlock, id: string): SectionBounds
  export type BlockPartRole =        // named apart from the web's own PartRole (Task 14)
    | { role: 'stile'; side: 'left' | 'right' } | { role: 'rail'; which: 'top' | 'bottom' }
    | { role: 'divider'; dir: 'rails' | 'mullions'; section: string; index: number }
    | { role: 'panel' | 'glass' | 'stop'; section: string }
  export function partRoles(block: Block): Map<string, BlockPartRole>
  export function sectionWords(block: FrameBlock, sectionId: string): string   // "top section", "left section, upper section", "" for the root
  export function partNames(model: Model, block: Block): Record<string, string>
  export function nameOps(model: Model, pending: Op[]): Op[]   // update_board names that change once `pending` applies (renamed parts never)
  ```
- **`makeFrameDoorOps`** writes the following, in order:
  - `set_piece_size`;
  - the numbers, each with `block` set to the new block id;
  - stile left, then stile right as a mirror;
  - the top and bottom rails, spanning between the stiles and grooved on their inner edge;
  - one `rect` opening `"Panel"` bounded by the four parts;
  - a panel that `fills` it, with grain along its longer side and `panel_fit.cut_at` from `shop.doors.panel_cut_at`;
  - four joints: haunched mortise and tenon, or stubs;
  - `set_block` with `root: { id, split: null, fill: { kind: 'panel', board, opening } }`.

  The rails' joints follow the existing starters: top and bottom rail haunch `'square'`. A rail wider than `shop.joints.double_tenon_over` gets `twin: true`. `'mt'` doors link `params.depth → tenon_len` and `params.thickness → tenon_t`; these numbers follow `tenonLenRule` and `tenonThickRule`, with `source: 'how_i_build'`. The spec's numbers get `source: 'piece'`.
- **`partNames` rules** (door design §5.2):
  - **Stiles:** "Left stile" and "Right stile". When a `butt_hinge` placement is on one stile, it is "Hinge stile" and the other is "Lock stile".
  - **Rails:** "Top rail" and "Bottom rail".
  - **Rail dividers:**
    - On a door taller than 60″, a divider whose centre is 30″–42″ from the bottom is "Lock rail" and the others are "Intermediate rail".
    - Otherwise they are "Middle rail".
    - When two parts share a name, they are numbered from the top: "Middle rail 1".
  - **Mullions:** "Mullion".
    - When the door has more than one mullion group, add the section words: "Mullion, top section".
    - Several in one group are numbered from the left.
  - **Panels, glass and stops:** "Panel", "Glass" and "Glass stop", with section words when there is more than one of that kind.
  - **Section words** (each followed by "section"):
    - a child of a rails split is "upper" or "lower" for 2 rows; "top", "middle" or "bottom" for 3; otherwise "row N from the top";
    - a child of a mullions split is "left" or "right" for 2 columns; "left", "middle" or "right" for 3; otherwise "column N from the left";
    - nested words run from the outside in, joined with ", ": "top section, left section".
  - A board in `renamed` keeps its own name.

- [ ] **Step 1: Write the failing tests:**
  - In `frame.test.ts`:
    - `'makeFrameDoorOps builds the Shaker cabinet door exactly'`. Spec: 15×30×0.75 cherry, stile and top rail 2.25, bottom rail 2.75, panel 0.25, groove 0.375 × 0.25, joint `'stub'`. Its `generateCutlist` rows and the panel's `fitPanel` equal the legacy Shaker door's, compared by rows, not ids.
    - `'its block record names every part and the opening'`.
    - `'sectionBounds of the root is the stiles and rails'`.
    - `'a wide bottom rail starts with double tenons'`. A 42×80 `'mt'` door with a 10″ bottom rail gets `twin` on the bottom joints and not on the top joints.
  - In `frame.test.ts`, also `'a divider anchored outside its section is refused'`: hand-write a `set_block` naming a mullion whose span runs to the stiles while it sits in the top section. The msg contains "in a section it isn't fixed to".
  - In `names.test.ts`, each rule above. A passage door gets "Lock rail" for a rail centred at 36″. A hinge on the left stile gives "Hinge stile" and "Lock stile". Two mullion groups get "Mullion, top section". A renamed part keeps its name. `nameOps` emits only the changed names.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): the Frame block, its sections, roles and names"`.

---

### Task 7: Splitting a section

**Files:**
- Create: `packages/core/src/rules/blocks/split.ts`, `packages/core/src/rules/blocks/__tests__/split.test.ts`

**Interfaces:**
- Consumes: Task 6.
- Produces:
  ```ts
  export function splitSection(model: Model, blockId: string, sectionId: string, dir: 'rails' | 'mullions',
                               count: number, shop: ShopDefaults, ids?: IdMaker): Op[]
  export function setSplitCount(model: Model, blockId: string, sectionId: string /* the split section */, count: number,
                                shop: ShopDefaults, ids?: IdMaker): Op[]      // count 0 → removeSplit
  export function removeSplit(model: Model, blockId: string, sectionId: string): Op[]
  ```
- Every function returns `[]` when nothing would change and never throws. A refusal comes from `validateOps` on the batch.
- **`splitSection`** on a filled section writes the following, in order:
  1. Remove the section's fill: the panel, or the glass and its stops, then its opening.
  2. New numbers, if they are missing:
     - **Rails:** the root rails split uses `mid_rail_w` (label "Middle rail width", group "Frame"). Other rail splits use `div_w_<k>`, label `` `Middle rail width, ${sectionWords}` ``, following `{n:'mid_rail_w'}` or `{n:'stile_w'}` when the door has none.
     - **Mullions:** `div_w_<k>`, label `` `Mullion width, ${sectionWords}` ``, following `mullionWidthRule(shop)`.
     - `div_tenon_<k>`, label `` `Divider tenon length, ${sectionWords}` `` (group "Joints"), following `dividerTenonRule(shop, widths of the two parts it enters)`. Only when the joint has a tenon length (not stubs or butts).
     - A number made from `mid_rail_w` or `stile_w` gets `source: 'piece'`; one made from a How I build rule gets `source: 'how_i_build'`.
  3. `count` divider boards:
     - species and grain from the door (along their length);
     - dims along their length 1;
     - `dims.w` linked to the width number;
     - z spans the piece;
     - the long axis spans between the section's two bounds, across the split direction;
     - placed by `divide {index: k, count, spacing: {kind:'even'}}` between the other two bounds;
     - grooves on both long edges, linked to `groove_d` and `groove_w`.
  4. Two joints per divider, following the door's own joinery (door design §5.4). Copy the joint kind and params of the door's existing rail dividers if it has any, else of the top rail's joint, then set `haunch:'none'` and drop `twin`. A stub door gets stub-tenoned mullions; a loose-tenon door gets loose tenons.
     - An end that goes into a stile gets `tenon_len` and `tenon_t`.
     - An end that goes into a divider, or into a top or bottom rail when the divider is a mullion, gets `div_tenon_<k>`, is blind, and has `through:false`.
     - A rail divider wider than `double_tenon_over` gets `twin:true` on the ends into stiles.
  5. `count+1` rect openings and panels, one per new section:
     - each panel copies the removed panel's `kind`, species, `panel_fit`, `glue_up` and links;
     - grain runs along each panel's longer side.

     A section that held glass gives panels; glass is set again with Task 9's edit.
  6. `set_block` with the section now `split` (`spacing {kind:'even'}`, `width`, `tenon`, and the new child sections each filled).
  7. `nameOps`.
- **`setSplitCount`** adds or removes dividers at the end of the split, opposite its `from` side. It rewrites every divider's `divide.count`, and adds or removes the matching sections, openings and panels and their joints. A removed child section that was itself split is removed with everything inside it.
- **`removeSplit`** removes the dividers, their joints, the child sections (recursively), their openings and panels, and the split's numbers that nothing else uses. It then puts back one opening and one panel as in step 5.

- [ ] **Step 1: Write the failing tests:**
  - `'layout A: one mullion in a one-panel door'`: the Shaker door plus `splitSection(root, 'mullions', 1)` gives 2 panels, the mullion centred in x, `div_w_1` following `stile_w` (2.25), stub joints, and nothing refused. Changing the width to 18 keeps the mullion centred and both panels follow.
  - `'the pocket door from one panel: two middle rails'`: a `'mt'` 42×80 door with `bottom_rail_w` 10, `top_rail_w` 5, `stile_w` 5 and `mid_rail_w` 5, plus `splitSection(root, 'rails', 2)`. Its cut list rows and panel `fitPanel` equal the legacy three-panel door's, which are the golden values in door.golden.test.ts "three-panel door, 42 x 80".
  - `'layout B: two rails, then a mullion in each section'` (via three `splitSection` calls): 6 panels, and the mullion tenons into the middle rails follow `div_tenon` (2 3/8″). No `RULE_TENONS_MEET`.
  - `'layout C: a mullion in the top section only'`.
  - `'setSplitCount 2 → 3 → 1 and back'`: panel counts 3, 4, 2; `roundTrip` equal at each step.
  - `'removing a split with a nested split inside'`: everything inside goes and the door is back to one panel. `roundTrip` restores it exactly.
  - `'too many: refused in words, door unchanged'`: a split that would pass 100 boards gives `RULE_TOO_MANY_BOARDS` from `validateOps`.
  - `'five mullions in a 12″ cabinet door'`: `RULE_DIVIDE_TOO_SHORT`.
  - `'narrowing a middle rail keeps mullion tenons from meeting'`: setting `mid_rail_w` to 2 shrinks `div_tenon` and gives no `RULE_TENONS_MEET`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): split a door section with rails or mullions"`.

---

### Task 8: Positions, spacing and "the same in the other panels"

**Files:**
- Create: `packages/core/src/rules/blocks/arrange.ts`, `packages/core/src/rules/blocks/__tests__/arrange.test.ts`

**Interfaces:**
- Consumes: Tasks 6 and 7.
- Produces:
  ```ts
  export function setDividerPosition(model: Model, blockId: string, dividerId: string, centre: number,
                                     shop: ShopDefaults, ids?: IdMaker): Op[]
  export function spaceEvenly(model: Model, blockId: string, dividerId: string): Op[]
  export function setSplitSpacing(model: Model, blockId: string, sectionId: string, spacing: Spacing): Op[]
  export function sameInSiblings(model: Model, blockId: string, sectionId: string /* a split section */,
                                 shop: ShopDefaults, ids?: IdMaker): Op[]
  export function siblingsToMatch(model: Model, blockId: string, sectionId: string): string[]  // filled sibling section ids
  ```
- **`setDividerPosition`** measures `centre` from the door's bottom edge (rails) or left edge (mullions).
  - **A split with one divider:** its spacing becomes `{kind:'set', at: 'pos_<k>'}`. The new number is labelled `` `${name}, centre from the ${bottom|left}` `` (group "Frame"). The divider's rule becomes `at {mine:'mid', to:{of: blk, at:'min'}, offset}` with `place.<axis>.offset` linked to it.
  - **A divider in a split with several (door design §5.3, option b):** every id is kept.
    1. The picked divider becomes its own one-divider `'set'` split.
    2. The dividers below or left of it become an even split nested in its first section, and those above or right become an even split in its second section. A side with none simply holds that side's sections.
    3. Every moved divider's `divide` rule and bounds are rewritten.
    4. Its joints are kept.
    5. Openings and panels are kept where their sections survive, with their anchors rewritten.
- **`spaceEvenly`** turns a `'set'` split back to even.
  - If both of its child sections are splits in the same direction, with the same width number and the same joint kind, they flatten back into one even split of all the dividers, ids kept.
  - Otherwise it becomes an even split of one.
- **`sameInSiblings`** applies the same `splitSection(dir, count)` to every sibling section that is still filled. The siblings share the same width number. Tenon numbers are made per group as Task 7 does.
- **`setSplitSpacing`** rewrites every divider's `divide.spacing` for `even`, `graduated` or `openings`. Build 1's UI uses only `even`; graduated and openings are for drawer banks in build 2.

- [ ] **Step 1: Write the failing tests:**
  - `'set the lower of the pocket door's two middle rails to 36″'`:
    - both rails keep their ids;
    - the lower one's centre is at 36;
    - the upper one sits evenly between it and the top rail;
    - three panels are kept;
    - `roundTrip` equal.
  - `'space evenly again flattens back to the original'`: deep-equal to before `setDividerPosition`, apart from numbers removed.
  - `'six-panel: lock rail at 36, frieze rail at 60, a mullion in each row via sameInSiblings'`: 6 panels, no refusal.
  - `'siblingsToMatch lists only filled siblings'`.
  - `'graduated spacing on a 3-rail split puts the smallest opening at the top'`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): set a divider's position, space evenly, match the other panels"`.

---

### Task 9: Glass, held three ways

**Files:**
- Create: `packages/core/src/rules/blocks/fill.ts`, `packages/core/src/rules/blocks/__tests__/fill.test.ts`
- Modify:
  - `rules/schema.ts`: rect `OpeningSchema` gains `rabbet`;
  - `joint.ts`: `MortiseTenonParamsSchema` gains `step` and `step_face`;
  - `geometry/jointLayout.ts`;
  - `eval/joints/mortiseTenon.ts`;
  - `eval/solids.ts`: opening rabbet cutters;
  - `eval/evaluate.ts`;
  - `cutlist/cutlist.ts`: a `'glass'` row kind;
  - `cutlist/notes.ts`;
  - `geometry/preconditions.ts`, if a stepped shoulder needs a check.

**Interfaces:**
- Produces:
  ```ts
  export function setSectionFill(model: Model, blockId: string, sectionId: string,
      fill: { kind: 'panel' } | { kind: 'glass'; held: 'rout_after' | 'rabbet_first' | 'in_groove' },
      shop: ShopDefaults, ids?: IdMaker): Op[]
  // rect Opening gains: rabbet: { way: 'after' | 'first'; depth: numberName; width: numberName } | null  (default null)
  // MortiseTenonParams gains: step: number (≥0, default 0), step_face: 'front' | 'back' (default 'back')
  // CutlistRow.kind gains 'glass' (boardFeet 0, rough = finished, speciesName 'Glass', thicknessLabel e.g. "1/8 glass")
  ```
- **Numbers** a glass section uses are made if missing, with `block` set:
  - `glass_t` ("Glass thickness"), from `shop.doors.glass_t`, a value;
  - `glass_clear` ("Glass clearance"), a value;
  - `glass_rabbet_w` ("Glass rabbet width"), following `size.2 ÷ 2 + groove_w ÷ 2`. That runs from the back face to the groove's front wall;
  - `glass_seat` ("Glass seat"), following `groove_d − glass_clear`;
  - `stop_t` ("Glass stop thickness"), following `glass_rabbet_w − glass_t`.
- **The glass board** has `kind:'glass'` and the door's species id (the cut list ignores species for glass).
  - It uses an `axes` placement: x and y span the section's bounds with `extend` linked to `glass_seat` at both ends.
  - Its z is set by the way it is held:
    - the rabbet ways: `at {mine:'max', to:{of: blk, at:'min'}}`, offset linked to `glass_rabbet_w`;
    - `in_groove`: `at {mine:'mid', to:{of: blk, at:'mid'}}`.
  - `dims.t` is linked to `glass_t`.
- **Stops** are made for the two rabbet ways only: four boards of the door's species.
  - **Top and bottom stops:** x spans the section's left and right bounds with `extend` linked to `groove_d` at both ends; y is `at` the opening edge, outward, with `dims.w` linked to `groove_d`.
  - **Side stops:** y spans the section's bottom and top bounds; x is `at` the opening edge, outward, with `dims.w` linked to `groove_d`.
  - **All four:** z `at {mine:'min', to:{of: blk, at:'min'}}`, with `dims.t` linked to `stop_t`.
- **The opening's `rabbet`:**
  - `rout_after` gives `{way:'after', depth:'groove_d', width:'glass_rabbet_w'}`.
    - The evaluator carves one box per opening: the opening rect grown by `depth` on every side, and z from the back face to back + width. It cuts every board the box meets.
    - Note on each bounding board: `"Rabbet ${d} × ${w} on the back, routed after glue-up inside the glass opening; square the corners by hand."`
  - `rabbet_first` gives `{way:'first', …}`.
    - Each bounding part gets a box along its edge facing the opening, `depth` deep. Along the part, the box runs over the opening's side length plus the two neighbouring bounding parts' widths, clipped to the part. That makes it stop at a divider beyond which the part faces a panel.
    - Every mortise-and-tenon joint at the opening's corners gets `step` = the `groove_d` value with `step_face:'back'`. The tenoned part's back shoulder sits `step` further into its mate, filling the mate's rabbet.
    - The panel groove is left running. Where the part faces glass, the groove lies inside the rabbet; where it faces a panel, the rabbet has stopped, so the groove is what shows (door design §5.5).
    - Note: `"Rabbet ${d} × ${w} on the back before glue-up; long-and-short shoulders."`
  - Stops get the note `"Mitre the corners to fit."` and are drawn square.
  - `in_groove` gives `null`. When `groove_w > glass_t + 1/16`, the glass gets the note `"The groove is wider than the glass: bed it in glazing silicone."`
- **Switching** between panel, glass and the three ways is one batch: remove the old fill's boards and set the new. Numbers no other fill uses are removed.

- [ ] **Step 1: Write the failing tests:**
  - `'glass over panel, routed after'`: a 15×36×0.75 cherry stub door with a rail split of 1 set at centre 10, and the top section set to glass `rout_after`.
    - The cut list has a `'glass'` row of 1, sized opening + 2 × (0.375 − 0.0625) each way, `1/8 glass`, and 4 stop rows.
    - The rabbet note is on the four bounding parts.
    - The joints have no `step`.
  - `'rabbet first: stepped shoulders at the glass corners only'`: the top rail's and middle rail's joints get `step 0.375`, and the bottom rail's don't.
  - `'in the groove: no stops, no rabbet'`: the glass is sized opening + 2 × 0.3125. The silicone note appears with the ¼″ groove and ⅛″ glass.
  - `'switching panel → glass → each way → panel round-trips exactly'` (`roundTrip`).
  - `'stepped shoulder geometry'`: the `jointLayout` summary shows the back shoulder `step` further in than the front.
  - Add to `joints.golden.test.ts` a stepped-shoulder case, and update its snapshot deliberately.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): glass in a door section, held three ways"`.

---

### Task 10: Converting existing doors

**Files:**
- Create:
  - `packages/core/src/rules/blocks/convert.ts`;
  - `packages/core/src/rules/blocks/__tests__/convert.test.ts`, which builds its old doors from Task 6's `legacy/` op lists.

**Interfaces:**
- Produces:
  ```ts
  export function upgradeDoc(doc: unknown): { doc: Model; converted: 'frame' | 'slab' | 'none'; changed: boolean }
  ```
- Only docs with `doc_version < 3` change. They come back with `doc_version: 3` and `changed: true`; a doc already at 3 comes back as it is.
- **A frame door** is one the current `readDoor` logic would read. Port that recognition from `packages/web/src/designer/model/door.ts` into this file. The conversion does the following:
  - Stored docs may hold no copies (library items are saved without them), so first evaluate the old doc with today's rules to make them.
  - Each repeat copy of the middle rail, `<src>__<k>`, becomes an ordinary board with that same id and `generated: null`. Its rule becomes `divide {index:k, count, spacing:{kind:'even'}}` between the same anchors.
  - The source rail gets index 0.
  - The copies' joints `<jnt>__<k>` become ordinary joints with the same ids.
  - The `repeat_gaps` opening becomes `count+1` rect openings. The first keeps the old opening's id and the others get `<id>_<k>`.
  - The panel copies `<panel>__<k>` become ordinary panels filling them.
  - The `mid_rails` number is removed. Every other number gets `block` set.
  - A block record `blk_door` is written, with section ids `sec_root` and `sec_root_<k>`.
  - Hardware, names, notes and links are kept.
- **A slab door** gets a slab block.
- **Anything else** is left as it is, with `converted:'none'`.
- No random ids, so converting twice gives the same doc.

- [ ] **Step 1: Write the failing tests:**
  - `'the old three-panel starter converts with the same cut list and every old id'`. Build it from the legacy op list, then `upgradeDoc` it.
    - The rows are equal.
    - `brd_rail_mid__1` exists as an ordinary board.
    - The block has a root rails split of 2.
  - `'hardware on a former copy rail stays on it'`.
  - `'a pocket door whose middle rail was removed converts to one panel'`.
  - `'the old Shaker and slab starters convert'`.
  - `'free boards and a v1 doc come back unconverted, version bumped'`.
  - `'converting twice changes nothing'`.
  - `'a renamed rail keeps its name'`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all core tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): convert existing doors to the block form"`.

---

### Task 11: The new starter doors

**Files:**
- Modify:
  - `packages/core/src/rules/starters/index.ts`, `threePanelDoor.ts`, `shakerCabinetDoor.ts`, `slabDoor.ts`;
  - `packages/core/src/rules/__tests__/door.golden.test.ts`. Only the steps that change rail counts move to `setSplitCount` and `removeSplit`; every expected value stays.
- Create: `packages/core/src/rules/starters/layouts.ts` (the six new ones) and `packages/core/src/rules/__tests__/starters.test.ts`

**Interfaces:**
- Produces `buildStarterPieces(shop?: ShopDefaults): StarterPiece[]`. `StarterPiece` gains `key: string`, so it becomes `{ shelf: 'doors'; key: string; name: string; doc: Model }`. Each starter is built by running the Task 6–9 edit functions on an empty model with `seqIds(key)` for stable ids. Starter docs are `doc_version: 3`.

| key | name | spec |
|---|---|---|
| `three_panel` | Three-panel door | 42×80×1.75 white oak, mt; stile 5, top rail 5, bottom rail 10, middle rail 5, panel ½, groove ½ × ½; root rails split 2 |
| `shaker` | Shaker cabinet door | 15×30×0.75 cherry, stub; stile 2¼, top 2¼, bottom 2¾, panel ¼, groove ⅜ × ¼; one panel |
| `two_side` | Two panels side by side | 24×30×0.75 cherry, stub, Shaker numbers; root mullions split 1 |
| `four_panel` | Four-panel door | 32×80×1.75 white oak, mt; stile 4½, top 4½, bottom 9, middle 4½; root rails split 1, then a mullion via `sameInSiblings` |
| `five_panel` | Five-panel door | 32×80×1.75 white oak, mt; stile 4½, top 4½, bottom 9, middle 4; root rails split 4 |
| `six_panel` | Six-panel door | 36×80×1.75 white oak, mt; stile 4½, top 4½, bottom 9; lock rail set at centre 36, width 8; frieze rail set at centre 60 in the upper section, width 4½; a mullion in every row |
| `two_over_one` | Two over one | 24×30×0.75 cherry, stub, Shaker numbers; root rails split 1; a mullion in the top section |
| `glass_over_panel` | Glass over panel | 15×36×0.75 cherry, stub, Shaker numbers; rail set at centre 10; top section glass, held `rout_after` |
| `slab` | Slab door | as now |

- [ ] **Step 1: Write the failing tests** in `starters.test.ts`:
  - `'nine starters, in this order, each without refusals or rule errors'`.
  - `'each has a block (frame or slab)'`.
  - `'panel counts: 3,1,2,4,5,6,3,2 (glass over panel = 1 panel + 1 glass), slab 0'`.
  - `'six-panel lock rail centre at 36'`.
  - `'ids are stable between builds'`.
  - `door.golden.test.ts` keeps passing with unchanged expectations.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.** Keep the three old names exactly. The server and web find starters by name.
- [ ] **Step 4: Run all core tests,** then build core. Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(core): nine starter doors built from layouts"`.

---

### Task 12: Server: conversion at start, the new starters, How I build

**Files:**
- Create:
  - `packages/server/migrations/007_starters_and_glass.sql`: `ALTER TABLE library_items ADD COLUMN starter_key TEXT;`
  - `packages/server/src/lib/convertDocs.ts` and `convertDocs.test.ts`;
  - `packages/server/src/lib/howIBuild.ts`;
  - `packages/server/src/routes/howIBuild.ts` and `howIBuild.test.ts`.
- Modify:
  - `src/db.ts`: `REQUIRED_MIGRATIONS` gains 007, and `openDb` calls `convertDocs(db, dataDir)` after `runMigrations`;
  - `src/db.test.ts`: counts 6 → 7;
  - `src/lib/library.ts`: `seedStarterLibrary`;
  - `src/lib/library.test.ts`;
  - `src/index.ts`: `app.use('/api/how-i-build', howIBuildRouter)` beside the other routers.

**Interfaces:**
- Produces:
  - `convertDocs(db, dataDir): { models: number; snapshots: number; library: number }`;
  - `getHowIBuild(): ShopDefaults`;
  - `setHowIBuild(input: unknown): ShopDefaults`, which throws `LibraryError`-style `{status:400}` on a bad shape.
- Routes: `GET /api/how-i-build` returns `ShopDefaults`, and `PUT /api/how-i-build` with a full or partial `ShopDefaults` returns the saved whole.
- **`convertDocs`:**
  1. Find every doc in `models`, `model_snapshots` and `library_items` whose `doc_version < 3`. If there is none, return zeros and make no backup.
  2. Otherwise run `VACUUM INTO '<dataDir>/pre-convert-<ts>.db'` once, then, in one transaction, write `upgradeDoc(doc).doc` back.
  3. For `models`, also bump `rev` by 1 and set `updated_at`.
  4. Log the counts.
- **How I build storage:** the `settings` row `how_i_build` (JSON), parsed with `ShopDefaultsSchema`; missing means the defaults.
- **`seedStarterLibrary`**, guarded by the settings row `library_starters_version` (number):
  - **Below 2:**
    1. Delete `doors` items whose `starter_key IS NULL`, whose name is one of "Three-panel door", "Shaker cabinet door" or "Slab door", and whose `created_at = updated_at`. These are untouched old starters.
    2. Insert every starter from `buildStarterPieces(getHowIBuild())` whose key isn't present, with `starter_key`.
    3. Insert `STARTER_HARDWARE` only when the hardware shelf is empty.
    4. Set the version to 2.
  - **At 2 or above:** do nothing, so a deleted starter stays deleted.

- [ ] **Step 1: Write the failing tests:**
  - `'a database with old docs is converted once, with one backup'`. Insert an old three-panel doc as v2 into a model, a snapshot and a library item, then `openDb` twice.
    - One `pre-convert-*.db` file is made.
    - Every doc is at `doc_version` 3.
    - The model's `rev` went up by exactly 1.
  - `'a fresh database makes no backup'`.
  - `'old untouched starters are replaced by the nine; a user's saved door is converted, kept'`.
  - `'a deleted starter does not come back on restart'`.
  - In `howIBuild.test.ts`:
    - `'GET gives the defaults on a fresh db'`;
    - `'PUT a partial saves and GET returns the whole'`;
    - `'PUT an unknown key is 400 with a message'`.
  - The `db.test.ts` counts read 7.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all server tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(server): convert docs at start, nine starters, How I build"`.

---

### Task 13: Server: the connector's layout tools

**Files:**
- Modify: `packages/server/src/mcp/server.ts`, `packages/server/src/lib/modelService.ts` (a helper that runs an edit function and commits)
- Create: `packages/server/src/mcp/layout.test.ts`, using the pattern of `mcp/library.test.ts`

**Interfaces:**
- Produces `commitEdit(modelId: string, expectedRev: number, build: (m: Model, shop: ShopDefaults, ids: IdMaker) => Op[]): { status: number; result: OpResult } | null`, the same shape `applyOpsCommit` returns (null for an unknown model). It:
  1. loads the model;
  2. builds the ops with `getHowIBuild()` and `randomIds`;
  3. sends them through `applyOpsCommit`.

  An empty batch returns `OpResult` with `ok:true` and the note `"Nothing to change."`
- Tools. Every input has `model_id` and `expected_rev`, and every tool returns an `OpResult`.
  - `get_door_layout`: `{model_id}` returns a readable tree of sections with ids, fills, divider names and widths.
  - `split_section`: `{section_id, dir: 'rails'|'mullions', count}`.
  - `set_split_count`: `{section_id, count}`.
  - `remove_split`: `{section_id}`. The section becomes one panel again, with everything inside it removed.
  - `set_divider_position`: `{divider_id, centre_in}`.
  - `space_evenly`: `{divider_id}`.
  - `same_split_in_other_panels`: `{section_id}`.
  - `set_section_fill`: `{section_id, fill: 'panel'|'glass', held?}`.
  - `rename_part`: `{board_id, name}`. This updates the board's name and adds it to `renamed`.
  - `get_how_i_build`, and `set_how_i_build` (with `{patch}`).
- Descriptions are in shop words, and each names the edit it makes. For example: "Split a door panel (a section) into several with middle rails or mullions, spaced evenly. Use get_door_layout to find section ids." `get_door_layout` also names each split's width number, so Claude changes a split's width with `apply_model_ops` `set_number`; its description says so.
- The `apply_model_ops` description gains:
  - `set_block` and `remove_block` ("prefer the layout tools");
  - `set_number`'s `rule` and `follows`;
  - the `divide` rule;
  - `span.extend`;
  - the `glass` board kind.

- [ ] **Step 1: Write the failing tests:**
  - `'split_section makes layout B through the connector'`: three calls, then `get_door_layout` shows 6 panels.
  - `'a stale expected_rev is a 409 result'`.
  - `'rename_part keeps the name through a later split'`.
  - `'set_how_i_build then split uses the new mullion width'`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all server tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(server): connector tools for door layouts"`.

---

### Task 14: Web: the door read from its block

**Files:**
- Modify:
  - `packages/web/src/designer/model/door.ts`. `readDoor` reads `model.blocks`; frame and slab only. A model with no block is `null`, plain boards.
  - Every importer listed below, to the new `DoorRail` shape.
  - `designer/__tests__/fixtures.ts`: `starter(name)` covers all nine names.
  - The tests that construct or read rails.
- Test: `designer/__tests__/door.test.ts` (rewrite), plus the existing tests adapted.

**Interfaces:**
- Produces:
  ```ts
  export type RailWhich = 'top' | 'bottom' | 'divider'
  export interface DoorRail {          // a joint group: the top rail, the bottom rail, or one split's dividers
    key: string                        // 'top' | 'bottom' | the split's section id
    which: RailWhich
    dir: 'rails' | 'mullions'
    ids: string[]                      // boards in layout order
    joints: { left: string; right: string }[]   // per board: lo end, hi end (mullions: bottom, top)
    kind: JointKind; through: boolean; haunchLen: number | null
  }
  export type PartRole = 'stile' | 'rail' | 'mullion' | 'panel' | 'glass' | 'stop' | 'slab' | 'other'
  // DoorPart.which: RailWhich | 'left' | 'right' | null;  DoorPart gains section: string | null
  // Door gains: block: Block; groups: DoorRail[] (top, bottom, then each split in layout order) — `rails` is renamed `groups`
  export function railOf(door: Door, key: string): DoorRail | null
  ```
- Consumers to move to `key`, `groups` and `joints[i]` (from the code map):
  - `drawing/dims.ts`, `drawing/jointScene.ts`, `drawing/doorScene.ts`;
  - `model/doorOps.ts`: `jointKindOps`, `throughOps` and `haunchOps` act on every board's joints in the group. `removeMiddleRailOps`, `addMiddleRailOps` and `stepMiddleRailsOps` are deleted; their callers use Task 16's `useBlockEdit`.
  - `model/fixes.ts`, whose "Remove the middle rail" fix becomes `removeSplit`;
  - `model/jointFacts.ts`, `model/why.ts`, `model/cutView.ts`, `model/joinery.ts`, `model/storyStick.ts`, `model/hardwarePlace.ts`;
  - `screenStore.ts`, where `joint` holds a `key`;
  - `ui/Card.tsx`, `JointCard.tsx`, `JointBar.tsx`, `NumbersColumn.tsx`, `RailCard.tsx`, `Stage.tsx`, `useCommit.ts`, `HardwareCard.tsx`, `NoteEditor.tsx`, `PanelCard.tsx`, `StoryStick.tsx` and `transitions.ts`.
- **Cut-list row names** in `cutView` use `partNames` from core. A row whose boards share a name shows it once ("Mullion ×3"); otherwise the distinct names are joined with ", ".
- **The Numbers column's "Middle rails"** row reads the root rails split's divider count, and is "None" with "Add one" when there is none.
  - Its − / + calls `setSplitCount` and `splitSection` through Task 16's `useBlockEdit`. Until Task 16 lands, this task wires a minimal `useBlockEdit` in `designer/ui/useBlockEdit.ts`, with the signature given in Task 16.
  - The removal toast stays as `REMOVED_MID_TOAST`.

- [ ] **Step 1: Write the failing tests** in `door.test.ts`:
  - `'every starter reads: groups, parts, roles'`. The pocket door has groups `top`, `bottom` and the root split with 2 boards; the six-panel has the lock rail, frieze rail and 3 mullion groups.
  - `'a model without a block is null'`.
  - `'part roles: mullion, glass, stop'`.
  - `'cut row names: "Mullion" for three identical mullions'`.
- [ ] **Step 2: Run the tests.** Run `cd packages/web && corepack pnpm@9.15.9 exec vitest run src/designer`. Expected: FAIL.
- [ ] **Step 3: Implement,** and adapt the existing tests. Their expected behaviour on the pocket door, Shaker and slab is unchanged. Tests that used the repeat copies' `copyOf` now use the separate rails.
- [ ] **Step 4: Run all web tests and typecheck.** Expected: PASS, with the same count as before plus the new tests, minus tests deleted with the three middle-rail builders. List them in the report.
- [ ] **Step 5: Commit** with `git commit -m "refactor(web): the designer reads the door from its block record"`.

---

### Task 15: Web: How I build, the page and the data

**Files:**
- Create:
  - `packages/web/src/lib/howIBuildApi.ts`: `getHowIBuild(): Promise<ShopDefaults>` and `putHowIBuild(patch): Promise<ShopDefaults>`;
  - `packages/web/src/lib/useHowIBuild.ts`: `useHowIBuild(): { shop: ShopDefaults; loading: boolean; error: string | null; save(patch): Promise<void> }`, with a module cache. It falls back to `SHOP_DEFAULTS` until loaded or on error;
  - `packages/web/src/pages/HowIBuildPage.tsx`;
  - `packages/web/src/pages/__tests__/howIBuild.test.tsx`.
- Modify:
  - `src/router.tsx`: route `/how-i-build`, and an `AppTopbar` `NAV` entry "How I build" between Models and Settings;
  - `pages/SettingsPage.tsx`: a link "How I build: your joints and door defaults";
  - `ui/ModelMenu.tsx`: the item "How I build";
  - `designer/__tests__/harness.tsx`: GET and PUT `/api/how-i-build`, and a `MockedApis` entry.

**Interfaces:**
- Produces `useHowIBuild` and the page.
- The page has two sections, "Joints" and "Doors". Each row has a label, a control, and a line saying what it is used for. The copy is exact:

| Label | Control | Used for |
|---|---|---|
| Tenon thickness | fraction of the stock, 1/3 | "New mortise-and-tenon joints start this share of the stock's thickness, to the nearest 1/16″." |
| Tenon length | fraction of the stile, 0.6 | "New tenons into a stile start this share of the stile's width, rounded down to 1/16″." |
| Double tenons over | inches, 6″ | "A new rail wider than this starts with double tenons." |
| Gap between meeting tenons | inches, 1/4″ | "Tenons entering a mullion or middle rail from both sides stop this far apart." |
| Mullion width | segs "Same as the stiles" / inches | "New mullions start this wide." |
| Glass held by | segs "Groove, then rout" / "Rabbet first" / "In the groove" | "New glass sections start this way." |
| Glass thickness | inches, 1/8″ | "New panes start this thick." |
| Glass clearance | inches, 1/16″ | "Room left around a pane on each side." |
| Panels cut at | segs, with PanelCard's cut-at words | "New panels are sized for wood cut in this season." |

- Under the heading, the page says: "Changes here apply to parts you make from now on. Doors you've already drawn keep their numbers."
- A save failure shows `"Not saved: ${message}"`.

- [ ] **Step 1: Write the failing tests:**
  - `'the page shows the defaults and saves a change'`: Double tenons over is set to 7 and a PUT is made with `{joints:{double_tenon_over:7}}`.
  - `'a bad value is refused before saving'`: 0 or −1 for an inch value shows the parse message from `InlineInch`.
  - `'the nav has How I build'`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all web tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(web): How I build page"`.

---

### Task 16: Web: dividing a panel, and the divider card

**Files:**
- Create:
  - `packages/web/src/designer/ui/useBlockEdit.ts`, completing Task 14's minimal version;
  - `packages/web/src/designer/ui/DividerCard.tsx`;
  - `packages/web/src/designer/__tests__/divide.test.tsx`.
- Modify:
  - `designer/ui/PanelCard.tsx`: a "Divide this panel" section;
  - `designer/ui/Card.tsx`: a divider part shows `DividerCard`;
  - `designer/ui/RailCard.tsx`: keeps the top and bottom rails, and its joint buttons are reused by `DividerCard`;
  - `designer/ui/useCommit.ts`: after any accepted batch on a block model, append `nameOps`;
  - `designer.css`.

**Interfaces:**
- Produces `useBlockEdit(): (build: (model: Model, shop: ShopDefaults, ids: IdMaker) => Op[], opts?: { key?: string; toast?: string | ((ops: Op[]) => string | undefined) }) => boolean`. It runs the edit on the latest store model with `useHowIBuild().shop` and `randomIds`, then commits through `useCommit`.
- **`PanelCard`**, when not read-only, gains a `.ch` "Divide this panel" with `.btn` "Add a rail" and "Add a mullion". These are `splitSection(…, 'rails'|'mullions', 1)`.
- **`DividerCard({ data, door, group })`**, for a picked divider part. The section header is the part's name.
  - **The count row:** "Middle rails here" or "Mullions here", with a `.step` − and + (aria "One fewer middle rail here" / "One more middle rail here", and the mullion equivalents) calling `setSplitCount`.
    - Hidden for a `'set'` split, which instead shows the `.lnk` "Space evenly again" (`spaceEvenly`).
    - When − would remove a section that is itself split, a `.place` line under the row says so first: `` `− also removes the split in the ${sectionWords} panel.` ``
  - **"Width":** the split's width-number chip (`act.start(widthName, 'card')`) and the line "Every mullion here" or "Every middle rail here".
  - **"Spacing":** `.segs` "Even" / "Set".
    - "Set" commits `setDividerPosition` at the divider's current centre.
    - When set, it shows the chip for `pos_<k>`, with the line "Centre, from the bottom of the door" or "Centre, from the left of the door".
  - **"Joint":** the five joint buttons from `RailCard` (`jointKindOps` on this group).
  - **"Do the same in the other N panels":** shown when `siblingsToMatch` gives N > 0; runs `sameInSiblings`.
  - **The remove button:**
    - "Remove this mullion" / "Remove these N mullions" (the rail equivalents for rails). It runs `removeSplit`.
    - When a child section is itself split, the label says so (door design §5.3): `` `Remove these 2 mullions and the split in the ${sectionWords} panel` ``, or "…and the splits inside" when there are several.
    - Toast: "Removed: undo brings it back."
- **The Numbers column's "Middle rails"** uses `useBlockEdit` (Task 14).
- **Remote edits:** if the picked part is gone, `stillThere` in `designer/ui/useCommit.ts` clears the pick, the card and the close-up (existing behaviour); this task tests it for dividers.

- [ ] **Step 1: Write the failing tests** in `divide.test.tsx`, with the harness:
  - `'Add a mullion on the Shaker panel makes two panels and a mullion card'`: pick the panel, click "Add a mullion", then pick the mullion. Its card shows "Mullions here, 1" and the width chip 2 1/4″.
  - `'+ makes three panels; − back to one panel'`.
  - `'Set, then type 10 1/2: the mullion's centre moves; Space evenly again centres it'`.
  - `'Do the same in the other 2 panels makes layout B'`: on the three-panel door, add a mullion in the top panel, then click the button. 6 panels.
  - `'the remove button and − warn about a split inside'`: on layout B, the middle rails' card reads "Remove these 2 middle rails and the splits inside".
  - `'five mullions in the Shaker door is refused: Not changed, door unchanged'`.
  - `'Claude removes the picked mullion: the card closes and the changed toast shows'`: `api.serverEdit(removeSplit ops)`.
  - `'phone: no Divide, no divider controls'`.
  - `'one undo after each edit restores the drawing'`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all web tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(web): divide a panel; the divider card"`.

---

### Task 17: Web: glass on the card and in the cut list

**Files:**
- Create: `packages/web/src/designer/ui/GlassCard.tsx`, `packages/web/src/designer/__tests__/glass.test.tsx`
- Modify:
  - `designer/ui/PanelCard.tsx`: "Holds";
  - `designer/ui/Card.tsx`: a glass part shows `GlassCard`;
  - `designer/ui/CutPanel.tsx`: the glass row group;
  - `designer/model/cutView.ts`;
  - `designer/drawing/doorScene.ts`: glass drawn as a pale blue-grey translucent pane (`fill: var(--dz-glass)`, a new custom property `#cfe0e6` at 0.6 opacity), with stops drawn as wood.

**Interfaces:**
- **`PanelCard`** gains `.ch` "Holds" with `.segs` "Panel" / "Glass". "Glass" calls `setSectionFill(…, {kind:'glass', held: shop.doors.glass_held})`.
- **`GlassCard`** has the title "Glass" plus section words, and a `.sub` with `"${w} × ${h}, ${t} glass"` from the evaluated board. It has:
  - `.ch` "Holds" with "Panel" / "Glass";
  - `.ch` "Held by" with `.segs` "Groove, then rout" / "Rabbet first" / "In the groove";
  - a `.place` line:
    - rout after: "Grooved like a panel. After glue-up, rout the back of the groove away and square the corners.";
    - rabbet first: "Rabbeted before glue-up. The rails get long-and-short shoulders.";
    - in the groove: "Set in the groove. It can't be replaced without taking the door apart.".
- **The cut list** gets a "Glass" group under the wood rows, with no board feet: qty, size, and `"1/8 glass"`.

- [ ] **Step 1: Write the failing tests:**
  - `'Glass on the Shaker panel: a glass card, a Glass row, four stop rows'`.
  - `'Rabbet first adds the long-and-short note to the rails' rows'`.
  - `'In the groove: no stops'`.
  - `'Panel again round-trips; one undo per change'`.
  - `'phone: the glass card reads, with no Holds or Held by controls'`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all web tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(web): glass in a door section"`.

---

### Task 18: Web: names, rename, rules in the why popover, joint order, story stick

**Files:**
- Create: `packages/web/src/designer/ui/RenamePart.tsx`, `packages/web/src/designer/__tests__/names.test.tsx`
- Modify:
  - `designer/ui/Card.tsx`: `PartCard` gets the `.lnk` "Rename" under its title, which opens `RenamePart`;
  - `designer/ui/WhyPopover.tsx` and `designer/model/why.ts`: number rules;
  - `designer/ui/JointBar.tsx`: "Next joint" walks `door.groups` in order;
  - `designer/model/storyStick.ts` and `designer/ui/StoryStick.tsx`: rails along the stile, and each mullion group along the rail it meets;
  - `designer/ui/StageLabels.tsx`: names on the drawing come from the board names (already the case; verify).

**Interfaces:**
- **`RenamePart`** is an inline text input with Save and Cancel.
  - Save sends `update_board {name}` plus `set_block` with the id added to `renamed`, in one batch.
  - An empty name is refused locally with "A part needs a name." The phone hides it.
- **The why popover, for a number that follows a rule:** "Follows: ${ruleText}." with the computed value.
- **For a number with a rule that you typed:** "Yours. Its rule would give ${frac(value)}: ${ruleText}." with the `.lnk` "Follow the rule again" (`set_number {name, follows:true}`).
- **Where it started** (furniture design §5.5), a second line from the number's `source`:
  - `how_i_build`: "From How I build.";
  - `piece`: "From this door's own numbers.";
  - `block`: "The door's built-in starting value.";
  - `null`: no line.

- [ ] **Step 1: Write the failing tests:**
  - `'rename the left stile; a later split keeps the name; the cut list shows it'`.
  - `'tenon length shows its rule; typing 2 1/2 makes it yours; Follow the rule again brings 3 back'` (pocket door). The popover also reads "From How I build."
  - `'Next joint walks top, bottom, then each split'`.
  - `'the story stick lists the mullion along its rail'`.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all web tests.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(web): rename parts; number rules in the why popover"`.

---

### Task 19: The acceptance walk, and the docs

**Files:**
- Create: `packages/web/src/designer/__tests__/layouts.acceptance.test.tsx`
- Modify:
  - `AGENT_HANDOFF.md` (repo root): blocks, layout edits, How I build, conversion;
  - `docs/tenon-spec-v0.4.md`: the ops table gains `set_block`, `remove_block`, `set_number` rule and follows, `divide`, `span.extend`, the `glass` kind and the opening `rabbet`;
  - `docs/superpowers/specs/2026-12-16-door-layouts-design.md` §9, ticked by the walk.

**Interfaces:**
- Consumes everything above.

- [ ] **Step 1: Write the acceptance test.** One `it` per door design §9 item, through the UI only, starting from the harness library with the nine starters:
  1. Start the Shaker door on an empty piece and add one mullion. Type 18 into the width: the mullion stays centred and both panels follow (the cut-list panel width changes).
  2. Start the three-panel door. Add a mullion in the top panel, then "Do the same in the other 2 panels": 6 panels.
  3. Start a one-panel door, add a middle rail, then add a mullion in the top section only.
  4. Start the six-panel door. The lock rail's card shows "Set" and centre 36.
  5. Start "Glass over panel". Switch the glass through all three ways: the cut list changes as Task 17's tests say.
  6. Undo every step back to the start, then redo all of them: the drawing and cut list match at each end.
  7. `api.serverEdit` of a `split_section`-equivalent batch from core (`splitSection`) appears on screen.
  8. A converted old pocket door (`upgradeDoc` of the legacy starter) opens with its middle rails as separate parts and the same cut list.
  9. The coverage map's glass-front cabinet door: start the Shaker door, set its panel to Glass, and hang it on two butt hinges from the hardware tray. The cut list has the glass, four stops and the hinges.

  Every step asserts no refusal, no "NaN" anywhere in the document, and no console error.
- [ ] **Step 2: Run the test.** Run `vitest run src/designer/__tests__/layouts.acceptance.test.tsx`. Expected: PASS. If a step fails, fix it in the task that owns the code and re-run.
- [ ] **Step 3: Run everything.** Build core, typecheck all three packages, then run the core, server and web suites. Then `git checkout --` the golden snap and `rm -rf packages/server/-p`.
- [ ] **Step 4: Update the docs** listed above.
- [ ] **Step 5: Commit** with `git commit -m "test(web): door layouts acceptance walk; docs"`.
