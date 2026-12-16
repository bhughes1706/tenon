# Part B build notes: the decisions made and what's left

This is the record of building plan part B ([2026-12-15-designer-screen.md](2026-12-15-designer-screen.md)), the new drawing-first designer screen, on branch `designer-screen` on 2026-12-15.

It holds every decision made on Brian's behalf while the plan ran, and every small finding left for later. The build ledger was deleted after this was written, so this file and `git log` are the record now.

## Where it ended

**Commits:** 038aada (the plan) through 5cda16b, on top of part A (e26c756, local `main`). Nothing is pushed, merged or deployed.

**Checked on 5cda16b:**
- the engine builds;
- all three packages typecheck;
- the web build succeeds;
- engine tests: 525 passed, 1 skipped;
- server tests: 90 passed;
- web tests: 861 passed, up from 135.

**How it was reviewed:** all 17 tasks went through task review. The final whole-branch review then found three real problems:
- If a piece failed to load, the previous door stayed on screen under the new piece's id. An edit typed then could be written into the other door.
- There was no way out of the designer. In the iPhone app that is a dead end, because it has no back button.
- ⌘K did nothing on the new screen. Pressing it there opened the palette later, on arrival at Jobs.

It also listed three small ones: no ⌘Z / ⇧⌘Z, a late echo of our own save being taken for someone else's change, and the copy for a panel that would leave its grooves ("sits −1/16″ into each groove").

All six were fixed in one round, and a last review confirmed the fixes.

**What I checked in Chrome, on a local server with its own scratch data:** picking, the close-up (apart and cut in half), the tenon stepper, undo, Escape, typing a width, placing a flush cup pull and its twin on the other face, the Doors shelf, a reload, the new Tenon and job links, ⌘K, and a deleted piece. There were no console errors.

## Before deploying (only with Brian's OK)

**Deploying:**
- Part A and part B go out together: `main` holds part A, which is also not deployed.
- Migrations 004, 005 and 006 must be copied by hand into `packages/server/dist/migrations` on a Windows build, because tsup's copy step fails there. The server refuses to start if one is missing.
- The live database is at schema 3, and this takes it to 6. Back up `~/data/tenon.db` before the first start.
- `pnpm --filter @tenon/server dev` (tsx watch) fails on the Windows PC with ERR_PACKAGE_PATH_NOT_EXPORTED. This was already true before this branch. To run locally, build the server and run `node dist/index.js` instead.
- The classic designer still works at `/designer/:id/classic`, and it is deleted only after Brian has used the new one.

**Worth trying by hand, because no test covers it:**
- On the iPhone (the home-screen app):
  - opening a door from a job;
  - turning it;
  - how the parts stack;
  - getting back out with "Tenon" or the job name.
- Dragging hardware from the tray onto the door.
- Moving the gizmo in the classic designer.

## The decisions most worth a look

The full list is below. These are the ones Brian is most likely to want changed:

1. **The way out of the designer.** "Tenon" in the top bar goes to Jobs, and the job name goes to that job's page, on phones too. The mockup had no back button, so I made the two words it already shows into links.
2. **A deleted door** shows "This piece was deleted." with the top bar above it. If you came from a job, its name and tabs stay, which is the way back.
3. **On a phone,** the Doors shelf, "Save as a new style", Undo/Redo, the piece menu and the hints about editing are all hidden. This follows the spec's "No editing", but it means a door can't be started from the phone.
4. **The warning for a wide one-board panel is not shown on screen.** The engine's text for it is written for Claude, not a person, and the mockup has no copy for it.
5. **When another window or Claude changes the piece:**
   - the screen toasts "Claude or another window changed this piece." and closes any open "why" box, because its numbers would be stale;
   - a save that collides shows the toast only, no error box.
6. **New wording the mockup didn't have.** I wrote captions for sizes no starter door reaches, such as "offset", "gaps" and "housing", plus "Show the whole piece" on the card for a piece that isn't a door.
7. **Width 1000″ is accepted.** The engine has no size limit. A typed size of 0 or less is refused as "{Label} has to be more than 0.".
8. **If the server refuses a new door,** the toast reads "POST /api/models: 400". This is rare, but the wording is unfriendly.
9. **An empty piece's "Start from a door on the Doors shelf"** makes a second piece. The empty one stays in the job. Should the empty piece become the door instead?

## Rulings I made, in order

Each line gives what I decided, then why, then what it costs if it's wrong. R1 to R4 are from the pre-flight check, and the rest are from the tasks and the final review.

1. Ruling R1: Task 9 renders a placeholder stage slot (`section.stage aria-label="The door"`) that shows the empty-model state and its "Doors shelf" button (sets `shelfOpen`); Task 11's Stage replaces the placeholder and must keep the empty state — the T9 test asserts it before the Stage exists — costs a small rewrite in T11 if wrong.
2. Ruling R2: Task 10 owns the single app-level Escape handler over screenStore fields in the D§2.14 order, tested by setting store state directly; later tasks only set state and never add their own Escape listeners (inputs still cancel themselves) — one place for the order — costs a T14–16 touch if a later UI needs special handling.
3. Ruling R3: Task 9's TopBar renders "Doors shelf" and "Save as a new style" buttons that only set `shelfOpen` / `saveOpen`; Task 16 builds what opens — keeps T9 testable — none.
4. Ruling R4: models — implementers sonnet for T1, T5, T12, T13, T16; opus for T2, T3, T4, T6, T7, T8, T9, T10, T11, T14, T15, T17. Reviewers sonnet, opus for T2, T3, T4, T7, T8, T11, T14. Final review opus (most capable allowed without his ask) — heavier ports and concurrency need judgment — cost: spend.
5. Ruling: subagent commits keep their own model's Co-Authored-By line (Sonnet 5.5 on b2f0de0) — accurate authorship; the Opus line is for commits the controller makes — none.
6. Ruling: readDoor returns null when a rail lacks either stile joint (stricter than the plan's "no joint to either stile") — DoorRail.joints needs both, and generic mode is safe — a half-jointed door Claude makes opens without door editing.
7. Ruling: haunch 'square' on loose joints (not 'none' as the plan's sentence said) — the engine places the loose band where a haunched tenon's would be; 'square' gives 75.5–78.875 and w 3 3/8 = mockup #26/#40 — if wrong, loose tenons come out 3/4″ wider.
8. Ruling: addMiddleRailOps creates mid_rails / mid_rail_w on a door that lacks them (Shaker) — "Add one" must work there — extra scope, tested with undo.
9. Ruling: stub joints carry no thickness param or thickness link (engine jointLayout.ts:116 uses groove width only when thickness is absent); mt/twin/loose restore depth→tenon_len, thickness→tenon_t links — plan's "never touches linked depth/thickness" was wrong for stubs — sent back to implementer before review.
10. Ruling: only `error === 'not found'` means deleted; any other non-OpResult body resyncs with the server's error — the plan's "no errors array" test caught 500s too — none.
11. Ruling: 409 → today's toast only, no refusal/error (server's rev-conflict string is MCP-worded; classic designer shows the toast) — cost: classic error overlay no longer shows the conflict string.
12. Ruling: partsUsing('size.2') lights panels too (engine moves them to stay centred), unlike D§2.3's "everything except panels" — the table already counts moved parts (height lights the top rail) — cost: panels light on Thickness hover.
13. Ruling: bearingWhy(fitted, opening, shrinkPct, swing, grooveKey: string | null) — null gives a follows token — callers (Tasks 8, 12) pass the stile groove depth's linked number name — none.
14. Ruling: new captions for cases no starter reaches ("offset", "door middle", "{n} × {board}", "gaps", "shoulder", "housing", "joint", "door bottom edge"…) are accepted; the digest has no copy for them — cost: wording Brian hasn't seen.
15. Ruling: callers pass the evaluated model (evaluateRules(model).model) to why/affected — carried to Task 9's useDesignerData.
16. Ruling: joinery.ts and fixture additions accepted — shared lookups, not duplicated — none.
17. Ruling: middle-rail double tenons show no "stub between" when the engine makes none (only beside a haunch) — engine is the authority — note differs from mockup.
18. Ruling: only PANEL_SHALLOW_IN_GROOVE shows on screen rows; other cut-list warnings (WIDE_PANEL_NO_GLUEUP, UNKNOWN_SPECIES) are connector-worded and not shown in slice 1 — cost: a wide one-board panel gets no on-screen warning.
19. Ruling: board feet shown with at most 1 decimal, trailing ".0" dropped (engine's net bf is whole) — sent back before review.
20. Ruling: haunchDepth = params.haunch_depth ?? stile groove depth (model data, the digest's gd); the T/3 fallback is removed and a missing depth is left unstated — engine doesn't export haunch depth (MTLayoutSummary) and the plan forbids core changes — cost: a grooveless haunched door shows no haunch length.
21. Ruling: doorOps.ts:81 tenon_t default round16(T/3) stands — it is the plan's default for a NEW number Brian then owns (Shaker → Tenon), not an engine value — none.
22. Ruling: apart offset from jointLayout depth (stubs open 3/8+2.5) — follows what sticks out — cost: Shaker apart tighter than mockup.
23. Ruling: DoorDrawOpts gains optional cam; with it, hidden segments are only edges of camera-facing tenon faces (mockup look) — sent back before review.
24. Ruling: mid-rail double tenons draw no stub between (engine makes it only beside a haunch) — same as Task 5 ruling — none.
25. Ruling: accepted additions — jointScene optional 7th arg c?: Cam (camera-facing dashes, as Task 6); meta.rx1/sy0/sy1/mortises for Task 8; Face.edges?/cut? (Stage must honour, Tasks 11/14); drawing/paint.ts pure move re-exported from doorScene; stub cuts the rail groove through its end (engine lays stub full width; result = mockup); stile groove = the one facing the rail — none.
26. Ruling: tenon z = centre of the rail/stile box overlap (jointScene.ts:233-234, also Task 6) accepted — MTLayoutSummary has no z band; door tenons are centred — cost: a tenon offset param would be drawn centred (final review triage).
27. Ruling: accepted interface additions — doorDims(…, apart=false) + apartOffsets export; placeLabels(…, opts {joint, editing}); PlacedLabel.line; Dim.outside; boardDimKey/boardDimOps/labelSize exports; groovesOf exported from jointScene — none.
28. Ruling: placement fallback keeps a label off other labels when no spot clears the joint (mockup stacked haunch on tenon-length on the bottom rail) — none.
29. Ruling: hardware thickness axis never labelled (centred) — matches mockup's two hardware labels — none.
30. Ruling: an unlinked, undriven door-part size is yours via update_board — same rule as a free board — none.
31. Ruling: no haunch label when haunchDepth is null (haunch not drawn) — consistent with Task 5/7 — none.
32. Ruling: remote toast — the store toasts on every real SSE edit and 409, so the screen replaces the store's toast with "Claude or another window changed this piece." when the rev moved and the change brought no refusal/error; if the rev didn't move the store's toast stays (e.g. "Reconnected") — keeps the ruling's purpose — cost: the 409 "undo history cleared" wording is not shown on the new screen.
33. Ruling: vite.config.ts workbox globPatterns gains woff2 (offline font) — outside file list, needed — none.
34. Ruling: test/setup.ts filters the one three.js duplicate-copy console.warn — pristine output — none.
35. Ruling: harness fakes fetch + EventSource (named vi.fn per route) instead of vi.mock of api modules — more realistic — none.
36. Ruling: R4 amended — Task 9 review on opus (routes + must-not-break) — cost: spend.
37. Ruling: refusal not cleared on a remote change (useCommit.ts:127, reviewer minor 7) — Review Focus 2 assigns stage clean-up tests to Task 11; carried to Task 11's dispatch (clear refusal/refusalKey when its row is gone after a remote change) — cost: if Task 11 drops it, a stale refusal shows after Claude edits.
38. Ruling: screen recognises store reasons by the exported toast constants; an unknown 'remote' toast falls back to the rev test; a reconnect with our post in flight keeps the store's neutral wording — the store state can't tell — cost: a rare reconnect-during-save shows "Reconnected — model refreshed" though another writer changed it.
39. Ruling: refusal clean-up after a remote change goes to Task 11 (stage clean-up, Review Focus 2) — told Task 10 not to build it — cost: Task 11 dispatch must carry it.
40. Ruling: Width 1000 is accepted (engine has no size cap; 1e6 too) — Review Focus 4's "1000 refused" was a plan error; the test pins accepted + no NaN, and Stile width 1000 is the refused case — cost: a huge door is drawable; Stage (T11) must survive it.
41. Ruling: a typed value ≤ 0 for any required-positive number (Width/Height/Thickness and the named sizes; not counts) is a screen pre-check like a parse error: localRefusal "{Label} has to be more than 0." verbatim from D§2.15 rule 1, no dispatch — schema text "ops[0]: size.0: Number must be greater than 0" is not human copy, so "the engine says nothing" a person can read — cost: if the engine later gains its own wording the pre-check shadows it.
42. Ruling: refusal box shows only the engine's first message, fix from ruleErrors[0] — D§2.15 "first failure wins" — none.
43. Ruling: Tokens leaves the result chip to the caller (NumToken exported) so Task 12 can put results last — interface change carried to Task 12 — none.
44. Ruling: useNumberActions, CLOSE_UP_VIEW, REMOVED_MID_TOAST, removalToast exported from NumbersColumn.tsx for Tasks 11/14 — carried — none.
45. Ruling: Escape handler on document, skips defaultPrevented (Radix) and ignores Escape while a number input is open — R2 kept — none.
46. Ruling: affected.ts gains an isCount export (outside file list) — none.
47. Ruling: Refusal.tsx firstRule takes the fix from the rule matching errors[0] rather than ruleErrors[0] literally — same rule for every fresh refusal (validators.ts:110); differs only for a joint-precondition refusal on a model with old rule errors, where it offers no fix instead of an unrelated one — none.
48. Ruling: generic-board sizes typed on the drawing get the ≤0 pre-check as "{Board} length has to be more than 0." — the digest rule-1 template applied to a free board's axis, same reason as Task 10's ruling — cost: one more screen-owned string.
49. Ruling: Task 11 touched dims.ts (boardDimOf) and NumbersColumn.tsx (board-size commit via update_board, rowKeys export) — keeps one typed-number commit path — none.
50. Ruling: remote refusal clean-up lives in DesignerScreen.tsx useRemoteRefusals (avoids a circular import); usePieceChanges unchanged, still closes why on every remote change — none.
51. Ruling: shell.test first heading wait 1 s → 5 s (bigger lazy chunk under jsdom), matching numbers/stage tests — none.
52. Ruling: the why popover always closes on a remote change — Task 9's plan text (brief:228) clears why with the pick, Review Focus 2 only requires clearing when gone, and a kept popover would show stale arithmetic (Why stacks are snapshots; rebuilding by title is fragile) — my decision 3 overreached; finding resolved by ruling, no fix round — cost: someone reading a why while Claude edits must click the label again.
53. Ruling: Task 12's strip assertions ("Top rail: 33″ long (was 38″)", panels' new width) check screenStore.changed.items (set by useCommit, Task 9), not a rendered strip — ChangeStrip.tsx is Task 13 — cost: none; T13 renders the same items.
54. Ruling: the note editor adds no Escape listener and does not stop Escape — the app handler (R2) closes noteEdit at step 6 — none.
55. Ruling: panel equations show the 1/8″ end clearance and divisor 30 as the digest's constant tokens (fitPanel doesn't export them; bearingWhy already does this for 30); opening = r32(dims); tests check every sum against fitPanel — explanatory constants, not derived sizes — cost: a change to fitPanel's clearance fails the tests rather than drifting silently.
56. Ruling: doorOps gains stepStripsOps, tenonLen, panelGrain, MAX_STRIPS and panelOps falls back to door.slab; useCommit.ts gains useDoorEdit (column + card share mid-rail behaviour, MID_RAILS_EDIT export); cutView exports shallowText, CUT_SAYS, lower, sentence — none.
57. Ruling: new label "Show the whole piece" on a non-door card; door without piece.from omits "Started from the …"; hardware picks show the whole-piece card until Task 15 — flagged for final review — cost: one screen-owned label not in the digest.
58. Ruling: Wood uses the app's kit Select with inline light colours — reviewer to judge against the scoped-stylesheet constraint.
59. Ruling: "pressing a tray item leaves the close-up" (Task 14 Leaving bullet) is tested in Task 15, which builds the tray — Task 14 tests Escape, Whole door and cut-row pick — cost: none if T15 carries it.
60. Ruling: accepted — transitions.ts as the one module; CLOSE_UP_VIEW not re-exported (no importer); file sizes noted for final review — reviewer to check the adjusted earlier tests weren't weakened and "close-up click doesn't pick" against the mockup.
61. Ruling: edge pull on the right stile lands on local `bottom` (rotation [0,0,90], normal [1,0,0] per hardwareBox) — the plan's "mirror's local top" was wrong; engine owns it; "at x 40" read as 40″ up — none.
62. Ruling: the screen strips validateOps' locator prefix ("ops[N] (kind): ") when it shows an error; the message after it stays verbatim — formatting, not rewording; "ops[0] (add_hardware):" is not human copy — applied once in the refusal display so every refusal benefits — cost: a multi-op refusal loses which op failed (the screen sends one edit per batch anyway).
63. Ruling: accepted — screenStore.armed becomes {key,type}|null + dropFace (numbers.test updated); hitAt ref shared by Stage and tray via DesignerScreen; tray + hardware card on doors only; every over-tenon warning shown; new copy "{d} from the back/front of the door" for an off-centre thickness distance (flag for final review); model/hardwarePlace.ts imports drawing/ (layering, reviewer to judge).
64. Ruling: no-job piece uses strict subsets of the digest's lines (lede "…adds a new door.", toast "Started a new door from {name}.") — no new words — none.
65. Ruling: .toast z-index 28 → 35 so toasts show above the shelf scrim — none.
66. Ruling: a failed createModel toasts "POST /api/models: 400" (jobsApi.apiFetch reads no error body; shared app code left alone) — rare path, deferred to final review — cost: an unfriendly toast if the server refuses a new door.
67. Ruling: accepted extras — save waits for in-flight posts (server saves its copy), double-click/Enter guards, failed save keeps the popover; open-door tag matches piece.from.library_id (sturdier than the mockup's name); shelf pictures keep glue-line decals like the stage — none.
68. Ruling: SaveForm keyed on the loaded model's own id (model?.id), not the store's modelId — load() sets modelId while the old model is still shown, so keying on it would re-seed from the old door — none.
69. Ruling: the plan's docs/AGENT_HANDOFF.md is AGENT_HANDOFF.md at the repo root (docs/ has none) — path slip — none.
70. Ruling: on a phone the Doors shelf and "Save as a new style" are hidden too (with Undo/Redo/menu) — spec §186/§318 "No editing"; starting a door or saving a style changes the job/library — cost: can't start a door from the phone (easy to restore).
71. Ruling: on a phone, stage hints that describe editing (magnifier, "sizes and choices", "drag from the bottom") are hidden, no new copy — cost: no hint text on phones.
72. Ruling: accepted — NumbersColumn not rendered on phone (no change to it); TopBar/StageLabels/HardwareCard/JointCard touched outside the list; drawing labels are text on phone so no why from the drawing (spec only asks to read sizes); leading stile = right stile (D§2.12 edge pull on the right stile); phone CSS height not in mockup — none.
73. Ruling: fix wave = Important #1–#3 + minors #4, #5, #7 — #1/#2 are the reviewer's must-fix, #3 is a plan deviation, #4/#5/#7 are cheap and in files the fixer is already in — cost if wrong: a little extra code in one fix wave
74. Ruling: way out of the designer = brand "Tenon" links to /jobs and the job name links to that job's page, both on phones too — the spec's top bar already carries brand + job name, so links add no new chrome; the classic's "Back to models" had no place in the mockup — cost if wrong: two links to restyle or move
75. Ruling: a failed load clears the model; a 404 reads "This piece was deleted." — reviewer's copy, plain and true; no digest copy exists for it — cost if wrong: one string
76. Ruling: keep jobId after a failed load — the common case is a tab to a deleted sibling, where the job link and tabs are the way back; the wrong-job case needs a long-lived session hopping jobs onto a stale id — cost if wrong: another job's name/tabs above the error, and the shelf would start a door in that job

## Deferred minors, in order

Small findings the reviews left for later. Each was judged not worth holding the branch for. They are written as the reviewers wrote them, with file and line where they gave one.

- Task 2: minor (deferred): panelOps strips ≤1 incl. 0/−3/NaN → glue_up null, no refusal (doorOps.ts:247-250) — Task 12 parses the stepper; Review Focus 4
- Task 2: minor (deferred): haunchDefault repeats engine U/4 instead of reading the engine's default band (doorOps.ts:188-191), plan-shaped
- Task 2: minor (deferred): fixes.ts:2-3 comment says "count under 1"; RULE_BAD_COUNT covers any non-whole count
- Task 2: minor (deferred): stepMiddleRailsOps sends unlabeled set_number mid_rails on a door with a mid rail but no number (doorOps.ts:402-404); no starter reaches it
- Task 2: minor (deferred): removeMiddleRailOps fallback sends a lone remove_board the engine refuses (doorOps.ts:293), untested
- Task 2: minor (deferred): jointKindOps sends through: doorThrough(door) on mt→twin too, so on an externally mixed door a blind rail turned twin becomes through (doorOps.ts:104-110)
- Task 2: minor (deferred): blind door now carries explicit through:false where it was absent — no engine effect (hidden.ts tests === true)
- Task 3: minor (deferred): a failed load then leaving the piece can overwrite a kept history with an empty one (rare)
- Task 3: minor (deferred, HIGH for final triage): failed load leaves model = previous piece's doc with modelId = new id; an edit validates against A and posts to B, applying if revs and ids coincide (two doors from one starter share ids) (modelStore.ts:423-424, pre-existing)
- Task 3: minor (deferred): `saving`/pending is global, so B drops foreign model_changed while A's posts drain (modelStore.ts:215,262,636)
- Task 3: minor (deferred): reconnect refresh onOpen ignores the queue (no saving guard / generation bump) (modelStore.ts:603-620)
- Task 3: minor (deferred): a post refused after its piece was closed is lost silently (modelStore.ts:323)
- Task 3: minor (deferred): 'remote' covers both foreign writes and turned-down posts — covered by the Task 9 ruling above
- Task 3: minor (deferred): echo check equality-only; data.rev <= model.rev would avoid needless refetch (modelStore.ts:635)
- Task 3: minor (deferred): store closure state (tails, generations, pending, refusals) not reset between tests
- Task 3: minor (deferred): test at modelStore.test.ts:386-404 never reaches the saving guard (emit rev 3); no test for onOpen bumping commit 'remote'
- Task 3: minor (deferred): a 500 with empty error text resyncs but shows no message (modelStore.ts:285)
- Task 3: minor (deferred): result.errors throws on a bare JSON null body (modelStore.ts:282, pre-existing)
- Task 4: minor (deferred): trees read b.dims / alignedExtent instead of explain term values (why.ts:145-149,180,207-211)
- Task 4: minor (deferred): movedBoards compares against the model as passed, not a re-evaluated baseline (affected.ts:73-81)
- Task 4: minor (deferred): partsUsing returns the memoised array; type readonly string[] (affected.ts:30)
- Task 4: minor (deferred): haunchWhy repeats haunchU's lookup (why.ts:411-417 vs doorOps.ts:190-197)
- Task 4: minor (deferred): placeRule returns 'across' for every fills axis; relies on callers' 'at' check (why.ts:157-162)
- Task 4: minor (deferred): "door width/height" captions appear in generic mode (plan-mandated)
- Task 4: minor (deferred): no tests for size.1 vs D§2.3 or whyForAxis on at/mirror axes
- Task 5: minor (deferred): mid-rail twin "no stub between" ruling untested (cutView.ts:326, jointFacts.ts:74); top-rail twin end note untested
- Task 5: minor (deferred): non-door loose rows renamed "Loose tenons for the …"; two loose rows of different sizes on one rail collide on key loose:{first} (cutView.ts:134)
- Task 5: minor (deferred): negative bearing prints "sits −1/32″ into each groove" (cutView.ts:121, jointFacts.ts:131); digest has no copy
- Task 5: minor (deferred): facts use door thickness not the rail's own (jointFacts.ts:40,103)
- Task 5: minor (deferred): 1/4″ bearing minimum duplicated in joinery.ts:18 / jointFacts.ts:131 vs engine private MIN_PANEL_BEARING
- Task 5: minor (deferred): railEnd / readDoor ignore joint.enabled (joinery.ts:44, door.ts)
- Task 5: minor (deferred): jointFacts runs a whole generateCutlist for one loose length (jointFacts.ts:151)
- Task 5: minor (deferred): cutView takes cut and swing separately; Task 13 must pass the same swing used to build cut
- Task 6: minor (deferred): role 'other' parts drawn from worldAABB, wrong if turned; drawGeneric uses worldOBB (doorScene.ts:329-335)
- Task 6: minor (deferred): stopped grooves drawn full length (doorScene.ts:208-235)
- Task 6: minor (deferred): paint returns shared METAL_RGB/LOOSE_RGB arrays uncopied (doorScene.ts:112)
- Task 6: minor (deferred): shared helpers (paint, woodRgb, markDrop, hardwareShapes, HIDDEN_LINE) live in doorScene.ts; genericScene imports them — Task 7 may extract to drawing/paint.ts
- Task 6: minor (deferred): rect()/obbFaces duplicate boxFaces quad building; boxEdges shares point arrays
- Task 6: minor (deferred): no drawGeneric hardware/dropFace test; no apart mid-rail case; test-local boundsOf duplicates projection's
- Task 7: minor (deferred): panel along-grain reach drawn at full groove depth, not fitPanel's 1/16 end clearance (jointScene.ts:316-318) — follows digest §3.3
- Task 7: minor (deferred): jointScene.test.ts:142 title says every mode, runs only together
- Task 8: minor (deferred): close-up through-tenon why built locally (jointDims has no explain); tenon z centre; shrink % picked as fitPanel picks it — small duplications
- Task 8: minor (deferred): end-label title per rail not per end — mixed-kind ends mislabelled (dims.ts:181)
- Task 8: minor (deferred): unlinked joint sizes follow with why null — dead click (dims.ts:182,366-367,396,400)
- Task 8: minor (deferred): grooveKey reads stile.board.links not sourceOf (dims.ts:373-374)
- Task 8: minor (deferred): "door" hardware titles on non-door models (dims.ts:282)
- Task 8: minor (deferred): groove width from sg.z span not groove.width (dims.ts:434); rabbet bearing z departs from mockup m.G[1], untested (dims.ts:453)
- Task 8: minor (deferred): duplications — shrink-% choice (dims.ts:448-449 vs panel.ts:94-97, could drift), through why, tenon z, AXES/DIM_KEYS/RAIL_NAMES
- Task 8: minor (deferred): rotated generic board can lose a size label; no on-its-side test (dims.ts:243-248)
- Task 8: minor (deferred): pixel-exact tests brittle (test:571-580,637-681); dims.ts 613 lines
- Task 9: minor (deferred): useCommit.ts:92 — a 422 resync bumps generation; a later queued commit's send returns false and keys the refusal to the second row
- Task 9: minor (deferred): useCommit.ts:41-45 changedKeys duplicates describeChanges' 1/64" comparison — export key list from changes.ts
- Task 9: minor (deferred): useDesignerData.ts:38-39 mcSwing override redundant with buildCutlistOpts (two fallbacks: literal 4 and SETTINGS_DEFAULTS)
- Task 9: minor (deferred): ModelMenu.tsx:37-42 Rename calls modelStore.dispatch directly, not useCommit (Global Constraint: every change through useCommit)
- Task 9: minor (deferred): ModelMenu.tsx:81-85 portaled menu uses app theme tokens outside .dz (dark over light-only screen); ChevronDown resized to 16px by .dz .tb svg
- Task 9: minor (deferred): harness.tsx:272 answers rev conflict 422, server sends 409 (client branches on body.ok)
- Task 9: minor (deferred): shell.test.tsx:40-49 commitHook mounts a second provider + router, not disposed; different CutlistOpts (cache miss)
- Task 9: minor (deferred): router.tsx:170 importing routes runs createBrowserRouter at import time in tests
- Task 9: minor (deferred): no test that a same-rev reconnect keeps "Reconnected — model refreshed"
- Task 9: minor (deferred): shell.test.tsx:61 comment says echo "waits: ours is out" but it's skipped as own-rev (modelStore.ts:647) — comment only
- Task 10: minor (deferred): Escape `editing` guard (DesignerScreen.tsx:56) and defaultPrevented guard (:70) untested — carried to Task 11 (src:'draw' labels): test editing+why+Escape keeps why open
- Task 10: minor (deferred): blur-commit (InlineInch.tsx:46, D§2.1) untested
- Task 10: minor (deferred): no tests for .bad over .hot, magnifier hidden on typed row, stileWidth box fallback, isCount on non-door
- Task 10: minor (deferred): NumbersColumn.tsx ~350 lines, three jobs (columnGroups, actions hook, component) — could move pure parts to model/ with re-exports
- Task 10: minor (deferred): removalToast keys on any remove_board op; no test that the first − click doesn't toast
- Task 10: minor (deferred): Tokens.tsx plain() writes negatives with hyphen-minus, not U+2212
- Task 10: minor (deferred): a 'col' editing for a hidden row would leave Escape dead (unreachable today); carried to Task 11 for src:'draw'
- Task 11: minor (deferred): stagePaths.ts paint contract (decal order, 2-point stroke, edges 0.7, cut ×1.05, hatch ×0.66 @0.8) untested — carried to Task 14 (add stagePaths.test.ts with hand-made shapes; T14 uses those branches)
- Task 11: minor (deferred): ResizeObserver refit with a measured size and onPointerCancel mid-drag untested (Stage.tsx:94-110, :254)
- Task 11: minor (deferred): 1000″ test title says "fits the stage" but asserts only finiteness + 996 label (stage.test.tsx:543)
- Task 11: minor (deferred): src:'draw' stuck guard lives in StageLabels (mounted only while drawing) — blank stage wouldn't clear it; all current paths clear editing anyway (StageLabels.tsx:63)
- Task 11: minor (deferred): Stage imports CLOSE_UP_VIEW from NumbersColumn (better in screenStore); "typing on the drawing" predicate duplicated Stage.tsx / StageLabels.tsx:55
- Task 12: minor (deferred): openJoint duplicated RailCard.tsx:73-76 / Stage.tsx:259-262, near-copy NumbersColumn.tsx:193 — carried to Task 14 (one shared openJoint)
- Task 12: minor (deferred): joint-choice guard M:2001 (only open close-up when none open) not ported (RailCard.tsx:106-109) — carried to Task 14
- Task 12: minor (deferred): Movement tokens + radial/tangential rule copied (PanelCard.tsx:50,67-73 vs why.ts:461-474, dims.ts:459, core panel.ts:94-97); no-radial fallback untested — export movementWhy/shrinkPct from why.ts
- Task 12: minor (deferred): lower/sentence text helpers exported from cutView.ts only for Card — move to a text util
- Task 12: minor (deferred): Strips shows board prop while stepStripsOps edits door.panelSource ?? door.slab independently (PanelCard.tsx:106)
- Task 12: minor (deferred): no tests for panel_fit null, species outside solid list, role 'other' card; doorOps.test.ts:808 uses slabOf before its const
- Task 12: minor (deferred): unpick (Card.tsx:41) leaves joint set (mockup pick(null) clears it); PlainCard hint shows with a board picked — carried to Task 14
- Task 13: minor (deferred): pickPart/pickHardware/reducedMotion duplicated CutPanel.tsx:33-41 vs Stage.tsx:57-58,247-248; Stage's hardware pick leaves noteEdit set (D§2.4) — carried to Task 14 (one shared pick/openJoint/reducedMotion module, all callers use it)
- Task 13: minor (deferred): faceWord/hardwareRows (CutPanel.tsx:103-138) model logic in UI file, catch branch + p.on fallback untested — move to model/hardwareList.ts
- Task 13: minor (deferred): hardwareRows recomputed every render (CutPanel.tsx:185) — memoise on model
- Task 13: minor (deferred): aria-label on td may not be read over stacked fraction (CutPanel.tsx:60)
- Task 13: minor (deferred): hoverRow sticks if its row unmounts under the pointer (CutPanel.tsx:77-80)
- Task 13: minor (deferred): Swing splits cutView's sentence at "Settings" (CutPanel.tsx:168-177)
- Task 14: minor (deferred): D§2.2 stepper snap-to-1/16 not pinned (NumbersColumn.tsx:247) — add 3 1/32 + → 3.125
- Task 14: minor (deferred): Together check can't tell Together from Apart (closeUp.test.tsx:437,441) — pin dashed count (run.cjs #216 = 7)
- Task 14: minor (deferred): "close-up open" checked five ways (Stage.tsx:75, Card.tsx:153, NumbersColumn.tsx:186, Refusal.tsx, JointBar) — export one closeUpOf beside transitions
- Task 14: minor (deferred): useChooseJoint/JOINT_KINDS/jointAdds in RailCard.tsx, closeUpTitle in JointCard.tsx imported by Stage — move to a non-component module
- Task 14: minor (deferred): Stage.tsx:225 computes lit in the close-up (unused); NumbersColumn.tsx:236-238 redundant clears after openJoint
- Task 14: minor (deferred): sizes — Stage.tsx 392 (split close-up frame/camera), NumbersColumn.tsx 387 (split haunch branch)
- Task 15: minor (deferred): faceOf (DOM attrs) + hitOnFace (camera inverse) in model/hardwarePlace.ts:75,86 — move to drawing/hitTest.ts; model/↔drawing/ now import each other
- Task 15: minor (deferred): no test with a non-zero stage rect (Stage.tsx:258); tray onCancel ghost/dropFace clearing untested; snap edges untested (just outside 0.75, stile near rail centre, back face, ≥0 clamp)
- Task 15: minor (deferred): an empty-but-successful hardware shelf hides the whole tray (HardwareTray.tsx:156,:53)
- Task 15: minor (deferred): inline armed:null patches (HardwareTray.tsx:77,80,124) despite disarm(); local-refusal patch ×3 (HardwareTray.tsx:77, HardwareCard.tsx:29, NumbersColumn.tsx:197) — add refuseLocally() to transitions.ts
- Task 15: minor (deferred): ROUND set duplicated hardwarePlace.ts:66 / doorScene.ts:33
- Task 15: minor (deferred): usePlaceHardware/armedHint in HardwareTray.tsx used by Stage; useHardwareDistance in HardwareCard.tsx used by StageLabels — move to useHardware.ts
- Task 15: minor (deferred): placement success inferred from commit.n changing (HardwareTray.tsx:81-85)
- Task 15: minor (deferred): Stage.tsx 425 lines — useHitAt extraction (Stage.tsx:255-268)
- Task 16: minor (deferred): shelf refetches the job (DoorsShelf.tsx:162); a Start before it returns toasts without the job name
- Task 16: minor (deferred): Escape/Cancel don't cancel in-flight work — closed save still saves after posted() (SaveStyle.tsx:51); pending createModel still navigates (DoorsShelf.tsx:176-190)
- Task 16: minor (deferred): no focus management / aria-modal / trap on the shelf; save popover focus not restored (mockup has the same gap)
- Task 16: minor (deferred): picture bounds include hardware shapes (DoorsShelf.tsx:91-98)
- Task 16: minor (deferred): a saved style named like a starter gets no "Saved by you" tag (plan-mandated name rule)
- Task 16: minor (deferred): .pic fixed 236px — a door over ~87″ spills over the lede
- Task 16: minor (deferred): pictureOf/sizeLine pure helpers in the component file; messageOf duplicated SaveStyle.tsx:56-57
- Task 16: minor (deferred): toast test spends 2.9 s real time against 5 s timeout
- Task 16: minor (deferred): save guard checks saveOpen now, not this popover instance — close+reopen within one post round-trip still saves the old name (SaveStyle.tsx:57)
- Task 16: minor (deferred): remount on piece change pulls focus into the name input (SaveStyle.tsx:37,75)
- Task 16: minor (deferred): a sent save's success closes a popover now showing the new door (SaveStyle.tsx:59) — one request wide
- Task 17: minor (deferred, FLAG FOR FINAL REVIEW): Stage face paths keyed by index — a pointer-down during the 320 ms commit tween can resolve to another face; acceptance walk runs with reduced motion to avoid it; key by part+axis+sign
- Task 17: minor (deferred): text chips keep hover colour/ring on phone (designer.css:86,88,234 vs :266)
- Task 17: minor (deferred): stage hint choice written twice (Stage.tsx:400-402); Stage.tsx 431 lines
- Task 17: minor (deferred): read-only reset is a raw set() in DesignerScreen.tsx:60, not a transitions.ts helper
- Task 17: minor (deferred): StageLabels builds click + sets hoverNum when read-only (StageLabels.tsx:95-101)
- Task 17: minor (deferred): JointCard three adjacent !readOnly guards (JointCard.tsx:60,75,89)
- Task 17: minor (deferred): phone.test.tsx:264-265 five scenarios in one it; no slab phone test; broken comment :14-15; acceptance panel check uses fitPanel (also assert golden dims 10.5 × 11.375)
- Task 17: minor (deferred): phone card still says "Started from the … on the Doors shelf." (Card.tsx:133) — a fact, kept
- Task 17: minor (deferred, FLAG FOR FINAL REVIEW): no way back to Jobs from the designer (brand is a div TopBar.tsx:49, menu hidden on phone, Root bare Outlet router.tsx:90-92) — desktop has the same gap
- Final review: minor (deferred): #6 event dropped while saving never re-checked (pre-existing, modelStore.ts:648) — stale until next edit's 409
- Final review: minor (deferred): #8 empty piece's "Start from a door on the Doors shelf" makes a second piece and leaves the empty one — ask Brian
- Final review: minor (deferred): #9 hooks/helpers exported from component files (NumbersColumn, HardwareTray, HardwareCard, JointCard); split Stage.tsx pointer handlers; dims.ts 623 lines — post-merge tidy
- Final review: minor (deferred): #10 model/hardwarePlace.ts imports drawing/ — move faceOf/hitOnFace to drawing/hitTest.ts
- Final review: minor (deferred): #11 duplications: shrinkage/fitPanel constants in PanelCard, refusal patch ×3, shelf-open ×2, JointBar "Next joint" sets joint directly (keeps a refusal openJoint would dismiss)
- Final review: minor (deferred): #12 DesignerPage statically imports DesignerShell + RenderShell so the SVG screen's chunk carries three.js; no error boundary around designerData
- Final review: minor (deferred): index-keyed stage face paths (Stage.tsx:357) — test-only hazard; key by part|axis|sign|n to let the acceptance walk run with motion
- Final review: minor (deferred): ⌘K while typing a number opens the palette and the blur commits the number (same as clicking away; the classic ignores ⌘K while typing)
- Final review: minor (deferred): Doors shelf / "Save as a new style" buttons show over a piece that failed to load (Save is inert there; the shelf starts a door in the job shown)
- Final review: minor (deferred): negative bearing may still print a signed inch value in jointFacts.ts:130,138 ("… at its driest") and dims.ts:461's label
- Final review: minor (deferred): no retry after a non-404 load failure (active tab is a no-op; SSE reconnect or reload recovers)
- Final review: minor (deferred): CommandPalette fixed 540px width (pre-existing)
