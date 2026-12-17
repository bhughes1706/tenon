// Converting existing doors (build 1, door layouts, Task 10; door design §5.8). A door saved before
// the block records came from the old starters and the old screen: its middle rails one board
// repeated `mid_rails` times and its panels one panel filling the repeat's gaps, every rail and
// panel after the first a copy the rules made, `<id>__<k>`. upgradeDoc turns each door the old screen read into the block form a
// door made by the layout edits has, keeping every id, so hardware, names, notes, links and undo
// still point at the right parts:
//   - each copy of the middle rail becomes an ordinary board with the copy's id, part k of n of a
//     `divide` between the repeat's anchors, the rail it was copied from part 0; the joints the
//     rules copied onto it become ordinary joints with their ids;
//   - the gaps opening becomes one rect opening for each gap, the first keeping its id, the others
//     `<id>_<k>`, and the panel's copies become ordinary panels filling them;
//   - `mid_rails` goes (the count is the split's now); every other number is the door's own, as
//     Brian built it (R27); the middle rail width stays (R17);
//   - a block record `blk_door` names the parts, with sections `sec_root` and `sec_root_<k>`.
// A slab door gets a slab block. The parts then take the names the layout gives them, once, as a
// door made by the edits has them (names.ts); a part whose name isn't the one the old door gave it
// was named by hand, and its block's `renamed` keeps it (R28). Anything else, and any door the
// block form can't hold as it is, stays as it was, to open as plain boards. No random ids: the
// same document always converts the same. The server runs it over every stored document at start
// (Task 12).

import { CURRENT_DOC_VERSION, ModelSchema, type Model } from '../../model.js'
import type { Board } from '../../board.js'
import type { Joint } from '../../joint.js'
import { localAxisAlong } from '../../geometry/aabb.js'
import { evaluateRules, type RuleError, type RuleResult } from '../evaluate.js'
import type { Anchor, AxisRule, Opening, Placement } from '../schema.js'
import { childBounds, rectOpening, type SectionBounds } from './frame.js'
import { partNames } from './names.js'
import type { Block, FrameBlock, SlabBlock, Section, Split } from './schema.js'
import { blockRefusals } from './validate.js'

const BLOCK = 'blk_door'
const ROOT = 'sec_root'

export type UpgradeResult = { doc: Model; converted: 'frame' | 'slab' | 'none'; changed: boolean }

// A stored document → the current version. One already at it comes back as it is (changed false);
// an older one comes back at it, converted when it is a door, else as it was. Throws when `doc`
// isn't a model at all (the server can't open it either way).
export function upgradeDoc(doc: unknown): UpgradeResult {
  const parsed = ModelSchema.safeParse(doc)
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'doc'}: ${i.message}`)
    throw new Error(`upgradeDoc: the document is not a model (${issues.join('; ')}).`)
  }
  const model = parsed.data
  if (model.doc_version >= CURRENT_DOC_VERSION) return { doc: model, converted: 'none', changed: false }
  const door = convertDoor(model)
  return door
    ? { doc: { ...door.doc, doc_version: CURRENT_DOC_VERSION }, converted: door.block.type, changed: true }
    : { doc: { ...model, doc_version: CURRENT_DOC_VERSION }, converted: 'none', changed: true }
}

// The door in the block form, evaluated; null when the model isn't a door the old screen read, the
// block form can't hold it as it is, or it already has a block.
function convertDoor(model: Model): { doc: Model; block: FrameBlock | SlabBlock } | null {
  if (!model.piece || (model.blocks ?? []).length > 0) return null
  // A stored document may hold no copies (a library item is kept without them): the rules make them.
  const before = evaluateRules(model)
  const m: Model = JSON.parse(JSON.stringify(before.model))
  const slab = slabBoard(m)
  const block = slab ? slabBlock(m, slab) : frameDoorBlock(m)
  if (!block) return null
  m.piece!.numbers = m.piece!.numbers
    .filter((n) => block.type === 'slab' || n.name !== 'mid_rails')
    .map((n) => ({ ...n, block: BLOCK, source: 'piece' }))
  m.blocks = [block]
  const after = evaluateRules(m)
  const doc = named(after.model, block)
  return keepsTheDoor(before, after, doc) ? { doc, block } : null
}

// ── The old door ─────────────────────────────────────────────────────────────
// Ported from the old screen's reader (web designer/model/door.ts readDoor, before Task 14), so a
// door is recognised exactly as the old screen recognised it.

type RailWhich = 'top' | 'bottom' | 'mid'
type OldFrame = { stileL: Board; stileR: Board; top: Board; bottom: Board; mid: Board | null; panels: Board[] }

const isAnchor = (a: Anchor, of: string, at: Anchor['at']): boolean => a.of === of && a.at === at
const axesOf = (b: Board) => (b.place?.kind === 'axes' ? b.place : null)
const spansPiece = (r: AxisRule): boolean => r.rule === 'span' && isAnchor(r.from, 'piece', 'min') && isAnchor(r.to, 'piece', 'max')

// The one board that fills the piece's whole box, on its own: a slab door.
function slabBoard(model: Model): Board | null {
  const own = model.boards.filter((b) => !b.generated)
  if (own.length !== 1) return null
  const [b] = own
  const p = axesOf(b)
  if (b.kind !== 'panel' || b.panel_fit || !p) return null
  return spansPiece(p.x) && spansPiece(p.y) && spansPiece(p.z) ? b : null
}

// Where a rail stands on the door, from its y rule: against the top, against the bottom, or
// repeated (or divided) between them.
function railWhich(b: Board): RailWhich | null {
  const y = axesOf(b)?.y
  if (!y) return null
  if (y.rule === 'repeat' || y.rule === 'divide') return 'mid'
  if (y.rule !== 'at') return null
  if (y.mine === 'max' && isAnchor(y.to, 'piece', 'max')) return 'top'
  if (y.mine === 'min' && isAnchor(y.to, 'piece', 'min')) return 'bottom'
  return null
}

// A joint the old screen could show: a mortise and tenon (of any kind) or a butt joint.
const knownJoint = (j: Joint): boolean => j.type === 'butt' || j.type === 'mortise_tenon'

// A frame door: a left stile fixed to the piece's left edge and standing up it, its mirror across
// x, and rails running along x between them, one against the top, one against the bottom and at
// most one between, each joined to both stiles; its panels are the boards that fill openings. Null
// when any of that is missing or ambiguous.
function readFrame(model: Model): OldFrame | null {
  const own = model.boards.filter((b) => !b.generated)
  const lefts = own.filter((b) => {
    const p = axesOf(b)
    return p?.x.rule === 'at' && isAnchor(p.x.to, 'piece', 'min') && localAxisAlong(b, 1) === 0
  })
  if (lefts.length !== 1) return null
  const [stileL] = lefts
  const rights = own.filter((b) => b.place?.kind === 'mirror' && b.place.of === stileL.id && b.place.axis === 'x')
  if (rights.length !== 1) return null
  const [stileR] = rights

  const found = new Map<RailWhich, Board>()
  for (const b of own) {
    const x = axesOf(b)?.x
    if (x?.rule !== 'span' || !isAnchor(x.from, stileL.id, 'max') || !isAnchor(x.to, stileR.id, 'min')) continue
    const which = railWhich(b)
    if (!which || found.has(which) || localAxisAlong(b, 0) !== 0) return null // one a side, running along x
    found.set(which, b)
  }
  const top = found.get('top')
  const bottom = found.get('bottom')
  if (!top || !bottom) return null
  for (const rail of found.values()) {
    const joint = (stile: Board) => model.joints.find((j) => !j.generated && j.a === stile.id && j.b === rail.id)
    const left = joint(stileL)
    if (!left || !joint(stileR) || !knownJoint(left)) return null
  }
  return { stileL, stileR, top, bottom, mid: found.get('mid') ?? null, panels: own.filter((b) => b.place?.kind === 'fills') }
}

// ── The block form ───────────────────────────────────────────────────────────

const copiesOf = (boards: Board[], source: string): Board[] =>
  boards.filter((b) => b.generated?.from === source).sort((p, q) => p.generated!.index - q.generated!.index)

// The boards (in model order) whose names aren't the ones the old door gave them, by id: renamed by
// hand, so the layout leaves them alone (R28).
const renamedOf = (m: Model, given: Map<string, string>): string[] =>
  m.boards.filter((b) => given.has(b.id) && b.name !== given.get(b.id)).map((b) => b.id)

function slabBlock(m: Model, slab: Board): SlabBlock {
  return {
    id: BLOCK,
    type: 'slab',
    name: m.name,
    box: { kind: 'piece' },
    parent: null,
    shares: null,
    parts: { slab: slab.id },
    renamed: renamedOf(m, new Map([[slab.id, 'Door']])),
  }
}

// A frame door's block, its boards and openings rewritten in `m` as the block form has them; null
// when the door isn't one panel, or one row of middle rails with a panel in each gap.
function frameDoorBlock(m: Model): FrameBlock | null {
  const frame = readFrame(m)
  if (!frame || frame.panels.length !== 1 || frame.panels[0].kind !== 'panel') return null
  const { stileL, stileR, top, bottom, mid, panels } = frame
  const [panel] = panels
  const opening = m.openings.find((o) => o.id === (panel.place as Fills).opening)
  // What the old door called its parts (the old starters and screen): a copy, its source's name
  // with its number ("Middle rail 2").
  const given = new Map([
    [stileL.id, 'Left stile'],
    [stileR.id, 'Right stile'],
    [top.id, 'Top rail'],
    [bottom.id, 'Bottom rail'],
    [panel.id, 'Panel'],
  ])
  let root: Section
  if (mid) {
    const bounds: SectionBounds = { left: stileL.id, right: stileR.id, bottom: bottom.id, top: top.id }
    const split = separateRails(m, mid, panel, opening, bounds, given)
    if (!split) return null
    root = { id: ROOT, split, fill: null }
  } else {
    if (opening?.kind !== 'rect') return null
    root = { id: ROOT, split: null, fill: { kind: 'panel', board: panel.id, opening: opening.id } }
  }
  return {
    id: BLOCK,
    type: 'frame',
    use: 'door',
    name: m.name,
    box: { kind: 'piece' },
    parent: null,
    shares: null,
    parts: { stile_l: stileL.id, stile_r: stileR.id, rail_top: top.id, rail_bottom: bottom.id },
    root,
    renamed: renamedOf(m, given),
  }
}

type Fills = Extract<Placement, { kind: 'fills' }>

// The repeated middle rail and the panel in its gaps → each rail and each panel its own board, the
// copies the rules made kept by id (above), in `m`; the root's split of them. Null unless the panel
// fills the rail's gaps, the rail's width follows a number, and the rules made every copy.
function separateRails(m: Model, mid: Board, panel: Board, gaps: Opening | undefined, bounds: SectionBounds, given: Map<string, string>): Split | null {
  const p = mid.place
  if (p?.kind !== 'axes' || p.y.rule !== 'repeat' || gaps?.kind !== 'repeat_gaps' || gaps.of !== mid.id) return null
  const { count, from, to } = p.y
  const width = mid.links['dims.w']
  const rails = [mid, ...copiesOf(m.boards, mid.id)]
  const fills = [panel, ...copiesOf(m.boards, panel.id)]
  if (!width || rails.length !== count || fills.length !== count + 1) return null
  const dividers = rails.map((b) => b.id)
  const openings = fills.map((_, k) => (k === 0 ? gaps.id : `${gaps.id}_${k}`))
  if (openings.slice(1).some((id) => m.openings.some((o) => o.id === id))) return null

  rails.forEach((b, k) => {
    const { 'place.y.count': _count, ...links } = b.links
    b.generated = null
    b.links = links
    b.place = { ...p, y: { rule: 'divide', index: k, count, from, to, spacing: { kind: 'even' } } }
    given.set(b.id, k === 0 ? 'Middle rail' : `Middle rail ${k + 1}`)
  })
  const copies = new Set(dividers.slice(1))
  for (const j of m.joints) if (j.generated && (copies.has(j.a) || copies.has(j.b))) j.generated = null
  fills.forEach((b, k) => {
    b.generated = null
    b.place = { ...(b.place as Fills), opening: openings[k] }
    given.set(b.id, k === 0 ? 'Panel' : `Panel ${k + 1}`)
  })
  const rects = openings.map((id, k): Opening => ({ ...rectOpening(id, childBounds(bounds, { dir: 'rails', dividers }, k)), id }))
  m.openings = m.openings.flatMap((o) => (o.id === gaps.id ? rects : [o]))

  const sections = openings.map((opening, k): Section => ({ id: `${ROOT}_${k}`, split: null, fill: { kind: 'panel', board: fills[k].id, opening } }))
  return { dir: 'rails', dividers, spacing: { kind: 'even' }, width, tenon: null, sections }
}

// The model with its block's parts named as the layout names them (names.ts partNames), but a part
// renamed by hand or locked (a locked part keeps its name through the layout edits too).
function named(m: Model, block: Block): Model {
  const names = new Map(Object.entries(partNames(m, block)))
  const own = new Set(block.renamed)
  return { ...m, boards: m.boards.map((b) => (names.has(b.id) && !own.has(b.id) && !b.locked ? { ...b, name: names.get(b.id)! } : b)) }
}

// ── The door kept ────────────────────────────────────────────────────────────

const close = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-6
const sameBox = (a: Board, b: Board | undefined): boolean =>
  !!b &&
  (['l', 'w', 't'] as const).every((k) => close(a.dims[k], b.dims[k])) &&
  a.transform.pos.every((v, i) => close(v, b.transform.pos[i])) &&
  a.transform.rot.every((v, i) => v === b.transform.rot[i])
const ids = (xs: { id: string }[]): string => xs.map((x) => x.id).sort().join(' ')
const errorKey = (e: RuleError): string => `${e.code}|${[...(e.boards ?? [])].sort().join(',')}`

// Whether the converted door is the door it was: the same boards and joints, by id, every board the
// same size in the same place; nothing the rules refuse that they didn't before; a block that names
// what is there; a valid document. A door that fails any of these stays as it was.
function keepsTheDoor(before: RuleResult, after: RuleResult, doc: Model): boolean {
  const had = new Set(before.errors.map(errorKey))
  const was = before.model
  const now = new Map(doc.boards.map((b) => [b.id, b]))
  return (
    ModelSchema.safeParse(doc).success &&
    blockRefusals({ ...doc, blocks: [] }, doc).length === 0 &&
    after.errors.every((e) => had.has(errorKey(e))) &&
    ids(was.boards) === ids(doc.boards) &&
    ids(was.joints) === ids(doc.joints) &&
    was.boards.every((b) => sameBox(b, now.get(b.id)))
  )
}
