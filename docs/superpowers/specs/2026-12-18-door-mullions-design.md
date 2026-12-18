# Mullions across the whole door (2026-12-18)

## Why

After using build 2a, Brian said: "mullion added for single pane on a door doesn't make any sense, you add mullions for the entire door. I couldnt add a mullion that made sense to me." Until now the only way to add a mullion was "Divide this panel → Add a mullion" on one panel's card. A door-wide mullion (layout A) only came out if you added it before any middle rails.

## What it does

- "Your numbers" has a **Mullions** row under **Middle rails**, with the same controls: − count + and a typed count. It reads "None" with "Add one" when there are none. When the panels differ it reads "Varies", and a note says they aren't the same in every panel and to change them on a mullion's card.
- On a door with middle rails, the rails run through. Every panel between them gets the same mullions, evenly spaced, so they line up across the door. All the rows share one mullion width. This is option B, which Brian accepted ("your solution was fine").
- On a door with no middle rails, the mullions run from the top rail to the bottom rail (layout A).
- One press is one batch and one undo step.
- Middle rails keep the door's mullions:
  - a new panel gets the mullions the others have;
  - taking every middle rail away leaves the mullions running full height;
  - a middle rail added to a door whose mullions run full height runs through them, with the mullions above and below. This only happens while each side is one panel, because those panels are made again.
- Dividing a single panel stays on the panel's card, for the odd door that needs it.
- Face frames are unchanged: their openings aren't a door's panels.

## Approaches

- **A. Full-height mullions, rails between them.** It's the less usual look for a door with middle rails, and it would break the door's existing middle rails into pieces.
- **B. Rails run through, a mullion in each panel, lined up (chosen).** This is how the starter four-panel and six-panel doors are already built. It's also what the existing "Do the same in the other panels" produces.
- **Placement.** I described the control as going on the door's own card. I put it in "Your numbers" right under Middle rails instead, because that's where the door's other count already is, it's there whatever is picked, and it uses the same − count + control. It's easy to move if Brian wants it on the card.

## Where

- `web/src/designer/model/doorOps.ts`:
  - `doorMullionCount` and `doorMullionsOps`;
  - `midRailsOps` keeps the mullions;
  - `midRailsCanStart` decides when "Add one" is offered.
  - The edits are core's layout edits, run one after another and sent as one batch (`chain`).
- Core `arrange.ts`: `sameInSections` makes a split again in a given list of panels. `sameInSiblings` now uses it. It's needed because the six-panel door's frieze rail is its own split, so its panels aren't siblings of the lower ones.
- `NumbersColumn.tsx` holds the row. `affected.ts` lights the parts it changes when you hover.

## Not in scope

- Routing (raised panels, edge profiles, cope and stick) waits for the shapes project.
- The connector has no door-wide mullions tool yet. Claude can still do the same through `split_section` and `same_split_in_other_panels`.
