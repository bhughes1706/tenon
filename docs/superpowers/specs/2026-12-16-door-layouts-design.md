# Tenon: doors of any layout

Status: approach and design approved by Brian 2026-12-16 ("that sounds right, run with it"). Builds on the new designer (spec `2026-12-13-new-designer-design.md`, part A rules engine, part B screen, live since 2026-12-15). Since then Brian chose a library that knows every kind of furniture (`2026-12-16-furniture-knowledge-design.md`): this door design is its first block, the Frame, built in its build 1 together with the foundation that design describes (blocks, the shared section tree, numbers per block, How I build).

## 1. Why

On 2026-12-15 Brian tried to add a mullion on the new designer and couldn't. Today the designer recognises exactly one door shape: two stiles, a top and a bottom rail, middle rails evenly spaced between them, and a panel in each space (plus a slab door). Anything else falls back to plain boards with no door controls. Underneath, a part can repeat in one direction only, and nothing can be tied to one particular copy of a repeated rail, so a mullion inside one section, or in every section, can't be written at all.

His words: "we should be able to make any of these. we should know the different parts of the piece we are making - like a door library that has extensive knowledge of a door. Or else this app is mostly worthless."

So the door has to be something the app knows: its parts by name and job, and any arrangement of rails, mullions and panels, made by clicking on the drawing. His first real projects are all frame-and-panel doors: a 42″ three-panel pocket door, kitchen cabinet doors, then an Arts and Crafts cabinet.

The three layouts that started this, all of which must be makeable:

```
   A                 B                 C
┌───┬───┐        ┌───┬───┐        ┌───┬───┐
│   │   │        │   │   │        │   │   │
│   │   │        ├───┼───┤        ├───┴───┤
│   │   │        │   │   │        │       │
│   │   │        ├───┼───┤        ├───────┤
│   │   │        │   │   │        │       │
└───┴───┘        └───┴───┘        └───────┘
```

A: mullions from the top rail to the bottom rail. B: a mullion in every section between middle rails. C: a mullion in one section only.

## 2. What Brian approved

- **The door is divided step by step.** It starts as two stiles plus a top and a bottom rail around one opening. Click any panel and choose to split it with a rail or with a mullion, and how many. Each new section can be split again. This covers A, B, C, a six-panel door, two-over-one, and so on.
- **Even spacing by default;** any rail or mullion can instead be set to a position, as a blue number (a lock rail centred 36″ from the floor).
- **Every part has a name:** hinge stile, lock stile, top rail, bottom rail, lock rail, intermediate rail, mullion, panel. On the drawing and in the cut list.
- **The defaults a woodworker expects,** all changeable and saved with the style: mullions start at the stile width; rails go into stiles and mullions into rails with mortise and tenon; wide rails get double tenons; each panel follows its own opening, with the wood-movement gap.
- **The Doors shelf holds the common layouts:** one panel, two side by side, three stacked (the pocket door), four, five stacked, six-panel, two-over-one. Any door can be saved as a new one.
- **A section can hold glass** instead of a panel.
- **Later, not now:** arched rails, raised-panel bevels and cope-and-stick (the shapes project); board-and-batten and ledged-and-braced doors (a later door type).

## 3. Goals, non-goals, anti-goals

**Goals**

- Any frame-and-panel door Brian would build can be laid out by clicking on the drawing, without code.
- The app knows the door: which part is which, what each section holds, and how each part is joined. It never has to guess this from the boards.
- Changing a main size (door width, height, stile width) keeps every rail, mullion and panel following, as today.
- Every edit is one undo step, syncs to other windows, and can be made by Claude through the connector.
- Everything the current screen does on a door keeps working: joints and the close-up, the why popover, hardware, notes, the cut list, Save as a new style, the Doors shelf, filling an empty piece.

**Non-goals (this project)**

- Shapes: arched or curved rails, raised-panel bevels, cope and stick, mitres. Parts that need them carry a "shaped later" note, as today.
- Other door types: board-and-batten, ledged-and-braced, Dutch doors.
- Muntins and true divided lites (small bars holding many panes). Glass here is one pane per section.
- Diagonal parts (a cross-buck).
- Different widths for the parts of one even split (all mullions in one split share a width; see 5.3).
- Face frames and cases (slice 2). They are the same kind of thing (stiles, rails, mullions around openings), so the layout record is written so slice 2 can use it for face frames, but nothing here builds them.
- An "update to the newer style" button.

**Anti-goals**

- The app working out what a door is from its boards. That is what failed here.
- A layout edit that leaves a part unjoined, a panel unsized, or the door in a refused state that Brian has to repair by hand.
- Any layout that needs code or a deploy to exist.
- A cut list that looks right but is wrong, for example two mullion tenons meeting inside a middle rail.

## 4. Approaches

Brian talked about outcomes and handed over the how ("run with it"); the pick is my call.

1. **The layout is the only truth; the engine makes the boards from it on every evaluation.** Cleanest model of a door. But every per-part setting the screen already edits on real boards and joints (joint kinds, haunches, through tenons, notes, edge profiles, hardware on a face) would have to move onto the layout, so most of part B's door edits would be rewritten, and settings would live in two kinds of place.
2. **No layout record: read the layout back from the boards' rules.** The smallest engine change, and Claude could build layouts with the ops it has. But the app would again be deducing what the door is from its boards: the exact weakness that broke here, only with a cleverer reader.
3. **Chosen: a layout record on the model, and every part is still a real board with its own rules.** The record says what the door is: its stiles and rails, and a tree of sections, each either split (by rails or mullions) or filled (panel or glass), naming the board ids that make it. The boards stay ordinary boards with placements and links, so the rules evaluator, the cut list, joints, grooves, hardware, the why popover and undo keep working unchanged. Layout edits are pure functions that turn one edit ("split this panel with one mullion") into an ordinary batch of ops plus one op that writes the record.

Why 3: it gives the app real knowledge of the door (1's strength) while keeping everything part A and part B built (2's strength). Its cost is keeping the record and the boards in step, which the engine enforces (5.1).

## 5. The design

### 5.1 The layout record

A door is one **Frame block** (furniture-knowledge design §5.1–5.2; a slab door has none). Its record names:

- its two stiles and its top and bottom rails (board ids);
- its **root section**: the opening inside the stiles and rails.

A **section** is a rectangle bounded by four parts' faces. It is either:

- **split**: by rails (dividers running across) or by mullions (dividers running up and down); it lists its dividers (board ids, in order), how they are spaced (5.3), its width number, the joint settings its dividers share, and its child sections (one more than the dividers); or
- **filled**: with a panel or with glass, naming the opening and the board(s) that fill it.

Rules the engine enforces:

- Every board id a frame names exists, and no board belongs to two places in it.
- A board that a frame owns can't be removed on its own: the refusal names the layout edit to use instead ("Remove it from the door's layout: pick the mullion and use Remove").
- Each divider's placement is anchored to its own section's bounding parts. The edit functions always write it this way; validation refuses a record that names a divider anchored elsewhere.
- The record is data in the model document, so saving a door to the library and filling an empty piece copy it with the boards.

### 5.2 Parts and their names

| Part | Default name | Notes |
|---|---|---|
| Stiles | Left stile, Right stile | On a door with hinges on one stile, that one reads "Hinge stile" and the other "Lock stile". |
| Top and bottom rail | Top rail, Bottom rail | |
| Rails added by a split | Middle rail (numbered from the top when there are several, and "upper/lower section" when nested) | On a passage-size door (taller than 60″), a middle rail whose centre is 30″–42″ from the bottom is named "Lock rail" and the others "Intermediate rail". |
| Mullions | Mullion (with its section when there are several groups: "Mullion, top section") | |
| Panels | Panel (with its section) | |
| Glass | Glass, and Glass stop for its stops | |

Any part can be renamed on its card; a renamed part keeps its name when the layout around it changes. The cut list groups identical parts ("Mullion ×3").

### 5.3 Spacing and widths

- **Even:** a split with *n* dividers spaces them evenly between its section's two bounding parts. Each divider is its own board (not a repeated copy), so a later split can be anchored to any one of them and any one can carry its own joints and hardware. This needs one engine addition: an axis rule meaning "the *k*-th of *n* evenly spaced parts of this size between these two faces", explained in the why popover like a repeat ("(75 − 10 − 2 × 5) ÷ 3").
- **Set position:** any divider can have its position set as a blue number, measured to its centre from the door's bottom edge (rails) or left edge (mullions). This uses the existing `at` rule with an offset. The dividers still evenly spaced stay evenly spaced in the space on each side of it. Setting one rail of the pocket door's two middle rails to 36″ keeps both rails and their ids, hardware and names: under the hood the set rail becomes its own split and the others an even split nested beside it (builder check Q1, option b, my call). The − / + on an evenly spaced divider's card changes its own even group; a set divider's card has no count, only "Space evenly again". A layout like "lock rail at 36″, two evenly spaced rails above it" is the same structure.
- **Width:** each split has its own width number, shared by its dividers, so a lock rail can be wider than the intermediate rails above it. A new split's width starts at the stile width for mullions and at the door's middle-rail width for rails (the stile width when the door has none).
- **Count:** a split's divider count changes with − and + on the divider's card; the sections and panels follow. Going below one removes the split and its sections, and the section becomes one panel again. Child sections that were themselves split are removed with it; the card's button says so before it happens ("Remove these 2 mullions and the split in the top panel").

### 5.4 Joints and grooves

- A divider's ends meet its section's bounding parts. A new divider's joint follows the door's own joinery: the kind its middle rails use, else its top rail's (a stub-tenon Shaker door gets stub-tenoned mullions; a mortise-and-tenon door gets mortise and tenon), with no haunch, since dividers meet away from the frame's corners (builder check Q4, my call).
- A tenon that ends on a stile follows the door's tenon numbers. A tenon that ends on a divider (a mullion going into a middle rail, or a rail going into a mullion) gets the short divider tenon length, is always blind, and is short enough that two tenons entering one divider from opposite edges can't meet: so layout A plus "a rail in each column" is legal straight away (builder check Q2, my call).
- The top and bottom rails keep today's haunched tenons. A rail wider than 6″ starts with double tenons when it is made; this applies to new rails, not to edits of the width afterwards.
- Each split's dividers share one joint choice, changed on the divider's card with the existing joint pictures (tenon, double tenon, stub, loose tenon, butt), and through or blind as the rest of the door.
- The engine refuses (in plain words) two blind tenons that would meet inside one part, from opposite edges or from the same edge.
- Every edge that faces a panel gets the panel groove, linked to the door's groove numbers: dividers on both long edges. Where a part faces glass, see 5.5.

### 5.5 Panels and glass

- **Panel:** as today: a flat panel in the groove, sized to its own section's opening plus twice the groove depth, less the movement allowance across the grain (spec §7). Each section has its own panel board, linked to the door's panel numbers (thickness, groove, cut-at), so changing the panel thickness changes them all. Grain runs along the panel's longer side when it is made; it can be changed on the panel's card.
- **Glass:** a section set to glass holds one pane. Brian's answer (2026-12-16): "we should be able to build them multiple ways". So how the glass is held is a choice, like the joint choice: a default on How I build, which a style and each glass section can change. Three ways:
  - **Groove, then rout** (the starting default, my call): every part is grooved as for a panel and the joints are unchanged. After glue-up the back lip of the groove is routed away inside the glass opening and the corners squared, leaving a rabbet that stops at the opening's corners. Drawn and listed as that rabbet, with a cut-list note saying it is routed after glue-up.
  - **Rabbet first:** the parts around the glass are rabbeted on the back edge before glue-up, so the joints at the glass corners get long-and-short (stepped) shoulders, a new mortise-and-tenon variant in the engine. Where a part faces glass along one stretch and a panel along another, its rabbet and its groove are each stopped at the divider between them.
  - **In the groove:** the pane sits in the panel groove with no stops, sized to the groove with a small clearance all round. It can't be replaced without taking the door apart; the card says so.

  With the two rabbet ways, four wooden stops hold the pane from the back; they are cut-list parts, their corners mitred in the shop and drawn square until the shapes project. In every way the pane is sized with a small clearance and no movement allowance, and listed in its own "Glass" group of the cut list with its size and thickness, not counted as wood. Changing the way on a section is one edit and one undo step.
- Switching a section between panel and glass is one edit and one undo step.

### 5.6 On the screen

The screen, its look and its layout stay as built in part B. What changes:

- **A panel's card** gains "Divide this panel" with **Add a rail** and **Add a mullion**, and the choice between Panel and Glass:

  ```
  ┌ Panel · top section ───────────────────┐
  │ 32 7/8 × 18 1/4 × 1/2   white oak      │
  │                                        │
  │ Divide this panel                      │
  │ [ Add a rail ]      [ Add a mullion ]  │
  │                                        │
  │ Holds   (•) Panel   ( ) Glass          │
  └────────────────────────────────────────┘
  ```

- **A divider's card** (a rail or mullion made by a split) holds the split's settings:

  ```
  ┌ Mullion · top section ─────────────────┐
  │ Mullions here      [−]  1  [+]         │
  │ Width   4″   (every mullion here)      │
  │ Spacing (•) Even  ( ) Set  21″ from left│
  │ Joint   [tenon][double][stub][loose][butt]│
  │ [ Do the same in the other 2 panels ]  │
  │ [ Remove this mullion ]                │
  └────────────────────────────────────────┘
  ```

  "Do the same in the other N panels" appears when the split's section has sibling sections that are still single panels; it makes layout B a two-step job.
- **The numbers column** keeps the door-wide numbers (size, stile, top and bottom rail widths, tenon, groove and panel numbers). The current "Middle rails" − / + becomes the count of the root section's rail split, so the pocket door works as it does now; every other split's numbers live on its divider's card.
- **The drawing** shows the new parts; picking, sizes on the drawing, the close-up ("Next joint" walks every joint in layout order), the story stick (rails along the stile; mullions along their rail) and hardware placement all work on them.
- **Phone:** read-only, as today.
- **Refusals** read as today: in the screen's words, never an op name or a status code.

### 5.7 The Doors shelf

The library's starter doors become layouts, made with the same edits Brian uses:

- One panel (the Shaker cabinet door, as now).
- Two side by side (a cabinet door, layout A).
- Three stacked (the 42 × 80 pocket door, as now, with each middle rail its own part).
- Four panels, two by two (a passage door).
- Five stacked (a passage door).
- Six-panel (a passage door: a lock rail set to a position, an intermediate rail above it, a mullion in every row).
- Two over one (two panels side by side over one wide panel; layout C).
- Glass over panel (a cabinet door: glass above a middle rail, a panel below).
- The slab door, as now.

Sizes not given here are the builder's call, in the range of a 15 × 30 cabinet door or a 32–36 × 80 passage door.

### 5.8 Doors that already exist

Doors already saved, in the library and in jobs, were made from the current starters: middle rails as one repeated board, panels as one repeated panel. When this ships, each door the current reader recognises is converted to the new form (the same parts, each middle rail and panel its own board, a layout record written), keeping every id that exists today so hardware and history still point at the right parts. The database is backed up first; a door that can't be converted stays as it is and opens as plain boards. The library's unchanged starters are replaced with the new set; a door Brian saved himself is converted, not replaced.

### 5.9 Claude and undo

- The layout edits live in the engine package, so the screen and the server's connector use the same functions. The connector gains tools for them (split a section, change a split's count, spacing or width, remove a split, set a section to panel or glass), described for Claude in shop words.
- Each edit is one batch, validated first on the client as today, and one undo step. Undo of a split restores the exact parts, ids and panel that were there.

## 6. Constraints

- No Anthropic API key anywhere; Claude works only through the existing connector.
- The engine's limits stay: at most 100 boards and 200 joints per model.
- Phone stays read-only.
- The look and the screen's structure are part B's; nothing here restyles it.
- Existing doors keep opening and editing correctly after the update (5.8).
- Deploys go out only with Brian's OK, with the database backed up first.

## 7. Left to the builder

- The exact schema of the frame and section records, ids, and the name of the new "k-th of n" rule.
- The mullion tenon length's default formula, within 5.4's constraint.
- The glass clearance, default glass thickness, stop size, and how a stopped rabbet is cut in the engine.
- The starter doors' sizes and numbers not fixed in 5.7.
- How the conversion in 5.8 runs (a server migration step or a one-off script at deploy), so long as it backs up first and can be run twice safely.
- Card layout details within the part B card patterns, and how the close-up and story stick order the new parts.

## 8. Calls made without Brian (check these)

1. Approach 3 (a layout record plus real boards), over a layout that generates its boards or reading the layout from the boards.
2. Middle rails become separate parts instead of one repeated board, including on the pocket door.
3. Each split has its own width number; parts within one even split share it.
4. Names: lock rail / intermediate rail by height on doors taller than 60″; hinge and lock stile once hinges are on a stile; any part can be renamed.
5. Rails wider than 6″ start with double tenons.
6. Mullions start at the stile width and get their own, shorter tenon length.
7. Glass sits in a rabbet with wooden stops from the back, not in the panel groove.
8. "Do the same in the other panels" on a divider's card.
9. A new panel's grain runs along its longer side.
10. The numbers column keeps the door-wide numbers and the root split's "Middle rails"; other splits' numbers are on their cards.
11. Existing doors are converted in place; the library's untouched starters are replaced.
12. Setting one divider's position in an even split keeps every part and nests the rest (5.3).
13. A new divider's joint follows the door's own rail joint (5.4).
14. Every tenon ending on a divider is short and blind, so dividers meeting from both sides never collide (5.4).
15. Glass: groove-then-rout is the starting default on How I build; "in the groove" added as a third way beside the two Brian was offered (5.5).

## 9a. Still open (from the builder check, 2026-12-16)

- ~~How a glass section is built~~ **Answered 2026-12-16:** "we should be able to build them multiple ways". Three ways, chosen per section with a How I build default (5.5).
- **Defaults saved per style:** settled in the furniture-knowledge design §5.5. A style carries its own starting values; How I build supplies the rest; values apply when a part is made. The door defaults in 5.3 and 5.4 (mullion width, double-tenon threshold, divider tenon length) are How I build values.

## 9. Done when

Brian can, on the live app, without code:

- [x] 1. Start a one-panel door from the Doors shelf, add one mullion (layout A), change the door's width, and see the mullion stay centred and both panels follow.
- [x] 2. Lay out B: two middle rails, then a mullion in one section and "Do the same in the other 2 panels".
- [x] 3. Lay out C: a mullion in the top section only.
- [x] 4. Make a six-panel passage door with the lock rail centred 36″ from the bottom.
- [x] 5. Turn one section of a cabinet door to glass and see the rabbet, the stops and the glass in the cut list; switch it between groove-then-rout, rabbet first (the stepped shoulders appear on the joints) and in the groove (no stops).
- [x] 6. Undo every step back to the start, and redo it.
- [x] 7. Ask Claude through the connector to make layout B, and see it appear on the screen.
- [x] 8. Open the pocket door he already has and find it unchanged, with its middle rails now separate parts.

In every case the cut list names each part, every joint is cut, and nothing is refused.

Walked 2026-12-16 through the screen, with the real engine and only the network faked, in `packages/web/src/designer/__tests__/layouts.acceptance.test.tsx`: one test for each item above, and a ninth for the coverage map's glass-front cabinet door (a Shaker door with its panel turned to glass, hung on two butt hinges from the hardware tray: the glass, four stops and the hinges are in the cut list). After every step it checks that nothing is refused, no number on the page is NaN, and nothing is written to the console as an error. Every item but 8 starts its door from the Doors shelf on an empty piece (the walk found that the Six-panel door and Glass over panel could not be started that way, and fixed it). Item 7 sends core's layout edits through the harness's stand-in for a second writer; the connector's own tools, with the same edits behind them, are run in `packages/server/src/mcp/layout.test.ts`. Item 8 upgrades the first seeding's pocket door and opens it: its cut list is the same, row for row, and each middle rail is a board of its own.
