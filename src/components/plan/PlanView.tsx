'use client'
/**
 * The architect's plan: an SVG drawing of the active floor over the lot, the same design the 3D view shows.
 * Select tool: pick and drag corners, walls (rooms either side follow), openings along their wall, and furniture;
 * drag empty space to pan, wheel to zoom. Room tool: drag a rectangle. Wall tool: click, click (Esc ends a run).
 * Door/window tools: click a wall. A catalogue pick from the sidebar places on click. Every drag is one undo step.
 */
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { getMaterial, getObject, getRoomType } from '@/catalog/design'
import { getLandscapePlant } from '@/catalog/design/landscape'
import type { Item } from '@/model/garden'
import type { Floor, Property, Vec2 } from '@/model/property'
import { commitPlacing } from '@/lib/input/actions'
import { preview } from '@/lib/placement'
import { moveNode, moveOpening, moveWall, nearestWall, roomArea, roomAt, roomLabelPoint } from '@/lib/property/build'
import { closestOnSegment, dist, nodeDegree, nodeMap, openingFrame, roomPolygon, snapAngle, snapPoint, wallEnds, wallQuad } from '@/lib/property/geom'
import { bodyPoly, objectSize } from '@/lib/property/objects'
import { formatArea, formatLength } from '@/lib/property/units'
import { activeFloor, useHouseView } from '@/lib/property/view'
import { useGarden } from '@/lib/store'
import { runOps, useStudio } from '@/lib/studio'

type View = { cx: number; cz: number; s: number }
const GRID = 0.05
const pts = (poly: Vec2[]) => poly.map((p) => `${p.x},${p.z}`).join(' ')

/* ------------------------------------------------------------------ static layers (memoised on the design) */

const Grounds = memo(function Grounds({ p }: { p: Property }) {
  return (
    <g>
      <polygon points={pts(p.lot.boundary)} fill="#E7EFDC" stroke="#2B2B2B" strokeWidth={1.5} strokeDasharray="8 4" vectorEffect="non-scaling-stroke" />
      {p.zones.map((z) => (
        <polygon key={z.id} data-pick={z.id} points={pts(z.polygon)} fill={getMaterial(z.surface)?.color ?? '#cfd8c0'} fillOpacity={0.55} stroke="#2B2B2B" strokeOpacity={0.25} vectorEffect="non-scaling-stroke" />
      ))}
      {p.features.map((f) => {
        const water = f.kind === 'pool' || f.kind === 'spa' || f.kind === 'pond'
        if (water || (f.closed && (f.kind === 'driveway' || f.kind === 'deck')))
          return <polygon key={f.id} data-pick={f.id} points={pts(f.points)} fill={water ? '#5BB7E0' : (getMaterial(f.mat)?.color ?? '#bbb')} fillOpacity={water ? 0.9 : 0.6} stroke="#1d4f66" strokeWidth={water ? 2 : 0.5} vectorEffect="non-scaling-stroke" />
        const d = `M${f.points.map((q) => `${q.x},${q.z}`).join('L')}${f.closed ? 'Z' : ''}`
        if (f.kind === 'hedge') return <path key={f.id} data-pick={f.id} d={d} fill="none" stroke="#3E6B35" strokeWidth={f.width} strokeLinecap="round" strokeLinejoin="round" />
        if (f.kind === 'path') return <path key={f.id} data-pick={f.id} d={d} fill="none" stroke={getMaterial(f.mat)?.color ?? '#C9BFA9'} strokeWidth={f.width} strokeLinejoin="round" />
        return <path key={f.id} data-pick={f.id} d={d} fill="none" stroke="#6B5844" strokeWidth={2} strokeDasharray={f.kind === 'fence' ? '6 3' : undefined} vectorEffect="non-scaling-stroke" />
      })}
    </g>
  )
})

const Rooms = memo(function Rooms({ f }: { f: Floor }) {
  const nodes = nodeMap(f)
  return (
    <g>
      {f.rooms.map((r) => (
        <polygon key={r.id} data-pick={r.id} points={pts(roomPolygon(f, r.loop, nodes))} fill={getMaterial(r.floor)?.color ?? '#F3EBDD'} fillOpacity={0.75} />
      ))}
    </g>
  )
})

const Walls = memo(function Walls({ f }: { f: Floor }) {
  const deg = nodeDegree(f)
  const nodes = nodeMap(f)
  return (
    <g>
      {f.walls.map((w) => {
        const q = wallQuad(f, w, deg, nodes)
        return q ? <polygon key={w.id} data-pick={w.id} points={pts(q)} fill={w.kind === 'exterior' ? '#2B2B2B' : '#4A4A4A'} /> : null
      })}
      {f.openings.map((o) => {
        const fr = openingFrame(f, o, nodes)
        if (!fr) return null
        const t = (fr.wall.thickness ?? (fr.wall.kind === 'exterior' ? 0.25 : 0.12)) / 2 + 0.01
        const n = fr.normal
        const gap = [
          { x: fr.j0.x + n.x * t, z: fr.j0.z + n.z * t },
          { x: fr.j1.x + n.x * t, z: fr.j1.z + n.z * t },
          { x: fr.j1.x - n.x * t, z: fr.j1.z - n.z * t },
          { x: fr.j0.x - n.x * t, z: fr.j0.z - n.z * t },
        ]
        const isWindow = o.kind === 'window'
        const side = o.side === 'left' ? 1 : -1
        const hinge = o.hinge === 'a' ? fr.j0 : fr.j1
        const free = o.hinge === 'a' ? fr.j1 : fr.j0
        const tip = { x: hinge.x + n.x * o.w * side, z: hinge.z + n.z * o.w * side }
        return (
          <g key={o.id} data-pick={o.id}>
            <polygon points={pts(gap)} fill="#FFFDF7" />
            {isWindow && (
              <>
                <line x1={fr.j0.x} y1={fr.j0.z} x2={fr.j1.x} y2={fr.j1.z} stroke="#3B82C4" strokeWidth={2} vectorEffect="non-scaling-stroke" />
                <polygon points={pts(gap)} fill="none" stroke="#2B2B2B" strokeWidth={1} vectorEffect="non-scaling-stroke" />
              </>
            )}
            {(o.kind === 'door' || o.kind === 'double-door') && (
              <path
                d={`M${hinge.x},${hinge.z} L${tip.x},${tip.z} A${o.w},${o.w} 0 0 ${(o.hinge === 'a') === (side === 1) ? 1 : 0} ${free.x},${free.z}`}
                fill="#2B2B2B"
                fillOpacity={0.04}
                stroke="#2B2B2B"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            )}
            {(o.kind === 'sliding' || o.kind === 'garage') && <line x1={fr.j0.x} y1={fr.j0.z} x2={fr.j1.x} y2={fr.j1.z} stroke="#2B2B2B" strokeWidth={1} strokeDasharray="4 2" vectorEffect="non-scaling-stroke" />}
          </g>
        )
      })}
    </g>
  )
})

const Furniture = memo(function Furniture({ items, floorId, ground, selected }: { items: Item[]; floorId?: string; ground: boolean; selected?: string }) {
  return (
    <g>
      {items.map((it) => {
        if (it.parent) return null
        // this floor's furniture; outdoor things and plants on the ground-floor plan
        if (it.floor ? it.floor !== floorId : !ground) return null
        const on = selected === it.id
        const lp = getLandscapePlant(it.thing)
        if (lp)
          return <circle key={it.id} data-item={it.id} cx={it.x} cy={it.z} r={Math.max(0.15, lp.spread / 2)} fill={lp.foliage} fillOpacity={0.55} stroke={on ? '#1FBF5B' : '#2B2B2B'} strokeOpacity={on ? 1 : 0.4} strokeWidth={on ? 3 : 1} vectorEffect="non-scaling-stroke" />
        const def = getObject(it.thing)
        if (!def) return null
        const col = getMaterial(Object.values(def.slots)[0])?.color ?? '#ddd'
        return (
          <polygon
            key={it.id}
            data-item={it.id}
            points={pts(bodyPoly(it))}
            fill={col}
            fillOpacity={def.archetype === 'rug' ? 0.35 : 0.85}
            stroke={on ? '#1FBF5B' : '#2B2B2B'}
            strokeWidth={on ? 3 : 1}
            strokeDasharray={def.mount === 'ceiling' || def.mount === 'wall' ? '3 2' : undefined}
            vectorEffect="non-scaling-stroke"
          />
        )
      })}
    </g>
  )
})

/* ------------------------------------------------------------------ the editor */

type Drag =
  | { kind: 'pan'; sx: number; sy: number; v: View }
  | { kind: 'node'; id: string }
  | { kind: 'wall'; id: string; last: number; a: Vec2; n: Vec2 }
  | { kind: 'opening'; id: string }
  | { kind: 'item'; id: string; dx: number; dz: number }
  | { kind: 'room'; from: Vec2; to: Vec2 }

export function PlanView() {
  const g = useGarden((s) => s.garden)
  const selected = useGarden((s) => s.selected)
  const placing = useGarden((s) => s.placing)
  const placeRot = useGarden((s) => s.placeRot)
  const tool = useStudio((s) => s.tool)
  const pick = useStudio((s) => s.pick)
  const level = useHouseView((s) => s.level)
  const svgRef = useRef<SVGSVGElement>(null)
  const [view, setView] = useState<View>(() => ({ cx: 0, cz: 0, s: 20 }))
  const [size, setSize] = useState({ w: 1200, h: 800 })
  const [hover, setHover] = useState<Vec2>()
  const [drag, setDrag] = useState<Drag>()
  const [wallFrom, setWallFrom] = useState<Vec2>()
  const p = g?.property
  const b = p?.buildings[0]
  const floor = activeFloor(b?.floors, level)
  const units = p?.units ?? 'metric'

  // fit the lot on first show and when the window changes size
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const fit = () => {
      const r = el.getBoundingClientRect()
      setSize({ w: r.width, h: r.height })
      // leave the side panels room on a desktop: centre the lot in what is left
      const side = r.width >= 768 ? 420 : 0
      if (g)
        setView((v) => {
          if (v.s !== 20) return v
          const s = Math.min((r.width - side) / (g.size.w + 4), (r.height - 120) / (g.size.d + 4))
          return { cx: -side / 2 / s, cz: 0, s }
        })
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [g])

  const toWorld = useCallback(
    (cx: number, cy: number): Vec2 => {
      const r = svgRef.current?.getBoundingClientRect()
      const x = cx - (r?.left ?? 0)
      const y = cy - (r?.top ?? 0)
      return { x: view.cx + (x - size.w / 2) / view.s, z: view.cz + (y - size.h / 2) / view.s }
    },
    [view, size],
  )

  const snapped = useCallback((q: Vec2) => snapPoint(q, floor, { grid: GRID, radius: 10 / view.s }).point, [floor, view.s])

  // keys: Esc ends a wall run / drops the tool, Delete removes the picked part
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return
      if (e.key === 'Escape') {
        if (wallFrom) setWallFrom(undefined)
        else useStudio.getState().setTool('select')
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && useStudio.getState().pick) {
        const id = useStudio.getState().pick as string
        runOps([{ op: 'DELETE', id }], 'Delete')
        useStudio.getState().setPick(undefined)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [wallFrom])

  if (!g || !p) return null

  const hitPick = (target: EventTarget | null): { item?: string; pick?: string } => {
    let el = target as Element | null
    while (el && el !== svgRef.current) {
      const it = el.getAttribute?.('data-item')
      if (it) return { item: it }
      const pk = el.getAttribute?.('data-pick')
      if (pk) return { pick: pk }
      el = el.parentElement
    }
    return {}
  }

  const nodeNear = (q: Vec2) => floor?.nodes.find((n) => dist(n, q) < 8 / view.s)

  const onDown = (e: React.PointerEvent) => {
    if (e.button === 2) return
    const q = toWorld(e.clientX, e.clientY)
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    const s = useGarden.getState()
    if (placing) {
      commitPlacing(placing, q.x, q.z, placeRot)
      return
    }
    if (tool === 'room') return setDrag({ kind: 'room', from: snapped(q), to: snapped(q) })
    if (tool === 'wall' && floor) {
      const at = snapped(q)
      if (!wallFrom) return setWallFrom(at)
      const end = e.shiftKey ? at : snapAngle(wallFrom, at, Math.PI / 4)
      if (dist(wallFrom, end) > 0.1) runOps([{ op: 'ADD_WALL', from: wallFrom, to: end, floor: floor.id }], 'Draw wall')
      setWallFrom(end)
      return
    }
    if (tool === 'door' || tool === 'window' || tool === 'sliding' || tool === 'opening') {
      const w = floor ? nearestWall(floor, q, 12 / view.s) : undefined
      if (!w) return s.say('Click on a wall.', true)
      const r = runOps([{ op: 'ADD_OPENING', kind: tool, wall: w.wall.id, t: w.t }], `Add ${tool === 'sliding' ? 'sliding door' : tool}`)
      if (r[0]?.ok && r[0].id) useStudio.getState().setPick(r[0].id)
      return
    }
    // select tool: corners first (they are small), then what is under the pointer
    const n = pick && floor ? nodeNear(q) : undefined
    if (n) {
      s.beginGesture()
      return setDrag({ kind: 'node', id: n.id })
    }
    const hit = hitPick(e.target)
    if (hit.item) {
      const it = g.items.find((i) => i.id === hit.item)
      if (it) {
        s.select(it.id)
        s.beginGesture()
        return setDrag({ kind: 'item', id: it.id, dx: it.x - q.x, dz: it.z - q.z })
      }
    }
    if (hit.pick) {
      useStudio.getState().setPick(hit.pick)
      const f = floor
      if (f?.walls.some((w) => w.id === hit.pick)) {
        const w = f.walls.find((x) => x.id === hit.pick)!
        const ends = wallEnds(f, w)
        if (ends) {
          const L = dist(ends[0], ends[1])
          const nrm = { x: -(ends[1].z - ends[0].z) / L, z: (ends[1].x - ends[0].x) / L }
          s.beginGesture()
          return setDrag({ kind: 'wall', id: w.id, last: 0, a: q, n: nrm })
        }
      }
      if (f?.openings.some((o) => o.id === hit.pick)) {
        s.beginGesture()
        return setDrag({ kind: 'opening', id: hit.pick })
      }
      return
    }
    // nothing there: un-pick, and drag to pan
    useStudio.getState().setPick(undefined)
    s.select(undefined)
    setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, v: view })
  }

  const onMove = (e: React.PointerEvent) => {
    const q = toWorld(e.clientX, e.clientY)
    setHover(q)
    if (!drag) return
    const s = useGarden.getState()
    const fid = floor?.id
    const onFloor = (fn: (f: Floor) => void) =>
      s.edit((d) => {
        const f = d.property?.buildings.flatMap((x) => x.floors).find((x) => x.id === fid)
        if (f) fn(f)
      })
    if (drag.kind === 'pan') setView({ ...drag.v, cx: drag.v.cx - (e.clientX - drag.sx) / view.s, cz: drag.v.cz - (e.clientY - drag.sy) / view.s })
    else if (drag.kind === 'room') setDrag({ ...drag, to: snapped(q) })
    else if (drag.kind === 'node') {
      const others = floor ? { ...floor, nodes: floor.nodes.filter((n) => n.id !== drag.id) } : undefined
      const at = snapPoint(q, others, { grid: GRID, radius: 10 / view.s }).point
      onFloor((f) => moveNode(f, drag.id, at))
    } else if (drag.kind === 'wall') {
      const off = Math.round(((q.x - drag.a.x) * drag.n.x + (q.z - drag.a.z) * drag.n.z) / GRID) * GRID
      if (off !== drag.last) {
        onFloor((f) => moveWall(f, drag.id, off - drag.last))
        setDrag({ ...drag, last: off })
      }
    } else if (drag.kind === 'opening') {
      const o = floor?.openings.find((x) => x.id === drag.id)
      const w = o && floor ? floor.walls.find((x) => x.id === o.wall) : undefined
      const ends = w && floor ? wallEnds(floor, w) : undefined
      if (o && ends) {
        const t = closestOnSegment(q, ends[0], ends[1]).t
        onFloor((f) => void moveOpening(f, o.id, o.wall, t))
      }
    } else if (drag.kind === 'item') {
      const x = Math.round((q.x + drag.dx) / GRID) * GRID
      const z = Math.round((q.z + drag.dz) / GRID) * GRID
      s.edit((d) => {
        const it = d.items.find((i) => i.id === drag.id)
        if (it) {
          it.x = Math.round(x * 1000) / 1000
          it.z = Math.round(z * 1000) / 1000
        }
      })
    }
  }

  const onUp = () => {
    const s = useGarden.getState()
    if (drag?.kind === 'room' && floor) {
      const w = Math.abs(drag.to.x - drag.from.x)
      const d = Math.abs(drag.to.z - drag.from.z)
      if (w >= 1 && d >= 1) {
        const r = runOps([{ op: 'CREATE_ROOM', type: 'bedroom', floor: floor.id, rect: { x: (drag.from.x + drag.to.x) / 2, z: (drag.from.z + drag.to.z) / 2, w, d } }], 'Draw room')
        if (r[0]?.ok && r[0].id) useStudio.getState().setPick(r[0].id)
      } else if (w > 0.05 || d > 0.05) s.say('Drag a room at least 1 m each way.', true)
    }
    if (drag && drag.kind !== 'pan' && drag.kind !== 'room') {
      const label = { node: 'Move corner', wall: 'Move wall', opening: 'Move opening', item: 'Move' }[drag.kind]
      s.endGesture(label)
    }
    setDrag(undefined)
  }

  const onWheel = (e: React.WheelEvent) => {
    const q = toWorld(e.clientX, e.clientY)
    const k = Math.exp(-e.deltaY * 0.0015)
    const s2 = Math.min(400, Math.max(4, view.s * k))
    // keep the point under the cursor still
    const r = svgRef.current?.getBoundingClientRect()
    const x = e.clientX - (r?.left ?? 0)
    const y = e.clientY - (r?.top ?? 0)
    setView({ s: s2, cx: q.x - (x - size.w / 2) / s2, cz: q.z - (y - size.h / 2) / s2 })
  }

  const tx = `translate(${size.w / 2 - view.cx * view.s},${size.h / 2 - view.cz * view.s}) scale(${view.s})`
  const fs = 12 / view.s
  const pickedRoom = floor?.rooms.find((r) => r.id === pick)
  const pickedWall = floor?.walls.find((w) => w.id === pick)
  const ghost = placing && hover ? preview(g, placing, hover.x, hover.z, undefined, placeRot) : undefined
  const ghostItem = ghost?.adds[0]
  const hoverWall = hover && floor && ['door', 'window', 'sliding', 'opening'].includes(tool) ? nearestWall(floor, hover, 12 / view.s) : undefined
  const cursor = drag?.kind === 'pan' ? 'grabbing' : tool !== 'select' || placing ? 'crosshair' : 'default'

  return (
    <svg
      ref={svgRef}
      data-testid="plan"
      className="absolute inset-0 h-full w-full touch-none select-none"
      style={{ background: '#FBF8F1', cursor }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerLeave={() => setHover(undefined)}
      onWheel={onWheel}
      onContextMenu={(e) => {
        e.preventDefault()
        setWallFrom(undefined)
      }}
    >
      <defs>
        <pattern id="plan-grid" width={view.s} height={view.s} patternUnits="userSpaceOnUse" x={size.w / 2 - view.cx * view.s} y={size.h / 2 - view.cz * view.s}>
          <path d={`M ${view.s} 0 L 0 0 0 ${view.s}`} fill="none" stroke="#2B2B2B" strokeOpacity={0.07} strokeWidth={1} />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#plan-grid)" />
      <g transform={tx}>
        <Grounds p={p} />
        {floor && <Rooms f={floor} />}
        <Furniture items={g.items} floorId={floor?.id} ground={!floor || floor.level === Math.min(...(b?.floors.map((f) => f.level) ?? [0]))} selected={selected} />
        {floor && <Walls f={floor} />}
        {/* room names and areas */}
        {floor?.rooms.map((r) => {
          const poly = roomPolygon(floor, r.loop)
          const at = roomLabelPoint(poly)
          // shrink the name to fit the room's width
          const xs = poly.map((q) => q.x)
          const roomW = Math.max(...xs) - Math.min(...xs)
          const size = Math.min(fs * 1.05, (roomW * 0.9) / (r.name.length * 0.6))
          if (size < fs * 0.45) return null
          return (
            <g key={r.id} pointerEvents="none" textAnchor="middle" fontFamily="var(--font-display, sans-serif)">
              <text x={at.x} y={at.z} fontSize={size} fontWeight={800} fill="#2B2B2B">
                {r.name}
              </text>
              <text x={at.x} y={at.z + size * 1.2} fontSize={size * 0.8} fill="#2B2B2B" fillOpacity={0.6}>
                {formatArea(roomArea(floor, r.id), units)}
                {getRoomType(r.type) && r.type !== 'living' && !r.name.toLowerCase().includes(getRoomType(r.type)!.name.toLowerCase().split(' ')[0]) ? ` · ${getRoomType(r.type)!.name}` : ''}
              </text>
            </g>
          )
        })}
        {/* the picked room or wall: outline, corner handles and dimensions */}
        {pickedRoom && floor && <RoomDims f={floor} id={pickedRoom.id} fs={fs} units={units} />}
        {pickedWall && floor && <WallDims f={floor} id={pickedWall.id} fs={fs} units={units} />}
        {pick && floor && (pickedRoom || pickedWall) && (
          <g>
            {floor.nodes
              .filter((n) => (pickedRoom ? pickedRoom.loop.includes(n.id) : n.id === pickedWall?.a || n.id === pickedWall?.b))
              .map((n) => (
                <rect key={n.id} x={n.x - 5 / view.s} y={n.z - 5 / view.s} width={10 / view.s} height={10 / view.s} fill="#FFFDF7" stroke="#1FBF5B" strokeWidth={2} vectorEffect="non-scaling-stroke" />
              ))}
          </g>
        )}
        {pick && floor?.openings.some((o) => o.id === pick) && <OpeningMark f={floor} id={pick} />}
        {hoverWall && <circle cx={hoverWall.point.x} cy={hoverWall.point.z} r={6 / view.s} fill="#1FBF5B" />}
        {/* drawing: a room rectangle or a wall run */}
        {drag?.kind === 'room' && (
          <g pointerEvents="none">
            <rect x={Math.min(drag.from.x, drag.to.x)} y={Math.min(drag.from.z, drag.to.z)} width={Math.abs(drag.to.x - drag.from.x)} height={Math.abs(drag.to.z - drag.from.z)} fill="#1FBF5B" fillOpacity={0.15} stroke="#1FBF5B" strokeWidth={2} vectorEffect="non-scaling-stroke" />
            <text x={(drag.from.x + drag.to.x) / 2} y={(drag.from.z + drag.to.z) / 2} fontSize={fs} textAnchor="middle" fontWeight={700}>
              {formatLength(Math.abs(drag.to.x - drag.from.x), units, { short: true })} × {formatLength(Math.abs(drag.to.z - drag.from.z), units, { short: true })}
            </text>
          </g>
        )}
        {tool === 'wall' && wallFrom && hover && (
          <WallRubber from={wallFrom} to={snapAngle(wallFrom, snapped(hover), Math.PI / 4)} fs={fs} units={units} />
        )}
        {ghostItem && (
          <g pointerEvents="none">
            {getLandscapePlant(ghostItem.thing) ? (
              <circle cx={ghostItem.x} cy={ghostItem.z} r={Math.max(0.15, (getLandscapePlant(ghostItem.thing)?.spread ?? 0.5) / 2)} fill={ghost?.ok ? '#7BD88F' : '#FF6B5B'} fillOpacity={0.5} />
            ) : (
              <polygon points={pts(bodyPoly(ghostItem))} fill={ghost?.ok ? '#7BD88F' : '#FF6B5B'} fillOpacity={0.5} stroke="#2B2B2B" vectorEffect="non-scaling-stroke" />
            )}
            {ghost?.say && (
              <text x={ghostItem.x} y={ghostItem.z - (objectSize(ghostItem).d / 2 || 0.3) - fs * 0.6} fontSize={fs} textAnchor="middle" fontWeight={700} fill={ghost.ok ? '#2B2B2B' : '#C0392B'}>
                {ghost.say}
              </text>
            )}
          </g>
        )}
      </g>
      <PlanCompass north={p.lot.north} w={size.w} />
      <ScaleBar s={view.s} units={units} h={size.h} w={size.w} />
      {hover && (
        <text x={size.w - 12} y={size.h - 12} textAnchor="end" fontSize={11} fontFamily="monospace" fill="#2B2B2B" fillOpacity={0.6}>
          {floor?.name ?? 'Lot'} · x {hover.x.toFixed(2)} z {hover.z.toFixed(2)}
          {floor && roomAt(floor, hover) ? ` · ${roomAt(floor, hover)?.name}` : ''}
        </text>
      )}
    </svg>
  )
}

function dimLine(a: Vec2, b: Vec2, off: number, fs: number, label: string, key?: string) {
  const L = dist(a, b)
  if (L < 0.05) return null
  const n = { x: -(b.z - a.z) / L, z: (b.x - a.x) / L }
  const A = { x: a.x + n.x * off, z: a.z + n.z * off }
  const B = { x: b.x + n.x * off, z: b.z + n.z * off }
  const m = { x: (A.x + B.x) / 2 + n.x * fs * 0.4, z: (A.z + B.z) / 2 + n.z * fs * 0.4 }
  let ang = (Math.atan2(B.z - A.z, B.x - A.x) * 180) / Math.PI
  if (ang > 90 || ang < -90) ang += 180
  return (
    <g key={key} pointerEvents="none">
      <line x1={A.x} y1={A.z} x2={B.x} y2={B.z} stroke="#1FBF5B" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      <line x1={a.x} y1={a.z} x2={A.x} y2={A.z} stroke="#1FBF5B" strokeWidth={1} strokeOpacity={0.5} vectorEffect="non-scaling-stroke" />
      <line x1={b.x} y1={b.z} x2={B.x} y2={B.z} stroke="#1FBF5B" strokeWidth={1} strokeOpacity={0.5} vectorEffect="non-scaling-stroke" />
      <text x={m.x} y={m.z} fontSize={fs} fontWeight={700} textAnchor="middle" dominantBaseline="middle" transform={`rotate(${ang} ${m.x} ${m.z})`} fill="#14803d" stroke="#FBF8F1" strokeWidth={fs * 0.25} paintOrder="stroke">
        {label}
      </text>
    </g>
  )
}

function RoomDims({ f, id, fs, units }: { f: Floor; id: string; fs: number; units: 'metric' | 'imperial' }) {
  const r = f.rooms.find((x) => x.id === id)
  if (!r) return null
  const poly = roomPolygon(f, r.loop)
  // outward offset: away from the room's centre
  const c = poly.reduce((s, q) => ({ x: s.x + q.x / poly.length, z: s.z + q.z / poly.length }), { x: 0, z: 0 })
  return (
    <g>
      <polygon points={pts(poly)} fill="none" stroke="#1FBF5B" strokeWidth={3} vectorEffect="non-scaling-stroke" pointerEvents="none" />
      {poly.map((a, i) => {
        const b = poly[(i + 1) % poly.length]
        const L = dist(a, b)
        const n = { x: -(b.z - a.z) / L, z: (b.x - a.x) / L }
        const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }
        const out = (mid.x + n.x - c.x) ** 2 + (mid.z + n.z - c.z) ** 2 > (mid.x - n.x - c.x) ** 2 + (mid.z - n.z - c.z) ** 2 ? 1 : -1
        return dimLine(a, b, out * fs * 1.6, fs, formatLength(L, units, { short: true }), `${i}`)
      })}
    </g>
  )
}

function WallDims({ f, id, fs, units }: { f: Floor; id: string; fs: number; units: 'metric' | 'imperial' }) {
  const w = f.walls.find((x) => x.id === id)
  const e = w ? wallEnds(f, w) : undefined
  if (!w || !e) return null
  const q = wallQuad(f, w)
  return (
    <g>
      {q && <polygon points={pts(q)} fill="#1FBF5B" fillOpacity={0.5} pointerEvents="none" />}
      {dimLine(e[0], e[1], fs * 1.8, fs, formatLength(dist(e[0], e[1]), units, { short: true }))}
    </g>
  )
}

function OpeningMark({ f, id }: { f: Floor; id: string }) {
  const o = f.openings.find((x) => x.id === id)
  const fr = o ? openingFrame(f, o) : undefined
  if (!fr) return null
  return <line x1={fr.j0.x} y1={fr.j0.z} x2={fr.j1.x} y2={fr.j1.z} stroke="#1FBF5B" strokeWidth={6} strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="none" />
}

function WallRubber({ from, to, fs, units }: { from: Vec2; to: Vec2; fs: number; units: 'metric' | 'imperial' }) {
  return (
    <g pointerEvents="none">
      <line x1={from.x} y1={from.z} x2={to.x} y2={to.z} stroke="#1FBF5B" strokeWidth={4} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <text x={(from.x + to.x) / 2} y={(from.z + to.z) / 2 - fs * 0.8} fontSize={fs} fontWeight={700} textAnchor="middle">
        {formatLength(dist(from, to), units, { short: true })}
      </text>
    </g>
  )
}

function PlanCompass({ north, w }: { north: number; w: number }) {
  return (
    <g transform={`translate(${w - 44},140) rotate(${(-north * 180) / Math.PI})`} pointerEvents="none">
      <circle r={16} fill="#FFFDF7" stroke="#2B2B2B" strokeWidth={1.5} />
      <path d="M0,-12 L5,4 L0,1 L-5,4 Z" fill="#2B2B2B" />
      <text y={-19} fontSize={10} fontWeight={800} textAnchor="middle">
        N
      </text>
    </g>
  )
}

function ScaleBar({ s, units, h, w }: { s: number; units: 'metric' | 'imperial'; h: number; w: number }) {
  // the largest round length that fits in ~120 px
  const steps = [0.5, 1, 2, 5, 10, 20, 50]
  const m = steps.filter((x) => x * s <= 140).pop() ?? 0.5
  return (
    <g transform={`translate(${w >= 768 ? 440 : 16},${h - (w >= 768 ? 24 : 110)})`} pointerEvents="none">
      <rect width={m * s} height={6} fill="#2B2B2B" />
      <rect width={(m * s) / 2} height={6} fill="#FFFDF7" stroke="#2B2B2B" />
      <text y={-4} fontSize={11} fontWeight={700}>
        {formatLength(m, units, { short: true })}
      </text>
    </g>
  )
}

