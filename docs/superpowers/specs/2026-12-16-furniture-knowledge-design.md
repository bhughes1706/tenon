# Tenon: a library that knows furniture

Status: approach chosen by Brian 2026-12-16 ("yes, go with approach 2"). This is the overall design. Each build below gets its own detailed design when it starts; the first, doors, is `2026-12-16-door-layouts-design.md`. The test cases are in `2026-12-16-coverage-map.md`.

## 1. Why

Brian tried to add a mullion on the new designer and couldn't: the app knew one door shape and nothing else. His answer was bigger than doors:

- "we should be able to make any of these. we should know the different parts of the piece we are making - like a door library that has extensive knowledge of a door. Or else this app is mostly worthless"
- "we want a knowledge library for everything though, cabinets, chairs, tables"
- "The goal would be to not keep coming back to the code, to have a vast library to build from"

So Tenon has to understand what it draws (a door's stiles and mullions, a cabinet's face frame and drawers, a table's legs and aprons), and new kinds of furniture have to come from the library, not from coding sessions. Earlier decisions still hold: drawing-first, no sentences or wizards, jobs keep copies, no Anthropic API key (spec `2026-12-13-new-designer-design.md`).

## 2. What Brian decided

- 2026-12-16: the door design (any layout of rails, mullions, panels and glass; named parts; woodworker defaults; more starter doors). "that sounds right, run with it".
- 2026-12-16: approach 2, a few building blocks coded once with every kind of furniture as library data on top, after seeing what could go wrong and the coverage map (27 of 31 pieces usable after the first stage). "yes, go with approach 2".
- Order: doors first, then cabinets, then tables; chairs after the shapes project (agreed with the order proposed on 2026-12-16).
- 2026-12-16: glass doors, "we should be able to build them multiple ways": construction methods are choices, never one way baked in (§10).

## 3. Goals, non-goals, anti-goals

**Goals**

- Every piece in the coverage map marked A or A\* can be laid out in the app with a cut list he'd trust, once the three builds below are done.
- After that, a new kind of furniture made from existing blocks needs no code: it is a library entry.
- The app knows each piece: its blocks, each part's name and job, what each opening holds, how each joint is made.
- The shop's own way of working (joint proportions, clearances, gaps, preferred joints) lives on one page he controls, "How I build", and new parts follow it.
- Rules of thumb (table height, knee room, toe kick) show as warnings he can ignore.
- A starting library of about 30 pieces, built through the connector and corrected by him.

**Non-goals (this design)**

- Shapes, angles, turning and bending (stages B to D in the coverage map): their own designs, after the blocks.
- Sculpted work: Tenon gives the blanks and joints; the shape is made by hand. This is a deliberate mode, not a gap.
- Frameless (European) cabinets: they need hole rows (stage B).
- Plywood sheet layouts: a separate follow-on, wanted before the kitchen build.
- A view of a whole run of cabinets together, or a whole step chest assembled from several pieces.

**Anti-goals**

- Code per kind of furniture, or per style.
- Library entries that turn into programming: they hold choices, numbers, names and simple arithmetic between named numbers, nothing more.
- The app guessing what a piece is from its boards.
- A change to the library or to How I build silently changing a piece that already exists.
- A rule of thumb that blocks him.

## 4. Approaches

1. **Code each kind of furniture as its own model.** Deepest knowledge per kind, but every new kind waits for code and a deploy (what Brian rejected on 2026-12-13).
2. **Chosen: a few blocks coded once; kinds of furniture as library data.**
3. **General parts and rules only, knowledge in saved examples.** What Tenon has now; it doesn't understand what it draws.

Within approach 2, how a block is stored (my call, carried over from the door design): each block is a **record on the model** that says what the block is and which boards make it, and every part is still a **real board** with its own rules. The rules evaluator, cut list, joints, hardware, undo and the connector keep working on boards; the records give the knowledge. The alternatives (blocks that generate their boards on every evaluation; no records, read back from the boards) are weighed in the door design §4.

## 5. The design

### 5.1 Pieces, blocks, sections, parts

- A **piece** is what gets built and priced: a door, a cabinet, a table. One model per piece, as now.
- A piece is made of **blocks**. A block is one of a few structures Tenon knows (5.2), with its own outside box, its own named numbers and its own parts.
- Every block has **sections**: rectangles bounded by parts. A section is either **split** (by dividers running across or up and down: rails, mullions, shelves, partitions) or **filled** (5.3).
- **A split's spacing** is one of: **even**; **graduated**, each opening taller than the one above by a set step or ratio (drawer banks, dressers); or **set opening sizes**, given from the top or the bottom, with the last opening taking what's left. Any single divider can also have its position set (door design 5.3). The engine rule for this is made general in build 1, because build 2's drawer banks use the same splits (builder check 4, my call); build 1's door screen offers even and set position, and graduated and set openings get their buttons with drawer banks in build 2. This is the door design's section tree, and it is shared by every block: a door's panel area, a cabinet's interior seen from the front, and the space on a table's face between two legs and the top rail are all sections, split and filled the same way. One editing pattern on screen (pick, split, count − / +, set a position, remove) covers them all.
- A **part** is a real board (or sheet, panel, glass) with a **role** its block gives it ("left stile", "bottom", "front apron", "mullion"), a name, and rules. Roles are what library entries, checks and How I build refer to; ids are never referred to across pieces.

### 5.2 The blocks

| Block | Its parts | Its sections | Built in |
|---|---|---|---|
| **Frame** | stiles, top and bottom rail; dividers: rails, mullions | the opening inside, in the frame's plane | Build 1 (doors), as the door design |
| **Box** | sides, top, bottom, back; dividers: fixed shelves, partitions; adjustable shelves (as shelf parts, holes later); base: toe kick or plinth | the interior, seen from the front | Build 2 (cabinets) |
| **Legs and rails** | legs; aprons, rails and stretchers between legs at set heights; a lower shelf | each face between two legs (top rail to lower rail), and the plane of a lower shelf | Build 3 (tables) |
| **Top** | a slab (glued up), its breadboard ends; or a lid | none | Build 3 |

Openings aren't a block: they are what a section becomes when it is filled. A trestle is a version of Legs and rails (two end assemblies joined by a stretcher), not a new block. A face frame is a Frame. A drawer is a Box in a section.

Each block's code holds: its parts and roles, its sections, its edits, how its defaults are chosen (reading How I build), and what its openings can hold. Adding a block later (for example a chair seat frame at an angle, after stage C) is code; adding a kind of furniture is not.

### 5.3 What a section can hold

- **Panel** in a groove (as now), with the movement allowance.
- **Glass**, one pane, held one of three ways chosen per section: groove then rout, rabbet first with stepped shoulders, or in the groove (door design 5.5).
- **Nothing** (an open shelf space).
- **A door**: a Frame block (or a slab) sized from the section by a fit rule: **inset** with a gap all round, **overlay** by an amount, or a **pair** with a gap between, mirrored.
- **A drawer**: a drawer front (inset or overlay, as a door) on a drawer box. The box is a Box block sized from the section and its slides: width = section − the slide's side clearances, height = section − top and bottom clearances, depth = the case's inside depth − a back clearance, rounded down to a length the slide comes in. Drawers on wooden runners use the runner's clearances instead.
- **Sliding doors** in two grooves, overlapping by an amount.
- **Any block**, flush in the section (a box inside a box, a pedestal under a desk top).

Fit rule numbers (gaps, overlays, clearances) are blue numbers on the drawing, starting from How I build.

### 5.4 How blocks join (composition)

The coverage map's biggest finding: 22 of 31 pieces combine blocks. Three ways cover them all:

1. **In a section**: a block fills a section of another block by a fit rule (5.3). Doors and drawers in a face frame or a box; a drawer in a table's front face; a pedestal in a desk.
2. **On a face**: a block stands on, hangs under or fronts another block's face, with offsets and a fixing. A top on a base or a box (overhang on each side, fixed with buttons, figure-8s or screws in slots so it can move); a face frame on a box front (flush or proud at the sides, glued or pocket-screwed); a case on a stand; a box stacked on a box.
3. **As a member**: one of a block's parts is replaced by a block with the same outside box. A Box side made as a Frame (panelled sides on the Arts and Crafts cabinet); a Box's fixed shelf made as a Frame (web frames in a dresser); a headboard as Legs and rails whose face section holds a panel or slats.

Each joined block keeps its own numbers and parts, so a door in a cabinet has its own stile width. A child's outside box follows its parent: a door's width follows the opening, a top's size follows the base plus its overhangs. The engine gains two things for this: a block's outside box as something a part can be anchored to (today only the whole piece's box can be), and a span that can stop short of or run past its anchors by a number (an inset gap, an overlay).

Where the coverage map's pieces land:

| Piece | Composition |
|---|---|
| Base cabinet, wall cabinet, drawer bank, vanity, pantry | face frame on the Box front; doors and drawers in its sections |
| Arts and Crafts cabinet | Frame sides as members of the Box; doors in the face sections |
| Dresser | web frames as members; drawers in sections; Top on the Box |
| Sideboard | Box on Legs and rails; Top on the Box |
| Hall table, nightstand | drawer in the front face section of Legs and rails; Top on it |
| Desk | Top on Legs and rails; a Box pedestal hanging under the Top |
| Bed | headboard and footboard as Legs and rails with panels; side rails joined by bed bolts (hardware) |
| Step chest | one piece per box, stacked in the job (one model per box keeps each under the board limit) |

### 5.5 Knowledge in three layers

1. **Block code** (written once per block): structure, roles, sections, edits, which defaults each new part needs.
2. **How I build** (one page in the app, his): the shop's defaults and methods. Examples: tenon thickness as a fraction of the stock; tenon length as a fraction of the stile; when a rail gets double tenons (wider than 6″); mullion width; groove size; panel cut-at; door gap for inset doors; overlay for overlay doors; drawer slide clearances and the preferred slide; drawer box joints (half-blind dovetail front, through dovetail or dado back); case corner joint; face-frame joint; top fixing; toe kick height and depth; stock thicknesses on hand; waste factor. Grouped by topic (Joints, Doors, Drawers, Cases, Tables), each value with what it is used for.
3. **Library entries** (data, many): a kind of furniture or a style, saved from a piece. Its blocks and how they join, its numbers, its part names, its own values where it differs from How I build ("this kitchen style: loose tenons, 1/8″ gaps"), and its checks (5.6).

A new part takes its starting values in this order: the piece's own value (copied in from the library entry it came from), then How I build, then the block's built-in default. Values are applied **when a part is made**. Changing How I build or a library entry later never changes a part that exists (anti-goal). A piece shows where each starting value came from in the why popover ("from How I build: tenon length 0.6 × stile width").

**A starting value can be a rule, and the rule stays live in the piece** (builder check 2, my call). How I build and library entries can give a value as simple arithmetic of the piece's own numbers: a number times a factor, plus or minus a number, the smaller or larger of two, rounded to 1/16″ ("tenon length = 0.6 × stile width", "mullion tenon = the smaller of tenon length and (rail width − 1/4″) ÷ 2"). The rule is copied into the piece when the part is made, so later changes to How I build don't reach it, but inside the piece it keeps following: narrow a middle rail and the mullion tenons into it shorten with it, instead of colliding and being refused. This is the earlier spec's blue and black numbers: a value that follows a rule is black and the why popover shows the rule; typing a value makes it blue, yours, and it stops following. "Follow the rule again" on the popover undoes that. The engine gains this as a layer under named numbers (today a field can follow a named number but not a rule), with a refusal naming every number in a loop.

This settles the door design's open question on per-style defaults (§9a): a style carries its own values; How I build supplies the rest.

**Job styles** (built in build 2; build 1 lays the ground). As the earlier spec §5.4 says, a style is shared live by every use of it within one job: widen the stiles of the kitchen's door style once and every kitchen door follows; each use can override a number; "Make this one different" splits a use off into a new job style. Library to job is still a copy. **A style holds values, not layout** (builder check 1, my call): stile, rail and mullion widths, joints, groove and panel numbers, gaps, edge profiles, the rules behind them. It does not hold the layout (rails, mullions, glass) or the outside size. That's how a kitchen "door style" works in the shop: one-panel base doors, two-panel tall doors and glass uppers share it. So build 1 keeps a block's numbers apart from its layout and its size, in a record that build 2 can point at a job style (each cabinet is its own model, so a job style lives with the job, outside any one model).

### 5.6 Checks (rules of thumb)

- A check is data: a measurement between two faces named by role ("floor to the bottom of the front apron"), a usual range, and words ("Knee room under the apron is 22½″; 24″ or more is usual for a dining table").
- Kinds of furniture carry their checks (a dining table: height 28–30″, knee room ≥ 24″, overhang ≤ 12″ unsupported); How I build can carry shop-wide ones.
- A failing check shows as a quiet orange note on the drawing and the card. It never blocks a size or an edit, and he can switch any check off for a piece.
- The starting numbers come from common practice and are marked as such; he corrects them on How I build or on the entry.

### 5.7 Hardware is data

Today there are 6 hardware kinds fixed in code. They become library entries with fields: where it mounts (a face, an edge, between two parts), its size, the clearances it needs (a slide's side clearance and the lengths it comes in; a hinge's overlay and gap), the holes or recesses it needs (used once holes exist, stage B), cost and supplier. Blocks read those fields: a drawer reads its slide's clearances to size its box. The existing 6 become the first entries. A new slide, hinge, lid stay, bed bolt or vise is a library entry, not code.

### 5.8 Bought parts

The cut list gains bought parts: glass, a steel base, a stone top, a slab bought whole (priced as one piece, not as board feet). They show in their own group with size and cost.

### 5.9 The library

- **Shelves become a list he can grow.** Starting shelves: Doors, Cases, Drawers, Tables, Seating, Beds, Small things, Parts, Hardware, Edge profiles. Today's five shelves are fixed by the database; that limit goes.
- **The starting library:** about 30 entries, the coverage map's pieces that each build makes possible, built by me through the connector as each block lands, using only the edits Brian has. He corrects them in the app.
- **Saving:** any piece, any block inside a piece (a door from a cabinet) or any single part can be saved as an entry, as now.
- **Jobs keep copies** (as the earlier spec): using an entry copies it into the piece; editing the entry later never changes the piece.

### 5.10 Claude and the connector

Every block edit lives in the engine package as a pure function that turns one edit into a batch of ops, used by both the screen and the connector. The connector gains a tool per edit, worded in shop terms, so Claude can build any entry Brian describes. No API key, no in-app chat.

### 5.11 Limits

- A model keeps the engine's limits (100 boards, 200 joints). A big piece is built as several pieces in one job, as it is in the shop (a kitchen is one piece per cabinet; a step chest one piece per box).
- Phone stays read-only.

## 6. Build order

Each build ends usable, is deployed with Brian's OK, and is accepted by building the coverage map's pieces for it in the app.

1. **Doors (build 1).**
   - **Foundation:**
     - blocks and their records;
     - the shared section tree;
     - roles;
     - numbers per block;
     - a block's outside box as an anchor;
     - parts owned by blocks;
     - edits as pure functions in the engine;
     - the "k-th of n" spacing rule;
     - How I build with its Joints and Doors topics;
     - starting values from How I build or the piece.
   - **The Frame block,** as the door design describes.
   - **Glass three ways** (door design 5.5), including the stepped-shoulder (long-and-short) mortise and tenon for rabbet-first glass.
   - **Existing doors converted.**
   - **The new starter doors,** and connector tools.
   - **Accepted** on the coverage map's three door pieces, the door design's §9 list, and its layouts A, B and C. The glass-front cabinet door is accepted on butt hinges; its concealed hinge comes with hardware as data in build 2 (builder check 5, my call).
2. **Cabinets (build 2).**
   - **Blocks and fills:** the Box block; doors, drawers, sliding doors and blocks as fills.
   - **Composition:** in a section, on a face, and as a member.
   - **Hardware as data,** with slides and concealed hinges.
   - **Bought parts and a growable list of shelves.**
   - **Job styles** (one door style used by every door in a kitchen).
   - **The cut list** grouped by block, plus a job cut list.
   - **Checks, with the cabinet checks.**
   - **Joints:** mitre with splines, tongue and groove or shiplap, and trim (crown, base moulding) that runs along a block's edges and is mitred at the corners.
   - **Accepted** on the casework pieces marked A or A\*.
3. **Tables (build 3).**
   - **Blocks:** Legs and rails (including the trestle) and Top.
   - **Joints:** top fixings that let the top move, breadboard ends, sliding dovetails and biscuits.
   - **The table and bed checks.**
   - **Accepted** on the table and bed pieces, and the small things.
4. **Shapes** (stages B to D in the coverage map), each with its own design: tapers and sawn outlines first, then holes and bevels, then angles, then turning and bending. Chairs come after angles.

The library grows with each build: the entries for what that build makes possible.

## 7. Constraints

- No Anthropic API key anywhere; Claude only through the existing connector.
- Engine limits stay (100 boards, 200 joints per model).
- The designer screen's look and structure stay as built (part B); new cards follow its patterns.
- Every edit is one undo step and syncs to other windows; refusals are in the screen's words.
- Existing pieces keep opening correctly after every build (converted where needed, database backed up first).
- Deploys only with Brian's OK.

## 8. Left to the builder

- Record shapes and ids for blocks, sections and roles; how numbers are scoped to a block.
- How a block's outside box is evaluated alongside boards, and the span-offset rule.
- The How I build page's exact layout and the full list of its values for each build.
- The wording and numbers of the starting checks (from common practice, marked as such).
- Which coverage-map pieces go into the starting library at each build, within "about 30" overall.

## 9. Calls made without Brian (check these)

1. One shared section tree for every block: a cabinet's shelves and partitions work like a door's rails and mullions.
2. Four blocks (Frame, Box, Legs and rails, Top); openings, drawers, face frames and trestles are uses of them, not blocks of their own.
3. Three ways to join blocks: in a section, on a face, as a member.
4. Starting values are applied when a part is made; changing How I build or a library entry never changes an existing piece.
5. Rules of thumb are warnings only, switchable off per piece, starting from common practice.
6. Hardware becomes library data; the existing 6 kinds become entries.
7. The library's shelves become a list he can grow.
8. I build the starting library (about 30 entries) through the connector; he corrects it.
9. Big pieces are several pieces in one job, not one model.
10. Build 1 includes the foundation and How I build's Joints and Doors topics, not just the Frame.
11. Trim (crown, base moulding) and the mitre come in build 2.
12. A job style holds values, not layout or size, and is shared live within a job (as the earlier spec); build 1 keeps numbers separate so build 2 can share them.
13. Starting values can be simple rules, which stay live in the piece (black numbers); typing a value makes it yours.
14. Spacing can be even, graduated, or set opening sizes; the rule is general from build 1.
15. Build 1's glass-front cabinet door hangs on butt hinges; concealed hinges come in build 2.

## 10. Answered after the builder check

- **Glass (2026-12-16):** "we should be able to build them multiple ways". Glass can be held three ways, chosen per section (door design 5.5), so build 1 includes the stepped-shoulder joint. The same principle runs through this design: **where the shop has more than one sound way to build something, Tenon offers each as a choice**, with a default on How I build that a style or a single part can change, never one way baked in.
