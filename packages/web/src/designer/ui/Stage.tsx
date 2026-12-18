// The middle of the screen (digest §1.3, §2.3–2.7, §2.13, §3): the drawing of the piece with the
// stage bar, the sizes on it, "shaped later" badges, the pins at a picked rail's ends and the hint,
// and the refusal and the why popover over them; or, while a joint is up close, that joint with
// the joint bar and its steppers. Ported from the approved mockup (M:283-371, M:397-404, its
// pointer handlers and renderVals).
//   - The drawing: a door through doorScene, a cabinet through cabinetScene (its fronts shown or
//     hidden), any other model as plain boards (genericScene), each face a path that says its part,
//     axis and sign, and a cabinet's opening outline the opening it is; painted by stagePaths, sized
//     by dims.ts. Up close: jointScene's solids, cut and hatched in half when asked, sized by jointDims.
//   - Dragging turns it (up close, the close-up's own view); a click on a part picks it, on an
//     opening's outline picks the opening, on the background unpicks; up close a click only closes
//     the why popover. With a tray item armed, a click on a part's face places the item there
//     instead, and anywhere else does nothing; the tray's drop asks the stage where on a face it
//     landed (`hitAt`). Hovering a number lights
//     the parts it moves (partsUsing), hovering a cut row the row's boards; up close nothing lights.
//   - It fits the stage as D§2.6 says, measured by a ResizeObserver (772 × 756 while it measures
//     nothing), and keeps its scale while a number is typed.
//   - After an edit it eases from what it drew to the new drawing over 320 ms (tween), but not
//     under reduced motion, nor from one kind of drawing to another.
// A piece with no boards shows what to do instead: start from a shelf. The stage has no Escape of its
// own: an input on it cancels itself, and DesignerScreen has the screen's one Escape.

import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import type { Model, ShopDefaults } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { useHowIBuild } from '../../lib/useHowIBuild.js'
import { drawCabinet, layOutlines, pickOnFront } from '../drawing/cabinetScene.js'
import { doorDims, jointDims, placeLabels } from '../drawing/dims.js'
import { HIDDEN_LINE, drawDoor } from '../drawing/doorScene.js'
import type { DoorDrawOpts } from '../drawing/doorScene.js'
import { drawGeneric } from '../drawing/genericScene.js'
import { jointScene } from '../drawing/jointScene.js'
import type { JointMode } from '../drawing/jointScene.js'
import { DOOR_PAD, JOINT_PAD, boundsOf, cam, fitView, project, sortShapes } from '../drawing/projection.js'
import type { Cam, Pad, Projected, Shape } from '../drawing/projection.js'
import { segPath, stagePaths } from '../drawing/stagePaths.js'
import { TWEEN_MS, easeOut, tweenFrame } from '../drawing/tween.js'
import type { Frame } from '../drawing/tween.js'
import { partsUsing } from '../model/affected.js'
import type { CutRowView } from '../model/cutView.js'
import { closeUpRail, groupOf } from '../model/door.js'
import type { Door, RailWhich } from '../model/door.js'
import { faceOf, hitOnFace } from '../model/hardwarePlace.js'
import type { HitAt, HitFace } from '../model/hardwarePlace.js'
import { useScreenStore } from '../screenStore.js'
import type { ScreenState, ShelfName } from '../screenStore.js'
import { armedHint, usePlaceHardware } from './HardwareTray.js'
import { JointBar } from './JointBar.js'
import { closeUpTitle } from './JointCard.js'
import { Refusal } from './Refusal.js'
import { StageBar } from './StageBar.js'
import { DimLines, StageLabels } from './StageLabels.js'
import { disarm, openJoint, pickHardware, pickOpening, pickPart, reducedMotion, unpick } from './transitions.js'
import { designerData, pieceDoor, useCutlistOpts, useDesignerData } from './useDesignerData.js'
import type { DesignerData } from './useDesignerData.js'
import { WhyPopover } from './WhyPopover.js'

const STAGE = { w: 772, h: 756 } // what the stage is taken to measure when it measures nothing
const BG = '#E3E7EB'
const CLICK_PX = 4 // a press that moves less than this is a click
const YAW_PER_PX = 0.45 // degrees
const PITCH_PER_PX = 0.35
const PITCH = { door: { min: -12, max: 88 }, joint: { min: -70, max: 88 } }
// The hints, in the piece's word: "cabinet" on a cabinet, "door" on any other piece, as in build 1.
const HINT = {
  whole: (piece: string) =>
    `Drag to turn the ${piece}. Click a part to see its sizes, or the magnifier beside a joint size to see a joint up close.`,
  rail: (piece: string) => `Drag to turn the ${piece}. The round buttons at the ends of the rail show its joint up close.`,
  joint: 'Drag to turn the joint. Dashed lines are hidden edges.',
}
const RAIL_WORDS: Record<RailWhich, string> = { top: 'top rail', bottom: 'bottom rail', divider: 'middle rail' }
const SHELVES: [ShelfName, string][] = [
  ['doors', 'Doors shelf'],
  ['cases', 'Cases shelf'],
]

type Drag = {
  x0: number
  y0: number
  yaw: number
  pitch: number
  moved: boolean
  part: string | null
  opening: string | null // a cabinet opening's outline pressed on: "<block>:<section>"
  face: HitFace | null // the face pressed on, for an armed item
  joint: string | null // the joint group whose close-up the drag turns; null: the whole door
}
type Anim = { from: Frame; t0: number }

// The close-up on screen: the joint asked for, on a frame door that has its rail.
const closeUpOf = (d: DesignerData, joint: ScreenState['joint']): ScreenState['joint'] =>
  joint && d.door?.kind === 'frame' && closeUpRail(d.door, joint.key) ? joint : null

// What kind of drawing the piece makes: an edit eases only between two of a kind.
const kindOf = (d: DesignerData, joint: ScreenState['joint']): string =>
  `${pieceDoor(d)?.kind ?? 'boards'}|${closeUpOf(d, joint)?.key ?? ''}`

// ── What is drawn ───────────────────────────────────────────────────────────

// The parts a hovered number moves, and a hovered cut row's boards.
function litParts(model: Model | null, hoverNum: string | null, hoverRow: string | null, rows: CutRowView[], shop: ShopDefaults, scope?: string): Set<string> {
  const lit = new Set<string>(model && hoverNum ? partsUsing(model, hoverNum, shop, scope) : [])
  for (const id of rows.find((r) => r.key === hoverRow)?.boardIds ?? []) lit.add(id)
  return lit
}

// The drawing and its sizes for what is on screen now: a door on its own drawn as a door; a cabinet as
// a cabinet, its fronts shown or hidden (a cabinet's door picked is still the cabinet's: never pulled
// apart); any other piece as its boards.
function frameOf(d: DesignerData, o: DoorDrawOpts, fronts: boolean): Frame | null {
  const { model, result, cabinet } = d
  const door = pieceDoor(d)
  if (!model || !result) return null
  const drawing = cabinet ? drawCabinet(model, cabinet, { ...o, fronts }) : door ? drawDoor(model, door, o) : drawGeneric(model, o)
  return { ...drawing, dims: doorDims(model, door, result.explain, o.pick, cabinet ? false : o.apart) }
}

// A rail's joint up close: its solids and hidden lines, and the close-up's sizes and steppers.
function jointFrameOf(d: DesignerData, group: string, mode: JointMode, c: Cam): Frame | null {
  const { model, door } = d
  if (!model || !door) return null
  const scene = jointScene(model, door, group, mode, d.species, d.swing, c)
  const dims = jointDims(model, door, group, mode, scene, d.species, d.swing)
  return { shapes: scene.shapes, hidden: scene.dashed, decals: [], badges: [], dims }
}

// The round buttons at a picked rail's two ends, on its front face, half way up.
// None while a joint is open.
function pinsOf(door: Door | null, frame: Frame, pick: DoorDrawOpts['pick'], open: boolean, c: Cam, pr: Projected) {
  const id = open ? undefined : pick?.part
  const found = id && door ? groupOf(door, id) : null
  const rail = found && door && closeUpRail(door, found.key) // a rail across the door: it has a close-up
  const shape = rail && frame.shapes.find((s) => s.id === id)
  if (door?.kind !== 'frame' || !rail || !shape) return []
  const { min, max } = boundsOf(shape)
  return [min[0], max[0]].map((x, i) => {
    const [px, py] = project([x, (min[1] + max[1]) / 2, max[2]], c, pr)
    return { key: i, x: Math.round(px), y: Math.round(py), group: rail.key, which: rail.which }
  })
}

// ── Hooks ───────────────────────────────────────────────────────────────────

// The stage's size, kept up to date by a ResizeObserver.
function useStageSize(ref: RefObject<HTMLElement>): { w: number; h: number } {
  const [size, setSize] = useState(STAGE)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const w = Math.round(el.clientWidth)
      const h = Math.round(el.clientHeight)
      const next = w > 0 && h > 0 ? { w, h } : STAGE
      setSize((s) => (s.w === next.w && s.h === next.h ? s : next))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return size
}

// Where the drawing sits (D§2.6): its scale is kept from one drawing to the next, so typing a
// number doesn't make it jump, unless it no longer fits or could grow 1.8× (fitView). A new
// `epoch` fits it afresh. `pad`: the room kept round the whole door, or round a close-up.
function useFit(ordered: Shape[], c: Cam, stage: { w: number; h: number }, epoch: string, pad: Pad): Projected {
  const kept = useRef<{ s: number; epoch: string } | null>(null)
  const prev = kept.current?.epoch === epoch ? kept.current.s : undefined
  const pr = fitView(ordered, c, stage, pad, prev)
  useLayoutEffect(() => {
    kept.current = { s: pr.s, epoch }
  })
  return pr
}

// ── The stage ───────────────────────────────────────────────────────────────

// `hitAt`: set to where on a face a point of the screen lies, for the tray's drop. `readOnly` (a
// phone): the sizes on the drawing are text, and turning, picking and the pins still work. The
// whole piece's hint (it names the magnifier), "Hide the fronts" and the empty piece's shelf buttons
// are left off: a phone draws a cabinet whole. The stage and its hints call the piece what it is: "The
// cabinet" on a cabinet, "The door" on any other piece.
export function Stage({ hitAt, readOnly }: { hitAt?: MutableRefObject<HitAt | null>; readOnly: boolean }) {
  const data = useDesignerData()
  const { model, door } = data
  const loading = useModelStore((s) => s.loading)
  const error = useModelStore((s) => s.error)
  const view = useScreenStore((s) => s.view)
  const apart = useScreenStore((s) => s.apart)
  const shown = useScreenStore((s) => s.fronts)
  const fronts = readOnly || shown // a phone has no button to show them again
  const pick = useScreenStore((s) => s.pick)
  const hoverPart = useScreenStore((s) => s.hoverPart)
  const hoverNum = useScreenStore((s) => s.hoverNum)
  const hoverRow = useScreenStore((s) => s.hoverRow)
  const editing = useScreenStore((s) => s.editing)
  const joint = useScreenStore((s) => s.joint)
  const jointMode = useScreenStore((s) => s.jointMode)
  const armed = useScreenStore((s) => s.armed)
  const dropFace = useScreenStore((s) => s.dropFace)
  const place = usePlaceHardware()
  const opts = useCutlistOpts()
  const ref = useRef<HTMLElement>(null)
  const stage = useStageSize(ref)
  const [refits, setRefits] = useState(0)
  const refit = () => setRefits((n) => n + 1)
  const [anim, setAnim] = useState<Anim | null>(null)
  const [now, setNow] = useState(0)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<Drag | null>(null)
  const drawn = useRef<{ frame: Frame; kind: string } | null>(null)
  const optsRef = useRef(opts)
  optsRef.current = opts

  // An edit eases from what was drawn; anything else that swaps the piece (undo, redo, a load,
  // another writer) redraws at once and refits.
  useEffect(
    () =>
      useModelStore.subscribe((s, prev) => {
        if (s.commit.n === prev.commit.n || s.model === prev.model) return
        const was = drawn.current
        const { pick, joint } = useScreenStore.getState()
        const kind = kindOf(designerData(s.model, optsRef.current, pick), joint)
        if (s.commit.kind !== 'edit') {
          setAnim(null)
          setRefits((n) => n + 1)
        } else if (!was || reducedMotion() || was.kind !== kind) {
          setAnim(null)
        } else {
          const t0 = performance.now()
          setAnim({ from: was.frame, t0 })
          setNow(t0)
        }
      }),
    [],
  )
  useEffect(() => {
    if (!anim) return
    let id = requestAnimationFrame(function tick() {
      const t = performance.now()
      if (t - anim.t0 >= TWEEN_MS) setAnim(null)
      else {
        setNow(t)
        id = requestAnimationFrame(tick)
      }
    })
    return () => cancelAnimationFrame(id)
  }, [anim])

  const closeUp = closeUpOf(data, joint)
  const which = closeUp?.key ?? null // the joint group up close
  const closeRail = which && door ? closeUpRail(door, which) : null
  const turn = closeUp ?? view
  const c = useMemo(() => cam(turn.yaw, turn.pitch), [turn.yaw, turn.pitch])
  const { shop } = useHowIBuild() // the middle rails' count is previewed with the defaults a click would use
  const lit = useMemo(() => litParts(model, hoverNum, hoverRow, data.cutRows?.rows ?? [], shop, data.scope?.block), [model, hoverNum, hoverRow, data.cutRows, shop, data.scope])
  const jointFrame = useMemo(() => (which ? jointFrameOf(data, which, jointMode, c) : null), [data, which, jointMode, c])
  const doorFrame = useMemo(
    () => (which ? null : frameOf(data, { apart, pick, hoverPart, lit, dropFace, cam: c }, fronts)),
    [data, which, apart, pick, hoverPart, lit, dropFace, c, fronts],
  )
  const target = jointFrame ?? doorFrame
  const e = anim ? easeOut((now - anim.t0) / TWEEN_MS) : 1
  const frame = target && anim && e < 1 ? tweenFrame(anim.from, target, e) : target
  const ordered = useMemo(() => (frame ? sortShapes(frame.shapes, c) : []), [frame, c])
  // A cabinet's outlines laid over what bounds them and under what sits in them (cabinetScene).
  const cabinet = which ? null : data.cabinet
  const layers = useMemo(
    () => (cabinet && model ? layOutlines(model, cabinet, ordered) : [{ shapes: ordered, clips: [] }]),
    [model, cabinet, ordered],
  )
  const clipId = `stage-clip-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const pr = useFit(ordered, c, stage, `${refits}|${stage.w}x${stage.h}|${which ?? ''}|${jointMode}`, which ? JOINT_PAD : DOOR_PAD)
  useLayoutEffect(() => {
    drawn.current = frame ? { frame, kind: kindOf(data, joint) } : null
  })

  const typing = editing && 'hw' in editing ? `hw-${editing.axis}` : editing?.src === 'draw' ? (editing.lid ?? null) : null
  const placed = frame ? placeLabels(frame.dims, ordered, c, pr, stage, { joint: which !== null, editing: typing }) : []
  const pins = frame ? pinsOf(door, frame, pick, which !== null, c, pr) : []
  const screen = () => useScreenStore.getState()

  // Where on a face of the whole door a point of the screen lies (none up close).
  const hit: HitAt = (face, x, y) => {
    const box = ref.current?.getBoundingClientRect()
    if (!box || !frame || !model || which) return null
    return hitOnFace(frame.shapes, model, pieceDoor(data), apart, face, [x - box.left, y - box.top], c, pr)
  }
  useLayoutEffect(() => {
    if (!hitAt) return
    hitAt.current = hit
    return () => {
      hitAt.current = null
    }
  })

  // ── Turning and picking (the mockup's onStage* handlers) ──
  const partOf = (t: EventTarget): string | null => (t instanceof Element ? t.getAttribute('data-part') : null)
  const openingOf = (t: EventTarget): string | null => (t instanceof Element ? t.getAttribute('data-opening') : null)
  const onDown = (ev: ReactPointerEvent<SVGSVGElement>) => {
    if (ev.button !== 0) return
    const svg = ev.currentTarget
    if (typeof svg.setPointerCapture === 'function') {
      try {
        svg.setPointerCapture(ev.pointerId)
      } catch {
        // a pointer that is already gone
      }
    }
    const { yaw, pitch } = turn
    const face = faceOf(ev.target instanceof Element ? ev.target : null)
    drag.current = { x0: ev.clientX, y0: ev.clientY, yaw, pitch, moved: false, part: partOf(ev.target), opening: openingOf(ev.target), face, joint: which }
  }
  const onMove = (ev: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current
    if (d) {
      const dx = ev.clientX - d.x0
      const dy = ev.clientY - d.y0
      if (!d.moved && Math.hypot(dx, dy) < CLICK_PX) return
      const first = !d.moved
      d.moved = true
      if (first) setDragging(true)
      const held = d.joint ? PITCH.joint : PITCH.door
      const to = { yaw: d.yaw + dx * YAW_PER_PX, pitch: Math.max(held.min, Math.min(held.max, d.pitch + dy * PITCH_PER_PX)) }
      const why = first ? { why: null } : {}
      if (!d.joint) screen().set({ view: to, ...why })
      else if (screen().joint?.key === d.joint) screen().set({ joint: { key: d.joint, ...to }, ...why })
      return
    }
    if (which) return // up close, parts don't light
    const part = partOf(ev.target)
    if (part !== screen().hoverPart) screen().set({ hoverPart: part })
  }
  const onUp = (ev: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (d.moved) {
      setDragging(false)
      return
    }
    const item = screen().armed
    if (d.joint) {
      if (screen().why) screen().set({ why: null }) // up close a click picks nothing
    } else if (item) {
      const at = d.face && hit(d.face, ev.clientX, ev.clientY) // armed: a click on a face places, else nothing
      if (at) place(item.type, at)
    } else if (d.part?.startsWith('hw:')) pickHardware(d.part.slice(3))
    else if (d.part) pickPart(d.part)
    else if (d.opening) {
      const at = d.opening.indexOf(':') // a block's id has no colon; the section's may
      pickOpening(d.opening.slice(0, at), d.opening.slice(at + 1))
    } else unpick()
  }
  const onLeave = () => {
    if (screen().hoverPart !== null) screen().set({ hoverPart: null })
  }
  const onCancel = () => {
    drag.current = null
    setDragging(false)
  }
  // A cabinet's fronts hidden or shown again; a front picked, or a part or hardware on one, is let go
  // as it leaves the drawing.
  const toggleFronts = () => {
    const hide = screen().fronts
    if (hide && model && data.cabinet && pickOnFront(model, data.cabinet, screen().pick)) unpick()
    screen().set({ fronts: !hide, why: null })
  }
  const empty = !loading && model !== null && model.boards.length === 0
  const piece = data.cabinet ? 'cabinet' : 'door' // what the stage and its hints call the piece
  const draws = frame !== null && !empty
  return (
    <section className="stage" aria-label={`The ${piece}`} ref={ref}>
      {draws && model && (
        <>
          <svg
            className={dragging ? 'draw dragging' : armed ? 'draw armed' : 'draw'}
            width={stage.w}
            height={stage.h}
            viewBox={`0 0 ${stage.w} ${stage.h}`}
            role="img"
            aria-label={
              closeRail && door
                ? `Close-up of the ${closeUpTitle(model, door, closeRail).toLowerCase()}. Drag to turn it.`
                : `Drawing of the ${model.name.toLowerCase()}. Drag to turn it; click a part to pick it.`
            }
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerLeave={onLeave}
            onPointerCancel={onCancel}
          >
            <rect x={0} y={0} width={stage.w} height={stage.h} fill={BG} data-bg="1" />
            {layers.map((layer, l) => {
              const paths = stagePaths(layer.shapes, frame.decals, c, pr).map((p, i) => (
                <path
                  key={i}
                  d={p.d}
                  fill={p.fill}
                  fillOpacity={p.fillOpacity}
                  stroke={p.stroke}
                  strokeWidth={p.sw}
                  strokeLinejoin="round"
                  data-part={p.part || undefined}
                  data-axis={p.axis}
                  data-sign={p.sign}
                  data-opening={p.opening}
                />
              ))
              if (layer.clips.length === 0) return <Fragment key={l}>{paths}</Fragment>
              // What sits in an opening, again, clipped to the opening (each of its rectangles): over the
              // outline.
              const ids = layer.clips.map((_, k) => `${clipId}-${l}-${k}`)
              const clipped = ids.reduceRight((inner, id) => <g clipPath={`url(#${id})`}>{inner}</g>, <>{paths}</>)
              return (
                <g key={l} data-over={layer.clips[0].faces[0]?.opening}>
                  {layer.clips.map((clip, k) => (
                    <clipPath key={k} id={ids[k]}>
                      <path d={stagePaths([clip], [], c, pr)[0]?.d} />
                    </clipPath>
                  ))}
                  {clipped}
                </g>
              )
            })}
            {frame.hidden.length > 0 && (
              <path
                d={segPath(frame.hidden, c, pr)}
                fill="none"
                stroke={HIDDEN_LINE.stroke}
                strokeWidth={HIDDEN_LINE.width}
                strokeDasharray={HIDDEN_LINE.dash}
                strokeLinejoin="round"
                pointerEvents="none"
              />
            )}
            <DimLines placed={placed} />
          </svg>
          {frame.badges.map((b) => {
            const [x, y] = project(b.at, c, pr)
            return (
              <div key={b.part} className="badge" role="img" style={{ left: Math.round(x), top: Math.round(y) }} title={b.text} aria-label={b.text} />
            )
          })}
          <StageLabels placed={placed} readOnly={readOnly} />
          {pins.map((p) => {
            const words = `See the ${RAIL_WORDS[p.which]} joint up close`
            return (
              <button key={p.key} className="pin" style={{ left: p.x, top: p.y }} aria-label={words} title={words} onClick={() => openJoint(p.group)}>
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="2" />
                  <path d="M12.6 12.6 17 17" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                </svg>
              </button>
            )
          })}
          {which && door ? <JointBar door={door} group={which} onRefit={refit} /> : <StageBar onRefit={refit} cabinet={data.cabinet !== null} readOnly={readOnly} onFronts={toggleFronts} />}
          {(which || armed || pins.length > 0 || !readOnly) && (
            <div className={armed && !which ? 'hint armed' : 'hint'}>
              <span>{which ? HINT.joint : armed ? armedHint(armed.type) : pins.length > 0 ? HINT.rail(piece) : HINT.whole(piece)}</span>
              {armed && !which && (
                <button className="btn" onClick={disarm}>
                  Cancel
                </button>
              )}
            </div>
          )}
        </>
      )}
      {empty && (
        <div className="stagenote">
          <p>This piece is empty. Start from the Doors shelf or the Cases shelf.</p>
          {!readOnly &&
            SHELVES.map(([shelf, words]) => (
              <button key={shelf} className="btn" onClick={() => screen().set({ shelfOpen: true, shelf, saveOpen: false, why: null })}>
                {words}
              </button>
            ))}
        </div>
      )}
      {!loading && !model && error && (
        <div className="stagenote">
          <p>{error}</p>
        </div>
      )}
      <Refusal />
      <WhyPopover />
    </section>
  )
}
