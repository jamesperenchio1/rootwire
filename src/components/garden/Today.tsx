'use client'
import { BugIcon, CheckIcon, DropIcon, PlantIcon, SnowflakeIcon, SunIcon, BasketIcon, FlaskIcon } from '@phosphor-icons/react'
import { useEffect, useMemo } from 'react'
import { getPlant } from '@/catalog'
import { useLive, usePlay } from '@/lib/play'
import { fmtGrams, goodNow, harvestTotals, pickPlant, pruneDone, type Task, todayTasks, waterPlan } from '@/lib/schedule'
import { useGarden } from '@/lib/store'
import { useClimate } from '@/lib/useClimate'

const ICON = { water: DropIcon, harvest: BasketIcon, sow: PlantIcon, feed: FlaskIcon, check: BugIcon, frost: SnowflakeIcon, heat: SunIcon }
const fmt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })
const DAY_MS = 86_400_000

/**
 * One row of ripe plants. A cohort shares one growth state in the engine, so plants of the same crop in the same bed
 * ripen as one: the row picks the whole group in one undo step, writing one picking per plant into `garden.harvested`.
 * Its grams come from a single number selector, so the list does not redraw every frame.
 */
function HarvestRow({ tasks, others }: { tasks: Task[]; others: number }) {
  const ids = useMemo(() => tasks.map((t) => t.itemId ?? ''), [tasks])
  const live = useLive()
  const grams = usePlay((s) => (s.snap ? ids.reduce((a, id) => a + (s.snap?.items[id]?.yieldG ?? 0), 0) : 0))
  const readyCount = usePlay((s) => (s.snap ? ids.filter((id) => s.snap?.items[id]?.stage === 'harvest-ready').length : ids.length))
  const edit = useGarden((s) => s.edit)
  const say = useGarden((s) => s.say)
  const select = useGarden((s) => s.select)
  const p = tasks[0]?.plantId ? getPlant(tasks[0].plantId) : undefined
  if (!p) return null
  // with nothing playing there is no measured mass, so the catalogue yield for that crop is the best honest guess
  const total = Math.round(live ? grams : p.yieldG * tasks.length)
  // a snapshot can lag a garden edit by a moment; never offer to pick something the sim says is not ripe
  const ready = !live || readyCount === tasks.length
  const harvest = () => {
    const snap = usePlay.getState().snap
    let picked = 0
    let n = 0
    let perennial = false
    edit((d) => {
      for (const t of tasks) {
        if (!t.itemId) continue
        const g0 = live ? (snap?.items[t.itemId]?.yieldG ?? 0) : p.yieldG
        const r = pickPlant(d, t.itemId, g0)
        if (!r) continue
        picked += r.picked.g
        perennial = r.perennial
        n++
      }
    })
    const crop = p.common.toLowerCase()
    const many = n > 1 ? ` (${n} plants)` : ''
    const rest = others > 0 ? ` · ${others} plant${others > 1 ? 's' : ''} left to pick` : ''
    const stays = perennial ? ' · they stay put and fruit again' : ''
    say(picked > 0 ? `Picked ${fmtGrams(picked)} of ${crop}${many}${rest}${stays}` : `Picked the ${crop}${rest}${stays}`)
  }
  return (
    <div data-testid="harvest-row" className="flex items-start gap-2 rounded-xl border-2 border-ink bg-white p-2">
      <button
        type="button"
        aria-label={`Select the ${p.common.toLowerCase()}`}
        onClick={() => select(ids[0])}
        className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 border-ink bg-copper/20"
      >
        <BasketIcon size={14} weight="fill" className="text-copper" />
      </button>
      <button type="button" onClick={() => select(ids[0])} className="min-w-0 flex-1 text-left">
        <div className="flex items-center gap-1.5 font-semibold">
          <BasketIcon size={16} weight="duotone" className="shrink-0 text-copper" />
          <span>
            {tasks[0]!.title}
            {tasks.length > 1 && <span className="ml-1 font-mono text-xs opacity-60">×{tasks.length}</span>}
          </span>
        </div>
        <div className="text-xs opacity-70">{total > 0 ? `${fmtGrams(total)} ready to pick` : (tasks[0]!.detail ?? 'Ready to pick')}</div>
      </button>
      <button
        type="button"
        data-testid="harvest"
        onClick={harvest}
        disabled={!ready}
        aria-label={`Harvest the ${p.common.toLowerCase()}`}
        className="min-h-10 shrink-0 rounded-full border-2 border-ink bg-sun px-3 py-1 text-sm font-bold shadow-[var(--shadow-tile)] disabled:opacity-40"
      >
        Harvest
      </button>
    </div>
  )
}

export function Today({ onInfo }: { onInfo: (id: string) => void }) {
  const g = useGarden((s) => s.garden)
  const edit = useGarden((s) => s.edit)
  const select = useGarden((s) => s.select)
  const { wx, frost } = useClimate()
  const live = useLive()
  // a compact signature of what is ripe: the list redraws when ripeness changes, not on every snapshot
  const ripe = usePlay((s) => {
    const items = s.snap?.items
    if (!items) return ''
    let out = ''
    for (const id of Object.keys(items)) {
      const it = items[id]
      if (it?.stage === 'harvest-ready' && !it.dead) out += `${id}|`
    }
    return out
  })
  const tasks = useMemo(() => {
    if (!g) return []
    const snap = live ? usePlay.getState().snap : undefined
    return todayTasks(g, wx?.days, frost, new Date(), snap ? (id: string) => snap.items[id] : undefined)
    // `ripe` and `live` are the deps that say "the sim changed which plants are ready"
  }, [g, wx, frost, live, ripe])
  const plans = useMemo(() => (g && wx ? waterPlan(g, wx.days) : []), [g, wx])
  const picked = useMemo(() => (g ? harvestTotals(g) : { count: 0, g: 0, week: 0 }), [g])
  const ideaList = useMemo(() => {
    if (!g) return []
    const have = new Set(g.items.map((i) => i.plantId))
    return (['lettuce-butterhead', 'basil-sweet', 'tomato-cherry', 'radish', 'spinach', 'pea-snap', 'garlic', 'carrot', 'kale', 'bean-bush', 'zucchini', 'strawberry-day-neutral'] as const)
      .map((id) => getPlant(id))
      .filter((p) => p && !have.has(p.id) && goodNow(p, frost))
      .slice(0, 6)
  }, [g, frost])

  // task keys carry the date ("water:bed:2026-06-01"), so `done` would grow a key a day for ever: prune on open
  useEffect(() => {
    const garden = useGarden.getState().garden
    if (!garden) return
    const cut = Date.now() - 30 * DAY_MS
    if (Object.values(garden.done).some((at) => !(Date.parse(at) >= cut))) useGarden.getState().edit((d) => void pruneDone(d))
  }, [])

  if (!g) return null
  const ripeCount = tasks.filter((t) => t.kind === 'harvest').length
  // plants of one crop in one bed ripen together: show them as one row instead of a wall of identical lines
  const groups = new Map<string, Task[]>()
  for (const t of tasks) {
    const k = t.kind === 'harvest' ? `harvest:${t.group ?? t.key}` : t.key
    const cur = groups.get(k)
    if (cur) cur.push(t)
    else groups.set(k, [t])
  }
  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto pb-4">
      <section className="flex flex-col gap-2">
        {tasks.length === 0 && (
          <p className="rounded-xl border-2 border-dashed border-ink/40 p-3 text-sm opacity-70">
            {g.items.some((i) => i.plantId) ? 'Nothing to do today. Enjoy the garden.' : 'Add some plants and your jobs for the day show up here.'}
          </p>
        )}
        {[...groups.values()].map((group) => {
          const t = group[0]!
          if (t.kind === 'harvest') return <HarvestRow key={t.key} tasks={group} others={ripeCount - group.length} />
          const done = !!g.done[t.key]
          const Icon = ICON[t.kind]
          return (
            <div key={t.key} className={`flex items-start gap-2 rounded-xl border-2 border-ink bg-white p-2 ${done ? 'opacity-50' : ''}`}>
              <button
                type="button"
                aria-label={done ? 'Mark not done' : 'Mark done'}
                onClick={() =>
                  edit((d) => {
                    if (d.done[t.key]) delete d.done[t.key]
                    else d.done[t.key] = new Date().toISOString()
                    pruneDone(d)
                  })
                }
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 border-ink ${done ? 'bg-leaf' : ''}`}
              >
                {done && <CheckIcon size={14} weight="bold" />}
              </button>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => (t.itemId ? select(t.itemId) : t.plantId && onInfo(t.plantId))}>
                <div className={`flex items-center gap-1.5 font-semibold ${done ? 'line-through' : ''}`}>
                  <Icon size={16} weight="duotone" className={t.kind === 'water' ? 'text-water' : t.kind === 'frost' ? 'text-water' : ''} />
                  {t.title}
                </div>
                {t.detail && <div className="text-xs opacity-70">{t.detail}</div>}
              </button>
            </div>
          )
        })}
        {picked.count > 0 && (
          <p className="px-0.5 text-[11px] opacity-70" data-testid="harvested-so-far">
            Harvested so far: <b>{picked.count}</b> pick{picked.count === 1 ? '' : 's'} · <b>{fmtGrams(picked.g)}</b> in all · {fmtGrams(picked.week)} this week
          </p>
        )}
      </section>

      {plans.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-display text-lg font-bold">Watering this week</h3>
          {plans.map((p) => (
            <button key={p.itemId} type="button" onClick={() => select(p.itemId)} className="rounded-xl border-2 border-ink bg-white p-2 text-left">
              <div className="flex items-baseline justify-between">
                <span className="font-semibold">{p.name}</span>
                <span className="font-mono text-[10px] opacity-60">uses ~{p.dailyL} L/day</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                {(wx?.days ?? []).map((d) => {
                  const e = p.events.find((x) => x.date === d.date)
                  const s = p.skipped.find((x) => x.date === d.date)
                  return (
                    <span
                      key={d.date}
                      title={s?.why}
                      aria-label={s ? `${fmt(d.date)} skipped: ${s.why}` : e ? `${fmt(d.date)}, ${e.litres.toFixed(1)} litres` : fmt(d.date)}
                      className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] ${e ? 'border-water bg-water/15' : s ? 'border-ink/30 line-through opacity-60' : 'border-ink/20 opacity-50'}`}
                    >
                      {fmt(d.date)}
                      {e ? ` · ${e.litres < 2 ? e.litres.toFixed(1) : Math.round(e.litres)} L` : ''}
                    </span>
                  )
                })}
              </div>
              {/* phones have no hover, so the reason a day was skipped has to be readable */}
              {p.skipped.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-[10px] opacity-60">
                  {p.skipped.slice(0, 3).map((s) => (
                    <li key={s.date}>
                      <span className="font-mono">{fmt(s.date)}</span> skipped — {s.why}
                    </li>
                  ))}
                </ul>
              )}
            </button>
          ))}
          <p className="text-[11px] opacity-60">From today’s evaporation (ET₀), the rain forecast, your soil and each plant’s stage.</p>
        </section>
      )}

      {ideaList.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-display text-lg font-bold">Good to plant now</h3>
          <div className="flex flex-wrap gap-1.5">
            {ideaList.map((p) =>
              p ? (
                <button key={p.id} type="button" onClick={() => onInfo(p.id)} className="rounded-full border-2 border-ink bg-white px-2.5 py-1 text-xs font-semibold hover:bg-sprout/40">
                  {p.common}
                </button>
              ) : null,
            )}
          </div>
        </section>
      )}
    </div>
  )
}
