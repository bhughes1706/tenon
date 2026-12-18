# Build 2a (a kitchen cabinet): build notes

Plan: docs/superpowers/plans/2026-12-17-build-2a-cabinet.md (22 tasks, plus Task 18b, added while building)
Spec: docs/superpowers/specs/2026-12-17-cabinets-design.md (binding); background: 2026-12-16-furniture-knowledge-design.md, 2026-12-16-coverage-map.md, and build 1's plan and notes
Branch: `cabinets`, off main a2223bf (the plan commit). Not pushed, not merged, not deployed. Live is build 1 (b528a7d).

The build ran subagent-driven, in place on `cabinets`, as build 1 did. One agent built each task and another reviewed it, with fix rounds where the review asked for them. A fix that came after a task was finished reopened that task (Task 9, once). This file keeps every decision made on Brian's behalf (the rulings) and every small issue set aside for later (the deferred minors). They come from the working ledger, `.superpowers/sdd/2026-12-17-build-2a-cabinet/progress.md`. The whole-branch review came next. Its findings and its fix wave are in the last section, "Final review", so this file is added to, not rewritten.

## Summary

Brian can start a face-frame kitchen cabinet from the Cases shelf and change it on the drawing. A cabinet is one piece made of blocks:
- a plywood case on a toe-kick base;
- a face frame;
- doors, pairs, drawers and fixed fronts in the face frame's openings;
- adjustable shelves inside the case.

How it works:
- **Boxes and numbers.** A block has its own box, measured from the piece, another block or an opening. Its numbers are its own: the face frame's stile width and a door's are two numbers.
- **Drawer boxes** are sized from their opening and their slide. Hinges and slides are Hardware shelf entries, with clearances that can be edited.
- **Slide supports and spacers** follow the case.
- **The cut list** is grouped by block ("Case", "Face frame", "Door ×2", "Drawer, upper"), with the hardware, its cost and the block's notes.

Server:
- seeds five starter cabinets and four hardware entries;
- builds a built-in starter fresh from How I build when he starts one;
- adds migration 008 (¼″ plywood), the Hardware page's routes and the connector's cabinet tools.

Screen:
- cards for the opening, the drawer, the case and the face frame;
- numbers by block;
- a Fronts toggle;
- the cut list by block;
- the Hardware page, and the Cases and Drawers topics on How I build;
- the cabinet's Wood (Task 18b).

Stored doors are not converted and cut the same.

## Where it ended

- Tasks 1–21 and 18b are done and reviewed clean. The ledger has each task's fix rounds.
- Task 22, the acceptance walk, these notes and "Deploying build 2a" in AGENT_HANDOFF.md, adds:
  - a test-only harness fix (4862e68, naming Task 18);
  - one commit for the test, these notes and the deploy steps.

  No app code needed a fix.
- **Tests at the end** (head 4862e68 plus Task 22's commit):

  | Check | Result |
  |---|---|
  | core | 1076 passed / 1 skipped (55 files) |
  | server | 217 passed (16 files) |
  | web, run on its own | 1251 passed (56 files) |
  | typecheck, all three | clean |
  | web build | clean; Vite's usual chunk-size warning only |
  | server build | tsup clean, then the migrations step fails on Windows as always; 001–008 copied into `dist/migrations` by hand |

- **The acceptance walk** is `packages/web/src/designer/__tests__/cabinet.acceptance.test.tsx`, two tests:
  - "1–7a" walks items 1–7 and 7a of spec §10 on one job with four empty pieces.
  - "7b" saves a door from a cabinet as a style and hangs it in B36's pair.
  - Items 8 and 9 are covered elsewhere, as the file's header says:
    - 8 by the server's `cabinetTools.test.ts` 'make a sink base';
    - 9 by core's `door.golden.test.ts`, Task 3's starter documents, and Task 15's stored-door tests.
- **Test output.** The acceptance file prints nothing. The whole web suite prints three known act() warnings:
  - `cabinetCards.test.tsx` (DoorsSelect and DrawerCard, a Task 18 minor);
  - `phone.test.tsx` (TopBar, from before this build);
  - `numbers.test.tsx` "Escape … closes one thing at a time" (NumbersColumn). This one also predates this build: it prints the same with the harness as it was before Task 22. The ledger hadn't listed it.

## What the acceptance walk found (Task 22)

**One harness gap, fixed in 4862e68 (naming Task 18).**
- Task 18 gave the harness's fake `saveToLibrary` the `block_id` the door's card sends, but the fake still stored the whole cabinet.
- 7b's "Save this door as a new style" then put a cabinet on the Doors shelf. Its Door style pick was refused: "That library entry is a cabinet, not a door: pick a door from the Doors shelf."
- The fake now takes the door out with core's `extractDoor` and shelves it as the server's `doorOut` and `shelvedDoc` do. It refuses a block that is no door in the server's words.
- Test-only. The app was right.

**Where the engine's words or figures differ from the plan's, the walk uses the engine's.** The rulings that decided them are below.
- **Section words.** A two-section split says "upper" and "lower" (Tasks 12 and 17), not "top":
  - blocks: "Door, lower", "Drawer front, upper", "Drawer box, upper";
  - B36: "Left door, lower" and "Drawer front, upper, left";
  - the drawer's card: "Drawer · upper";
  - the cut list's group: "Drawer, upper".
- **Four rows or more** say "row N from the top" (build 1's R14): "Drawer, row 1 from the top", "Opening · row 1 from the top".
- **B36's slide support** is 22¼ × 3 × 1½, not D4's 23. It starts at the nailer's front face, which its height overlaps (Task 14).
- **A 6″ slab front is glued from two 3″ strips** (Task 13). On screen it is one row with the note "Glued from 2 strips". That is B18's own drawer front (1 × 19 × 6 × ¾ at 21″ wide), not only the drawer bank's 5″-opening front (16 × 6).
- **The drawer bank's spacing.**
  - Five graduated drawers in DB18 give a top opening of 2.3″ and a top box 1.3″ tall, which the engine allows.
  - Typing the top opening's height (5″) turns the bank's split from graduated to set at that rail (`{kind: 'set', at: 'pos_1'}`): the other four share what is left.
  - Both are the engine's Task 10 behaviour, and the walk asserts them as they are.
- **The tab bar's label.** The top bar's piece tabs are a navigation labelled "Doors in this job" even on a job of cabinets. It is a screen-reader label only (TopBar.tsx), logged as a minor.

**Task 11's ⚠️, checked: "doorOf's messages now reach Brian as refusals; check they're shop words".** They are:
- "The door's Hinge stile is placed against …, which isn't part of the door."
- "That library entry is a cabinet, not a door: pick a door from the Doors shelf."
- "That library entry isn't a door: it holds 2 blocks."

Two places can still let an internal message through, both already Task 11 minors:
- `words()` falls back to a raw id for a thing with no name;
- `entryDoor` catches every error, a TypeError included.

**The seeding refusal is quieter than the Task 15 carry said.**
- The carry said a How I build that makes a starter impossible "throws StarterRefused out of start-up". `seedStarterLibrary` does throw, but `packages/server/src/index.ts` has caught any seeding error since build 1.
- So the server starts and logs `could not seed the starter library` with the error. The seeding transaction rolls back and nothing of version 3 happens:
  - no cases;
  - no new hardware;
  - no keys on the six old hardware entries;
  - no starter_key cleared on a door he saved over.
- It tries again at every start.
- "Deploying build 2a" checks for that line. Whether a refused seeding should be louder is a question for the whole-branch review.

## Left open: Brian decides

These are calls I made that a woodworker may want made differently. Each is cheap to change.

1. **A 6″ slab drawer or fixed front is glued from two 3″ strips** (Task 13's ruling). Build 1's maximum strip width for slab doors applies to cabinet fronts too. A single 6″ board is common. He may want fronts up to some width left as one board. The cut list shows one row with "Glued from 2 strips", so he will see it on B18 and on the drawer bank.
2. **A locked face-frame left stile freezes the cabinet's wood** (Task 18b).
   - The cabinet's wood is read from that stile (D3). While it is locked, the Wood select, the connector's `get_cabinet.wood` and every door or front made later stay the old wood.
   - The card's note says so on screen. The connector's description promised otherwise ("Doors and fronts made later take the new wood"); since the final review (M18, 042d040) it says a locked left stile freezes the cabinet's wood.
3. **The back sits in rabbets in the sides only** (plan D4). Spec §5.2 says "rabbets in the sides, top and bottom". Here:
   - the back runs the sides' full height;
   - the bottom, the stretchers, the top and the nailer stop at its front face;
   - it is nailed to their back edges.
4. **One slide support behind a mullion serves both drawers beside it** (plan D4, B36).
   - Two drawers at the same height would put their supports in the same place, so they are one board, 22¼ × 3 × 1½ on B36, which both drawers' slides screw to.
   - Spec §10 7b says each drawer has one.
5. **No document conversion** (D2).
   - `CURRENT_DOC_VERSION` stays 3. Every new field has a default that means "as before", and stored doors open and cut exactly as they did.
   - The cost: stored documents reach the web and the server unparsed, so every reader of a new field must read its default (Task 8's ruling). A missed one is a bug on old doors only.
6. **Migration 008 adds one species**, "Plywood 1/4"" (`spc_ply_14`), for the case back and the drawer bottoms. It is a sheet good at $35.00 per 4×8 sheet, with no botanical name.
   - The price is a placeholder: he should set his own.
   - `INSERT OR IGNORE` keeps a row of that id he already has.

Also worth his look (not calls of mine):
- the slide value "Wooden runners" was added to How I build (Task 21);
- the placeholder sizes and prices of the four new hardware entries (Task 6): hinge $6, side-mount slide $18, undermount $45;
- a five-drawer graduated DB18 makes a 1.3″ top box (above).

## Before any deploy

Follow "Deploying build 2a" in AGENT_HANDOFF.md, with Brian's OK:
- **Rehearse first.** Run build 1 (b528a7d) and this build on two copies of the live database, on the PC. compare-cutlists.mjs must show 0 rows differ for every stored model and library item.
- **Read the new build's start log.** It must not have `could not seed the starter library`. It should have:
  - `"items":9` (five cases and four hardware entries);
  - one line per starter door he saved over;
  - a `seeded from the defaults` line for each starter his real How I build refuses (since the final review: that starter alone is seeded from the defaults; tell Brian which and why);
  - nothing at a second start.
- **Back up.** Make `pre-deploy-build2a.db` with `VACUUM INTO`, and copy the raw files with the service stopped.
- **Copy the migrations by hand.** Copy `008_cabinets.sql` into `dist/migrations`, and check it is in the release.
- **Reload every open Tenon tab** afterwards.
- **To roll back:** put the backup back, and point `current` at 20261217T122940.

## For the whole-branch review

The items the ledger marked for it, in one place (details under "Deferred minors"):
- **Candidate must-fix, Task 15:** adding a key to a stored hardware row writes the whole parsed type (library.ts:460), against "no stored document is converted".
- **Candidate must-fix, Task 18:** "already that size" is caught only by InlineInch's exact equality. Typing 21 for an evaluated 20.999999999999996 gives a false refusal (OpeningCard.tsx:119-123).
- **Task 16:** build 1's layout tools on cabinet sections still reply with raw RULE_/ops[N] text (layoutTools.ts:68).
- **Task 18:** after a failed first library read, a cabinet's layout controls stay disabled, with no words and no retry.
- **Task 19,** with Task 18's and the old useHowIBuild.ts:97 one: a How I build that failed to load is ignored. Starters and cabinet edits are built from the defaults. Rule once: wait, or refuse in words.
- **Task 19:** the controller is to look at a cabinet in a browser before the finish (no pixel check yet).
- **Task 20 (candidates):**
  - hardware rows sharing a name share placements;
  - an expression caption reads as a double negative ("0″ − slide side clearance").
- **Task 21 (candidate):** "<name>: can't be used, so the built-in one is" can be false.
- **Task 12:** the validator's lock messages are worded as ops. A locked spacer or runner turns a layout edit into an op-worded refusal.
- **Task 22:** a refused starter seeding only logs, and leaves version 3's seeding undone until a start succeeds (above).
- **AGENT_HANDOFF.md's header** still says build 1 is not deployed. It is live (b528a7d).

## Rulings I made, by task

Each ruling says what was decided, why, and what it costs if wrong.

**Pre-flight (before Task 1)**
- R1: The edits whose interfaces omit shop and ids (setHinged, setDoorStyle, setCaseJoint, setDrawerJoint) keep those signatures. The global "shape" rule means a trailing (shop, ids) where the edit uses them, and the screen and connector wrappers adapt. Cost: a small wrapper.
- R2: `rules/starters/sources.ts` imports the Shaker door builder from its own module (shakerCabinetDoor.ts), never from rules/starters/index.ts. That lets index.ts (Task 14) default to builtInSources without an import cycle. Cost: a module move.
- R3: Work in place on `cabinets` (no worktree), as build 1 did and as the plan says. Cost: nothing; main untouched.
- The scan re-derived every B18, W3030, B36 and DB18 figure from D4, and all agreed. The one later change is B36's support (Task 14).

**Task 3**
- The plan names the inBox test "taller than 6′8″", while names.ts's PASSAGE_HEIGHT is 60″ (build 1's threshold). Keep the engine's 60″. The test's 82″ and 40″ doors fall either side of both. Cost: a confusing test name.

**Task 6**
- Placeholder sizes for the four new entries are accepted: slides [0.5, 1.75, 0.5], concealed hinges [1.375, 1.375, 0.5]. The plan gave none, and they can be edited on the Hardware page. Cost: a size edit.
- (→ Task 19) The hardware tray offers tray hardware only. It hides entries with a `slide` or `hinge` spec, which fills place. Butt hinges, pulls, knobs and hangers stay (spec §5.4). Cost: a filter tweak.

**Task 7**
- The starter harness was named buildStarter, which collides with Task 14's public buildStarter(key, shop, sources). It is renamed runStarter, internal. Cost: a rename.

**Task 8**
- (→ Task 9) makeCabinetOps honours How I build's cases.joint, cases.back, cases.ff_joint and cases.base whenever the spec has a base (spec §5.10: How I build supplies the methods, and the starter only base or none, the top and the nailer). Cost: a small wrapper.
- (→ every later task) A field added with a parse-time default must be read as its default when missing, because models reach the web and the server unparsed. Each such field is also added to storedByBuild1 in both core's test helpers.ts and the web's fixtures.ts. Cost: a review loop per task if missed.

**Task 9**
- The full back's cut reads 30½ × 17½ × ½ (upright), not the brief's 17½ × 30½ × ½. D4's inset back reads height first (30½ × 16¾ × ¼), so the brief's value was transposed. Cost: a transposed test value.
- Going back to stretchers, the nailer sits under the back stretcher, not the front one. D4's nailer row says "against the back stretcher's (or top's) underside", and the round trip must restore D4. Cost: a link target.

**Task 10**
- The case kit copies `shelves` into new sections when a case interior is split. The door and face frame kits copy the split section's fill, spec §5.2 is silent, and "every block splits the same way". Cost: removing 'shelves' from the case kit's copies.

**Task 11**
- A block's number-owning scope is the block, plus the block it `shares`, plus the piece when the block has no parent (every build-1 door). New numbers are made in the shared-from block, else the block.
  - This keeps a stored door's piece-level numbers in use on later edits. A placed door (with a parent) never inherits.
  - This amends the first form (without the piece), which made a stored door's next split shadow its own mid_rail_w.
  - Cost: a scope rule.
- A placed door's panels follow their size. Placement sets each panel's glue-up from its placed size. The withNames pass that reconciles hinges keeps placed doors' glue-up matched after any resize (glueWork); top-level doors keep build 1's behaviour. Cost: a reconcile pass.
- hingeNote gives no note for an inset door on a hinge whose overlays list is empty: there is nothing to check against. Cost: one sentence.
- glueWork covers slab fronts with a parent too (fixed fronts, and drawer fronts later). A wide slab needs glue-up the same way. Cost: narrowing a filter.

**Task 12**
- Drawer block names follow the engine's section words ("Drawer box, upper" for a two-section split). The plan's "top" was written for the wrong section count. Cost: a word.
- Slide spacers reconcile in the same withNames pass as slide supports (idempotent, lock-safe). A partition added or removed, or a mullion from a split, keeps each drawer's spacers right, and removing a partition removes the spacer against it. Cost: a reconcile pass.
- A spacer or support backs the slide's mounting line. For a side-mount slide that is the box's height centre (D4). For wooden runners it is the runner's centre, so the spacer or support covers the runner. D4 was written for metal slides. Cost: a centring rule.
- A drawer back other than a dado runs the box's full height, with the bottom grooved into it. Standing it on the bottom makes a cycle the rules refuse. A dadoed back stays as D4 has it. Cost: a back-height rule.

**Task 13**
- Identical blocks compare by size, species, kind, quantity and notes (and the group's hinge notes), not by board names. A pair's left and right doors swap "Hinge stile" and "Lock stile", so comparing names would block "Door ×2". Cost: a comparison rule.
- The inset-back note lists the parts that exist ("the bottom, the top and the nailer" on W3030). The brief's sentence was written for B18's stretchers. Cost: a sentence.
- A 6″ slab drawer or fixed front is glued from two 3″ strips, by the max-strip rule build 1 applies to slab doors. Flagged to Brian (above). Cost: a default.

**Task 14**
- Until Tasks 15 and 16, the existing callers of buildStarterPieces kept to the Doors shelf so the cabinets didn't leak in: server library.ts seeding and web DoorsShelf.tsx names. Task 15 replaced the server's filter and Task 19 the web's. Cost: a filter to remove (removed).
- A slide support whose height overlaps the nailer's starts at the nailer's front face, butted and screwed to it. Otherwise it starts at the back's front face (D4). B36's support becomes 22¼ × 3 × 1½, not D4's 23. Cost: a length.

**Task 15**
- A version-2 database gains only what is new at version 3: the five cases, the four new hardware entries, and keys on the six old hardware entries. A door starter missing at version 2 was deleted by Brian and stays deleted. Cost: a one-line change.
- (Round 2) A validateOps schema refusal (a malformed op) is a fault in the starter, not in his settings, because How I build is schema-checked first. runStarter throws a plain Error for it (a 500). Only engine, joint and rule refusals become StarterRefused, with every "ops[N]"/"(op_name)" prefix stripped and repeats said once. Cost: a 500 on an unforeseen settings value.

**Task 16**
- update_hardware_entry merges slide and hinge one level deep, in lib/library.ts updateHardwareEntry (shared by the REST route and the connector; null still clears). A patch naming `key` is refused in shop words. Cost: restoring the shallow merge.
- set_case finds the piece's case. With more than one case it takes an optional case_id and refuses without it, naming the cases. Cost: an argument.

**Task 17**
- The brief's "Drawer front, top" and "Drawer box, top" are the engine's "…, upper". Tests use the words the built starter gives. Cost: a word.
- Picking a face-frame or case part leaves `door` null, and cards that need a door render nothing. The pick's fallback walks the old model's parent chain, and an opening falls back to its block. Cost: a fallback rule.
- Undo and redo keep build 1's clear-everything: the pick, the why, refusals, input and the strip. The brief's fall-back-to-the-nearest-block is for changes from another window, the connector and reconnects. Cost: his pick after an undo, as with doors today.
- A case section is a CabinetOpening (block = the case), so B18 reads three openings: the face frame's two and the case interior. Cost: a filter.
- A door with a parent (in a cabinet) shows no Wood select. D3: a placed door takes the cabinet's wood. Cost: a select.
- (Plan gap → Task 18b) The cabinet's card and the face frame's card offer "Wood", which changes the piece's wood in one batch:
  - it changes the face frame, the doors, the fixed and drawer fronts, and the slide supports, spacers and runners;
  - glass, the case's sheet goods and the drawer boxes keep theirs.

  The set of boards is the engine's, a core setCabinetWood. No task gave the cabinet's wood a control. Cost: one core edit and a select.

**Task 18b (added by the controller)**
- Why it was added: Task 17's review found that a cabinet door's Wood select re-wooded only that door, against D3. With that select removed, nothing could change a cabinet's wood: no task in the plan gave the cabinet's wood a control. Task 18 already carried five cards, sources, numbers by block and the by-name readers, so the Wood control became its own Task 18b with its own review. Cost: one extra review seat.
- Dispatch rulings:
  - the board set is the face frame, the doors and fronts (not glass), and the supports, spacers and runners; the case's sheet goods and the drawer boxes keep theirs;
  - mirrors and generated copies are skipped;
  - locked boards are left as the validator says;
  - new doors take the new wood through cabinetWoodOf, the reading placeDoorOps uses;
  - the species list is the same as build 1's Wood select;
  - goldens unchanged.

**Task 18**
- core glueWork's trigger narrows to "panel new or its width changed". A strip count he sets on a cabinet door's panel survives other edits, and a resize still resets it (Task 11's carry). Cost: a core trigger.
- "The pick falls back to the cabinet" (the brief's test name) means the nearest block still there, by Task 17's parent chain: the face frame, for a drawer. Cost: a test name.
- An unlocked panel counts as new to glueWork, since its size can change while it is locked and glueWork skips locked boards. Cost: a hand-set count on a locked panel resets when it is unlocked.

**Task 19 (dispatch rulings)**
- Fresh starts read useCabinetSources.
- The drawing uses drawDoor through readDoor(model, blockId), and outlines come from the engine's rectangles.
- Undo clears the pick; "upper"/"lower" words; raw reads.
- The phone hides the Fronts toggle and starting.

**Task 20**
- Dispatch rulings:
  - the engine's words and figures win over the brief's, with the differences reported;
  - door cut lists unchanged;
  - hardwareRows removed;
  - CutlistTable's callers updated.
- The classic table now shows a door's tray hardware. Spec §5.8 puts Hardware in the classic cut list ("the classic designer's cut list shows the same groups"), which beats "exactly as today" for that door.
- A door on its own reads cut.rows again (a fix round). Building its rows from cut.groups had stopped a free board identical to a door part merging into its row.
- Merged rows carry every block's board ids from core (cutlistGroups), since the engine decided the units are the same, not a web-side match by part key. Cost: a core field.

**Task 21**
- drawers.slide gains 'runners'. The brief's How I build "Slide" select offers "Wooden runners", and core had no value to save it. A schema value is added and no stored document is converted. The review checked builtInSources, resolveSources, setHowIBuild, the web's idsOf and the connector, and starters under 'runners' get runners. Cost: a value.
- Dispatch rulings:
  - inch inputs;
  - Lengths parsed or refused in words;
  - a hinges-per-door row saves the whole rule;
  - Copy goes through a name dialog;
  - the phone is read-only.

**Task 22**
- The engine's words and figures win over the brief's in the acceptance walk (listed above). The engine was not changed, since the spec requires none of the brief's values.
- The harness's missing door save was fixed in the harness, in its own commit naming Task 18, since the app was right.
- "Deploying build 2a" states the seeding failure as the code has it (the server starts and logs it), not as the Task 15 carry put it.
- The acceptance test compares what an undo brings back without regard to order: the cut list's rows sorted as text, and the model's boards, joints, openings, blocks, hardware and groups sorted by id and its numbers by key, with no rev. An undo adds what it brings back to the end of a list, so an exact compare would fail on a model that is the same. Cost: an undo that put parts back in another order would not be caught (the order has no effect on the cut list or the drawing).

## Deferred minors, by task

Marks:
- **FINAL REVIEW** and **candidate must-fix**: as the ledger marked them.
- (→ Task N): carried into that task's brief.
- (done in Task N): the ledger records it fixed there.

**Task 1**
- Readers of `-name` links weren't routed through linkTarget: validate.ts refusals, split.ts unusedNumbers, and the web's affected.ts, dims.ts and why.ts. (→ Task 2, which converted the core readers. The web ones → Tasks 17 and 18.)
- New negated-link messages print a hyphen-minus (links.ts; the fmtFraction sign). It should be U+2212.
- `longest` takes its direction from `mine`, not from room_to − to, and a mismatch isn't refused (blockBoxes.ts).
- An anchor to a repeat_gaps opening reads as "isn't in this piece" and names the id. validate lets it through.
- The web's why.ts mirror ignores `about`, and shows piece size − centre. (→ Task 20)
- Untested:
  - the off_plane refusal for a board through resolveAnchor;
  - a board waiting on a failed block bounding its opening;
  - the explain terms of a mirror about a block.
- An opening bounded by a failed or stale board still resolves outside the evaluator, from the stale place (as in build 1).
- blockBoxes runs a full evaluateRules per call. glassRabbets and glassNotes each make their own boxesOf, so models with axes blocks are evaluated twice. Later callers should call once, or read RuleResult.boxes.

**Task 2**
- "The piece has no number named X" is wrong when another block has X (boxRules.ts:189, numberRules.ts:237, blocks/validate.ts:173). Use the out-of-reach words.
- The `{size}` refusal always says "follows its opening", whatever caused the NaN (plan-mandated text). No test has an opening-anchored box.
- set_number or remove_number with a `block` the piece doesn't have isn't refused (an orphan number). Check at the batch's end.
- The "which block" refusal doesn't say how to name the piece (block: null).
- LOAD-BEARING: setLinksRefusals checks scope at op time, so batches must put set_block before set_links on new boards linking a name several blocks have. (→ Tasks 3, 5, 8, 10–12, which held to it)
- scopeOfBoard and scopeOfJoint rebuild blockOfBoard per call (evaluate, hidden, repeat). Performance.
- There is an import cycle numberRules.ts ↔ scope.ts. It works by load order.
- evalNumberRule's scope=null default hid the unconverted web why.ts:622. RuleError.numbers lists names only, which is ambiguous when two blocks share a name. (→ Tasks 18 and 20)
- Web readers by name (→ Tasks 17 and 18):
  - dims.ts:117/381;
  - affected.ts:64;
  - why.ts:120/124/615/622;
  - DividerCard.tsx:39;
  - NumbersColumn.tsx:70;
  - PanelCard.tsx:164;
  - DesignerScreen.tsx:160;
  - door.ts:252.
- Tidying:
  - links.ts:336 has a pass-through ref;
  - names.ts:230's loop variable `name` holds a key;
  - there is a third copy of the section walker (tree.ts:9, blocks/validate.ts:25, split.ts:90).
- Test gaps:
  - the out-of-reach refusal in setLinksRefusals;
  - jointParamRefusals with -name;
  - remove_number with a block that lacks the number.

**Task 3**
- The section readers (placeWord, childBounds, nestsIn, rowOf, sectionPlaces) moved into tree.ts. They would be better in their own module (rules/blocks/sections.ts).
- tree.ts's heldBlocks(fill) was private. (→ Task 11 as fillBlocks; done in Task 8, which exported it)
- withNames on a model with an axes block runs evaluateRules twice more (boxesOf after settle; splitLabels). Have settle return boxes.
- PIECE_AT.box is one shared object referenced by every block record (zod copies it today). Freeze it, or make a fresh object.
- Environment: the web suite is load-sensitive (names.test.tsx's 5 s timeout), so run it on its own at gates.

**Task 4**
- The half-blind Math.max(0, through − lap) clamp is silent and untested: a lap ≥ the thickness gives 0 hidden length and no warning. (→ Task 12, which guards the lap)
- Explain gives no number for a through dovetail, a pin board or a box joint. It could link anchor dims.* as the through tenon does. (→ Task 20)
- The rabbet branch returns the depth whichever way the span runs. A span along the rabbet's run axis would be wrong (no current case).
- Nits: the half-blind default lap is t/4 against the cutter's extent/4 (equal at valid corners); extent.max − extent.min is written three times.

**Task 5**
- A named part set free (no placement) is neither rebased nor refused by doorOf, so it gets an op-index refusal. Refuse in shop words, or shift free parts. extractDoor leaves a freed part in its cabinet-space position.
- extractDoor and placeDoorOps treat `piece` as the door's own even when the block's box isn't the piece. Add 'piece' to own only when box.kind is 'piece'.
- "That library entry isn't a door: it holds 1 block." doesn't say it holds a case. (done in Task 8: "That library entry is a cabinet, not a door")

**Task 6**
- hardwareBox builds its own boxesOf per call, a full evaluateRules per hinge or pull per draw (dims.ts:270, doorScene.ts:107). Pass a BoxOf, or cache per model. LOAD-BEARING. (→ Task 19)
- The library listing cast stored hardware JSON without parsing. (→ Task 15)
- No test covers offPart/hardwareWarnings on a boxed block ("measured from <block>'s edges").
- Edge cases:
  - hingeCount(NaN) is 4 while slideLength(NaN) is null;
  - an empty overlays list is allowed;
  - slideLength gives [] with tiny room;
  - it relies on ascending order.
- item(key, name, kind, what, mount, size) takes positional strings, and the six old entries' what and mount are stated both in FROM_KIND and in the starters.
- holeNotes said ×1 for a single hole. (done in Task 13)

**Task 7**
- The server's howIBuild.ts words() SETTINGS listed only joints and doors. The MCP get_how_i_build description lacked cases and drawers. (→ Tasks 15 and 16)
- No test shows builtInSources reading a non-default shop.
- The woodenRunners comment calls the size the ¾″ section, but the third value is a placeholder.
- The overlay must be > 0, so a flush overlay of 0 is refused.
- Stale header comments in slabDoor.ts and shakerCabinetDoor.ts point at starters/index.ts for the harness (now build.ts).

**Task 8**
- A lone face frame placed as a door hits an internal message (place.ts:214).
- Refusal wording: validate.ts:166 shows a raw id, and validate.ts:169 has capitalised names mid-sentence.
- The case record's consistency is unchecked: parts.base against choices.base, top and stretchers against choices.top, supports[].mullion, a dangling parent.
- There are `stretchers!` non-null assertions at case.ts:300/325/359.
- A wall cabinet carries base_h, base_setback and stretcher_w numbers it never uses.
- The first reader of hardware `mount` must derive it from kind when it is missing. (→ Task 11)
- The strip-new-fields test helper is written twice (core test helpers and web fixtures).
- No test runs a real batch (validateOps/applyOps) on a stripped build-1 model, though the web applies ops to unparsed stored models.

**Task 9**
- case.ts:616–620's canon/same is copied from arrange.ts:30–34, and case.ts:651's keptNames repeats split.ts:420. Share a blocks/ helper.
- case.ts grew from 428 to 909 lines. Its generic retarget helpers (swapRule, swapPlace, swapBoxAxis, swapper, retargetOps) aren't case-specific.
- CabinetSpec.base still offered 'notched'. (done in Task 14: a boolean)
- setCaseJoint swaps in fresh joint ids while retargetOps keeps ids. Make them consistent.
- Round trips left untested:
  - notched → separate or none;
  - solid → stretchers on B18;
  - mt → loose or dowels.

  The full → inset back round trip's transient cycle was found by Task 14 and fixed in c9c782e.
- The RED evidence shows 14 failed of 16 tests, so two tests were likely added after the RED run.
- roundTrip never re-applies the forward ops to the undone model, so redo is untested. Add a redo step to the shared helper.

**Task 10**
- validate.ts's anchorProblems checks only frames, not case dividers and shelves.
- "Space evenly" doesn't reverse setOpeningSize in a graduated bank (arrange.ts:181 joinsInto requires even; keptSpacing arrange.ts:150), and setSplitCount on the set split gives []. Follow up before the opening card offers both (Task 18 did not).
- The fill registry depended on load order, and PLAIN cleared only the boards of an unregistered kind. (→ Task 11)
- mid_rail_w leaked across scopes. (→ Task 11's scope ruling)
- Duplicated box reads:
  - sideways (kits.ts:504) re-implements openingSize (split.ts:140);
  - setOpeningSize has a third box helper (kits.ts:625);
  - splitWidth and faceFrameWidth are near-identical.
- SHELVES.fillNew ignores room.size and reads sideways() on bounds with unmade dividers (NaN gives startSize 1) (kits.ts:533).
- kitOf returns the door kit for a slab (kits.ts:145).
- SectionKit.rootBounds is redundant: every kit calls tree.ts's.
- ⚠️ anchorProblems worded refusals "The door's layout…". (→ Task 18, which words anchor refusals by block)
- An oversize typed opening size is refused with the generic RULE_OPENING_EMPTY text, which names the squeezed opening, not the sized one. (→ Task 18, which words setOpeningSize's [], though those words are untested)
- setOpeningSize returns [] silently when solve() finds no layout (kits.ts:728–729). It should refuse.
- emptyOpeningRefusals re-evaluates the stored model per validateOps when a face frame or case opening exists.
- setSplitSpacing opens the block with SHOP_DEFAULTS and random ids instead of taking shop and ids (from before this build).

**Task 11**
- A fixed front skips the library-entry guard: a cabinet as sources.door gives a 24″-thick fixed front, which is accepted (openingFill.ts:226/241).
- Untested, though the reviewer's probe shows they work:
  - pair → open;
  - pair → door;
  - setFit on a pair;
  - setDoorStyle on a pair or a fixed front;
  - a hinged-right door into an empty opening.
- The redo check is tautological (openingFill.test.ts:410).
- canon is duplicated again (arrange.ts:31, openingFill.ts:383), the third copy counting case.ts.
- entryDoor catches every error (place.ts:173), so a TypeError becomes refusal text. Catch only doorOf's refusal.
- names.ts imports hingeWork from openingFill.ts (a cycle names ↔ openingFill ↔ kits). It is safe after the registry move.
- kits.ts:231 endJoint and :267 doorGroove still use hasNumber, which walks all parents.
- hooksOf is on the package index mainly for a test. keptFitNumbers shares `rule` by reference.
- ⚠️ doorOf's messages reach Brian as refusals. (checked in Task 22: shop words, with the two exceptions above)

**Task 12**
- Locked spacers or runners turn a layout edit into an op-worded refusal (drawer.ts:933–939, :725/:735). **FINAL REVIEW**: anchor them to the box with an offset, or refuse in shop words.
- drawerIn and setDrawerSlide return [] for a slide entry with no slide figures. They should refuse in words.
- A case side or partition standing proud into the opening (gap ≤ 0) gets neither a spacer nor a refusal (drawer.ts:524).
- drawerBoxWhy reads explain terms by position, and no test covers uneven slide steps.
- The integral front's bottom groove isn't linked to box_dado_d (drawer.ts:409).
- drawer.ts is 942 lines. The spacer and support reconcile and drawerBoxWhy would split out.
- Applied ↔ integral moves the left side and the bottom, so a locked one makes the edit refuse with the validator's op-worded lock message.
- Switching the back to or from a dado also re-places side_l, so a locked left side refuses the toggle in op words.
- **FINAL REVIEW** (→ Task 18): the validator's lock messages (validators.ts:290, 315, 459, 469) are worded as ops and fields, and reach the screen whenever an edit meets a locked board. Translate them on screen or in the validator.

**Task 13**
- A stand-alone door never gets its hinge-cup note (groups.ts:199/:114 count only placed_by hinges).
- Suffixed hardware row keys ("~2") are row ids, not entry keys. (→ Task 20, which links hardware rows by name)
- Smaller items:
  - parts.base is read without ?? [] (groups.ts:188);
  - the notched note is dropped silently if a number is missing (groups.ts:97);
  - round2 and round4 are duplicated from cutlist.ts;
  - the "groups add up" check is written five times;
  - the B36 test asserts no hardware (it should be ×2 slides and 4 hinges, $60);
  - groups.test.ts:492's title is misleading;
  - `vitest -u` can rewrite the snapshot guard.

**Task 14**
- The nailer and support y-overlap test is written twice (drawer.ts:725 against :652–655).
- "The source door's wood" is defined twice (cabinets.ts:41–47 leadWood against openingFill.ts:278).
- The five cabinets were built and dropped for names (~0.35 s). (→ Tasks 15, 16 and 19)
- Thin tests:
  - the tenon test reads the tenon_len number, not a rail's cut length;
  - the sink base is barely tested (pin the fixed front's box);
  - the filler assertion at cabinet.golden.test.ts:252 is pinned by a @ts-expect-error (typecheck only).

**Task 15**
- **FINAL REVIEW, candidate must-fix:** adding a key to a stored hardware row writes the whole parsed type (what, mount, slide, hinge, holes) (library.ts:460), against "no stored document is converted". Write {...JSON.parse(row.doc), key}.
- PUT /:id/hardware merged shallowly. (done in Task 16: one level)
- A `key` in a hardware edit was ignored silently. (done in Task 16: refused)
- Name-matching can key his own entry saved under a deleted starter's name (library.ts:457).
- Log noise:
  - listLibrary logs unreadable rows at every listing;
  - seeding reuses "left out of the listing";
  - freshStarter resolves sources for door starters too.
- Other small items:
  - migration 008 leaves botanical NULL;
  - isObject is duplicated (library.ts:269, howIBuild.ts:24);
  - library.ts is 531 lines;
  - a comment is wrong at library.test.ts:477;
  - a console.error spy isn't restored in sources.test.ts:19;
  - the version-7 test proves no rewrite, not build 1's numbers (the golden covers numbers).
- build.ts:73's "one of its steps changed nothing" gives no real reason (hard to reach).
- starters.test.ts:496,503's "said once" assertion is vacuous for an exact repeat. The unit test proves it.
- A starter's own bad id would reach the 400 with checkOp's teaching text. No setting reaches it today.
- The cap's "And N more like them." also covers refusals that aren't alike (no starter has more than 4).
- (→ Task 22) Seeding builds every starter inside the v2→3 transaction, so the rehearsal must start the server with his real How I build. (done in Task 22's deploy steps; see "The seeding refusal is quieter")

**Task 16**
- doorFromShelf (cabinetTools.ts:78-85) duplicates lib/sources.ts:28-35 doorEntry.
- cabinetTools.ts:298-303 restates core's "only a slab can be integral" for words. Core should export a drawer-front refusal.
- Descriptions overclaim: layoutTools.ts:76 and cabinetTools.ts:167 say cabinet sections are filled with the same tools, while set_section_fill refuses them.
- **FINAL REVIEW:** build 1's layout tools on cabinet sections still reply with raw RULE_/ops[N] text (layoutTools.ts:68). Route them through told().
- Duplication:
  - NO_MODEL, the model zod shape and run are duplicated between cabinetTools.ts and layoutTools.ts;
  - inWords lives in starters/build.ts;
  - slideFromShelf tells a corrupt entry it "has no slide figures".
- Untested:
  - set_opening_size on a root section;
  - set_shelves on a split case section;
  - set_case with case_id on a one-case piece.

  The undo round trip runs hand-written steps, and the two inOneBatch tests came after the code.

**Task 17**
- `Pick` (screenStore.ts:15) shadows TypeScript's Pick<T,K>; rename it ScreenPick.
- door.ts:219-235 blockBoxesOf/keepBoxes is a model-wide cache inside the door reader.
- useCommit.ts:29/:170's `unpick` is redundant.
- Card.tsx:132: a drawer front's slab card said "Show the whole door". (→ Task 18's BlockLine)
- Untested:
  - the chain-exhausted fallback;
  - doorNumbers' shares branch (door.ts:266);
  - a gone hardware pick;
  - the fallback on a screen edit (useCommit.ts:79).
- affected.ts:87's midRailsOps with no block is a silent no-op on a cabinet. (→ Task 18)
- Stderr noise in phone.test.tsx and shell.test.tsx, from before this build.

**Task 18**
- **FINAL REVIEW, candidate must-fix:** "already that size" is caught only by InlineInch's exact equality (core's tolerance is 1e-9, kits.ts:685). Typing 21 for an evaluated 20.999999999999996 gives a false "The opening can't be made 21″ tall." (OpeningCard.tsx:119-123). Also, useBlockEdit.ts:51's doc names a `same` the API lacks.
- Untested:
  - useCabinetEdit's [] → why and {refusal} paths;
  - fillWith's slide refusal.

  The hinge test matches words, not the distance.
- Duplication:
  - turning a library doc into a usable door, three times (OpeningCard.tsx:63, useCabinetSources.ts:41, server sources.ts:28);
  - the hardware-entry check, twice. Make core usableDoor/usableHardware;
  - `refuse` twice;
  - a second `Segs`;
  - BlockLine.tsx has four jobs.
- Build 1's layout edits wait on the cabinet's library reads when How I build names entries (useBlockEdit.ts:26).
- Raw messages: OpeningCard and SaveStyle show e.message ("GET /api/library/<id>: 500", "Failed to fetch"), and useShelf swallows a failed list.
- JointCard in a cabinet lacks BlockLine.
- Placed hinges stayed violet and typable on the drawing. (→ Task 19)
- Wording:
  - hardware on a face frame part reads "…of the door";
  - the case's size field says "Opening height" for a space;
  - "Drawer front · Drawer front, upper" is redundant.

  Also `.dz .chips` is outside the listed classes, and Card.tsx (302 lines), NumbersColumn (483) and OpeningCard (287) have grown.
- **FINAL REVIEW:** after a failed first library read, a cabinet's layout controls stay disabled, with no words and no retry (useCabinetSources.ts:160-166, useBlockEdit.ts:28-32), even controls that need no sources. Add a retry on focus or online, and a shop-words line ("The library didn't answer, so layout changes are waiting."), and gate only the edits that need sources.
- cabinetCards' "a slide that can't be read yet…" waitFor is satisfied by HardwareTray's own listLibrary call.
- Card.tsx:264: hardware on a free board (no block) reads "· Case".
- From before this build: a failed How I build read (useHowIBuild.ts:97) gives loading:false with SHOP_DEFAULTS, so a cabinet edit then runs on defaults the server may not use. An open designer sees an update_hardware_entry only on the next mount (as specified).
- cabinetCards.test.tsx prints act() warnings (DoorsSelect, DrawerCard). The test output isn't pristine.

**Task 18b**
- (tell Brian) A locked face-frame left stile freezes the cabinet's wood. The connector's description overstates (cabinetTools.ts:408). See "Left open".
- The ALL_LOCKED note shows whenever every wood part is locked, even before a choice (cabinetWood.ts:87).
- Untested:
  - B36's second pair door and nested drawer fronts after setCabinetWood;
  - a `fixed` fill;
  - a drawer front, spacers made after a wood change.
- cabinetTools.ts:33/102-108 uses raw SQL for solidWood.
- woodOf (undefined) and cabinetWoodOf (null) are two readers of one concept.

**Task 19**
- **FINAL REVIEW,** with Task 18's and useHowIBuild.ts:97: a How I build that failed to load is ignored by Shelf.tsx:233-237's `waits` and by useBlockEdit, so a starter or cabinet edit is built from the defaults and the built-ins. Rule once for both: wait, or refuse in words while How I build can't be read.
- cabinetStage.test.tsx:269's bound `≤ 1` passes at 0; assert exactly 1.
- Smaller items:
  - cabinetScene.ts:98 runs readDoor per front per redraw;
  - cabinetScene.ts:45's isFront restates core's isDoorBlock;
  - every shelf open re-reads How I build and the sources;
  - a front picked another way while the fronts are hidden stays picked;
  - drawCabinet returns a DoorDrawing (accepted).
- Glass overlapping an open opening's clip in a corner view paints twice.
- A face frame's inner side faces under its own opening outline pick the opening.
- "Empty interior picks Inside" clicks the outline element directly (jsdom).
- No test shows a door on its own renders one layer.
- **FINAL REVIEW:** the controller is to look in a browser before the finish (no pixel check yet).

**Task 20**
- **FINAL REVIEW candidate:** hardware rows sharing a name share placements (CutPanel.tsx:169), though the engine splits same-name rows by cost and supplier (groups.ts:128-135). Match by name, unit cost and supplier.
- **FINAL REVIEW candidate, wording on screen:** expression captions show a double negative ("0″ − slide side clearance" under a "−" token, cabinetCut.test.tsx:274-275).
- The hinge-cup note shows twice (group notes and the hardware row).
- The dead edgeExpr block branch works out a midpoint on screen (why.ts:209-216).
- byBlock is decided in three places.
- why.ts:143 re-implements isCabinet, and why.ts is 796 lines.
- Untested:
  - glass in a cabinet;
  - "Other parts" in a cabinet;
  - a door with tray hardware in the classic list.
- CutlistTable.test.tsx:86-87 asserts a fallback species id as a name.
- Classic print and CSV are not grouped (a follow-up; the brief named CutlistTable/DesignerShell only).
- In a merged door group, a loose-tenon row holds only the first door's rails on the web (core has both). Drawer-box rows are named over every board they hold, and cutView.ts:14-15's comment overstates. No visible effect today.

**Task 21**
- **FINAL REVIEW candidate:** HowIBuildPage.tsx:502's "<name>: can't be used, so the built-in one is" can be false. The page offers hinges and slides only with a spec, but the sources accept any entry whose `what` matches.
- HardwarePage imports its row kit from HowIBuildPage.tsx (851 lines, three jobs). Move it to pages/settingsRows.tsx.
- Inch refusals lack "Not saved: " (HardwarePage.tsx:96-97, 117-118).
- Empty Lengths saves [] ("Any length"), where the report said it is refused.
- No committed test builds a starter under 'runners'.
- A bad drawers.slide word's refusal doesn't mention "runners".
- An unreadable species list leaves the stock selects waiting forever on "…".
- Untested: entryOptions fallbacks, stockGroups' unknown stock, ShelfFailed. The server tests weren't seen failing first.

**Task 22**
- The top bar's piece tabs are labelled "Doors in this job" on a job of cabinets (TopBar.tsx).
- numbers.test.tsx's "Escape … closes one thing at a time" prints an act() warning from NumbersColumn. It predates this build and wasn't in the ledger.
- A refused v2→3 seeding only logs (`could not seed the starter library`). The server runs with version 3's seeding undone and retries at every start. The rehearsal catches it, but nothing on screen says so.
- AGENT_HANDOFF.md's header still says build 1 is not deployed, but it is live (b528a7d).

## Final review

The whole-branch review is `.superpowers/sdd/2026-12-17-build-2a-cabinet/final-review-report.md`, over a2223bf..7f9efbe. Its fix wave is 5f434a3..4ca71eb, in place on `cabinets`; the wave's own report is `fix-wave-report.md` beside it.

**Verdict:** Critical 1, Important 2, Minor 20. "Ready to merge? With fixes."

### The fixes, by finding

| Finding | What changed | Commit |
|---|---|---|
| **C1** paint order | `orderPair` asks every axis the view looks along and gives no order when two disagree; `sortShapes` adds an edge only when the projected convex hulls overlap, and breaks a cycle at the shape with the fewest unmet predecessors, ties to the furthest back. B18 at Corner paints the case's Right side over the right slide spacer and the drawer box's right side; a property test checks all five starters in the five preset views, fronts shown and hidden. Every build-1 door drawing test is unchanged. | 5f434a3 |
| **I1** connector skipped `withNames` | `apply_model_ops` on a model with blocks parses the ops and runs core's `withNames` over them, as the screen does; ops that don't parse (or a stale rev, or no blocks) go on as sent, so their teaching errors come back. The cabinet tools, which already end in `withNames`, are not run twice. A 60″ B18 gets 3 hinges, get_cutlist says 3, and one undo brings back 2. | ef1b5a5 |
| **M15** layout tools' raw words | `layoutTools`' `run()` replies through `told()` (moved to `mcp/reply.ts`), so its refusals are `inWords`, as the cabinet tools' are. | c2a547b |
| **I2 + M8 + M12** default hinge and slide | See the ruling below. Server: `resolveSources` takes the Hardware shelf's starter for a null `doors.hinge` (`hinge_ff_half` or `hinge_inset` by `doors.cabinet_fit`) or `drawers.slide` (`slide_side_full`), and falls back to the built-in one, per entry and with a log line, only when that entry is gone or unusable. Web: `useCabinetSources` does the same from the listing's `starter_key` and counts that read in `loading`. M8: a failed library read shows "The library couldn't be read, so changes that take a door, a hinge or a slide from it are waiting." with Try again, retries on focus and when back online, and refuses only the edits that take a library entry, in those words; the rest (Add a rail) go through. M12: How I build's labels name the shelf entry ("… (from the Hardware shelf)"); "(built in)" only for the real fallback. Acceptance 7c: setting the starter slide's side clearance to 7/16 on the Hardware page makes a new drawer bank's boxes 14 1/8 wide. | 8d87a8c, 4ca71eb |
| **M19** seeding converted his hardware rows | The keying loop writes `{ ...JSON.parse(row.doc), key }`: his stored row plus its key, nothing derived. | 3443a37 |
| Seeding hardening | See the ruling below. | 7e8d572 |
| **M1 + M2** AGENT_HANDOFF | The header says build 1 is live (b528a7d, release 20261217T122940) and build 2a is on `cabinets`, not merged, pushed or deployed. The deploy stages the release (gate, build, migrations, tarball, scp, npm install, check) while build 1 serves, then stops, backs up, `ln -sfn`s and starts. Step 1c makes `dist/migrations` first. The rehearsal and the start check note any `seeded from the defaults` line. | 05942dc |
| **M3** depth label | A cabinet's third dimension on the drawing reads "Depth", as the numbers column says it; a door's still reads "Thickness". | 9534f19 |
| **M4** shelf names | A shelf name takes no width of its own and wraps inside its tile, two lines at most with an ellipsis (both lines kept so every tile's ledge lines up); the full name is its title. Checked in headless Edge: before, "Sink base, fixed front over a pair" ran into the next name; after, every name wraps in its tile. | d519326 |
| **M7** "already that size" | The opening's size field treats a typed size within a millionth of an inch of the opening's as no change, so retyping 5.1 for an opening laid out at 5.100000000000001 says nothing. `CabinetBuild`'s comment no longer names a `same` the API lacks. | 04fc098 |
| **M18** set_cabinet_wood description | It says the cabinet's wood is its face frame's left stile's, so a locked left stile freezes it: the other parts change, but get_cabinet's wood and later fronts stay the stile's. A test pins that behaviour (it is unchanged). | 042d040 |

### Rulings

- **I2: spec §5.5–5.6 wins over the plan's "null means built-in"** (plan lines 684-685). The Hardware page says his edits to a starter entry reach new cabinets, and the spec says the same. So a null hinge or slide in How I build means the Hardware shelf's starter entry for that role, as he edited it. The copy in code is only the fallback, for an entry deleted or unusable, and the server logs it. An explicit id and 'runners' behave as before.
- **Seeding hardening.** A starter his How I build refuses (`StarterRefused`, or `RulesRefuseShelving` at the shelf) is seeded, for that starter alone, from `SHOP_DEFAULTS` with `builtInSources(SHOP_DEFAULTS)`, with one log line: `starter library: "<name>" can't be built with How I build as it is (<reason>), so it is seeded from the defaults`. The rest of the seeding goes through. Starting that starter on a piece still builds it from his How I build, and is refused in the same words until the setting changes. `index.ts` keeps its catch for anything else.

### Calls made in the fix wave

- **M8:** when the library can't be read, the cabinet's controls stay enabled. An edit that takes a library entry (a door style, a hinge, a slide) is refused in words; one that takes none goes through. The review asked to "gate only the edits that need sources"; this gates them at the click rather than disabling every control.
- **I1:** the connector runs `withNames` only when every op parses and the rev is current. Otherwise the batch goes on as sent, and the commit refuses it with its usual teaching errors.
- **M4:** two lines, reserved on every tile, so the ledge stays level. A door's tile is about 16 px taller than before.
- New screen words: the library-unread line and its refusal, How I build's "(from the Hardware shelf)" labels.

### Deferred

Not fixed in this wave, each for a later build:
- **M5:** a wall cabinet's case card shows Base height, Toe-kick depth and Stretcher width, which a wall cabinet never reads.
- **M6:** the slide cut-list row doesn't say a slide is a pair; one per drawer, priced per pair.
- **M9:** a How I build that fails to load is used as the defaults, silently (useHowIBuild.ts:97, the Shelf's waits, useBlockEdit).
- **M10:** two hardware rows with the same name share their placements (CutPanel.tsx:169 matches on the name).
- **M11:** an expression caption reads as a double negative ("0″ − slide side clearance" under a "−").
- **M13:** the connector's `set_drawer` can't choose wooden runners for one drawer.
- **M14:** the opening card's Door style select doesn't show the current style.
- **M16:** cabinet refusals don't say which block a part is in, repeat per door, and their advice can mislead.
- **M17:** `entryDoor` passes programming errors through as refusals.
- **M20:** a locked spacer or runner gives an op-worded refusal (the connector only; the screen has no lock control).
- **Task 22 test hygiene:** the loose `/NaN/` regex; 7a's `router.navigate` comment; string sorts on numbers; the harness's fake save accepts what the real server refuses; spec §10's joints and fronts are not asserted directly.
- **Act() warnings in the web suite,** all from before this wave: `numbers.test.tsx` (NumbersColumn), `cabinetCards.test.tsx` "a stile of the door says…" (DoorsSelect and DrawerCard, a Task 18 minor), and `phone.test.tsx` (TopBar, from before this build; it prints the same with the screen files as they were at 7f9efbe).
- **Paint order at steep custom orbits:** at 60/30, −60/20 and 45/45, 1–12 pairs still paint in the wrong order. They are parts that share a butt face or sit in a dado, where no axis separates them. The preset views are right.

### Tell Brian

- **A 6″ slab drawer or fixed front is glued from two 3″ strips** under his glue-up setting (max strip width). He may want to raise it.
- **A five-drawer graduated DB18 has a 1.3″ top drawer box** (a 2.3″ top opening). It is right for five drawers in that cabinet; six are refused.
- **A locked face-frame left stile freezes the cabinet's wood** (now said in the connector too).
- **At steep custom orbit angles a few parts can still draw in the wrong order**; the Corner, Front, Side and Top views are right.
- **His Hardware page edits to the starter hinge and slide now reach new cabinets** (I2), as the page says.
- The plan calls listed under "Left open: Brian decides" above.

### Tests at the end (head 4ca71eb)

| Check | Result |
|---|---|
| core | 1076 passed / 1 skipped (55 files) |
| server | 226 passed (16 files) |
| web, run on its own | 1272 passed (57 files) |
| typecheck, all three | clean |
| web build | clean; Vite's usual chunk-size warning only |
| server build | tsup clean, then the migrations step fails on Windows as always; 001–008 copied into `dist/migrations` by hand |

The web suite prints only the three act() warnings above, all from before this wave.

### The fix wave's re-review

A scoped re-review of 7f9efbe..27d7ee3 found every finding addressed: C1, I1, I2, M8, M12, M19, the seeding hardening, M1 + M2, M3, M4, M7, M15, M18 and these notes. It found no new Critical or Important problem. Its own check drew the nine build-1 door starters at ten views with the old and new sort: 0 wrong pairs both times.

After the fix wave, the controller checked the built app in a browser on scratch data:
- B18, B36 and the drawer bank draw correctly at Corner, with the fronts shown and hidden.
- A cabinet's depth reads "Depth".
- Shelf names wrap.
- How I build names the Hardware shelf's hinge and slide.

Deferred from the re-review and the browser check:

- **M8 over-refuses a Fixed front** while the library is unread. `setOpeningFill` reads `sources.hinge` for every fill that isn't a drawer (`openingFill.ts:286`), so the click-time gate (`useBlockEdit.ts:51-81`) says a fixed front takes a hinge.
- **I1 with id-less create ops.** Ids are given at apply time (`apply.ts:48`, `:119`), so ops `withNames` adds that point at an id-less create in the same batch could name a different id. This needs a contrived batch.
- **Seeding can still fail on one path.** `builtInSources(shop)` (`library.ts:480`) sits outside `seededDoc`'s try, so a How I build that refuses the built-in Shaker cabinet door would still fail seeding. This is from before the wave, and none of five extreme settings tried makes it throw.
- **A stale comment** at `HowIBuildPage.tsx:633`: "null for the built-in one" is no longer true for the hinge and slide.
- **The `apply_model_ops` audit line** records only the ops Claude sent, not the ones `withNames` adds. That fits its purpose.
- **The Cases shelf's size lines** still run on from tile to tile ("…black cherry 36 × 34 1/2…"). The names wrap; the size line doesn't.

