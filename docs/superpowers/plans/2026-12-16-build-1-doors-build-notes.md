# Build 1 (doors of any layout): build notes

Plan: docs/superpowers/plans/2026-12-16-build-1-doors.md (19 tasks)
Specs: docs/superpowers/specs/2026-12-16-door-layouts-design.md, 2026-12-16-furniture-knowledge-design.md, 2026-12-16-coverage-map.md
Branch: `furniture-knowledge`, off main a0b11f2. Not pushed, not merged, not deployed.

The build ran subagent-driven. Each task was built by one agent and reviewed by another, with a fix round where the review asked for one. Once all 19 tasks were done, one more reviewer read the whole branch and one fix wave followed, then a re-review of that wave. This file keeps every decision I made on Brian's behalf (the rulings) and every small issue set aside for later (the deferred minors). The working ledger they came from has been deleted.

## Where it ended

- All 19 tasks are done and reviewed clean. The whole-branch review asked for fixes, and the fix wave's re-review came back clean.
- Tests at the end: core 828 passed / 1 skipped, server 144, web 1136 (48 files); typecheck of all three and the web build clean (head d68d6e5).
- The acceptance walk (`packages/web/src/designer/__tests__/layouts.acceptance.test.tsx`) goes through every item in door design §9 on the screen, plus the coverage map's glass-front cabinet door and the "a rail in each column" layout.

## What the whole-branch review caught (fixed in the fix wave)

- **The cut list on screen assumed both ends of a rail match.** A rail in one column of a mullion has a 3″ tenon into the stile and a 2 3/8″ tenon into the mullion. The screen printed "3″ at each end". Parts that receive the new tenons, such as mullions, also lost their mortise notes. Each end is now laid out from its own joint, and mortise notes come from the engine. The same fix went into the drawing, the rail card, the joint card and the mullion button.
- **The story stick treated both stiles as one.** There is now one stick per stile, and one for each mullion that rails go into.
- **The new "tenons meet inside a part" check also refused the ordinary table-leg corner.** That could leave a saved table that would not open. The check now covers only tenons coming from the same or opposite faces, which is the door case.
- **The deploy steps were wrong.** "Deploying build 1" in AGENT_HANDOFF.md was rewritten so the rehearsal starts the a0b11f2 build and the new build on two copies of the live DB. `packages/server/scripts/compare-cutlists.mjs` (read-only) then compares every cut list.

## Left open: Brian decides

- **R68, fixed after the merge (ea7aaf8, 0c87f39): a cabinet-style door with a mullion couldn't take tenoned rails on both sides of it.**
  - Starters such as "Two panels side by side" are built with stub or butt joints, so their splits have no divider-tenon number.
  - Choosing Tenon on rails either side of the mullion gave each mullion end the full tenon length, and the engine refused, saying the tenons would meet inside the mullion.
  - Now a tenon chosen on a split without that number makes it (the shop's divider tenon rule) in the same batch, one undo step. The joint buttons of a mullion or middle rail wait for How I build to load, since the rule uses its clearance.
- **M16.1:** after a split, the pick clears and Brian has to click the new divider.
- **M18.4:** a part renamed back to its automatic name stays "renamed", so it no longer follows later automatic names.

## Before any deploy

Follow "Deploying build 1" in AGENT_HANDOFF.md:
- Back up the live DB first, with an absolute path.
- Hand-copy migration 007 into `packages/server/dist/migrations`.
- Rehearse on copies: run the a0b11f2 build on copy A and the new build on copy B, then run compare-cutlists.mjs.
- Check the new build's start log counts: conversions, "left as they were", starters replaced/kept, nine seeded.
- Reload open Tenon tabs after the deploy.

Check these at rehearsal: M-final.4 (the script doesn't count items that exist on only one side) and M-final.7 (the ssh name).

## Note for builds 2 and 3

The plan had no task that checked the designer's cut view against the engine's per-joint notes on asymmetric layouts. That gap is why C1 got through review after review while the engine was right. Add that check to the plans for cabinets and tables.

## Rulings I made

Each ruling says what I decided, why, and what it costs if I was wrong. They are listed in the order I made them. R1–R10 come from the pre-flight scan, R63–R68 from the whole-branch review.

- R1: FrameDoorSpec.numbers gains optional `mid_rail_w`, `tenon_len`, `tenon_t`. A number given in the spec is a plain value (source 'piece'); a missing tenon_len/tenon_t follows its How I build rule (source 'how_i_build'). The root rails split uses mid_rail_w if present, else makes it following stile_w (source 'block'). Three-panel starter gives tenon_t 0.5 and mid_rail_w 5 and omits tenon_len (rule gives 3, golden). Six-panel gives mid_rail_w 8 so its lock rail is made 8″ with double tenons. — golden tenon_t is 1/2, rule gives 9/16; spec 5.3 middle-rail default — cost if wrong: low, a number's source/rule.
- R2: set_number also accepts `source?` (and `block?`). — T6–T9 set both through ops — cost: none.
- R3: T2 graduated test expects openings listed from the low coordinate: [10.333…, 9.333…, 8.333…] (smallest at the top). Plan's array order was a typo; "openings" test [17,6,5] already follows this order. — cost: none.
- R4: T4: two mortises (different joints) in one part conflict when they overlap or are less than 1/16″ apart; max = largest equal tenon length leaving 1/16″ between them, rounded down to 1/16. Tests: 1 1/2″ each into a 3″ rail → error "each 1 7/16″ or less"; 1 7/16″ each → no error. — jointLayout's mortise depth equals the tenon length (no clearance), so the plan's 1 3/8″ didn't follow; touching tenons are "meeting" in the shop — cost: a slightly different threshold.
- R5: T7: div_tenon_<k> is made only when some divider end in that split enters a divider (or, for mullions, a top/bottom rail). A root rails split whose ends all enter stiles makes none. — cost: none.
- R6: T8: setDividerPosition keeps the original split section's id as the parent of the new 'set' split; spaceEvenly restores it, so the deep-equal test stands. If an intermediate id truly can't be kept, the implementer documents why and the test compares boards/joints/openings/numbers/leaf sections. — cost: low.
- R7: T9 deliberately updates and commits the joints.golden snapshot before any `git checkout --` housekeeping; afterwards the checkout restores the committed (new) version. — cost: none.
- R8: Web suite is expected red from T11 until T14 (starters change shape before the web reads blocks), server library tests from T11 until T12. Each task runs the suites its steps name; T12 and T14 must restore green; final review requires all green. — cost: reviewers may flag; told them.
- R9: T14's minimal useBlockEdit uses SHOP_DEFAULTS; T16 switches it to useHowIBuild().shop. — cost: none.
- R10: T12 convertDocs leaves library_items.updated_at unchanged (models get rev+1 and updated_at). Untouched old starters still match created_at = updated_at. — cost: low.
- Ruling R11: keep the plan's ruleText copy "(the smaller of A and B − 1/4″) ÷ 2" (implementer's ruleText tweak stands) — the popover also shows the computed value, and a misreading costs at most 1/8″ only when the two rails differ — cost if wrong: copy tweak later.
- Ruling R12 (supersedes R11): revert takenOffAPair; binding copy becomes "the smaller of tenon length and ((the smaller of top rail width and middle rail width) − 1/4″) ÷ 2, rounded down to 1/16″"; add a test the two rules read differently — spec: the why popover must show the real arithmetic; cost: double brackets in copy. Fix round 1 sent.
- Ruling R13: Task 7 recomputes glue-up strips per new panel with Task 6's rule (not copied) — keeps pocket-door golden 4 strips — carry to T7.
- Ruling R14: section words for 4+ rows/columns read "row N from the top" / "column N from the left" (no trailing "section").
- Ruling R15: spec §5.2 wins: a nested "Middle rail" gets section words ("Middle rail, left section"); Lock/Intermediate rail names don't unless two share a name.
- Ruling R16: spec §5.2/§5.2 cut-list "Mullion ×3" wins over plan: mullions in one group all read "Mullion" (no numbers); middle rails stay numbered from the top when several share a name.
- Ruling R17: removing a split never removes mid_rail_w (door-wide middle-rail width, spec 5.3 "the door's middle-rail width"); only split-owned numbers (div_w_<k>, div_tenon_<k>, pos_<k>) are removed when unused — matches the old door (mid_rails 0 kept mid_rail_w) — cost: an idle number in the Numbers column.
- Ruling R18 (pre-flight for T9): glass and stop boards sit inside the bounding parts' rabbet/groove, so on uncut boards they overlap them and recomputeWarnings (collision.ts, no joint governs the pair) would raise UNRESOLVED_COLLISION "Glass overlaps Top rail with no joint" on the screen. Panels avoid this only because a panel board is stored at opening size (fitPanel sizes it in the cut list). T9: the collision pass treats a glass fill's glass and stops as seated in the frame parts bounding that section (read from the block record), so no warning; tested. — spec 5.5 wants the pane listed at its real size, so the board must overlap — cost if wrong: a hand-made overlap between glass and a bounding part goes unflagged (parts are rule-placed).
- Ruling R19 (pre-flight for T9): glass numbers (glass_t, glass_clear, glass_rabbet_w, glass_seat, stop_t) are door-wide (block set), made when the first glass section needs them, and dropped by the same unused-number logic as split-owned numbers when no fill reads them, whether the glass goes by setSectionFill or by splitSection (T7 left them behind). Sources: glass_t, glass_clear 'how_i_build'; the three followers 'block'. — plan "Numbers no other fill uses are removed" — cost: a typed glass thickness is lost when the last glass goes (undo restores it).
- Ruling R20: spaceEvenly flattens each child side on its own (a leaf side counts as zero dividers) — the brief's "both children are splits" can never hold for the pocket door's two middle rails (set one: the other nests on one side, the other side is a panel), so its own round-trip test could not pass — cost: none known.
- Ruling R21: accept the T6 change to sectionPlaces (row words through same-way, same-width nesting) — spec 5.3 says setting a rail keeps names — cost: other nested layouts read as before (implementer reports).
- Ruling R22: accept row-wide siblingsToMatch/sameInSiblings through nesting (six-panel's "a mullion in every row" in one call) and spaceEvenly keeping a nested set split (frieze rail keeps its 60″) — cost: none known.
- Ruling R23: rabbet_first on a section whose corner joint can't take a step (loose tenon, or any joint the step precondition refuses) is refused in shop words naming the joint and offering the other two ways, never built with an open rabbet — spec 5.5 principle: offer each sound way; silent wrong geometry is not one — cost: Brian can't pick rabbet first on a loose-tenon door until the engine steps loose tenons. Sent to implementer before review.
- Ruling R24: accept shoulderOps (step fix-up) appended through withNames so any layout edit keeps glass-corner steps right — a split next to glass changes which joints sit at glass corners — cost: reviewer may judge naming/placement.
- Ruling R25: "4 stop rows" read as stop quantity 4 (cut list merges identical parts: 2 rows × 2) — the cut list merges identical boards everywhere else — cost: none.
- Ruling R26 (pre-flight for T10, the load-bearing carry): copyMarkRefusal refuses a '__' creation id (board/joint/opening/hardware) only when the part before '__' names something that makes copies (a repeat) in the batch's end state, where it could clash with a rules-made copy; otherwise '__' ids are ordinary. Adding a repeat to a board whose '<id>__<k>' ordinary boards exist must be refused (or shown already refused). — converted doors keep brd_rail_mid__1 etc. as ordinary ids (plan: "same id"), so undo of removing one must pass — cost: an odd '__' id typed by Claude through the connector is accepted when nothing repeats.
- Ruling R27 (T10): converted numbers keep value/rule/follows and get source 'piece' (they are the door Brian built; How I build didn't exist), block 'blk_door'; mid_rails removed. — spec 5.5 source order — cost: why-popover line reads "Set on this piece" for old tenon numbers.
- Ruling R28 (T10): a board whose stored name differs from the name the old door would have given it goes into the block's `renamed` list; boards still carrying an old default name are left to nameOps (they take the new names at the next layout edit, or conversion runs nameOps once — implementer's call, reported). — plan test 'a renamed rail keeps its name' — cost: none known.
- Ruling R29: accept '__' always allowed in opening and hardware creation ids — the engine never copies openings or hardware, so no clash is possible (R26's own test) — cost: none.
- Ruling R30: accept "can't convert exactly -> stays plain boards, version bumped" and names applied once at conversion — never lose Brian's door; names settle once rather than at an unrelated later edit — cost: such a door has no block until fixed by hand.
- Ruling R31: accept both golden adaptations — a single 32x65 panel with grain up the door is the shop norm (R13 grain along the longer side); a rule-following tenon adapts, and the refusal still holds once the length is typed — cost: none.
- Ruling R32: revert the pinned tenon_t 0.5 on four/five/six-panel; they follow the How I build rule (R1: a missing tenon number follows its rule, source 'how_i_build'), so editing How I build changes new starters. Only the three-panel door keeps 0.5 (its golden). — spec table lists no tenon_t for them — cost: those doors get 9/16″ tenons by default.
- Ruling R33: old-starter deletion also requires the stored doc's boards (ids + dims) to equal the old starter's, built from core's legacy op lists and converted with upgradeDoc; anything else is kept (no starter_key). — never delete Brian's work on a name match — cost: a starter he only re-saved unchanged... is deleted as before; an edited one stays beside the new nine.
- Ruling R34: move shelvedDoc out of library.ts into its own small file so db.ts -> convertDocs.ts no longer cycles back to db.ts — ESM cycles break at module-init order — cost: one more file.
- Ruling R33b: widen the fingerprint to the whole piece except meta, rev, id, blocks and generated copies — every board field (name, species, dims, place, links…), non-generated joints, openings, hardware, piece numbers and size — and log what seeding removed and which old-named rows it kept (ids + names). Tests: differs only in species -> kept; only in hardware -> kept. — never delete Brian's work — cost: an old starter whose stored form drifted from the legacy list in any field is kept beside the new one (safe).
- Ruling R35 (T13): connector `count` is an integer capped at 20 (split_section 1–20; set_split_count 0–20, 0 removes the split) — M7.7, no real door has 20 dividers in one split and the 100-board limit refuses well before cost matters — cost: a 21-divider split needs two calls.
- Ruling R36 (T13): tools take section/divider ids only; commitEdit's build finds the frame block that holds the id (refuse in words when none does). — the plan's tool inputs carry no block id — cost: none.
- Ruling R37: accept note field, {refusal} return and the sibling modules. — cost: none.
- Ruling R38: add a `set_split_spacing` connector tool {model_id, expected_rev, section_id, spacing: even | graduated {step|ratio, from} | openings {sizes, from}} over core's setSplitSpacing — spec: "The connector gains tools for them (… change a split's count, spacing or width …)"; the plan's tool list dropped spacing; graduated/openings stays engine+connector only (no screen button, build 1) — cost: one small tool.
- Ruling R39: a cut-list (and change-strip) row whose parts share a name shows it once ("Mullion ×3"); when names differ only in section words (same text before the first comma) show that shared name once ("Panel ×3"); otherwise join distinct names with " / " ("Left stile / Right stile"), never ", " (names contain commas). — spec 5.2 "every part has a name… in the cut list" + "groups identical parts ("Mullion ×3")"; the name change from the old screen is spec-mandated — cost: a row of differently-sectioned panels hides which sections (the drawing shows them).
- Ruling R40: accept typing 0 in Middle rails = remove with undo toast (the new model's remove), and the T16-owned gaps. CARRY TO T16: the Numbers column "Middle rails" −/+ on a 'set' root split (six-panel) must not silently do nothing — hide them or show "Set" with Space evenly again, like DividerCard.
- Ruling R41a: accept doorOps.test 39 -> 38.375 — the three-panel starter's tenon_len follows its How I build rule (R1; "the tenon grows with the stile", furniture spec 5.5; same reason as R31) — cost: none.
- Ruling R41c: accept removing the last middle rail rebuilding the one panel with grain up the door (R13 grain along the longer side; R31) — cost: none.
- Ruling R41b: a panel a split edit makes, when its opening is the same size as a kept sibling's in the same split, is made like that sibling (turn + glue_up strips copied); otherwise R13 recompute stands. Kept panels keep theirs. — equal panels must be identical parts so the cut list groups them (spec 5.2 "Mullion ×3") and Brian's stepped strip count isn't lost on + — cost: a new panel next to a hand-tuned sibling inherits that tuning. Core change in split.ts (splitOps), fix round 1 to T14's implementer.
- Ruling R42: accept all six (parse message + reason is clearer; moves keep the main chunk small) — browser look is checked in the final acceptance walk — cost: none.
- Ruling R43 (T16): useHowIBuild revalidates (stale-while-revalidate) when the How I build page or the designer mounts, and a read never overwrites a newer saved whole — T16 feeds this shop into every layout edit, and Brian may edit How I build in another tab — cost: one GET per page mount.
- Ruling R44: the Numbers column hides split-owned numbers (div_w_<k>, div_tenon_<k>, pos_<k>); they live on their divider's card — width and position chips already, and the divider's tenon length as a chip on the card's Joint row. mid_rail_w stays (door-wide, R17); glass numbers are T17's. — spec 5.6/§10 "every other split's numbers live on its divider's card" — cost: none.
- Ruling R45: "Middle rails" on the Numbers column counts the root row through same-way nesting (2 on the pocket door with the lock rail set), never the top split's own divider count. — it must say what Brian sees — cost: none.
- Ruling R46: affected.ts hover preview uses the loaded shop; block edits wait for How I build to load (Divide/+/− disabled while loading; on a failed load the hook's defaults apply). — an edit made in the first moment must not use other widths than Brian's — cost: buttons disabled for one GET.
- Ruling R47: export SPLIT_OWNED (or an isSplitOwned helper) and the row/nesting helper from core and use them in web instead of local copies — one rule, two copies drift (same reasoning as T9's glassCornerJoints) — cost: a core export + rebuild.
- Ruling R48 (I1): the column's Middle rails count is live (−/+, typing) only when the root row is ONE plain even split (root even and rowOf(root).length-1 === root.split.dividers.length); otherwise it shows the row count held, with the existing held note. AND core spaceEvenly flattens upward: after a split becomes even, if its parent split runs the same way and is even, the parent re-flattens (recursively), so "Space evenly again" on every set rail gives back one even row — spec §5.3 "Space evenly again" must undo Set; a row that never re-joins is the core gap the reviewer found — cost: a small core change in arrange.ts + tests.
- Ruling R49: the implementer's new held note "Spaced by more than one split: use each rail's card" (rows held for reasons other than set/openings) stands for now; its wording ("split" is engine talk) is carried to T18 (words) with M16.6 — cost: one line of copy.
- Ruling R50 (T17): glass numbers (from setSectionFill) are door-wide: shown in the Numbers column with the other door-wide numbers only while the door has glass; not split-owned — R44 left them to T17; spec 5.6 door-wide numbers sit on the column — cost: none.
- Ruling R51 (T17): M9.5 fixed in T17: notes.ts stepped-rail note reads "N between shoulders, M on the back" (core test + web row test) — T17 owns the cut list and the rabbet-first test — cost: none.
- Ruling R52 (T17): every web reader of cut-list rows handles kind 'glass' (own Glass group under wood, no board feet, never merged with wood) — T9 carry — cost: none.
- Ruling R53 (T17 pre-review): web takes stepped-rail/rabbet numbers from core (export numeric helpers) and formats them with its own inT — one rule, one format (as R47) — cost: a core export.
- Ruling R54: the cut list's glass row reads "1/8″ glass" (with ″), not the brief's bare "1/8 glass" — global Inches rule + R53 one style; card sub already says "1/8″ glass" — cost: 3 test strings.
- Ruling R55: fold two one-liners into fix round 1: DoorsShelf.tsx:155 fillOpacity (shelf draws glass opaque; "Glass over panel" starter) and CutPanel.tsx:203 scope="rowgroup" — implementer has context; Brian sees the shelf — cost: none.
- Ruling R56 (T18 words): (a) R49 held note becomes "Spaced in separate groups. Change each one on its card." (mullions the same); (b) M16.6: a panel named by its section reads "the top panel" / "the top section's middle panel" (no "middle section panel"); (c) M17.5: a stop's .place reads "Holds the glass in its rabbet."; (d) M14.3: close-up/joint words name the part a rail actually enters (mullion or stile) from board names, never a hard-coded "stile"; (e) M14.6: names in a row read in order (1, 2, 3). — words should say what Brian sees — cost: copy + test strings.
- Ruling R57 (T18 why popover): carry M2.7 (show extend terms; graduated/openings explained as what they are, not as even), M3.4 (blk_ anchors at max/mid read their real value), M5.3 (1/3 shown as "1/3", not 0.3333), and the thirds sum: terms that aren't on the 1/32″ grid show with "≈" so the shown arithmetic is honest. Also M13.1/M16.2: withPartNames and the rename batch append labelOps (or use core withNames, which honours renamed) so pos_ labels follow renames. M16.14 (MCP space_evenly description) goes to T19 (docs). — cost: none.
- Ruling R58: the brief's "would give ${frac(value)}" is written with inT ("3″") — global Inches rule — cost: none.
- Ruling R59: fold into fix round 1 — partNoun (door.ts:81, JointCard.tsx:34) takes its noun from the part's block role (stile / mullion / rail), not the last word of a free-text name ("Stile B" gave "End of the b") — R56(d)'s point was stile vs mullion; role is the robust source — cost: small.
- Ruling R60: fold into fix round 1 — why.ts spacedOpening wording for odd divider counts ("0.5 steps from the middle opening" where none exists) is wrong text on screen; fix the words and add a matrix test (count 1–4, min/max, step/ratio) asserting evaluate(tokens) ≈ result and sensible words — cost: small.
- Ruling R61: odd-count spacing reads [even share] ± [step] × [0.5 / 1.5 …] captioned "steps from the middle divider" (no "half", no ÷ 2 chip); also make the matrix test's no-fractional-step guard real (assert the step-count token value is whole for even counts, and equals far/2 for odd) — plain words for a woodworker; the old regexes on labels can't fail — cost: small.
- Ruling R62 (T19): a defect the acceptance walk finds is fixed in T19 itself, each fix its own commit ("fix: … (T<owner>)") with a failing test first, listed in the report; anything needing a design call → NEEDS_CONTEXT, not a guess — the owning tasks are closed and their implementers' context is gone — cost: T19 may grow.
- Ruling R63 (final, I2): tenonsMeet refuses only tenons entering one part along the same axis (same or opposite faces — the door case spec §5.4 names); perpendicular pairs (table-leg corner) are not checked in build 1 (base a0b11f2 had no such check; mitred-tip handling is build 3's) — spec words "same or opposite edges"; a refusal that strands library pieces is worse than no check — cost if wrong: a too-long perpendicular pair isn't flagged, same as today's live app.
- Ruling R64 (final, C1+I1): the screen lays out each end of a rail / divider from its own joint (jointEnd per end) and says "at each end" only when both ends match, else names each end by the part it enters; mortise notes come from core (jointLayout / core notes) for every part that receives tenons, mullions and middle rails included; story sticks list each stile separately and a mullion that receives rails gets its own stick — spec §3 anti-goal "a cut list that looks right but is wrong" — cost: none.
- Ruling R65 (final, I3/M19.4/M10.4): the rehearsal compares against what a0b11f2 shows Brian: run the a0b11f2 build on copy A and the new build on copy B (DATA_DIR, another port), fetch every model's cut list over the existing HTTP API with a small read-only script (packages/server/scripts/compare-cutlists.mjs, two base URLs, prints a per-model diff + rule-error counts), check the startup log counts; absolute DATA_DIR paths, no '~'; add "reload open Tenon tabs"; fix expected_rev line and header — the one gate guarding live data — cost: one script.
- Ruling R66 (final): fold in final-review Minors 1 (connector rename_part appends labelOps / uses core withNames), 2 (loose-tenon words name the part), 3 (check: groove links when a converted door lacks groove numbers — test; refuse in shop words or skip the link), 6 (shoulderNote 1e-9), 7 (one summary log line for converted library items that keep a rule error), 8 (stale comments: split tenon field, oldStarters header = M12.8); and M19.1. Minors 4, 5 stay deferred — cost: small.
- Ruling R67: doorScene tenonBoxes and RailCard "at each end" are the same symmetry assumption R64 forbids ("the screen never assumes symmetry") — they belong to this wave, not a second one; sent back to the same fixer before the scoped re-review. fill.ts glass refusal number words stays deferred (M-final.1). — cost: one more fixer turn.
- Ruling R68 (residual, load-bearing — surface to Brian): butt/stub-template doors (the cabinet-family starters, e.g. "Two panels side by side") make splits with no div_tenon number; choosing Tenon on rails either side of a mullion gives each mullion end tenon_len and core refuses "tenons would meet inside Mullion" — a safe refusal (no wrong number reaches the cut list) but a dead end on a starter path; fix = create div_tenon_<k> (dividerTenonRule) + set_block in the same batch when a tenon kind is chosen on a split without one (or splitSection makes it whenever the door has tenon_len). Fixed after the merge, on Brian's "Do it": core splitTenonOps + jointKindOps prepends it (ea7aaf8, 0c87f39). — cost if left: cabinet doors with a mullion can't take tenoned rails both sides.

## Deferred minors

Small issues set aside during the task reviews, one line each. The whole-branch review sorted them and named the four that had to be fixed before merge: M19.4, M19.1, M10.4 and M12.8. All four were fixed in the fix wave. The rest stay deferred.

- M1.1 set_number inverse can't clear a group added to a group-less number (pre-existing; pinned by web test).
- M1.2 numberRules plain() renders negative literals with ASCII '-' instead of U+2212.
- M1.3 removeNumberRefusal ignores other numbers' rules: removing a number a rule reads gives the dependent's RULE_BAD_RULE wording, or passes silently if dependent has follows:false (dangling rule). -> carry to T7 (removing split numbers "that nothing else uses" must count rules as uses).
- M1.4 tests missing: ruleErrorKey numbers (swapped loops), value+rule together, follows:false on rule-less number, bad block id.
- M1.5 MCP set_number description stale -> carry to T13.
- M1.6 missingError wording repeats the name list.
- M2.1 divide even case restates repeatLayout's formula; test compares to a hand copy, not repeatLayout().
- M2.2 malformed spacing (sizes length != count, missing step/ratio, size<=0) refused with bad_spacing wording "use a smaller step…" — wrong advice; add superRefine or own message.
- M2.3 links.ts tooLow(String(v)) prints ASCII '-' for negative ratio; unreachable non-finite extend branch.
- M2.4 extendTerms for across uses 'place.across.extend' path that parseBoardPath doesn't have.
- M2.5 tests missing: undo span->divide->span; door-level graduated.
- M2.6 provisional box ignores extend (stub groove lookup slightly off).
- M2.7 web why popover ignores extend term and explains graduated/openings as even -> T18 (why popover) should show extend terms; carry to T18.
- M3.1 two structural refusals contain internal ids (sec_up, blk_door) — only via raw set_block.
- M3.2 remove_block undo appends instead of restoring list position (matters for multi-block, build 2).
- M3.3 no test: remove_block while a board is anchored to the block (should be RULE_UNKNOWN_ANCHOR).
- M3.4 web why.ts edgeExpr treats blk_ anchor at max/mid as 0 -> carry to T14/T18.
- M3.5 set_block block/section ids skip the '__' creation refusal (harmless; record exemption).
- M3.6 smells: usesOf comment, Checks declared after use, generic "Invalid input" for malformed spacing union.
- M3.7 hand-written Split/Section types beside zod (drift not caught).
- M4.1 twin test vacuous (one joint; skipped by joints.length<2) — make a real twin-vs-other case with thin web.
- M4.2 "so move A or B" wrong remedy for opposite-edge stubs (needs wider rail/shallower grooves); test only checks fragment.
- M4.3 off-square parts skipped; could compare in a's frame exactly — note for builds 2/3.
- M4.4 a failed board suppresses errors for its whole pair (accepted).
- M4.5 tests missing: z-axis separation; rotated a end to end via tenonsMeet.
- M4.6 conflict test is per-axis (Chebyshev), conservative.
- M5.1 shop.test "with no min" title misleading; three-width check weak (toContain).
- M5.2 three-width ruleText not pinned.
- M5.3 one-third renders "0.3333 × the piece's thickness" -> carry to T18 (render common fractions like 1/3).
- M5.4 ShopDefaults is parsed output type; T12 must parse stored JSON before passing to builders -> carry to T12.
- M5.5 open: three-width dividerTenonRule folds min left; text unpinned.
- M6.1 roundTrip helper sorts lists (invertOps appends re-added items at the end), so undo tests can't see order changes (e.g. a number moving to the end of the Numbers column after undoing a removal). Final review: decide whether order counts as "exact model".
- M6.2 invertOps returns [] when set_piece_size creates the piece -> makeFrameDoorOps on a piece-less model has no undo; callers (T13 connector, T16 screen) must size the piece first or accept no undo. Carry to T13/T16.
- M6.3 refusals matched by message text incl. part name; with R16 same-named mullions could hide a new refusal behind an old one (converted/hand-built docs only).
- M6.4 anchor check doesn't verify divide.index/count/spacing vs place in split; T7/T8 must keep them in step. Carry to T7/T8.
- M6.5 makeSlabDoorOps repeats the strip formula instead of glueUp; validate.ts imports sectionPlaces from frame.ts while keeping its own sectionsOf walker.
- M7.1 board limit now covers every piece (any 101st real board refused); refusal identity has no count so docs already over 100 accept more additions. Final review.
- M7.2 moveSection removes and re-adds joints (update_joint can't change a) -> joint order changes; later code must not rely on joint order (T14 joint groups!). Carry to T14.
- M7.3 number labels with section words go stale when a count change renames sections (spec 8.10 shows them on divider cards). Carry to T8 (restructure) / T16.
- M7.5 count change on 'openings'-spaced split always refused (sizes kept); card must hide −/+ for it (build 2). Carry to T16.
- M7.7 no early cap on count (cost ~O(n²); 300 rails ~0.5 s); T13 connector schema should cap count. Carry to T13.
- M7.9 hardware on a part a split would remove -> removeBoardRefusal refuses in words; untested.
- M7.10 mid_rail_w made by root split carries block:<blk> + source 'block' and persists after the split; any future "block-owned numbers go with the block" logic must treat it as the door's.
- M8.1 untested branches: spaceEvenly refusing to flatten a side with a different tenon number/joint kind (arrange.ts:142-144, jointKind 59-64); hand-set label kept until words change (names.ts:238); setDividerPosition on a graduated split. Final review.
- M8.2 arrange.ts canon/same is a file-local deep-equal; EVEN and Dir repeat split.ts:973-974. Final review.
- M8.3 names.ts:154-156 withNames drops a relabel for a new number made without a label (latent; every creator passes one). Final review.
- M8.4 spaceEvenly with a nested side keeping its own set rail spaces the other divider between the outer bounds, ignoring that set rail; a low frieze rail (e.g. 45) makes "Space evenly" refused. Carry to T16 (copy) / final review.
- M8.5 sectionWords of a nested side = its parent's words ('' under root) -> T16's "…and the split in the ${sectionWords} panel" would read "in the  panel". Carry to T16.
- ⚠️ openings count-change refusal is T7 code, unchanged here; accepted.
- M9.1 a rabbet_first corner with no joint or a disabled joint is not refused (no step there either). Frame blocks always make the corner joints; final review.
- M9.2 frame.ts:480 shoulderOps clears a non-corner joint's step that follows any number, incl. one linked by hand. Final review.
- M9.3 validate.ts:218 "a box joint joint can't take them" (type-to-words map). Final review / T16 copy.
- M9.4 untested: R23 not-M&T branch (butt corner); R24 via setSplitCount moving a rabbet-first section; sameInSiblings dropping glass numbers. Final review.
- M9.5 cutlist/notes.ts:76 "N between shoulders" gives the front shoulder only for a stepped rail; add "M on the back". Carry to T17 (cut list) / final review.
- M9.6 number-value lambda x3 (notes.ts:213, solids.ts:286, validate.ts:229) while split.ts exports numberValue; glass pane+stops collection x3 (solids glazingBoards, collision seatedPairs, notes glassNotes). Final review.
- M9.7 cutlist.ts:308 dead `continue` for glass in the materials loop. Final review.
- M9.8 validators.ts:123 passes raw model as "before" though the comment says evaluated. Final review.
- M9.9 jointLayout.ts:311 precedence `a === b > 0`, add parentheses. Final review.
- ⚠️ web consumers of kind:'glass' cut-list rows -> T17.
- M9.10 a joint bounding two rabbet-first sections with different rabbet depths: glassCorners keeps the last depth (Map overwrite); today every rabbet depth is groove_d, so moot. frame.ts:445 doc comment sits above the type, not glassCornerJoints. Final review.
- M10.1 convert.ts:57-71 convertDoor unguarded: a throw escapes upgradeDoc instead of falling back (R30). Carry to T12 (catch per row; consider wrapping in upgradeDoc) / final review.
- M10.2 convert.ts:228 old repeat_gaps opening's hand-given name dropped (renamed 'Panel'). Final review.
- M10.3 validate.ts:168 copy-clash message can blame the repeat when the new id is the culprit. Final review.
- M10.4 untested: id-taken / unlinked rail width / multi-panel-source fallbacks; a door from the old screen's addMiddleRailOps (random ids, mid_rails=1) — Brian's real doors were made that way; a door + free boards. Final review. ALSO before deploy: run upgradeDoc over a COPY of the live DB and compare every door's cut list (my check, not a task).
- M10.5 former copies keep their source's egv_ groove ids (duplicates across boards). Carry to T14 (don't key on groove id alone).
- M11.1 layouts.ts:859/864/866 hand-walk the tree with non-null assertions; use sectionsOf-style helper. Final review.
- M11.2 type-only import cycle Build (starters/index.ts:705 <- threePanelDoor.ts, layouts.ts). Final review.
- M11.3 door.golden "starters build" uses arrayContaining (count covered in starters.test). starters.test doesn't read mid_rail_w value 8 / frieze source directly. Final review.
- M12.1 pre-existing: runMigrations doesn't escape quotes in its backup path. Final review.
- M12.2 convertDocs logs plain console text inside openDb, not pino JSON. Final review.
- M12.3 library.test.ts:344 resized-door round trip no longer changes rail count (mid_rails gone); add setSplitCount batch. Final review.
- M12.4 convertDocs.test.ts 451 lines incl. seeding tests that belong with library seeding. Final review.
- M12.5 every start JSON-parses every doc; SQL pre-filter with json_valid/json_extract. Final review.
- M12.6 statements re-prepared per write in the transaction. Final review.
- M12.7 isObject duplicated (convertDocs.ts:40, howIBuild.ts:22); settings upsert SQL in howIBuild.ts:67 and library.ts:303. Final review.
- M12.8 core legacy/oldStarters.ts header (lines 3-6) still says deletion compares boards only. Final review.
- M12.9 convertDocs.test.ts:332 comment + helper name resizedPocketDoor stale (now saved under Three-panel name). Final review.
- M13.1 rename_part (and T18's screen rename) leaves a set divider's pos_<k> label naming the old part; append labelOps (or withNames, which honours renamed) to the rename batch. Carry to T18 / final review.
- M13.2 no test that rename_part inverts to one undo step; run helper's unknown-model path covered only for get_door_layout; rename_part on a generated board untested. Final review.
- M13.3 layout.test.ts:553/:906 glass_held reset runs only if earlier asserts pass; move into afterEach. Final review.
- M13.4 NO_MODEL literal duplicated (layoutTools.ts:952 / server.ts); local `const model = {…}` zod shape name. Final review.
- M13.5 core divide.ts:76 wrong-length openings sizes gives "need more than N″…" instead of "needs N sizes, one per divider"; layout.test only asserts errors.length>0. Final review.
- M13.6 set_split_spacing description "panel at that end is smallest" false for ratio<1 / step 0; set_split_count desc says by-openings refused but 0 and same-count aren't. Final review.
- M14.1 cutView.ts:189-196 a renamed draft never gathers again (A, B, B′ gives 3 rows); match on base key. Final review.
- M14.2 cutView.ts:259 reads unsorted d.boardIds[0] while finish sorts. Final review.
- M14.3 close-up wording assumes stiles ("Middle rail into the left stile") for a rails split nested in a mullion section (door.ts:79, JointCard.tsx:31/50, why.ts:56). Carry to T16/T18.
- M14.4 card.test '+ makes three middle rails' no longer pins the batch shape. Final review.
- M14.5 no test places hardware on a former-copy middle rail now that the copy refusal is gone. Final review.
- M14.6 changes.test:58 names read "Intermediate rail 3 / 2 / 1" (reverse order into rowNameOf). Carry to T18 (names) / final review.
- M14.7 midRailsOps returns [] for a non-even root split (disclosed; T16 carry R40).
- M14.8 split.ts ~600 closure `const like` shadows the joints-list `like` (~571); low-branch like-match untested. Final review.
- M15.1 useHowIBuild cache never revalidates (another tab's change unseen; page no-op guard then skips a needed PUT). CARRY TO T16 (R43).
- M15.2 hook-level race: a slow read landing after a save overwrites the saved whole (useHowIBuild.ts:43). CARRY TO T16 (R43).
- M15.3 refusal message lingers after a later no-op commit (HowIBuildPage Row). Final review.
- M15.4 `say` duplicated (useHowIBuild.ts:34, HowIBuildPage.tsx:73). Final review.
- M15.5 resetHowIBuild test export doesn't cancel an in-flight PUT. Final review.
- M15.6 20 ms real sleep in "saves go one after another" test. Final review.
- M15.7 SegmentedControl always role="group" with undefined aria-label on Settings; render group only with a label. Final review.
- M15.8 Settings link sits inside display preferences after "Viewport shadows". Final review.
- M15.9 HowIBuildPage.tsx 386 lines; pure readers could move out. Final review.
- M16.1 after a split the pick clears; Brian must click the new divider (spec silent). Final review / ask Brian.
- M16.2 useCommit withPartNames appends nameOps but not labelOps: renamed set rail keeps old pos_ label (same as M13.1). Carry to T18.
- M16.3 two toasts for one removal (card − at 1 "Removed: undo brings it back." vs column REMOVED_MID_TOAST). Final review.
- M16.4 resetHowIBuild doesn't reset saving/saved (useHowIBuild.ts:28-29,108-113). Final review (with M15.5).
- M16.5 divide.test.tsx:852 "a copy the app already has is never waited for" doesn't test its title. Final review.
- M16.6 copy reads "the split in the middle section panel" (sectionWords) vs spec's "the split in the top panel". Carry to T18 (words).
- M16.7 no way back to even for an openings split (only Claude makes them in build 1). Final review.
- M16.8 long comment lines (Card.tsx:6, DividerCard.tsx:6, NumbersColumn start doc). Final review.
- M16.9 test noise: TopBar act() warning in phone.test.tsx, Radix Missing Description. Final review.
- M16.10 divide.test.tsx 863 lines. Final review.
- M16.11 arrange.test.ts:102 title claims a "not even" parent case but only the joints case is tested (graduated/openings parent guard untested). Final review.
- M16.12 DividerCard.tsx:7 one very long header-comment line. Final review (with M16.8).
- M16.13 divide.test.tsx openHolding release() waits a real 20 ms in act (flake risk). Final review (with M15.6).
- M16.14 MCP space_evenly description (layoutTools.ts:155-157) doesn't say it re-joins a row upward. Carry to T18/T19 wording.
- M17.3 GlassCard Holds/HeldBy hand-roll .segs that PanelCard's private Segs renders (export Segs with disabled). Final review.
- M17.4 lib/cutlist.test.ts:135 "no materials line" assertion can't fail (fixture has no glass material). Final review.
- M17.5 a stop's card shows the pane's .place wording (Card.tsx:98-101). Final review / T18 words.
- M17.6 notes.ts:76 shoulderNote exact float equality front===back; use ~1e-9 tolerance. Final review.
- M17.7 doorScene.ts:38 GLASS_RGB repeats #cfe0e6 beside --dz-glass. Final review.
- M17.8 pre-existing suite noise (TopBar act(), Radix Missing Description) — same as M16.9. Final review.
- ⚠️ glass fill var(--dz-glass) + translucency only checked in jsdom; look in a browser at T19 acceptance.
- M17.9 lib/cutlist.ts:4 header comment says the table lives in DesignerShell's CutlistPanel (now ui/CutlistTable.tsx). Final review.
- M17.10 CutlistPanel wrapper (CSV/Print buttons, Materials, warnings) has no render test. Final review.
- M18.1 why.ts spacedOpening mirrors core divide.ts arithmetic (consider a core explain helper). Final review.
- M18.3 dims.ts:180-182 stile dims stay "Stile length/width/thickness" for a renamed stile. Final review.
- M18.4 renaming back to the automatic name stays in `renamed` (no way to give it back to the rules). Final review / ask Brian.
- M18.5 rename of a generated copy goes to its source (doorOps.ts:336), untested. Final review.
- M18.6 storyStick.ts:40 isMortised type guard returns false for non-null RailEnd (narrowing hazard); rail note from first mortised row only. Final review.
- M18.7 Next-joint test order partly tautological (same expression as JointBar). Final review.
- M18.8 withNames now adds shoulderOps to every web commit (idempotent, untested directly). Final review.
- M18.9 why.ts 624 lines; split ruleNotes/sourceLine/spacedOpening if it grows. Final review.
- M18.10 designer.css .renameline repeats .noteline. Final review.
- M18.11 WhyPopover.tsx:68 scrollHeight half of the measurement untested (jsdom 0). Final review.
- M18.12 why.ts:289 with no door (free boards) the noun is "part". Accepted.
- M18.13 popover height measured once per why/model/phone change; late font load can leave top slightly off (still scrolls). Final review.
- M19.1 AGENT_HANDOFF "Layout edits": "Each takes expected_rev" wrong for get_door_layout / get_how_i_build / set_how_i_build. Final review (doc that misleads an agent).
- M19.2 cut-list ties (species, whole bf, area) keep board-array order; undo re-adds at the end, so tied rows can swap (old behaviour). Add a name/id tie-break in core sort? Final review.
- M19.3 no test pins the space_evenly description (layout.test.ts pattern exists). Final review.
- M19.4 deploy rehearsal words only: generateCutlist opts source unsaid (loadCutlistOpts); VACUUM INTO '~/data/…' won't expand ~ (use /home/bhughes/data). Final review — this is the one pre-deploy gate.
- M19.5 AGENT_HANDOFF header date/chunk/test counts stale. Final review.
- M19.6 spec §3.6 heading still "(doc_version 2)". Final review.
- M19.7 §9 "every joint is cut" not asserted; fine() NaN check DOM-only. Final review.
- M19.8 acceptance helpers duplicated with acceptance.test.tsx (move to harness). Final review.
- M-final.1 fill.ts glass refusal still uses number words. Deferred.
- M-final.2 storyStick.ts:77-78 a stick gives one mortise depth per part (the first entry's); with a hand-typed per-joint depth it can say a deeper/shallower depth than the row. Deferred (hand-typed depth only).
- M-final.3 AGENT_HANDOFF.md:274 web test count says 1126 (now 1136). Deferred.
- M-final.4 compare-cutlists.mjs:302/310 items only on A with an old starter's name, and anything only on B, are listed but not counted (exit 0); start-log checks are the backstop. Deferred — check by eye at rehearsal.
- M-final.5 cutView.ts:374-376 every stile row's groove note read from the left stile (pre-existing, rare). Deferred.
- M-final.6 screen fractions to 1/32 vs core notes to 1/16 (pre-existing). Deferred.
- M-final.7 deploy section uses ssh bhughes@mini-canterbury; this PC's alias is `server` (192.168.50.25). Check at rehearsal.
- M-final.8 RailCard computes each tenon button by applying ops to a copy (cached per model); exploded view draws a rail tenon overlapping the unmoved mullion (pre-existing). Deferred.
