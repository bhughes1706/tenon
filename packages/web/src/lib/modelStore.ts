import { create } from 'zustand'
import type { Model, Op, OpResult, Warning, Board, EdgeProfile, RuleError } from '@tenon/core'
import { makeBoardId, makeGroupId, validateOps } from '@tenon/core'
import { paintOp } from './routerApply.js'
import type { Arris } from '../viewport/arrisPick.js'
import { fetchModel, fetchModelRow, applyModelOps } from './modelApi.js'
import { applyOpsLocal, duplicateOps, invertOps } from './clientOps.js'
// Collision lint is now core (chunk 9): the same analytic pass runs here for instant
// optimistic feedback and on the server, which returns the authoritative warnings in
// OpResult.warnings — adopted on the ok branch below (no flicker, identical code).
import { recomputeWarnings } from '@tenon/core'
import type { ViewportScene } from './syncViewportTheme.js'
import type { CommandContext } from './registry.js'
// Type-only — the value (THREE) never lands in this module's bundle. Carved
// geometries are built in geometryClient, which the store reaches only via a
// dynamic import() inside evaluateGeometry (keeps THREE + the worker out of the
// main jobs/photos bundle).
import type { BufferGeometry } from 'three'

export type ViewportMode = 'select' | 'add' | 'measure' | 'router'
export type GizmoMode = 'translate' | 'rotate'
export type DesignerPanel = 'outliner' | 'lint' | 'cutlist' | null
export type ViewPreset = 'iso' | 'front' | 'top' | 'right'

interface UndoEntry {
  forward: Op[]
  inverse: Op[]
}

// A piece's undo and redo, kept while another piece is open: given back when it opens again at
// the rev they were left at (anything else has moved the piece on, so they no longer fit it).
interface History {
  rev: number
  undo: UndoEntry[]
  redo: UndoEntry[]
}

// Each stack keeps the latest steps only.
const HISTORY_CAP = 80

// What the engine said when it refused an edit: on this side before posting, or on the server's
// after (the model there had moved on, or the two engines differ). `errors` are its strings
// (`${code}: ${msg}` for a rule), `ruleErrors` the rule refusals by code, for the screen's fix;
// `n` tells one refusal from the next, even with the same words.
export interface Refusal {
  errors: string[]
  ruleErrors: RuleError[]
  n: number
}

// What last changed `model`: an edit, undo, redo, a piece (re)loaded, or the server's model
// replacing ours (another writer, or a resync after the server turned a post down).
export type CommitKind = 'edit' | 'undo' | 'redo' | 'load' | 'remote'

// The toasts a 'remote' commit comes with, named so a screen can tell why the model was replaced:
// another writer's change (an event, or a 409 on a post of ours), or a reconnected event stream.
export const EXTERNAL_TOAST = 'Model updated externally — undo history cleared'
export const RECONNECTED_TOAST = 'Reconnected — model refreshed'

// `error` for a piece the server no longer has: a read or a post of it answered 404.
export const DELETED_ERROR = 'This piece was deleted.'

interface ModelState {
  modelId: string | null
  model: Model | null
  // Job assignment lives on the `models` row, not the doc (doc has no job_id) —
  // set from the row on load, updated locally after a PATCH assign/unassign.
  jobId: string | null
  loading: boolean
  saving: boolean
  error: string | null
  toast: string | null

  selection: string[]
  // The selected JOINT — mutually exclusive with board `selection` (§19.3: the
  // inspector is contextual to ONE selection state). Set by face-pick on a joint-cut
  // face (provenance), an outliner joint row, or a lint row; cleared by any board
  // selection change.
  selectedJointId: string | null
  hovered: string | null
  mode: ViewportMode
  // Router mode (§3.5): the bit currently loaded for painting arrises. Its dims are
  // copied onto each painted edge profile (denormalized) — the store never dereferences it.
  routerBitId: string | null
  gizmoMode: GizmoMode
  panel: DesignerPanel
  // Authoritative analytic lint (collision + precondition) — server-sourced, see below.
  warnings: Warning[]
  // Joint GEOMETRY lint (thin tenon/wall, near-through, unimplemented features) — these
  // only exist post-carve, so the worker is their sole source (the analytic codes it also
  // returns are filtered out here, since `warnings` already owns them). Merged with
  // `warnings` for display (LintList).
  jointWarnings: Warning[]
  // Worker-carved board geometries (chunk 9 §5). Boards absent from the map fall
  // back to a flat <boxGeometry> in the viewport while the worker computes.
  meshes: Map<string, BufferGeometry>
  // Per-board JOINT-face sub-geometries (bonus stage) — only boards with joint cuts
  // appear. Built in evaluateGeometry from the carve result; rendered as a tinted
  // overlay when highlightJoints is on. Disposed dispose-on-replace like `meshes`.
  jointMeshes: Map<string, BufferGeometry>
  // ── Joint-visualization view state (bonus stage) — ephemeral display only; never
  // persisted, never an op, never re-triggers a carve (geometry is identical).
  exploded: number // 0 = assembled, 1 = fully exploded (centroid-radial, §explode.ts)
  // Isolate strength: 0 = off, → 1 = max ghost. When > 0 AND something is selected, every
  // NON-selected board fades so the selection's joinery reads against ghosted neighbours
  // (selection-gated — no selection means no ghosting, so nothing ever fully vanishes).
  isolate: number
  highlightJoints: boolean // tint mortise walls / tenon cheeks / shoulders
  snapGrid: number // inches; 0 = off (§20.5)
  scene: ViewportScene | null
  addDialogOpen: boolean
  // Joint-creation dialog target pair (§19.2 "select two overlapping boards → J").
  // a/b are board ids; role assignment (a receives, b inserts) is adjusted inside
  // the dialog via swap before commit.
  jointDialog: { a: string; b: string } | null
  // Which hit target the right-click context menu is filtered for (§19.3). Set on
  // right-button pointerdown just before the native contextmenu opens the menu.
  menuTarget: CommandContext | null

  // A view-preset request the Viewport consumes to move the camera. The counter
  // lets the same preset re-fire (e.g. clicking "iso" twice to re-frame).
  viewRequest: { view: ViewPreset; n: number }

  undoStack: UndoEntry[]
  redoStack: UndoEntry[]
  // The other pieces' stacks, by model id (see History).
  histories: Record<string, History>

  // The last refusal, until an edit is accepted, the piece changes or it is dismissed. `error`
  // carries its strings too, joined, for the classic designer.
  refusal: Refusal | null
  // Bumped on every change of `model`, with what made it.
  commit: { n: number; kind: CommitKind }

  // Actions
  load: (id: string) => Promise<void>
  setJobId: (jobId: string | null) => void
  // Validates the batch against the model on screen first: refused, it sets `refusal` and
  // resolves false with nothing changed. Accepted, the model changes at once (one undo step) and
  // the batch is posted after any still on their way; resolves with the server's answer.
  dispatch: (ops: Op[]) => Promise<boolean>
  dismissRefusal: () => void
  undo: () => Promise<void>
  redo: () => Promise<void>

  // Re-run the geometry worker for the current model and adopt the carved meshes.
  // Called by the viewport on every model change; latest-wins, dispose-on-replace.
  evaluateGeometry: () => Promise<void>

  addBoard: (board: Board) => Promise<void>
  removeSelected: () => Promise<void>
  duplicateSelected: () => Promise<void>
  groupSelected: () => Promise<void>
  ungroup: (groupId: string) => Promise<void>
  // Joint actions (chunk 11). All go through dispatch → validated ops → undoable.
  removeSelectedJoint: () => Promise<void>
  toggleJointEnabled: (id: string) => Promise<void>

  setSelection: (ids: string[]) => void
  toggleSelection: (id: string, additive: boolean) => void
  clearSelection: () => void
  setSelectedJoint: (id: string | null) => void
  openJointDialog: (a: string, b: string) => void
  closeJointDialog: () => void
  setHovered: (id: string | null) => void
  setMode: (mode: ViewportMode) => void
  setRouterBit: (id: string | null) => void
  // Router paint: toggle `profile` onto `boardId`'s arris — one undoable update_board.
  // `profile` null (or matching an existing entry) toggles that arris off.
  paintArris: (boardId: string, arris: Arris, profile: EdgeProfile | null) => Promise<void>
  setGizmoMode: (mode: GizmoMode) => void
  setPanel: (panel: DesignerPanel) => void
  togglePanel: (panel: Exclude<DesignerPanel, null>) => void
  requestView: (view: ViewPreset) => void
  setExploded: (factor: number) => void
  setIsolate: (strength: number) => void
  toggleIsolate: () => void
  toggleHighlightJoints: () => void
  setSnapGrid: (grid: number) => void
  setScene: (scene: ViewportScene | null) => void
  openAddDialog: () => void
  closeAddDialog: () => void
  setMenuTarget: (target: CommandContext | null) => void
  dismissToast: () => void
  connectEvents: () => () => void
}

// Monotonic guard so a slow eval that resolves after a newer one started is dropped
// (the geometry worker also coalesces, but an already-sent eval still resolves stale).
let evalSeq = 0

// Warning codes the analytic core owns (server-authoritative via OpResult.warnings).
// The worker re-derives them too; we drop them from jointWarnings so lint shows one copy.
const ANALYTIC_CODES = new Set<string>(['UNRESOLVED_COLLISION', 'JOINT_PRECONDITION_FAILED'])

// Free every geometry in a map (dispose-on-replace, §4). Safe because the store is a
// singleton — this is NOT a React effect cleanup, so it dodges the StrictMode trap
// (handoff #12): we only ever dispose geometries that are being replaced or dropped.
function disposeMeshes(meshes: Map<string, BufferGeometry>, keep?: Map<string, BufferGeometry>) {
  for (const [id, g] of meshes) {
    if (!keep || keep.get(id) !== g) g.dispose()
  }
}

// A stack's latest HISTORY_CAP steps.
const capped = (stack: UndoEntry[]): UndoEntry[] => (stack.length > HISTORY_CAP ? stack.slice(-HISTORY_CAP) : stack)

// A refusal's strings as `error` shows them.
const joined = (errors: string[]): string => errors.join('; ') || 'edit rejected'

function without(histories: Record<string, History>, id: string): Record<string, History> {
  const rest = { ...histories }
  delete rest[id]
  return rest
}

export const useModelStore = create<ModelState>((set, get) => {
  // ── Posting (§3.3). Every accepted batch is applied here at once and posted after the piece's
  // earlier ones have been answered, so each carries the rev of the model it was applied to —
  // the rev the post before it leaves on the server — and they land in the order they were made.
  const tails = new Map<string, Promise<unknown>>() // per piece: its last post, settled or not
  const tail = (id: string) => tails.get(id) ?? Promise.resolve()
  let pending = 0 // posts queued or on their way: `saving` while there are any
  // Per piece, bumped when the server's model replaces the one on screen: a post queued before
  // then was built on an edit that model doesn't have, so it is dropped rather than sent.
  const generations = new Map<string, number>()
  const generation = (id: string) => generations.get(id) ?? 0
  let refusals = 0
  let loads = 0

  const bump = (kind: CommitKind) => ({ n: get().commit.n + 1, kind })
  const refusalOf = (errors: string[], ruleErrors: RuleError[]): Refusal => ({ errors, ruleErrors, n: ++refusals })

  // Validates `ops` against the model on screen, as the server will, and applies the batch the
  // engine hands back (defaults filled in) — that is also what gets posted. `stacks` gives the
  // undo/redo change for the batch as applied. Refused: the refusal is kept and nothing changes.
  // A model that is not the open piece's (any slip that left one piece's on screen under another's
  // id) takes no edit: it would be checked against one piece and posted to the other.
  function commitLocal(
    ops: Op[],
    kind: 'edit' | 'undo' | 'redo',
    stacks: (applied: Op[], before: Model) => Partial<ModelState>,
  ): Promise<boolean> {
    const { modelId, model: before, loading } = get()
    if (!modelId || !before || loading || before.id !== modelId) return Promise.resolve(false)
    const v = validateOps(ops, before)
    if (!v.ok) {
      set({ refusal: refusalOf(v.errors, v.rule_errors), error: joined(v.errors) })
      return Promise.resolve(false)
    }
    const after = applyOpsLocal(before, v.ops)
    // Instant optimistic lint via the core analytic pass — no server round-trip
    // (§6 step 4). Replaced by the server's authoritative result.warnings on ok.
    set({
      ...stacks(v.ops, before),
      model: after,
      warnings: recomputeWarnings(after),
      saving: true,
      error: null,
      refusal: null,
      commit: bump(kind),
    })
    return post(modelId, before, after, v.ops)
  }

  function post(modelId: string, before: Model, after: Model, ops: Op[]): Promise<boolean> {
    const gen = generation(modelId)
    pending++
    const sent = tail(modelId)
      .then(() => send(modelId, before, after, ops, gen))
      .finally(() => {
        if (--pending === 0) set({ saving: false })
      })
    tails.set(modelId, sent.catch(() => {}))
    return sent
  }

  async function send(modelId: string, before: Model, after: Model, ops: Op[], gen: number): Promise<boolean> {
    if (generation(modelId) !== gen) return false
    let result: OpResult
    try {
      result = await applyModelOps(modelId, before.rev, ops)
    } catch (e) {
      // Network failure — roll back to server truth, drop history (it may be stale).
      await resync(modelId, before, { error: e instanceof Error ? e.message : 'request failed' })
      return false
    }

    // Not an OpResult. The route's 404 body, { error: 'not found' }: the piece was deleted.
    // Anything else (the server's 500 handler answers { error: message }) left the batch
    // unapplied on a piece that is still there: take the server's model, with its words.
    if (!Array.isArray(result.errors)) {
      const { error } = result as unknown as { error?: unknown }
      if (error !== 'not found') {
        await resync(modelId, before, { error: typeof error === 'string' ? error : 'request failed' })
        return false
      }
      generations.set(modelId, generation(modelId) + 1)
      set((s) => ({ histories: without(s.histories, modelId) }))
      if (get().modelId === modelId) set({ error: DELETED_ERROR })
      return false
    }

    if (result.ok) {
      // ok implies the server applied against our rev, so rev === after.rev. The mismatch
      // branch is a safety net for an unexpected server contract change: the model on screen
      // isn't the server's, so the server's replaces it.
      if (result.rev !== after.rev) {
        await resync(modelId, after, {})
      } else if (get().modelId === modelId && get().model?.rev === result.rev) {
        // Geometry is identical to the optimistic model (same rev — §3.2). Only adopt
        // the server's authoritative warnings; leaving `model` unchanged means the
        // viewport useEffect([model]) does NOT re-trigger a redundant worker carve.
        // (With later edits already on screen, their own lint stands.)
        set({ warnings: result.warnings })
      }
      return true
    }

    // Turned down. At a rev other than the one we sent: another writer moved the model on (409).
    // At ours: the server's engine refused what this one accepted (422).
    if (result.rev !== before.rev) {
      await resync(modelId, before, { toast: EXTERNAL_TOAST })
    } else {
      await resync(modelId, before, {
        error: joined(result.errors),
        refusal: refusalOf(result.errors, result.rule_errors ?? []),
      })
    }
    return false
  }

  // The server's model replaces ours after a post went wrong: the history no longer fits it
  // (nor does the piece's kept one), and the posts queued behind were built on the edit it
  // lost, so they are dropped. `extra` says what happened.
  async function resync(modelId: string, fallback: Model, extra: Partial<ModelState>): Promise<void> {
    const fresh = get().modelId === modelId ? await fetchModel(modelId).catch(() => fallback) : null
    generations.set(modelId, generation(modelId) + 1)
    set((s) => ({ histories: without(s.histories, modelId) }))
    if (!fresh || get().modelId !== modelId) return // another piece is open now
    set({
      model: fresh,
      warnings: recomputeWarnings(fresh),
      undoStack: [],
      redoStack: [],
      refusal: null,
      error: null,
      ...extra,
      commit: bump('remote'),
    })
  }

  return {
    modelId: null,
    model: null,
    jobId: null,
    loading: false,
    saving: false,
    error: null,
    toast: null,
    selection: [],
    selectedJointId: null,
    hovered: null,
    mode: 'select',
    routerBitId: null,
    gizmoMode: 'translate',
    panel: null,
    warnings: [],
    jointWarnings: [],
    meshes: new Map(),
    jointMeshes: new Map(),
    exploded: 0,
    isolate: 0,
    highlightJoints: false,
    snapGrid: 0.0625,
    scene: null,
    addDialogOpen: false,
    jointDialog: null,
    menuTarget: null,
    viewRequest: { view: 'iso', n: 0 },
    undoStack: [],
    redoStack: [],
    histories: {},
    refusal: null,
    commit: { n: 0, kind: 'load' },

    async load(id) {
      const seq = ++loads
      // Bump the eval guard so an in-flight eval for the previous model can't land
      // its meshes after this load, and free the previous model's geometries.
      evalSeq++
      disposeMeshes(get().meshes)
      disposeMeshes(get().jointMeshes)
      // Keep the outgoing piece's history (a piece reloaded gets its own back). Mid-load, the
      // model on screen is still the piece before, so there is nothing of this one's to keep; nor
      // is there when the model on screen is another piece's.
      const out = get()
      const histories =
        out.modelId && out.model && !out.loading && out.model.id === out.modelId
          ? { ...out.histories, [out.modelId]: { rev: out.model.rev, undo: out.undoStack, redo: out.redoStack } }
          : out.histories
      set({
        modelId: id,
        loading: true,
        error: null,
        refusal: null,
        selection: [],
        selectedJointId: null,
        jointDialog: null,
        hovered: null,
        undoStack: [],
        redoStack: [],
        histories,
        warnings: [],
        jointWarnings: [],
        meshes: new Map(),
        jointMeshes: new Map(),
        // Reset the view toggles so a freshly loaded model starts assembled & opaque.
        exploded: 0,
        isolate: 0,
        highlightJoints: false,
      })
      try {
        // A piece whose posts are still on their way (left and opened again quickly) is read
        // once they have landed: with all of them, at the rev its history was kept at.
        await tail(id)
        const row = await fetchModelRow(id)
        if (seq !== loads) return // a later load took over
        const kept = get().histories[id]
        const fits = kept !== undefined && kept.rev === row.doc.rev
        set({
          model: row.doc,
          jobId: row.job_id,
          warnings: recomputeWarnings(row.doc),
          loading: false,
          undoStack: fits ? kept.undo : [],
          redoStack: fits ? kept.redo : [],
          commit: bump('load'),
        })
      } catch (e) {
        if (seq !== loads) return
        // Nothing of the piece before stays on screen under this one's id: no model, no history.
        const status = (e as { status?: unknown } | null)?.status
        set({
          model: null,
          undoStack: [],
          redoStack: [],
          loading: false,
          error: status === 404 ? DELETED_ERROR : e instanceof Error ? e.message : 'failed to load model',
        })
      }
    },

    setJobId(jobId) {
      set({ jobId })
    },

    async dispatch(ops) {
      return commitLocal(ops, 'edit', (applied, before) => {
        const inverse = invertOps(applied, before)
        if (inverse.length === 0) return {}
        return { undoStack: capped([...get().undoStack, { forward: applied, inverse }]), redoStack: [] }
      })
    },

    dismissRefusal: () =>
      set((s) => ({
        refusal: null,
        // `error` goes with it when it is the refusal's copy (and not something said since).
        error: s.refusal && s.error === joined(s.refusal.errors) ? null : s.error,
      })),

    async undo() {
      const { undoStack } = get()
      const entry = undoStack[undoStack.length - 1]
      if (!entry) return
      await commitLocal(entry.inverse, 'undo', () => ({
        undoStack: get().undoStack.slice(0, -1),
        redoStack: capped([...get().redoStack, entry]),
      }))
    },

    async redo() {
      const { redoStack } = get()
      const entry = redoStack[redoStack.length - 1]
      if (!entry) return
      await commitLocal(entry.forward, 'redo', () => ({
        redoStack: get().redoStack.slice(0, -1),
        undoStack: capped([...get().undoStack, entry]),
      }))
    },

    async evaluateGeometry() {
      const model = get().model
      if (!model) return
      const seq = ++evalSeq
      const { carve } = await import('./geometryClient.js')
      const result = await carve(model)
      if (!result) return // superseded by the worker's coalescing, or eval failed
      const next = new Map<string, BufferGeometry>()
      const nextJoints = new Map<string, BufferGeometry>()
      for (const b of result.boards) {
        next.set(b.id, b.geometry)
        if (b.highlight) nextJoints.set(b.id, b.highlight)
      }
      // A newer evaluateGeometry started while we awaited → our meshes are stale.
      if (seq !== evalSeq) {
        disposeMeshes(next)
        disposeMeshes(nextJoints)
        return
      }
      const prev = get().meshes
      const prevJoints = get().jointMeshes
      // Adopt the carved meshes + joint-face overlays + the joint geometry warnings
      // (analytic codes filtered; `warnings` already carries the authoritative
      // collision/precondition lint).
      set({
        meshes: next,
        jointMeshes: nextJoints,
        jointWarnings: result.warnings.filter((w) => !ANALYTIC_CODES.has(w.code)),
      })
      disposeMeshes(prev, next) // free the geometries we just replaced
      disposeMeshes(prevJoints, nextJoints)
    },

    async addBoard(board) {
      const ok = await get().dispatch([{ op: 'add_board', board }])
      if (ok && board.id) set({ selection: [board.id], selectedJointId: null, mode: 'select' })
    },

    async removeSelected() {
      const { selection, model } = get()
      if (selection.length === 0 || !model) return
      // Locked boards are dropped from the batch (not just skipped-on-error) — a single
      // remove_board on a locked board would fail validateOps for the WHOLE batch,
      // silently blocking removal of the other, unlocked boards too.
      const removable = selection.filter((id) => !model.boards.find((b) => b.id === id)?.locked)
      if (removable.length === 0) return
      const ops: Op[] = removable.map((id) => ({ op: 'remove_board', id }))
      const ok = await get().dispatch(ops)
      if (ok) set({ selection: selection.filter((id) => !removable.includes(id)) })
    },

    // Duplicate via add_board (not the non-invertible duplicate_board op) with
    // explicit ids so undo/redo stay deterministic. Copies land offset so they
    // don't sit perfectly inside the originals; a copy of a placed board is free,
    // and a copy the rules made is left out (clientOps.ts duplicateOps).
    async duplicateSelected() {
      const { selection, model } = get()
      if (!model || selection.length === 0) return
      const { ops, newIds, message } = duplicateOps(model, selection, makeBoardId)
      if (ops.length === 0) {
        if (message) set({ toast: message })
        return
      }
      const ok = await get().dispatch(ops)
      if (ok) set({ selection: newIds })
    },

    // Group the current selection. Explicit id keeps the group invertible (§4.1).
    async groupSelected() {
      const { selection } = get()
      if (selection.length < 2) return
      await get().dispatch([{ op: 'group', member_ids: selection, id: makeGroupId() }])
    },

    async ungroup(groupId) {
      await get().dispatch([{ op: 'ungroup', group_id: groupId }])
    },

    async removeSelectedJoint() {
      const id = get().selectedJointId
      if (!id) return
      const ok = await get().dispatch([{ op: 'remove_joint', id }])
      if (ok) set({ selectedJointId: null })
    },

    async toggleJointEnabled(id) {
      const joint = get().model?.joints.find((j) => j.id === id)
      if (!joint) return
      await get().dispatch([{ op: 'update_joint', id, patch: { enabled: !joint.enabled } }])
    },

    // Board selection and joint selection are mutually exclusive (§19.3): every
    // board-selection change drops the joint, and selecting a joint drops boards.
    setSelection: (ids) => set({ selection: ids, selectedJointId: null }),
    toggleSelection: (id, additive) =>
      set((s) => {
        if (!additive) return { selection: [id], selectedJointId: null }
        return s.selection.includes(id)
          ? { selection: s.selection.filter((x) => x !== id), selectedJointId: null }
          : { selection: [...s.selection, id], selectedJointId: null }
      }),
    clearSelection: () => set({ selection: [], selectedJointId: null }),
    setSelectedJoint: (id) => set(id ? { selectedJointId: id, selection: [] } : { selectedJointId: null }),
    openJointDialog: (a, b) => set({ jointDialog: { a, b } }),
    closeJointDialog: () => set({ jointDialog: null }),
    setHovered: (id) => set({ hovered: id }),
    setMode: (mode) => set({ mode }),
    setRouterBit: (routerBitId) => set({ routerBitId }),
    async paintArris(boardId, arris, profile) {
      const board = get().model?.boards.find((b) => b.id === boardId)
      if (!board) return
      await get().dispatch([paintOp(board, arris, profile)])
    },
    setGizmoMode: (gizmoMode) => set({ gizmoMode }),
    setPanel: (panel) => set({ panel }),
    togglePanel: (panel) => set((s) => ({ panel: s.panel === panel ? null : panel })),
    requestView: (view) => set((s) => ({ viewRequest: { view, n: s.viewRequest.n + 1 } })),
    setExploded: (factor) => set({ exploded: Math.min(1, Math.max(0, factor)) }),
    setIsolate: (strength) => set({ isolate: Math.min(1, Math.max(0, strength)) }),
    toggleIsolate: () => set((s) => ({ isolate: s.isolate > 0 ? 0 : 0.85 })),
    toggleHighlightJoints: () => set((s) => ({ highlightJoints: !s.highlightJoints })),
    setSnapGrid: (snapGrid) => set({ snapGrid }),
    setScene: (scene) => set({ scene }),
    openAddDialog: () => set({ addDialogOpen: true, mode: 'add' }),
    closeAddDialog: () => set((s) => ({ addDialogOpen: false, mode: s.mode === 'add' ? 'select' : s.mode })),
    setMenuTarget: (menuTarget) => set({ menuTarget }),
    dismissToast: () => set({ toast: null }),

    // Subscribe to server model_changed events. A change we did not originate
    // (rev ahead of ours) refetches and clears local undo history (§3.3).
    connectEvents() {
      const es = new EventSource('/api/events')
      // EventSource auto-reconnects on drop, but any model_changed events fired during
      // the gap are lost (no replay). On the 'open' that follows an 'error', refetch —
      // the first 'open' (initial connect) is a no-op since hadError starts false.
      let hadError = false
      const onOpen = () => {
        if (!hadError) return
        hadError = false
        const { modelId } = get()
        if (!modelId) return
        fetchModel(modelId)
          .then((fresh) => {
            if (get().modelId !== modelId) return // another piece opened meanwhile
            set({
              model: fresh,
              warnings: recomputeWarnings(fresh),
              undoStack: [],
              redoStack: [],
              toast: RECONNECTED_TOAST,
              commit: bump('remote'),
            })
          })
          .catch(() => {})
      }
      const onError = () => { hadError = true }
      es.addEventListener('open', onOpen)
      es.addEventListener('error', onError)
      const onModelChanged = (ev: MessageEvent) => {
        const { modelId, model } = get()
        if (!modelId || !model) return
        let data: { id?: string; rev?: number }
        try {
          data = JSON.parse(ev.data)
        } catch {
          return
        }
        if (data.id !== modelId) return
        // Our own write: this rev's, or an earlier post's whose echo came late (after the posts
        // behind it had landed and `saving` had cleared). Another writer's change is ahead of ours.
        if (typeof data.rev === 'number' && data.rev <= model.rev) return
        if (get().saving) return // our write is mid-flight; its echo will match
        fetchModel(modelId)
          .then((fresh) => {
            if (get().modelId !== modelId) return // another piece opened meanwhile
            set({
              model: fresh,
              warnings: recomputeWarnings(fresh),
              undoStack: [],
              redoStack: [],
              toast: EXTERNAL_TOAST,
              commit: bump('remote'),
            })
          })
          .catch(() => {})
      }
      es.addEventListener('model_changed', onModelChanged as EventListener)
      return () => {
        es.removeEventListener('open', onOpen)
        es.removeEventListener('error', onError)
        es.removeEventListener('model_changed', onModelChanged as EventListener)
        es.close()
      }
    },
  }
})
