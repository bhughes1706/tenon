import type { Op, Model, Board } from '@tenon/core'
import { applyOps } from '@tenon/core'

// The inverter moved into the engine (core's invert.ts) so core's tests can round-trip edits; the
// screen still imports it from here.
export { invertOps } from '@tenon/core'

// The viewport applies ops optimistically so edits feel instant; the server stays
// authoritative — every dispatch posts the same ops and the store reconciles on
// the returned rev (§3.3, §4). Both sides run the same applier, core's `applyOps`
// (packages/core/src/apply.ts), so optimistic state cannot drift from the server's.
//
// The UI supplies explicit ids on every add (via core's id generators) so an
// optimistic id never disagrees with the server's, which also makes undo/redo
// deterministic — no temp-id reconciliation.

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

// Apply a validated op batch optimistically, returning a new model with rev bumped.
export function applyOpsLocal(model: Model, ops: Op[]): Model {
  return applyOps(model, ops).model
}

// The ops the designer's Duplicate sends for the selected boards: add_board with explicit ids
// (`makeId`), not the duplicate_board op, so the copy can be undone. Each copy lands `offset`
// from its source, named "<name> copy", unlocked. A copy of a placed board is free: it keeps the
// sizes and place its source has now (the model is evaluated) but not its placement, the links
// on it or its copy mark, or by the same rules it would land right back on its source (core's
// duplicate_board does the same). A copy the rules made (a repeat's, a fill's) is not
// duplicated: its size and place are its source's to give. When that leaves nothing, `message`
// says why, for the screen's toast.
export function duplicateOps(
  model: Model,
  selection: string[],
  makeId: () => string,
  offset: [number, number, number] = [2, 0, 2],
): { ops: Op[]; newIds: string[]; message: string | null } {
  const ops: Op[] = []
  const newIds: string[] = []
  const skipped: Board[] = []
  for (const id of selection) {
    const src = model.boards.find((b) => b.id === id)
    if (!src) continue
    if (src.generated) {
      skipped.push(src)
      continue
    }
    const newId = makeId()
    newIds.push(newId)
    const [x, y, z] = src.transform.pos
    const board: Board = {
      ...clone(src),
      id: newId,
      name: `${src.name} copy`,
      locked: false,
      transform: { pos: [x + offset[0], y + offset[1], z + offset[2]], rot: [...src.transform.rot] },
      ...(src.place ? { place: null, links: {} } : {}),
      generated: null,
    }
    ops.push({ op: 'add_board', board })
  }
  return { ops, newIds, message: ops.length === 0 && skipped.length > 0 ? copiesMessage(model, skipped) : null }
}

// "Middle rail 2 is copy 1 of Middle rail, made by the rules; duplicate Middle rail instead."
function copiesMessage(model: Model, copies: Board[]): string {
  const name = (id: string) => model.boards.find((b) => b.id === id)?.name ?? id
  const sources = [...new Set(copies.map((c) => name(c.generated!.from)))]
  const each = copies.map((c) => `${c.name} is copy ${c.generated!.index} of ${name(c.generated!.from)}`)
  return `${each.join('; ')}, made by the rules; duplicate ${sources.join(' or ')} instead.`
}
