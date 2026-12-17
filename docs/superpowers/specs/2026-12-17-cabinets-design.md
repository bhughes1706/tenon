# Tenon: cabinets (build 2)

Status: written 2026-12-17 and read by a builder check; its four questions are settled in §5.4, §5.5, §5.10 and §9 (calls 14–17), for Brian to check. This is build 2 of the furniture knowledge design (`2026-12-16-furniture-knowledge-design.md` §6), which says each build gets its own detailed design when it starts. It builds on build 1 (doors of any layout), live since 2026-12-17 at b528a7d. The test pieces are in `2026-12-16-coverage-map.md`.

## 1. Why

Build 1 made Tenon understand a door. Build 2 makes it understand a cabinet: a case, the face frame on its front, and the doors, drawers and shelves in its openings, each part named and each joint cut, without code per kind of cabinet.

Brian's first use is a test: "kitchen cabinets may be first just to test it out" (2026-12-17). So the first slice is a face-frame kitchen cabinet: a plywood case on a toe-kick base, a face frame, overlay doors on concealed hinges, and drawers on slides.

## 2. What Brian decided

- 2026-12-16: approach 2, a few blocks coded once with every kind of furniture as library data (furniture knowledge design §2). Doors first, then cabinets, then tables.
- 2026-12-16: where the shop has more than one sound way to build something, Tenon offers each as a choice, with a default on How I build (furniture knowledge design §10).
- 2026-12-17: kitchen cabinets first, as a test.
- 2026-12-17: the door library of historic styles (recipes turned into Doors shelf entries) comes after the first kitchen cabinet. It is its own small project, not part of this design.
- 2026-12-17: build 2 is split into three slices, each deployed and usable (my proposal; he answered it with "kitchen cabinets may be first" and did not object):
  - **2a, a kitchen cabinet:** this design, in detail (§5).
  - **2b, a kitchen:** job styles, a job cut list, and blocks as members (panelled sides, web frames) (§6).
  - **2c, the rest of casework:** checks, mitres, shiplap, trim, bought parts, shelves he can add, sliding doors (§6).

## 3. Goals, non-goals, anti-goals

**Goals (2a)**

- A face-frame kitchen cabinet (base, wall, drawer bank, sink base) can be started from the Cases shelf and changed by clicking on the drawing, without code.
- One cabinet is one piece holding several blocks: the case, its face frame, and the doors and drawers in its openings. Each keeps its own numbers and parts; a door in a cabinet has its own stile width.
- Sizes follow each other live: widen the cabinet and the face frame, its openings, the doors, the drawer fronts and the drawer boxes all follow.
- A drawer box is sized from its opening and its slide, the way a cabinetmaker sizes it.
- Hinges and slides are library data with the clearances they need. A new slide or hinge is a Hardware shelf entry, not code.
- The cut list is grouped by block (case, face frame, each door, each drawer) and lists the hardware a cabinet needs, with cost.
- Everything build 1 does on a door keeps working on a door inside a cabinet: layouts, glass, joints and the close-up, the why popover, names, undo, the connector.

**Non-goals (2a)**

- Frameless (European) cabinets: they need hole rows (shapes stage B).
- Holes of any kind: shelf pins, hinge cups and slide screw holes are listed as notes and drawn later (stage B).
- Notched sides, scribes and plumbing cutouts: drawn plain with a note until stage B.
- Several cabinets together: one piece per cabinet, put together in the job (furniture knowledge design §5.11). A view of a whole run is a later project.
- Plywood sheet layouts: a separate follow-on before the real kitchen build. The cut list keeps its sheet count.
- What 2b and 2c hold (§6).

**Anti-goals**

- Code per kind of cabinet. A base cabinet, a wall cabinet and a drawer bank are the same blocks with different layouts and numbers.
- A cabinet whose door or drawer box doesn't follow its opening, or a drawer box sized without its slide's clearances.
- A change to How I build, a hardware entry or a library entry silently changing a cabinet that exists.
- A cut list that looks right but is wrong: a drawer box that won't fit its slides, a back that misses its rabbets.

## 4. Approaches

How several blocks share one piece is the central decision. Brian handed over the how ("run with it" on the furniture design); the pick is my call.

1. **One model per block, put together in the job.** Each block stays exactly as build 1 made it. But a door could no longer follow its opening, nothing could size a drawer box from the case, and the cut list of one cabinet would be spread over several pieces. Rejected: it loses what makes a cabinet one thing.
2. **A cabinet block that hard-codes a case with a face frame, doors and drawers.** Quick for kitchens, but it is code per kind of furniture (anti-goal), and a sideboard or a desk pedestal would each need another.
3. **Chosen: one piece holds several blocks, each with its own outside box and its own numbers, joined one of three ways** (furniture knowledge design §5.4: in a section, on a face, as a member). 2a builds "in a section" and "on a face"; 2b adds "as a member". A block's parts are placed against its own box, so a door inside a cabinet is the same door as on its own.

## 5. The design (2a)

### 5.1 A cabinet is one piece with several blocks

| Block | Kind | Joined to | Its box comes from |
|---|---|---|---|
| Case | Box | the piece | the piece's box, less the face frame's thickness at the front and its overhang at each side (an 18″ cabinet has a 17½″ case) |
| Base | part of the Box (§5.2) | | |
| Face frame | Frame | on the case's front face | the case's front, widened by its overhang at each side |
| Each door | Frame or Slab | in a face frame opening | the opening, grown by the overlay or shrunk by the inset gap |
| Each drawer | a front (Slab or Frame) and a box (Box) | in a face frame opening | the front as a door; the box from the opening and the slide (§5.4) |

- **The piece's size is the cabinet's overall size, face frame and base included, doors not included**: what goes on a kitchen plan (a base cabinet is 34½″ tall and 24″ deep). Its width is the face frame's width. Doors and drawer fronts stand proud of it.
- **Each block keeps its own numbers.** Two blocks can each have a stile width; the numbers column and the why popover show which block a number belongs to.
- **Sizes flow one way, from parent to child.** A child's box follows its parent (a door follows its opening); a child never resizes its parent. Changing a door's own stile width changes that door only.
- **Library entries placed into a piece get fresh ids**, so two doors from the same Doors shelf entry can sit in one cabinet.
- A base cabinet with a drawer over a door is about 30 boards and 25 joints; a four-drawer bank about 45 boards. Both are inside the engine's limits (100 boards, 200 joints).

### 5.2 The Box block

A Box is the case: two sides, a bottom, a top, a back, and an interior seen from the front, which is a section tree like a door's.

| Part | Default name | Kitchen default |
|---|---|---|
| Sides | Left side, Right side | 3/4″ plywood, full height of the case |
| Bottom | Bottom | in dadoes in the sides |
| Top | Top, or Front stretcher and Back stretcher | base cabinets: two 3½″ stretchers laid flat; wall cabinets: a solid top in dadoes |
| Back | Back | 1/4″ plywood in rabbets in the sides, top and bottom |
| Nailer | Nailer | a 3/4″ × 3½″ rail inside the back at the top, to screw through into the wall |
| Base | Base front, Base back, Base rail | a separate base (§5.2 Base) |
| Fixed shelves, partitions | Shelf, Partition | dividers of the interior, in dadoes |
| Adjustable shelves | Adjustable shelf | loose shelves in a section |

**Choices, each with a How I build default (§5.6) that a cabinet can change on its card:**

- **Case joints:** bottom, top and fixed shelves into the sides by **dado** (default), **rabbet**, **butt with screws, dowels or pocket screws**, or **dovetails** (for a solid-wood case).
- **Top:** **stretchers** (base cabinets) or **solid top**.
- **Back:** **inset in rabbets** (1/4″, default) or **full back** (1/2″, screwed to the back edges).
- **Base:**
  - **separate base** (default, my call): a ladder of 3/4″ plywood, 4″ tall and set back 3″, that the case sits on. It is drawn true, and it is how many shops level a run of cabinets;
  - **notched sides:** the sides run to the floor with a toe-kick notch, drawn plain with a note until shapes (stage B), and a toe-kick board;
  - **none:** for wall cabinets, and for cases that will stand on legs (build 3).

**The interior** is the Box's root section, bounded by the sides, the bottom, the top and the back. It splits like a door's:
- **shelves** run across, like rails;
- **partitions** run up and down, like mullions;
- spacing is even, graduated, set opening sizes or a set position, using build 1's rules and edits.

A Box section can hold:
- **nothing;**
- **adjustable shelves**, any count, each the section's width less a clearance and the case's inside depth less a setback. The cut list notes the shelf-pin holes;
- in 2b, a drawer (roll-outs) or another block.

**Materials.** The case parts are sheet goods from How I build's case stock. The face frame, doors and drawer fronts take the piece's wood. The drawer boxes take How I build's drawer stock.

### 5.3 On a face: the face frame

The face frame is a Frame block, the same block as a door: stiles, a top and a bottom rail, rails and mullions dividing its openings. It sits on the case's front.

- **Its box:**
  - the case's front face;
  - widened at each side by the **overhang** (1/4″ default, for scribing and for meeting the next cabinet);
  - as thick as the face frame stock (3/4″).
- **Its rails line up with the case:**
  - the bottom rail's top edge is level with the top of the case bottom, so drawers and roll-outs slide out without a lip;
  - the top rail's top edge is level with the case's top.
- **Its numbers** are a door's numbers with kitchen defaults: stile 1½″, top rail 1½″, bottom rail 1½″, middle rails and mullions 1½″.
- **Its joints:**
  - **pocket screws** by default (a butt joint with pocket screws, which the engine already has);
  - **mortise and tenon**, **loose tenons** or **dowels** as the other choices on the joint card.
- **No grooves:** a face frame's openings hold doors, drawers or nothing, never a panel, so no edge is grooved.
- **Fixing to the case:** glue and pocket screws from inside the case (default), or glue and biscuits once build 3 has biscuits. It is shown as a note on the face frame card and in the cut list; it is not a joint between boards.

The face frame's openings are its sections. "Divide this opening" (Add a rail, Add a mullion), the count − / +, spacing and "Do the same in the other openings" work exactly as on a door. A drawer bank's graduated openings are a rail split with graduated spacing.

### 5.4 In a section: doors, drawers, fixed fronts

An opening is filled with one of:

| Fill | What it makes |
|---|---|
| **Door** | one door, hinged left or right |
| **Pair of doors** | two doors with a gap between, mirrored, sharing one set of numbers |
| **Drawer** | a drawer front and a drawer box, on slides |
| **Fixed front** | a drawer front with no box (the false front of a sink base), held by clips |
| **Nothing** | an open opening |

**Fit,** for doors, pairs, drawer fronts and fixed fronts:
- **Overlay** (default for kitchens): the front covers the opening and laps the face frame by the overlay (1/2″) on each side.
- **Inset:** the front sits inside the opening, flush with the face frame's front, with a gap all round (1/16″).
- **Pair gap:** 1/8″ between two doors.

These numbers are blue numbers on the drawing, belong to the fill and start from How I build.

**A door in an opening** is any door from the Doors shelf, copied in. Its outside follows the opening and the fit; everything inside it (stiles, rails, mullions, panels, glass, joints) is build 1's door with its own numbers. The opening card's **Door style** picker swaps the door for another Doors shelf entry and keeps the fit. New cabinet doors start from How I build's cabinet door style (default: the Shaker cabinet door).

**Hinges** are placed by the door fill from its hinge entry (§5.5), not dragged from the tray:
- how many depends on the door's height: 2 up to 40″, 3 up to 60″, 4 above (common practice, kept in the hinge entry);
- each 3″ from the door's ends;
- on the hinge stile. The stiles read "Hinge stile" and "Lock stile", as build 1 does for butt hinges.

If the fit's overlay is one the hinge doesn't give, the opening card says so quietly ("This hinge gives a 1/2″ overlay; the door laps 3/4″"). It never refuses.

**A drawer in an opening** is a front and a box.

- **The front** is fitted like a door. It is a slab by default, or any door from the Doors shelf (a five-piece drawer front).
  - **Applied** (default for overlay): screwed to the box's front from inside.
  - **Integral** (common for inset furniture drawers): the box's front is the drawer front.
- **The box** is a Box block of its own: two sides, a front, a back and a bottom. It is sized the way a cabinetmaker sizes one:
  - **width** = the opening's width − the slide's side clearance × 2 (side-mount slides: 1/2″ each side);
  - **height** = the opening's height − the slide's top and bottom clearances;
  - **depth** = the longest slide the slide entry comes in that fits the case's inside depth less the slide's back clearance. The box is that long.
- **Box joints**, choices with How I build defaults:
  - front to sides: **half-blind dovetails** (default), through dovetails, box joints, rabbet, dowels;
  - back to sides: **dado** (default), through dovetails, box joints, rabbet;
  - **bottom:** 1/4″ plywood in a groove 1/2″ up from the bottom edge (default), or recessed for undermount slides as the slide entry says.
- **Slides:** a drawer names its slide entry (§5.5). Changing the slide resizes the box.
- **What each slide is screwed to:** each side of the drawer's opening is looked at on its own (builder check 1, my call).
  - **A case side or a partition behind it:** where the face frame stile stands in from it, the slide goes on a spacer sized to the gap. Each spacer is a part in the cut list.
  - **Nothing behind it** (the opening's edge is a face frame mullion, as with two drawers side by side): the drawer gets a **slide support**, a rail from the back of the face frame to the case back, level with the drawer's slide. It is a part in the cut list.
  - The face frame's and the case's section trees stay separate. A partition Brian adds behind a mullion simply becomes what the slide is screwed to.
- **Wooden runners** are a slide choice too: no hardware, with How I build's runner clearances and the runners as parts.

**Pulls and knobs** are still dragged from the hardware tray onto a door or a drawer front, as today. A placement is measured from its own block's box, not the piece's.

### 5.5 Hardware is data

Today a hardware type is a name, one of six fixed kinds, a size, a cost and a supplier. It becomes a Hardware shelf entry with fields:

- **What it is** (hinge, slide, pull, knob, hanger, …) is an open list, not six kinds fixed in code.
- **Where it mounts:** on a face, on an edge, or between two parts (a slide between a drawer box and the case).
- **Size, cost, supplier,** as now.
- **Clearances,** by what it is:
  - **slide:** side clearance, top and bottom clearances, back clearance, the lengths it comes in, and the bottom recess if it needs one;
  - **hinge:** the overlay(s) it gives, the gap it needs, how many per door by the door's height, and the distance from the door's ends.
- **Holes and recesses** it needs (a 35 mm hinge cup, slide screw holes). Kept as data and shown as cut-list notes now; drawn once holes exist (stage B).

The existing six become the first entries with these fields filled in. Existing placements keep working: build 1's door names ("Hinge stile") key on the entry being a hinge, not on the old kind's name. New starting entries:
- a full-extension side-mount slide (1/2″ each side; lengths 10″ to 24″ in 2″ steps);
- an undermount slide;
- a concealed hinge for face frames with a 1/2″ overlay;
- a concealed hinge for inset doors.

Their figures are common practice, marked "check against the maker's sheet".

**The Hardware page** (builder check 3, my call): a page beside How I build that lists the Hardware shelf's entries. On it Brian can:
- edit an entry's fields (clearances, lengths, hinge counts, cost, supplier);
- add an entry by copying one and changing it.

As with How I build, a change reaches new fills only, never a drawer or door that exists. The connector gets matching tools.

### 5.6 How I build: Cases and Drawers

How I build gains two topics, and its Doors topic gains the cabinet-door values. Each value is applied when a part is made and never reaches a cabinet that exists. All the defaults are common practice and are marked as such on the page.

| Topic | Value | Default |
|---|---|---|
| Doors | Cabinet door fit | Overlay |
| | Overlay | 1/2″ |
| | Inset gap | 1/16″ |
| | Pair gap | 1/8″ |
| | Cabinet door style | Shaker cabinet door (a Doors shelf entry) |
| | Hinge | Concealed hinge, face frame, 1/2″ overlay (a Hardware shelf entry) |
| Cases | Case stock | 3/4″ plywood |
| | Back | Inset 1/4″ plywood in a 3/8″ rabbet |
| | Case joints | Dado, 1/4″ deep |
| | Stretchers (where a cabinet has them) | 3½″ wide |
| | Base (where a cabinet stands on one) | Separate base, 4″ tall, set back 3″ |
| | Nailer | 3/4″ × 3½″ |
| | Face frame stock, stile, rail | 3/4″; 1½″; 1½″ |
| | Face frame joint | Pocket screws |
| | Face frame overhang | 1/4″ each side |
| | Adjustable shelf clearance; setback | 1/16″ each end; 1″ from the front |
| Drawers | Box stock; bottom | 1/2″; 1/4″ plywood, 1/2″ up |
| | Front joint; back joint | Half-blind dovetails; dado |
| | Front attached | Applied |
| | Slide | Side-mount, full extension (a Hardware shelf entry) |
| | Runner clearances (wooden runners) | 1/32″ each side; 1/16″ top |

### 5.7 What the engine gains

These are the engine changes 2a needs. The engine read of 2026-12-17 found each one blocking a cabinet today.

1. **A block's own box.** A block's box is the piece's box (as now), a section of another block grown or shrunk by a fit, or a face of another block with offsets. A block anchor (`blk_…`) resolves to that block's own box, not the piece's.
2. **Block parts placed against their block.** A Frame's stiles, rails and dividers are placed against its block's box, its right stile is mirrored across the block's middle, and its depth is the block's depth, not the piece's. Making a door no longer sets the piece's size unless its box is the piece. The same holds for the Box block.
3. **Numbers per block.** Names are unique within a block, so two blocks can each have a stile width. A rule or link reads its own block's numbers, and a rule's size refers to its block's box. The edits, the starting-value rules (tenon thickness from the stock) and the names (passage-door lock rail) read the block, not the piece.
4. **Hidden lengths for more joints.** A part that runs between two others can end in a rabbet, a dovetail (through or half-blind) or a box joint. Today only butt, housing and mortise-and-tenon ends are accepted.
5. **Fresh ids on placing a library entry** into a piece.
6. **Hardware measured from its block,** and slides and hinges placed by fills.
7. **Readers that walk every block.** Nothing assumes the first block is the only one: `frameBlock`, the web's `readDoor` and `frameOf`, and the slab-or-frame switches.

Existing doors must open with identical cut lists. Whether that needs a conversion (their parts anchored to their block instead of the piece) is the builder's call, under build 1's rules: back up first, safe to run twice, rehearsed on copies with `compare-cutlists.mjs`.

### 5.8 The cut list, grouped by block

- The cut list's rows are grouped under each block: Case, Base, Face frame, each door, each drawer (front and box), plus Glass and Hardware.
- Identical blocks are counted together: two doors of the same style and size read "Door ×2", and so do drawer boxes of one size.
- Rows inside a group are as today, named by role.
- **Hardware** joins the cut list as its own group: hinges and slides from the fills, pulls and knobs from the tray. Each row has its count, cost and supplier.
- **Notes** carry what isn't drawn: shelf-pin holes, hinge cups, notched sides, the face frame's fixing.
- The materials summary keeps its sheet count for plywood and its board feet for solid wood.

The classic designer's cut list shows the same groups.

### 5.9 On the screen

The screen's look and structure stay as built in part B. What changes:

- **Picking.** Clicking a part picks it, as now. Its card names its block ("Left stile · Door, lower left"). A line at the top of every card steps up to the block, and from there to the cabinet.
- **The numbers column** shows the cabinet's overall size at the top, then the numbers of the block the picked part belongs to, under that block's name. With nothing picked, it shows the case's numbers.
- **Fronts shown / hidden,** in the view bar, so the case's interior and its shelves can be seen and picked.
- **An empty opening** is drawn as a faint outline and can be picked. A filled opening's card is reached from its door's or drawer's card ("This opening").
- **The opening card:**

  ```
  ┌ Opening · lower ───────────────────────┐
  │ 15 × 21 7/8                            │
  │ Holds  [Door][Pair][Drawer][Fixed][—]  │
  │ Fit    (•) Overlay 1/2″  ( ) Inset 1/16″│
  │ Hinged (•) Left  ( ) Right             │
  │ Door style  Shaker cabinet door  ▾     │
  │ Divide this opening                    │
  │ [ Add a rail ]      [ Add a mullion ]  │
  └────────────────────────────────────────┘
  ```

- **The drawer card:**

  ```
  ┌ Drawer · top ──────────────────────────┐
  │ Box 14 × 5 × 21 (from the opening and  │
  │ the slide)                             │
  │ Slide   Side-mount, full extension ▾   │
  │ Front   (•) Applied  ( ) Integral      │
  │ Front joint  [half-blind][through]…    │
  │ Back joint   [dado][through]…          │
  │ Front style  Slab  ▾                   │
  └────────────────────────────────────────┘
  ```

- **The case card** holds the case's choices (§5.2): top, back, base, case joints.
- **The why popover** explains a drawer box's sizes in words ("21: the longest slide that fits 22 3/4″ less 1″, in 2″ steps").
- **Phone:** read-only, as today.
- **Refusals:** in the screen's words, never an op name.

### 5.10 The Cases and Hardware shelves

The Cases shelf (which the database already allows) gets starter cabinets, made with the same edits Brian uses, as build 1's doors were:

1. Base cabinet, drawer over door (18″ wide).
2. Base cabinet, two drawers over a pair of doors (36″ wide).
3. Drawer bank, four drawers, graduated (18″ wide).
4. Sink base, a fixed front over a pair of doors (36″ wide).
5. Wall cabinet, a pair of doors and two adjustable shelves (30″ × 30″ × 12″).

Kitchen standards set the sizes: base 34½″ tall and 24″ deep; wall 12″ deep. Numbers not given here are the builder's call. Starting a cabinet works like starting a door: on an empty piece, from the shelf, one undo step. The Hardware shelf gets the entries of §5.5.

**Built-in starters follow How I build** (builder check 2, my call).
- A built-in starter, on the Cases shelf or the Doors shelf, is made fresh from How I build as it stands **when Brian starts it**. Change the slide on How I build, and the next drawer bank he starts uses it.
- What makes a base cabinet a base cabinet stays in the starter itself: stretchers and a base for a base cabinet; a solid top, no base and a nailer for a wall cabinet. How I build supplies only the values and methods (stock, joints, back, the base's height, slide, hinge, fit, door style).
- An entry Brian saves himself is a copy and keeps its own values: that is what saving is for.

**Saving** (builder check 4, my call).
- A whole cabinet saves to the Cases shelf with Save as a new style, as a door does today.
- A door inside a cabinet saves to the Doors shelf from its block card ("Save this door as a new style"), taken out as a door of its own. The next cabinet's Door style picker offers it.
- Until job styles (2b), this is how a door settled in one cabinet gets into the next.

### 5.11 Claude and the connector

Every 2a edit is a pure function in the engine package, used by both the screen and the connector, as in build 1. The connector gains tools in shop words:
- read a cabinet's blocks, openings and fills;
- fill an opening;
- set a fit;
- set a drawer's slide, joints and front;
- set the case's top, back, base and joints;
- swap a door's style.

Build 1's layout tools work on any Frame or Box section by block.

### 5.12 Undo, sync, limits

- Every edit is one batch and one undo step, and syncs to other windows.
- Undo of a fill restores the exact parts and ids that were there.
- A refused edit leaves the cabinet as it was, with the refusal in the screen's words.

## 6. 2b and 2c

Each gets its own short design when it starts. What each holds, so nothing is lost:

**2b, a kitchen**

- **Job styles:** one door style shared live by every door in the job's cabinets. It holds values, not layout or size (furniture knowledge design §5.5). Widen the stiles once and every kitchen door follows. Each use can override a number, and "Make this one different" splits a use off into a new style.
- **A job cut list:** every piece in a job, grouped by piece and combined, with the hardware totals.
- **As a member:** a case's side made as a Frame (panelled sides), a fixed shelf made as a Frame (web frames).
- **Drawers in the case's interior:** roll-outs behind doors.
- **Accepted on:** the Arts and Crafts cabinet over the toilet; a pantry with roll-outs.

**2c, the rest of casework**

- **Checks** (rules of thumb, quiet warnings, switchable off), with the cabinet checks.
- **Joints:**
  - the mitre with splines, cut in 3D (today it is schema-only);
  - tongue and groove and shiplap (backs);
  - trim along a block's edges, mitred at the corners: base moulding, and crown listed as its flat blank with mitred lengths, since crown sits at an angle (stage C).
- **Bought parts in the cut list:** a stone top, a steel base, a slab priced as one piece.
- **Library shelves he can add to:** the fixed five go.
- **Sliding doors** in two grooves.
- **Accepted on:** the bookcase with crown, the wall shelf on a French cleat, the mirror frame and the jewellery box.
- **Waiting on build 3 (they need its Top or its Legs and rails):** the dresser's top, the sideboard's legs and the blanket chest's lid.

## 7. Constraints

- No Anthropic API key anywhere; Claude only through the existing connector.
- Engine limits stay: 100 boards, 200 joints per model.
- The designer screen's look and structure stay as built (part B); new cards follow its patterns.
- Every edit is one undo step and syncs to other windows; refusals are in the screen's words.
- Existing pieces keep opening with the same cut lists, rehearsed on copies of the live database (AGENT_HANDOFF.md "Deploying build 1" is the pattern).
- Deploys only with Brian's OK.

## 8. Left to the builder

- The record shapes: a block's box kinds, the fill kinds, the Box block's parts and roles, and how numbers are stored per block.
- Whether existing doors need converting for 5.7 (2), and if so how, within §7.
- The exact figures of the starting slide and hinge entries, from a named maker's published sheets, marked for checking.
- The starter cabinets' numbers not fixed in §5.10.
- Card layouts within part B's patterns; how picking steps up from a part to its block and to the cabinet.
- The connector tools' names and arguments.

## 9. Calls made without Brian (check these)

1. **The split.** Build 2 splits into 2a, 2b and 2c. The cut list by block is in 2a, because a cabinet's cut list is unreadable without it. Panelled sides ("as a member") move to 2b, behind the kitchen test.
2. **One piece, several blocks.** A cabinet is one piece holding several blocks, each with its own box and numbers. Sizes flow from parent to child only.
3. **The piece's size** is the cabinet's overall size, face frame and base included, doors not.
4. **Toe kick:** a separate base by default. Notched sides are a choice, drawn plain until shapes.
5. **Top and back:** base cabinets get two top stretchers and wall cabinets a solid top. The back is 1/4″ plywood in rabbets, with a nailer.
6. **Face frame:** pocket screws by default, 1/4″ overhang at each side. The bottom rail is level with the case bottom.
7. **Fronts:** overlay 1/2″ on face-frame concealed hinges is the kitchen default; inset is a choice.
8. **Pairs:** two doors in a pair share one set of numbers.
9. **Drawers:**
   - an applied front, a box from 1/2″ stock, half-blind dovetails at the front, a dado at the back, a 1/4″ bottom in a groove;
   - side-mount slides by default;
   - slides on spacers where the face frame narrows the opening.
10. **Hinges:** placed by the door fill, 2, 3 or 4 by the door's height, 3″ from the ends. Pulls stay on the tray.
11. **Ids:** placing a library entry into a piece gives its parts fresh ids.
12. **The screen:**
    - a Fronts shown / hidden toggle;
    - the numbers column follows the picked part's block;
    - empty openings drawn as faint outlines you can pick.
13. **Common-practice figures:** every How I build default in 5.6 and every starting hardware figure is common practice, marked as such for him to correct.
14. **Slide supports:** a drawer whose opening has no case side or partition behind one edge gets a slide support from the face frame to the back. The face frame's and the case's layouts stay separate (§5.4).
15. **Starters follow How I build:** built-in starters, doors included, are made from How I build when started. Entries he saves keep their own values (§5.10).
16. **A Hardware page** to edit and add slides, hinges and the rest, in 2a (§5.5).
17. **Saving:** a cabinet saves to the Cases shelf, and a door inside a cabinet to the Doors shelf, in 2a (§5.10).

## 10. Done when (2a)

Brian can, on the live app, without code:

- [ ] 1. Start "Base cabinet, drawer over door" from the Cases shelf on an empty piece. Change its width from 18″ to 21″ and see the face frame, both openings, the door, the drawer front and the drawer box follow. The box is the opening less 1″, and its depth is a slide length.
- [ ] 2. Change the door's stile width and see only that door change, not the face frame.
- [ ] 3. Switch the door from overlay to inset and see it sit flush in the opening with its gap. The hinge note appears, and nothing is refused.
- [ ] 4. On the drawer bank, go from four drawers to five with graduated spacing, then set the top opening to 5″.
- [ ] 5. On the wall cabinet, hide the fronts, pick the interior and set two adjustable shelves. Read the cut list: grouped by block, the two doors as "Door ×2", hinges and slides counted with their cost, and the shelf-pin and hinge-cup notes.
- [ ] 6. Change a drawer's slide from side-mount to undermount and see its box resize by the new clearances.
- [ ] 7. Undo every step back to the start, and redo it.
- [ ] 7a. On the Hardware page, change the side-mount slide's side clearance, and on How I build switch the slide to undermount. Start a new drawer bank: it uses the undermount slide. A drawer bank started before is unchanged.
- [ ] 7b. Save the door from the first cabinet as a new style, start the 36″ base cabinet, and pick that door in the pair's Door style. Its two side-by-side drawers each have a slide support at the mullion in the cut list.
- [ ] 8. Ask Claude through the connector to make a sink base, a fixed front over a pair of doors, and see it appear on the screen.
- [ ] 9. Open the doors he already has and find them unchanged, with the same cut lists.

In every case the cut list names each part, every joint is cut, nothing is refused, and no number on the page is NaN.
