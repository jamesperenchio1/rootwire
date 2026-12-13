'use client'
/**
 * The property studio's left rail: one entry per design mode, each opening a panel of real tools: build (drawing
 * tools, floors, roof), interior (style, furniture, lighting), exterior (facade, roof, outdoor living), landscape
 * (plants by form), the smart garden (the original garden tabs) and review (scores, problems, one-click fixes).
 */
import {
  ArmchairIcon,
  CursorIcon,
  DoorIcon,
  DoorOpenIcon,
  FrameCornersIcon,
  HouseSimpleIcon,
  MagnifyingGlassIcon,
  PlantIcon,
  PlusIcon,
  RectangleIcon,
  SealCheckIcon,
  SquareIcon,
  StackIcon,
  TreeEvergreenIcon,
  WallIcon,
  XIcon,
} from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { designObjects, getMaterial, getStyle, OBJECT_CATEGORIES, rankMaterials, rankObjects, styles } from '@/catalog/design'
import type { DesignObject, MaterialUse, ObjectCategory } from '@/catalog/design/types'
import { type LandscapePlant, landscapePlants } from '@/catalog/design/landscape'
import { formatDims, formatLength } from '@/lib/property/units'
import { activeFloor, useHouseView } from '@/lib/property/view'
import { CATEGORIES, review } from '@/lib/review'
import { useGarden } from '@/lib/store'
import { MODES, type Mode, runOps, type Tool, useStudio } from '@/lib/studio'
import { PlantsPanel, SmartPanel, ThingsPanel } from '@/components/garden/Sidebar'
import { Today } from '@/components/garden/Today'

const onPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches

const MODE_ICON: Record<Mode, typeof WallIcon> = {
  build: WallIcon,
  interior: ArmchairIcon,
  exterior: HouseSimpleIcon,
  landscape: TreeEvergreenIcon,
  garden: PlantIcon,
  review: SealCheckIcon,
}

const chip = (on: boolean) => `shrink-0 whitespace-nowrap rounded-full border-2 border-ink px-2.5 py-0.5 text-xs font-semibold ${on ? 'bg-ink text-paper' : 'bg-white hover:bg-sprout/40'}`
const h3 = 'font-display text-sm font-extrabold uppercase tracking-wide opacity-70'

/** the floor new things go on: the one the house view shows on top (the ground floor when all are shown) */
function useLevel() {
  const level = useHouseView((s) => s.level)
  const floors = useGarden((s) => s.garden?.property?.buildings[0]?.floors)
  return activeFloor(floors, level)?.level ?? 0
}

function usePlace() {
  const level = useLevel()
  const placing = useGarden((s) => s.placing)
  return {
    on: (id: string) => placing?.kind === 'design' && placing.id === id,
    toggle: (id: string) => {
      const s = useGarden.getState()
      const on = s.placing?.kind === 'design' && s.placing.id === id
      s.place(on ? undefined : { kind: 'design', id, level })
      if (!on && onPhone()) useStudio.getState().setMode(undefined)
    },
  }
}

/* ------------------------------------------------------------------ catalogue grids */

function ObjectCard({ o, on, onClick }: { o: DesignObject; on: boolean; onClick: () => void }) {
  const units = useGarden((s) => s.garden?.property?.units ?? 'metric')
  const swatches = Object.values(o.slots)
    .map((m) => getMaterial(m)?.color)
    .filter(Boolean)
    .slice(0, 3) as string[]
  return (
    <button
      type="button"
      data-testid={`obj-${o.id}`}
      onClick={onClick}
      title={o.hint ?? o.name}
      className={`flex flex-col gap-1 rounded-xl border-2 border-ink bg-white p-2 text-left ${on ? 'ring-4 ring-leaf' : 'hover:bg-sprout/20'}`}
    >
      <span className="flex gap-0.5">
        {swatches.map((c, i) => (
          <span key={i} className="h-3 w-3 rounded-full border border-ink/30" style={{ background: c }} />
        ))}
      </span>
      <span className="text-sm leading-tight font-semibold">{o.name}</span>
      <span className="font-mono text-[10px] opacity-60">
        {formatDims(o.size.w, o.size.d, units)}
        {o.price ? ` · ${o.price.toLocaleString()}` : ''}
      </span>
    </button>
  )
}

function ObjectBrowser({ outdoor, cats }: { outdoor: boolean; cats: ObjectCategory[] }) {
  const style = useGarden((s) => s.garden?.property?.style)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<ObjectCategory | 'all'>('all')
  const place = usePlace()
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const base = designObjects.filter((o) => cats.includes(o.category) && (cat === 'all' || o.category === cat))
    const hit = base.filter((o) => words.every((w) => `${o.name} ${o.tags.join(' ')} ${o.category}`.toLowerCase().includes(w)))
    return rankObjects(hit, { style, outdoor })
  }, [q, cat, cats, style, outdoor])
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <label className="flex items-center gap-2 rounded-full border-2 border-ink bg-white px-3 py-1">
        <MagnifyingGlassIcon size={14} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: sofa, oak, pendant…" className="w-full bg-transparent text-sm outline-none" data-testid="object-search" />
      </label>
      <div className="flex shrink-0 flex-wrap gap-1 max-md:flex-nowrap max-md:overflow-x-auto">
        <button type="button" className={chip(cat === 'all')} onClick={() => setCat('all')}>
          All
        </button>
        {OBJECT_CATEGORIES.filter((c) => cats.includes(c.id)).map((c) => (
          <button key={c.id} type="button" className={chip(cat === c.id)} onClick={() => setCat(c.id)}>
            {c.name}
          </button>
        ))}
      </div>
      <p className="text-xs opacity-70">Pick one, then click the plan or the 3D view. R turns it, Esc stops.</p>
      <div className="grid auto-rows-max grid-cols-2 gap-2 overflow-y-auto pb-4">
        {list.map((o) => (
          <ObjectCard key={o.id} o={o} on={place.on(o.id)} onClick={() => place.toggle(o.id)} />
        ))}
        {!list.length && <p className="col-span-2 text-sm opacity-60">Nothing matches.</p>}
      </div>
    </div>
  )
}

const FORMS: { id: string; label: string; test: (p: LandscapePlant) => boolean }[] = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'tree', label: 'Trees', test: (p) => p.form === 'tree' || p.form === 'palm' },
  { id: 'shrub', label: 'Shrubs', test: (p) => p.form === 'shrub' || p.form === 'succulent' || p.form === 'fern' },
  { id: 'hedge', label: 'Hedges', test: (p) => p.form === 'hedge' || p.form === 'bamboo' },
  { id: 'grass', label: 'Grasses', test: (p) => p.form === 'grass' || p.form === 'groundcover' },
  { id: 'flower', label: 'Flowers', test: (p) => p.form === 'perennial' || p.form === 'annual' || !!p.flowerColor },
  { id: 'climber', label: 'Climbers & water', test: (p) => p.form === 'climber' || p.form === 'aquatic' },
]

function PlantBrowser() {
  const style = useGarden((s) => s.garden?.property?.style)
  const [q, setQ] = useState('')
  const [form, setForm] = useState('all')
  const place = usePlace()
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const st = getStyle(style)
    const f = FORMS.find((x) => x.id === form) ?? FORMS[0]
    return landscapePlants
      .filter((p) => f.test(p) && words.every((w) => `${p.common} ${p.scientific} ${p.tags.join(' ')}`.toLowerCase().includes(w)))
      .map((p) => ({ p, s: st ? p.tags.filter((t) => st.planting.includes(t)).length : 0 }))
      .sort((a, b) => b.s - a.s || a.p.common.localeCompare(b.p.common))
      .map((x) => x.p)
  }, [q, form, style])
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <label className="flex items-center gap-2 rounded-full border-2 border-ink bg-white px-3 py-1">
        <MagnifyingGlassIcon size={14} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: olive, hedge, drought…" className="w-full bg-transparent text-sm outline-none" />
      </label>
      <div className="flex shrink-0 flex-wrap gap-1 max-md:flex-nowrap max-md:overflow-x-auto">
        {FORMS.map((f) => (
          <button key={f.id} type="button" className={chip(form === f.id)} onClick={() => setForm(f.id)}>
            {f.label}
          </button>
        ))}
      </div>
      <p className="text-xs opacity-70">Pick a plant, then click the ground. Keep clicking to plant a row; Esc stops.</p>
      <div className="grid auto-rows-max grid-cols-2 gap-2 overflow-y-auto pb-4">
        {list.map((p) => (
          <button
            key={p.id}
            type="button"
            data-testid={`lp-${p.id}`}
            onClick={() => place.toggle(p.id)}
            className={`flex flex-col gap-1 rounded-xl border-2 border-ink bg-white p-2 text-left ${place.on(p.id) ? 'ring-4 ring-leaf' : 'hover:bg-sprout/20'}`}
          >
            <span className="flex gap-0.5">
              <span className="h-3 w-3 rounded-full border border-ink/30" style={{ background: p.foliage }} />
              {p.flowerColor && <span className="h-3 w-3 rounded-full border border-ink/30" style={{ background: p.flowerColor }} />}
            </span>
            <span className="text-sm leading-tight font-semibold">{p.common}</span>
            <span className="font-mono text-[10px] opacity-60">
              {p.height} m tall · {p.spread} m wide · {p.water} water
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ finishes */

export function Swatches({ use, value, onPick, testid }: { use: MaterialUse; value?: string; onPick: (id: string) => void; testid?: string }) {
  const style = useGarden((s) => s.garden?.property?.style)
  const list = useMemo(() => rankMaterials(use, style).slice(0, 18), [use, style])
  return (
    <div className="flex flex-wrap gap-1.5" data-testid={testid}>
      {list.map((m) => (
        <button
          key={m.id}
          type="button"
          title={m.name}
          aria-label={m.name}
          aria-pressed={value === m.id}
          onClick={() => onPick(m.id)}
          className={`h-7 w-7 rounded-full border-2 ${value === m.id ? 'border-ink ring-2 ring-leaf' : 'border-ink/30'}`}
          style={{ background: m.color }}
        />
      ))}
    </div>
  )
}

function StylePicker() {
  const current = useGarden((s) => s.garden?.property?.style)
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className={h3}>Style</h3>
      <select
        data-testid="style-select"
        value={current ?? ''}
        onChange={(e) => e.target.value && runOps([{ op: 'SET_STYLE', style: e.target.value, apply: true }], `Style: ${getStyle(e.target.value)?.name}`)}
        className="rounded-lg border-2 border-ink bg-white px-2 py-1 text-sm"
      >
        {!current && <option value="">Choose a style…</option>}
        {styles.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <p className="text-[11px] opacity-70">{getStyle(current)?.blurb ?? 'A style re-finishes rooms, facade, roof and furniture in one step (undo brings it back).'}</p>
    </div>
  )
}

/* ------------------------------------------------------------------ panels */

const TOOLS: { id: Tool; label: string; Icon: typeof CursorIcon; hint: string }[] = [
  { id: 'select', label: 'Select', Icon: CursorIcon, hint: 'Pick and drag walls, corners, rooms and furniture' },
  { id: 'room', label: 'Room', Icon: RectangleIcon, hint: 'Drag a rectangle on the plan to add a room' },
  { id: 'wall', label: 'Wall', Icon: WallIcon, hint: 'Click a start and an end point; Esc to stop' },
  { id: 'door', label: 'Door', Icon: DoorIcon, hint: 'Click a wall to put a door in it' },
  { id: 'window', label: 'Window', Icon: FrameCornersIcon, hint: 'Click a wall to put a window in it' },
  { id: 'sliding', label: 'Slider', Icon: DoorOpenIcon, hint: 'Click a wall for a sliding glass door' },
  { id: 'opening', label: 'Opening', Icon: SquareIcon, hint: 'Click a wall for a doorless opening' },
]

function BuildPanel() {
  const tool = useStudio((s) => s.tool)
  const setTool = useStudio((s) => s.setTool)
  const b = useGarden((s) => s.garden?.property?.buildings[0])
  const units = useGarden((s) => s.garden?.property?.units ?? 'metric')
  const level = useHouseView((s) => s.level)
  const setLevel = useHouseView((s) => s.setLevel)
  const floors = [...(b?.floors ?? [])].sort((a, c) => a.level - c.level)
  const top = floors[floors.length - 1]?.level ?? 0
  const pickTool = (t: Tool) => {
    setTool(t)
    // drawing happens on the plan
    if (t !== 'select') useGarden.getState().setView('2d')
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pb-4">
      <div className="grid grid-cols-4 gap-1.5">
        {TOOLS.map(({ id, label, Icon, hint }) => (
          <button
            key={id}
            type="button"
            data-testid={`tool-${id}`}
            title={hint}
            aria-pressed={tool === id}
            onClick={() => pickTool(id)}
            className={`flex flex-col items-center gap-0.5 rounded-xl border-2 border-ink py-1.5 text-[11px] font-semibold ${tool === id ? 'bg-ink text-paper' : 'bg-white hover:bg-sprout/40'}`}
          >
            <Icon size={20} weight={tool === id ? 'fill' : 'regular'} />
            {label}
          </button>
        ))}
      </div>
      <p className="text-xs opacity-70">{TOOLS.find((t) => t.id === tool)?.hint}. Pick a wall or room to size it exactly.</p>
      {b && (
        <>
          <div className="flex flex-col gap-1.5">
            <h3 className={h3}>Floors</h3>
            {floors.map((f) => {
              const on = (level ?? top) === f.level
              return (
                <button
                  key={f.id}
                  type="button"
                  data-testid={`floor-${f.level}`}
                  onClick={() => setLevel(f.level === top ? undefined : f.level)}
                  className={`flex items-center justify-between rounded-lg border-2 border-ink px-2 py-1 text-sm ${on ? 'bg-ink text-paper' : 'bg-white'}`}
                >
                  <span className="font-semibold">{f.name}</span>
                  <span className="font-mono text-[11px] opacity-70">
                    {f.rooms.length} rooms · {formatLength(f.height, units, { short: true })}
                  </span>
                </button>
              )
            })}
            <button
              type="button"
              data-testid="add-floor"
              onClick={() => {
                runOps([{ op: 'ADD_FLOOR', building: b.id }], 'Add a floor')
                setLevel(undefined)
              }}
              className="flex items-center justify-center gap-1 rounded-full border-2 border-dashed border-ink py-1 text-sm font-semibold hover:bg-sprout/40"
            >
              <PlusIcon size={14} /> Add a floor above
            </button>
          </div>
          <RoofControls />
        </>
      )}
    </div>
  )
}

function RoofControls() {
  const b = useGarden((s) => s.garden?.property?.buildings[0])
  if (!b) return null
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className={h3}>Roof</h3>
      <div className="flex shrink-0 flex-wrap gap-1 max-md:flex-nowrap max-md:overflow-x-auto">
        {(['hip', 'gable', 'shed', 'flat'] as const).map((k) => (
          <button key={k} type="button" data-testid={`roof-${k}`} className={chip(b.roof.kind === k)} onClick={() => runOps([{ op: 'SET_ROOF', building: b.id, kind: k }], `Roof: ${k}`)}>
            {k[0].toUpperCase() + k.slice(1)}
          </button>
        ))}
      </div>
      {b.roof.kind !== 'flat' && (
        <label className="flex items-center gap-2 text-xs font-semibold">
          Pitch
          <input
            type="range"
            min={5}
            max={50}
            value={b.roof.pitch}
            onChange={(e) => useGarden.getState().edit((d) => void (d.property!.buildings[0].roof.pitch = Number(e.target.value)), { coalesce: 'roof-pitch', label: 'Roof pitch' })}
            className="flex-1 accent-[var(--color-leaf)]"
          />
          <span className="w-8 font-mono">{b.roof.pitch}°</span>
        </label>
      )}
      <Swatches use="roof" value={b.roof.mat} onPick={(m) => runOps([{ op: 'SET_ROOF', building: b.id, material: m }], `Roof: ${getMaterial(m)?.name}`)} />
    </div>
  )
}

const INDOOR: ObjectCategory[] = ['seating', 'tables', 'beds', 'storage', 'kitchen', 'appliances', 'bathroom', 'lighting', 'textiles', 'decor', 'office', 'media', 'kids', 'fitness']
const OUTDOOR: ObjectCategory[] = ['outdoor-living', 'outdoor-dining', 'outdoor-kitchen', 'pool', 'structures', 'garden', 'utilities', 'vehicles']

function InteriorPanel() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 max-md:overflow-y-auto">
      <StylePicker />
      <ObjectBrowser outdoor={false} cats={INDOOR} />
    </div>
  )
}

function ExteriorPanel() {
  const b = useGarden((s) => s.garden?.property?.buildings[0])
  const [tab, setTab] = useState<'facade' | 'outdoor'>('facade')
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex gap-1">
        <button type="button" className={chip(tab === 'facade')} onClick={() => setTab('facade')}>
          Facade & roof
        </button>
        <button type="button" className={chip(tab === 'outdoor')} onClick={() => setTab('outdoor')} data-testid="exterior-outdoor">
          Outdoor living
        </button>
      </div>
      {tab === 'outdoor' || !b ? (
        <ObjectBrowser outdoor cats={OUTDOOR} />
      ) : (
        <div className="flex flex-col gap-3 overflow-y-auto pb-4">
          <div className="flex flex-col gap-1.5">
            <h3 className={h3}>Facade</h3>
            <Swatches use="facade" value={b.facade} testid="facade-swatches" onPick={(m) => runOps([{ op: 'SET_MATERIAL', target: b.id, slot: 'facade', material: m }], `Facade: ${getMaterial(m)?.name}`)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <h3 className={h3}>Trim & frames</h3>
            <Swatches use="trim" value={b.trim} onPick={(m) => runOps([{ op: 'SET_MATERIAL', target: b.id, slot: 'trim', material: m }], `Trim: ${getMaterial(m)?.name}`)} />
          </div>
          <RoofControls />
        </div>
      )}
    </div>
  )
}

const GARDEN_TABS = [
  { id: 'plants', label: 'Edibles' },
  { id: 'beds', label: 'Beds & pots' },
  { id: 'water', label: 'Water' },
  { id: 'smart', label: 'Smart parts' },
  { id: 'today', label: 'Today' },
] as const

function GardenPanel({ onInfo }: { onInfo: (id: string) => void }) {
  const [tab, setTab] = useState<(typeof GARDEN_TABS)[number]['id']>('plants')
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex shrink-0 flex-wrap gap-1 max-md:flex-nowrap max-md:overflow-x-auto">
        {GARDEN_TABS.map((t) => (
          <button key={t.id} type="button" className={chip(tab === t.id)} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        {tab === 'plants' && <PlantsPanel onInfo={onInfo} />}
        {(tab === 'beds' || tab === 'water') && <ThingsPanel group={tab} />}
        {tab === 'smart' && <SmartPanel />}
        {tab === 'today' && <Today onInfo={onInfo} />}
      </div>
    </div>
  )
}

const SEV = { bad: 'bg-bloom/30', warn: 'bg-sun/40', info: 'bg-white' } as const

function ReviewPanel() {
  const g = useGarden((s) => s.garden)
  const report = useMemo(() => (g ? review(g) : undefined), [g])
  const [cat, setCat] = useState<string>('all')
  if (!report) return null
  const pick = (targets: string[]) => {
    const t = targets[0]
    if (!t) return
    if (g?.items.some((i) => i.id === t)) useGarden.getState().select(t)
    else useStudio.getState().setPick(t)
  }
  const shown = report.findings.filter((f) => cat === 'all' || f.category === cat)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center gap-3">
        <div data-testid="review-overall" className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-full border-2 border-ink bg-white">
          <span className="font-display text-2xl leading-none font-extrabold">{Math.round(report.overall)}</span>
          <span className="text-[9px] opacity-60">of 100</span>
        </div>
        <div className="font-mono text-[11px] leading-snug opacity-80">
          {report.stats.rooms} rooms · {Math.round(report.stats.floorArea)} m² inside
          <br />
          {report.stats.objects} objects · {report.stats.plants} plants
          <br />
          budget ≈ {Math.round(report.stats.budget).toLocaleString()}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
        {CATEGORIES.filter((c) => report.scores[c.id] !== undefined).map((c) => {
          const v = report.scores[c.id] ?? 0
          return (
            <button key={c.id} type="button" onClick={() => setCat(cat === c.id ? 'all' : c.id)} className={`text-left text-[11px] ${cat === c.id ? 'font-bold' : ''}`}>
              <span className="flex justify-between">
                <span className="truncate">{c.name}</span>
                <span className="font-mono">{Math.round(v)}</span>
              </span>
              <span className="block h-1.5 overflow-hidden rounded-full bg-ink/10">
                <span className="block h-full rounded-full" style={{ width: `${v}%`, background: v >= 80 ? 'var(--color-leaf)' : v >= 55 ? '#E8B931' : '#E5574B' }} />
              </span>
            </button>
          )
        })}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pb-4" data-testid="review-findings">
        {!shown.length && <p className="text-sm opacity-60">Nothing to fix here.</p>}
        {shown.map((f) => (
          <div key={f.id} className={`flex flex-col gap-1 rounded-xl border-2 border-ink p-2 text-sm ${SEV[f.severity]}`}>
            <button type="button" className="text-left" onClick={() => pick(f.targets)}>
              {f.message}
            </button>
            {f.fix && (
              <button
                type="button"
                data-testid={`fix-${f.rule}`}
                onClick={() => runOps(f.fix!.ops, `Fix: ${f.fix!.label}`)}
                className="self-start rounded-full border-2 border-ink bg-white px-2.5 py-0.5 text-xs font-bold hover:bg-sprout/40"
              >
                {f.fix.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

export function StudioSidebar({ onInfo }: { onInfo: (id: string) => void }) {
  const mode = useStudio((s) => s.mode)
  const setMode = useStudio((s) => s.setMode)
  const label = MODES.find((m) => m.id === mode)?.label
  return (
    <>
      <nav data-testid="mode-rail" className="pointer-events-auto fixed bottom-0 left-0 z-30 flex w-full justify-around border-t-2 border-ink bg-paper px-1 py-1 md:top-20 md:bottom-auto md:left-3 md:w-auto md:flex-col md:gap-1 md:rounded-2xl md:border-2 md:p-1.5 md:shadow-[var(--shadow-tile)]">
        {MODES.map(({ id, label, hint }) => {
          const Icon = MODE_ICON[id]
          return (
            <button
              key={id}
              type="button"
              data-testid={`mode-${id}`}
              aria-pressed={mode === id}
              onClick={() => setMode(mode === id ? undefined : id)}
              title={hint}
              className={`relative flex flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-[10px] font-semibold md:w-16 ${mode === id ? 'bg-ink text-paper' : 'hover:bg-sprout/40'}`}
            >
              <Icon size={22} weight={mode === id ? 'fill' : 'duotone'} />
              {label}
            </button>
          )
        })}
      </nav>
      {mode && (
        <aside data-testid={`panel-${mode}`} className="pointer-events-auto fixed inset-x-0 bottom-[4.1rem] z-20 flex h-[55dvh] flex-col gap-3 rounded-t-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)] md:top-20 md:bottom-4 md:left-24 md:h-auto md:w-80 md:rounded-2xl">
          <div className="flex items-center justify-between">
            <h2 className="font-display flex items-center gap-2 text-xl font-extrabold">
              {mode === 'build' && <StackIcon size={18} />}
              {label}
            </h2>
            <button type="button" aria-label="Close" onClick={() => setMode(undefined)} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink hover:bg-sprout/40 md:h-7 md:w-7">
              <XIcon size={14} weight="bold" />
            </button>
          </div>
          {mode === 'build' && <BuildPanel />}
          {mode === 'interior' && <InteriorPanel />}
          {mode === 'exterior' && <ExteriorPanel />}
          {mode === 'landscape' && <PlantBrowser />}
          {mode === 'garden' && <GardenPanel onInfo={onInfo} />}
          {mode === 'review' && <ReviewPanel />}
        </aside>
      )}
    </>
  )
}
