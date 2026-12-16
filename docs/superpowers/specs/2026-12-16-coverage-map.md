# Coverage map: what Tenon needs before it can build real furniture

Written 2026-12-16 to test approach 2: a few building blocks coded once, every kind of furniture as a library entry on top. Each piece below was checked on paper against what the engine does today and what the blocks would add. Nothing was built.

## The short answer

- **31 pieces checked:** 28 ordinary ones and 3 unusual ones picked to break things.
- **After the blocks, the composition and a short list of joints and hardware (stage A), 27 of the 31 can be laid out with a cut list you could trust.** 15 of those are fully drawn. In the other 12, a tapered leg, a curved foot or a shelf-pin row is drawn plain, but its blank in the cut list is still right.
- **After simple shapes (stage B),** those 27 are fully drawn.
- **The two angled chairs (Adirondack, Mission dining chair) wait for angles (stage C),** and the Shaker chair waits for angles plus turning and bending (stage D).
- **The sculpted rocker is never fully drawn.** Tenon can give its blank list and joint list. The shape is made in the shop.
- **The code that's left is a list you can count:**
  - 5 blocks;
  - a way for blocks to sit in and on each other;
  - about 6 joints;
  - making hardware data;
  - the shapes project.

  Nothing on the list is per kind of furniture.

## What the engine already has

- **Joints, all cut in 3D:**
  - butt joints with screws, dowels, dominoes or pocket screws;
  - rabbets;
  - housings: dadoes and grooves, stopped or through;
  - half-laps;
  - bridles;
  - box joints;
  - through and half-blind dovetails;
  - mortise and tenon, which covers blind, through, haunched, stub, loose, double, wedged and drawbored.
- **Parts:**
  - solid boards and sheet goods;
  - glued-up panels;
  - panels sized for wood movement;
  - panel grooves;
  - router profiles (roundover, cove, ogee, chamfer, rabbet, your own);
  - repeats (many copies, evenly spaced);
  - mirrors.
- **Cut list:** board feet, cost, and a sheet count.
- **Limits:**
  - every joint must join parts that are square to each other, so there are no angles;
  - nothing can be curved, tapered or drilled;
  - the mitre is listed but not built;
  - there are only 6 kinds of hardware, and they're fixed in code;
  - each model holds at most 100 boards and 200 joints.

## The stages

- **A. Blocks, and how they fit together.**
  - **Frame:** stiles, rails and mullions around openings. The door-layouts design is this block.
  - **Box:** sides, top, bottom, back, shelves and dividers.
  - **Openings:** a space in a frame or box that holds a panel, glass, a door, a drawer, a sliding door or a shelf.
  - **Legs and rails:** legs joined by aprons, rails and stretchers. A trestle is a version of it.
  - **Top:** a slab or a lid with overhangs and fixings that let it move. A breadboard end is part of it.
  - **Composition:** any block can sit in an opening of another block or stand on another block. Examples are a drawer in a table apron, a case on a stand, or frame-and-panel sides on a box.
  - **New joints:** mitre (with splines and keys), tongue and groove (with shiplap), breadboard end, sliding dovetail, stepped shoulders (for glass and rabbeted frames) and biscuits.
  - **Hardware becomes data.** Any hardware is a library entry with its size, clearances and holes, so slides, concealed hinges, lid stays, bed bolts and a vise never need code.
  - **Bought parts in the cut list:** glass, a steel base, a stone top.
- **B. Simple shapes.**
  - **Tapers.**
  - **Outlines sawn through one face:** arches, bracket feet, corbels, cloud lifts, notches and a traced live edge.
  - **Holes:** shelf pins, hinge cups, lockset bores and dog holes.
  - **Bevels** for raised panels.
  - **Inlays** such as butterfly keys.
- **C. Angles.** Parts and joints at one angle (a splayed leg, a raked back, a hexagon) and at compound angles.
- **D. Turning and bending.** Round legs and spindles with round tenons, and steam-bent and laminated curves.
- **Never.** Sculpted shapes. Tenon gives the blank list, and the shape is made by hand.

## The pieces

"A\*" means usable at stage A: the cut list is right, and a shape in it is drawn plain until stage B.

| Piece | Blocks it uses | Missing today, beyond the blocks | Ready at |
|---|---|---|---|
| **Doors** | | | |
| 42″ three-panel pocket door | Frame, Openings | nothing | A |
| Six-panel passage door | Frame, Openings | raised-panel bevel; lockset bore | A\* |
| Glass-front cabinet door | Frame, Openings (glass) | stepped shoulders or rout-after; concealed hinge (data) | A |
| **Kitchen and casework** | | | |
| Face-frame base cabinet, drawer over door | Box, Frame, Openings | slides and concealed hinges (data); sheet layouts would help | A |
| Wall cabinet | Box, Frame, Openings | shelf-pin holes | A\* |
| Drawer bank | Box, Frame, Openings | slides (data) | A |
| Vanity / sink base | Box, Frame, Openings | plumbing cutout; tilt-out tray (data) | A\* |
| Pantry with roll-outs | Box, Frame, Openings | slides (data) | A |
| Bookcase with crown | Box | mitre (crown); shiplap back; shelf-pin holes | A\* |
| Your Arts and Crafts cabinet over the toilet | Box, Frame (panelled sides), Openings | corbel curves | A\* |
| Dresser on bracket feet | Box, Frame (web frames), Openings, Top | bracket-foot outline; mitre | A\* |
| Sideboard (a case on legs) | Box, Legs and rails, Openings | nothing | A |
| Blanket chest | Box, Top (lid) | lid stay and hinges (data); bracket feet; mitred base moulding | A\* |
| Wall shelf on a French cleat | Box | 45° rip on the cleat (a full-width chamfer may already do it; untested) | A |
| **Tables** | | | |
| Hall table with a drawer | Legs and rails, Top, Openings | tapered legs | A\* |
| Nightstand, drawer and lower shelf | Legs and rails, Top, Openings | tapered legs; shelf notched around the legs | A\* |
| Dining table, breadboard ends | Legs and rails, Top | breadboard end; buttons (small parts) | A |
| Trestle table, wedged through tenons | Legs and rails (trestle), Top | curved feet | A\* |
| Coffee table with a shelf | Legs and rails, Top | nothing | A |
| Desk with a drawer pedestal | Legs and rails, Box, Openings, Top | slides (data) | A |
| Workbench | Legs and rails, Top | vise (data); dog holes | A\* |
| Bench, square legs | Legs and rails, Top | nothing | A |
| Bed with panelled headboard | Frame (posts as stiles), Legs and rails | bed bolts (data); slats are repeats | A |
| **Seating** | | | |
| Mission dining chair | Legs and rails, Frame (back) | raked back legs and a tapered seat: angles; shaped back legs | C |
| Adirondack chair | (none fit well) | angles everywhere; curved cuts | C |
| Shaker side chair | Legs and rails | turned posts, round tenons, compound angles, bent slats | D |
| **Small things** | | | |
| Mirror frame | Frame | mitre with splines | A |
| Jewellery box | Box, Top (lid) | small hinges (data); box joints already work | A |

## The three unusual pieces

**1. Step chest (kaidan dansu): boxes stacked like stairs, drawers of many sizes, sliding doors, iron hardware.**
- **What it tests:** whether blocks can sit side by side and on each other at offsets.
- **Verdict: buildable at stage A,** if composition is designed well and openings can hold a sliding door (a door in two grooves, which is small).
- **Two findings:**
  - It hits the 100-board limit if it's one model, since about 10 drawers × 5 parts plus the cases is around 90. It should be one model per box, put together in the job. That's how they are built anyway.
  - Its iron pulls and lock plates need hardware to be data.

**2. Live-edge slab coffee table with butterfly keys on a trestle base.**
- **What it tests:** shapes that aren't geometry you can draw from numbers.
- **Verdict: usable at stage A,** with the slab drawn as a rectangle and a "live edge" note. The base, joinery and slab cost all work.
- **The true edge waits for stage B,** and needs a way to trace an outline, from a photo or by clicking points, rather than typing a shape. Butterfly keys are inlays (stage B).
- **Finding:** a slab is bought as one piece, so the cut list must price a slab, not rough boards. And a steel base needs bought parts.

**3. Sculpted rocking chair (in the style of the well-known sculpted rockers).**
- **What it tests:** where Tenon stops.
- **Verdict: never fully drawn.** Tenon can give the blank list: the rocker lamination stack, the glued-up seat blank, leg blanks with their angles, and the joint list. The sculpted transitions are made by hand.
- **Finding:** "Tenon gives the blanks and the joints, and the shape is yours" should be a deliberate mode, not a failure.

## What this tells us

1. **Composition is the make-or-break item.** 22 of the 31 pieces combine two or more blocks: a top on a base, a face frame on a box, a drawer in a table apron, a case on a stand. How blocks join has to be designed together with the first block. Doors fit inside it as the Frame block, so the door work doesn't change.
2. **The joint list is short.** The engine already cuts most furniture joints. Six are missing, and the mitre is the one most pieces want.
3. **Hardware must become data,** or every new hinge, slide or vise is a trip back to code. That's a small change and it removes a whole class of returns.
4. **Tapers and sawn outlines pay off most among shapes.** They turn 12 "drawn plain" pieces into fully drawn ones. Angles matter only for chairs and odd-angled pieces, and turning and bending only for chairs.
5. **One model per box keeps big pieces under the board limit,** and it matches how they're built.
6. **I corrected my earlier note.** I'd said the engine didn't know dowels, pocket screws, bridles or half-laps. It does, along with box joints, dovetails and wedged and drawbored tenons.
