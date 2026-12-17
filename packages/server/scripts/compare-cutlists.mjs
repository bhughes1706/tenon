#!/usr/bin/env node
// The build 1 deploy rehearsal's check (R65): two Tenon servers, the build Brian has now (a0b11f2)
// on copy A of the database and the new build on copy B, compared model by model over their HTTP
// API. Read-only: it sends GET requests and nothing else. AGENT_HANDOFF.md "Deploying build 1"
// says how to start the two servers.
//
// For every model on either server it compares:
//   - the cut list, GET /api/models/:id/cutlist: each row's quantity, finished and rough sizes,
//     thickness, species, kind, board feet, area, machining notes and the boards in it; the
//     materials; the total cost; and the cut list's warnings;
//   - the rule errors. Neither build has a read-only route that gives them (a POST of an empty batch
//     to /api/models/:id/ops lists them, but commits a new rev), so the script takes the document
//     each server gives, GET /api/models/:id, and evaluates it with the core of the build that
//     served it (ModelSchema, then evaluateRules: what that server's edit pipeline reports as
//     rule_errors). --core-a and --core-b name each build's packages/core folder, built
//     (dist/index.js).
// And for every library item off the hardware shelf (GET /api/library, GET /api/library/:id), its
// rule errors the same way, so a shelved piece the new rules refuse is seen before Brian finds it.
// A library item only on A named as one of the three old starters is expected (seeding replaces an
// untouched one: check the start-up log says so), and an item only on B is a new starter: both are
// listed, not counted as differences.
//
// Usage:
//   node packages/server/scripts/compare-cutlists.mjs <base URL A> <base URL B> --core-a <dir> [--core-b <dir>]
// --core-b defaults to the packages/core beside this script. Exits 0 when nothing differs, 1 when
// anything does, 2 when it can't run (bad arguments, a core that won't load, a server that doesn't
// answer).

import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OLD_STARTERS = new Set(['Three-panel door', 'Shaker cabinet door', 'Slab door'])
const USAGE =
  'usage: node compare-cutlists.mjs <base URL A> <base URL B> --core-a <packages/core of build A> [--core-b <packages/core of build B>]\n' +
  '  e.g. node compare-cutlists.mjs http://127.0.0.1:3311 http://127.0.0.1:3312 --core-a C:/Users/FullC/tenon-rehearsal/a0b11f2/packages/core'

class CantRun extends Error {}

function parseArgs(argv) {
  const urls = []
  const cores = { a: null, b: path.resolve(HERE, '../../core') }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--core-a' || arg === '--core-b') {
      const dir = argv[++i]
      if (!dir) throw new CantRun(`${arg} needs a folder: a built packages/core`)
      cores[arg === '--core-a' ? 'a' : 'b'] = path.resolve(dir)
    } else if (arg === '--help' || arg === '-h') {
      console.log(USAGE)
      process.exit(0)
    } else if (arg.startsWith('--')) {
      throw new CantRun(`unknown option ${arg}`)
    } else {
      urls.push(arg.replace(/\/+$/, ''))
    }
  }
  if (urls.length !== 2) throw new CantRun(`give two base URLs (got ${urls.length})`)
  if (!cores.a) throw new CantRun("--core-a is required: build A's packages/core, so A's rule errors are A's own")
  return { a: urls[0], b: urls[1], cores }
}

async function loadCore(dir) {
  const entry = path.join(dir, 'dist', 'index.js')
  let core
  try {
    core = await import(pathToFileURL(entry).href)
  } catch (e) {
    throw new CantRun(`can't load the core at ${entry} (is it built?): ${e.message}`)
  }
  if (typeof core.evaluateRules !== 'function' || typeof core.ModelSchema?.safeParse !== 'function') {
    throw new CantRun(`${entry} has no evaluateRules or ModelSchema: is it @tenon/core?`)
  }
  return core
}

// One GET: { status, json } (json undefined when the body isn't JSON). A server that can't be
// reached stops the run.
async function get(base, route) {
  let res
  try {
    res = await fetch(base + route, { headers: { accept: 'application/json' } })
  } catch (e) {
    throw new CantRun(`${base}${route} did not answer: ${e.cause?.message ?? e.message}`)
  }
  const text = await res.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {
    json = undefined
  }
  return { status: res.status, json, text }
}

// A response as what it says, or why it isn't one.
const failure = (r) => `HTTP ${r.status}: ${r.json?.error ?? r.text.slice(0, 200)}`

// ── Rule errors ──────────────────────────────────────────────────────────────

// The rule errors a build's core gives a document, as "CODE: words", or the reason it can't read it.
function ruleErrors(core, doc) {
  const parsed = core.ModelSchema.safeParse(doc)
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'doc'}: ${i.message}`)
    return { unreadable: `its core can't read the document (${issues.join('; ')})` }
  }
  try {
    return { errors: core.evaluateRules(parsed.data).errors.map((e) => `${e.code}: ${e.msg}`) }
  } catch (e) {
    return { unreadable: `evaluateRules threw: ${e.message}` }
  }
}

const ruleText = (r) => (r.unreadable ? r.unreadable : `${r.errors.length}`)

// The lines that say how B's rule errors differ from A's; [] when they don't.
function ruleDiff(a, b) {
  if (a.unreadable || b.unreadable) {
    return a.unreadable === b.unreadable ? [] : [`rule errors: A ${ruleText(a)}; B ${ruleText(b)}`]
  }
  const { gone, added } = multisetDiff(a.errors, b.errors, (x) => x)
  if (gone.length === 0 && added.length === 0) return []
  return [`rule errors: A ${a.errors.length}, B ${b.errors.length}`, ...gone.map((e) => `  - ${e}`), ...added.map((e) => `  + ${e}`)]
}

// ── Cut lists ────────────────────────────────────────────────────────────────

const r6 = (x) => (typeof x === 'number' ? Math.round(x * 1e6) / 1e6 : x)
const dimsOf = (d) => (d ? [r6(d.l), r6(d.w), r6(d.t)] : null)

// Inches to the nearest 1/64, as the shop reads them; a size off the 1/64 grid also gets its decimal.
function inches(x) {
  const n = Math.round(x * 64)
  const whole = Math.floor(n / 64)
  let num = n - whole * 64
  let den = 64
  while (num > 0 && num % 2 === 0) {
    num /= 2
    den /= 2
  }
  const text = num === 0 ? `${whole}` : whole === 0 ? `${num}/${den}` : `${whole} ${num}/${den}`
  return `${text}″${Math.abs(x * 64 - n) > 1e-6 ? ` (${r6(x)})` : ''}`
}
const sizeText = (d) => (d ? `${inches(d.l)} × ${inches(d.w)} × ${inches(d.t)}` : '—')

// What a row is, for comparing: every field but the species' display name.
const rowKey = (row) =>
  JSON.stringify({
    qty: row.qty,
    finished: dimsOf(row.finished),
    rough: dimsOf(row.rough),
    thickness: row.thicknessLabel,
    species: row.species,
    kind: row.kind,
    boardFeet: r6(row.boardFeet),
    areaFt2: r6(row.areaFt2),
    notes: row.notes ?? [],
    boards: [...(row.boardIds ?? [])].sort(),
  })

// The items only in `a` and only in `b`, counting repeats.
function multisetDiff(a, b, key) {
  const left = new Map()
  for (const x of a) {
    const k = key(x)
    left.set(k, [...(left.get(k) ?? []), x])
  }
  const added = []
  for (const x of b) {
    const k = key(x)
    const same = left.get(k)
    if (same?.length) same.pop()
    else added.push(x)
  }
  return { gone: [...left.values()].flat(), added }
}

// The boards of a row by name, from the document the server gave.
function boardNames(doc, ids) {
  const names = new Map((doc?.boards ?? []).map((b) => [b.id, b.name]))
  return ids.map((id) => names.get(id) ?? id).join(', ')
}

function rowLines(sign, row, doc) {
  return [
    `  ${sign} ${row.qty} × ${boardNames(doc, row.boardIds ?? [])}: ${sizeText(row.finished)} finished, ` +
      `${sizeText(row.rough)} rough, ${row.speciesName} ${row.thicknessLabel}`.trimEnd() +
      `, ${r6(row.boardFeet)} bf`,
    ...(row.notes ?? []).map((n) => `        · ${n}`),
  ]
}

// The lines that say how cut list B differs from cut list A; [] when it doesn't.
function cutlistDiff(a, b, docA, docB) {
  const out = []
  const rows = multisetDiff(a.rows ?? [], b.rows ?? [], rowKey)
  if (rows.gone.length || rows.added.length) {
    out.push(`cut list rows: ${(a.rows ?? []).length} on A, ${(b.rows ?? []).length} on B; only on A (-), only on B (+):`)
    for (const row of rows.gone) out.push(...rowLines('-', row, docA))
    for (const row of rows.added) out.push(...rowLines('+', row, docB))
  }

  const materialKey = (m) =>
    JSON.stringify([m.species, m.kind, r6(m.netBoardFeet), r6(m.grossBoardFeet), r6(m.netAreaFt2), r6(m.grossAreaFt2), m.sheets, r6(m.cost)])
  const materials = multisetDiff(a.materials ?? [], b.materials ?? [], materialKey)
  const materialText = (m) =>
    `${m.speciesName}: ${r6(m.netBoardFeet)} bf net, ${r6(m.grossBoardFeet)} bf gross, ${r6(m.netAreaFt2)} ft² net, ${m.sheets} sheets, $${r6(m.cost)}`
  if (materials.gone.length || materials.added.length) {
    out.push('materials:', ...materials.gone.map((m) => `  - ${materialText(m)}`), ...materials.added.map((m) => `  + ${materialText(m)}`))
  }
  if (r6(a.totalCost) !== r6(b.totalCost)) out.push(`total cost: A $${r6(a.totalCost)}, B $${r6(b.totalCost)}`)

  const warning = (w) => `${w.code}: ${w.msg}`
  const warnings = multisetDiff((a.warnings ?? []).map(warning), (b.warnings ?? []).map(warning), (x) => x)
  if (warnings.gone.length || warnings.added.length) {
    out.push('cut list warnings:', ...warnings.gone.map((w) => `  - ${w}`), ...warnings.added.map((w) => `  + ${w}`))
  }
  return out
}

// ── The run ──────────────────────────────────────────────────────────────────

async function listOf(base, route) {
  const r = await get(base, route)
  if (r.status !== 200 || !Array.isArray(r.json)) throw new CantRun(`${base}${route}: ${failure(r)}`)
  return r.json
}

// One side's view of a model: its document, rule errors and cut list, or what went wrong.
async function modelOn(base, core, id) {
  const got = await get(base, `/api/models/${encodeURIComponent(id)}`)
  const doc = got.status === 200 ? got.json?.doc : undefined
  const cut = await get(base, `/api/models/${encodeURIComponent(id)}/cutlist`)
  return {
    doc,
    docError: got.status === 200 ? null : failure(got),
    rules: doc === undefined ? { unreadable: `no document (${failure(got)})` } : ruleErrors(core, doc),
    cutlist: cut.status === 200 ? cut.json : null,
    cutlistError: cut.status === 200 ? null : failure(cut),
  }
}

async function itemOn(base, core, id) {
  const got = await get(base, `/api/library/${encodeURIComponent(id)}`)
  if (got.status !== 200) return { unreadable: `no document (${failure(got)})` }
  return ruleErrors(core, got.json?.doc)
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const core = { a: await loadCore(args.cores.a), b: await loadCore(args.cores.b) }
  console.log(`A ${args.a}  (core ${args.cores.a})`)
  console.log(`B ${args.b}  (core ${args.cores.b})`)

  let differ = 0
  const say = (title, lines) => {
    if (lines.length === 0) return
    differ++
    console.log(`\n${title}`)
    for (const line of lines) console.log(`  ${line}`)
  }

  // Models.
  const modelsA = await listOf(args.a, '/api/models')
  const modelsB = await listOf(args.b, '/api/models')
  const names = new Map([...modelsA, ...modelsB].map((m) => [m.id, m.name]))
  const onA = new Set(modelsA.map((m) => m.id))
  const onB = new Set(modelsB.map((m) => m.id))
  const ids = [...names.keys()].sort()
  let modelsDiffer = 0
  for (const id of ids) {
    const title = `model ${id} "${names.get(id)}"`
    if (!onA.has(id) || !onB.has(id)) {
      say(title, [`only on ${onA.has(id) ? 'A' : 'B'}`])
      modelsDiffer++
      continue
    }
    const a = await modelOn(args.a, core.a, id)
    const b = await modelOn(args.b, core.b, id)
    const lines = []
    if (a.docError !== b.docError) lines.push(`document: A ${a.docError ?? 'ok'}; B ${b.docError ?? 'ok'}`)
    if (a.cutlist && b.cutlist) lines.push(...cutlistDiff(a.cutlist, b.cutlist, a.doc, b.doc))
    else if (a.cutlistError !== b.cutlistError) lines.push(`cut list: A ${a.cutlistError ?? 'ok'}; B ${b.cutlistError ?? 'ok'}`)
    lines.push(...ruleDiff(a.rules, b.rules))
    if (lines.length > 0) modelsDiffer++
    say(title, lines)
  }

  // Library items off the hardware shelf.
  const piecesOf = async (base) => (await listOf(base, '/api/library')).filter((i) => i.shelf !== 'hardware')
  const itemsA = await piecesOf(args.a)
  const itemsB = await piecesOf(args.b)
  const itemNames = new Map([...itemsA, ...itemsB].map((i) => [i.id, `${i.shelf} "${i.name}"`]))
  const libA = new Map(itemsA.map((i) => [i.id, i]))
  const libB = new Map(itemsB.map((i) => [i.id, i]))
  const listed = []
  let itemsDiffer = 0
  for (const id of [...itemNames.keys()].sort()) {
    const title = `library item ${id} ${itemNames.get(id)}`
    if (!libB.has(id)) {
      if (OLD_STARTERS.has(libA.get(id).name)) listed.push(`  only on A (an old starter seeding replaced): ${id} ${itemNames.get(id)}`)
      else {
        say(title, ['only on A: B lost it'])
        itemsDiffer++
      }
      continue
    }
    if (!libA.has(id)) {
      listed.push(`  only on B (a new starter): ${id} ${itemNames.get(id)}`)
      continue
    }
    const lines = ruleDiff(await itemOn(args.a, core.a, id), await itemOn(args.b, core.b, id))
    if (lines.length > 0) itemsDiffer++
    say(title, lines)
  }

  console.log(`\n${ids.length} models: ${modelsDiffer} differ. ${itemNames.size} library items off the hardware shelf: ${itemsDiffer} differ.`)
  if (listed.length > 0) console.log(['Listed, not counted:', ...listed.sort()].join('\n'))
  console.log(differ === 0 ? 'No differences.' : `${differ} with differences: read each above before deploying.`)
  return differ === 0 ? 0 : 1
}

main().then(
  (code) => process.exit(code),
  (e) => {
    if (e instanceof CantRun) {
      console.error(`compare-cutlists: ${e.message}\n${USAGE}`)
      process.exit(2)
    }
    console.error(e)
    process.exit(2)
  },
)
