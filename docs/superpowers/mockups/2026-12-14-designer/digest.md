# Designer mockup digest (2026-12-14, approved)

Source: `Main.dc.html` in this folder (markup + logic class) and `run.cjs` (234 checks, all pass: `node run.cjs Main.dc.html`). Context: plan `2026-12-13-designer-rules-engine.md` lines 66–190.
Notation: `{x}` = value formatted with `inT` (fraction + ″) unless said otherwise. Typographic characters are exact: ″ (U+2033), − (U+2212), ’ (U+2019), “ ” , ×, ÷.
Opening state: the "Pocket door", made from starter "Three-panel door" (white oak, 42 × 80 × 1 3/4, stiles 5, top rail 5, bottom rail 10, 2 middle rails 5, panel 1/2, groove 1/2 × 1/2, tenon 3 × 1/2; top mt, bottom twin, mid mt; grain across (`x`), 4 strips, flat-sawn, cut dry, blind).

---

## 1. Regions

App grid: rows `56px / minmax(0,1fr) / 88px` (top bar / main / tray). Main columns `264px / minmax(0,1fr) / 404px` (numbers / stage / side). At ≤1100px: one column, stage 560px tall and first (`order:-1`), panels lose borders and scroll with the page. Root `onKeyDown` = Escape handler (§2.14).

### 1.1 Top bar (`header.top`, bg #20252B)
Left to right:
1. Brand "Tenon" (18px, 700, stretch 80%, letter-spacing .02em).
2. Visually hidden `<h1>` = door name ("Pocket door").
3. Job name "Front hall" (`.job`, #AFB7C0 13px).
4. `<nav aria-label="Doors in this job">` tabs: one button per piece in the job, text = piece name; current has class `tab on` and `aria-current` true. Click → switch piece (§2.11).
5. Saved indicator: check icon + "Saved in the Front hall job" (static text, #AFB7C0 12.5px).
6. Actions (`.tb` buttons, 36px tall): "Undo" (curved-arrow icon, disabled when no past), "Redo" (icon, disabled when no future), "Doors shelf", "Save as a new style". Disabled = opacity .4. `.tb.primary` style exists but is unused (all four look the same).
- The plan's "Your copy of Three-panel door from the Doors shelf" is NOT in the top bar; the origin appears in the nothing-picked card sub (§4.1) and as the shelf tag.

### 1.2 Left: "Your numbers" (`aside aria-label="Your numbers"`)
- `h2` "Your numbers"; lede "Every other size on the door follows from these."
- Groups in order, each with an `h3` and a top rule; a group is hidden if it has no rows:
  - **Size**: Width, Height, Thickness (always).
  - **Frame** (frame doors only): Stile width, Top rail width, Bottom rail width, Middle rails (count), Middle rail width (only when the door has middle rails).
  - **Panels** (frame): Panel thickness, Groove depth, Groove width.
  - **"Joints, the same on every rail"** (frame): Tenon length and Tenon thickness — only when some rail uses Tenon / Double tenons / Loose tenon.
    - When through is on, some rail uses Tenon/Double, and no rail uses Loose: the Tenon length row is replaced by a note "Through tenons: they run the full {stile_w} stile width." (e.g. "…full 5″ stile width.")
    - When any rail uses a stub: note "Stub tenons are as long as the groove is deep, and as thick as it is wide."
    - When no rail uses a tenon kind or a stub (all butt): note "Butt joints add no hidden length."
- Row (`.nrow`, min-height 42): label left (`id="lab-{key}"`), right side:
  - Violet chip with the value (stacked fraction + ″). `aria-label` "{Label}, {value}″. Click to change." (e.g. "Width, 42″. Click to change.")
  - Magnifier button (30px round, violet icon) only for joint sizes (Panel thickness, Groove depth, Groove width, Tenon length, Tenon thickness), only on frame doors, only when not in the close-up and not editing that row. `aria-label` = `title` = "See the {label lowercased} on a joint up close" (e.g. "See the tenon length on a joint up close").
  - Middle rails (door has middle rails): `−` (aria "One fewer middle rail"), violet chip with the count (aria "Middle rails, 2. Click to change."), `+` (aria "One more middle rail"). Buttons 32×32.
  - Middle rails (door has none): grey "None" + link "Add one".
  - Editing: an input replaces the chip (`.nin`, 108×34, 2px violet border, `aria-labelledby` the label, `inputMode="decimal"`, autofocus, select-all on focus).
- Row states: `.hot` (bg #ECE8FB) when its number is hovered anywhere (row, drawing label, stepper); `.bad` (bg #FBE9E1 + inset 1.5px #C2410C ring) when the current refusal's key is this row.
- Note rows (`.nnote`) are plain 13px grey text.

### 1.3 Middle: the drawing (`section.stage aria-label="The door"`, bg #E3E7EB)
- SVG fills the stage (measured by ResizeObserver; mockup default 772×756). `role="img"`, `aria-label` "Drawing of the pocket door. Drag to turn it; click a part to pick it." / in close-up "Close-up of the top rail into the left stile. Drag to turn it."
- Cursor: grab; grabbing while dragging; crosshair while hardware is armed.
- Layers: background rect; part faces (`data-part`, `data-axis`, `data-sign` on each face path — used for picking and hardware drops); grey dashed hidden lines; dimension lines; then HTML overlays: dimension labels (chips/steppers/inputs), "shaped later" badges, joint pins, stage bar or joint bar, refusal, why popover, hint.
- **Stage bar** (not in close-up), top 12px inset, spread left/right:
  - Left: segmented `role="group" aria-label="View"`: "Corner", "Front", "Side", "Top" (`aria-pressed` on the matching view).
  - Right: single toggle "Pull the parts apart" (`aria-pressed`).
- **Dimension labels** (per state, §2.4 lists which):
  - Violet chip (`chip sm yours`) = your number; click types it inline (input `.nin.sm` 88×30, `aria-label` = label aria).
  - White chip (`chip sm follows`, 1px #9AA4AE ring) = follows; click opens the why popover.
  - Orange chip (`chip sm short`: white bg, #B23A0B text, 1.5px #C2410C ring) = short bearing; prefixed with "under" (`.pre`) only when the displayed 1/32 value rounds up past the true value.
  - `aria-label` = `title` = "{Title}, {value}″. Click to change." (yours) or "…. Click to see where it comes from." (others).
  - Hover a label with a number key → that number is "hot" (row + ring on the chip: `chip.hot` = 2px white + 4px violet ring).
- **Pins** (whole door, a rail picked): two 34px violet round buttons with a magnifier at the rail's two ends (front face, mid-height), white 3px ring + shadow. `aria-label` = `title` = "See the top rail joint up close" / "See the bottom rail joint up close" / "See the middle rail joint up close".
- **Badges**: 20px circle, left half #20252B, right half white, 2px #20252B ring, at the centre of the front face of any part with a shaped-later note (copies show their source's note). `title`/`aria-label` "Shaped later: {text}". Hidden in the close-up.
- **Hint** (bottom-left, 13px #4D5661):
  - default: "Drag to turn the door. Click a part to see its sizes, or the magnifier beside a joint size to see a joint up close."
  - a rail picked: "Drag to turn the door. The round buttons at the ends of the rail show its joint up close."
  - close-up: "Drag to turn the joint. Dashed lines are hidden edges."
  - hardware armed: white box with 1.5px violet ring: "Click a face of the door to place the {hardware name lowercased}. It snaps to the middle of a stile and to 36″ up." + "Cancel" button.

### 1.4 Right: the card (`aside.side aria-label="The picked part and the cut list"`, card bg white)
Header row: `h2` title + optional link at right ("Show the whole door", or "Back to the whole door" in the close-up). Then `p.sub`, `p.place`, then type-specific blocks (§4). Section headings `h3.ch` (12.5px 600 grey).

### 1.5 Right: "What you'll cut" (`section aria-label="What you'll cut"`)
§5. Pinned at the bottom of the side column (sticky) the "what changed" strip (§2.13).

### 1.6 Bottom: hardware tray (`footer aria-label="Hardware to place"`)
- Hint (max 190px): "Drag hardware onto a face of the door, or click one and then click a face."
- Items (`button.hwb`, 62px tall, `aria-pressed` = armed; armed = violet border + inset 1.5px violet ring), each: 38px icon (fill #7A818A, stroke #20252B 1.2), name, note:
  | key | Name | Note | size [along, across, proud] in | round |
  |---|---|---|---|---|
  | hanger | Pocket door hanger | Top edge | 3, 1.5, 1.5 | |
  | cup | Flush cup pull | 2″ round | 2, 2, 0.125 | yes |
  | edge | Edge pull | Leading edge | 3.5, 1, 0.125 | |
  | hinge | Butt hinge | 3″ | 3, 1, 0.125 | |
  | knob | Knob | 1 1/4″ | 1.25, 1.25, 1.125 | yes |
  | bar | Bar pull | 5″ | 5.5, 0.5, 1.25 | |

### 1.7 Overlays
- **Refusal** (`role="alert"`, over the stage, centred, top 60px (62px in close-up), width min(560px, 100% − 28px), white, 2px #C2410C ring + shadow): "**Not changed.**" (bold #B23A0B) + message; buttons right: optional fix (`btn primary`, label from refusal) and "OK".
- **Why popover** (`role="dialog"`, `aria-label` = title; white, radius 12, max-width 440): head = optional "Back" link, bold title, "×" close (aria "Close"); equation row; footer "Violet numbers are yours: click one to change it. Click a white one to see where it comes from." Position: x = clamp(labelX − 40, 10, stageW − 450); y = labelY + 22, or max(60, labelY − 190) when labelY + 22 > stageH − 200.
- **Joint bar** (replaces the stage bar in the close-up; §3.2).
- **Save as a new style** popover (`role="dialog" aria-label="Save as a new style"`, absolute top 62 right 14, 340 wide): §2.10.
- **Doors shelf** (scrim rgba(24,28,33,.5) over the whole app; `role="dialog" aria-label="Doors shelf"`): §2.9.
- **Toast** (`role="status"`, dark pill, centred, bottom 102px, 13.5px white): auto-hides after 2800ms (only the latest toast's timer clears it).
- **Drag ghost** (fixed, follows the pointer offset 14px/10px, violet bg, white 12.5px 600): "Place: {name lowercased}" (e.g. "Place: knob").

---

## 2. Interactions

### 2.1 Typing a number (violet)
- Start: click a violet chip (column, drawing, why popover token, panel equation token). Draft = current value as `frac().s` (e.g. "1 3/4", "42"); count → `String(n)`; haunch → its current width (yours or the quarter default); hardware distance → its `dist`.
- Enter or blur → commit; Escape → cancel (and stops the app-level Escape).
- Inch parser `parseIn` (lengths, haunch, hardware distances):
  - trims; `−` → `-`; strips one trailing unit `″` `"` `”` `inches` `inch` `in` (case-insensitive).
  - accepts `N`, `N.D`, `N 1/2`, `N-1/2` (separator: optional spaces around `-` or a space; `5 1 / 2` also OK), `1/2`, `-1/2`, `.5`, `-.5`, negatives `-3`.
  - refuses (NaN): empty, words, `5½`, `5 ½` (Unicode fractions), `+5`, `5.`, `1e2`, `5/`. `x/0` → Infinity → refused as not finite.
  - Results: "5 1/2"→5.5, "5-1/2"→5.5, "5.5"→5.5, ".5"→0.5, "1/2"→0.5, "-1/2"→−0.5, `5 1/2"`→5.5, "5 1/2 in"→5.5, "5 1/2″"→5.5, "3 3/8in"→3.375, "1.75 inches"→1.75, "−3"→−3.
- Count parser `parseNum` (Middle rails): `^-?\d+(\.\d+)?$` only; fractions refused; decimals pass to the rule check.
- Parse failures (refusal, no fix, door unchanged, editing closed):
  - lengths: "Tenon reads inches, like 41 1/2, 41-1/2 or 41.5."
  - count: "Type a whole number, like 2."
  - haunch: "Tenon reads inches, like 1 1/8, 1-1/8 or 1.125."
  - hardware distance (also when < 0): "Type a distance in inches, 0 or more, like 36 or 2 1/2."
- Same value as before → just closes the input (no commit, no undo step).
- Otherwise → `setNum` → one validated commit (§2.15); refusal keyed to the row.
- A joint size (tenon_len, tenon_t, groove_d, groove_w, panel_t) typed from the column (or from a why/equation token, which uses source "col") while not already in a close-up also opens the close-up for `whichFor(key)` (§3.1) and the input stays in the column.

### 2.2 Steppers
- Close-up steppers: ±1/16″, value = `round((v ± 1/16) × 16) / 16` (snaps to the 1/16 grid; from 3 1/32, + gives 3 1/8). Each click = one commit (undo step), refused at once if invalid.
- Haunch stepper: same step, through `setHaunch` (§3.5).
- Middle rails (column and middle-rail card): ±1. − at 1 → remove the middle rail (`hasMid = false`; `mid_rails` keeps 1), toast "Removed the middle rail: the door has one panel now. Undo brings it back." + at N → N+1 (no max other than the room rule).
- "Add one" (no middle rails): one commit: `hasMid = true`, `mid_rails = 1`, `joints.mid = joints.mid || joints.top`.
- Strips (panel and slab cards): ±1 within 1…12; at the limits the button does nothing (no refusal).

### 2.3 Hover cross-highlighting
- Hover a column row or a drawing label with a key → `hoverNum = key`; leave clears it.
- Whole-door drawing (not in the close-up) lights these parts (fill = mix(base, pick lilac, 0.55), stroke #6A50DA, 1.4px):
  | number | parts lit |
  |---|---|
  | width | rails, panels, right stile, slab |
  | height | stiles, panels, top rail, middle rails, slab |
  | thick | everything except panels |
  | stile_w | stiles, rails, panels |
  | top_rail_w | top rail, middle rails, panels |
  | bottom_rail_w | bottom rail, middle rails, panels |
  | mid_rail_w, mid_rails | middle rails, panels |
  | panel_t | panels |
  | groove_d, groove_w | stiles, rails, panels |
  | tenon_len, tenon_t | stiles, rails whose joint is Tenon/Double/Loose |
- In the close-up: hovering the row rings the matching stepper (`.lstep.hot`: 2px violet ring); hovering a stepper/label makes the row `.hot`. Parts do not light.
- Hover a cut-list row → `hoverRow`; the row gets `.hot` (#F3F0FD) and all its parts light in the drawing (e.g. "Panels" lights every panel).
- Hover a part in the drawing → that part's outline #20252B 1.5px.

### 2.4 Picking a part
- Pointer up on a face without dragging (< 4px move) → pick that part (closes the close-up, the why popover, the note editor and any input). On hardware → pick that hardware. On empty background → unpick (+ close why, input).
- In the close-up, a click only closes the why popover; nothing is picked.
- Cut-list row name (button) → pick `row.part` (the first part of the row: Stiles→left stile, Middle rails→Middle rail, Panels→Panel, Loose tenons row→its rail). Hardware list row → pick the first piece of that type. Both close the close-up.
- Picked part: base colour lilac [204,192,247] (then shaded per face), outline violet 1.7px. Its cut-list row is `.picked` (#ECE8FB). The pick is cleared by undo/redo, tab switch, new piece, and by a commit that removes the part (or the hardware).
- Dimensions put on the drawing when picked (whole door):
  - **Nothing / slab picked**: Width (yours, along the bottom front edge), Height (yours, left front edge), Thickness (yours, bottom right edge). 3 labels.
  - **Stile**: "Stile length" (follows, why "Stile length" = [height "door height"]), Stile width (yours, across the top), "Stile thickness" (follows, why = [thick "door thickness"]).
  - **Rail**: (if the joint adds length) tenon length at each end, labels placed outside the ends when short; "Between the stiles" (follows, why `spanWhy`); "{Rail name} length" one level further out (follows, why `railWhy`); rail width (yours) at the right stile's outer edge. The end label is: Tenon/Double → yours "Tenon length"; through → follows "Through tenon length" (why = [stile_w "stile width"]); stub → yours groove_d titled "Stub tenon length (the groove depth)". Not apart → the hidden tenons (and loose tenons, which run back into the rail) are drawn as grey dashed outlines. Pins appear. Top rail default: 5 labels (3, 3, 32, 38, 5), 12 dashed paths.
  - **Panel**: "Opening width" (follows, why titled "Opening width" = width − stile − stile), "Opening height" (follows, why `openHWhy`), Panel thickness (yours, at the left edge).
  - **Hardware**: one violet label per measured axis (not for "centred in the thickness"), dimension from the door's edge (shifted with the part when apart) to the hardware centre, title "From the {left edge of the door | right edge of the door | bottom of the door | top of the door}". Click → type the distance.

### 2.5 White size → arithmetic popover and drill-down
- Click a white label → popover with stack [why]. Shows `[result chip] = tokens…`.
  - Result chip: dark (`chip.result`, #20252B, white), inert.
  - Tokens: violet (yours) → click edits that number (source "col", may open the close-up; closes the popover); white (follows) with its own why → click pushes onto the stack ("Back" appears); white without why, or constants → disabled. Each token has a small caption under it (`<small>` 11px). Operators are grey 16px.
  - Non-inch tokens show plain numbers rounded to 3 decimals, `%` appended for percent tokens (e.g. "10.5%", "4%", "30", "2", "3").
  - `aria-label` per token: "{caption or 'value'}, {value}. Click to change." / ". Click to see where it comes from." / nothing extra if inert.
- "Back" pops one level; "×", Escape, starting a drag, a click on the stage background, any commit, picking, or opening a dialog closes it.
- Why trees in the mockup (exact titles, captions, order):
  - **Between the stiles** (also titled "Opening width" for panels): `32″ = [42″ yours "door width"] − [5″ yours "stile"] − [5″ yours "stile"]`.
  - **{Top rail | Bottom rail | Middle rail} length**: `38″ = [32″ follows "between the stiles"] + [end] + [end]` where end = `[3″ yours "tenon"]` (Tenon), `[3″ yours "double tenons"]` (Double), `[1/2″ yours "stub tenon, as deep as the groove"]` (stub, key groove_d), `[5″ follows "through tenon, the stile width"]` (through; drills to "Through tenon length" = [5″ yours "stile width"]), `[0″ const "loose tenon, square end"]` (loose) or `[0″ const "butt joint"]` (butt). Mid rail title always "Middle rail length" (the `{name} length` used for the label aria is "Middle rail 2 length" on a copy).
  - **Opening height** with middle rails: `18 11/32″ = ( [80″ yours "door height"] − [5″ yours "top rail"] − [10″ yours "bottom rail"] − [10″ follows "2 middle rails"] ) ÷ [3 follows "panels"]` (caption "1 middle rail" when one).
    - "Middle rails together": `10″ = [2 yours "middle rails"] × [5″ yours "middle rail width"]`.
    - "Panels": `3 = [2 yours "middle rails"] + [1 const]`.
  - **Opening height** without middle rails: `65″ = [80″ "door height"] − [5″ "top rail"] − [10″ "bottom rail"]`.
  - **Stile length** `= [height "door height"]`; **Stile thickness** `= [thick "door thickness"]`.
  - **Haunch width** (close-up, while it follows): `1 1/8″ = ( [5″ yours "top rail width"] − [1/2″ yours "groove depth"] ) ÷ [4 const]` (bottom: "bottom rail width").
  - **In the groove at its driest** (close-up bearing label; label title "Panel in the groove at its driest"): `11/32″ = [1/2″ yours "groove depth"] − [5/16″ follows "movement"] ÷ [2 const]` (no parentheses; precedence gives gd − mv/2).
    - "Movement, rounded up to 1/16″": `5/16″ = [18 11/32″ follows "across the grain"] × [10.5% const "shrinkage"] ÷ [30 const] × [4% const "swing"]`; the "across the grain" token is inert (no further drill).
- Every inch term is shown to 1/32″ and the shown terms add up to the result exactly (run.cjs: "30 2 1/2 7/16 30 9/16").

### 2.6 Views and orbit
- Camera (orthographic): yaw t, pitch p in degrees. right r = [cos t, 0, −sin t]; up u = [−sin t sin p, cos p, −cos t sin p]; view v = [sin t cos p, sin p, cos t cos p]. Screen = [ox + s·(P·r), oy − s·(P·u)]. Faces drawn only when n·v > 1e-4.
- Door snaps: Corner (yaw 30, pitch 14), Front (0, 0), Side (90, 0), Top (0, 88). Close-up snaps: Corner (−32, 22), Front (0, 0), Side (90, 0), Top (0, 88). The pressed button is the one within 0.01° of both. The close-up has its own yaw/pitch; changing its view leaves the door's (run.cjs: jpitch 0, door pitch still 14).
- Drag: starts after 4px; yaw += dx × 0.45°/px; pitch += dy × 0.35°/px (drag down = higher pitch); pitch clamped −12…88 (door) or −70…88 (close-up). Yaw unbounded. Pointer capture; pointer cancel ends the drag.
- Fit: padding top 64 / sides 104 / bottom 56 (close-up 120 / 150 / 90), extra 60px reserved vertically; scale s = max(0.5, min((W − 2·side)/bw, (H − top − bottom − 60)/bh)) over all shape corners. Refit on view change, apart toggle, opening/closing/next joint, resize, undo/redo, tab switch; otherwise the scale is kept unless the scene no longer fits (sFit < fitS × 0.995) or could grow > 1.8× (prevents zoom jitter while typing). Centre: ox = W/2 − s·cx; oy = top + 30 + (H − top − bottom − 60)/2 − s·cy.

### 2.7 "Pull the parts apart" (whole door)
- Toggle (one-press, not undoable, refits). Stiles move outward along x by dx = max(2.5, tLen + 2.5)″ where tLen = stile width if through, else tenon length (applies whatever the joints are; 5.5″ for the pocket door). Panels move forward (z) by thickness + 2.5″. Rails stay.
- Rails grow their tenon bands as solid boxes sticking out of each end (each band of `tenonSpec`, length = band len, thickness = tenon_t or groove_w for stubs); loose tenons stick out the same way in loose-tenon colour [236,226,204]. Hardware moves with its part.
- Pocket door apart: 95 faces (run.cjs > 40).

### 2.8 Undo / redo
- One step = one successful commit: each typed number, each stepper click, each joint choice, Blind/Through, wood, sawn, cut-at, grain, strips, add/remove middle rail, refusal fix, haunch set/clear, hardware place/mirror/remove/distance, note save/remove. Not steps: views, orbit, apart, close-up open/mode/next, picking, hover, tab switch, "Save as a new style".
- History per piece (tab); past capped at 80; a new commit clears redo.
- Undo/redo: swaps the doc, clears pick, why, refusal, input, the what-changed strip; no row flash and no strip for the undo itself; no animation; refits. The close-up stays open if its rail still exists.

### 2.9 Doors shelf
- "Doors shelf" opens the shelf (closes the save popover and why). Close: "Close" button, click on the scrim, Escape.
- Header `h2` "Doors shelf"; lede "Drawn to the same scale, so you can see their real sizes side by side. Starting from one adds a new door to the Front hall job; the door you have open stays in its tab."
- Items, left to right: the 3 starters (Three-panel door, Shaker cabinet door, Slab door) then saved styles. Each: front-view picture at 2.7 px/in (panels drawn first; panel fill = species panel colour × 0.86, frame × 0.95; stroke #5E4628 0.9 non-scaling) standing on a 7px #8C6A43 ledge (pic area 236px tall, min 150 wide); name; size "42 × 80 × 1 3/4″, white oak" (`frac` without ″ on the first two, ″ after thickness, species lowercased); tag (violet 12px) "Your open door started from this" (item name = open door's `from`) or "Saved by you" (saved items); button "Start a new door from this". Picture `aria-label` "{name}, front view".
- Start: clones the item's doc, sets `name` and `from` to the item name, adds it as a new piece in the job (new tab, current), empty history, shelf closes, pick/close-up/why/refusal/input/strip/armed cleared; toast "Started a new door from {name} in the Front hall job. Your other doors are in the tabs at the top." The previous door keeps its doc and history in its tab.

### 2.10 "Save as a new style"
- Button toggles the popover (closes the shelf). Label "Name on the Doors shelf"; input (2px violet, autofocus) prefilled "{door name}, {width} × {height}" (e.g. "Pocket door, 42 × 80"); fine print "Saves this door as it is now: its numbers, joints and hardware. Doors already made from a style never change when the style does."; buttons "Save to the Doors shelf" (primary) and "Cancel".
- Enter or the primary button saves (trimmed name; empty → nothing happens, popover stays). Escape or Cancel closes.
- Save: appends {name, deep copy of the doc with that name} to the shelf; closes; toast "Saved “{name}” to the Doors shelf." Not an undo step; not persisted.

### 2.11 Tabs (pieces in the job)
- Click a tab → stores the open piece (doc, past, future), loads the other; clears pick, close-up, why, refusal, input, strip, armed; refits.

### 2.12 Hardware tray and placement
- **Drag**: pointer down on an item (button 0) captures the pointer and closes the close-up. Moving > 5px starts the drag: ghost "Place: {name}" follows; the face under the pointer (from `elementFromPoint` → `data-part/axis/sign`; hardware faces ignored) is highlighted fill `rgb(176,160,240)`; armed is cleared. Release over a face → place; elsewhere → nothing. Pointer cancel clears.
- **Click then click**: pointer up without moving toggles "armed" for that item. **Enter / Space** on an item also toggles armed (and closes the close-up). Armed: hint changes (§1.3), cursor crosshair; a click on a part face places it; a click on background does nothing; "Cancel" or Escape disarms. Arming one item disarms another.
- **Refused drops** (armed cleared):
  - on a panel: "Hardware goes on a stile, a rail or a slab door, not on a panel: the panel moves in its grooves."
  - on a copy: "{Middle rail 2} is a copy of {Middle rail}. Put the hardware on {Middle rail} instead."
- **Position** (unproject the pointer onto the face plane): in-face axes A = the part's longer axis on that face, B = the other. For each axis:
  - thickness axis (z) → `{from: 'mid', dist: 0}` ("centred in the thickness").
  - x: on a stile, snap to the stile's centre line (stile_w/2 from its outer edge) within 0.75″; then snap to the door's centre (W/2) within 0.75″; measured from the nearer side edge (`min` if v ≤ W − v, else `max`).
  - y: snap to 36″ within 1.5″; else on a rail, snap to the rail's centre line within 0.75″; always measured up from the bottom (`min`).
  - dist rounded to 1/16″, ≥ 0.
- Stored: `{id, t, part, axis, sign, A, B, along:{from,dist}, across:{from,dist}}`. One commit; the new hardware becomes picked.
- Examples (run.cjs / probes): cup at (2.2, 36.9) on the left stile front → along {min, 36} (y), across {min, 2.5} (x); bar at (20, 77.5) on top rail → along {min, 20} (x), across {min, 77.5} (rail centre); edge pull at x 40 on the right stile → across {max, 2.5}.
- Drawn as a box (or a 20-sided prism if round) of [along, across, proud] centred on the face plane + proud/2, metal colour [112,118,126].
- Card + "Put one on the other face too" + "Take it off the door": §4.6.

### 2.13 "What changed in the cut list" strip and row flash
- On every commit: old and new cut lists are compared row by row by key (`stiles`, `railTop`, `railBottom`, `mids`, `loose-top|bottom|mid`, `panels`, `slab`); qty, L, W, T compared after rounding to 1/64″.
- Wording (`describeChanges`), rows in new-list order, then removed rows:
  - new row: "{name}: added"; removed: "{old name}: gone".
  - changed: "{name}: " + parts joined by ", ": "{qty} now (was {old})", "{L} long (was {old})", "{W} wide (was {old})", "{T} thick (was {old})".
  - Examples: "Top rail: 33″ long (was 38″)"; "Top rail: 38 1/8″ long (was 38″)"; "Middle rails: 3 now (was 2)", "Panels: 4 now (was 3), 13 5/16″ wide (was 19 1/32″)"; width 36 → "Top rail: 32″ long (was 38″)", "Bottom rail: 32″ long (was 38″)", "Middle rails: 32″ long (was 38″)", "Panels: 26 7/8″ long (was 32 7/8″)"; removing the last middle rail → "Panel: 1 now (was 2), 65 1/16″ wide (was 30 9/16″)", "Middle rail: gone"; wood to cherry → "Panels: 19 5/32″ wide (was 19 1/32″)".
- Strip (sticky bottom of the side column, `role="status"`, dark #20252B): heading "What changed in the cut list" (#FFE7A3, 650), first 3 items, then "and {n} more". Shown only when the commit changed something; a commit with no cut-list change keeps the previous strip. Clears after 7000ms (unless a newer change replaced it), and on undo/redo/tab switch/new piece.
- Row flash: every changed row's cells animate background #FFE7A3 → transparent over 1.2s ease-out (classes alternate `flashA`/`flashB` per commit so repeated changes restart); flag cleared after 1300ms. Off under `prefers-reduced-motion`.
- Drawing animation: on a commit (same door kind, no reduced motion) the drawn numbers interpolate old → new over 320ms with ease-out cubic `1 − (1 − t)³`; `mid_rails` jumps. Cut list and labels show final values (labels in the drawing use interpolated geometry).

### 2.14 Escape order (app level; ignored while an input is editing — the input cancels itself)
1. why popover → close; 2. refusal → dismiss; 3. save popover → close; 4. shelf → close; 5. hardware armed → disarm; 6. note editor → close; 7. close-up → back to the whole door; else nothing (no preventDefault).

### 2.15 Commit and refusals
- Every change goes through `commitDoc`: run the rule check on the new doc; on failure show the refusal (with key, message, optional fix) and close any input; door unchanged; returns false. On success: replace doc, push history, clear refusal/input/why/note editor, keep the pick if it still exists, keep the close-up if its rail still exists, flash, strip, animate.
- Rule check `check(doc, nums)`, first failure wins, in this order:
  1. Each required number must be > 0 (frame: width, height, thick, stile_w, top_rail_w, bottom_rail_w, mid_rail_w, panel_t, groove_d, groove_w, tenon_len, tenon_t — even when unused; slab: width, height, thick): "{Label} has to be more than 0." (e.g. "Width has to be more than 0.", "Groove width has to be more than 0.")
  2. span = W − 2·stile_w ≤ 0: "The rails run between the left and right stiles. Two stiles {sw} wide take up all of a {W} door, leaving the top rail {span} long. Keep stile width under {W/2}, or make the door wider." (stile 22: "…Two stiles 22″ wide take up all of a 42″ door, leaving the top rail −2″ long. Keep stile width under 21″, or make the door wider.")
  3. Tenon/Double used, blind, tenon_len ≥ stile_w: "A {tl} tenon reaches the far edge of a {sw} stile. Keep it under {sw}, or make it a through tenon that shows on the stile’s outer edge." **Fix** "Make it a through tenon" → one commit setting `through: true` on the current door (the typed length is discarded; tenon_len unchanged).
  4. Loose used, tenon_len ≥ stile_w: "A loose tenon {tl} deep would come out the far side of a {sw} stile. Keep tenon length under {sw}." (no fix)
  5. A tenon kind used, tenon_t ≥ T: "A {tt} tenon is as thick as the {T} stock, so there is nothing left for the mortise walls. Keep tenon thickness under {T}."
  6. groove_w ≥ T: "A {gw} groove would split {T} stock in two. Keep groove width under {T}."
  7. With middle rails: count not a whole number ≥ 1: "Middle rails has to be a whole number, 1 or more. To have a single panel, remove the middle rail." **Fix** "Remove the middle rail" → `removeMid` (one commit `hasMid: false`, + toast "Removed the middle rail: the door has one panel now. Undo brings it back."). Then (room − c·mw)/(c + 1) ≤ 0 with room = H − top − bottom: "{c} middle rail{s} {mw} wide need {c·mw}, but there is only {room} between the top and bottom rails. Use fewer or narrower middle rails." (e.g. "1 middle rail 70″ wide need 70″, but there is only 65″ between the top and bottom rails. …")
     Without middle rails, room ≤ 0: "The top and bottom rails ({top} and {bottom}) take up all of a {H} door. Make them narrower or the door taller."
  8. Panel proud: back = T/2 − gw/2; panel_t > T − back: "Set on the groove’s back wall {back} in from the back, a {pt} panel would stand {back + pt − T} proud of the front face. Keep the panel {T − back} thick or less." (1 1/4 panel: "…5/8″ in from the back, a 1 1/4″ panel would stand 1/8″ proud of the front face. Keep the panel 1 1/8″ thick or less.") A panel thicker than the groove but not proud is allowed (rabbeted).
  9. groove_d ≥ stile_w: "A {gd} groove would cut through a {sw} stile. Keep groove depth under {sw}."
- Refusals not from the check: parse failures (§2.1), haunch (§3.5), hardware drops (§2.12).
- Refusal key → the column row with that key gets `.bad`. Keys: the typed number; `mid_rails` for add/remove mid; `tenon_len` for joint-kind changes to a tenon kind and Blind/Through; `haunch:{which}` for haunch.
- Fix button → runs the fix as a new commit (which clears the refusal). "OK" dismisses.

### 2.16 Shaped-later note (any picked part, not hardware, not in the close-up)
- Empty: link "Add a “shaped later” note, for an arch or curve the drawing can’t show".
- Editing: input (`aria-label` "Shaped later note", placeholder "Arched top rail, 1 1/2 in rise", autofocus) + "Save note" (primary). Enter saves; Escape closes.
- Save: trims; non-empty sets `notes[source part]` (copies write to their source: mid1 → mid0, panel1 → panel0, stileR stays stileR); empty deletes. One commit.
- Shown: half-black mark + "Shaped later: {text}" + links "Change", "Remove" (Remove = one commit deleting it).
- Also appears as a cut-list note "Shaped later: {text}" on the row (stiles row reads stileL's note only) and as a drawing badge.

### 2.17 Card choices (one commit each, no-op if already selected)
Wood (door card): "White oak" / "Cherry". Panel: Stock, Cut when, Grain, strips. Rail: joint kind. Close-up: joint kind, Blind/Through, haunch reset.

---

## 3. The joint close-up

### 3.1 Entry points (`openJoint(which)`, resets the close-up view to yaw −32, pitch 22; keeps the last Apart/Together/Cut mode, initially Apart; clears why/input/armed/refusal)
1. Magnifier on a joint-size row (Panel thickness, Groove depth, Groove width, Tenon length, Tenon thickness) → opens for `whichFor(key)`, no typing.
2. Clicking a joint-size chip in the column (or a violet joint-size token in a why popover / panel equation) when not in a close-up → opens it and types in the column.
3. Rail card: choosing a joint (same kind → just opens; different → commit, then open if the commit succeeded); "See this joint up close" button.
4. Pins at the picked rail's ends (either pin opens the same joint).
- `whichFor(key)`: the picked rail's position (top/bottom/mid) if a rail is picked; else for tenon_len/tenon_t the first of top, bottom, mid whose joint is a tenon kind; else "top".
- Only on frame doors with that rail. Leaves: "Whole door", card link "Back to the whole door", Escape, picking from the cut list, grabbing/arming hardware, switching tabs, starting a new door. Picking in the drawing is not possible inside the close-up.

### 3.2 Joint bar (replaces the stage bar; top 12px inset)
"Whole door" (`btn`) · segmented `aria-label="How the joint is shown"`: "Apart" / "Together" / "Cut in half" · segmented `aria-label="View"`: "Corner" / "Front" / "Side" / "Top" · spacer · "Next joint" (`btn`; `aria-label` = `title` = "Next: bottom rail" / "Next: middle rail" / "Next: top rail", or "Next joint" if there is only one rail).
- Card title = "{Top rail | Bottom rail | Middle rail} into the left stile".

### 3.3 Geometry (`jointScene`; inches; x across the door, y up, z front)
- Shows: the left stile, a short piece of the rail with its end, the corner of the panel(s), the loose tenon if any. Built as solids with real holes (groove up the stile's inside edge; a mortise/slot per band; rail grooves; rabbet).
- Stile y-range: from (bottom rail ? 0 : y0 − ext) to (top rail ? H : y1 + ext), ext = min(opening height g, max(1, min(2.5, rail width × 0.5))).
- Rail piece length Lr = min(span, max(1.5, min(3, 0.6 × max(stile_w, rail width)))); loose: Lr = min(span, max(Lr, tenon_len + 1)).
- **Apart**: stile slides left so it clears the tenon by 1″: sx = −(deep + 1) where deep = longest band (≥ groove depth); loose: sx = −(tenon_len + 1) and the rail moves right by tenon_len + 1, so the loose tenon (x sw − len … sw + len) floats with 1″ either side (pocket door loose top: tenon 2…8, stile inner face at 1, rail from 9). Pocket door top: sx = −4. Hidden mortises (bands longer than the groove depth, or loose: in the stile, plus the loose mortise in the rail) drawn as grey dashed box outlines (faces facing the camera).
- **Together**: sx = 0. The tenon cells (rail cells x < rail end, and loose tenon pieces) draw their visible-face edges as grey dashes (pocket door top: 7 dashed paths; bottom: 13; mid: 3).
- **Cut in half**: only the back half (z < T/2) is built; faces on z = T/2 are section faces: fill = base × 1.05, hatched (lines every 5.5px; panel 8px) at angle stile +45°, rail −45°, panel +45°, loose 0°, gap +45°, stroke base × 0.66, 0.8px. A rail and its own tenon are one solid (no line between them); a loose tenon is its own piece. Also cut faces: the stile's open ends (not at the door's top/bottom), the rail's far end, the panel's far end. No dashes in this mode.
- Panel: drawn at its driest. Bearing b = clamp(panel bearing, 0, groove depth). Grain across (`x`): panel reaches b into the rail groove, the full groove depth into the stile groove; grain up-down: the reverse. Panel x from sw − dX (+ rail shift) to the rail piece's end. Rabbeted panel (panel_t > groove_w): a groove-wide tongue (rabbet groove depth + 1/8″ wide) with the full thickness inboard; back face on the groove's back wall (z from T/2 − gw/2 to that + pt).
- **Short bearing** (b < 1/4″): the empty part of the across-grain groove is filled with an orange "gap" solid [238,128,74] with #B23A0B edges.
- Haunch and the stub between double tenons are as thick as the tenon; a stub-tenon joint is as thick as the groove.
- Close-up fit padding: top 120, sides 150, bottom 90.

### 3.4 Dimensions and steppers in the close-up (labels, in this order)
| label | kind | where | shown in Cut? |
|---|---|---|---|
| Tenon length (`tenon_len`) — through: white "Through tenon length" (why = stile width) | stepper "Tenon length, all rails" | along the first deep band's lower edge, below | yes |
| Tenon thickness (`tenon_t`) | stepper "Tenon thickness, all rails" | across the tenon at its end | no |
| Haunch width (`haunch:{which}`) — top/bottom rails with a haunch only | stepper "Haunch width" (white until yours) | up the haunch at x = stile_w − gd | yes |
| Groove depth (`groove_d`) | stepper "Groove depth" | top of the stile piece | yes |
| Stile width (`stile_w`) | plain violet chip, no stepper | top of the stile, one level out | yes |
| Groove width (`groove_w`) | stepper "Groove width" | across the groove at the top | no |
| Panel thickness (`panel_t`) | stepper "Panel thickness" | at the panel's far edge | no |
| Panel bearing | white (orange if short) chip, title "Panel in the groove at its driest" | in the across-grain groove | yes |
- Tenon length/thickness only when the joint has a deep band (Tenon/Double/Loose); stub and butt show none. Loose: no haunch label.
- Stepper widget (`.lstep`): white card r10 with name (11.5px 600 #3E4751) over `[−] [chip] [+]` (28px buttons). `aria-label`/`title`: "Make the {title lowercased} 1/16″ smaller" / "…bigger" (e.g. "Make the tenon length 1/16″ smaller", "Make the haunch width 1/16″ bigger"). Clicking the chip types it inline (input 96×36 replaces the stepper).
- Placement: labels are kept inside the stage (x within [w/2 + 6, W − w/2 − 6], y within [64 + h/2, H − 40 − h/2]) and off the joint and each other: search outward along the dimension's offset in 8px steps up to 200px, sliding sideways 0…120px in 20px steps (both sides), avoiding every shape's screen box and placed labels (3px padding). A label moved > 10px gets a 0.9px leader line in its colour. Size estimates: chip w = 22 + 8.8·len(whole) + (fraction ? 17 : 0) + 8 (+40 with "under"), h 30; stepper w = max(chip + 70, name length × 6.3 + 18), h 58; input 96×36.
- run.cjs pocket door top, Apart: steppers exactly {groove_d, groove_w, haunch:top, panel_t, tenon_len, tenon_t}; haunch white "1 1/8"; bearing white "11/32"; stile width chip without stepper; all labels inside the stage (y ≥ 56); no overlaps; 106 faces.

### 3.5 Haunch width
- Default (white): a quarter of the rail's usable width U = rail width − groove depth (top 5 → 1 1/8; bottom 10 → 2 3/8). Clamped in the layout to U − 1/8.
- Stepping or typing makes it yours (violet, stored per rail in `doc.haunch[top|bottom]`; plan: sets `haunch_len` on both of that rail's joints). Middle rails have no haunch.
- Rules (refusal, no fix, key `haunch:{which}`):
  - v < 1/8: "A haunch under 1/8″ won’t fill the groove. For no haunch, pick a stub tenon or a loose tenon."
  - U − v < room (room = 1/2″; double tenons 3 × 3/8 = 1 1/8″): "A {v} haunch leaves only {max(0, U − v)} for the {tenon | two tenons and the stub between them}. Keep the haunch {U − room} or less." (bottom, 9: "A 9″ haunch leaves only 1/2″ for the two tenons and the stub between them. Keep the haunch 8 3/8″ or less.")
- When yours (Tenon/Double, top/bottom): card link "Back to a quarter of the rail ({(rail width − gd)/4})" e.g. "Back to a quarter of the rail (1 1/8″)" → one commit deleting it. Fact suffix changes "(a quarter of the rail)" → "(yours)".
- run.cjs: + → 1 3/16 (1.1875) yours, reset → undefined, white.

### 3.6 Joint layout (bands up the rail end; shared with the cut list and story stick)
- lo = y0 + (not bottom ? gd : 0); hi = y1 − (not top ? gd : 0) (shoulder = groove depth on a grooved edge). U = hi − lo.
- Stub: one band [lo, hi], len = gd, groove-thick.
- Haunch hw = mid ? 0 : min(own or U/4, U − 1/8). Top: tenon region [lo, hi − hw], haunch [hi − hw, hi]; bottom: haunch [lo, lo + hw], region [lo + hw, hi]; mid: region [lo, hi].
- Tenon: haunch band (len gd) + one band (len L). Double: haunch band + region split in thirds: tenon (L), stub (len gd, `mid`), tenon (L). Loose: one band = the region, len tenon_len each way, no haunch piece. Butt: nothing.
- L = stile width if through, else tenon length.
- Pocket door: top [75.5, 78.875] tenon 3, haunch [78.875, 80]; bottom (from 0) haunch 0–2 3/8, tenon 2 3/8–4 3/4, stub 4 3/4–7 1/8, tenon 7 1/8–9 1/2, 1/2 shoulder; mid (25–30) one 4″ tenon 25.5–29.5.

### 3.7 Card in the close-up
- Title "{Rail} into the left stile"; link "Back to the whole door".
- Sub "{Species}, {T} stock. The right end is the same, mirrored." (middle rail: "… Every middle rail meets the stiles the same way.") e.g. "White oak, 1 3/4″ stock. The right end is the same, mirrored."
- Place "Step the sizes on the drawing 1/16″ at a time with − and +, or click a number to type it."
- `h3` "Both ends of the top rail" / "Both ends of the bottom rail" / "Every middle rail, both ends".
- Compact joint row (`segs wide`, `aria-label="Joint"`): "Tenon" / "Double" / "Stub" / "Loose" / "Butt"; `title` = the "adds" text (§4.3); pressed = current.
- Only when the joint is Tenon or Double: `h3` "Tenons on every rail" + segmented (`aria-label="How far the tenons go"`): "Blind" / "Through, showing on the edge". Through is one door-wide flag (`doc.through`), commit keyed `tenon_len`.
- Haunch reset link (§3.5).
- `h3` "What you see" + facts table (key 44% grey / value; `bad` rows orange 600 value).

### 3.8 "What you see" facts (in order; `w(band)` = band height; values via `inT`)
- Tenon / Double:
  - "Tenon" (Double: "Each tenon"): "{w} wide, {L} long, {tt} thick" → "3 3/8″ wide, 3″ long, 1/2″ thick".
  - "Into the stile": blind "{L} of the {sw} width, leaving {sw − L} behind it" → "3″ of the 5″ width, leaving 2″ behind it"; through "All the way through the {sw} stile; the end shows on its outer edge".
  - "Haunch" (if any): "{w} wide, {gd} long: it fills the groove to the end of the stile (a quarter of the rail)" / "(yours)".
  - "Between the tenons" (Double): "A stub {w} wide, {gd} long, fills the groove".
  - "End of the stile" (top/bottom only): "{far} of stile beyond the mortise, cut only {gd} deep for the haunch"; far = H − top of first tenon (top) or bottom of first tenon (bottom) → "1 1/8″ …".
- Stub: "Stub tenon": "{gd} long and {gw} thick: it fills the groove".
- Loose: "Loose tenon": "{w} wide, {2·tl − 1/16} long, {tt} thick, in {tl} mortises in the stile and the rail; 1/16″ short so it can’t bottom out"; then "End of the stile" (top/bottom): "{far} of stile beyond the mortise; the groove shows at the end unless you stop it or plug it".
- Butt: "Butt joint" (bad): "No tenon: it needs screws or dowels to hold" + (not mid) ", and the groove shows at the end of the stile".
- Tenon kinds also: "Cheeks beside the tenon": "{(T − tt)/2} each side"; if tt < T/4: "Tenon thickness" (bad) "Thin for {T} stock: about a third ({round(T/3 to 1/16)}) is usual" (1 3/4 → 9/16″); if a haunch/stub-between exists and tt ≠ gw: "Haunch and groove" (bad) "The haunch is {tt} thick in a {gw} groove, so its slot shows at the end of the stile".
- Always: "Walls beside the groove": "{(T − gw)/2} each side".
- "Panel in the groove": rabbeted "Rabbeted on the front to a {gw} tongue, {gd + 1/8} wide"; play > 0 "{(gw − pt)/2} of play each side" (1/4 panel: "1/8″ of play each side"); else "A snug fit, no play".
- Grain across: "Panel into the rail grooves": "{bearing} at its driest, pinned at mid-height" (+ "; it needs at least 1/4″" and bad when bearing < 1/4); "If it isn’t pinned": "It can drop and leave {settle or 'nothing'} in the top groove" (bad when settle < 1/4 — so bad for the default pocket door at 3/16); "Panel into the stile grooves": "The full {gd}".
- Grain up-down: "Panel into the stile grooves": "{bearing} at its driest" (+ short suffix/bad); "Panel into the rail grooves": "The full {gd}".

### 3.9 Bearing display
- bearing = gd − mv/2 (driest); settle (unpinned, grain across) = gd − mv. Short threshold: bearing < 1/4″ → label kind `short` (orange chip + orange dimension line #C2410C), orange gap solid, fact bad, cut-list warn, panel card warn. Pocket door: 11/32 (ok); groove 3/8 → 7/32 (short; run.cjs "no 'under' prefix").
- Grain across: dimension in the rail groove (offset +x, beside the panel's far edge). Grain up-down: in the stile groove, at the panel's end, one level out.

### 3.10 Next joint
Order: top → bottom → middle rail (if the door has middle rails) → wraps to top. Keeps mode and the close-up view; clears why/input. run.cjs: bottom shows Double pressed; middle has sub "Every middle rail…" and no haunch.

---

## 4. The card per state

### 4.1 Nothing picked (door)
- Title = door name ("Pocket door"); no link.
- Sub "{W} × {H} × {T}, {species lowercased}. Started from the {from} on the Doors shelf." → "42″ × 80″ × 1 3/4″, white oak. Started from the Three-panel door on the Doors shelf."
- Place "Click a part on the drawing, or a row below, to see its sizes and choices."
- `h3` "Wood" + segmented (`aria-label="Wood"`): "White oak" / "Cherry".

### 4.2 Any picked part (common)
- Title = part name ("Left stile", "Right stile", "Top rail", "Bottom rail", "Middle rail", "Middle rail 2", "Panel", "Panel 2", "Door"); link "Show the whole door" (unpick).
- Sub "{Species}, {T} thick" (panel: "{Species}, {pt} thick, {flat-sawn | quartersawn}") → "White oak, 1 3/4″ thick"; "White oak, 1/2″ thick, flat-sawn".
- Place: left stile "Runs the full height of the door on the left. The right stile mirrors it."; right stile "Mirrors the left stile. Change either one and both change."; top rail "Runs between the stiles, at the top of the door."; bottom rail "Runs between the stiles, at the bottom of the door."; middle rail "{n} middle rail{s}, spaced evenly between the bottom and top rails." + copy " This one is a copy: a change here changes all of them."; panel "Fills the space between the rails and sits in the grooves." + copy " This one is a copy: a change here changes every panel."; slab "One glued-up board the size of the whole door."
- Shaped-later note block (§2.16) last.

### 4.3 Rail
- `h3` "Both ends" (middle rail: "Both ends of every middle rail").
- Joint grid (2 columns, 52px buttons, `aria-pressed`), each: 44×30 icon + label + "adds" text:
  | key | label | adds |
  |---|---|---|
  | mt | Tenon | "Adds {tl} at each end" / through "Through: adds {sw} at each end" |
  | twin | Double tenons | same as Tenon |
  | stub | Stub tenon | "Adds {gd}, the groove depth" |
  | loose | Loose tenon | "Adds nothing; a separate tenon" |
  | butt | Butt joint | "Adds nothing; needs screws or dowels" |
  Icons (viewBox 64×40, fill #E9D2A6, stroke #20252B 1.3): rail block rect(24,7,38,26); tenon rect(8,14,16,12); double rects (8,10,16,7) + (8,23,16,7); stub rect(17,7,7,26); loose rect(8,14,30,12) fill #F6EEDB; butt dashed line M6 20h26 (dash 3 3).
- Middle rail only: `h3` "How many" + `−` (aria "One fewer middle rail") / violet count chip (aria "Middle rails, change"; click types the count in the column) / `+` (aria "One more middle rail").
- Button "See this joint up close".
- Choosing a joint: one commit (key `tenon_len` for tenon kinds) and then opens the close-up.

### 4.4 Panel
- `h3` "Stock" — segmented (`aria-label="How the panel stock is sawn"`): "Flat-sawn" / "Quartersawn".
- `h3` "Cut when the stock is" — (`aria-label="How damp the stock is when you cut the panels"`): "Dry" / "In between" / "Humid".
- `h3` "Grain runs" — (`aria-label="Which way the panel grain runs"`): "Across the door" (`x`) / "Up and down" (`y`).
- `h3` "Glued from" — `−` (aria "One fewer strip") {n} "strips" `+` (aria "One more strip").
- `h3` "Blank for each panel" — three equations, each with a grey name over a token row (tokens as in §2.5 but white tokens are inert here):
  - **"Across the grain"**: `[crossR follows "opening height"] + [2] × [gd yours "groove depth"]` then by cut-at: Dry `− [mv follows "movement"]`; In between `− [mv "movement"] ÷ [2 "cut in between"]`; Humid nothing; then `= [across result "blank"]`. Caption is "opening width" when grain runs up and down.
    - Pocket door dry: 18 11/32 + 2 × 1/2 − 5/16 = 19 1/32; in between = 19 3/16; humid = 19 11/32.
  - **"Along the grain"**: `[alongR follows "opening width"] + [2] × [gd yours "groove depth"] − [1/8″ const "1/16″ at each end"] = [along result "blank"]` → 32 + 1 − 1/8 = 32 7/8.
  - **"Movement"**: `[crossR follows "across the grain"] × [pct% "shrinkage"] ÷ [30] × [4% "swing"] = [mv result "rounded up to 1/16″"]` → 18 11/32 × 10.5% ÷ 30 × 4% = 5/16.
- Then `p` cut-at text: "Sized for stock {cut says}. At its widest it just fills both grooves." with cut says = "cut dry, as in a heated shop in winter" / "cut in between dry and humid" / "cut humid, as in a summer shop".
- Bearing line: OK (green #2F5B3A) "At its driest it still sits {bearing} into each groove." or warn (orange box) "At its driest it sits {bearing} into each groove; it needs at least 1/4″. Try quartersawn stock, a deeper groove or narrower panels." Grain across appends " Pin it at mid-height through each stile: unpinned, it could drop and leave {max(0, settle)} in the top groove." → "…11/32″ into each groove. Pin it at mid-height through each stile: unpinned, it could drop and leave 3/16″ in the top groove."
- Panel math (`panelInfo`): opening width ow = span; opening height oh = first opening; cross = grain across ? oh : ow; along = the other; pct = species tangential (flat) or radial (quarter) %; mvRaw = cross × pct/100 ÷ 30 × 4 (uses the unrounded cross); mv = round UP to 1/16; crossR, alongR = rounded to 1/32; across = crossR + 2gd − mv × f (f: dry 1, in between 0.5, humid 0); along = alongR + 2gd − 2 × 1/16; bearing = gd − mv/2; settle = gd − mv; rabbet if pt > gw, rabbet width gd + 1/8, tongue gw.
- Species: White oak tan 10.5 rad 5.6; Cherry tan 7.1 rad 3.7. SWING 4 (%). Quartersawn pocket door: mv 3/16, across 19 5/32, bearing 13/32, settle 5/16.

### 4.5 Stile
Common block only (no extra controls).

### 4.6 Hardware
- Title = hardware name; link "Show the whole door".
- Sub "On the {part name lowercased}, {front face | back face | left edge | right edge | top edge | bottom edge}" → "On the left stile, front face".
- Place: along then across, each "{d} up from the bottom of the door" / "{d} down from the top of the door" / "{d} from the left edge of the door" / "{d} from the right edge of the door" / "centred in the thickness", joined ", ", ending ".", first letter capitalised → "36″ up from the bottom of the door, 2 1/2″ from the left edge of the door."; bar on top rail → "20″ from the left edge of the door, 77 1/2″ up from the bottom of the door."
- `p` "Measured from the door’s edges, so it stays put when the door changes size. Click a violet number on the drawing to change one."
- Warning (orange box) when on a stile over a rail's band (checks the hardware footprint against every band of top, bottom and the first middle rail; takes the shallowest): depth = distance from the face to the band's near side. Depth 0: "The {rail lowercased}’s through tenon ends right here." Else "It sits over the {rail lowercased}’s {tenon | haunch}: keep its recess and screws under {depth} deep, or move it." → cup at (2.5, 7) on the left stile: "It sits over the bottom rail’s tenon: keep its recess and screws under 5/8″ deep, or move it."
- Buttons: "Put one on the other face too" (only on front/back faces and only if no same-type twin already sits on the opposite face of the same part at the same distances; adds a copy with the opposite sign; toast "Put a {name lowercased} on the {front|back} face too, in the same place.") and "Take it off the door" (danger; one commit, unpicks).

### 4.7 Slab door
- Number column: Size only. Door card as §4.1 (sub "15″ × 30″ × 3/4″, cherry. Started from the Slab door on the Doors shelf."). Picking the slab: title "Door", sub "Cherry, 3/4″ thick", place "One glued-up board the size of the whole door.", `h3` "Glued from" strips stepper, note block; drawing keeps the door's 3 labels.

---

## 5. "What you'll cut"

- `h2` "What you'll cut"; sub: frame "{Species}. Frame from {T} stock, panels {pt} thick." → "White oak. Frame from 1 3/4″ stock, panels 1/2″ thick."; slab "{Species}, {T} thick." → "Cherry, 3/4″ thick."
- Table columns: "Part" (43%), "No." (9%, right), "Length" (17%, right), "Width" (17%, right), "Thick" (14%, right). Size cells: bold 14.5px tabular, stacked fractions, **no ″ mark**. Part cell: name button (pick), then grey notes (12px), then optional orange bold warning.
- Row order and contents (pocket door values):
  | key | name | No. | L | W | T |
  |---|---|---|---|---|---|
  | stiles | Stiles | 2 | H (80) | stile_w (5) | T |
  | railTop | Top rail | 1 | span + 2·add (38) | top_rail_w (5) | T |
  | railBottom | Bottom rail | 1 | 38 | 10 | T |
  | mids | "Middle rails" (or "Middle rail" when 1) | count (2) | 38 | 5 | T |
  | loose-top / loose-bottom / loose-mid (only for loose rails, in top, bottom, mid order) | "Loose tenons for the top rail" / "…bottom rail" / "…middle rail" | 2 × rail qty | 2·tl − 1/16 (5 15/16) | band width (3 3/8) | tt |
  | panels | "Panels" (or "Panel") | openings (3) | along (32 7/8) | across (19 1/32) | pt |
  Slab: one row "Door", 1, H, W, T, note "Glued from {n} strips".
  add per end = tenon length (Tenon/Double; stile width if through), groove depth (stub), 0 (loose, butt).
- Notes:
  - Stiles: "Groove {gw} wide, {gd} deep on the inside edge"; if any Tenon/Double/Loose: "Mortises {tt} wide, {tl} deep; see the stile layout below" (through and any Tenon/Double: "Mortises {tt} wide, through; see the stile layout below"); "Shaped later: …" (left stile's note).
  - Each rail row: "{span} between shoulders" (exactly "32″ between shoulders"); end note; "Groove {gw} wide, {gd} deep along {the bottom edge (top rail) | the top edge (bottom rail) | both edges (middle)}"; shaped-later note.
  - End notes:
    - Tenon: "Tenon {w} wide, {L} long, {tt} thick; haunch {w} wide, {gd} long, at each end" → "Tenon 3 3/8″ wide, 3″ long, 1/2″ thick; haunch 1 1/8″ wide, 1/2″ long, at each end"; middle "Tenon 4″ wide, 3″ long, 1/2″ thick, at each end"; through "… 5″ long (through), …".
    - Double: "Two tenons each {w} wide, {L} long, {tt} thick; haunch {w} wide; {w} stub between, {gd} long, at each end" → "Two tenons each 2 3/8″ wide, 3″ long, 1/2″ thick; haunch 2 3/8″ wide; 2 3/8″ stub between, 1/2″ long, at each end".
    - Stub: "Stub tenon {gd} long and {gw} thick at each end".
    - Loose: "Mortise each end {tl} deep for a loose tenon {w} wide, {tt} thick".
    - Butt: "Square ends; a butt joint needs screws or dowels to hold".
  - Loose tenon rows: "Glued into mortises {tl} deep in the stile and the rail end"; "1/16″ shorter than the two mortises, so it can’t bottom out".
  - Panels: "Glued from {n} strips, grain along the length"; "Sized for stock {cut says}; allows {mv} for movement, {flat-sawn|quartersawn}"; rabbeted: "Rabbet the front edges to a {gw} tongue, {gd + 1/8} wide"; grain across: "Pin each panel at mid-height through each stile, so it stays centred and keeps {bearing} in every groove"; shaped-later note (Panel's). Warning when bearing < 1/4: "At its driest it sits {b} into each groove; it needs at least 1/4″. Try quartersawn stock, a deeper groove or narrower panels."
- Under the table: "About {bf to 1 decimal} board feet of {species lowercased}, before waste." bf = Σ qty·L·W·T / 144 over all rows (panels and loose tenons included) → "About 27.8 board feet of white oak, before waste."
- **Stile layout (story stick)** (frame only): `h3` "Stile layout (story stick)"; note "Inches up from the bottom of each stile. Mortises {tt} wide, {tl deep | through}, centred on the inside edge; the groove fills the rest." (no tenon kinds: just "Inches up from the bottom of each stile."). Table "Rail" (30%) / "Rail edges" (30%) / "Mortises" (40%); one row per rail (copies included), sorted bottom to top; edges "{y0} to {y1}"; mortises = bands deeper than the groove (or loose), "{a} to {b}" joined ", ", else "None"; numbers via `frac().s` with no ″.
  - Pocket door: Bottom rail | 0 to 10 | 2 3/8 to 4 3/4, 7 1/8 to 9 1/2 · Middle rail | 28 11/32 to 33 11/32 | 28 27/32 to 32 27/32 · Middle rail 2 | 51 21/32 to 56 21/32 | 52 5/32 to 56 5/32 · Top rail | 75 to 80 | 75 1/2 to 78 7/8.
- `h3` "Hardware": empty "Nothing on the door yet. Drag hardware from the bottom of the screen onto a face." Else table "Item" (52%) / "No." (10%, right) / "On" (38%): one row per hardware type in first-placed order; name button + note "From the drawing"; count; "On" = distinct "{Part name}" + (front/back faces: ", front" / ", back") joined "; " → "Left stile, front; Left stile, back". Row `.picked` when the picked hardware is that type.
- Fine print: "Panels allow for a 4% seasonal swing in the wood's moisture. Change it in Settings."

---

## 6. Numbers and formatting
- `frac(x)`: t = round(|x| × 32) (nearest 1/32, half up); whole = floor(t/32); remainder reduced (16ths, 8ths, …). Whole shown as "" when 0 and a fraction exists (1/2 → "1/2"), "0" when exactly 0. Negative prefix "−" (U+2212) ("−1/2", "−2"). String form "18 11/32". Examples: 2.999 → "3"; 1/64 → "1/32"; 3/64 → "1/16"; 0.0001 → "0"; 5.96875 → "5 31/32".
- `inT(x)` = `frac(x).s + "″"` — used in all prose (notes, refusals, facts, strip).
- Rendered chips/cells: whole number span, then (if fraction) a stacked fraction `.fr` (font .66em, numerator over a 1.3px rule, denominator), then "″" (`.u`, weight 500, opacity .85) — the cut list and story stick omit "″". Tabular numerals.
- Counts plain ("2"), percents "10.5%".
- Arithmetic is shown as token rows: grey operators "+", "−", "×", "÷", "(", ")", "="; each number a chip with a caption under it; the result chip comes first, then "=". The brief's "(80 − 5 − 10 − 2 × 5) ÷ 3" is shown one level deep: `[18 11/32″] = ( [80″ "door height"] − [5″ "top rail"] − [10″ "bottom rail"] − [10″ "2 middle rails"] ) ÷ [3 "panels"]`; the white 10″ drills to `[10″] = [2 "middle rails"] × [5″ "middle rail width"]` and the white 3 to `[3] = [2 "middle rails"] + [1]`.
- Rounding rule: each shown term is rounded as shown (opening to 1/32, movement up to 1/16) before adding, so displayed sums are exact.
- Units: inches only; "″" glyph; prose says "1/16″".
- Number comparisons for change detection: 1/64″.

---

## 7. Look

### 7.1 Type
- Instrument Sans (Google Fonts, `wdth 75..100`, `wght 400..700`), fallback `system-ui, -apple-system, 'Segoe UI', Arial, sans-serif`. Base 14px / 1.4, text #1D2228. Buttons inherit the font. Focus: 2px #5B3FD1 outline, offset 2.
- Sizes: brand 18/700 (stretch 80%); door tabs 14/500 (current 650); numbers `h2` 16/650; card `h2` 18/650; cut `h2` 16/650; shelf `h2` 19/650; group/section `h3` 12.5/600 grey; body 13–13.5; small captions 11–12; chips 15.5/600 (sm 13.5; stepper chip 15); cut cells 14.5/600.

### 7.2 Colours (where)
| colour | use |
|---|---|
| #E3E7EB | app background, stage, drawing background |
| #20252B | top bar; result chip; pressed segment; pressed joint button border; primary `.btn`; toast; what-changed strip; hover outline of a part; icon strokes; badge dark half |
| #F3F4F6 / #AFB7C0 / #D5DAE0 | top bar text / muted top text (job, saved) / tab text |
| #2A3037, #343B43, #3B434C, #4A535D | top buttons bg, hover/tab-on bg, button border, tab-on border |
| #F7F8F9 | numbers column, side column, tray, shelf backgrounds |
| #FFFFFF | card, chips (follows), buttons, popovers |
| #CDD3D9 | column borders, card bottom border |
| #DDE2E6 | group rule, table row rule |
| #AEB7C0 | table header rule |
| #EEF0F2 | segment hover, close-button bg, card segmented bg, facts rules |
| #C3CAD1 | ring on segments, popovers, joint/hardware buttons, magnifier |
| #B9C1C9 | stepper/`btn` borders (#D3D9DF small steppers) |
| #9AA4AE | follows-chip ring, note input border |
| #1D2228 | text, hover borders |
| #56606B | muted text; hidden dashed lines |
| #4D5661 | stage hint, tray hint |
| #3E4751 | board-feet line, stepper names |
| **#5B3FD1 violet** | your numbers (chip bg), links, focus, inputs, magnifier icon, pins, armed tray ring, drag ghost, stepper hot ring, yours dimension lines, picked part outline |
| #4A2FBF / #4128A8 | violet chip & pin hover / link hover |
| #6A50DA | lit (hot) part outline |
| #ECE8FB | hovered number row, picked cut row |
| #F3F0FD | hovered cut row |
| **#C2410C orange-red** | refusal ring, bad-row ring, short chip ring, short dimension line |
| #B23A0B | "Not changed.", warnings text, danger button text, bad fact values, short chip text, gap edges |
| #FBE9E1 | bad row bg, warning box bg |
| #E2B7A4 | danger button border |
| #2F5B3A | OK (bearing fine) text |
| **#FFE7A3** | row flash; strip heading |
| #F4F5F6 | pressed joint button bg |
| #E9D2A6 / #F6EEDB | joint icon wood / loose tenon |
| #7A818A | hardware icon fill |
| #8C6A43 / #5E4628 | shelf ledge / shelf picture strokes |
| rgba(24,28,33,.5) | shelf scrim |
| rgb(176,160,240) | hardware drop-target face |
- Shadows: why `0 0 0 1px #C3CAD1, 0 14px 34px rgba(29,34,40,.18)`; refusal `0 0 0 2px #C2410C, 0 12px 30px rgba(29,34,40,.16)`; save popover `0 0 0 1px #C3CAD1, 0 16px 36px rgba(29,34,40,.2)`; stepper card `0 0 0 1px #C3CAD1, 0 3px 8px rgba(29,34,40,.14)`; pin `0 0 0 3px #FFF, 0 4px 12px rgba(29,34,40,.28)`.
- Radii: chips 7 (sm 6), buttons 8, top buttons 8, steppers 7, segments 9 (inner 7), card segments 8 (inner 6), joint buttons 9, hardware items 10, why 12, refusal 10, save 12, shelf 14, toast 10, stepper card 10.
- Heights: top buttons 36; `btn` 34; view segments 32; card segments 30; chips 32 (sm 26/28); steppers 32 (xs 28); magnifier 30; pin 34; hardware item 62; joint button ≥ 52.
- Spacing: numbers column pad 18/16/28; card pad 16/18/18; cut pad 16/18/22; table cells 8/5; tray gap 16 pad 0 16; stage overlays inset 12.

### 7.3 Drawing style
- Wood RGB: White oak frame [238,214,170], panel [229,201,152]; Cherry frame [221,162,122], panel [211,149,108]. Loose tenon [236,226,204]. Metal [112,118,126]. Pick lilac [204,192,247]. Gap orange [238,128,74].
- Face shading: lum = 0.73 + 0.29 × max(0, n · L), L = normalize(−0.45, 0.8, 0.55); fill = rgb × lum (clamped). Back faces culled.
- Whole door outlines: normal shade(base, 0.48) 0.8px; hovered #20252B 1.5px; lit #6A50DA 1.4px (fill mixed 55% toward lilac); picked violet 1.7px (fill lilac). Joins round.
- Grooves as darker decals (base × lum × 0.62, no stroke) on the stile inside edges and rail grooved edges. Panel/slab strip glue lines on front/back faces (base × 0.62, 0.9px): panels along the grain (horizontal when grain across), slab vertical.
- Close-up: faces fill = stroke = shaded (0.7px), real edges only (where the surface turns) in base × 0.42 at 1.1px (gap: #B23A0B); cut faces + hatching (§3.3).
- Hidden edges: #56606B, 1.4px, dash "5 4", never violet.
- Dimension lines: colour by kind (yours violet #5B3FD1, follows #3B434C, short #C2410C), 1.2px, round caps; extension lines from 4px off the part to offset + 6; dimension line at 22px (+32 per level); 45° slash ticks (5px half-length along (t + o)); short dimensions (< 34px) put "outside" labels 22px beyond the end with a 10px stub; label leader lines 0.9px.
- Painter's order: topological sort of overlapping screen boxes by a separating axis, falling back to depth along v.

---

## 8. The data model the mockup assumes

### 8.1 Door doc (per piece)
```
{ id?, name, from, kind: 'frame'|'slab', species: 'oak'|'cherry', hasMid, grain: 'x'|'y', strips (1..12),
  sawn: 'flat'|'quarter', cutAt: 'dry'|'mid'|'humid', through: bool,
  nums: { width, height, thick, stile_w, top_rail_w, bottom_rail_w, mid_rail_w, mid_rails, panel_t, groove_d, groove_w, tenon_len, tenon_t },
  joints: { top, bottom, mid: 'mt'|'twin'|'stub'|'loose'|'butt' },
  haunch: { top?: in, bottom?: in },
  notes: { [partId]: text },
  hardware: [ { id, t, part, axis 0|1|2, sign ±1, A, B, along:{from:'min'|'max'|'mid', dist}, across:{…} } ] }
```
Starters: Three-panel door (above); Shaker cabinet door (cherry, 15 × 30 × 3/4, stiles/top 2 1/4, bottom 2 3/4, no middle rail (`mid_rails` 1 stored), panel 1/4, groove 3/8 deep × 1/4 wide, tenon 1 1/4 × 1/4, all stub, grain up-down, 2 strips); Slab door (cherry, 15 × 30 × 3/4, 3 strips).
Derived parts (`evaluate`): `stileL`, `stileR`, `railTop`, `railBottom`, `mid0..` ("Middle rail", "Middle rail 2"… copies of mid0), `panel0..` ("Panel", "Panel 2"… copies of panel0), `slab` ("Door"); each with a box. Openings evenly spaced: g = (H − top − bottom − c·mw)/(c + 1).

### 8.2 Screen state
```
{ doc, past[], future[], pieces[{id, doc, past, future}], cur,
  picked: {part}|{hw}|null, hoverNum, hoverPart, hoverRow,
  editing: {key | 'haunch:top' | {hw, which}, src: 'col'|'draw', lid}|null, editDraft,
  why: {x, y, stack[]}|null, refusal: {key, msg, fix: 'through'|'removeMid'|null, fixLabel}|null,
  yaw 30, pitch 14, apart, stageW, stageH,
  joint: {which}|null, jmode 'apart'|'together'|'cut', jyaw −32, jpitch 22,
  shelfOpen, saving, saveDraft, saved[], toast, armed, ghost, dropFace, dragging,
  flash: {keys, n}, changed: {n, items[]}, noteEdit, noteDraft }
```
Plus instance fields: fit scale + refit flag, animation, counters, drag/hwDrag, projection, part boxes.

### 8.3 Engine vs screen
- **From the engine (part A)**: named numbers with label/group and values (`set_number` to change); door kind/species/sawn/grain/strips/cut-at; joints per rail incl. through, loose, double (`twin`), haunch length; boards and their sizes (`evaluateRules`); openings; joint layout bands (`jointLayout`: haunch, tenon widths, mortise positions → story stick, close-up, end notes); refusals (`ruleErrors` codes + messages); explain trees for white sizes (`explain`); panel fit (movement, blank, bearing, bearingUnpinned, rabbet, shallow warning); cut list rows with notes (incl. "between shoulders", pin note, loose tenon rows); hardware with u/v from the piece box, over-tenon warning, panel refusal; shaped-later note (`shape_note`); undo/redo; shelf/library and new piece in the job.
- **Screen only (Part B)**: view/orbit/fit, apart, pick, hover, editing drafts, why stack, refusal display + mapping codes to fix buttons and their op batches, close-up mode/view/next, label placement, steppers, flash, what-changed diff (`describeChanges`), toasts, shelf/save dialogs, armed/ghost/drop target, snapping, joint facts wording (plan decision 5 says facts are derived on screen from `jointLayout`), Escape order, tabs UI.

---

## 9. run.cjs checks (234; exact expectations)

Setup: logic extracted from `<script type="text/x-dc">`, run in Node with stub `DCLogic`/`setState`, `performance.now`, no-op rAF, collected `setTimeout`s (never run). `near` tolerance 1e-3 unless given.

### 9.1 Golden numbers — pocket door / starters (21)
1. Stiles L 80, W 5.
2. Top rail L 38.
3. Bottom rail L 38, W 10.
4. Middle rails qty 2, L 38.
5. Panels qty 3.
6. First opening height = 55/3 (±1e-4) ("18.333").
7. openings[0][0] = 10, openings[2][1] = 75.
8. Panel mv = 5/16; crossR = 18 11/32.
9. Panel blank L 32.875 (32 7/8), W 19 1/32 (18 11/32 + 1 − 5/16).
10. bearing 11/32; settle 3/16.
11. No panel warn at 1/2″ groove.
12. Panel notes include /Pin each panel at mid-height/ and /cut dry/.
13. Top rail notes include exactly "32″ between shoulders".
14. mid1 centre y = 54.1667 (±1e-3).
15. cutAt humid → panel W 19 11/32.
16. cutAt mid → panel W 19 3/16.
17. width 36 → top rail L 32; span 26.
18. mid_rails 3 → 4 openings, each 12.5 tall.
19. Shaker top rail L 11.25.
20. Shaker panel W 11.125 (11 1/8), L 25.625 (25 5/8).
21. Shaker bearing 5/16.

### 9.2 Joint layout (5)
22. top, mt, rail 75–80: 2 bands; [0] haunch 78.875–80; [1] 75.5–78.875, len 3.
23. bottom, twin, 0–10: sorted [y0, y1, len] = [0, 2.375, 0.5], [2.375, 4.75, 3], [4.75, 7.125, 0.5], [7.125, 9.5, 3].
24. mid, mt, 25–30: 1 band 25.5–29.5.
25. haunch {top: 1.25} → band[0].y0 = 78.75.
26. top, loose: 1 band, loose, 75.5–78.875.

### 9.3 Refusals and rules (18)
27. stile_w 22 → message matches /stiles/.
28–30. mid_rails 0, −1, 1.5 → message /single panel/, fix "removeMid".
31. tenon_len 5 (blind, stile 5) → fix "through".
32. through + tenon_len 3 → valid; top rail L 42; notes /through/.
33. panel_t 0.75 → valid.
34. panel_t 0.75 → rabbet true, rabW 0.625, panelZ [0.625, 1.375].
35. Panel note /Rabbet the front edges to a 1\/2″ tongue, 5\/8″ wide/.
36. panel_t 1.25 → /proud/.
37. tenon_t 1.75 → /as thick as/.
38. groove_d 0.375, flat-sawn → warn contains "7/32″" and no decimal.
39. …quartersawn → no warn.
40. top loose → top rail L 32; row loose-top qty 2, L 5.9375, W 3.375.
41. top butt → top rail notes /screws or dowels/.
42. parseIn "41 1/2" = 41.5, "41-1/2" = 41.5, "3/8" = 0.375, `1.75"` = 1.75.
43. frac(18 + 1/3).s = "18 11/32"; frac(0.375).s = "3/8"; frac(1.75).s = "1 3/4".
44. Stile layout: 4 rows; [0] "Bottom rail" with 2 mortises, first starts 2.375; [3] first mortise ends 78.875.

### 9.4 Component, whole door (44)
45. Default: faces > 20 (34), labels = 3.
46. rows 5, number groups 4, layout rows 4.
47. 1 tab, current; savedText /Saved in the Front hall job/.
48. Card isDoor; woods 2.
49. pick railTop: isRail, full, labels 5, dashes > 0 (12).
50. 5 joints; one labelled "Double tenons"; one key "loose"; butt add /screws or dowels/.
51. A follows label "38".
52. Click it → why open, ≥ 5 tokens (title "Top rail length").
53. Escape closes the why.
54. Click the follows token → can go back; title "Between the stiles".
55. Pick stub on the card → top rail row L "33".
56. Strip has "Top rail: 33″ long (was 38″)".
57. Type "22" for stile_w → refusal; stile_w still 5.
58. Type "36" for width → width 36; mids row L "32".
59. midDec twice → no refusal; hasMid false; panels qty 1; toast /Removed the middle rail/.
60. Undo → hasMid true, mid_rails 1.
61. Type "0" for mid_rails → refusal with fix.
62. Fix → hasMid false.
63. (after undo) pick panel0 → isPanel, 3 equations.
64. Across-grain numbers: 5 values, n0 + n1·n2 − n3 = n4 (±1e-9): "30 2 1/2 7/16 30 9/16".
65. setQuarter → sawn "quarter".
66. setHumid → cutAt "humid"; no "−" operator in the across equation; cutAtText /cut humid/.
67. setUpDown → grain "y".
68. stripsInc → strips 5 (doc and view).
69. 4 × undo → grain "x", cutAt "dry", sawn "flat".
70. placeHw cup on stileL front at (2.2, 36.9) → along {min, 36}, across {min, 2.5}.
71. Hardware card: isHw, labels 2, hwRows 1, place /2 1\/2″ from the left edge of the door/ and /36″ up from the bottom/i.
72. canMirror.
73. mirrorHw → 2 hardware, [1].sign −1, canMirror false.
74. cup at (2.5, 7) → warn /bottom rail’s tenon: keep its recess and screws under 5\/8″/.
75. cup on panel0 → refusal.
76. toggleApart → faces > 40 (95).
77. Enter on tray item 1 → armed "cup".
78. Escape → disarmed.
79. openShelf → 3 items; item 0 > 5 rects.
80. Use item 2 (slab) → kind slab, rows 1, groups 1, tabs 2, tab 1 current.
81. Tab 0 → frame, 3 hardware, width 36.
82. (tab 1) startSave + save → saved 1, shelf 4.
83–86. viewFront, viewSide, viewTop, viewCorner → faces > 0 (slab: 2, 1, 3, 4).
87. Use shaker → a Joints note row (stub note).
88. Shaker pick railTop → a yours label "3/8".

### 9.5 Close-up geometry (103)
89–182. For each variant, `check` passes ("is a valid door"), and for each existing rail (top, bottom, mid) × mode (apart, together, cut): 0 overlapping blocks, pieces include stile, rail and panel, > 20 faces, and in cut mode every block has mx.z ≤ T/2. Variants: three; three, 3/8 groove; three, stub (all); three, butt top/bottom + twin mid + 1/4 panel; three, loose (all); three, through; three, 3/4 rabbeted panel; three, 5/8 tenon in a 1/2 groove + haunch top 1.5; shaker; shaker, 1/4 groove (shaker has no mid). (Printed counts, not asserted, e.g. three top apart 15 blocks/108 faces, cut 11/78.)
183. Pocket door top, apart: meta.sx = −4.
184. Stile outer edge (x− faces) edges total length = 2·(sy1 − sy0) + 2T (= 18.5): outline only, no seams.
185. Top, cut: rail cut-face edges exist; none at x = stile_w spanning within 75.5–78.875 (no line between the rail and its tenon).
186. Through, together: a rail block tagged "tenon" with mn.x = 0; stile has outer faces.
187. Loose top, apart: 1 loose block x 2…8; sIn 1; rx0 9; 2 mortise boxes.
188. hatchPath on a 40×40 square at π/4, gap 6 → ≥ 8 "M".
189. Facts top: /3 3\/8″ wide, 3″ long, 1\/2″ thick/; "Haunch" /1 1\/8″ wide/; "End of the stile" /1 1\/8″/; "If it isn’t pinned" bad.
190. tenon_t 3/8: "Tenon thickness" bad and "Haunch and groove" bad.
191. describeChanges 38 → 38.125: "Top rail: 38 1/8″ long (was 38″)".

### 9.6 Close-up in the component (43)
192. Starts on the whole door: not in joint, pins 0.
193. tenon_len and groove_d rows canLook; width not; group 4 label /every rail/.
194. Edit tenon_len row → in joint "top"; editing tenon_len from "col".
195. After cancel: faces > 40 (106); jyaw −32.
196. Steppers exactly groove_d, groove_w, haunch:top, panel_t, tenon_len, tenon_t.
197. Every stepper has a name > 4 chars; tenon_len name "Tenon length, all rails".
198. haunch:top is follows, "1 1/8".
199. stile_w label: chip, no stepper.
200. A follows label "11/32" (bearing).
201. Every label inside the stage (x ≥ 0, ≤ stageW; y − h/2 ≥ 56; y + h/2 ≤ stageH).
202. No two labels overlap.
203. Card: facts, compact, not full, pressed "mt", showDepth, isBlind.
204. Hover tenon_len row → its stepper hot.
205. Hover groove_w stepper → groove_w row hot.
206. + on tenon_len → 3.0625; still in joint; top rail "38 1/8"; strip shown.
207. − → 3.
208. + on haunch → 1.1875; label yours; canResetHaunch.
209. resetHaunch → haunch.top undefined; label follows.
210. groove_d − twice → 0.375; a short label "7/32" without "under"; a bad fact.
211. (groove back up) panel_t + → no refusal; 0.5625; a fact /Rabbeted on the front/.
212. (undo) type "5" for tenon_len → refusal with fix label /through/.
213. Fix → through, no refusal, top rail "42", card isThrough.
214. Through: no tenon_len label; a follows label "5"; column has tenon_t row, no tenon_len row.
215. setBlind → not through; top rail "38".
216. Together → jIsTogether; dashes > 0 (7).
217. Cut → no groove_w / panel_t / tenon_t labels; tenon_len stays.
218. viewFront → isFront; jpitch 0; door pitch 14.
219. Apart + Corner → dashes > 0.
220. Next → "bottom"; pressed joint label /double/i.
221. Next → "mid"; sub /every middle rail/i; no haunch label.
222. Next → wraps to "top".
223. Click groove_w row chip in the joint → editing groove_w; still in joint.
224. Pick stub in the joint → still in joint; top "stub"; no tenon_len label.
225. Pick loose → top "loose"; tenon_len label; row "loose-top".
226. Undo × 2, Escape → whole door, 3 labels.
227. Pick railBottom → pins 2; canJoint.
228. pins[1].open → joint "bottom".
229. Pick row "panels" → leaves the joint; isPanel.
230. groove_d magnifier → in joint, not editing.
231. (close; pick railTop) choose "twin" → in joint "top"; joints.top "twin".
232. Pointer down on tray item 0 → leaves the joint.
233. Shelf → shaker; groove_d magnifier → in joint; a follows/short label; grain not across (bearing 5/16 on the stile side).
234. Shelf → slab → not in joint; joint null; 3 tabs.

---

## 10. Gaps (what the real build must decide)

1. **The mockup is its own engine.** `evaluate`, `tenonSpec`, `panelInfo`, `check`, `cutRows`, `stileLayout`, `hwOverJoint`, the why trees and `jointScene` are all computed in the page. The app must read these from part A (`evaluateRules` + `explain`, `jointLayout`, `ruleErrors`, panel fit, cut list, hardware u/v); the golden numbers in §9 are the contract. Why trees are hand-built per label here (`spanWhy`, `railWhy`, `openHWhy`, `haunchWhy`, bearing/movement); `explain` must give the same titles, captions and term order, or the screen must map them.
2. **Fixes discard the typed value.** "Make it a through tenon" only sets `through: true` (tenon length stays at its old value); "Remove the middle rail" just drops the rail. The plan's remove-rail fix is a 4-op batch (Task 10). Decide whether a fix should also apply the typed value.
3. **Plan vs mockup wording/placement:** plan's top bar "Your copy of Three-panel door from the Doors shelf" is only in the door card sub ("Started from the Three-panel door on the Doors shelf."); plan's "Put one on the back too" is "Put one on the other face too" (toast names the face); plan's "Blind or Through" is "Blind" / "Through, showing on the edge"; plan's hardware snaps list only stile centre and 36″, the mockup also snaps x to the door's centre (±0.75″) and y to a rail's centre line (±0.75″); 36″ uses ±1.5″.
4. **Heights always from the bottom.** Placement never produces "down from the top of the door" though the card can word it; no UI to re-anchor a distance to the other edge.
5. **Over-tenon warning misses copies.** `hwOverJoint` uses `railOf`, which returns only the first middle rail; hardware over Middle rail 2's tenon gets no warning (probe: null). Only stiles are checked; nothing checks grooves or falling off the part when a distance is typed.
6. **"End of the stile" is wrong for double tenons on the top rail** (uses the lowest tenon: 3 3/8″ instead of 1 1/8″). Bottom rail is right.
7. **Tray notes are not rules.** "Top edge", "Leading edge" are labels; any item can go on any stile/rail/slab face. Sizes are hard-coded; real hardware needs a catalogue.
8. **Copies refuse hardware** rather than redirecting to the source part.
9. **Unpinned wording differs**: card says "…leave 0″ in the top groove" when settle ≤ 0, facts say "nothing".
10. **Copy oddities to keep or fix**: "1 middle rail 70″ wide need 70″" (singular "need"); parse errors begin "Tenon reads inches…" (Tenon = the app).
11. **Clicking a violet token in a why popover or the panel equation** edits with source "col", which for joint sizes opens the close-up and replaces the panel card — likely surprising.
12. **Movement uses the unrounded across-grain size** (`mvRaw` from `cross`, display shows `crossR`); harmless at 1/16 rounding-up but the engine must match.
13. **Stepping snaps to the 1/16 grid** with half-up rounding (3 1/32 + → 3 1/8).
14. **Undo shows no change** (no flash, no strip) and keeps the close-up open; decide if undo should name what it undid.
15. **Saved styles, tabs and "Saved in the Front hall job" are fake**: in-memory, job name hard-coded, no persistence, error state, rename, close tab or delete style. "Change it in Settings." has no link; the 4% swing is a constant. Species list is 2.
16. **Rendering**: a hand-written orthographic SVG painter with estimated label widths (8.8px per digit). The app needs a renderer that keeps pickable faces (`part`, `axis`, `sign`), grey dashed hidden edges, section hatching and the label-avoidance rule; label sizes should be measured.
17. **Number column visibility rules** (tenon rows only when a rail uses a tenon kind; through note only when no loose rail) and the hover → parts map (§2.3) are screen logic with no engine source; middle-rail copies share joint and width.
18. **Required-positive check covers unused numbers** (e.g. tenon length on an all-butt door, middle rail width with no middle rail).
19. **Strips 1…12** silently clamp; no refusal copy.
20. **No handler / not built**: Settings; shelf item delete/rename; keyboard orbit or zoom; keyboard placement of hardware on a face (Enter arms, but placing needs a pointer); dragging hardware once placed; editing the hardware type; a right-end close-up; species beyond oak/cherry; touch-specific gestures beyond pointer events.
21. **Unused bits** in the source: `nearT`, `.tb.primary`, `.pname`, `.pfrom`, `dashColor`.
22. **Plan entry "Pull the parts apart" distances** are mockup choices (stiles out by tenon reach + 2.5″, panels forward by T + 2.5″), not engine values.
