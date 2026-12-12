'use client'
import { ArrowClockwiseIcon, ArrowCounterClockwiseIcon, InfoIcon, SparkleIcon, TrashIcon, XIcon } from '@phosphor-icons/react'
import { useMemo } from 'react'
import { getPlant, plants } from '@/catalog'
import { getThing } from '@/catalog/things'
import { stageNow } from '@/lib/grow'
import { fillContainer, removeItem, sizeOf, snap } from '@/lib/layout'
import { overlapping } from '@/lib/placement'
import { waterPlan } from '@/lib/schedule'
import { useGarden } from '@/lib/store'
import { useClimate } from '@/lib/useClimate'
import { PlantPhoto, ThingPic } from './Sidebar'

const STAGE: Record<string, string> = {
  germination: 'Sprouting',
  seedling: 'Seedling',
  vegetative: 'Growing',
  flowering: 'Flowering',
  fruiting: 'Fruiting',
  maturation: 'Ripening',
  dormant: 'Resting',
}

export function Inspector({ onInfo }: { onInfo: (id: string) => void }) {
  const g = useGarden((s) => s.garden)
  const id = useGarden((s) => s.selected)
  const edit = useGarden((s) => s.edit)
  const select = useGarden((s) => s.select)
  const say = useGarden((s) => s.say)
  const wx = useClimate((s) => s.wx)
  const it = g?.items.find((i) => i.id === id)
  const kids = useMemo(() => (g && it ? g.items.filter((i) => i.parent === it.id) : []), [g, it])
  const plan = useMemo(() => (g && it && wx ? waterPlan(g, wx.days).find((p) => p.itemId === it.id) : undefined), [g, it, wx])
  if (!g || !it) return null
  const upd = (fn: (x: NonNullable<typeof it>) => void) =>
    edit((d) => {
      const x = d.items.find((i) => i.id === it.id)
      if (x) fn(x)
    })
  const del = () => {
    edit((d) => removeItem(d, it.id))
    select(undefined)
  }
  const rotate = (by: number) =>
    upd((x) => {
      x.rot = Math.round(((x.rot + by) % (Math.PI * 2)) * 1000) / 1000
    })

  const shell = (body: React.ReactNode) => (
    <aside className="pointer-events-auto fixed inset-x-0 bottom-14 z-30 flex max-h-[55dvh] flex-col gap-3 overflow-y-auto rounded-t-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)] md:top-20 md:right-3 md:bottom-auto md:left-auto md:max-h-[calc(100dvh-6rem)] md:w-72 md:rounded-2xl">
      <button type="button" aria-label="Close" onClick={() => select(undefined)} className="absolute top-3 right-3 z-10 rounded-full border-2 border-ink bg-paper p-1">
        <XIcon size={12} weight="bold" />
      </button>
      {body}
    </aside>
  )

  if (it.thing === 'plant') {
    const p = getPlant(it.plantId ?? '')
    if (!p) return null
    const st = stageNow(p.id, it.plantedAt)
    return shell(
      <>
        <PlantPhoto plant={p} className="-mx-3 -mt-3 h-36 rounded-t-2xl" />
        <div>
          <h3 className="font-display text-2xl font-extrabold leading-tight">{p.common}</h3>
          {st && (
            <div className="text-sm">
              {STAGE[st.stage]} · day {st.day}
              {st.harvestIn > 0 ? ` · harvest in ~${st.harvestIn} days` : ' · ready to harvest'}
            </div>
          )}
        </div>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">Planted on</span>
          <input
            type="date"
            value={(it.plantedAt ?? new Date().toISOString()).slice(0, 10)}
            onChange={(e) => upd((x) => void (x.plantedAt = new Date(`${e.target.value}T09:00:00`).toISOString()))}
            className="rounded-lg border-2 border-ink bg-white px-2 py-1"
          />
        </label>
        <div className="flex gap-2">
          <button type="button" onClick={() => onInfo(p.id)} className="flex flex-1 items-center justify-center gap-1 rounded-full border-2 border-ink bg-white px-3 py-1.5 text-sm font-semibold">
            <InfoIcon size={16} /> Grow guide
          </button>
          <button type="button" onClick={del} className="flex items-center justify-center gap-1 rounded-full border-2 border-ink bg-bloom/20 px-3 py-1.5 text-sm font-semibold">
            <TrashIcon size={16} /> Remove
          </button>
        </div>
        <p className="text-[11px] opacity-60">Drag it to move it. Drop it in another bed or pot to move it there.</p>
      </>,
    )
  }

  const t = getThing(it.thing)
  if (!t) return null
  const sz = sizeOf(it)
  const resize = (k: 'w' | 'd', v: number) => {
    const next = { ...sz, [k]: v }
    const hit = overlapping(g, { thing: it.thing, x: it.x, z: it.z, rot: it.rot, w: next.w, d: next.d }, it.id)
    if (hit) return say('No room to make it that big here.', true)
    edit((d) => {
      const x = d.items.find((i) => i.id === it.id)
      if (!x) return
      x[k] = snap(v)
      // plants that no longer fit inside the smaller bed are taken out
      const half = (k === 'w' ? x.w ?? sz.w : x.d ?? sz.d) / 2
      d.items = d.items.filter((c) => c.parent !== x.id || Math.abs(k === 'w' ? c.x : c.z) <= half)
    })
  }
  const inside = [...new Set(kids.map((k) => k.plantId))].map((pid) => getPlant(pid ?? '')).filter(Boolean)
  const fillWith = inside[0]?.id
  const maxSize = t.group === 'structures' ? 20 : t.id === 'row' ? 50 : 5
  return shell(
    <>
      <ThingPic id={t.id} className="-mx-3 -mt-3 h-32 rounded-t-2xl" />
      <div>
        <input
          value={it.label ?? t.name}
          onChange={(e) => upd((x) => void (x.label = e.target.value || undefined))}
          className="w-full bg-transparent font-display text-2xl font-extrabold leading-tight outline-none"
          aria-label="Name"
        />
        <div className="font-mono text-xs opacity-60">
          {t.round ? `${Math.round(sz.w * 100)} cm across` : `${sz.w.toFixed(2)} × ${sz.d.toFixed(2)} m`}
          {t.capacityL ? ` · ${t.capacityL} L` : ''}
          {kids.length ? ` · ${kids.length} plant${kids.length > 1 ? 's' : ''}` : ''}
        </div>
      </div>
      {t.looks.length > 1 && (
        <div className="flex flex-col gap-1">
          <span className="text-sm font-semibold">Look</span>
          <div className="flex flex-wrap gap-1.5">
            {t.looks.map((l) => (
              <button key={l.id} type="button" onClick={() => upd((x) => void (x.look = l.id))} className={`flex items-center gap-1.5 rounded-full border-2 border-ink px-2 py-0.5 text-xs font-semibold ${(it.look ?? t.looks[0]?.id) === l.id ? 'bg-ink text-paper' : 'bg-white'}`}>
                <span className="h-3 w-3 rounded-full border border-ink" style={{ background: l.swatch }} />
                {l.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {t.resizable && (
        <div className="flex flex-col gap-2">
          {(['w', 'd'] as const).map((k) => (
            <label key={k} className="flex flex-col text-sm">
              <span className="font-semibold">
                {k === 'w' ? 'Length' : 'Width'} {sz[k].toFixed(2)} m
              </span>
              <input type="range" min={k === 'd' && t.id === 'nft-channel' ? 0.1 : 0.3} max={maxSize} step={0.05} value={sz[k]} onChange={(e) => resize(k, Number(e.target.value))} className="accent-leaf" />
            </label>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={() => rotate(-Math.PI / 2)} className="flex flex-1 items-center justify-center gap-1 rounded-full border-2 border-ink bg-white px-2 py-1.5 text-sm font-semibold">
          <ArrowCounterClockwiseIcon size={16} /> Turn
        </button>
        <button type="button" onClick={() => rotate(Math.PI / 12)} className="flex flex-1 items-center justify-center gap-1 rounded-full border-2 border-ink bg-white px-2 py-1.5 text-sm font-semibold">
          <ArrowClockwiseIcon size={16} /> 15°
        </button>
      </div>
      {t.holdsPlants && (
        <div className="flex flex-col gap-1.5 rounded-xl border-2 border-ink bg-white p-2">
          <span className="text-sm font-semibold">{kids.length ? `Growing: ${inside.map((p) => p?.common).join(', ')}` : 'Empty'}</span>
          <div className="flex flex-wrap gap-1.5">
            {fillWith && (
              <button
                type="button"
                onClick={() => {
                  let n = 0
                  edit((d) => {
                    const c = d.items.find((i) => i.id === it.id)
                    if (c) n = fillContainer(d, c, fillWith, new Date().toISOString())
                  })
                  say(n ? `Added ${n} more ${getPlant(fillWith)?.common.toLowerCase()}` : 'It’s already full', !n)
                }}
                className="flex items-center gap-1 rounded-full border-2 border-ink bg-sprout/50 px-2.5 py-1 text-xs font-semibold"
              >
                <SparkleIcon size={14} /> Fill with {getPlant(fillWith)?.common.toLowerCase()}
              </button>
            )}
            {!fillWith && (
              <select
                className="rounded-full border-2 border-ink bg-white px-2 py-1 text-xs font-semibold"
                value=""
                onChange={(e) => {
                  const pid = e.target.value
                  let n = 0
                  edit((d) => {
                    const c = d.items.find((i) => i.id === it.id)
                    if (c) n = fillContainer(d, c, pid, new Date().toISOString())
                  })
                  say(n ? `Planted ${n} ${getPlant(pid)?.common.toLowerCase()}` : 'Doesn’t fit here', !n)
                }}
              >
                <option value="">Fill with…</option>
                {plants
                  .filter((p) => !p.regulated && p.category !== 'tree' && p.category !== 'tree-fruit')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.common}
                    </option>
                  ))}
              </select>
            )}
            {kids.length > 0 && (
              <button type="button" onClick={() => edit((d) => void (d.items = d.items.filter((i) => i.parent !== it.id)))} className="rounded-full border-2 border-ink px-2.5 py-1 text-xs font-semibold">
                Clear plants
              </button>
            )}
          </div>
          {plan && (
            <div className="text-xs opacity-80">
              Uses about <b>{plan.dailyL} L</b> a day · holds {plan.capacityL} L of water in the soil
              {plan.events[0] ? ` · next watering ${new Date(`${plan.events[0].date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' })}, ${Math.round(plan.events[0].litres * 10) / 10} L` : ''}
            </div>
          )}
        </div>
      )}
      <button type="button" onClick={del} className="flex items-center justify-center gap-1 rounded-full border-2 border-ink bg-bloom/20 px-3 py-1.5 text-sm font-semibold">
        <TrashIcon size={16} /> Delete{kids.length ? ' (and its plants)' : ''}
      </button>
      <p className="text-[11px] opacity-60">Drag to move · R to turn · Delete to remove</p>
    </>,
  )
}
