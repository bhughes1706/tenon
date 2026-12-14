# Part A build notes: the decisions made and what's left

The record of building plan part A ([2026-12-13-designer-rules-engine.md](2026-12-13-designer-rules-engine.md)) on branch `new-designer`, 2026-12-14. It holds every decision made on Brian's behalf while the plan ran, and every small finding left for later. The build ledger was deleted after this was written, so this file and `git log` are the record now.

## Where it ended

- Commits 823a7ff (plan + mockup) through f8193d8. Not pushed, not deployed.
- Checked on f8193d8:
  - the engine builds;
  - all three packages typecheck;
  - engine tests: 525 passed, 1 skipped;
  - server tests: 90 passed;
  - web tests: 135 passed.
- Before any fixes the branch started at 284 / 32 / 93.
- Every task was reviewed. The final whole-branch review found four real problems, all fixed in one round:
  - the hidden tenon length was added on every axis a span ran along, which made a rail flush with its stile 4¼″ thick;
  - Duplicate in today's designer copied a part's rules;
  - hardware could sit off its part with no warning;
  - prices typed on the job page were lost on the next drawing change.
  A last review confirmed the fixes.

## Before deploying (only with Brian's OK)

- Migrations 004, 005 and 006 must be copied by hand into `packages/server/dist/migrations` on a Windows build (tsup's copy step fails there). The server now refuses to start if one is missing and names the files. Without that guard every model edit would have failed with "no such column: from_drawing".
- Live is at schema 3; this branch takes it to 6. Back up `~/data/tenon.db` before the first start, because rolling back needs that copy.
- Today's designer screen still works on this branch; part B replaces it.

## Decisions I made (in order), with what each costs if wrong

1. **Built in place** on `new-designer`, with no separate worktree, because the branch is already apart from main. *Cost if wrong:* none, nothing is pushed.
2. **Full checks after schema changes.** Every task that changed a core schema built the engine, then typechecked and tested all three packages before committing. *Cost:* a few minutes per task.
3. **New default fields filled in the web dialogs.** Tasks could fill new default fields in the web dialogs (AddBoardDialog, JointDialog) even when their file list left those dialogs out. *Cost:* trivial.
4. **The resize test is one batch.** It sends the piece size, then stile width 2¼″ with the tenon still 3″, and expects a refusal with RULE_TENON_TOO_LONG ("number by number passes through refused states"). *Cost:* one test's wording.
5. **Model choice.** Implementers ran on Sonnet, except the evaluator and validation tasks (5–7), which ran on Opus; the final review ran on Opus. *Cost:* none.
6. **Quartersawn panels without radial data.** A quartersawn panel of a species with no radial shrinkage figure uses the tangential figure, rather than moving 0. *Cost:* a slightly bigger gap for such species.
7. **Commit trailers.** Subagent commit trailers name the model that wrote them (Sonnet 5.5) and were left as is. *Cost:* none.
8. **`generated` refused at the schema.** A non-null `generated` on add_board or add_joint input is refused at the schema, with a teaching message. *Cost:* only where the message appears.
9. **`doc_version`.** It accepts 1 or 2, and new models write 2. *Cost:* none.
10. **Duplicating a ruled part makes a free copy.** The copy has no placement or links but keeps the sizes it had. Edits that name a rules copy (remove, duplicate, update) are refused. Otherwise the duplicate would stack on its source. *Cost:* part B may want to re-place the copy.
11. **No hidden length for a mortised span board.** A span board that is the mortised side of a joint gains no hidden length, because the tenon goes into it. *Cost:* one rare case.
12. **Explain wording.** For a placed edge it reads as "edge of the anchor, plus the number if linked"; for a mirror, "the reflected centre, plus the source". *Cost:* part B wording.
13. **Rule errors.** They name the part by its name, not its id, and leave the failing part as it was. Evaluation carries on for parts that don't depend on it. RULE_NO_PIECE fires only when a rule anchors to the piece. *Cost:* small.
14. **Fills follow the panel's turn.** Fills map the opening's axes to the panel's own sizes through its turn (the Shaker panel is turned 90°), and both orientations are tested. *Cost:* would have shown up early as a failing door golden; it didn't.
15. **The 100-board cap.** It counts drawn parts plus rules copies, panels included. An anchor on a repeated part means its first copy. *Cost:* small.
16. **Explain for repeat gaps.** The terms let the screen show "(80 − 5 − 10 − 2 × 5) ÷ 3". *Cost:* part B wording.
17. **A plan conflict, part 1.** Task 6 said a repeat has exactly one span, but Task 10 gives every frame board a thickness span too. The repeat now takes its cross size from the one span that isn't along the board's thickness; more than one such span gives RULE_REPEAT_NEEDS_SPAN. *Cost:* one rule's wording.
18. **New error RULE_FILL_NO_GROOVE.** It fires for a panel with no groove facing its opening. Part B shows its message with no fix button. *Cost:* none.
19. **Helper files.** Two extra helper files, `rules/anchors.ts` and `rules/repeat.ts`, keep `evaluate.ts` readable and avoid a circular import. *Cost:* none.
20. **A batch is refused only for errors it introduces.** Errors the stored model already had stay listed but don't block the batch. A model saved before an engine change must not refuse every edit and undo. *Cost:* a model that is already broken can still take unrelated edits.
21. **Ids containing `__` stay refused.** This applies to ids given in a batch. New ids never contain `__`, and live data has one board. *Cost:* undoing the removal of an old board whose id has `__` is refused, with a clear message.
22. **Undo of removing a board.** It skips rules copies and their joints, because evaluation rebuilds them. *Cost:* none.
23. **A plan conflict, part 2: hardware positions.** The plan said "in the face's own axes", but the pull test's numbers needed this: u and v run along the two world axes the face doesn't look along, in x, y, z order (across, then up on a front or back face). The spec measures from the door's edges, left/right and up from the bottom. *Cost:* part B reads u as "across".
24. **The slab door spans the piece** on all three axes (the plan said fixed positions), so resizing the piece resizes the slab. *Cost:* none.
25. **Edge pull size.** It is 3½″ along × 1″ × ⅛″ (the plan table had 1 × 3½), to fit the u/v rule above and the mockup. *Cost:* one table value.
26. **Shaker panel glue-up strips.** The Shaker panel's glue-up strip count of 2 was kept (it matches the mockup and avoids a too-wide warning). *Cost:* none.
27. **Final fix round scope.** It covered the four real problems, plus:
    - refusal words by the part's own size;
    - the startup check for missing migrations;
    - a server test that chains create → resize → save to the library → create again;
    - loose-tenon count × the rail's count;
    - stale comments;
    - `doc_version` 2 when a piece is made.
   Review items 5, 7 and 8 and the explain gaps were left for later (listed below). *Cost:* they surface in part B.
28. **The job's hardware list.**
    - Price, supplier and notes typed on a drawing line carry over when the drawing changes. A price is kept only when it differs from what the drawing itself gave.
    - The job page can't delete a drawing line or change its item, count or unit: the server answers with a message saying to change the hardware on the part, and the delete button is hidden.
    *Cost:* one route's behaviour.
29. **Left for later: a sheet housed in grooves on all four sides comes out short across its width.** This comes from the hidden-length fix: hidden depth is now added only along a span board's length. A drawer bottom housed in grooves on all four sides is cut ½″ narrow (14½″ where it should be 15″). No starter or library item reaches this. The reviewer's suggested rule for slice 2 is to add depth when the span runs *between* anchors (it starts at one anchor's far face and ends at another's near face), not *within* one. *Cost:* a drawer bottom cut ½″ narrow until drawers are built.

## Left for later

From the final review (not fixed, not reachable with the starters):
- **(5)** A joint between two repeated boards makes duplicate joint ids, and copy k of A also joins B's copy 0 (`evaluate.ts` makeCopies). Refuse it with a new rule error, or pair copies by index, before slice 2's drawer banks.
- **(7)** A link on a size that a span or fill sets is accepted and silently has no effect (`validate.ts` setLinksRefusals). Refuse it, or report RULE_BAD_LINK.
- **(8)** Removing a groove whose depth is linked is refused with "follows groove_d; change it with set_number…" instead of "unlink edge_grooves.0.* first" (`validate.ts`).
- `repeat.ts` repeatTooShort gives the anchor parts the repeating board's size word, the same kind of problem as the fixed refusal wording. It only matters when the anchors face different ways.

Task 2, tenons and joint layout:
- The contact logic is duplicated in `jointLayout.ts` and could move to `geometry/aabb.ts`.
- `notes.ts` works out the haunch depth again instead of reading it from the layout.
- "N between shoulders" subtracts the layout depth, not the tenon's real length (through tenons that stand proud).
- *(Fixed in the final round:* the loose-tenon row ignored the board count.)
- A stub is centred on the overlap, not on the groove offset, and nothing warns when the stub's thickness differs from the groove width.
- A joint with no layout silently drops its notes and cut-list rows.
- TENON_THIN_FOR_STOCK fires on stub tenons, whose thickness the groove decides, and doubles up with THIN_TENON.
- Raising a shoulder ignores stopped grooves (harmless).
- Loose tenons check only the walls of part a's mortise.
- Comments in `jointLayout.ts` still say "world coordinates" without the rotated-assembly note. A 45° tie can swap shoulders low and high (the widths are fine). The `turn` test helper is copied three times.

Task 3, applying edits:
- AGENT_HANDOFF.md (around lines 362 and 451) still calls applyOpsLocal a twin of the deleted server applyOps.
- `applied` is tested only for boards (joints and groups add to it too).
- *(Fixed:* the apply.ts comment about the ids it lists.)

Task 4, the rules schema:
- No test that an update_board without `generated` stays without it.
- Strictness is spot-tested only (Anchor, Placement, Board, Model).
- The Anchor `of` check writes out the board-id pattern by hand.
- A `notes.ts` comment says the shape note is "last on the row" (it's last only among the machining notes).

Task 5, evaluation:
- *(Fixed:* refusal fix words by the world axis.)
- Explain terms read the anchor's own links, so a mirrored anchor shows none. It should follow the mirror to its source.
- A number is a summand in a fixed position but a label after an engagement in a span. An unlinked non-zero offset has no term, so the terms don't add up. Part B must handle this, or the engine adds an offset term.
- Missing positive tests:
  - mirror end swap;
  - z-offset negation;
  - a housing with the span board as part a;
  - a mirror with no piece.
  Anchor positions are checked as close-to, not exact.
- A ruled board whose link failed still moves while the boards that depend on it are held. A free board with a failed link doesn't hold its dependents. The batch is refused anyway.
- GROOVE_TOO_DEEP says "as deep as" when the groove is deeper. Edge words are the board's own on a standing stile. The wording for non-finite links says "not positive".

Task 6, openings and repeats:
- A lone span along the thickness is taken as the cross span. It should be skipped, with RULE_REPEAT_NEEDS_SPAN.
- The board-cap message "47 or fewer" ignores physical room (SPAN_TOO_SHORT then says 12).
- Repeat explain has no number terms for mid_rails / mid_rail_w (part B must read the links).
- The 200-joint limit isn't guarded (copies add joints).
- RULE_NOT_AXIS_ALIGNED is reused for a panel standing on its edge, so part B must not offer "square it up".
- The 100-board and 47-fit test fixtures use 1″ rails grooved ½″ on both edges, which is physically impossible.
- PANEL_PROUD says "the door's front" for any plane.
- `evaluate.ts` is 787 lines (fills could move out to their own file).
- The "(Shelf)" wording in the count message.
- probeRotations is memoised at module level.

Task 7, edit validation:
- A quarter turn sent together with swapped sizes is refused. Part B sends the turn alone.
- The applyRuleOp switch has no exhaustiveness check.
- Rule edits don't bump `doc_version` *(the piece-making case was fixed)*.
- Duplicate copies only the sizes and turn from the evaluation. Other linked fields, such as groove depth, stay stale on the free copy.
- The param check matches prototype keys such as toString (use Object.hasOwn).
- No server test for an accepted batch that still carries rule errors.
- *(Fixed:* the stale rule_errors comment.)

Task 8, undo in the web app:
- set_number can't clear a group, so undo leaves a group on a number that had none.
- update_board with a placement or links change keeps a plain, partial inverse. Part B must use set_placement and set_links.
- Not tested: removing a placed board; set_links on groove and panel-fit paths.

Task 9, hardware on parts:
- Turning a board that carries hardware into a floating panel isn't re-checked.
- The tenon box is centred on the overlap, but the cut is centred on part a, so the recess is wrong for a rail thinner than, or offset from, its stile.
- Undoing a hardware removal puts the item back at the end, which can change which placement's price the job list takes.
- Drawing lines are rewritten on every edit (new ids). *(Hand edits are now kept and the route is guarded.)*
- The MCP description "x then z on a top…" is true only for parts that aren't turned. A hardware.ts header still cites "the brief".
- A free board that isn't square to the axes gets an approximate box silently.
- The warning tests miss the outer edge face, a middle-rail copy, and the no-piece case.

Task 10, starter doors:
- The starters' clean warnings aren't pinned: deleting the Shaker glue-up strips wouldn't fail a test.
- The builder helpers are duplicated across the three starter files.
- The starter-building error path is untested, and its message leaves out the `packages/` prefix.
- Starter ids not containing `__` isn't pinned.
- The remove-middle-rail batch is written twice (in the engine golden and in a web test).

Task 11, the library:
- A `from_library_id` of '' silently makes an empty model.
- replaceId can move an item to another shelf (untested).
- A hardware item's name and its hardware type's name can differ, and renaming changes only the label.
- An invalid hardware type over MCP gets the SDK's generic message, not the teaching text.
- library.test.ts shares one job with exact counts; its updated_at check is weak; modelForShelf repeats loadModel's read.
- Spec: §8 (about line 414) has the old PANEL_MOVEMENT sentence; §3.6 leaves out "starts with a letter"; the §4.1 update_board row may list old fields.
