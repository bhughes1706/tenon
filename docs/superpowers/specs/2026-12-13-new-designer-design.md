# Tenon: the new designer

Design, 2026-12-13. Draft for Brian's approval. This is project 1 of 3:

1. **The new designer** (this document): drawing-first screens, plus a library of pieces underneath.
2. **Shapes:** curves (arches, curved aprons, tapers, cabriole legs), the raised-panel bevel, cope and stick, mitres, glass, and angled parts last. Separate design, after this one ships.
3. **The jobs home page** from the first mockup round. Smaller; after the other two.

Mockups: the "Tenon redesign" canvas, https://claude.ai/artifact/K6uRG8aXxHGi5TPZriUy9Z (private to Brian). The boards that match this design are the row "Work on the drawing" (WorkWhole, WorkPart, WorkAdd) and the rows "A pair of doors, step by step" (Door1 to Door10). Their source and drawing kit are in `Code/tenon-redesign` (outside this repo). The rows above them (Describe it, Shop drawing, Step by step, Quick/Detailed) are earlier rounds and are superseded where they disagree with this document.

---

## 1. Why

Tenon works as an engine (boards, joints, cut list, 3D carve) but has never been used for a real piece. The current designer starts from an empty scene, speaks CAD (boards, transforms, modes), asks for the joinery arithmetic up front, and hides its tools behind unlabelled icons. Brian wants a designer that is friendly and easy, and that matches how a woodworker sees a piece: as a dimensional thing on a drawing, not a form to fill in.

Canterbury Woodworking is a business for after Brian retires. Nothing has been built for clients yet. The first real uses are Brian's own projects, in this order:

1. An interior pocket door, 42″ wide, three panels.
2. Kitchen cabinets.
3. An Arts and Crafts storage cabinet that hangs above a toilet.

All three are built from frame-and-panel doors, and the last two are casework. That sets the order of work (section 9).

## 2. What Brian decided

In his words where it matters:

- **Start from the piece**, not from nothing. Shop words, labelled buttons.
- **"I'm skeptical of sentences to make woodworking… it doesn't feel like how we visualize woodworking, it's a dimensional art."** No fill-in sentences, no question forms. Sizes live on the drawing, on dimension lines.
- **He'd "probably just click on things and make decisions."** The drawing is the main way in; you click a part, a corner or an opening and decide. A walked-through sequence of steps is not the main path.
- **A big library, grown in the app, not in code.** He wants "an extensive library of doors, cabinets, etc" and rejected coding a recipe per kind of piece as "too code focused… I'll be spending too much time in code". He chose: every part saved with where it goes, and a library kind = a saved piece (data).
- **The choices grow too** ("those options may need to grow too. Like styles of cabinet doors"). A door style is a saved door; you add one by saving.
- **Curves and "most of that list"** (bevel, cope and stick, mitre, glass, arches) are wanted, as project 2. Until then they are drawn plain.
- **Order:** the new designer first, then shapes (curves first), then the jobs home page.

## 3. Goals, non-goals, anti-goals

**Goals**

- Build Brian's pocket door from the library, change its sizes on the drawing, and get a cut list he would trust in the shop.
- Every part remembers where it goes, so changing a main size (door width, cabinet height) makes the dependent parts follow, including the hidden length of tenons.
- Openings are real, clickable things; doors and drawers are small pieces that fill them.
- A library of pieces, parts and hardware that Brian grows by saving, never by code or deploys.
- Blue numbers are yours to change; black ones follow from them. Clicking a black number says what it follows from.
- A job keeps its own copy of everything it uses, so editing the library never changes a piece already built.
- Fix the panel movement allowance (section 7), which is badly wrong today.

**Non-goals (this project)**

- Shapes of any kind (project 2): curves, tapers, bevels, cope and stick, mitres, angled parts, hardware recesses and holes. Until then a part can carry a "drawn plain" note (section 5.8).
- Tables, chairs, beds as library families. Tables come later. (Known engine issue for that time: mortise-and-tenon tenons that meet inside a leg are flagged as collisions, because collisions are checked on uncut boards.)
- The jobs home page and job-side screens (project 3). The designer is reached the way it is today.
- "Walk me through it": the optional step-by-step mode from the Door1 to Door10 boards. The library keeps the data it would need (part order, which numbers to ask about) so it can be added later without changing stored pieces.
- Sheet cutting diagrams (which parts come from which plywood sheet). The cut list keeps today's sheet-count estimate. Likely wanted before the kitchen build; a separate follow-on.
- Frameless (European) cabinets. The case family starts with face-frame cases; frameless needs 32 mm hole rows, which are holes (project 2).
- Any feature that needs a Claude API key. Claude keeps working through the existing MCP connector only.

**Anti-goals** (would make this a failure even if it works)

- Design driven by sentences, wizards or forms.
- Any kind of piece, style or step sequence that has to be programmed.
- Steps that gate you: you must always be able to click any part in any order.
- A library change silently changing a job.
- A cut list that looks precise but is wrong (as the movement gap is today).

## 4. Approaches considered

How a library kind knows how to build itself:

1. **A coded recipe per kind** (a "pocket door" function, a "base cabinet" function). Most predictable results, but every new kind or style needs code and a deploy. **Rejected by Brian** as too code-focused.
2. **Copy a starter piece and resize it by hand.** No code per kind, but nothing follows: change the width and every rail, panel and tenon is edited separately. Defeats the purpose of a designer.
3. **Rules between parts.** Each part stores where it goes relative to other parts (between these two, against that face, fills this opening). A kind is a saved piece. New kinds and styles are data. Code is only needed for a new general ability (a placement type, a joint, a hardware type), and each one works for every piece. **Chosen by Brian** ("i like this better"). An independent review also picked it.

On top of 3, Brian's later steer moved the editing onto the drawing: the rules are set by clicking and by numbers on dimension lines, not by sentences.

## 5. The design

### 5.1 A piece is parts that remember where they go

Today a model is a flat list of boards (absolute size and position), joints between pairs of boards, and groups. That stays as the **output**. A new layer of **rules** is added to the same document, and a rule evaluator in `core` turns the rules into the flat boards every time a rule or number changes. Everything downstream (geometry worker, joints, collision lint, cut list, `render_view`, 3MF export, `get_model`) keeps reading boards exactly as now.

The rules:

- **The piece's main sizes.** Width, height, depth or thickness of the piece's outside box. Blue numbers. Parts can be placed against the outside box's faces.
- **The piece's own numbers.** Besides its main sizes, a piece has named blue numbers that several parts and joints follow. A door has, for example:
  - Stile width, Top rail width, Bottom rail width, Middle rail width;
  - Frame thickness, Panel thickness;
  - Groove depth, Groove width;
  - Tenon length.

  A named number shows on the drawing wherever it is used; change it at any of them and every use changes. **Groove depth is one number:** it drives the frame members' grooves, the panel's fit, the haunch depth and a stub tenon's length, so they can never disagree. Swapping a style (5.7) carries numbers over by name, and the later walk-through asks about named numbers. Named numbers are part of the stored piece from the start (section 3), so the starter library needs no rework later.
- **Each part's sizes.** Each of length, width and thickness is either **set** (a blue number on the part, or a named number of the piece) or **follows** from its placement (a black number).
- **Each part's placement**, from a fixed list of placement types:
  - **Against:** one of my faces sits on a face of another part or of the piece's outside box, with an offset (default 0). Along the other two directions I am flush to a named face, centred, or offset by a blue number.
  - **Between:** my length runs between a face of part A and a face of part B. My length = the clear distance plus the hidden length each end's joint asks for (5.2).
  - **Fills:** I fill an opening (5.3). My size follows from the opening and a fit rule.
  - **Repeats:** N copies spaced between two faces: equal gaps, equal openings, or at listed distances (blue numbers).
  - **Mirrors:** a copy of another part reflected across the piece's centre plane (left and right stiles). Changing one changes both. "Make this one different" turns it into a separate part.
  - **Free:** an absolute position, placed by hand. This is today's behaviour and the fallback for anything the list can't express. A board in an old model is Free.
- **Evaluation is one-way.** Rules are evaluated in dependency order. A cycle (A depends on B depends on A) is refused with an error that names both parts. This is deliberately not a general constraint solver: you change blue numbers and black ones follow, never the reverse.
- **Clicking a black number** shows what it follows from ("38½″: between the stiles, plus a 1¼″ tenon at each end"). It offers "Set it myself", which turns that size into a blue number and the placement into one that no longer drives it.

A new placement type is engine code. The list above is what the door and case families need; it is expected to grow slowly.

### 5.2 Joints set the hidden length

The engine's convention stays: boards are modelled at full physical size and overlap their mates by the engagement (spec §2.4). What changes is who sets the overlap. A part placed **Between** two others gets extra length at each end equal to that joint's engagement:

- the tenon length for a mortise and tenon (a blue number on the joint, with a shop default);
- the groove depth for a stub tenon or a panel;
- 0 for a butt joint or a pocket screw.

Swap a rail's joint from mortise and tenon to pocket screws and the rail gets shorter by itself. The joint still carves exactly as it does today; the evaluator just creates the overlap the joint asks for.

### 5.3 Openings, and pieces inside pieces

- **An opening** is the rectangular space bounded by four faces: the inside edges of two stiles and two rails, or a face frame's members, or a case's sides, top and bottom. Plus the plane it sits in. It is stored as references to those four faces, so it follows when they move.
- **Making an opening:** click an empty space surrounded by parts. The app finds the four faces around the click (rectangles only) and makes the opening. A library door already contains its panel openings.
- **Openings made by a repeat.** The spaces between a Repeats placement's copies (and between the end copies and the faces they're spaced between) are openings generated from the repeat, not clicked ones. Change the count of middle rails from 2 to 3 and a fourth panel opening appears and is filled like its neighbours; go back to 2 and it goes away. Drawer banks in a face frame work the same way.
- **What fills an opening:** a part (a panel) or a small piece (a door, a drawer front) from the library. The fit rule is set with blue numbers on the drawing:
  - inset with a gap all round;
  - overlay by an amount;
  - a pair with a gap between;
  - in a groove: the panel rule, opening + 2 × groove depth − movement allowance across the grain;
  - a drawer box on slides (slice 2): width = the opening minus the slide's side clearances, height = the opening minus the slide's top and bottom clearances, depth = the case's inside depth minus a back clearance, rounded down to a length the slide comes in. The clearances come from the slide hardware type (5.6).
- **A piece inside a piece** (a door in a cabinet) is an **instance**: a copy of a library piece, with its own main sizes following from the opening and its own blue numbers inside it (stile width, panel thickness). A pair of doors is one instance placed twice, mirrored. "Make the left door different" splits it.
- **The cut list groups by assembly:** Case, Left door, Right door. Or "Doors ×2" when a pair is identical.

### 5.4 The library

- **Shelves** to start: Doors, Cases, Drawers, Parts (single parts such as a shelf or a ledge), Hardware, Edge profiles (today's router bit store becomes this shelf).
- **Saving:** any piece, any instance inside a piece, or any single part can be saved to a shelf: "Save as a new style". You can also save over a style you own, which affects future use only.
- **Using:** the first time a job uses a library item, it is copied into the job as one of the **job's styles**. **Jobs keep copies**: editing or deleting a library item never changes a job that already used it. The job's copy remembers which library item it came from, for a later "update to the newer style" button. That button is not in this project.
- **One style, many uses within a job.** Every use of a style in the job's pieces refers to the job's single copy. Widening the stiles of the kitchen's door style once changes every door in the kitchen. Each use keeps its own outside size (from its opening) and can override named numbers. "Make this one different" turns a use into a new job style.
- **One model per piece.** A kitchen is a job with one model per cabinet, not one model holding the whole kitchen. That keeps each model inside the engine's tested limit (≤ 100 boards, ≤ 200 joints; spec §6). In slice 2 the job's cut list adds up all its pieces. A view of a whole run of cabinets together is not in this project.
- **Where it's stored:** the `models` table already treats `job_id IS NULL` as "standalone/library" (001_init.sql). A library item can be a model with a shelf set. The builder may choose a separate table if that's cleaner.
- **Starter library.** It is built with the app's own ops, through the MCP connector or the new screens, not written as code. That proves the tools can make it:
  - a three-panel door;
  - a one-panel Shaker cabinet door;
  - a slab door;
  - a face-frame base cabinet;
  - a face-frame wall cabinet;
  - a drawer box.

  It is kept as JSON fixtures for tests and seeded on first run.

### 5.5 The screen

Desktop first, for a mouse. Layout, following the Door boards:

```
┌──────────────────────────────────────────────────────────────────────┐
│ Tenon   Morales pantry cabinet · Building now        ↶ ↷   ⌘K       │
│ Where you are:  Pantry cabinet › Left door › Panel                   │
│ [Corner] [Front] [Side] [Top]      ☐ Pull the parts apart            │
├───────────────────────────────────────────────┬──────────────────────┤
│                                               │ Left door · Panel    │
│         the drawing                           │ ¼″ cherry plywood    │
│   (picked part in blue, its sizes on          │                      │
│    dimension lines; blue = yours,             │ Sizes, choices for   │
│    black = follows)                           │ what's picked        │
│                                               │ (joint pictures, fit │
│                                               │ rule, style shelf)   │
│                                               │                      │
│                                               │ Save as a new style  │
├───────────────────────────────────────────────┴──────────────────────┤
│ What you'll cut   (grouped: Case · Left door · Right door)          │
└──────────────────────────────────────────────────────────────────────┘
```

- **Nothing picked** = the whole piece with its main sizes (WorkWhole). This replaces the earlier "Quick view".
- **Something picked** = its own sizes on the drawing, and its choices in the side panel (WorkPart, Door3 to Door7). This replaces the "Detailed view".
- **Click targets:**
  - parts;
  - joints: the corner where two parts meet (today's joint pick);
  - openings, shown as a dashed blue area on hover;
  - dimension numbers: blue ones open an inch input in place;
  - edges: to add a part there (WorkAdd; today's arris pick).
- **Dimensions:** to keep the drawing readable, show only the main sizes (nothing picked) or the picked thing's own sizes and the black numbers that follow from them. Each rule knows its two reference faces, which is where its dimension line goes. Fully automatic dimensioning of every part is not a goal.
- **Detail views:** a close-up section of the picked joint (like the leg section in WorkPart or the corner plan in Door4). Approach: the same 3D model with a clipping plane, viewed square on. The builder may refine this.
- **Views:** Corner (an axonometric or perspective 3D view; orbit allowed), Front, Side and Top (orthographic). "Pull the parts apart" uses today's explode.
- **Adding a part:** click an edge or face to place a new board there (Against that face, sized by blue numbers), or drag one from the Parts shelf.
- **Choices are pictures.** Joint choices show small drawings of the joint, as in the mockups. Every button says what it does.
- **The command palette (⌘K) stays** as a fast path. The four-mode left rail (Select, Add board, Measure, Router) goes. Router painting becomes "click an edge, pick a profile from the Edge profiles shelf".
- **Phone:** the designer on a phone shows the drawing and the cut list, and lets you read a picked part's sizes. No editing. The existing phone shell stays.
- **Look:** as in the mockups.
  - Colours: pale green ground #EDF1E8, sheet #FBFCF8, ink #20272A, muted #55605F, lines #C9D3C3, green buttons #1F5C4A, blue #2563A8 for picked parts and editable numbers, orange-red #B4411A for problems.
  - Fonts: Atkinson Hyperlegible Next for words, Barlow Semi Condensed for numbers.
  - Wood colour only in the drawing.
  - Fed through the existing token layers (spec §20).

### 5.6 Hardware on the drawing

- A hardware placement puts an item from the Hardware shelf on a part: on a face, at blue-number distances from that part's edges. It is drawn as a simple box or cylinder of the item's size, on the surface. No recess is cut; recesses are project 2.
- First hardware types:
  - butt hinge, knob, bar pull;
  - pocket door hanger (top of the door);
  - flush cup pull (on a face);
  - edge pull (on the leading edge).
- Slice 2 adds:
  - **drawer slides**, carrying side, top/bottom and back clearances and the lengths they come in, typed from the maker's spec sheet, so any brand or style (side-mount, undermount) works;
  - **concealed (cup) hinges**, with the cup hole drawn plain until project 2.
- A hardware type is data on the Hardware shelf: name, kind, drawn size, and for slides their clearances. Adding a new hinge or slide is saving, not code. A new **kind** of hardware (one that changes how something is sized) is code.
- Each placement adds or updates a line in the job's hardware list (the existing `hardware` table, `model_id` set). The list and the drawing can't disagree.

### 5.7 Swapping a style

Clicking a door instance offers the Doors shelf. Picking another style replaces the instance; its main sizes still follow the opening. Named numbers you set on the old door that the new style also has (Stile width, for example) carry over by name. Other numbers take the new style's values. Same for drawers and cases.

### 5.8 Drawn plain

A part can carry a short "shaped later" note, for example "raised panel: bevel not drawn" or "arched top rail, 1½″ rise". It shows a ◐ badge on the drawing and the note in the cut list. Its blank is still right. Project 2 replaces these with real shapes.

## 6. Ops and the connector

- All edits stay ops through the single validated pipeline (spec §4), shared by the screens and the MCP `apply_model_ops` tool. Claude can do everything the screens can.
- New ops, at least:
  - set the piece's main sizes;
  - set a part's placement;
  - set a size to a number or to "follows";
  - add or remove an opening;
  - place a library item (into an opening or freely);
  - edit an instance's numbers, and split a mirrored or paired instance;
  - add, move or remove hardware;
  - set a drawn-plain note;
  - save to the library.
- Each new op needs an inverse for undo.
- `transform_board` or a dims update on a part whose placement drives it is refused with a teaching error ("this rail runs between the stiles; change the stiles or set it free"). A separate op sets it Free.
- `get_model` returns the rules as well as the boards.
- New MCP tools: list and read the library, save to the library. `render_view` should be able to show the picked-part view with its dimensions.
- The document format version goes from 1 to 2. A version 1 model loads with every board Free and behaves exactly as today.

## 7. Engine fix in this project: panel movement

Today the movement allowance is cross-grain width × green-to-oven-dry tangential shrinkage × 0.6 (`cutlist/panel.ts`). That is a full drying-out, not a seasonal swing, so it is about four times too big.

Worked example: a 42″ door with 5″ stiles in white oak (10.5% tangential shrinkage) has a 32″ panel space. Today's allowance is about 2.0″. The fitted blank becomes 32 + ¾ − 2.0 ≈ 30¾″, narrower than the space, so the panel never reaches the ⅜″ grooves. Cabinet doors are wrong the same way, just less visibly: an 8⅝″ cherry panel gets about 0.42″.

The fix:

- Allowance = cross-grain width × the per-percent movement coefficient × a seasonal moisture swing.
  - The coefficient ≈ shrinkage% ÷ 100 ÷ 30.
  - Tangential shrinkage for flat-sawn boards, radial for quartersawn. Radial is already stored as `shrink_rad_pct` but isn't passed to the cut list yet.
  - The swing is a shop setting, default 4 percentage points.
- A board gets a sawing field (flat-sawn or quartersawn, default flat).
- A warning when, at its driest, the panel would sit less than ¼″ into each groove. The warning suggests quartersawn stock, a deeper groove or narrower panels.

Acceptance: for the 32″ white oak panel, the allowance is about 7/16″ flat-sawn and about ¼″ quartersawn. With ⅜″ grooves the flat-sawn case gets the warning.

### 7b. Engine change: stub tenons

Cabinet doors are commonly built with stub tenons: a short tenon, as long as the groove is deep (⅜″ typical), that fills the groove. Today a mortise and tenon must engage at least ½″ (`MT_MIN_ENGAGEMENT` in `geometry/preconditions.ts`), so a stub tenon is refused.

Add a stub-tenon option to `mortise_tenon`:

- Its engagement equals the governing groove depth and is exempt from the ½″ minimum.
- Its thickness equals the groove width.
- No separate mortise is cut; the groove is the mortise.

The starter one-panel Shaker cabinet door uses it. Full mortise and tenon stays available on any door.

## 8. Changes to the spec this implies

Spec v0.4 §12 lists two non-goals this design reverses:

- **"Constraint solver / mate-driven assembly (placement-driven only)."** The rule evaluator is a limited, one-way form of this (5.1).
- **"Dimensioned shop drawings."** Interactive dimensions on the drawing are now central. Printed, fully dimensioned drawings are still not a goal.

Update the spec when this ships.

## 9. Order of work and first tests

Each slice ends usable and is deployed before the next starts.

1. **Doors, tested on the pocket door.**
   - Delivers: the rule evaluator and placements (Against, Between, Fills in a groove, Repeats, Mirrors, Free), named numbers, panel openings (clicked and made by repeats), joint hidden lengths, the movement fix, stub tenons, the new screen for a standalone piece, the Doors and Parts shelves, job styles, hardware on the drawing with the pocket-door items, and save-as-style.
   - Accepted when Brian can do all of this without touching code:
     - Place the three-panel door from the library.
     - Set it to 42″ wide by his door height and 1¾″ thick, with a wide bottom rail on twin tenons and three panels between two middle rails.
     - Change the width and watch the rails and panels follow.
     - Place the hangers and pulls.
     - Get a cut list with the panels glued up from strips and a sensible movement allowance.
     - Resize the same style to a 15″ × 30″ cabinet door and save that as a new style.
2. **Cases, tested on one kitchen base cabinet and one wall cabinet.**
   - Delivers: the face-frame case family, openings in a face frame, doors and drawers as instances that fill openings (inset, overlay, pair, drawer box on slides), drawer slides and concealed hinges, the Cases and Drawers shelves, the cut list grouped by assembly, the job's cut list across all its pieces, and swapping a style.
   - Accepted when he can lay out one of his actual kitchen cabinets and get its cut list.
3. **The Arts and Crafts cabinet.** Mostly a test of slices 1 and 2, with through and wedged tenons (already in the engine), quartersawn stock (from section 7), a wall cleat, and drawn-plain notes where it needs curves (corbels, an arched apron). Whatever it shows missing goes to project 2.

## 10. Constraints

- Single-user PWA. Monorepo `packages/core`, `server`, `web`. React 18 + TypeScript + react-three-fiber, Manifold WASM in a worker, Express + SQLite, MCP at `/mcp`. All `core` schemas are `.strict()` zod and errors must teach (spec §11.4).
- The rule evaluator lives in `core` and is pure (no DOM, no WASM), so the server, the web worker and the cut list all run it.
- The engine (joints, carve, collision lint, cut list) is reused, not rewritten. The only engine changes here are sections 7 and 7b.
- No Anthropic API key anywhere and no in-app Claude chat; Claude works through the MCP connector.
- Deploys run from the Windows PC; see `AGENT_HANDOFF.md` and the deploy notes. Migrations must be hand-copied on Windows builds.
- The only real data in the live database is one test job with one board, so replacing the designer loses nothing.

## 11. Left to the builder

- Exact data shapes for placements, face references, openings, instances and hardware placements, and their names.
- The evaluator's algorithm (topological order, how face references resolve through instances and mirrors) and where it runs on each edit (client store, worker, server).
- How dimension lines are drawn over the 3D view (an HTML or SVG overlay projected from model points is the expected route), and their layout.
- How an opening is found from a click.
- The section close-up technique.
- How the library is stored (models with a shelf, or a new table) and how starter items are seeded.
- How much of today's `DesignerShell`, `Inspector`, `AddBoardDialog`, `RouterPanel` and the modes to delete versus reuse.
- Test strategy. Expected: unit tests for the evaluator and every placement type, a golden test for the three-panel door's boards and cut list, and the existing geometry and cut-list suites unchanged.
- Performance: re-evaluating on every number change must feel immediate within one model. Changing a job style used by tens of cabinets re-evaluates each affected model; that may take a moment, but must not block the screen.
- How a model reads the job's styles during evaluation (the evaluator in `core` stays pure; the caller passes the styles in).

## 12. Calls made without Brian (check these)

- Doors first, then face-frame kitchen cabinets, then the Arts and Crafts cabinet. Tables, chairs and beds later.
- Face-frame cases first; frameless (European) cabinets later, since they need hole rows (project 2).
- "Walk me through it" waits until after this project; the stored pieces keep what it needs.
- Sheet cutting diagrams are a separate follow-on, likely before the kitchen build.
- The phone shows the drawing and the cut list only; no editing there.
- Pieces have named numbers (Stile width, Groove depth…), and groove depth is one number everywhere.
- Within a job, every door of the same style follows one set of numbers; "make this one different" splits one off.
- A kitchen is one model per cabinet inside the job, not one big model.
- Stub tenons are added to the engine for cabinet doors.
- Drawer slides and hinges are hardware types you save from the maker's spec sheet; a drawer box sizes itself from the slide's clearances.
- The movement fix assumes a seasonal moisture swing of 4 percentage points, changeable in settings.
