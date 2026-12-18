// The designer screen for component tests: the app's own routes, stores and engine, on a fake
// server. Only the network is replaced. `fetch` answers from models, a job, a library (its hardware
// entries edited and copied as the Hardware page does), species, settings and the shop's How I build
// defaults held here, the way packages/server answers, and
// `EventSource` is a stand-in that
// `api.emit` pushes server events through. Not a test file.
//
// Each request lands on a vi.fn named after the client function that makes it (`api.applyModelOps`
// for POST /api/models/:id/ops, `api.createModel` for POST /api/models, …), called with that
// function's arguments. Assert on them, or give one a one-off answer with mockImplementationOnce
// or mockRejectedValueOnce. A rejection with an Error is the server refusing (status 400, its
// message the `error` text; an HttpError gives another status); a TypeError makes `fetch` itself
// fail, as a dropped connection does.
//
// The screen's chunk and the piece load asynchronously: await a `findBy…` (or `waitFor`) before
// the first assertion. A post a test holds back must be let go before the test ends: the store
// sends each piece's posts one after another, so a held one would hold up the next test's.

import { afterEach, vi, type Mock } from 'vitest'
import { act, render } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import {
  applyOps,
  buildStarterPieces,
  evaluateRules,
  extractDoor,
  HardwareTypeSchema,
  isDoorBlock,
  makeEmptyModel,
  makeLibraryId,
  makeModelId,
  SETTINGS_DEFAULTS,
  ShopDefaultsSchema,
  SHOP_DEFAULTS,
  STARTER_HARDWARE,
  validateOps,
} from '@tenon/core'
import type { Model, Op, OpResult, ShopDefaults } from '@tenon/core'
import { routes } from '../../router.js'
import { useModelStore } from '../../lib/modelStore.js'
import type { ShopPatch } from '../../lib/howIBuildApi.js'
import type { ModelRow } from '../../lib/modelApi.js'
import type { Hardware, JobDetail, ModelMeta } from '../../lib/jobsApi.js'
import type { LibraryItem, LibrarySummary } from '../../lib/libraryApi.js'
import type { Species } from '../../lib/speciesApi.js'
import { resetSpecies } from '../../lib/speciesApi.js'
import { resetCabinetSources } from '../../lib/useCabinetSources.js'
import { resetHowIBuild } from '../../lib/useHowIBuild.js'
import type { Settings } from '../../lib/api.js'
import { useScreenStore } from '../screenStore.js'

// The two woods the starter doors use (white oak tan 10.5 / rad 5.6, black cherry tan 7.1 / rad
// 3.7; both solid, $6.50 a board foot), as GET /api/species lists them.
export const HARNESS_SPECIES: Species[] = [
  { id: 'spc_white_oak', common_name: 'White Oak', shrink_tan_pct: 10.5, shrink_rad_pct: 5.6 },
  { id: 'spc_black_cherry', common_name: 'Black Cherry', shrink_tan_pct: 7.1, shrink_rad_pct: 3.7 },
].map((w) => ({ ...w, botanical: null, kind: 'solid' as const, cost_bf: 6.5, thicknesses: [] }))

// Those two, the drawer wood and the sheet goods How I build's defaults name (server migrations 001
// and 008), for a test of How I build's stock that hands them in (renderScreen's `species`). The
// designer's own tests keep to the two woods, so their cut lists are as they were.
const sheet = (id: string, common_name: string, cost_bf: number, thickness: string): Species => ({
  id, common_name, botanical: null, kind: 'sheet', cost_bf, thicknesses: [thickness], shrink_tan_pct: null, shrink_rad_pct: null,
})
export const HARNESS_SHOP_SPECIES: Species[] = [
  ...HARNESS_SPECIES,
  { id: 'spc_hard_maple', common_name: 'Hard Maple', botanical: null, kind: 'solid', cost_bf: 6, thicknesses: [], shrink_tan_pct: 9.9, shrink_rad_pct: 4.8 },
  sheet('spc_bb_ply_12', 'Baltic Birch Ply 1/2"', 55, '1/2'),
  sheet('spc_bb_ply_34', 'Baltic Birch Ply 3/4"', 70, '3/4'),
  sheet('spc_mdf_34', 'MDF 3/4"', 45, '3/4'),
  sheet('spc_ply_14', 'Plywood 1/4"', 35, '1/4'),
]

// The settings table's defaults (seasonal_mc_swing 4), as GET /api/settings returns them.
export const HARNESS_SETTINGS: Settings = {
  ...(SETTINGS_DEFAULTS as Omit<Settings, 'default_deposit_pct'>),
  snap_grid: 0.0625,
  fraction_precision: 16,
  default_deposit_pct: null,
}

// A server refusal with a status other than 400.
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export interface HarnessJob {
  id: string
  title: string
  models: ModelMeta[]
}

export interface MockedApis {
  docs: Map<string, Model> // the server's models, by id
  items: Map<string, LibraryItem> // the server's library, by id
  // modelApi
  fetchModelRow: Mock<(id: string) => Promise<ModelRow>>
  applyModelOps: Mock<(id: string, expected_rev: number, ops: Op[]) => Promise<OpResult>>
  // jobsApi
  getJob: Mock<(id: string) => Promise<JobDetail>>
  getJobs: Mock<() => Promise<JobDetail[]>>
  getHardware: Mock<(jobId: string) => Promise<Hardware[]>> // the job page's hardware list: none
  createModel: Mock<(data: { name: string; job_id?: string; from_library_id?: string }) => Promise<ModelMeta>>
  updateModelMeta: Mock<(id: string, patch: { name?: string; job_id?: string | null }) => Promise<ModelMeta>>
  deleteModel: Mock<(id: string) => Promise<void>>
  // libraryApi
  listLibrary: Mock<(shelf?: string) => Promise<LibrarySummary[]>>
  getLibraryItem: Mock<(id: string) => Promise<LibraryItem>>
  saveToLibrary: Mock<(body: { shelf: string; name: string; model_id: string; replace_id?: string; block_id?: string }) => Promise<LibraryItem>>
  // PUT /api/library/:id/hardware and POST /api/library/:id/copy: a hardware entry's fields changed
  // (merged one level: a slide or a hinge figure by figure; key refused) and a copy of one, named.
  updateHardwareEntry: Mock<(id: string, patch: Record<string, unknown>) => Promise<LibraryItem>>
  copyHardwareEntry: Mock<(id: string, name: string) => Promise<LibraryItem>>
  // speciesApi (cached for the test file after its first answer) and api
  getSpecies: Mock<() => Promise<Species[]>>
  getSettings: Mock<() => Promise<Settings>>
  // howIBuildApi: the shop's defaults. PUT merges a partial into the saved set (a section's own
  // settings one by one), as the server does, and gives the saved whole back.
  getHowIBuild: Mock<() => Promise<ShopDefaults>>
  putHowIBuild: Mock<(patch: ShopPatch) => Promise<ShopDefaults>>
  // A server event to every open EventSource, e.g. emit('model_changed', { id, rev }).
  emit(type: string, data: unknown): void
  // Another writer (Claude, another window) sends a batch: the server applies it to the piece and
  // announces the new rev, and the screen refetches. Returns the server's new model.
  serverEdit(ops: unknown[], id?: string): Promise<Model>
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const notFound = () => new HttpError(404, 'not found')

// ── The event stream ─────────────────────────────────────────────────────────

class FakeEventSource {
  static open = new Set<FakeEventSource>()
  private listeners = new Map<string, Set<(ev: MessageEvent) => void>>()
  constructor(readonly url: string) {
    FakeEventSource.open.add(this)
  }
  addEventListener(type: string, fn: (ev: MessageEvent) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type)!.add(fn)
  }
  removeEventListener(type: string, fn: (ev: MessageEvent) => void): void {
    this.listeners.get(type)?.delete(fn)
  }
  close(): void {
    FakeEventSource.open.delete(this)
  }
  push(type: string, data: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) fn(new MessageEvent(type, { data: JSON.stringify(data) }))
  }
}

// ── The library the server seeds: the starter doors and cabinets, and the starter hardware ─────

const STAMP = '2026-12-15T00:00:00.000Z'
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

// The starters, built once for the test file (each test's server gets its own copy): the nine doors
// and five cabinets, from How I build's defaults, each with its starter_key, as the server seeds them.
let seeded: LibraryItem[] | null = null
function starterItems(): LibraryItem[] {
  seeded ??= [
    ...buildStarterPieces().map(({ shelf, key, name, doc }) => ({
      id: `lib_${slug(name)}`, shelf, name, doc, thumbnail: null, created_at: STAMP, updated_at: STAMP, starter_key: key,
    })),
    // By key: the two concealed hinges share a kind.
    ...STARTER_HARDWARE.map((type) => ({
      id: `lib_hw_${type.key ?? type.kind}`, shelf: 'hardware', name: type.name, doc: type, thumbnail: null, created_at: STAMP, updated_at: STAMP,
      starter_key: type.key ?? null,
    })),
  ]
  return clone(seeded)
}

const summaryOf = ({ doc, ...item }: LibraryItem): LibrarySummary =>
  item.shelf === 'hardware' ? { ...item, hardware_type: doc as LibrarySummary['hardware_type'] } : item

// Door `blockId` of `model` as a door on its own, named `name`, as the server's saveToLibrary keeps one
// (lib/library.ts doorOut and lib/shelvedDoc.ts): refused in its words when the piece has no such door.
function doorOut(model: Model, blockId: string, name: string): Model {
  const block = (model.blocks ?? []).find((b) => b.id === blockId)
  if (!block || !isDoorBlock(block)) throw new Error(`That piece has no door ${blockId}.`)
  const door = extractDoor(model, blockId, makeModelId(), name)
  return {
    ...door,
    boards: door.boards.filter((b) => b.generated == null),
    joints: door.joints.filter((j) => j.generated == null),
    rev: 0,
    piece: door.piece && { ...door.piece, from: null },
  }
}

// ── The fake server ──────────────────────────────────────────────────────────

type Reply = { ok: boolean; status: number; json: () => Promise<unknown> }
const reply = (status: number, body?: unknown): Reply => ({ ok: status >= 200 && status < 300, status, json: async () => body })

function makeApis(model: Model, opts: { job?: HarnessJob; library?: LibrarySummary[]; shop?: ShopDefaults; shopWait?: Promise<unknown>; species?: Species[] }): MockedApis {
  const docs = new Map<string, Model>([[model.id, clone(model)]])
  // Each piece's row's job_id: the job's pieces are in it (put their docs in `api.docs` to open them).
  const jobOf = new Map<string, string | null>([[model.id, opts.job?.id ?? null]])
  for (const m of opts.job?.models ?? []) jobOf.set(m.id, opts.job!.id)
  const job = opts.job ? { ...opts.job, models: [...opts.job.models] } : null
  const items = new Map(starterItems().map((i) => [i.id, i]))
  const listing = opts.library ? [...opts.library] : [...items.values()].map(summaryOf)
  let shop: ShopDefaults = clone(opts.shop ?? SHOP_DEFAULTS)

  const metaOf = (doc: Model): ModelMeta => ({
    id: doc.id, job_id: jobOf.get(doc.id) ?? null, name: doc.name, rev: doc.rev, thumbnail: null, created_at: STAMP, updated_at: STAMP,
  })
  const jobDetail = (): JobDetail => ({
    id: job!.id, title: job!.title, client_id: null, status: 'in_progress', deposit_pct: null, deposit_paid_at: null,
    payment_status: 'unpaid', due_date: null, created_at: STAMP, updated_at: STAMP,
    notes: [], time_logs: [], photos: [], models: job!.models,
  })
  const docOf = (id: string): Model => {
    const doc = docs.get(id)
    if (!doc) throw notFound()
    return doc
  }

  // A hardware entry, and one kept: in the items and in the listing, in place or at its end.
  const hardwareItem = (id: string): LibraryItem => {
    const item = items.get(id)
    if (!item) throw notFound()
    if (item.shelf !== 'hardware') throw new Error('Only a hardware entry can be changed this way.')
    return item
  }
  const hardwareType = (input: unknown) => {
    const parsed = HardwareTypeSchema.safeParse(input)
    if (!parsed.success) throw new Error(`hardware_type is not a hardware type — ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`)
    return parsed.data
  }
  const keep = (item: LibraryItem): LibraryItem => {
    items.set(item.id, item)
    const at = listing.findIndex((i) => i.id === item.id)
    if (at >= 0) listing[at] = summaryOf(item)
    else listing.push(summaryOf(item))
    return clone(item)
  }

  const api: MockedApis = {
    docs,
    items,
    fetchModelRow: vi.fn(async (id: string) => {
      const doc = docOf(id)
      return { ...metaOf(doc), doc: clone(doc) }
    }),
    // POST /api/models/:id/ops: 409 for a stale expected_rev, 422 for a batch the engine refuses,
    // otherwise applied, stored and announced on the event stream (the screen's own-write echo).
    applyModelOps: vi.fn(async (id: string, expectedRev: number, ops: Op[]): Promise<OpResult> => {
      const doc = docs.get(id)
      if (!doc) return { error: 'not found' } as unknown as OpResult
      const turnedDown = (errors: string[], rule_errors: OpResult['rule_errors'] = []): OpResult =>
        ({ ok: false, rev: doc.rev, applied: [], warnings: [], errors, rule_errors })
      if (expectedRev !== doc.rev) return turnedDown([`rev conflict: you sent expected_rev ${expectedRev}, the model is at rev ${doc.rev}`])
      const v = validateOps(ops, doc)
      if (!v.ok) return turnedDown(v.errors, v.rule_errors)
      const next = applyOps(doc, v.ops).model
      docs.set(id, next)
      api.emit('model_changed', { id, rev: next.rev })
      return { ok: true, rev: next.rev, applied: [], warnings: [], errors: [], rule_errors: [] }
    }),
    getJob: vi.fn(async (id: string) => {
      if (!job || job.id !== id) throw notFound()
      return jobDetail()
    }),
    getJobs: vi.fn(async () => (job ? [jobDetail()] : [])),
    getHardware: vi.fn(async (id: string) => {
      if (!job || job.id !== id) throw notFound()
      return []
    }),
    // POST /api/models: an empty model, or the job's own copy of a library piece.
    createModel: vi.fn(async ({ name, job_id, from_library_id }) => {
      const id = makeModelId()
      let doc = makeEmptyModel(id, name)
      if (from_library_id) {
        const item = items.get(from_library_id)
        if (!item) throw notFound()
        doc = { ...clone(item.doc as Model), id, name, rev: 0 }
        if (doc.piece) doc.piece.from = { library_id: item.id, name: item.name }
        doc = evaluateRules(doc).model
      }
      docs.set(id, doc)
      jobOf.set(id, job_id ?? null)
      if (job && job_id === job.id) job.models.push(metaOf(doc))
      return metaOf(doc)
    }),
    updateModelMeta: vi.fn(async (id: string, patch: { name?: string; job_id?: string | null }) => {
      const doc = docOf(id)
      if (patch.name !== undefined) docs.set(id, { ...doc, name: patch.name })
      if (patch.job_id !== undefined) jobOf.set(id, patch.job_id)
      return metaOf(docOf(id))
    }),
    deleteModel: vi.fn(async (id: string) => {
      docOf(id)
      docs.delete(id)
      if (job) job.models = job.models.filter((m) => m.id !== id)
    }),
    listLibrary: vi.fn(async (shelf?: string) => listing.filter((i) => !shelf || i.shelf === shelf)),
    getLibraryItem: vi.fn(async (id: string) => {
      const item = items.get(id)
      if (!item) throw notFound()
      return item
    }),
    saveToLibrary: vi.fn(async ({ shelf, name, model_id, replace_id, block_id }) => {
      // With block_id, that door of the piece alone, taken out of it (core's extractDoor) and kept as a
      // shelf keeps a piece (no generated copies, rev 0, from nothing), as the server's saveToLibrary does.
      const doc = block_id ? doorOut(docOf(model_id), block_id, name) : clone(docOf(model_id))
      // Whatever he saves is his own: no built-in starter, and one saved over is no longer one.
      const item: LibraryItem = { id: replace_id ?? makeLibraryId(), shelf, name, doc, thumbnail: null, created_at: STAMP, updated_at: STAMP, starter_key: null }
      items.set(item.id, item)
      const at = listing.findIndex((i) => i.id === item.id)
      if (at >= 0) listing[at] = summaryOf(item)
      else listing.push(summaryOf(item))
      return item
    }),
    // As the server's updateHardwareEntry and copyHardwareEntry (lib/library.ts): only a hardware entry;
    // the whole checked as a hardware type, nothing kept when it isn't.
    updateHardwareEntry: vi.fn(async (id: string, patch: Record<string, unknown>) => {
      const item = hardwareItem(id)
      if ('key' in patch) throw new Error("An entry's key is the app's own: it tells a starter entry from one of yours, so it isn't yours to set. Leave key out.")
      const stored = item.doc as Record<string, unknown>
      const merged: Record<string, unknown> = { ...stored }
      for (const [field, value] of Object.entries(patch)) {
        const there = stored[field]
        merged[field] = isObject(value) && isObject(there) ? { ...there, ...value } : value
      }
      const doc = hardwareType({ ...merged, key: item.starter_key ?? null })
      return keep({ ...item, name: 'name' in patch ? doc.name : item.name, doc })
    }),
    copyHardwareEntry: vi.fn(async (id: string, name: string) => {
      const item = hardwareItem(id)
      if (typeof name !== 'string' || !name.trim()) throw new Error('name is required: say what to call this on the shelf.')
      const doc = hardwareType({ ...(item.doc as Record<string, unknown>), name: name.trim(), key: null })
      return keep({ ...item, id: makeLibraryId(), name: name.trim(), doc, starter_key: null })
    }),
    getSpecies: vi.fn(async () => opts.species ?? HARNESS_SPECIES),
    getSettings: vi.fn(async () => HARNESS_SETTINGS),
    getHowIBuild: vi.fn(async () => {
      await opts.shopWait // a test that holds the first read (or fails it) hands in a promise
      return clone(shop)
    }),
    putHowIBuild: vi.fn(async (patch: ShopPatch) => {
      const merged = {
        joints: { ...shop.joints, ...patch.joints },
        doors: { ...shop.doors, ...patch.doors },
        cases: { ...shop.cases, ...patch.cases },
        drawers: { ...shop.drawers, ...patch.drawers },
      }
      const parsed = ShopDefaultsSchema.safeParse(merged)
      if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' '))
      shop = parsed.data
      return clone(shop)
    }),
    emit(type, data) {
      for (const source of [...FakeEventSource.open]) source.push(type, data)
    },
    async serverEdit(ops, id = model.id) {
      const doc = docOf(id)
      const v = validateOps(ops, doc)
      if (!v.ok) throw new Error(`the server refused the batch: ${v.errors.join('; ')}`)
      const next = applyOps(doc, v.ops).model
      docs.set(id, next)
      await act(async () => {
        api.emit('model_changed', { id, rev: next.rev })
        await new Promise((resolve) => setTimeout(resolve, 0)) // the refetch lands
      })
      return next
    },
  }

  return api
}

// The routes the client calls, to the vi.fn that stands for each.
async function route(api: MockedApis, url: string, init?: RequestInit): Promise<Reply> {
  const method = init?.method ?? 'GET'
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
  const { pathname: path, searchParams } = new URL(url, 'http://tenon.test')
  const m = (re: RegExp) => path.match(re)
  let hit: RegExpMatchArray | null
  try {
    if ((hit = m(/^\/api\/models\/([^/]+)\/ops$/)) && method === 'POST') {
      const result = await api.applyModelOps(hit[1], body.expected_rev, body.ops)
      return reply(result.ok ? 200 : Array.isArray(result.errors) ? 422 : 404, result)
    }
    if ((hit = m(/^\/api\/models\/([^/]+)$/))) {
      if (method === 'GET') return reply(200, await api.fetchModelRow(hit[1]))
      if (method === 'PATCH') return reply(200, await api.updateModelMeta(hit[1], body))
      if (method === 'DELETE') return reply(204, await api.deleteModel(hit[1]))
    }
    if (path === '/api/models' && method === 'POST') return reply(201, await api.createModel(body))
    if (path === '/api/jobs' && method === 'GET') return reply(200, await api.getJobs())
    if ((hit = m(/^\/api\/jobs\/([^/]+)$/)) && method === 'GET') return reply(200, await api.getJob(hit[1]))
    if ((hit = m(/^\/api\/jobs\/([^/]+)\/hardware$/)) && method === 'GET') return reply(200, await api.getHardware(hit[1]))
    if (path === '/api/library' && method === 'GET') return reply(200, await api.listLibrary(searchParams.get('shelf') ?? undefined))
    if (path === '/api/library' && method === 'POST') return reply(201, await api.saveToLibrary(body))
    if ((hit = m(/^\/api\/library\/([^/]+)$/)) && method === 'GET') return reply(200, await api.getLibraryItem(hit[1]))
    if ((hit = m(/^\/api\/library\/([^/]+)\/hardware$/)) && method === 'PUT') return reply(200, await api.updateHardwareEntry(hit[1], body.hardware_type))
    if ((hit = m(/^\/api\/library\/([^/]+)\/copy$/)) && method === 'POST') return reply(201, await api.copyHardwareEntry(hit[1], body.name))
    if (path === '/api/species' && method === 'GET') return reply(200, await api.getSpecies())
    if (path === '/api/settings' && method === 'GET') return reply(200, await api.getSettings())
    if (path === '/api/how-i-build' && method === 'GET') return reply(200, await api.getHowIBuild())
    if (path === '/api/how-i-build' && method === 'PUT') return reply(200, await api.putHowIBuild(body))
    return reply(404, { error: 'not found' })
  } catch (e) {
    if (e instanceof TypeError) throw e // the network itself failed
    const status = e instanceof HttpError ? e.status : 400
    return reply(status, { error: e instanceof Error ? e.message : String(e) })
  }
}

// ── Rendering ────────────────────────────────────────────────────────────────

const initialModelStore = useModelStore.getState()
const initialScreen = useScreenStore.getState()
let router: ReturnType<typeof createMemoryRouter> | null = null
let ownSpecies = false // the last screen's species were a test's own

afterEach(() => {
  router?.dispose()
  router = null
  FakeEventSource.open.clear()
  vi.unstubAllGlobals()
})

// Opens `model` in the designer at /designer/:id (or `path`), with the app's providers and routes
// around it. `job` holds the piece (its row's job_id) and lists the job's pieces; `library` is the
// shelf listing (default: the starters and starter hardware the server seeds); `shop` is the saved
// How I build set (default: the standard defaults); `shopWait` holds every read of it until it settles
// (a rejection fails them); `species` is GET /api/species (default: the two woods).
export function renderScreen(
  model: Model,
  opts: { job?: HarnessJob; library?: LibrarySummary[]; path?: string; shop?: ShopDefaults; shopWait?: Promise<unknown>; species?: Species[] } = {},
): { user: UserEvent; api: MockedApis; router: ReturnType<typeof createMemoryRouter> } {
  useModelStore.setState(initialModelStore, true)
  useScreenStore.setState(initialScreen, true)
  resetHowIBuild()
  resetCabinetSources()
  // The app reads the species once; a test that hands in its own, and the one after it, read them afresh.
  if (opts.species || ownSpecies) resetSpecies()
  ownSpecies = opts.species !== undefined
  localStorage.clear()

  const api = makeApis(model, opts)
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => route(api, url, init)))
  vi.stubGlobal('EventSource', FakeEventSource)

  router = createMemoryRouter(routes, { initialEntries: [opts.path ?? `/designer/${model.id}`] })
  const user = userEvent.setup()
  render(<RouterProvider router={router} />)
  return { user, api, router }
}
