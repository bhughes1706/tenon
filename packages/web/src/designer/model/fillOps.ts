// An empty piece made into a door from the Doors shelf: the ops that give it the door's size,
// numbers (with their rules and where they came from), boards, openings, joints, hardware, groups
// and block record, so the piece ends up as the copy that "Start a new door from this" would have
// made (the item's own ids, and where it came from), but stays the piece it is: the same id, tab
// and place in its job. Pure: no React, no store.
//
// Two batches. A piece with no size gets one first, on its own: creating a piece can't be undone
// (a piece can't be taken away again), so it can't share the batch that is the undo step. The
// build batch is that one step: undo takes the piece back to empty, redo makes the door again.

import type { Board, Model, Op } from '@tenon/core'

// The name a new blank piece gets (the Models page); a piece still called this takes the door's.
export const BLANK_NAME = 'Untitled'

export interface ShelfDoor {
  id: string // the library item's id
  name: string
  doc: Model // the item's document, evaluated, as the library holds it
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

export function fillOps(model: Model, item: ShelfDoor): { piece: Op[]; build: Op[] } {
  const doc = item.doc
  const build: Op[] = []
  const piece: Op[] = []
  if (doc.piece) {
    if (!model.piece) piece.push({ op: 'set_piece_size', size: [...doc.piece.size] })
    build.push({ op: 'set_piece_size', size: [...doc.piece.size], from: { library_id: item.id, name: item.name } })
    for (const n of doc.piece.numbers) {
      const { name, value, label, group, rule, follows, block, source } = n
      build.push({ op: 'set_number', name, value, label, ...(group !== undefined ? { group } : {}), rule, follows, block, source })
    }
  }
  // The block record before the boards: a divider set at a place is anchored to its block, and a
  // board can only be placed against a block that is already there. What the record names is
  // checked when the batch ends, so it may name boards that are added below.
  for (const block of doc.blocks ?? []) build.push({ op: 'set_block', block: clone(block) })
  // The copies the rules made (of a repeat, or of a joint to one) are left out: the rules make
  // them again, and add_board / add_joint refuse a generated one.
  const boards = doc.boards.filter((b) => !b.generated)
  const fills = (b: Board): boolean => b.place?.kind === 'fills'
  // An opening is measured from boards, and a panel fills an opening: the boards an opening is
  // made from go first, then the openings, then what fills them.
  for (const board of boards.filter((b) => !fills(b))) build.push({ op: 'add_board', board: clone(board) })
  for (const opening of doc.openings) build.push({ op: 'add_opening', opening: clone(opening) })
  for (const board of boards.filter(fills)) build.push({ op: 'add_board', board: clone(board) })
  for (const joint of doc.joints.filter((j) => !j.generated)) build.push({ op: 'add_joint', joint: clone(joint) })
  for (const placement of doc.hardware) build.push({ op: 'add_hardware', placement: clone(placement) })
  for (const group of doc.groups) {
    build.push({ op: 'group', id: group.id, name: group.name, member_ids: [...group.members] })
  }
  if (model.name === BLANK_NAME && item.name !== model.name) build.push({ op: 'set_model_meta', patch: { name: item.name } })
  return { piece, build }
}
