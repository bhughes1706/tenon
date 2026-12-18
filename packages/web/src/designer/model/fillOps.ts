// An empty piece made into a door from the Doors shelf, or a cabinet from the Cases shelf: the ops that
// give it the item's size, numbers (with their rules and where they came from), boards, openings,
// joints, hardware, groups and block records, so the piece ends up as the copy that "Start a new door
// from this" would have made (the item's own ids, and where it came from), but stays the piece it is:
// the same id, tab and place in its job. Pure: no React, no store.
//
// Two batches. A piece with no size gets one first, on its own: creating a piece can't be undone
// (a piece can't be taken away again), so it can't share the batch that is the undo step. The
// build batch is that one step: undo takes the piece back to empty, redo makes the door again.
//
// A built-in starter is built fresh first (asStarted): the copy the server makes of one is built from
// How I build as it stands, so the piece on screen is too.

import { buildStarter, evaluateRules, inOrder, StarterRefused } from '@tenon/core'
import type { Board, Model, Op, ShopDefaults, Sources } from '@tenon/core'

// The name a new blank piece gets (the Models page); a piece still called this takes the door's.
export const BLANK_NAME = 'Untitled'

export interface ShelfDoor {
  id: string // the library item's id
  name: string
  doc: Model // the item's document, evaluated, as the library holds it
}

// A shelf's item as the shelf lists it: its shelf, and the key of the built-in starter it is (null for
// one Brian saved, or saved over).
export interface ShelfItem extends ShelfDoor {
  shelf: string
  starter_key: string | null
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

// The item a piece starts from, as the server makes its copy (server lib/library.ts freshStarter): a
// built-in starter on the Doors or Cases shelf built fresh from How I build (`shop`) and the door, hinge
// and slide it names (`sources`, useCabinetSources'), under the item's own id and name; anything else
// (one Brian saved, and one he saved over, whose key is cleared) as it is stored. A starter How I build
// makes impossible to build, or that the rules refuse once built, is refused in the server's words,
// naming the starter and the engine's reason. Anything else that goes wrong is a fault: it is thrown.
export function asStarted(item: ShelfItem, shop: ShopDefaults, sources: Sources): ShelfDoor | { refusal: string } {
  const kept = { id: item.id, name: item.name, doc: item.doc }
  if (item.starter_key === null || (item.shelf !== 'doors' && item.shelf !== 'cases')) return kept
  const cannot = (starter: string, reason: string) => ({ refusal: `"${starter}" can't be built with How I build as it is: ${reason}` })
  let doc: Model
  try {
    doc = buildStarter(item.starter_key, shop, sources).doc
  } catch (e) {
    if (e instanceof StarterRefused) return cannot(e.starter, e.reason)
    throw e
  }
  const { errors } = evaluateRules(doc)
  if (errors.length > 0) return cannot(doc.name, errors.map((e) => e.msg).join(' '))
  return { ...kept, doc }
}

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
  // made from go first, then the openings, then what fills them. In a cabinet a board may be set
  // against an opening too (a drawer box against its opening): each board and opening goes after
  // what it is set against (core's inOrder), which leaves a door's boards in the order above.
  for (const part of inOrder({ boards: [...boards.filter((b) => !fills(b)), ...boards.filter(fills)], openings: doc.openings })) {
    build.push('board' in part ? { op: 'add_board', board: clone(part.board) } : { op: 'add_opening', opening: clone(part.opening) })
  }
  for (const joint of doc.joints.filter((j) => !j.generated)) build.push({ op: 'add_joint', joint: clone(joint) })
  for (const placement of doc.hardware) build.push({ op: 'add_hardware', placement: clone(placement) })
  for (const group of doc.groups) {
    build.push({ op: 'group', id: group.id, name: group.name, member_ids: [...group.members] })
  }
  if (model.name === BLANK_NAME && item.name !== model.name) build.push({ op: 'set_model_meta', patch: { name: item.name } })
  return { piece, build }
}
