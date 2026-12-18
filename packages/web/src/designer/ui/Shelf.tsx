// The Doors shelf and the Cases shelf (digest §2.9; build 2a, Task 19), ported from the approved
// mockup (M:683-709, M:2118-2135): a dialog over the whole screen that lays one shelf of the library
// side by side, drawn to one scale on a ledge, so their real sizes can be compared. "Start a new door
// from this" ("Start a new cabinet from this") makes a new piece from the item in the open piece's job
// and opens it; the server builds a built-in starter fresh from How I build. On an empty piece the
// button is "Start from this door" ("Start from this cabinet") instead, and the empty piece itself
// becomes the item (model/fillOps.ts): one undo step, no second piece left behind. A built-in starter
// is built fresh here first, from How I build and the door, hinge and slide it names, as the server
// would build it (fillOps.ts asStarted): its button waits while they are read.
//   - The pictures are the stage's own drawing (drawCabinet, drawDoor, or drawGeneric for a piece that
//     is neither) seen from the front at 2.7 px an inch and painted by stagePaths; there is no second
//     painter.
//   - The items are listed by the names the library gives them: the built-in starters first, in the
//     library's order, then what Brian saved. No starter is built to list it.
//   - The shelf has no Escape of its own: DesignerScreen's handler closes it (§2.14).
//   - It reads the library when it opens, so a style just saved is on it.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { cabinetWoodOf } from '@tenon/core'
import type { CutlistOpts, Model } from '@tenon/core'
import { createModel } from '../../lib/jobsApi.js'
import { getLibraryItem, listLibrary } from '../../lib/libraryApi.js'
import { useModelStore } from '../../lib/modelStore.js'
import { useCabinetSources } from '../../lib/useCabinetSources.js'
import { useHowIBuild } from '../../lib/useHowIBuild.js'
import { drawCabinet } from '../drawing/cabinetScene.js'
import { drawDoor } from '../drawing/doorScene.js'
import type { DoorDrawOpts } from '../drawing/doorScene.js'
import { drawGeneric } from '../drawing/genericScene.js'
import { boundsOf, cam, sortShapes } from '../drawing/projection.js'
import { stagePaths } from '../drawing/stagePaths.js'
import type { StagePath } from '../drawing/stagePaths.js'
import { lower } from '../model/cutView.js'
import { asStarted, fillOps } from '../model/fillOps.js'
import type { ShelfItem } from '../model/fillOps.js'
import { frac, inT } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import type { ShelfName } from '../screenStore.js'
import { useJob } from './TopBar.js'
import { designerData, pieceDoor, useCutlistOpts, woodOf } from './useDesignerData.js'
import type { DesignerData } from './useDesignerData.js'

const SCALE = 2.7 // px an inch
const FRONT = cam(0, 0)
const PLAIN: DoorDrawOpts = { apart: false, pick: null, hoverPart: null, lit: new Set(), dropFace: null }

const TAG_SAVED = 'Saved by you'

// Each shelf's words. The Doors shelf's are build 1's.
interface Words {
  title: string
  tagOpen: string
  startNew: string
  startHere: string
  ledeHere: string
  ledeNew: (job: string | null) => string
  startedNew: (name: string, job: string | null) => string
}

const WORDS: Record<ShelfName, Words> = {
  doors: {
    title: 'Doors shelf',
    tagOpen: 'Your open door started from this',
    startNew: 'Start a new door from this',
    startHere: 'Start from this door',
    ledeHere: 'Starting from one makes this empty piece that door.',
    ledeNew: (job) => 'Starting from one adds a new door' + (job ? ` to the ${job} job; the door you have open stays in its tab.` : '.'),
    startedNew: (name, job) =>
      `Started a new door from ${name}` + (job ? ` in the ${job} job. Your other doors are in the tabs at the top.` : '.'),
  },
  cases: {
    title: 'Cases shelf',
    tagOpen: 'Your open cabinet started from this',
    startNew: 'Start a new cabinet from this',
    startHere: 'Start from this cabinet',
    ledeHere: 'Starting from one makes this empty piece that cabinet.',
    ledeNew: (job) =>
      'Starting from one adds a new cabinet' + (job ? ` to the ${job} job; the piece you have open stays in its tab.` : '.'),
    startedNew: (name, job) =>
      `Started a new cabinet from ${name}` + (job ? ` in the ${job} job. Your other pieces are in the tabs at the top.` : '.'),
  },
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

// The built-in starters first, in the order the library lists them, then what Brian saved.
const inShelfOrder = (items: ShelfItem[]): ShelfItem[] => [
  ...items.filter((i) => i.starter_key !== null),
  ...items.filter((i) => i.starter_key === null),
]

// The shelf's items, each with its document, read when the shelf opens. An item that can't be read
// (deleted since the listing, a bad row) is left off and the toast says why; the rest stay.
function useShelfItems(shelf: ShelfName): ShelfItem[] {
  const [items, setItems] = useState<ShelfItem[]>([])
  useEffect(() => {
    let live = true
    async function read() {
      const got = await Promise.allSettled((await listLibrary(shelf)).map((r) => getLibraryItem(r.id)))
      if (!live) return
      setItems(
        inShelfOrder(
          got.flatMap((r) =>
            r.status === 'fulfilled'
              ? [{ id: r.value.id, name: r.value.name, doc: r.value.doc as Model, shelf: r.value.shelf ?? shelf, starter_key: r.value.starter_key ?? null }]
              : [],
          ),
        ),
      )
      const failed = got.find((r): r is PromiseRejectedResult => r.status === 'rejected')
      if (failed) useScreenStore.getState().showToast(messageOf(failed.reason))
    }
    read().catch((e) => {
      if (live) useScreenStore.getState().showToast(messageOf(e))
    })
    return () => {
      live = false
    }
  }, [shelf])
  return items
}

// ── The pictures ────────────────────────────────────────────────────────────

interface Picture {
  w: number
  h: number
  paths: StagePath[]
}

// The piece seen from the front, standing on the shelf's ledge: its left at 0, its top at 0. A cabinet
// with its fronts on, and without the outlines of its open openings: a picture picks nothing.
function pictureOf(data: DesignerData): Picture | null {
  const { model, cabinet } = data
  if (!model) return null
  const door = pieceDoor(data)
  const drawn = cabinet ? drawCabinet(model, cabinet, { ...PLAIN, fronts: true }) : door ? drawDoor(model, door, PLAIN) : drawGeneric(model, PLAIN)
  const drawing = { ...drawn, shapes: drawn.shapes.filter((s) => s.kind !== 'opening') }
  const lo = [Infinity, Infinity]
  const hi = [-Infinity, -Infinity]
  for (const shape of drawing.shapes) {
    const { min, max } = boundsOf(shape)
    for (const i of [0, 1]) {
      lo[i] = Math.min(lo[i], min[i])
      hi[i] = Math.max(hi[i], max[i])
    }
  }
  if (![...lo, ...hi].every(Number.isFinite)) return null // nothing to draw
  const pr = { s: SCALE, ox: -lo[0] * SCALE, oy: hi[1] * SCALE } // y runs up the piece, down the picture
  return {
    w: Math.round((hi[0] - lo[0]) * SCALE),
    h: Math.round((hi[1] - lo[1]) * SCALE),
    paths: stagePaths(sortShapes(drawing.shapes, FRONT), drawing.decals, FRONT, pr),
  }
}

// "42 × 80 × 1 3/4″, white oak": the piece's box and its wood (a cabinet's: its face frame's).
function sizeLine(data: DesignerData): string {
  const { model, cabinet } = data
  const door = pieceDoor(data)
  const size = door?.size ?? model?.piece?.size
  if (!model || !size) return ''
  const species = cabinet ? cabinetWoodOf(model) : (door?.species ?? model.boards[0]?.species)
  return `${frac(size[0]).s} × ${frac(size[1]).s} × ${inT(size[2])}` + (species ? `, ${lower(woodOf(data, species))}` : '')
}

function Item({
  item,
  tag,
  opts,
  label,
  waiting,
  onStart,
}: {
  item: ShelfItem
  tag: string
  opts: CutlistOpts
  label: string
  waiting: boolean // How I build, or the entries it names, still being read: the button waits
  onStart: () => void
}) {
  const data = useMemo(() => designerData(item.doc, opts), [item.doc, opts])
  const picture = useMemo(() => pictureOf(data), [data])
  return (
    <div className="item">
      <div className="pic">
        {picture && (
          <svg
            width={picture.w}
            height={picture.h}
            viewBox={`0 0 ${picture.w} ${picture.h}`}
            overflow="visible"
            role="img"
            aria-label={`${item.name}, front view`}
          >
            {picture.paths.map((p, i) => (
              <path key={i} d={p.d} fill={p.fill} fillOpacity={p.fillOpacity} stroke={p.stroke} strokeWidth={p.sw} strokeLinejoin="round" />
            ))}
          </svg>
        )}
      </div>
      <p className="iname" title={item.name}>{item.name}</p>
      <p className="isize">{sizeLine(data)}</p>
      <p className="itag">{tag}</p>
      <button className="btn usebtn" disabled={waiting} onClick={onStart}>
        {label}
      </button>
    </div>
  )
}

// ── The shelf ───────────────────────────────────────────────────────────────

// The shelf the screen has open, if any; another shelf is a fresh one.
export function OpenShelf() {
  const open = useScreenStore((s) => s.shelfOpen)
  const shelf = useScreenStore((s) => s.shelf)
  return open ? <Shelf key={shelf} shelf={shelf} /> : null
}

export function Shelf({ shelf }: { shelf: ShelfName }) {
  const navigate = useNavigate()
  const modelId = useModelStore((s) => s.modelId)
  const jobId = useModelStore((s) => s.jobId)
  const from = useModelStore((s) => s.model?.piece?.from ?? null)
  // The same test as the stage's "This piece is empty" note.
  const empty = useModelStore((s) => !s.loading && s.model !== null && s.model.boards.length === 0)
  const job = useJob(jobId, modelId)
  const items = useShelfItems(shelf)
  const opts = useCutlistOpts()
  // What a starter is built fresh from, read again as the shelf opens (the server reads them on every
  // copy it makes). Every hook read every render.
  const { shop, loading: shopLoading } = useHowIBuild({ revalidate: true })
  const { sources, loading: sourcesLoading, failed: sourcesFailed, retry } = useCabinetSources({ revalidate: true, skip: shelf !== 'cases' })
  // A built-in starter waits for How I build, and a cabinet for the library entries it takes too (a door
  // is built from How I build alone), and says so when they couldn't be read; what Brian saved is copied
  // as it is, and waits for nothing.
  const waits = (item: ShelfItem): boolean =>
    item.starter_key !== null && (shopLoading || (item.shelf === 'cases' && (sourcesLoading || sourcesFailed)))
  const [refusal, setRefusal] = useState<string | null>(null)
  const starting = useRef(false)
  const words = WORDS[shelf]

  const close = () => useScreenStore.getState().set({ shelfOpen: false })
  const tagOf = (item: ShelfItem): string => {
    if (item.starter_key === null) return TAG_SAVED
    return from?.library_id === item.id ? words.tagOpen : ''
  }

  // The new piece is made in the open piece's job and opened; the screen state resets as the
  // screen takes it up (DesignerScreen), and the toast, which a piece change leaves, says so.
  async function start(item: ShelfItem) {
    if (starting.current) return
    starting.current = true
    const screen = useScreenStore.getState()
    try {
      const made = await createModel({ name: item.name, job_id: jobId ?? undefined, from_library_id: item.id })
      // The shelf was closed (or another piece opened) while the request was out: the piece is made
      // and is in the job's tabs, but the person has gone elsewhere, so they are not taken to it.
      if (!useScreenStore.getState().shelfOpen || useModelStore.getState().modelId !== modelId) {
        starting.current = false
        return
      }
      screen.set({ shelfOpen: false })
      navigate(`/designer/${made.id}`)
      screen.showToast(words.startedNew(item.name, job?.title ?? null))
    } catch (e) {
      starting.current = false
      screen.showToast(messageOf(e))
    }
  }

  // The empty piece becomes the item, through the store's one commit path. A built-in starter is built
  // fresh first; one How I build makes impossible is refused in the server's words, on the shelf, and
  // nothing is sent (a fault in building it is thrown, not swallowed). A piece with no size gets one
  // first, on its own (that can't be undone); the item is the next batch, the undo step. The shelf
  // closes at once: the engine on this side has taken (or refused) both by then.
  function fill(item: ShelfItem) {
    if (starting.current) return
    const model = useModelStore.getState().model
    if (!model) return
    if (waits(item)) return // the button waits; a click that beat it does nothing
    const started = asStarted(item, shop, sources)
    if ('refusal' in started) {
      setRefusal(started.refusal)
      return
    }
    setRefusal(null)
    starting.current = true
    const screen = useScreenStore.getState()
    const { piece, build } = fillOps(model, started)
    const took = (ops: typeof build): Promise<boolean> | null => {
      const n = useModelStore.getState().commit.n
      const sent = useModelStore.getState().dispatch(ops)
      return useModelStore.getState().commit.n !== n ? sent : null // null: refused here; its refusal shows
    }
    if (piece.length > 0 && !took(piece)) {
      starting.current = false
      return
    }
    const sent = took(build)
    if (!sent) {
      starting.current = false
      return
    }
    screen.set({ shelfOpen: false })
    void sent.then((ok) => {
      if (ok) screen.showToast(`Started this piece from ${item.name}. Undo takes it back to empty.`)
    })
  }

  return (
    <div
      className="scrim"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="shelf" role="dialog" aria-label={words.title}>
        <div className="shelfhead">
          <h2>{words.title}</h2>
          <button className="btn" onClick={close}>
            Close
          </button>
        </div>
        <p className="lede">
          {'Drawn to the same scale, so you can see their real sizes side by side. ' +
            (empty ? words.ledeHere : words.ledeNew(job?.title ?? null))}
        </p>
        {refusal && (
          <p className="warn" role="alert">
            {refusal}
          </p>
        )}
        {empty && shelf === 'cases' && sourcesFailed && (
          <p className="warn" role="status">
            {"The library couldn't be read, so these wait for the hinge and slide they take from it. "}
            <button className="lnk" onClick={retry}>
              Try again
            </button>
          </p>
        )}
        <div className="ledge">
          {items.map((item) => (
            <Item
              key={item.id}
              item={item}
              tag={tagOf(item)}
              opts={opts}
              label={empty ? words.startHere : words.startNew}
              waiting={empty && waits(item)}
              onStart={() => (empty ? fill(item) : void start(item))}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
