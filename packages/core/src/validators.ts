import { z } from 'zod'
import type { Model } from './model.js'
import type { Board } from './board.js'
import { OpSchema } from './ops.js'
import type { Op } from './ops.js'
import { JOINT_PARAM_SCHEMAS } from './joint.js'
import type { Warning } from './common.js'
import { checkJointPrecondition } from './geometry/preconditions.js'
import { checkEdgeProfiles } from './geometry/edgeProfiles.js'
import { applyOpInPlace } from './apply.js'
import { evaluateRules, type RuleError } from './rules/evaluate.js'
import { blockRefusals, emptyOpeningRefusals, glassCornerRefusals } from './rules/blocks/validate.js'
import { boxesOf } from './rules/blockBoxes.js'
import {
  boardCopyRefusal,
  copyIdRefusals,
  hardwareBoardRefusal,
  jointCopyRefusal,
  jointParamRefusals,
  jointWords,
  knownNumbers,
  openingRefusals,
  placementRefusals,
  removeBoardRefusal,
  removeNumberRefusal,
  removeOpeningRefusal,
  setLinksRefusals,
  setNumberRefusal,
  transformRefusal,
  updateBoardRefusals,
  type Missing,
} from './rules/validate.js'
import { opNumber, scopeName, whichBlockWords } from './rules/scope.js'

export type ValidationResult = {
  ok: boolean
  errors: string[]
  warnings: Warning[]
  // Parsed ops with defaults filled — what the server should apply.
  // Empty unless ok.
  ops: Op[]
  // The rules evaluation's refusals, so the screen can offer a fix by code. Refused by the rules:
  // the new ones first (their strings, `${code}: ${msg}`, are `errors`), then any the model
  // already had, which never refuse a batch. Accepted: those the model had and still has.
  // Empty when the batch was refused before evaluating.
  rule_errors: RuleError[]
}

// The batch so far: the model with every accepted op applied (unevaluated), and the ids the
// batch made itself — the caller doesn't know them, so error messages never list them.
type Sim = {
  m: Model
  assigned: Set<string>
}

const refused = (errors: string[], rule_errors: RuleError[] = []): ValidationResult => ({
  ok: false,
  errors,
  warnings: [],
  ops: [],
  rule_errors,
})

// §4.2 validation pipeline. Accepts unknown[]: ops arrive as raw JSON from REST and MCP;
// parsing IS step 1.
//
// Referential checks run against a simulated model, updated as each op is checked with the
// same applier applyOps uses, so one batch may add a board and joint it in the same call —
// ops are transactional per call (§4.2). Entities created without an explicit id get
// server-assigned ids; later ops in the batch cannot reference those (the caller doesn't know
// the id yet). Then the whole batch is evaluated (rules/evaluate.ts): any rule refusal refuses
// it, and the joint preconditions read the evaluated boards.
export function validateOps(ops: unknown[], model: Model): ValidationResult {
  // Step 1 — schema. Every op is checked so the caller sees all shape errors at once.
  const errors: string[] = []
  const parsed: Op[] = []
  for (let i = 0; i < ops.length; i++) {
    const result = OpSchema.safeParse(ops[i])
    if (result.success) {
      parsed.push(result.data)
    } else {
      for (const issue of result.error.issues) {
        errors.push(`ops[${i}]: ${formatIssue(issue, ops[i])}`)
      }
    }
  }
  if (errors.length > 0) return refused(errors)

  // Step 2 — referential integrity, op by op. Stops at the first failing op:
  // past a failure the simulated state is no longer meaningful.
  const sim: Sim = { m: JSON.parse(JSON.stringify(model)), assigned: new Set() }
  const created: (string | undefined)[] = [] // per op: the id it made, if any
  for (let i = 0; i < parsed.length; i++) {
    const op = parsed[i]
    const opErrors = checkOp(op, sim)
    if (opErrors.length > 0) return refused(opErrors.map(e => `ops[${i}] (${op.op}): ${e}`))
    const ids: string[] = []
    applyOpInPlace(sim.m, op, ids)
    created.push(ids[0])
    const given = givenId(op)
    for (const id of ids) if (id !== given) sim.assigned.add(id)
  }

  // Ids a copy the rules make could come to have (rules/validate.ts): checked on the end of the
  // batch, as whether something makes copies may change within it.
  const givenAt = new Map<string, number>()
  parsed.forEach((op, i) => {
    const id = op.op === 'add_board' || op.op === 'add_joint' ? givenId(op) : undefined
    if (id !== undefined) givenAt.set(id, i)
  })
  const copyErrors = copyIdRefusals(model, sim.m, givenAt)
  if (copyErrors.length > 0) return refused(copyErrors)

  // The block records: what the batch leaves them naming has to be in the piece (rules/blocks).
  // Checked on the end of the batch, so one that takes a divider away and rewrites the block that
  // named it is as good in either order.
  const blockErrors = blockRefusals(model, sim.m)
  if (blockErrors.length > 0) return refused(blockErrors)

  // The rules: evaluate the batch's model as applyOps will. A refusal the batch brings refuses
  // the whole batch, with the RuleErrors beside their strings. One the model already had before
  // it (a document written before the rules refused it, or by an older engine) doesn't: else no
  // batch, not even its fix or an undo, could ever be accepted. Those stay in rule_errors, so
  // the screen keeps showing them.
  const evaluated = evaluateRules(sim.m)
  let ruleErrors: RuleError[] = []
  if (evaluated.errors.length > 0) {
    const { fresh, had } = splitByBefore(evaluated.errors, evaluateRules(model).errors)
    if (fresh.length > 0) return refused(fresh.map(e => `${e.code}: ${e.msg}`), [...fresh, ...had])
    ruleErrors = had
  }

  // A face frame's opening or a case's interior left with no room (a divider set past the part
  // across from it): nothing fills it for the rules to refuse, so it is refused here in their words.
  const empty = emptyOpeningRefusals(model, boxesOf(model), evaluated.model, (id) => evaluated.boxes[id])
  if (empty.length > 0) return refused(empty.map(e => `${e.code}: ${e.msg}`), [...empty, ...ruleErrors])

  // Rabbet-first glass (R23): every joint at its corners must take long-and-short shoulders, read
  // on the model as the rules leave it, where the joints have their sizes (rules/blocks).
  const cornerErrors = glassCornerRefusals(model, evaluated.model)
  if (cornerErrors.length > 0) return refused(cornerErrors, ruleErrors)

  // Step 3 — joint geometric preconditions (§4.2 step 3, §5 "Requires"). Hard-fails
  // an add_joint whose overlap can't support the type. Analytic core — no Manifold.
  // (Step 4, the Manifold display carve, runs in the web worker, not here — the
  // server returns warnings, not meshes; see docs/chunk9-design.md §"Why the worker".)
  //
  // NOTE: a move/update that invalidates an EXISTING joint (§2.4 #3) is no longer
  // soft-warned here — that lint is persistent state, not an op property, so it lives
  // in geometry/collision.ts recomputeWarnings(), which every model set re-runs
  // (client optimistic + server post-commit). Warning here too would double-emit.
  const step3errors = checkAddJointPreconditions(parsed, created, evaluated.model)
  if (step3errors.length > 0) return refused(step3errors, ruleErrors)

  return { ok: true, errors: [], warnings: [], ops: parsed, rule_errors: ruleErrors }
}

// The same refusal before and after a batch: same code, about the same boards, joints, numbers and
// blocks (its words may change — renaming a part rewords it). Counted, so a second refusal of the
// same kind on the same part is still new.
const ruleErrorKey = (e: RuleError): string =>
  `${e.code}|${[...(e.boards ?? [])].sort().join(',')}|${[...(e.joints ?? [])].sort().join(',')}|${[...(e.numbers ?? [])].sort().join(',')}` +
  (e.blocks?.length ? `|${[...e.blocks].sort().join(',')}` : '')

function splitByBefore(after: RuleError[], before: RuleError[]): { fresh: RuleError[]; had: RuleError[] } {
  const left = new Map<string, number>()
  for (const e of before) left.set(ruleErrorKey(e), (left.get(ruleErrorKey(e)) ?? 0) + 1)
  const fresh: RuleError[] = []
  const had: RuleError[] = []
  for (const e of after) {
    const n = left.get(ruleErrorKey(e)) ?? 0
    if (n > 0) {
      left.set(ruleErrorKey(e), n - 1)
      had.push(e)
    } else {
      fresh.push(e)
    }
  }
  return { fresh, had }
}

// The id an op gives for what it creates, if it gives one.
function givenId(op: Op): string | undefined {
  switch (op.op) {
    case 'add_board':
      return op.board.id
    case 'add_joint':
      return op.joint.id
    case 'group':
      return op.id
    case 'add_opening':
      return op.opening.id
    case 'add_hardware':
      return op.placement.id
    default:
      return undefined
  }
}

// Step 3 helper. Reads the evaluated model — rule-driven sizes and positions already in
// place, so a rail and the joint that sets its length can be added in one batch — and
// hard-checks each added joint against it.
function checkAddJointPreconditions(parsed: Op[], created: (string | undefined)[], model: Model): string[] {
  const boards = new Map<string, Board>(model.boards.map((b) => [b.id, b]))
  const joints = new Map(model.joints.map((j) => [j.id, j]))
  // Boards touched by add_board/update_board → the op index that last touched them, so an
  // edge-profile error (§3.5) can point back at the op that introduced it.
  const touched = new Map<string, number>()

  // Hard preconditions on newly added joints, evaluated against final batch geometry.
  const errors: string[] = []
  parsed.forEach((op, index) => {
    if (op.op === 'add_board' || op.op === 'update_board') {
      const id = op.op === 'add_board' ? created[index] : op.id
      if (id) touched.set(id, index)
      return
    }
    if (op.op !== 'add_joint') return
    const joint = joints.get(created[index] ?? '')
    if (!joint) return // removed later in the batch
    const a = boards.get(joint.a)
    const b = boards.get(joint.b)
    if (!a || !b) return // unreachable after step 2, but stay defensive
    const res = checkJointPrecondition(joint.type, a, b, joint.params as Record<string, unknown>)
    if (!res.ok) errors.push(`ops[${index}] (add_joint): ${res.reason}`)
  })

  // Hard edge-profile checks (§3.5) against final batch geometry, on every touched board.
  for (const [id, index] of touched) {
    const board = boards.get(id)
    if (!board) continue
    for (const msg of checkEdgeProfiles(board)) errors.push(`ops[${index}] (${parsed[index].op}): ${msg}`)
  }
  return errors
}

// The op names, derived from OpSchema so the teaching text can never drift from the
// actual union (add an op → it shows up in every "unknown op" rejection for free).
const OP_NAMES: string[] = OpSchema.options.map((o) => (o.shape.op as z.ZodLiteral<string>).value)

function formatIssue(issue: z.ZodIssue, raw?: unknown): string {
  // Unknown `op` value — the single most common Claude mistake (§11.4). Name the value
  // it sent and list every op it could have meant, so the next attempt converges instead
  // of guessing. zod's default discriminator message doesn't echo the received value.
  if (issue.code === z.ZodIssueCode.invalid_union_discriminator) {
    const got = (raw as { op?: unknown } | null | undefined)?.op
    const gotStr = typeof got === 'string' ? `'${got}'` : JSON.stringify(got)
    return `unknown op ${gotStr} — valid ops are: ${OP_NAMES.join(', ')}`
  }
  return issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message
}

// Errors must teach (§11.4): when an op references an id that isn't there, show the ids
// that ARE — Claude reads the rejection and retries against real ids rather than guessing.
// Capped so a large model doesn't dump hundreds of ids into one error string.
function known(ids: Iterable<string>, kind: string): string {
  const list = [...ids]
  if (list.length === 0) return `no ${kind}s exist in this model yet`
  if (list.length <= 10) return `existing ${kind} ids: ${list.join(', ')}`
  return `${list.length} ${kind}s exist — fetch the model (get_model) to list their ids`
}

// The ids the caller can name: not the rules' copies, nor ids this batch made itself.
const visible = (sim: Sim, items: { id: string; generated?: unknown }[]): string[] =>
  items.filter((x) => !x.generated && !sim.assigned.has(x.id)).map((x) => x.id)

const noBoard = (id: string, sim: Sim): string =>
  `board '${id}' does not exist — ${known(visible(sim, sim.m.boards), 'board')}. To reference a board you're ` +
  `adding in this same batch, give its add_board an explicit board.id: an omitted id is ` +
  `server-assigned and not visible to later ops in the batch.`

const noJoint = (id: string, sim: Sim): string =>
  `joint '${id}' does not exist — ${known(visible(sim, sim.m.joints), 'joint')}.`

const noGroup = (id: string, sim: Sim): string =>
  `group '${id}' does not exist — ${known(visible(sim, sim.m.groups), 'group')}.`

const noOpening = (id: string, sim: Sim): string =>
  `opening '${id}' does not exist — ${known(visible(sim, sim.m.openings), 'opening')}.`

const noHardware = (id: string, sim: Sim): string =>
  `hardware '${id}' does not exist — ${known(visible(sim, sim.m.hardware ?? []), 'hardware placement')}.`

const noBlock = (id: string, sim: Sim): string =>
  `block '${id}' does not exist — ${known(visible(sim, sim.m.blocks ?? []), 'block')}.`

const missing = (sim: Sim): Missing => (kind, id) =>
  kind === 'board' ? noBoard(id, sim) : kind === 'opening' ? noOpening(id, sim) : noBlock(id, sim)

const lockedMsg = (id: string, then: string): string =>
  `board '${id}' is locked — unlock it first with update_board {"locked": false}, then ${then}.`

// Checks one op against the simulated state (validateOps then applies it to the sim).
function checkOp(op: Op, sim: Sim): string[] {
  const m = sim.m
  const board = (id: string) => m.boards.find((b) => b.id === id)
  const joint = (id: string) => m.joints.find((j) => j.id === id)

  switch (op.op) {
    case 'add_board': {
      const id = op.board.id
      if (id !== undefined && board(id))
        return [`board '${id}' already exists — omit board.id to have the server assign a fresh one, or pick an id not already in use.`]
      return op.board.place ? placementRefusals(m, op.board.place, id, missing(sim)) : []
    }

    case 'update_board': {
      const b = board(op.id)
      if (!b) return [noBoard(op.id, sim)]
      const copy = boardCopyRefusal(m, b)
      if (copy) return [copy]
      // A locked board rejects edits — except the unlock patch itself, so it can
      // be freed again.
      if (b.locked && op.patch.locked !== false) {
        return [`board '${op.id}' is locked — unlock it first with an update_board patch {"locked": false} (that op may be earlier in this same batch), then apply your edit.`]
      }
      const refs = op.patch.place ? placementRefusals(m, op.patch.place, b.id, missing(sim)) : []
      return [...refs, ...updateBoardRefusals(m, b, op.patch)]
    }

    case 'transform_board': {
      const b = board(op.id)
      if (!b) return [noBoard(op.id, sim)]
      const copy = boardCopyRefusal(m, b)
      if (copy) return [copy]
      if (b.locked) return [lockedMsg(op.id, 'move it')]
      if (!op.pos && !op.rot)
        return ['transform_board needs pos or rot (or both) — supply a new position [x,y,z], a rotation [rx,ry,rz], or both.']
      return b.place ? [transformRefusal(m, b)] : []
    }

    case 'duplicate_board': {
      // The duplicate's id is server-assigned; a placed board's duplicate is free (apply.ts).
      const b = board(op.id)
      if (!b) return [noBoard(op.id, sim)]
      const copy = boardCopyRefusal(m, b)
      return copy ? [copy] : []
    }

    case 'remove_board': {
      const b = board(op.id)
      if (!b) return [noBoard(op.id, sim)]
      const copy = boardCopyRefusal(m, b)
      if (copy) return [copy]
      if (b.locked) return [lockedMsg(op.id, 'remove it')]
      // Joints referencing the board go with it (§4.1); parts that read it must be changed first.
      const inUse = removeBoardRefusal(m, b)
      return inUse ? [inUse] : []
    }

    case 'add_joint': {
      const errs: string[] = []
      const { id, a, b } = op.joint
      if (a === b) errs.push(`a joint's 'a' and 'b' must be different boards (both were '${a}') — set one side to the other board being joined.`)
      for (const side of a === b ? [a] : [a, b]) {
        const x = board(side)
        if (!x) errs.push(noBoard(side, sim))
        else {
          const copy = boardCopyRefusal(m, x)
          if (copy) errs.push(copy)
        }
      }
      if (id !== undefined && joint(id))
        errs.push(`joint '${id}' already exists — omit joint.id to have the server assign a fresh one, or pick an unused id.`)
      return errs
    }

    case 'update_joint': {
      const j = joint(op.id)
      if (!j) return [noJoint(op.id, sim)]
      const copy = jointCopyRefusal(m, j)
      if (copy) return [copy]
      // Per-type param validation: the patch schema alone can't know the joint
      // type, but we can — validate provided params against the type's schema.
      // A null clears a param (apply.ts): it must name one the type has (a typo'd name fails
      // loudly, §11.4), and only the values set are checked against the schema.
      if (op.patch.params !== undefined) {
        const paramSchema = JOINT_PARAM_SCHEMAS[j.type] as z.AnyZodObject
        const unknown = Object.entries(op.patch.params)
          .filter(([k, v]) => v === null && !(k in paramSchema.shape))
          .map(([k]) => k)
        if (unknown.length > 0) {
          const valid = Object.keys(paramSchema.shape).join(', ')
          return unknown.map(
            k =>
              `patch.params (joint type '${j.type}'): unknown param '${k}' on ${jointWords(m, j)} — a ` +
              `${j.type.replace(/_/g, ' ')} joint's params are ${valid}. A null clears one of those back to its default.`,
          )
        }
        const setting = Object.fromEntries(Object.entries(op.patch.params).filter(([, v]) => v !== null && v !== undefined))
        const result = paramSchema.partial().safeParse(setting)
        if (!result.success) {
          return result.error.issues.map(
            issue => `patch.params (joint type '${j.type}'): ${formatIssue(issue)}`,
          )
        }
        return jointParamRefusals(m, j, op.patch.params)
      }
      return []
    }

    case 'remove_joint': {
      const j = joint(op.id)
      if (!j) return [noJoint(op.id, sim)]
      const copy = jointCopyRefusal(m, j)
      return copy ? [copy] : []
    }

    case 'group': {
      const errs: string[] = []
      for (const memberId of op.member_ids) {
        const x = board(memberId)
        if (!x) errs.push(noBoard(memberId, sim))
        else {
          const copy = boardCopyRefusal(m, x)
          if (copy) errs.push(copy)
        }
      }
      if (op.id !== undefined && m.groups.some((g) => g.id === op.id))
        errs.push(`group '${op.id}' already exists — omit id to have the server assign a fresh one, or pick an unused id.`)
      return errs
    }

    case 'ungroup':
      return m.groups.some((g) => g.id === op.group_id) ? [] : [noGroup(op.group_id, sim)]

    case 'set_model_meta':
      return []

    // ── The rules layer ──────────────────────────────────────────────────────

    case 'set_piece_size':
      return []

    case 'set_number': {
      const r = setNumberRefusal(m, op)
      return r ? [r] : []
    }

    case 'remove_number': {
      // The number the op names: the block's when it gives one (null: the piece's own), else the one
      // with that name (rules/scope.ts).
      const target = opNumber(m, op.name, op.block)
      if ('several' in target) return [whichBlockWords(m, target.several, 'remove')]
      if (!target.number) {
        return op.block === undefined
          ? [`the piece has no number named ${op.name} — ${knownNumbers(m)}.`]
          : [`${scopeName(m, op.block)} has no number named ${op.name} of its own — ${knownNumbers(m)}.`]
      }
      const r = removeNumberRefusal(m, target.number)
      return r ? [r] : []
    }

    case 'set_placement': {
      const b = board(op.id)
      if (!b) return [noBoard(op.id, sim)]
      const copy = boardCopyRefusal(m, b)
      if (copy) return [copy]
      if (b.locked) return [lockedMsg(op.id, 'change its placement')]
      return op.place ? placementRefusals(m, op.place, b.id, missing(sim)) : []
    }

    case 'set_links': {
      if (op.target.startsWith('brd_')) {
        const b = board(op.target)
        if (!b) return [noBoard(op.target, sim)]
        const copy = boardCopyRefusal(m, b)
        if (copy) return [copy]
        if (b.locked) return [lockedMsg(op.target, 'change its links')]
        return setLinksRefusals(m, { kind: 'board', board: b }, op.links)
      }
      const j = joint(op.target)
      if (!j) return [noJoint(op.target, sim)]
      const copy = jointCopyRefusal(m, j)
      if (copy) return [copy]
      return setLinksRefusals(m, { kind: 'joint', joint: j }, op.links)
    }

    case 'add_opening': {
      const id = op.opening.id
      if (id !== undefined && m.openings.some((o) => o.id === id))
        return [`opening '${id}' already exists — omit opening.id to have the server assign a fresh one, or pick an unused id.`]
      return openingRefusals(m, op.opening, missing(sim))
    }

    case 'remove_opening': {
      const o = m.openings.find((x) => x.id === op.id)
      if (!o) return [noOpening(op.id, sim)]
      const r = removeOpeningRefusal(m, o)
      return r ? [r] : []
    }

    case 'add_hardware': {
      const id = op.placement.id
      if (id !== undefined && (m.hardware ?? []).some((h) => h.id === id))
        return [`hardware '${id}' already exists — omit placement.id to have the server assign a fresh one, or pick an unused id.`]
      const r = hardwareBoardRefusal(m, op.placement.on, missing(sim))
      return r ? [r] : []
    }

    case 'update_hardware': {
      if (!(m.hardware ?? []).some((h) => h.id === op.id)) return [noHardware(op.id, sim)]
      if (op.patch.on === undefined) return []
      const r = hardwareBoardRefusal(m, op.patch.on, missing(sim))
      return r ? [r] : []
    }

    case 'remove_hardware':
      return (m.hardware ?? []).some((h) => h.id === op.id) ? [] : [noHardware(op.id, sim)]

    // What the record names is checked when the batch ends (blockRefusals), so a batch may add
    // the boards and write the block over them in any order.
    case 'set_block':
      return []

    case 'remove_block':
      return (m.blocks ?? []).some((b) => b.id === op.id) ? [] : [noBlock(op.id, sim)]
  }

  // Exhaustiveness guard — fails to compile if an op type is added to OpSchema
  // without a case above ("strict" does not include noImplicitReturns).
  return assertNever(op)
}

function assertNever(x: never): never {
  throw new Error(`unhandled op: ${JSON.stringify(x)}`)
}
