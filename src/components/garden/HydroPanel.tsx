'use client'
/**
 * The hydro builder: pick any growing method, set the numbers, watch the layout, place it.
 *
 * Everything on screen comes from `src/lib/hydro.ts`: the preview is `hydroPlan`, the warnings are
 * `hydroFit`, the parts list is `plan.parts`, and the button commits `hydroGardenItems` through the
 * normal `edit()` pipeline. Nothing here invents a number the simulation does not use.
 */
import { CubeIcon, DropIcon, FishIcon, FlowerTulipIcon, MinusIcon, PlantIcon, PlusIcon, WindIcon, XIcon } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { getMedium, growingMedia, growingMethods } from '@/catalog'
import { getHydroSystem, type HydroField } from '@/catalog/hydroSystems'
import { PUMP_MODELS } from '@/catalog/ports'
import {
  type HydroConfig,
  hydroDefaults,
  hydroFit,
  hydroGardenItems,
  hydroPlan,
  hydroFitProblem,
  hydroSpot,
  PIPE_MM,
  TUBE_MM,
} from '@/lib/hydro'
import { useBuilder } from '@/lib/builder'
import { useGarden } from '@/lib/store'
import { setBlueprint } from '@/lib/blueprint'
import { HydroPreview3D } from './HydroPreview3D'
import { fmtLen, fmtVol, useUnits } from '@/lib/units'

const DIFFICULTY = ['', 'Easy', 'Easy-ish', 'Involved', 'Advanced', 'Expert']
const FAMILY_ORDER = ['substrate', 'hydroponic', 'aeroponic', 'aquaponic', 'soil'] as const

const familyIcon = (family: string) =>
  family === 'aquaponic' ? FishIcon : family === 'aeroponic' ? WindIcon : family === 'hydroponic' ? DropIcon : family === 'substrate' ? FlowerTulipIcon : PlantIcon

const r2 = (v: number) => Math.round(v * 100) / 100
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** a number that can be stepped, dragged or typed */
export function NumberField({
  id,
  label,
  value,
  min,
  max,
  step,
  unit,
  format,
  hint,
  onChange,
}: {
  id: string
  label: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  /** how to show the value (units switch); wins over `unit` */
  format?: (v: number) => string
  hint?: string
  onChange: (v: number) => void
}) {
  const set = (v: number) => onChange(r2(clamp(v, min, max)))
  return (
    <div className="rounded-xl border-2 border-ink bg-white px-2.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-bold">
          {label}
        </label>
        <div className="flex items-center gap-1">
          <button type="button" aria-label={`Less ${label}`} onClick={() => set(value - step)} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-paper active:bg-sprout/60 md:h-7 md:w-7">
            <MinusIcon size={12} weight="bold" />
          </button>
          <output htmlFor={id} className="min-w-16 text-center font-mono text-xs font-semibold tabular-nums">
            {format ? format(value) : value}
            {!format && unit ? ` ${unit}` : ''}
          </output>
          <button type="button" aria-label={`More ${label}`} onClick={() => set(value + step)} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-paper active:bg-sprout/60 md:h-7 md:w-7">
            <PlusIcon size={12} weight="bold" />
          </button>
        </div>
      </div>
      <input
        id={id}
        data-testid={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
        className="mt-1 h-10 w-full accent-[var(--color-water)] md:h-6"
      />
      {hint && <p className="mt-0.5 text-[10px] leading-tight opacity-60">{hint}</p>}
    </div>
  )
}

function SelectField({ id, label, value, options, onChange }: { id: string; label: string; value: string | number; options: { value: string | number; label: string }[]; onChange: (v: string) => void }) {
  return (
    <label htmlFor={id} className="flex items-center justify-between gap-2 rounded-xl border-2 border-ink bg-white px-2.5 py-1.5">
      <span className="text-xs font-bold">{label}</span>
      <select id={id} data-testid={id} value={value} onChange={(e) => onChange(e.target.value)} className="h-10 max-w-[60%] rounded-lg border-2 border-ink bg-paper px-1.5 text-xs font-semibold md:h-8">
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}

/** flat metres → SVG user units; z runs down the page */
function Preview({ config }: { config: HydroConfig }) {
  const plan = useMemo(() => hydroPlan(config), [config])
  const byKey = new Map(plan.items.map((i) => [i.key, i]))
  const worldOf = (key: string): { x: number; z: number } => {
    const it = byKey.get(key)
    if (!it) return { x: 0, z: 0 }
    if (!it.parent) return { x: it.x, z: it.z }
    const p = worldOf(it.parent)
    return { x: p.x + it.x, z: p.z + it.z }
  }
  const pad = 0.45
  const w = plan.bounds.w + pad * 2
  const d = plan.bounds.d + pad * 2
  const plantColor = '#1fbf5b'
  const pipeWidth = Math.max(0.015, Math.min(0.05, config.pipeMm / 2600))
  return (
    <svg
      viewBox={`${-w / 2} ${-d / 2} ${w} ${d}`}
      role="img"
      aria-label={`Top-down layout of ${plan.name}: ${plan.sites} sites`}
      className="h-auto w-full rounded-xl border-2 border-ink bg-[color-mix(in_srgb,var(--color-loam)_6%,white)]"
      style={{ maxHeight: '15rem' }}
    >
      {/* pipes first, so the beds sit on top */}
      {plan.pipes.map((p) => (
        <polyline
          key={p.key}
          points={[{ x: p.from.x, z: p.from.z }, ...p.bends.map((b) => ({ x: b.x, z: b.z })), { x: p.to.x, z: p.to.z }].map((q) => `${q.x},${q.z}`).join(' ')}
          fill="none"
          stroke="var(--color-water)"
          strokeOpacity={0.75}
          strokeWidth={pipeWidth}
          strokeLinecap="round"
        />
      ))}
      {plan.items.map((it) => {
        const p = worldOf(it.key)
        if (it.thing === 'plant') {
          return <circle key={it.key} cx={p.x} cy={p.z} r={0.055} fill={plantColor} stroke="var(--color-ink)" strokeWidth={0.008} />
        }
        const cx = p.x
        const cz = p.z
        const iw = it.w ?? 0.3
        const id = it.d ?? 0.3
        const tank = it.thing === 'tank'
        const pump = it.thing.startsWith('pump')
        if (pump) return <circle key={it.key} cx={cx} cy={cz} r={0.055} fill="var(--color-copper)" stroke="var(--color-ink)" strokeWidth={0.01} />
        return (
          <rect
            key={it.key}
            x={cx - iw / 2}
            y={cz - id / 2}
            width={iw}
            height={id}
            rx={Math.min(iw, id) * (it.thing === 'tower' || it.thing === 'dwc-bucket' || it.thing === 'bato-bucket' || it.thing === 'pot-l' || it.thing === 'pot-m' || it.thing === 'grow-bag' ? 0.5 : 0.12)}
            fill={tank ? 'color-mix(in srgb, var(--color-water) 30%, white)' : 'white'}
            stroke="var(--color-ink)"
            strokeWidth={0.012}
          />
        )
      })}
      {/* dimension label under the widest channel */}
      {(() => {
        const widest = plan.items.filter((i) => !i.plantId && !i.thing.startsWith('pump')).sort((a, b) => (b.w ?? 0) - (a.w ?? 0))[0]
        if (!widest?.w) return null
        const p = worldOf(widest.key)
        const zMax = Math.max(
          ...plan.items.filter((i) => !i.parent).map((i) => worldOf(i.key).z + (i.d ?? 0.3) / 2),
          ...plan.pipes.map((pp) => Math.max(pp.from.z, pp.to.z, ...pp.bends.map((b) => b.z))),
        )
        const y = zMax + 0.12
        return (
          <g>
            <line x1={p.x - widest.w / 2} y1={y} x2={p.x + widest.w / 2} y2={y} stroke="var(--color-ink)" strokeWidth={0.01} />
            <line x1={p.x - widest.w / 2} y1={y - 0.05} x2={p.x - widest.w / 2} y2={y + 0.05} stroke="var(--color-ink)" strokeWidth={0.01} />
            <line x1={p.x + widest.w / 2} y1={y - 0.05} x2={p.x + widest.w / 2} y2={y + 0.05} stroke="var(--color-ink)" strokeWidth={0.01} />
            <text x={p.x} y={y + 0.17} textAnchor="middle" fontSize={0.11} fill="var(--color-ink)">
              {fmtLen(widest.w, undefined, 2)}
            </text>
          </g>
        )
      })()}
    </svg>
  )
}

export function HydroPanel({ onClose, method: startMethod }: { onClose: () => void; method?: string }) {
  useUnits((u) => u.system)
  const garden = useGarden((s) => s.garden)
  const [config, setConfig] = useState<HydroConfig>(() => hydroDefaults(startMethod ?? 'nft'))
  const [picking, setPicking] = useState(!startMethod)
  const [previewView, setPreviewView] = useState<'3d' | 'top'>('3d')

  const system = getHydroSystem(config.method)
  const method = growingMethods.find((m) => m.id === config.method)
  const plan = useMemo(() => hydroPlan(config), [config])
  const fit = useMemo(() => hydroFit(config), [config])
  const spot = useMemo(() => (garden ? hydroSpot(garden, config) : undefined), [garden, config])
  const shown = new Set<HydroField>(system?.fields ?? ['sites'])

  const patch = (p: Partial<HydroConfig>) => setConfig((c) => ({ ...c, ...p }))
  const choose = (id: string) => {
    setConfig(hydroDefaults(id))
    setPicking(false)
  }

  /** the panel closes and the garden is yours: a ghost of the build follows the pointer until you click */
  const place = () => {
    const state = useGarden.getState()
    if (!state.garden) return
    setBlueprint({
      id: 'hydro',
      name: plan.name,
      w: plan.bounds.w,
      d: plan.bounds.d,
      check: (g, x, z) => hydroFitProblem(g, config, { x, z }),
      ghost: (g, x, z) => {
        const r = hydroGardenItems(g, config, { x, z })
        return r.ok ? r.items.filter((i) => !i.parent && i.thing !== 'plant') : []
      },
      commit: (x, z) => {
        const s2 = useGarden.getState()
        const g = s2.garden
        if (!g) return false
        const placed = hydroGardenItems(g, config, { x, z })
        if (!placed.ok) {
          s2.say(placed.reason ?? 'That build does not fit here.', true)
          return false
        }
        s2.edit((d) => {
          d.items.push(...placed.items)
          d.pipes.push(...placed.pipes)
        })
        s2.say(`${plan.sites} sites of ${plan.name.toLowerCase()} built: ${placed.items.length} parts, ${placed.pipes.length} pipe runs.`)
        if (placed.reservoirId) s2.select(placed.reservoirId)
        return true
      },
    })
    state.place({ kind: 'build', id: 'hydro' })
    onClose()
  }

  const methods = useMemo(
    () =>
      [...growingMethods].sort(
        (a, b) => (FAMILY_ORDER.indexOf(a.family as (typeof FAMILY_ORDER)[number]) + 1 || 9) - (FAMILY_ORDER.indexOf(b.family as (typeof FAMILY_ORDER)[number]) + 1 || 9),
      ),
    [],
  )

  return (
    <div
      data-testid="hydro-panel"
      className="pointer-events-auto fixed inset-x-0 bottom-[4.1rem] z-40 flex max-h-[calc(100dvh-8rem)] flex-col gap-2 overflow-y-auto rounded-t-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)] md:top-16 md:right-3 md:bottom-3 md:left-auto md:max-h-none md:w-[26rem] md:rounded-2xl"
    >
      <div className="sticky top-0 z-10 -mx-3 -mt-3 flex items-center justify-between gap-2 border-b-2 border-ink bg-paper px-3 py-2">
        <div>
          <h2 className="font-display text-xl leading-none font-extrabold">Build a hydro system</h2>
          <p className="mt-0.5 text-[11px] opacity-70">Every method, sized to your numbers.</p>
        </div>
        <button type="button" aria-label="Close builder" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink hover:bg-sprout/40 md:h-8 md:w-8">
          <XIcon size={15} weight="bold" />
        </button>
      </div>

      {/* ---- method */}
      {method && system && (
        <button type="button" data-testid="hydro-method-current" onClick={() => setPicking((v) => !v)} className="flex items-stretch gap-2 rounded-xl border-2 border-ink bg-white p-1.5 text-left">
          <span className="w-2 shrink-0 rounded-md" style={{ background: method.color }} />
          <span className="min-w-0 flex-1">
            <span className="font-display block truncate text-sm font-extrabold">{method.name}</span>
            <span className="block text-[11px] leading-tight opacity-70">{system.build}</span>
          </span>
          <span className="self-center rounded-full border-2 border-ink px-2 py-0.5 text-[10px] font-bold">{picking ? 'Done' : 'Change'}</span>
        </button>
      )}

      {picking && (
        <div className="grid auto-rows-max grid-cols-2 gap-1.5" role="listbox" aria-label="Growing method">
          {methods.map((m) => {
            const Icon = familyIcon(m.family)
            const on = m.id === config.method
            return (
              <button
                key={m.id}
                type="button"
                role="option"
                aria-selected={on}
                data-testid={`hydro-method-${m.id}`}
                onClick={() => choose(m.id)}
                className={`flex flex-col gap-1 rounded-xl border-2 border-ink p-1.5 text-left ${on ? 'bg-ink text-paper' : 'bg-white'}`}
              >
                <span className="flex items-center gap-1.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 border-ink" style={{ background: m.color, color: 'white' }}>
                    <Icon size={13} weight="bold" />
                  </span>
                  <span className="line-clamp-2 text-[11px] leading-tight font-bold">{m.name}</span>
                </span>
                <span className={`line-clamp-2 text-[10px] leading-tight ${on ? 'opacity-80' : 'opacity-60'}`}>{m.summary}</span>
                <span className={`self-start rounded-full border px-1.5 py-px text-[9px] font-bold ${on ? 'border-paper/60' : 'border-ink/40'}`}>
                  {DIFFICULTY[m.difficulty] ?? 'Involved'}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {/* ---- preview */}
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[11px] font-bold tracking-wide uppercase">Layout</span>
          <span className="font-mono text-[10px] opacity-70">
            {plan.sites} sites · {plan.sites} plants · {fmtLen(plan.bounds.w)} × {fmtLen(plan.bounds.d)}
          </span>
        </div>
        <div className="flex gap-1" role="tablist" aria-label="Preview style">
          {(['3d', 'top'] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={previewView === v} data-testid={`hydro-view-${v}`} onClick={() => setPreviewView(v)} className={`rounded-full border-2 border-ink px-2.5 py-0.5 text-[11px] font-bold ${previewView === v ? 'bg-ink text-paper' : 'bg-white'}`}>
              {v === '3d' ? '3D · drag to turn' : 'Top view'}
            </button>
          ))}
        </div>
        {previewView === '3d' ? <HydroPreview3D config={config} /> : <Preview config={config} />}
        <div className="flex flex-wrap gap-1 font-mono text-[10px] opacity-70">
          <span>{plan.pipes.length} pipe runs</span>
          <span>·</span>
          <span>{fmtLen(config.lengthM)} runs</span>
          <span>·</span>
          <span>{fmtLen(config.spacingM)} apart</span>
          {config.flowLph > 0 && (
            <>
              <span>·</span>
              <span>{config.flowLph} L/h</span>
            </>
          )}
        </div>
      </div>

      {/* ---- the numbers */}
      {!picking && (
        <div className="flex flex-col gap-1.5">
          {shown.has('sites') && <NumberField id="hydro-sites" label={`${system?.site ? cap(system.site) : 'Site'} count`} value={config.sites} min={1} max={120} step={1} onChange={(v) => patch({ sites: v })} hint={`Room for ${fit.sites} at this length and spacing`} />}
          {shown.has('rows') && <NumberField id="hydro-rows" label="Rows / tiers" value={config.rows} min={1} max={8} step={1} onChange={(v) => patch({ rows: v })} />}
          {shown.has('lengthM') && <NumberField id="hydro-length" label="Run length" value={config.lengthM} min={0.3} max={10} step={0.1} format={(v) => fmtLen(v)} onChange={(v) => patch({ lengthM: v })} />}
          {shown.has('spacingM') && <NumberField id="hydro-spacing" label="Site spacing" value={config.spacingM} min={0.05} max={1.5} step={0.05} format={(v) => fmtLen(v)} onChange={(v) => patch({ spacingM: v })} />}
          {shown.has('pipeMm') && (
            <SelectField id="hydro-pipe" label="Feed pipe" value={config.pipeMm} onChange={(v) => patch({ pipeMm: Number(v) })} options={PIPE_MM.map((mm) => ({ value: mm, label: `${mm} mm pipe` }))} />
          )}
          {shown.has('tubeMm') && (
            <SelectField id="hydro-tube" label="Distribution tube" value={config.tubeMm} onChange={(v) => patch({ tubeMm: Number(v) })} options={TUBE_MM.map((mm) => ({ value: mm, label: `${mm} mm tube` }))} />
          )}
          {shown.has('flowLph') && (
            <SelectField
              id="hydro-flow"
              label="Pump flow"
              value={config.flowLph}
              onChange={(v) => patch({ flowLph: Number(v) })}
              options={[{ value: 0, label: 'No pump' }, ...PUMP_MODELS.map((p) => ({ value: p.maxFlowLph, label: `${p.maxFlowLph} L/h · ${p.maxHeadM} m` }))]}
            />
          )}
          {shown.has('reservoirL') && <NumberField id="hydro-reservoir" label={system?.tank === 'fish-tank' ? 'Fish tank' : 'Reservoir'} value={config.reservoirL} min={0} max={2000} step={10} format={(v) => fmtVol(v, undefined, 0)} onChange={(v) => patch({ reservoirL: v })} />}
          {shown.has('medium') && (
            <SelectField
              id="hydro-medium"
              label="Medium"
              value={config.medium}
              onChange={(v) => patch({ medium: v })}
              options={growingMedia.map((m) => ({ value: m.id, label: m.name }))}
            />
          )}
        </div>
      )}

      {/* ---- what does not add up */}
      {fit.warnings.length > 0 && (
        <ul className="flex flex-col gap-1" data-testid="hydro-warnings">
          {fit.warnings.map((w) => (
            <li key={w} className="rounded-lg border-2 border-ink bg-[color-mix(in_srgb,var(--color-sun)_35%,white)] px-2 py-1 text-[11px] leading-tight">
              {w}
            </li>
          ))}
        </ul>
      )}

      {/* ---- parts */}
      <div className="rounded-xl border-2 border-ink bg-white p-2">
        <div className="mb-1 flex items-center gap-1.5">
          <CubeIcon size={14} weight="bold" />
          <span className="text-[11px] font-bold tracking-wide uppercase">Parts list</span>
        </div>
        <ul className="flex flex-col gap-0.5" data-testid="hydro-parts">
          {plan.parts.map((p) => (
            <li key={p.name} className="flex items-baseline justify-between gap-2 text-[11px] leading-tight">
              <span className="font-mono font-semibold tabular-nums">
                {p.qty}
                {p.unit ? ` ${p.unit}` : '×'}
              </span>
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              {p.note && <span className="shrink-0 font-mono text-[10px] opacity-60">{p.note}</span>}
            </li>
          ))}
        </ul>
      </div>

      {plan.notes.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {plan.notes.map((n) => (
            <li key={n} className="text-[10px] leading-tight opacity-70">
              {n}
            </li>
          ))}
        </ul>
      )}

      {!picking && (
      <div className="sticky bottom-0 -mx-3 -mb-3 mt-auto border-t-2 border-ink bg-paper px-3 py-2">
        <button
          type="button"
          data-testid="hydro-place"
          onClick={place}
          disabled={!spot}
          className={`flex h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-ink text-sm font-extrabold shadow-[var(--shadow-tile)] ${spot ? 'bg-leaf text-ink active:bg-sprout' : 'cursor-not-allowed bg-paper opacity-60'}`}
        >
          <PlusIcon size={16} weight="bold" />
          {spot ? `Choose where to put ${plan.sites} sites` : 'No room here — fewer rows?'}
        </button>
      </div>
      )}
    </div>
  )
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** the card in the Hydro tab that opens the builder */
export function HydroBuildCard() {
  const show = useBuilder((s) => s.show)
  return (
    <>
      <button
        type="button"
        data-testid="hydro-build"
        onClick={() => show('hydro')}
        className="flex w-full items-center gap-2 rounded-xl border-2 border-ink bg-water/20 px-2.5 py-2 text-left shadow-[var(--shadow-tile)] active:bg-water/35"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-water text-paper">
          <DropIcon size={18} weight="fill" />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="font-display block text-sm font-extrabold">Build a hydro system</span>
          <span className="block text-[11px] opacity-70">Every method · your rows, length, pipe, pump and tank.</span>
        </span>
        <PlusIcon size={16} weight="bold" className="shrink-0" />
      </button>
    </>
  )
}
