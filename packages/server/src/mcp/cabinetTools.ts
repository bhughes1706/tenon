// The connector's cabinet tools (build 2a, Task 16; cabinets design §5.11): read a cabinet, fill an
// opening, set a fit, a door's side or its style, a drawer's slide, joints and front, the case's top,
// back, base and joints, a case section's shelves, an opening's size and the cabinet's wood (Task 18b);
// and edit or copy a Hardware shelf entry. Each edit is a thin adapter, as the layout tools are
// (layoutTools.ts): the edit is a pure function in @tenon/core (rules/blocks) that gives one batch of
// ordinary ops, and commitEdit (lib/modelService.ts) runs it through the same pipeline as
// apply_model_ops, so every tool answers with the same OpResult and a refused edit changes nothing. A
// tool that makes several edits (set_drawer, set_case) builds each on the model the ones before it leave
// and commits them as one batch: one rev, one undo step.
//
// Every refusal is in shop words: the tool's own, and the engine's with what names where it came from
// taken off (core inWords), never an op's name or a rule's code. The descriptions are what Claude reads.
import { z } from 'zod'
import type pino from 'pino'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import {
  CaseJointSchema, DrawerBackJointSchema, DrawerFrontJointSchema, HardwareTypeSchema, ModelSchema, applyOps, blockById, cabinetWoodOf,
  childBlocks, doorEntryRefusal, inWords, isFaceFrame, lockedWoodNote, setCabinetWood, setCaseBack, setCaseBase, setCaseJoint,
  setCaseTop, setDoorStyle, setDrawerFront, setDrawerJoint, setDrawerSlide, setFaceFrameJoint, setFit, setHinged, setOpeningFill,
  setOpeningSize, setShelves, validateOps,
} from '@tenon/core'
import type { Fill, FrameBlock, HardwareType, IdMaker, Model, Op, OpeningChoice, RuleError, SectionPlace, ShopDefaults } from '@tenon/core'
import { getDb } from '../db.js'
import { cabinetSection, caseOf, getCabinet, type CabinetBlock } from '../lib/cabinetLayout.js'
import { LibraryError, copyHardwareEntry, getLibraryItem, unknownItemMessage, updateHardwareEntry } from '../lib/library.js'
import { commitEdit, loadModel, type EditBuild, type EditResult } from '../lib/modelService.js'
import { resolveSources } from '../lib/sources.js'
import { err, text } from './reply.js'

const NO_MODEL = 'model not found — use list_models for valid ids'
const NO_SECTION = 'No opening or case section has that id. get_cabinet lists them.'
const NO_DOOR = 'No door on the Doors shelf has that id. list_library with shelf "doors" lists them.'
const NO_SLIDE = 'No slide on the Hardware shelf has that id. list_library with shelf "hardware" lists them.'
const NO_FACE_FRAME = 'This piece has no face frame, so it has no cabinet wood to change: a door on its own changes wood part by part.'

type Refusal = { refusal: string }
const refuse = (refusal: string): Refusal => ({ refusal })

// ── Finding what a tool names ────────────────────────────────────────────────

// A section of a face frame or a case, with the block it is in.
type At = { block: CabinetBlock; place: SectionPlace }
type SectionEdit = (at: At, model: Model, shop: ShopDefaults, ids: IdMaker) => Op[] | Refusal

// An edit of the section `id`: found in whichever of the piece's face frames or cases holds it, or refused.
const onSection = (id: string, edit: SectionEdit): EditBuild => (model, shop, ids) => {
  const at = cabinetSection(model, id)
  return at ? edit(at, model, shop, ids) : refuse(NO_SECTION)
}

// What an opening holds, in words.
const HOLDS: Record<Fill['kind'], string> = {
  open: 'nothing',
  door: 'a door',
  pair: 'a pair of doors',
  drawer: 'a drawer',
  fixed: 'a fixed front',
  shelves: 'adjustable shelves',
  panel: 'a panel',
  glass: 'glass',
}

// The face frame opening `at` names, with what it holds; a refusal for a section of a case's interior
// (`instead` says what the tool is for) or one that is split.
function faceFrameOpening(at: At, instead: string): { ff: FrameBlock; fill: Fill } | Refusal {
  const { block, place } = at
  if (block.type !== 'frame') return refuse(`That is a section of the case's interior, not a face frame opening: ${instead}`)
  if (!place.section.fill) return refuse('That opening is split into others: each of them holds its own. get_cabinet lists them.')
  return { ff: block, fill: place.section.fill }
}

// The fill kinds `kinds` only: a refusal saying what the opening holds and what the tool is for.
function holding(at: At, kinds: readonly Fill['kind'][], forWhat: string): { ff: FrameBlock; fill: Fill } | Refusal {
  const found = faceFrameOpening(at, forWhat)
  if ('refusal' in found) return found
  return kinds.includes(found.fill.kind) ? found : refuse(`That opening holds ${HOLDS[found.fill.kind]}: ${forWhat}`)
}

// A door from the Doors shelf, as a door or drawer front is made from it; or why it can't be (the
// engine's words for an entry that isn't one door: doorEntryRefusal).
function doorFromShelf(id: string): { door: Model } | Refusal {
  const item = getLibraryItem(id)
  const parsed = item?.shelf === 'doors' ? ModelSchema.safeParse(item.doc) : null
  if (!parsed?.success) return refuse(NO_DOOR)
  const why = doorEntryRefusal(parsed.data)
  return why === null ? { door: parsed.data } : refuse(why)
}

// A slide from the Hardware shelf: an entry with slide figures (its clearances and lengths).
function slideFromShelf(id: string): { slide: HardwareType } | Refusal {
  const item = getLibraryItem(id)
  if (item?.shelf !== 'hardware') return refuse(NO_SLIDE)
  const parsed = HardwareTypeSchema.safeParse(item.doc)
  if (!parsed.success || parsed.data.slide === null) {
    return refuse(`"${item.name}" isn't a drawer slide: it has no slide figures (the clearances and lengths a drawer box is sized from). Pick a slide from the Hardware shelf.`)
  }
  return { slide: parsed.data }
}

// The species `id`, when it is a solid wood (the woods the cabinet's Wood select offers: a sheet good is
// the case's stock, never its wood); else why not, naming the solid woods by name and id.
function solidWood(id: string): Refusal | null {
  const rows = getDb().prepare('SELECT id, common_name, kind FROM species ORDER BY common_name').all() as { id: string; common_name: string; kind: string }[]
  const woods = rows.filter((r) => r.kind === 'solid').map((r) => `${r.common_name} (${r.id})`).join(', ')
  const row = rows.find((r) => r.id === id)
  if (!row) return refuse(`There is no wood with the id "${id}". The solid woods are ${woods}.`)
  if (row.kind !== 'solid') return refuse(`${row.common_name} is a sheet good: the face frame, the doors and the fronts are solid wood. The solid woods are ${woods}.`)
  return null
}

// ── One batch from several edits ─────────────────────────────────────────────

export type Step = (model: Model) => Op[]

// The steps' edits as one batch: each built on the model the ones before it leave (checked as a commit
// checks it, then applied), so the whole is one commit, one rev and one undo step (invertOps inverts it
// whole: the test). The first that is refused refuses the batch, in its words; a step with nothing to
// change adds nothing.
export function inOneBatch(model: Model, steps: Step[]): Op[] | Refusal {
  let m = model
  const ops: Op[] = []
  for (const step of steps) {
    const made = step(m)
    if (made.length === 0) continue
    const checked = validateOps(made, m)
    if (!checked.ok) return refuse(inWords(checked.errors))
    m = applyOps(m, checked.ops).model
    ops.push(...made)
  }
  return ops
}

// ── The answer ───────────────────────────────────────────────────────────────

type Told = Omit<EditResult, 'rule_errors'> & { rule_errors: Omit<RuleError, 'code'>[] }

// The OpResult as a person reads it: the refusals in shop words (inWords: a rule's code and the place in
// the batch taken off each, each said once), and the rules' standing refusals without their codes.
function told(result: EditResult): Told {
  return {
    ...result,
    errors: result.errors.length > 0 ? [inWords(result.errors)] : [],
    rule_errors: result.rule_errors.map(({ code: _code, ...rest }) => rest),
  }
}

export function registerCabinetTools(server: McpServer, auditLog: pino.Logger): void {
  // Every edit says which model, and the rev it was read at.
  const model = {
    model_id: z.string(),
    expected_rev: z.number().int().nonnegative().describe('The model\'s rev when you read it (get_cabinet gives it); a stale one is refused with the current rev'),
  }
  const sectionId = z.string().describe('A section id (sec_…) from get_cabinet: an opening of the face frame, or a section of the case interior')

  // Runs one edit and answers with its OpResult, in shop words: ok:false is a valid, teaching answer to
  // read and correct from, not a tool error. The audit line follows the commit, so it records what
  // happened: the tool's own arguments, and whether it committed. `noteOf` adds what the edit has to
  // say about the piece it leaves, when it was taken, after any note of its own.
  const run = (tool: string, args: { model_id: string; expected_rev: number }, build: EditBuild, noteOf?: (model: Model) => string | null) => {
    const outcome = commitEdit(args.model_id, args.expected_rev, build)
    if (!outcome) return err(NO_MODEL)
    auditLog.info({ tool, ...args, ok: outcome.result.ok, rev: outcome.result.rev }, 'mcp mutating call')
    const now = outcome.result.ok && noteOf ? loadModel(args.model_id) : null
    const said = now && noteOf ? noteOf(now) : null
    const result = said ? { ...outcome.result, note: [outcome.result.note, said].filter(Boolean).join(' ') } : outcome.result
    return { content: [text(told(result))] }
  }

  // ── get_cabinet ───────────────────────────────────────────────────────────
  server.registerTool('get_cabinet', {
    description:
      'Read a cabinet: its blocks, its openings and what they hold. blocks lists every block of the piece: the Case, ' +
      'the Face frame in it, and the blocks the face frame\'s openings hold (a door, a pair\'s left and right doors, a ' +
      'drawer\'s front and box, a fixed front). Each has its block_id, its words ("Door, lower"), its type (case, ' +
      'face_frame, door, slab, drawer_box), the block it sits in, its size in inches (across, up, deep), its own ' +
      'numbers (name, label, value, where the value came from; change one with apply_model_ops set_number and its ' +
      'block, since two blocks can each have a number of the same name) and its choices: a case\'s top, back, base and ' +
      'joint, a face frame\'s joint, a drawer box\'s front and back joints. openings lists each face frame opening and ' +
      'each section of the case interior that is not split: its section_id, where it is ("upper section"), its size ' +
      'across and up in inches, what it holds (open, door, pair, drawer, fixed, shelves), the fit, the side a door is ' +
      'hinged on, the hinge or slide by name, how a drawer front is attached, the blocks it holds, how many shelves, ' +
      'and a hinge_note when the hinge doesn\'t suit the door. splits lists each split section, with its dividers ' +
      '(the face frame\'s middle rails and mullions, the case\'s fixed shelves and partitions). The cabinet tools take ' +
      'these section ids, and so do the layout tools (split_section, set_split_count, set_split_spacing, ' +
      'set_divider_position and the rest), which split a face frame or a case interior as they split a door; ' +
      'get_door_layout reads each door\'s own panels. wood is the cabinet\'s wood, the species id of its face frame, doors ' +
      'and fronts (set_cabinet_wood changes it). The rev here is the expected_rev the edits want.',
    inputSchema: { model_id: z.string() },
  }, async ({ model_id }) => {
    const m = loadModel(model_id)
    if (!m) return err(NO_MODEL)
    const cabinet = getCabinet(m)
    return {
      content: [text({
        model_id,
        rev: m.rev,
        ...cabinet,
        ...(cabinet.blocks.length === 0
          ? { note: 'This piece has no cabinet: it has no case or face frame. Use get_door_layout to read a door, or get_model to read its boards.' }
          : {}),
      })],
    }
  })

  // ── fill_opening ──────────────────────────────────────────────────────────
  server.registerTool('fill_opening', {
    description:
      'Say what a face frame opening holds: nothing (holds "open"), a door, a pair of doors, a drawer, or a fixed front ' +
      '(a false drawer front, as over a sink). What it held is taken out, its parts and hardware with it, and the new ' +
      'front is made in the cabinet\'s wood, fitted over or into the opening as How I build says (doors.cabinet_fit), ' +
      'from the cabinet door, hinge and slide How I build names. A door hangs on the left unless hinged says "right"; ' +
      'hinged is for a single door only, and on a door already there it changes the side. A drawer\'s box is sized ' +
      'from the opening and its slide. Does nothing if the opening holds that already. Refused, in words, if it ' +
      'can\'t be made: no room for it, or a section that isn\'t a face frame opening. Use get_cabinet to find the ' +
      'openings\' section ids.',
    inputSchema: {
      ...model,
      section_id: sectionId,
      holds: z.enum(['open', 'door', 'pair', 'drawer', 'fixed']),
      hinged: z.enum(['left', 'right']).optional(),
    },
  }, async (args) => run('fill_opening', args,
    onSection(args.section_id, (at, m, shop, ids) => {
      const found = faceFrameOpening(at, 'fill_opening fills a face frame opening, and set_shelves puts shelves in the case.')
      if ('refusal' in found) return found
      if (args.hinged && args.holds !== 'door') {
        return refuse('Only a single door hangs on a side: leave the side out for a pair, a drawer, a fixed front or an open opening.')
      }
      const sources = resolveSources(shop)
      if (args.holds === 'door' || args.holds === 'pair') {
        const why = doorEntryRefusal(sources.door)
        if (why !== null) return refuse(why)
      }
      if (args.holds === 'drawer' && sources.slide.slide === null) {
        return refuse(
          `How I build's drawer slide, "${sources.slide.name}", has no slide figures, so no drawer box can be sized from it. ` +
            'Give it its clearances and lengths (update_hardware_entry), or pick another slide in How I build.',
        )
      }
      const choice: OpeningChoice = args.holds === 'door' ? { kind: 'door', ...(args.hinged ? { hinged: args.hinged } : {}) } : { kind: args.holds }
      return setOpeningFill(m, found.ff.id, args.section_id, choice, sources, shop, ids)
    })))

  // ── set_fit ───────────────────────────────────────────────────────────────
  server.registerTool('set_fit', {
    description:
      'Fit the front in a face frame opening (a door, a pair of doors or a fixed front) "overlay" (over the opening, ' +
      'lapping the face frame by the overlay each side) or "inset" (in the opening, flush with the face frame, with a ' +
      'gap each side). The fronts\' boxes and fit numbers follow How I build\'s overlay or gap; the hinge, the side and ' +
      'the style stay. Does nothing if it is fitted that way. get_cabinet\'s hinge_note says when the hinge no longer ' +
      'suits the fit. Use get_cabinet to find section ids.',
    inputSchema: { ...model, section_id: sectionId, fit: z.enum(['overlay', 'inset']) },
  }, async (args) => run('set_fit', args,
    onSection(args.section_id, (at, m, shop, ids) => {
      const found = holding(at, ['door', 'pair', 'fixed'], 'set_fit changes the fit of a door, a pair of doors or a fixed front.')
      return 'refusal' in found ? found : setFit(m, found.ff.id, args.section_id, args.fit, shop, ids)
    })))

  // ── set_hinged ────────────────────────────────────────────────────────────
  server.registerTool('set_hinged', {
    description:
      'Hang the door in a face frame opening on its "left" or "right" side: its hinges move to that side, and its ' +
      'stiles\' names follow. For a single door only (a pair hangs on both). Does nothing if it hangs that way. Use ' +
      'get_cabinet to find section ids.',
    inputSchema: { ...model, section_id: sectionId, side: z.enum(['left', 'right']) },
  }, async (args) => run('set_hinged', args,
    onSection(args.section_id, (at, m) => {
      const found = holding(at, ['door'], 'set_hinged picks the side a single door hangs on (a pair hangs on both).')
      return 'refusal' in found ? found : setHinged(m, found.ff.id, args.section_id, args.side)
    })))

  // ── set_door_style ────────────────────────────────────────────────────────
  server.registerTool('set_door_style', {
    description:
      'Change the style of the front in a face frame opening (a door, both doors of a pair, or a fixed front) to a ' +
      'door from the Doors shelf: library_id is its id (list_library with shelf "doors"). The old front is taken out ' +
      'and the new one made in the same place, in the cabinet\'s wood, keeping the fit, the side, the hinge and the ' +
      'fit numbers. Refused, in words, for an id that isn\'t a door on the Doors shelf, or an entry that isn\'t one ' +
      'door (a cabinet, say). Use get_cabinet to find section ids.',
    inputSchema: { ...model, section_id: sectionId, library_id: z.string().describe('A door\'s id (lib_…) on the Doors shelf') },
  }, async (args) => run('set_door_style', args,
    onSection(args.section_id, (at, m, _shop, ids) => {
      const found = holding(at, ['door', 'pair', 'fixed'], 'set_door_style changes the style of a door, a pair of doors or a fixed front.')
      if ('refusal' in found) return found
      const door = doorFromShelf(args.library_id)
      return 'refusal' in door ? door : setDoorStyle(m, found.ff.id, args.section_id, door.door, ids)
    })))

  // ── set_drawer ────────────────────────────────────────────────────────────
  server.registerTool('set_drawer', {
    description:
      'Change the drawer in a face frame opening, in one step (one undo): any of slide_library_id, a slide from the ' +
      'Hardware shelf (the box is sized again from its clearances and lengths); front_joint and back_joint, how the ' +
      'box\'s front and back meet its sides; attached, "applied" (the front screwed to a box front of its own) or ' +
      '"integral" (the front is the box\'s front: a slab only); front_style, a door from the Doors shelf (its id) or ' +
      '"slab". Leave out what is to stay. The box, its parts and their names stay. Does nothing if the drawer is that ' +
      'way already. Refused, in words, for a slide or a door that isn\'t one, or a drawer the cabinet can\'t take. Use ' +
      'get_cabinet to find section ids.',
    inputSchema: {
      ...model,
      section_id: sectionId,
      slide_library_id: z.string().describe('A slide\'s id (lib_…) on the Hardware shelf').optional(),
      front_joint: DrawerFrontJointSchema.optional(),
      back_joint: DrawerBackJointSchema.optional(),
      attached: z.enum(['applied', 'integral']).optional(),
      front_style: z.string().describe('A door\'s id (lib_…) on the Doors shelf, or "slab"').optional(),
    },
  }, async (args) => run('set_drawer', args,
    onSection(args.section_id, (at, m, shop, ids) => {
      const found = holding(at, ['drawer'], 'set_drawer changes a drawer.')
      if ('refusal' in found) return found
      const slide = args.slide_library_id !== undefined ? slideFromShelf(args.slide_library_id) : null
      if (slide && 'refusal' in slide) return slide
      const style = args.front_style === undefined || args.front_style === 'slab' ? null : doorFromShelf(args.front_style)
      if (style && 'refusal' in style) return style
      // Only a slab can be the box's own front (integral): the front it will have, and how it will be attached.
      if (found.fill.kind === 'drawer' && (args.attached ?? found.fill.attached) === 'integral' && (args.attached || args.front_style)) {
        const front = args.front_style === 'slab' ? 'slab' : style ? style.door.blocks[0]?.type : blockById(m, found.fill.front)?.type
        if (front !== 'slab') {
          return refuse('Only a slab drawer front can be the box\'s own front (integral): give it a slab front too, or keep the front applied.')
        }
      }
      const [ff, sec] = [found.ff.id, args.section_id]
      const steps: Step[] = []
      if (slide) steps.push((now) => setDrawerSlide(now, ff, sec, slide.slide, shop, ids))
      if (args.front_joint) steps.push((now) => setDrawerJoint(now, ff, sec, 'front', args.front_joint!, ids))
      if (args.back_joint) steps.push((now) => setDrawerJoint(now, ff, sec, 'back', args.back_joint!, ids))
      if (args.attached || args.front_style) {
        const change = { ...(args.attached ? { attached: args.attached } : {}), ...(args.front_style ? { style: style ? style.door : ('slab' as const) } : {}) }
        steps.push((now) => setDrawerFront(now, ff, sec, change, shop, ids))
      }
      return inOneBatch(m, steps)
    })))

  // ── set_case ──────────────────────────────────────────────────────────────
  server.registerTool('set_case', {
    description:
      'Change the cabinet\'s case, in one step (one undo): any of top ("stretchers", a front and a back stretcher, or ' +
      '"solid", a solid top), back ("inset", in rabbets in the sides, or "full", over the back of the case), base ' +
      '("separate", a base the case sits on, "notched", a toe kick between notched sides, or "none"), joint (how the ' +
      'sides meet the bottom, top and fixed shelves: dado, rabbet, screws, dowels, pocket_screws or dovetails) and ' +
      'face_frame_joint (how the face frame\'s stiles and rails meet: pocket_screws, mt for mortise and tenon, loose ' +
      'for loose tenons, or dowels). Leave out what is to stay. Every other part keeps its id. Does nothing if the case ' +
      'is that way already. case_id is needed only for a piece with more than one case (get_cabinet lists them).',
    inputSchema: {
      ...model,
      case_id: z.string().describe('The case\'s block id (blk_…), for a piece with more than one').optional(),
      top: z.enum(['stretchers', 'solid']).optional(),
      back: z.enum(['inset', 'full']).optional(),
      base: z.enum(['separate', 'notched', 'none']).optional(),
      joint: CaseJointSchema.optional(),
      face_frame_joint: z.enum(['pocket_screws', 'mt', 'loose', 'dowels']).optional(),
    },
  }, async (args) => run('set_case', args, (m, shop, ids) => {
    const c = caseOf(m, args.case_id)
    if ('refusal' in c) return c
    const ff = childBlocks(m, c.id).find(isFaceFrame)
    if (args.face_frame_joint && !ff) return refuse('This case has no face frame, so it has no face frame joint to change.')
    const steps: Step[] = []
    if (args.top) steps.push((now) => setCaseTop(now, c.id, args.top!, shop, ids))
    if (args.back) steps.push((now) => setCaseBack(now, c.id, args.back!, shop, ids))
    if (args.base) steps.push((now) => setCaseBase(now, c.id, args.base!, shop, ids))
    if (args.joint) steps.push((now) => setCaseJoint(now, c.id, args.joint!, ids))
    if (args.face_frame_joint && ff) steps.push((now) => setFaceFrameJoint(now, ff.id, args.face_frame_joint!, shop, ids))
    return inOneBatch(m, steps)
  }))

  // ── set_shelves ───────────────────────────────────────────────────────────
  server.registerTool('set_shelves', {
    description:
      'Put adjustable shelves in a section of the case interior: count is how many, a whole number from 0 to 12 (0 ' +
      'takes them out and leaves it open). The shelves it has are kept up to count, spaced evenly again, and the rest ' +
      'added or taken out; each sits between the sides with How I build\'s end clearance, set back from the front. ' +
      'Does nothing if it has that many. For a section that is split, put them in one of its sections. Use ' +
      'get_cabinet to find section ids.',
    inputSchema: { ...model, section_id: sectionId, count: z.number().int().min(0).max(12) },
  }, async (args) => run('set_shelves', args,
    onSection(args.section_id, (at, m, shop, ids) => {
      if (at.block.type !== 'case') return refuse('That is a face frame opening: set_shelves puts adjustable shelves in a section of the case\'s interior.')
      if (!at.place.section.fill) return refuse('That section of the case is split: put the shelves in one of its sections. get_cabinet lists them.')
      return setShelves(m, at.block.id, args.section_id, args.count, shop, ids)
    })))

  // ── set_opening_size ──────────────────────────────────────────────────────
  server.registerTool('set_opening_size', {
    description:
      'Set the size of an opening in a row of openings, in inches: its height in a row one above the other (split by ' +
      'rails), its width in a row side by side (split by mullions). The rail or mullion beside it moves, and the ' +
      'rest of the row keeps its spacing; what the openings hold follows. Works on a face frame\'s openings and on the ' +
      'case interior\'s sections. Does nothing if the opening is that size. Refused, in words, if the row has no room ' +
      'for it. The whole face frame or case interior is the cabinet\'s own size: change the piece\'s size for that. ' +
      'Use get_cabinet to find section ids and sizes.',
    inputSchema: { ...model, section_id: sectionId, size_in: z.number().positive().finite() },
  }, async (args) => run('set_opening_size', args,
    onSection(args.section_id, (at, m, shop, ids) => {
      if (!at.place.parent) {
        return refuse('That is the whole face frame or case interior, not an opening in a row: its size is the cabinet\'s. Change the piece\'s size, or split it first.')
      }
      return setOpeningSize(m, at.block.id, args.section_id, args.size_in, shop, ids)
    })))

  // ── set_cabinet_wood ──────────────────────────────────────────────────────
  server.registerTool('set_cabinet_wood', {
    description:
      'Change the cabinet\'s wood: species_id is a solid wood\'s id (spc_…). The face frame, the doors and the drawer and ' +
      'fixed fronts take it, and so do the slide supports, spacers and wooden runners. Glass keeps its own, and the ' +
      'case\'s sheet goods and the drawer boxes keep their own stock. A locked part keeps its wood, and the answer\'s ' +
      'note names it. Doors and fronts made later take the new wood. One step (one undo). Does nothing if it is that ' +
      'wood already. get_cabinet\'s wood is the wood it is now. Refused, in words, for an id that isn\'t a solid wood ' +
      '(the refusal lists them), or a piece with no face frame.',
    inputSchema: { ...model, species_id: z.string().describe('A solid wood\'s species id, like "spc_white_oak"') },
  }, async (args) => run('set_cabinet_wood', args, (m, _shop, ids) => {
    if (cabinetWoodOf(m) === null) return refuse(NO_FACE_FRAME)
    return solidWood(args.species_id) ?? setCabinetWood(m, args.species_id, ids)
  }, lockedWoodNote))

  // ── Hardware entries ──────────────────────────────────────────────────────
  // Thin adapters over lib/library.ts, the same service the Hardware page's routes use.

  // ── update_hardware_entry ─────────────────────────────────────────────────
  server.registerTool('update_hardware_entry', {
    description:
      'Change an entry on the Hardware shelf (list_library with shelf "hardware" gives the ids and each entry\'s ' +
      'figures): patch holds only the fields to change, like {"unit_cost": 6, "supplier": "Rockler"}. The fields are ' +
      'name, kind, what, mount, size [u, v, out] in inches, unit_cost, supplier, holes, and a slide\'s or a hinge\'s ' +
      'figures: slide {side_clear, top_clear, bottom_clear, back_clear, lengths, bottom_recess} and hinge {overlays, ' +
      'gap, counts, from_ends, cup_from_edge}. A slide or hinge sent is laid over the one the entry has, so ' +
      '{"slide": {"side_clear": 0.5}} changes that figure and keeps the rest (a list inside it, like lengths, is ' +
      'replaced whole); null takes it away. The key is the app\'s own and can\'t be set. A name renames the entry. ' +
      'No drawing changes: each keeps its own copy, and the change reaches the next door or drawer made. Refused, in ' +
      'words, if the entry would no longer be a hardware type. Returns the entry.',
    inputSchema: { library_id: z.string(), patch: z.record(z.unknown()) },
  }, async ({ library_id, patch }) => {
    try {
      const item = updateHardwareEntry(library_id, patch)
      auditLog.info({ tool: 'update_hardware_entry', library_id, patch, ok: item !== null }, 'mcp mutating call')
      return item ? { content: [text(item)] } : err(unknownItemMessage(library_id))
    } catch (e) {
      if (!(e instanceof LibraryError)) throw e
      auditLog.info({ tool: 'update_hardware_entry', library_id, patch, ok: false }, 'mcp mutating call')
      return err(e.message)
    }
  })

  // ── copy_hardware_entry ───────────────────────────────────────────────────
  server.registerTool('copy_hardware_entry', {
    description:
      'Copy an entry on the Hardware shelf as a new one of your own, called name: the way to add a slide or hinge ' +
      'from another maker, by copying the nearest and then changing its figures with update_hardware_entry. The ' +
      'entry copied is left as it is. Returns the new entry, with its id.',
    inputSchema: { library_id: z.string(), name: z.string() },
  }, async ({ library_id, name }) => {
    try {
      const item = copyHardwareEntry(library_id, name)
      auditLog.info({ tool: 'copy_hardware_entry', library_id, name, ok: item !== null, id: item?.id }, 'mcp mutating call')
      return item ? { content: [text(item)] } : err(unknownItemMessage(library_id))
    } catch (e) {
      if (!(e instanceof LibraryError)) throw e
      auditLog.info({ tool: 'copy_hardware_entry', library_id, name, ok: false }, 'mcp mutating call')
      return err(e.message)
    }
  })
}
