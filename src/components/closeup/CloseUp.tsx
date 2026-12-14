'use client'
import { ArrowLeftIcon, DropIcon, FlaskIcon, PlayIcon, PowerIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import type { ItemState } from '@/engine/types'
import { getSmart, RESERVOIRS } from '@/catalog/smart'
import { useCloseUp } from '@/lib/closeup'
import { startSim, useLive, usePlay } from '@/lib/play'
import { useSim } from '@/lib/sim'
import { useGarden } from '@/lib/store'
import { type BottleId, toolOf, useTools } from '@/lib/tools'
import { labelFor, readingsFor } from '@/lib/walk'
import { getPlant } from '@/catalog'
import { TREATMENTS } from '@/engine/hydro/problems'
import type { Garden, Item } from '@/model/garden'
import { ControllerPanel } from './ControllerPanel'
import { fmtFlow, fmtLen, fmtTemp, fmtVol, tempUnit, toTempUnit, useUnits } from '@/lib/units'

/** where a healthy reading sits, for the colour of each gauge */
const BANDS = {
  ph: { min: 4, max: 9, lo: 5.5, hi: 6.5, label: 'pH', unit: '' },
  ec: { min: 0, max: 4, lo: 1.0, hi: 2.2, label: 'EC', unit: 'mS/cm' },
  doMgL: { min: 0, max: 12, lo: 6, hi: 12, label: 'Dissolved O₂', unit: 'mg/L' },
  tempC: { min: 5, max: 35, lo: 18, hi: 22, label: 'Water temp', unit: '°C' },
} as const

type Band = { lo: number; hi: number }

/** what the crops fed by this reservoir want: the overlap of their ranges (or the widest, when they disagree) */
export function cropBands(g: Garden | undefined, it: Item): { ph?: Band; ec?: Band; crops: string[] } {
  if (!g) return { crops: [] }
  // a bucket or tower feeds only the plants in it; a tank feeds every hydro container in the garden
  const own = it.thing === 'dwc-bucket' || it.thing === 'tower'
  const plants = g.items.flatMap((i) => (i.thing === 'plant' && i.plantId && (!own || i.parent === it.id) ? [getPlant(i.plantId)] : [])).filter((p): p is NonNullable<typeof p> => !!p)
  const merge = (rs: [number, number][]): Band | undefined => {
    if (!rs.length) return undefined
    const lo = Math.max(...rs.map((r) => r[0]))
    const hi = Math.min(...rs.map((r) => r[1]))
    return lo <= hi ? { lo, hi } : { lo: Math.min(...rs.map((r) => r[0])), hi: Math.max(...rs.map((r) => r[1])) }
  }
  return { ph: merge(plants.map((p) => p.ph)), ec: merge(plants.map((p) => p.ec)), crops: [...new Set(plants.map((p) => p.common))] }
}

function Gauge({ k, value, note, onDip, dipLabel, band }: { k: keyof typeof BANDS; value?: number; note?: string; onDip?: () => void; dipLabel?: string; band?: Band }) {
  const b = band ? { ...BANDS[k], lo: band.lo, hi: band.hi } : BANDS[k]
  const pct = (v: number) => `${Math.max(0, Math.min(100, ((v - b.min) / (b.max - b.min)) * 100))}%`
  const ok = value !== undefined && value >= b.lo && value <= b.hi
  return (
    <div className="rounded-2xl bg-white/10 p-3">
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-semibold tracking-wide uppercase opacity-70">{b.label}</span>
        <span className={`font-mono text-2xl font-bold tabular-nums ${value === undefined ? 'opacity-40' : ok ? 'text-[#7CFFB2]' : 'text-[#FFB347]'}`}>
          {value === undefined ? '--' : (k === 'tempC' ? toTempUnit(value) : value).toFixed(k === 'ph' || k === 'ec' ? 2 : 1)}
          <span className="ml-1 text-xs font-normal opacity-70">{k === 'tempC' ? tempUnit() : b.unit}</span>
        </span>
      </div>
      {(note || onDip) && (
        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] opacity-80">
          <span>{note}</span>
          {onDip && (
            <button type="button" data-testid={`dip-${k}`} onClick={onDip} className="rounded-full border border-white/40 px-2 py-0.5 font-bold hover:bg-white/10">
              {dipLabel}
            </button>
          )}
        </div>
      )}
      <div className="relative mt-2 h-3 rounded-full bg-black/40">
        <div className="absolute inset-y-0 rounded-full bg-[#7CFFB2]/35" style={{ left: pct(b.lo), width: `calc(${pct(b.hi)} - ${pct(b.lo)})` }} />
        {value !== undefined && <div className="absolute top-1/2 h-5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded bg-white shadow" style={{ left: pct(value) }} />}
      </div>
    </div>
  )
}

function TankArt({ level, ph, ec }: { level: number; ph?: number; ec?: number }) {
  // the water darkens toward amber as the feed gets strong, and tints with pH: a flat, readable cue, not a simulation of colour
  const strength = Math.min(1, (ec ?? 0) / 3)
  const water = `hsl(${Math.round(205 - 55 * strength)} 70% 58%)`
  const h = 260 * Math.max(0, Math.min(1, level))
  return (
    <svg viewBox="0 0 320 320" className="h-full max-h-[420px] w-full" role="img" aria-label={`Tank ${Math.round(level * 100)}% full`}>
      <rect x="40" y="30" width="240" height="270" rx="18" fill="#1b2a38" stroke="#cfe3ee" strokeWidth="6" />
      <clipPath id="tankclip">
        <rect x="46" y="36" width="228" height="258" rx="14" />
      </clipPath>
      <g clipPath="url(#tankclip)">
        <rect x="46" y={294 - h} width="228" height={h} fill={water} opacity="0.92" />
        <rect x="46" y={294 - h} width="228" height="6" fill="#fff" opacity="0.35" />
      </g>
      {[0.25, 0.5, 0.75].map((t) => (
        <g key={t}>
          <line x1="262" x2="280" y1={294 - 258 * t} y2={294 - 258 * t} stroke="#cfe3ee" strokeWidth="3" />
          <text x="296" y={298 - 258 * t} fill="#cfe3ee" fontSize="13" textAnchor="start" fontFamily="monospace">
            {Math.round(t * 100)}
          </text>
        </g>
      ))}
      <text x="160" y="170" textAnchor="middle" fill="#fff" fontSize="44" fontWeight="800" fontFamily="sans-serif" opacity="0.9">
        {Math.round(level * 100)}%
      </text>
      {ph !== undefined && <title>{`pH ${ph}`}</title>}
    </svg>
  )
}

const btn = 'flex min-h-12 items-center justify-center gap-2 rounded-2xl border-2 border-white/30 bg-white/10 px-4 py-2 text-left text-sm font-bold hover:bg-white/20 active:translate-y-px disabled:opacity-40'

const METER_FOR = { ph: 'ph-pen', ec: 'ec-meter', doMgL: 'do-meter', tempC: 'thermometer' } as const
const SENSOR_FOR = { ph: 'sensor-ph', ec: 'sensor-ec', tempC: 'sensor-watertemp' } as const

function ReservoirPanel({ it, st, live }: { it: Item; st?: ItemState; live: boolean }) {
  const poke = useSim((s) => s.poke)
  const items = useGarden((s) => s.garden?.items)
  const seen = useTools((s) => s.seen)
  const ml = useTools((s) => s.ml)
  const pour = useTools((s) => s.pour)
  const say = useTools((s) => s.say)
  const cap = st?.volumeL !== undefined && st.level ? st.volumeL / st.level : undefined
  const garden = useGarden((s) => s.garden)
  const want = cropBands(garden, it)
  // a probe left in the water reads all the time; otherwise you dip a meter and get the number from that moment
  const probes = new Set((items ?? []).filter((i) => i.parent === it.id).map((i) => i.thing))
  const dip = (k: keyof typeof METER_FOR) => {
    useTools.getState().use(it.id, METER_FOR[k])
  }
  const shown = (k: keyof typeof METER_FOR): { value?: number; note?: string; dipLabel?: string; onDip?: () => void } => {
    const truth = k === 'ph' ? st?.ph : k === 'ec' ? st?.ec : k === 'doMgL' ? st?.doMgL : st?.tempC
    const sensor = SENSOR_FOR[k as keyof typeof SENSOR_FOR]
    if (sensor && probes.has(sensor)) return { value: truth, note: 'Reading from the probe in the tank' }
    const meter = toolOf(METER_FOR[k]).name
    const r = seen[`${it.id}:${METER_FOR[k]}`]
    return { value: r?.value, note: r ? `Last dip: ${meter}` : `Not measured yet`, onDip: live ? () => dip(k) : undefined, dipLabel: `Dip ${meter}` }
  }
  const pourBtn = (b: BottleId, Icon: typeof FlaskIcon, label: string) => {
    const amt = pour[b]
    return (
      <button type="button" data-testid={`pour-${b}`} className={btn} onClick={() => useTools.getState().use(it.id, b)}>
        <Icon size={20} /> {label} <span className="ml-auto font-mono opacity-70">{amt >= 1000 ? `${amt / 1000} L` : `${amt} mL`} · {ml[b] >= 1000 ? `${+(ml[b] / 1000).toFixed(1)} L` : `${Math.round(ml[b])} mL`} left</span>
      </button>
    )
  }
  return (
    <div className="grid min-h-0 flex-1 gap-6 overflow-auto p-6 md:grid-cols-[minmax(260px,1fr)_minmax(340px,1.2fr)]">
      <div className="flex items-center justify-center">
        <TankArt level={st?.level ?? 0} ph={undefined} ec={st?.ec} />
      </div>
      <div className="flex flex-col gap-4">
        {want.crops.length > 0 && <div className="text-xs opacity-60">Green bands are what {want.crops.slice(0, 4).join(', ')}{want.crops.length > 4 ? ' and more' : ''} want.</div>}
        <div className="grid grid-cols-2 gap-3">
          <Gauge k="ph" band={want.ph} {...shown('ph')} />
          <Gauge k="ec" band={want.ec} {...shown('ec')} />
          <Gauge k="doMgL" {...shown('doMgL')} />
          <Gauge k="tempC" {...shown('tempC')} />
        </div>
        {!live ? (
          <div className="rounded-2xl bg-white/10 p-4 text-sm">
            The system is not running, so there is no solution to work on yet.
            <button type="button" className={`${btn} mt-3 bg-[#7CFFB2] text-black hover:bg-[#7CFFB2]`} onClick={() => startSim()}>
              <PlayIcon size={18} weight="fill" /> Run the system
            </button>
          </div>
        ) : (
          <>
            <div className="text-xs font-semibold tracking-wide uppercase opacity-70">Mix the solution from your bottles</div>
            <div className="grid grid-cols-2 gap-2">
              {pourBtn('bottle-nutrient', FlaskIcon, 'Nutrients A+B')}
              {pourBtn('bottle-ph-down', DropIcon, 'pH Down')}
              {pourBtn('bottle-ph-up', DropIcon, 'pH Up')}
              {pourBtn('jug', DropIcon, 'Plain water')}
              <button type="button" className={btn} onClick={() => { poke(it.id, { flush: true }); useGarden.getState().say('Flushed and refilled with fresh water') }}>
                <DropIcon size={20} /> Flush and refill
              </button>
            </div>
            {say && <div role="status" data-testid="closeup-say" className={`rounded-xl px-3 py-2 text-sm font-bold ${say.bad ? 'bg-[#FFB347]/25 text-[#FFB347]' : 'bg-[#7CFFB2]/20 text-[#7CFFB2]'}`}>{say.text}</div>}
            <p className="text-xs leading-relaxed opacity-60">
              Plants drink water faster than they use feed, so EC creeps up as the level falls and pH drifts upward. Measure first, dose a little, wait for it to mix, measure again. Aim for pH 5.5 to 6.5.
              {cap ? ` This holds ${fmtVol(cap, undefined, 0)}.` : ''} Pour sizes change in the inventory (Tab while walking).
            </p>
          </>
        )}
      </div>
    </div>
  )
}

function DevicePanel({ it, st, live }: { it: Item; st?: ItemState; live: boolean }) {
  const poke = useSim((s) => s.poke)
  const rows = readingsFor(it, st)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-6">
      <div className="flex items-center gap-4 rounded-2xl bg-white/10 p-5">
        <div className={`flex h-20 w-20 items-center justify-center rounded-full border-4 ${st?.on ? 'border-[#7CFFB2] text-[#7CFFB2]' : 'border-white/30 text-white/40'}`}>
          <PowerIcon size={40} weight="bold" />
        </div>
        <div>
          <div className="text-2xl font-extrabold">{st?.on ? 'Running' : 'Off'}</div>
          {st?.flowLpm !== undefined && <div className="font-mono text-sm opacity-80">{fmtFlow(st.flowLpm)}</div>}
        </div>
      </div>
      {live ? (
        <div className="grid max-w-xl grid-cols-3 gap-2">
          <button type="button" className={btn} onClick={() => poke(it.id, { on: true })}>
            Force on
          </button>
          <button type="button" className={btn} onClick={() => poke(it.id, { on: false })}>
            Force off
          </button>
          <button type="button" className={btn} onClick={() => poke(it.id, { on: null })}>
            Automatic
          </button>
        </div>
      ) : (
        <button type="button" className={`${btn} max-w-xs bg-[#7CFFB2] text-black hover:bg-[#7CFFB2]`} onClick={() => startSim()}>
          <PlayIcon size={18} weight="fill" /> Run the system
        </button>
      )}
      {live && st?.setpoint !== undefined && <SetpointControl id={it.id} value={st.setpoint} thing={it.thing} />}
      {live && <Maintenance id={it.id} what={['clean', 'seal']} />}
      <ReadingList rows={rows} />
    </div>
  )
}

const SETPOINT_UNIT: Record<string, { unit: string; step: number; min: number; max: number; temp?: boolean }> = {
  dehumidifier: { unit: '% humidity', step: 5, min: 30, max: 90 },
  humidifier: { unit: '% humidity', step: 5, min: 30, max: 90 },
  heater: { unit: '°C', step: 1, min: 5, max: 35, temp: true },
  'ac-unit': { unit: '°C', step: 1, min: 10, max: 35, temp: true },
}

/** room appliances run themselves toward a target: nudge it */
function SetpointControl({ id, value, thing }: { id: string; value: number; thing: string }) {
  const poke = useSim((s) => s.poke)
  const u = SETPOINT_UNIT[thing] ?? { unit: '', step: 1, min: 0, max: 100 }
  const set = (v: number) => poke(id, { setpoint: Math.min(u.max, Math.max(u.min, v)) })
  const shown = u.temp ? Math.round(toTempUnit(value)) : value
  return (
    <div className="flex max-w-xl items-center justify-between rounded-2xl bg-white/10 p-4">
      <div>
        <div className="text-xs font-semibold tracking-wide uppercase opacity-70">Target</div>
        <div className="font-mono text-3xl font-bold tabular-nums">
          {shown}
          <span className="ml-1 text-sm font-normal opacity-70">{u.temp ? tempUnit() : u.unit}</span>
        </div>
      </div>
      <div className="flex gap-2">
        <button type="button" aria-label="Lower the target" className={btn} onClick={() => set(value - u.step)}>
          −
        </button>
        <button type="button" aria-label="Raise the target" className={btn} onClick={() => set(value + u.step)}>
          +
        </button>
      </div>
    </div>
  )
}

const FIXES = {
  clean: { label: 'Clean out the jam or clog', hint: 'Frees a blocked pump, filter or drip line.' },
  seal: { label: 'Seal a leak', hint: 'Tape or re-seat a fitting that is dripping.' },
  calibrate: { label: 'Calibrate the probe', hint: 'Fixes a probe that has drifted. Needs the buffer solution.' },
} as const

/** the hands-on repairs: harmless when nothing is wrong */
function Maintenance({ id, what }: { id: string; what: (keyof typeof FIXES)[] }) {
  const poke = useSim((s) => s.poke)
  const say = useGarden((s) => s.say)
  return (
    <div className="flex max-w-xl flex-col gap-2">
      <div className="text-xs font-semibold tracking-wide uppercase opacity-70">Maintenance</div>
      <div className="grid gap-2 sm:grid-cols-2">
        {what.map((k) => (
          <button
            key={k}
            type="button"
            title={FIXES[k].hint}
            data-testid={`fix-${k}`}
            className={btn}
            onClick={() => {
              poke(id, { [k]: true })
              say(`${FIXES[k].label}: done`)
            }}
          >
            {FIXES[k].label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** a plant, the way a grower meets it: what it looks like, how good the crop would be, and what you can do about it */
function PlantPanel({ it, st, live }: { it: Item; st?: ItemState; live: boolean }) {
  const poke = useSim((s) => s.poke)
  const say = useGarden((s) => s.say)
  const [cause, setCause] = useState(false)
  const signs = [...(st?.signs ?? [])].sort((a, b) => b.sev - a.sev)
  const q = st?.quality
  return (
    <div className="grid min-h-0 flex-1 gap-6 overflow-auto p-6 md:grid-cols-2">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-4 rounded-2xl bg-white/10 p-4">
          <div className="grid h-16 w-16 place-items-center rounded-full border-4 border-white/30 font-display text-3xl font-extrabold">{q ? q.grade : '–'}</div>
          <div>
            <div className="text-lg font-extrabold">{st?.stage ?? 'Not running yet'}</div>
            <div className="text-xs opacity-70">{q ? `Crop quality if picked now: ${Math.round(q.score * 100)} %` : 'Run the system to watch it grow.'}</div>
          </div>
        </div>
        {/* the engine's own verdict is the answer key: it stays behind the training-aid switch */}
        <ReadingList rows={readingsFor(it, st).filter((r) => cause || r.label !== 'Problem')} />
        {cause && q?.notes.map((n) => (
          <div key={n} className="rounded-xl bg-[#FFB347]/20 px-3 py-2 text-sm text-[#FFB347]">
            {n}
          </div>
        ))}
        {!live && <RunButton />}
      </div>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold tracking-wide uppercase opacity-70">What you see</div>
          <label className="flex items-center gap-1.5 text-xs opacity-80">
            <input type="checkbox" checked={cause} onChange={(e) => setCause(e.target.checked)} className="accent-leaf" /> Show the cause (training aid)
          </label>
        </div>
        {signs.length === 0 ? (
          <div className="rounded-2xl bg-white/10 p-4 text-sm opacity-80">{live ? 'Nothing wrong that you can see.' : 'Nothing to look at until it runs.'}</div>
        ) : (
          signs.map((sg) => (
            <div key={sg.id} className="rounded-2xl bg-white/10 p-3" data-testid="plant-sign">
              <div className="flex items-center justify-between gap-2">
                <b className="text-sm">{sg.label}</b>
                <span className="font-mono text-[11px] opacity-60">{sg.part}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-black/40">
                <div className="h-full rounded-full" style={{ width: `${Math.round(sg.sev * 100)}%`, background: sg.tint ?? '#FFB347' }} />
              </div>
              <p className="mt-1.5 text-sm opacity-90">{sg.text}</p>
              {cause && <p className="mt-1 text-xs text-[#7CFFB2]">Cause: {sg.cause}</p>}
            </div>
          ))
        )}
        {live && (
          <>
            <div className="mt-2 text-xs font-semibold tracking-wide uppercase opacity-70">Treat it</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {TREATMENTS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  title={t.hint}
                  className={`${btn} flex-col !items-start`}
                  onClick={() => {
                    poke(it.id, { treat: t.id })
                    say(`${t.name}: applied`)
                  }}
                >
                  <span>{t.name}</span>
                  <span className="text-[11px] font-normal opacity-60">{t.hint}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function TrayPanel({ it, st, live }: { it: Item; st?: ItemState; live: boolean }) {
  const poke = useSim((s) => s.poke)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-6">
      <div className="max-w-xl rounded-2xl bg-white/10 p-5">
        <div className="text-2xl font-extrabold">Humid dome: {st?.dome ? 'on' : 'off'}</div>
        <p className="mt-1 text-sm opacity-70">Under the dome the air stays near 88 % humidity and still, which seeds and cuttings need. Left on in strong light it overheats, and once seedlings are up it invites damping-off, so take it off then.</p>
        {live ? (
          <div className="mt-3 flex gap-2">
            <button type="button" className={btn} onClick={() => poke(it.id, { dome: true })}>
              Dome on
            </button>
            <button type="button" className={btn} onClick={() => poke(it.id, { dome: false })}>
              Dome off
            </button>
          </div>
        ) : (
          <div className="mt-3">
            <RunButton />
          </div>
        )}
      </div>
      <ReadingList rows={readingsFor(it, st)} />
    </div>
  )
}

function RunButton() {
  return (
    <button type="button" className={`${btn} bg-[#7CFFB2] text-black hover:bg-[#7CFFB2]`} onClick={() => startSim()}>
      <PlayIcon size={18} weight="fill" /> Run the system
    </button>
  )
}

function ReadingList({ rows }: { rows: { label: string; value: string }[] }) {
  if (!rows.length) return null
  return (
    <div className="grid max-w-xl grid-cols-2 gap-2">
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between rounded-xl bg-white/10 px-3 py-2">
          <span className="text-xs opacity-70">{r.label}</span>
          <span className="font-mono font-bold">{r.value}</span>
        </div>
      ))}
    </div>
  )
}

export function CloseUp() {
  useUnits((u) => u.system) // re-print in the other units when they are switched
  const id = useCloseUp((s) => s.id)
  const close = useCloseUp((s) => s.close)
  const item = useGarden((s) => (id ? s.garden?.items.find((i) => i.id === id) : undefined))
  const st = usePlay((s) => (id ? s.snap?.items[id] : undefined))
  const live = useLive()
  useEffect(() => {
    if (!id) return
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [id, close])
  useEffect(() => {
    if (id && !item) close()
  }, [id, item, close])
  if (!id || !item) return null
  const kind = RESERVOIRS.includes(item.thing) ? 'reservoir' : getSmart(item.thing)?.isBoard ? 'controller' : st?.on !== undefined || getSmart(item.thing)?.role === 'actuator' ? 'device' : 'other'
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0f1b26] text-white" data-testid="closeup" role="dialog" aria-label={`${labelFor(item)} close-up`}>
      <div className="flex items-center gap-3 border-b border-white/15 px-5 py-3">
        <button type="button" data-testid="closeup-back" onClick={close} className="flex items-center gap-2 rounded-full border-2 border-white/40 px-4 py-1.5 text-sm font-bold hover:bg-white/10">
          <ArrowLeftIcon size={16} weight="bold" /> Back
        </button>
        <h2 className="font-display text-xl font-extrabold">{labelFor(item)}</h2>
        <span className="font-mono text-xs opacity-50">Esc to leave</span>
      </div>
      {item.thing === 'plant' ? (
        <PlantPanel it={item} st={st} live={live} />
      ) : item.thing === 'seed-tray' ? (
        <TrayPanel it={item} st={st} live={live} />
      ) : kind === 'reservoir' ? (
        <ReservoirPanel it={item} st={st} live={live} />
      ) : kind === 'controller' ? (
        <ControllerPanel it={item} live={live} />
      ) : kind === 'device' ? (
        <DevicePanel it={item} st={st} live={live} />
      ) : (
        <div className="p-6">
          <ReadingList rows={readingsFor(item, st)} />
          {live && getSmart(item.thing)?.role === 'sensor' && <Maintenance id={item.id} what={['calibrate']} />}
          {!st && (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm opacity-60">Run the system to see live numbers for this part.</p>
              <button type="button" className={`${btn} bg-[#7CFFB2] text-black hover:bg-[#7CFFB2]`} onClick={() => startSim()}>
                <PlayIcon size={18} weight="fill" /> Run the system
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
