// The Doors shelf (digest §2.9), ported from the approved mockup (M:683-709, M:2118-2135): a
// dialog over the whole screen that lays the library's doors side by side, drawn to one scale on
// a ledge, so their real sizes can be compared. "Start a new door from this" makes a new piece
// from the item in the open piece's job and opens it. On an empty piece the button is "Start
// from this door" instead, and the empty piece itself becomes the door (model/fillOps.ts): one
// undo step, no second piece left behind.
//   - The pictures are the stage's own drawing (drawDoor, or drawGeneric for a piece that isn't
//     a door) seen from the front at 2.7 px an inch and painted by stagePaths; there is no
//     second painter.
//   - The shelf has no Escape of its own: DesignerScreen's handler closes it (§2.14).
//   - It reads the library when it opens, so a style just saved is on it.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { buildStarterPieces } from '@tenon/core'
import type { CutlistOpts, Model } from '@tenon/core'
import { createModel } from '../../lib/jobsApi.js'
import { getLibraryItem, listLibrary } from '../../lib/libraryApi.js'
import { useModelStore } from '../../lib/modelStore.js'
import { drawDoor } from '../drawing/doorScene.js'
import type { DoorDrawOpts } from '../drawing/doorScene.js'
import { drawGeneric } from '../drawing/genericScene.js'
import { boundsOf, cam, sortShapes } from '../drawing/projection.js'
import { stagePaths } from '../drawing/stagePaths.js'
import type { StagePath } from '../drawing/stagePaths.js'
import { lower } from '../model/cutView.js'
import { fillOps } from '../model/fillOps.js'
import { frac, inT } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { useJob } from './TopBar.js'
import { designerData, useCutlistOpts, woodOf } from './useDesignerData.js'
import type { DesignerData } from './useDesignerData.js'

const SCALE = 2.7 // px an inch
const FRONT = cam(0, 0)
const PLAIN: DoorDrawOpts = { apart: false, pick: null, hoverPart: null, lit: new Set(), dropFace: null }

const TAG_OPEN = 'Your open door started from this'
const TAG_SAVED = 'Saved by you'
const START_NEW = 'Start a new door from this'
const START_HERE = 'Start from this door'

interface ShelfItem {
  id: string
  name: string
  doc: Model
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

// The starters' names, in the order the shelf lists them.
let starters: string[] | null = null
const starterNames = (): string[] =>
  (starters ??= buildStarterPieces()
    .filter((p) => p.shelf === 'doors') // the Cases shelf is listed by its own page (build 2a, Task 16)
    .map((p) => p.name))

// The starters first, in their own order, then what the user saved, as the library listed it.
function inShelfOrder(items: ShelfItem[]): ShelfItem[] {
  const names = starterNames()
  const rank = (i: ShelfItem): number => {
    const at = names.indexOf(i.name)
    return at < 0 ? names.length : at
  }
  return [...items].sort((a, b) => rank(a) - rank(b))
}

// The doors shelf's items, each with its document, read when the shelf opens. An item that can't
// be read (deleted since the listing, a bad row) is left off and the toast says why; the rest stay.
function useShelfItems(): ShelfItem[] {
  const [items, setItems] = useState<ShelfItem[]>([])
  useEffect(() => {
    let live = true
    async function read() {
      const got = await Promise.allSettled((await listLibrary('doors')).map((r) => getLibraryItem(r.id)))
      if (!live) return
      setItems(inShelfOrder(got.flatMap((r) => (r.status === 'fulfilled' ? [{ id: r.value.id, name: r.value.name, doc: r.value.doc as Model }] : []))))
      const failed = got.find((r): r is PromiseRejectedResult => r.status === 'rejected')
      if (failed) useScreenStore.getState().showToast(messageOf(failed.reason))
    }
    read().catch((e) => {
      if (live) useScreenStore.getState().showToast(messageOf(e))
    })
    return () => {
      live = false
    }
  }, [])
  return items
}

// ── The pictures ────────────────────────────────────────────────────────────

interface Picture {
  w: number
  h: number
  paths: StagePath[]
}

// The piece seen from the front, standing on the shelf's ledge: its left at 0, its top at 0.
function pictureOf({ model, door }: DesignerData): Picture | null {
  if (!model) return null
  const drawing = door ? drawDoor(model, door, PLAIN) : drawGeneric(model, PLAIN)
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
  const pr = { s: SCALE, ox: -lo[0] * SCALE, oy: hi[1] * SCALE } // y runs up the door, down the picture
  return {
    w: Math.round((hi[0] - lo[0]) * SCALE),
    h: Math.round((hi[1] - lo[1]) * SCALE),
    paths: stagePaths(sortShapes(drawing.shapes, FRONT), drawing.decals, FRONT, pr),
  }
}

// "42 × 80 × 1 3/4″, white oak": the piece's box and its wood.
function sizeLine(data: DesignerData): string {
  const { model, door } = data
  const size = door?.size ?? model?.piece?.size
  if (!model || !size) return ''
  const species = door?.species ?? model.boards[0]?.species
  return `${frac(size[0]).s} × ${frac(size[1]).s} × ${inT(size[2])}` + (species ? `, ${lower(woodOf(data, species))}` : '')
}

function Item({
  item,
  tag,
  opts,
  label,
  onStart,
}: {
  item: ShelfItem
  tag: string
  opts: CutlistOpts
  label: string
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
      <p className="iname">{item.name}</p>
      <p className="isize">{sizeLine(data)}</p>
      <p className="itag">{tag}</p>
      <button className="btn usebtn" onClick={onStart}>
        {label}
      </button>
    </div>
  )
}

// ── The shelf ───────────────────────────────────────────────────────────────

export function DoorsShelf() {
  const open = useScreenStore((s) => s.shelfOpen)
  return open ? <Shelf /> : null
}

function Shelf() {
  const navigate = useNavigate()
  const modelId = useModelStore((s) => s.modelId)
  const jobId = useModelStore((s) => s.jobId)
  const from = useModelStore((s) => s.model?.piece?.from ?? null)
  // The same test as the stage's "This piece is empty" note.
  const empty = useModelStore((s) => !s.loading && s.model !== null && s.model.boards.length === 0)
  const job = useJob(jobId, modelId)
  const items = useShelfItems()
  const opts = useCutlistOpts()
  const starting = useRef(false)
  const names = starterNames()

  const close = () => useScreenStore.getState().set({ shelfOpen: false })
  const tagOf = (item: ShelfItem): string => {
    if (!names.includes(item.name)) return TAG_SAVED
    return from?.library_id === item.id ? TAG_OPEN : ''
  }

  // The new piece is made in the open piece's job and opened; the screen state resets as the
  // screen takes it up (DesignerScreen), and the toast, which a piece change leaves, says so.
  async function start(item: ShelfItem) {
    if (starting.current) return
    starting.current = true
    const screen = useScreenStore.getState()
    try {
      const made = await createModel({ name: item.name, job_id: jobId ?? undefined, from_library_id: item.id })
      // The shelf was closed (or another piece opened) while the request was out: the door is made
      // and is in the job's tabs, but the person has gone elsewhere, so they are not taken to it.
      if (!useScreenStore.getState().shelfOpen || useModelStore.getState().modelId !== modelId) {
        starting.current = false
        return
      }
      screen.set({ shelfOpen: false })
      navigate(`/designer/${made.id}`)
      screen.showToast(
        `Started a new door from ${item.name}` +
          (job ? ` in the ${job.title} job. Your other doors are in the tabs at the top.` : '.'),
      )
    } catch (e) {
      starting.current = false
      screen.showToast(messageOf(e))
    }
  }

  // The empty piece becomes the door, through the store's one commit path. A piece with no size
  // gets one first, on its own (that can't be undone); the door is the next batch, the undo step.
  // The shelf closes at once: the engine on this side has taken (or refused) both by then.
  async function fill(item: ShelfItem) {
    if (starting.current) return
    const model = useModelStore.getState().model
    if (!model) return
    starting.current = true
    const screen = useScreenStore.getState()
    const { piece, build } = fillOps(model, item)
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
    if (await sent) screen.showToast(`Started this piece from ${item.name}. Undo takes it back to empty.`)
  }

  return (
    <div
      className="scrim"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="shelf" role="dialog" aria-label="Doors shelf">
        <div className="shelfhead">
          <h2>Doors shelf</h2>
          <button className="btn" onClick={close}>
            Close
          </button>
        </div>
        <p className="lede">
          {'Drawn to the same scale, so you can see their real sizes side by side. ' +
            (empty
              ? 'Starting from one makes this empty piece that door.'
              : 'Starting from one adds a new door' +
                (job ? ` to the ${job.title} job; the door you have open stays in its tab.` : '.'))}
        </p>
        <div className="ledge">
          {items.map((item) => (
            <Item
              key={item.id}
              item={item}
              tag={tagOf(item)}
              opts={opts}
              label={empty ? START_HERE : START_NEW}
              onStart={() => void (empty ? fill(item) : start(item))}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
