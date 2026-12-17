import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Model, Op, OpResult, RuleError } from '@tenon/core'
import { applyOps, makeBoardId, validateOps } from '@tenon/core'
import { change, starter } from '../designer/__tests__/fixtures.js'
import { useModelStore } from './modelStore.js'
import { applyModelOps, fetchModel, fetchModelRow } from './modelApi.js'

vi.mock('./modelApi.js')

const post = vi.mocked(applyModelOps)
const refetch = vi.mocked(fetchModel)
const fetchRow = vi.mocked(fetchModelRow)

const initial = useModelStore.getState()
const store = () => useModelStore.getState()
type UndoEntry = ReturnType<typeof store>['undoStack'][number]

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
// A starter door saved as the piece `id`: the server keeps a piece's doc under its own id.
// Doors from the same starter share their board ids, and both start at the same rev.
const door = (id: string, name: Parameters<typeof starter>[0] = 'Three-panel door'): Model => ({ ...starter(name), id })
const stileW = (m: Model | null) => m?.piece?.numbers.find((n) => n.name === 'stile_w')?.value
const setStile = (value: number): Op[] => [{ op: 'set_number', name: 'stile_w', value }]
// An undo's set_number names the number's block (core invertOps): the starter door's.
const unsetStile = (value: number): Op[] => [{ op: 'set_number', name: 'stile_w', block: 'blk_three_panel_1', value }]
const entry = (from: number, to: number): UndoEntry => ({ forward: setStile(to), inverse: setStile(from) })
const accepted = (rev: number): OpResult => ({ ok: true, rev, applied: [], warnings: [], errors: [], rule_errors: [] })
const turnedDown = (rev: number, errors: string[], rule_errors: RuleError[] = []): OpResult =>
  ({ ok: false, rev, applied: [], warnings: [], errors, rule_errors })

// A server holding the pieces by id, taking a batch the way POST /api/models/:id/ops does: 409
// for a stale expected_rev, 422 for a batch the engine refuses, 200 with the new rev otherwise.
function fakeServer(pieces: Record<string, Model>): Map<string, Model> {
  const docs = new Map(Object.entries(pieces).map(([id, m]) => [id, clone(m)]))
  const row = (id: string) => {
    const doc = docs.get(id)
    if (!doc) throw Object.assign(new Error(`model ${id}: 404`), { status: 404 })
    return { id, job_id: null, name: doc.name, rev: doc.rev, doc: clone(doc), thumbnail: null, created_at: '', updated_at: '' }
  }
  fetchRow.mockImplementation(async (id) => row(id))
  refetch.mockImplementation(async (id) => row(id).doc)
  post.mockImplementation(async (id, expectedRev, ops) => {
    const doc = docs.get(id)
    if (!doc) return { error: 'not found' } as unknown as OpResult
    if (expectedRev !== doc.rev) return turnedDown(doc.rev, [`rev conflict: you sent expected_rev ${expectedRev}`])
    const v = validateOps(ops, doc)
    if (!v.ok) return turnedDown(doc.rev, v.errors, v.rule_errors)
    const next = applyOps(doc, v.ops).model
    docs.set(id, next)
    return accepted(next.rev)
  })
  return docs
}

// Lets the promise callbacks queued so far run.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  useModelStore.setState(initial, true)
  vi.resetAllMocks()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('dispatch validates on the client first', () => {
  it('refuses a batch the engine refuses: nothing posted, the model unchanged, the refusal kept', async () => {
    const model = door('mdl_a')
    const earlier = entry(5, 5.25)
    useModelStore.setState({ modelId: 'mdl_a', model, undoStack: [earlier] })

    const ok = await store().dispatch(setStile(22))

    expect(ok).toBe(false)
    expect(post).not.toHaveBeenCalled()
    expect(store().model).toBe(model)
    const refusal = store().refusal!
    expect(refusal.ruleErrors[0].code).toBe('RULE_SPAN_TOO_SHORT')
    expect(refusal.errors).toEqual(validateOps(setStile(22), model).errors)
    expect(store().undoStack).toEqual([earlier])
    // The classic designer shows `error`.
    expect(store().error).toBe(refusal.errors.join('; '))
    expect(store().commit).toEqual(initial.commit)
  })

  it('numbers each refusal, and dismissRefusal clears it and its copy in error', async () => {
    useModelStore.setState({ modelId: 'mdl_a', model: door('mdl_a') })
    await store().dispatch(setStile(22))
    const first = store().refusal!.n
    await store().dispatch(setStile(22))
    expect(store().refusal!.n).toBeGreaterThan(first)

    store().dismissRefusal()
    expect(store().refusal).toBeNull()
    expect(store().error).toBeNull()
  })

  it('posts an accepted batch as the engine normalised it, with one undo step, as an edit', async () => {
    const model = door('mdl_a')
    fakeServer({ mdl_a: model })
    useModelStore.setState({ modelId: 'mdl_a', model, refusal: { errors: ['earlier'], ruleErrors: [], n: 1 } })
    const id = makeBoardId()
    const board = { id, name: 'Shelf', dims: { l: 10, w: 3, t: 0.75 }, species: 'spc_white_oak', transform: { pos: [0, 0, 0], rot: [0, 0, 0] } }
    const ops = [{ op: 'add_board', board }] as unknown as Op[]
    const v = validateOps(ops, model)
    expect(v.ops).not.toEqual(ops) // the engine fills in the board's defaults

    const ok = await store().dispatch(ops)

    expect(ok).toBe(true)
    expect(post).toHaveBeenCalledTimes(1)
    expect(post).toHaveBeenCalledWith('mdl_a', 1, v.ops)
    expect(store().undoStack).toEqual([{ forward: v.ops, inverse: [{ op: 'remove_board', id }] }])
    expect(store().commit).toEqual({ n: initial.commit.n + 1, kind: 'edit' })
    expect(store().refusal).toBeNull()
    expect(store().model!.rev).toBe(2)
    expect(store().model!.boards.some((b) => b.id === id)).toBe(true)
    expect(store().saving).toBe(false)
  })
})

describe('posts run one at a time, in order', () => {
  it('five rapid edits: five posts in order, each on the model before it, five undo steps', async () => {
    vi.useFakeTimers()
    const model = door('mdl_a')
    let inFlight = 0
    let most = 0
    post.mockImplementation((_id, expectedRev) => {
      inFlight++
      most = Math.max(most, inFlight)
      return new Promise((resolve) =>
        setTimeout(() => {
          inFlight--
          resolve(accepted(expectedRev + 1))
        }, 20),
      )
    })
    useModelStore.setState({ modelId: 'mdl_a', model })
    const steps = [5.0625, 5.125, 5.1875, 5.25, 5.3125]

    const results = steps.map((value) => store().dispatch(setStile(value)))
    expect(store().saving).toBe(true)
    await vi.runAllTimersAsync()

    expect(await Promise.all(results)).toEqual([true, true, true, true, true])
    expect(post.mock.calls.map((c) => c[1])).toEqual([1, 2, 3, 4, 5])
    expect(post.mock.calls.map((c) => c[2])).toEqual(steps.map(setStile))
    expect(most).toBe(1)
    expect(store().undoStack).toHaveLength(5)
    expect(store().undoStack.map((e) => e.inverse)).toEqual([5, ...steps.slice(0, 4)].map(unsetStile))
    expect(stileW(store().model)).toBe(5.3125)
    expect(store().model!.rev).toBe(6)
    expect(store().saving).toBe(false)
  })

  it('a refused post drops the posts queued behind it: they were built on the edit it lost', async () => {
    const model = door('mdl_a')
    const docs = fakeServer({ mdl_a: model })
    const serverSays = turnedDown(1, ['RULE_BAD_COUNT: no'], [{ code: 'RULE_BAD_COUNT', msg: 'no' }])
    post.mockResolvedValueOnce(serverSays)
    useModelStore.setState({ modelId: 'mdl_a', model })

    const results = [5.25, 5.5, 5.75].map((value) => store().dispatch(setStile(value)))

    expect(await Promise.all(results)).toEqual([false, false, false])
    expect(post).toHaveBeenCalledTimes(1)
    expect(store().model).toEqual(docs.get('mdl_a'))
    expect(stileW(store().model)).toBe(5)
    expect(store().saving).toBe(false)
  })
})

describe('when the server turns a post down', () => {
  it('a 422 after the client accepted: reloads the server model, keeps its refusal, clears history', async () => {
    const model = door('mdl_a')
    const server = clone(model)
    const ruleErrors: RuleError[] = [{ code: 'RULE_BAD_COUNT', msg: 'Middle rails must be a whole number.' }]
    post.mockResolvedValue(turnedDown(1, ['RULE_BAD_COUNT: Middle rails must be a whole number.'], ruleErrors))
    refetch.mockResolvedValue(server)
    useModelStore.setState({ modelId: 'mdl_a', model, undoStack: [entry(4.75, 5)], redoStack: [entry(5, 5.5)] })

    const ok = await store().dispatch(setStile(5.25))

    expect(ok).toBe(false)
    expect(refetch).toHaveBeenCalledWith('mdl_a')
    expect(store().model).toBe(server)
    expect(store().refusal).toMatchObject({ errors: ['RULE_BAD_COUNT: Middle rails must be a whole number.'], ruleErrors })
    expect(store().error).toBe('RULE_BAD_COUNT: Middle rails must be a whole number.')
    expect(store().undoStack).toEqual([])
    expect(store().redoStack).toEqual([])
    expect(store().commit.kind).toBe('remote')
    expect(store().saving).toBe(false)
  })

  it('a 409: reloads the server model, clears history and says so', async () => {
    const model = door('mdl_a')
    const server = { ...change(model, setStile(6)), rev: 4 }
    post.mockResolvedValue(turnedDown(4, ['rev conflict: you sent expected_rev 1 but the model is now at rev 4']))
    refetch.mockResolvedValue(server)
    useModelStore.setState({ modelId: 'mdl_a', model, undoStack: [entry(4.75, 5)], redoStack: [entry(5, 5.5)] })

    const ok = await store().dispatch(setStile(5.25))

    expect(ok).toBe(false)
    expect(refetch).toHaveBeenCalledWith('mdl_a')
    expect(store().model).toBe(server)
    expect(store().undoStack).toEqual([])
    expect(store().redoStack).toEqual([])
    expect(store().toast).toBe('Model updated externally — undo history cleared')
    expect(store().refusal).toBeNull()
    expect(store().error).toBeNull()
    expect(store().commit.kind).toBe('remote')
  })

  it('a 404 body: no TypeError, the piece is said to be deleted', async () => {
    post.mockResolvedValue({ error: 'not found' } as unknown as OpResult)
    useModelStore.setState({ modelId: 'mdl_a', model: door('mdl_a') })

    const ok = await store().dispatch(setStile(5.25))

    expect(ok).toBe(false)
    expect(store().error).toBe('This piece was deleted.')
    expect(refetch).not.toHaveBeenCalled()
    expect(store().saving).toBe(false)
  })

  it('any other body that is not an OpResult (a 500): reloads the server model with the server’s words', async () => {
    const model = door('mdl_a')
    const server = clone(model)
    post.mockResolvedValue({ error: 'FOREIGN KEY constraint failed' } as unknown as OpResult)
    refetch.mockResolvedValue(server)
    useModelStore.setState({ modelId: 'mdl_a', model, undoStack: [entry(4.75, 5)], redoStack: [entry(5, 5.5)] })

    const ok = await store().dispatch(setStile(5.25))

    expect(ok).toBe(false)
    expect(refetch).toHaveBeenCalledWith('mdl_a')
    expect(store().model).toBe(server)
    expect(store().error).toBe('FOREIGN KEY constraint failed')
    expect(store().error).not.toBe('This piece was deleted.')
    expect(store().undoStack).toEqual([])
    expect(store().redoStack).toEqual([])
    expect(store().commit.kind).toBe('remote')
    expect(store().saving).toBe(false)
  })

  it('a network failure: reloads the server model, says why, clears history', async () => {
    const model = door('mdl_a')
    const server = clone(model)
    post.mockRejectedValue(new Error('Failed to fetch'))
    refetch.mockResolvedValue(server)
    useModelStore.setState({ modelId: 'mdl_a', model, undoStack: [entry(4.75, 5)] })

    const ok = await store().dispatch(setStile(5.25))

    expect(ok).toBe(false)
    expect(store().model).toBe(server)
    expect(store().error).toBe('Failed to fetch')
    expect(store().undoStack).toEqual([])
  })
})

describe('undo and redo', () => {
  it('go through the same post queue and mark the commit undo / redo', async () => {
    const model = door('mdl_a')
    fakeServer({ mdl_a: model })
    useModelStore.setState({ modelId: 'mdl_a', model })
    await store().dispatch(setStile(5.25))

    await store().undo()
    expect(store().commit.kind).toBe('undo')
    expect(stileW(store().model)).toBe(5)
    expect(post).toHaveBeenLastCalledWith('mdl_a', 2, unsetStile(5))
    expect(store().undoStack).toHaveLength(0)
    expect(store().redoStack).toHaveLength(1)

    await store().redo()
    expect(store().commit.kind).toBe('redo')
    expect(stileW(store().model)).toBe(5.25)
    expect(post).toHaveBeenLastCalledWith('mdl_a', 3, setStile(5.25))
    expect(store().undoStack).toHaveLength(1)
    expect(store().redoStack).toHaveLength(0)
  })

  it('keeps at most 80 steps on each stack', async () => {
    const model = door('mdl_a')
    fakeServer({ mdl_a: model })
    const old = Array.from({ length: 80 }, (_, i) => entry(5, 5 + (i + 1) / 64))
    useModelStore.setState({ modelId: 'mdl_a', model, undoStack: old })

    await store().dispatch(setStile(5.25))
    expect(store().undoStack).toHaveLength(80)
    expect(store().undoStack[0]).toBe(old[1])
    expect(store().undoStack[79].forward).toEqual(setStile(5.25))

    useModelStore.setState({ redoStack: old })
    await store().undo()
    expect(store().redoStack).toHaveLength(80)
    expect(store().redoStack[0]).toBe(old[1])
    expect(store().redoStack[79].forward).toEqual(setStile(5.25))
  })
})

describe('history per piece', () => {
  it('gives a piece its history back when it is opened again at the same rev', async () => {
    fakeServer({ mdl_a: door('mdl_a'), mdl_b: door('mdl_b', 'Slab door') })
    await store().load('mdl_a')
    expect(store().commit.kind).toBe('load')
    await store().dispatch(setStile(5.25))
    await store().dispatch(setStile(5.5))
    const undo = store().undoStack
    expect(undo).toHaveLength(2)

    await store().load('mdl_b')
    expect(store().model!.name).toBe('Slab door')
    expect(store().undoStack).toEqual([])

    await store().load('mdl_a')
    expect(store().commit.kind).toBe('load')
    expect(stileW(store().model)).toBe(5.5)
    expect(store().undoStack).toEqual(undo)
    await store().undo()
    expect(stileW(store().model)).toBe(5.25)
    expect(store().error).toBeNull()
  })

  it('does not give it back when the piece moved on while it was closed', async () => {
    const docs = fakeServer({ mdl_a: door('mdl_a'), mdl_b: door('mdl_b', 'Slab door') })
    await store().load('mdl_a')
    await store().dispatch(setStile(5.25))
    await store().dispatch(setStile(5.5))
    await store().load('mdl_b')

    docs.set('mdl_a', change(docs.get('mdl_a')!, setStile(6))) // Claude edits A meanwhile
    await store().load('mdl_a')

    expect(stileW(store().model)).toBe(6)
    expect(store().undoStack).toEqual([])
    expect(store().redoStack).toEqual([])
  })

  it('reads a piece left with posts on their way once they have landed; another piece does not wait', async () => {
    const docs = fakeServer({ mdl_a: door('mdl_a'), mdl_b: door('mdl_b', 'Slab door') })
    const answer = post.getMockImplementation()!
    post.mockImplementation((...args) => new Promise((resolve) => setTimeout(() => resolve(answer(...args)), 10)))
    await store().load('mdl_a')
    void store().dispatch(setStile(5.25))
    void store().dispatch(setStile(5.5))

    await store().load('mdl_b')
    expect(store().model!.name).toBe('Slab door')
    expect(stileW(docs.get('mdl_a')!)).toBe(5) // B was read without waiting for A's posts

    await store().load('mdl_a')
    expect(stileW(docs.get('mdl_a')!)).toBe(5.5)
    expect(stileW(store().model)).toBe(5.5)
    expect(store().undoStack).toHaveLength(2)
  })
})

describe('a load that fails', () => {
  // fetchModelRow's error for a status the server answered with.
  const failed = (id: string, status: number) => Object.assign(new Error(`model ${id}: ${status}`), { status })

  it('leaves no model on screen: an edit posts nothing, and no history is filed under the piece', async () => {
    // Two doors from the same starter: the same board ids, the same rev. A post of A's edit to B
    // would be taken.
    fakeServer({ mdl_a: door('mdl_a'), mdl_b: door('mdl_b') })
    await store().load('mdl_a')
    await store().dispatch(setStile(5.25))
    const undo = store().undoStack
    expect(undo).toHaveLength(1)
    fetchRow.mockRejectedValueOnce(failed('mdl_b', 500))

    await store().load('mdl_b')

    expect(store().modelId).toBe('mdl_b')
    expect(store().model).toBeNull()
    expect(store().loading).toBe(false)
    expect(store().undoStack).toEqual([])
    expect(store().redoStack).toEqual([])
    expect(store().error).toBe('model mdl_b: 500')

    post.mockClear()
    expect(await store().dispatch(setStile(5.5))).toBe(false)
    await store().undo()
    expect(post).not.toHaveBeenCalled()
    expect(store().model).toBeNull()

    // Leaving B files nothing under it; A still has its own history.
    await store().load('mdl_a')
    expect(store().histories).not.toHaveProperty('mdl_b')
    expect(store().undoStack).toEqual(undo)
  })

  it('a 404 says the piece was deleted', async () => {
    fakeServer({ mdl_a: door('mdl_a') })
    await store().load('mdl_a')
    fetchRow.mockRejectedValueOnce(failed('mdl_b', 404))

    await store().load('mdl_b')

    expect(store().model).toBeNull()
    expect(store().error).toBe('This piece was deleted.')
  })

  it('a model that is not the open piece takes no edit and files no history', async () => {
    fakeServer({ mdl_a: door('mdl_a'), mdl_b: door('mdl_b') })
    useModelStore.setState({ modelId: 'mdl_b', model: door('mdl_a'), undoStack: [entry(5, 5.25)] })

    expect(await store().dispatch(setStile(5.5))).toBe(false)
    expect(post).not.toHaveBeenCalled()

    await store().load('mdl_a')
    expect(store().histories).not.toHaveProperty('mdl_b')
  })
})

// A stand-in for the browser's EventSource: connectEvents subscribes through it.
class FakeEventSource {
  static last: FakeEventSource
  private listeners = new Map<string, Set<(ev: MessageEvent) => void>>()
  closed = false
  constructor(public url: string) {
    FakeEventSource.last = this
  }
  addEventListener(type: string, fn: (ev: MessageEvent) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type)!.add(fn)
  }
  removeEventListener(type: string, fn: (ev: MessageEvent) => void) {
    this.listeners.get(type)?.delete(fn)
  }
  close() {
    this.closed = true
  }
  emit(type: string, data?: unknown) {
    for (const fn of this.listeners.get(type) ?? []) fn({ data: JSON.stringify(data) } as MessageEvent)
  }
}

describe('connectEvents', () => {
  it('a model_changed from another writer refreshes the model as a remote commit', async () => {
    vi.stubGlobal('EventSource', FakeEventSource)
    const model = door('mdl_a')
    const theirs = change(model, setStile(6))
    refetch.mockResolvedValue(theirs)
    useModelStore.setState({ modelId: 'mdl_a', model, undoStack: [entry(4.75, 5)] })
    const disconnect = store().connectEvents()
    const es = FakeEventSource.last

    es.emit('model_changed', { id: 'mdl_a', rev: model.rev }) // the echo of this window's own write
    es.emit('model_changed', { id: 'mdl_other', rev: 9 }) // another piece
    await settle()
    expect(refetch).not.toHaveBeenCalled()

    es.emit('model_changed', { id: 'mdl_a', rev: theirs.rev })
    await vi.waitFor(() => expect(store().commit.kind).toBe('remote'))
    expect(store().model).toBe(theirs)
    expect(store().undoStack).toEqual([])
    expect(store().toast).toBe('Model updated externally — undo history cleared')

    disconnect()
    expect(es.closed).toBe(true)
  })

  it('a late echo of an earlier post of ours, after all of them landed, is ours: no refetch, no toast', async () => {
    vi.stubGlobal('EventSource', FakeEventSource)
    const model = door('mdl_a')
    fakeServer({ mdl_a: model })
    useModelStore.setState({ modelId: 'mdl_a', model })
    const disconnect = store().connectEvents()

    expect(await Promise.all([store().dispatch(setStile(5.25)), store().dispatch(setStile(5.5))])).toEqual([true, true])
    expect(store().saving).toBe(false)
    expect(store().model!.rev).toBe(3)

    FakeEventSource.last.emit('model_changed', { id: 'mdl_a', rev: 2 }) // the first post's echo, late
    await settle()

    expect(refetch).not.toHaveBeenCalled()
    expect(store().toast).toBeNull()
    expect(store().undoStack).toHaveLength(2)
    expect(store().commit.kind).toBe('edit')
    disconnect()
  })

  it('ignores model_changed while this window’s posts are still on their way', async () => {
    vi.stubGlobal('EventSource', FakeEventSource)
    const model = door('mdl_a')
    let answer!: (r: OpResult) => void
    post.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    useModelStore.setState({ modelId: 'mdl_a', model })
    const disconnect = store().connectEvents()

    const ok = store().dispatch(setStile(5.25))
    await settle()
    FakeEventSource.last.emit('model_changed', { id: 'mdl_a', rev: 2 })
    await settle()
    expect(refetch).not.toHaveBeenCalled()

    answer(accepted(2))
    expect(await ok).toBe(true)
    expect(store().commit.kind).toBe('edit')
    disconnect()
  })
})
