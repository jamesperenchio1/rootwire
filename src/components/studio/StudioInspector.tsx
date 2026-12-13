'use client'
/**
 * Inspectors for the design studio. Furniture and landscape plants (inside the garden's item inspector) get size,
 * turn, materials and suggestions to go with them; a picked room, wall, opening, zone or feature gets its own panel
 * with exact dimensions typed in the project's units. Every change is a design op: one labelled undo step.
 */
import { ArrowArcLeftIcon, ArrowArcRightIcon, TrashIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useMemo, useState } from 'react'
import { getMaterial, getObject, getRoomType, materials, roomTypes } from '@/catalog/design'
import type { MaterialUse } from '@/catalog/design/types'
import { getLandscapePlant } from '@/catalog/design/landscape'
import type { Item } from '@/model/garden'
import { roomArea } from '@/lib/property/build'
import { bbox, dist, roomPolygon, wallEnds } from '@/lib/property/geom'
import { objectSize, roomOfItem } from '@/lib/property/objects'
import { findEntity } from '@/lib/property/ops'
import { editLength, formatArea, formatLength, parseDims, parseLength } from '@/lib/property/units'
import { useGarden } from '@/lib/store'
import { runOps, useStudio } from '@/lib/studio'
import { Swatches } from './StudioSidebar'

const btn = 'flex items-center justify-center gap-1 rounded-full border-2 border-ink bg-white px-3 py-1 text-sm font-semibold hover:bg-sprout/40'
const h3 = 'font-display text-xs font-extrabold uppercase tracking-wide opacity-70'

/** a length field that accepts "4.2", "420 cm", "13' 9\"" and commits on Enter or blur */
function LengthField({ label, value, onCommit, testid }: { label: string; value: number; onCommit: (m: number) => void; testid?: string }) {
  const units = useGarden((s) => s.garden?.property?.units ?? 'metric')
  const [text, setText] = useState(editLength(value, units))
  useEffect(() => setText(editLength(value, units)), [value, units])
  const commit = () => {
    const m = parseLength(text, units)
    if (m !== undefined && m > 0 && Math.abs(m - value) > 1e-4) onCommit(m)
    else setText(editLength(value, units))
  }
  return (
    <label className="flex flex-col gap-0.5 text-xs font-semibold">
      {label}
      <input
        data-testid={testid}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        className="w-full rounded-lg border-2 border-ink bg-white px-2 py-1 font-mono text-sm"
      />
    </label>
  )
}

/** which material list a furniture slot draws from: the use of its default material */
function slotUse(def: string | undefined, slot: string): MaterialUse {
  if (slot === 'fabric') return 'fabric'
  if (slot === 'top' || slot === 'counter') return 'counter'
  const m = getMaterial(def)
  return m?.uses[0] ?? 'frame'
}

/** body of the item inspector for a catalogue object or landscape plant */
export function DesignItemInspector({ it }: { it: Item }) {
  const g = useGarden((s) => s.garden)
  const def = getObject(it.thing)
  const lp = getLandscapePlant(it.thing)
  const units = g?.property?.units ?? 'metric'
  const room = useMemo(() => (g ? roomOfItem(g.property, it) : undefined), [g, it])
  const del = () => {
    runOps([{ op: 'DELETE', id: it.id }], `Remove ${def?.name ?? lp?.common ?? 'item'}`)
    useGarden.getState().select(undefined)
  }
  const turn = (by: number) => runOps([{ op: 'ROTATE_OBJECT', id: it.id, rotDeg: Math.round(((it.rot * 180) / Math.PI + by + 360) % 360) }], `Turn ${def?.name ?? lp?.common}`)
  if (lp) {
    return (
      <>
        <div>
          <h3 className="font-display text-2xl leading-tight font-extrabold">{lp.common}</h3>
          <div className="font-mono text-xs opacity-60">{lp.scientific}</div>
        </div>
        <dl className="grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
          <dt className="opacity-60">Mature size</dt>
          <dd>
            {formatLength(lp.height, units, { short: true })} × {formatLength(lp.spread, units, { short: true })}
          </dd>
          <dt className="opacity-60">Sun</dt>
          <dd>{lp.sun}</dd>
          <dt className="opacity-60">Water</dt>
          <dd>{lp.water}</dd>
          <dt className="opacity-60">Grows</dt>
          <dd>
            {lp.growth}, {lp.yearsToMature} yrs to mature
          </dd>
          <dt className="opacity-60">Upkeep</dt>
          <dd>{lp.maintenance}</dd>
          <dt className="opacity-60">Hardy to</dt>
          <dd>{lp.minTempC} °C</dd>
        </dl>
        <button type="button" onClick={del} className={`${btn} bg-bloom/20`}>
          <TrashIcon size={16} /> Remove
        </button>
        <p className="text-[11px] opacity-60">Drag it to move it. The Now / Grown switch shows it young or mature.</p>
      </>
    )
  }
  if (!def) return null
  const s = objectSize(it, def)
  return (
    <>
      <div>
        <h3 className="font-display pr-8 text-2xl leading-tight font-extrabold">{def.name}</h3>
        <div className="text-xs opacity-60">
          {room ? `In the ${room.name.toLowerCase()}` : 'Outdoors'}
          {def.price ? ` · ≈ ${def.price.toLocaleString()}` : ''}
        </div>
      </div>
      {def.resizable ? (
        <div className="grid grid-cols-3 gap-1.5">
          <LengthField label="Width" value={s.w} testid="obj-w" onCommit={(w) => runOps([{ op: 'RESIZE_OBJECT', id: it.id, w }], `Resize ${def.name}`)} />
          <LengthField label="Depth" value={s.d} onCommit={(d) => runOps([{ op: 'RESIZE_OBJECT', id: it.id, d }], `Resize ${def.name}`)} />
          <LengthField label="Height" value={s.h} onCommit={(h) => runOps([{ op: 'RESIZE_OBJECT', id: it.id, h }], `Resize ${def.name}`)} />
        </div>
      ) : (
        <div className="font-mono text-xs opacity-70">
          {formatLength(s.w, units, { short: true })} × {formatLength(s.d, units, { short: true })} × {formatLength(s.h, units, { short: true })}
        </div>
      )}
      <div className="flex gap-1.5">
        <button type="button" className={btn} aria-label="Turn left" onClick={() => turn(90)}>
          <ArrowArcLeftIcon size={16} />
        </button>
        <button type="button" className={btn} aria-label="Turn right" onClick={() => turn(-90)}>
          <ArrowArcRightIcon size={16} />
        </button>
        <button type="button" onClick={del} className={`${btn} ml-auto bg-bloom/20`}>
          <TrashIcon size={16} /> Remove
        </button>
      </div>
      {Object.entries(def.slots).map(([slot, dflt]) => (
        <div key={slot} className="flex flex-col gap-1">
          <h4 className={h3}>
            {slot} · {getMaterial(it.mats?.[slot] ?? dflt)?.name}
          </h4>
          <Swatches use={slotUse(dflt, slot)} value={it.mats?.[slot] ?? dflt} onPick={(m) => runOps([{ op: 'SET_MATERIAL', target: it.id, slot, material: m }], `${def.name} ${slot}: ${getMaterial(m)?.name}`)} />
        </div>
      ))}
      {def.func.includes('dining-table') && (
        <button type="button" className={btn} onClick={() => runOps([{ op: 'ADD_CHAIRS', table: it.id }], 'Chairs around the table')}>
          Set chairs around it
        </button>
      )}
      <p className="text-[11px] opacity-60">Drag it to move it; R turns it while it is picked. The review checks the space around it.</p>
    </>
  )
}

/* ------------------------------------------------------------------ picked parts of the building */

export function PickInspector() {
  const pick = useStudio((s) => s.pick)
  const setPick = useStudio((s) => s.setPick)
  const g = useGarden((s) => s.garden)
  const e = useMemo(() => (g && pick ? findEntity(g, pick) : undefined), [g, pick])
  // a pick that was undone or deleted goes away
  useEffect(() => {
    if (pick && g && !e) setPick(undefined)
  }, [pick, g, e, setPick])
  if (!g || !pick || !e || e.kind === 'item') return null
  const units = g.property?.units ?? 'metric'
  const del = (what: string) => {
    runOps([{ op: 'DELETE', id: pick }], `Delete ${what}`)
    setPick(undefined)
  }
  let body: React.ReactNode = null
  if (e.kind === 'room') {
    const r = e.floor.rooms.find((x) => x.id === pick)!
    const poly = roomPolygon(e.floor, r.loop)
    const bb = bbox(poly)
    const w = bb.maxX - bb.minX
    const d = bb.maxZ - bb.minZ
    const rt = getRoomType(r.type)
    const area = roomArea(e.floor, r.id)
    body = (
      <>
        <input
          data-testid="room-name"
          defaultValue={r.name}
          key={r.id + r.name}
          onBlur={(ev) => ev.target.value.trim() && ev.target.value !== r.name && runOps([{ op: 'RENAME', id: r.id, name: ev.target.value.trim() }], 'Rename room')}
          onKeyDown={(ev) => ev.key === 'Enter' && (ev.target as HTMLInputElement).blur()}
          className="font-display w-full bg-transparent pr-8 text-2xl font-extrabold outline-none"
        />
        <div className="font-mono text-xs opacity-70">
          {formatArea(area, units)} · {e.floor.name}
          {rt && area < rt.minArea ? ` · small for a ${rt.name.toLowerCase()} (${rt.minArea} m²)` : ''}
        </div>
        <label className="flex flex-col gap-0.5 text-xs font-semibold">
          Room type
          <select
            value={r.type}
            onChange={(ev) => runOps([{ op: 'SET_ROOM_TYPE', room: r.id, type: ev.target.value }], 'Room type')}
            className="rounded-lg border-2 border-ink bg-white px-2 py-1 text-sm"
          >
            {roomTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <DimsField w={w} d={d} units={units} onCommit={(nw, nd) => runOps([{ op: 'RESIZE_ROOM', room: r.id, w: nw, d: nd }], `Resize ${r.name}`)} />
        {(['floor', 'wall', 'ceiling'] as const).map((slot) => (
          <div key={slot} className="flex flex-col gap-1">
            <h4 className={h3}>
              {slot} · {getMaterial(r[slot])?.name ?? 'default'}
            </h4>
            <Swatches use={slot} value={r[slot]} onPick={(m) => runOps([{ op: 'SET_MATERIAL', target: r.id, slot, material: m }], `${r.name} ${slot}: ${getMaterial(m)?.name}`)} />
          </div>
        ))}
        <button type="button" className={`${btn} bg-bloom/20`} onClick={() => del(r.name)}>
          <TrashIcon size={16} /> Delete room
        </button>
      </>
    )
  } else if (e.kind === 'wall') {
    const w = e.floor.walls.find((x) => x.id === pick)!
    const ends = wallEnds(e.floor, w)
    const len = ends ? dist(ends[0], ends[1]) : 0
    body = (
      <>
        <h3 className="font-display pr-8 text-2xl font-extrabold">{w.kind === 'exterior' ? 'Outside wall' : w.kind === 'interior' ? 'Inside wall' : w.kind === 'half' ? 'Half wall' : 'Railing'}</h3>
        <div className="font-mono text-xs opacity-70">
          {formatLength(len, units)} long · {formatLength(w.thickness ?? (w.kind === 'exterior' ? 0.25 : 0.12), units, { short: true })} thick · {e.floor.openings.filter((o) => o.wall === w.id).length} openings
        </div>
        <p className="text-xs opacity-70">Drag it on the plan to move it; the rooms either side follow. Use the Door and Window tools to cut openings.</p>
        <div className="flex flex-col gap-1">
          <h4 className={h3}>Paint / finish</h4>
          <Swatches use="wall" value={w.inner} onPick={(m) => runOps([{ op: 'SET_MATERIAL', target: w.id, slot: 'inner', material: m }], `Wall: ${getMaterial(m)?.name}`)} />
        </div>
        <button type="button" className={`${btn} bg-bloom/20`} onClick={() => del('wall')}>
          <TrashIcon size={16} /> Delete wall
        </button>
      </>
    )
  } else if (e.kind === 'opening') {
    const o = e.floor.openings.find((x) => x.id === pick)!
    const name = { door: 'Door', 'double-door': 'Double door', sliding: 'Sliding door', window: 'Window', opening: 'Opening', garage: 'Garage door' }[o.kind]
    const resize = (w: number, h = o.h, sill = o.sill) =>
      useGarden.getState().edit(
        (d) => {
          const fl = d.property?.buildings.flatMap((b) => b.floors).find((f) => f.id === e.floor.id)
          const x = fl?.openings.find((q) => q.id === o.id)
          if (x) Object.assign(x, { w, h, sill })
        },
        { label: `Resize ${name.toLowerCase()}` },
      )
    body = (
      <>
        <h3 className="font-display pr-8 text-2xl font-extrabold">{name}</h3>
        <div className="grid grid-cols-3 gap-1.5">
          <LengthField label="Width" value={o.w} testid="opening-w" onCommit={(w) => resize(w)} />
          <LengthField label="Height" value={o.h} onCommit={(h) => resize(o.w, h)} />
          <LengthField label="Sill" value={Math.max(o.sill, 0.001)} onCommit={(s) => resize(o.w, o.h, s)} />
        </div>
        <p className="text-xs opacity-70">Drag it along its wall on the plan.</p>
        <button type="button" className={`${btn} bg-bloom/20`} onClick={() => del(name.toLowerCase())}>
          <TrashIcon size={16} /> Delete {name.toLowerCase()}
        </button>
      </>
    )
  } else if (e.kind === 'zone') {
    const z = e.zone
    body = (
      <>
        <h3 className="font-display pr-8 text-2xl font-extrabold">{z.name}</h3>
        <div className="flex flex-col gap-1">
          <h4 className={h3}>Surface · {getMaterial(z.surface)?.name ?? 'default'}</h4>
          <Swatches use="ground" value={z.surface} onPick={(m) => runOps([{ op: 'SET_MATERIAL', target: z.id, material: m }], `${z.name}: ${getMaterial(m)?.name}`)} />
        </div>
        <button type="button" className={`${btn} bg-bloom/20`} onClick={() => del(z.name)}>
          <TrashIcon size={16} /> Delete
        </button>
      </>
    )
  } else if (e.kind === 'feature') {
    const f = e.feature
    body = (
      <>
        <h3 className="font-display pr-8 text-2xl font-extrabold">{f.name ?? f.kind}</h3>
        <div className="font-mono text-xs opacity-70">{materials.find((m) => m.id === f.mat)?.name ?? f.kind}</div>
        <button type="button" className={`${btn} bg-bloom/20`} onClick={() => del(f.name ?? f.kind)}>
          <TrashIcon size={16} /> Delete
        </button>
      </>
    )
  } else return null
  return (
    <aside data-testid="pick-inspector" className="pointer-events-auto fixed inset-x-0 bottom-[4.1rem] z-30 flex max-h-[55dvh] flex-col gap-3 overflow-y-auto rounded-t-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)] md:top-32 md:right-3 md:bottom-auto md:left-auto md:max-h-[calc(100dvh-9rem)] md:w-72 md:rounded-2xl">
      <button type="button" aria-label="Close" onClick={() => setPick(undefined)} className="absolute top-2 right-2 z-10 flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-paper md:top-3 md:right-3 md:h-7 md:w-7">
        <XIcon size={12} weight="bold" />
      </button>
      {body}
    </aside>
  )
}

function DimsField({ w, d, units, onCommit }: { w: number; d: number; units: 'metric' | 'imperial'; onCommit: (w: number, d: number) => void }) {
  const show = `${editLength(w, units)} x ${editLength(d, units)}`
  const [text, setText] = useState(show)
  useEffect(() => setText(show), [show])
  return (
    <label className="flex flex-col gap-0.5 text-xs font-semibold">
      Size (width × depth)
      <input
        data-testid="room-dims"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const v = parseDims(text, units)
          if (v && (Math.abs(v[0] - w) > 1e-3 || Math.abs(v[1] - d) > 1e-3)) onCommit(v[0], v[1])
          else setText(show)
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        className="rounded-lg border-2 border-ink bg-white px-2 py-1 font-mono text-sm"
      />
    </label>
  )
}

