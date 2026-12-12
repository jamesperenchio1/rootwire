'use client'
import { BugIcon, CheckIcon, DropIcon, PlantIcon, SnowflakeIcon, SunIcon, BasketIcon, FlaskIcon } from '@phosphor-icons/react'
import { useMemo } from 'react'
import { getPlant } from '@/catalog'
import { goodNow, todayTasks, waterPlan } from '@/lib/schedule'
import { useGarden } from '@/lib/store'
import { useClimate } from '@/lib/useClimate'

const ICON = { water: DropIcon, harvest: BasketIcon, sow: PlantIcon, feed: FlaskIcon, check: BugIcon, frost: SnowflakeIcon, heat: SunIcon }
const fmt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })

export function Today({ onInfo }: { onInfo: (id: string) => void }) {
  const g = useGarden((s) => s.garden)
  const edit = useGarden((s) => s.edit)
  const select = useGarden((s) => s.select)
  const { wx, frost } = useClimate()
  const tasks = useMemo(() => (g ? todayTasks(g, wx?.days, frost) : []), [g, wx, frost])
  const plans = useMemo(() => (g && wx ? waterPlan(g, wx.days) : []), [g, wx])
  const ideas = useMemo(() => {
    if (!g) return []
    const have = new Set(g.items.map((i) => i.plantId))
    return (['lettuce-butterhead', 'basil-sweet', 'tomato-cherry', 'radish', 'spinach', 'pea-snap', 'garlic', 'carrot', 'kale', 'bean-bush', 'zucchini', 'strawberry-day-neutral'] as const)
      .map((id) => getPlant(id))
      .filter((p) => p && !have.has(p.id) && goodNow(p, frost))
      .slice(0, 6)
  }, [g, frost])
  if (!g) return null
  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto pb-4">
      <section className="flex flex-col gap-2">
        {tasks.length === 0 && (
          <p className="rounded-xl border-2 border-dashed border-ink/40 p-3 text-sm opacity-70">
            {g.items.some((i) => i.plantId) ? 'Nothing to do today. Enjoy the garden.' : 'Add some plants and your jobs for the day show up here.'}
          </p>
        )}
        {tasks.map((t) => {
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
                  })
                }
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 border-ink ${done ? 'bg-leaf' : ''}`}
              >
                {done && <CheckIcon size={14} weight="bold" />}
              </button>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => (t.itemId ? select(t.itemId) : t.plantId && onInfo(t.plantId))}>
                <div className={`flex items-center gap-1.5 font-semibold ${done ? 'line-through' : ''}`}>
                  <Icon size={16} weight="duotone" className={t.kind === 'water' ? 'text-water' : t.kind === 'frost' ? 'text-water' : t.kind === 'harvest' ? 'text-copper' : ''} />
                  {t.title}
                </div>
                {t.detail && <div className="text-xs opacity-70">{t.detail}</div>}
              </button>
            </div>
          )
        })}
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
                    <span key={d.date} title={s?.why} className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] ${e ? 'border-water bg-water/15' : s ? 'border-ink/30 line-through opacity-60' : 'border-ink/20 opacity-50'}`}>
                      {fmt(d.date)}
                      {e ? ` · ${e.litres < 2 ? e.litres.toFixed(1) : Math.round(e.litres)} L` : ''}
                    </span>
                  )
                })}
              </div>
            </button>
          ))}
          <p className="text-[11px] opacity-60">From today’s evaporation (ET₀), the rain forecast, your soil and each plant’s stage.</p>
        </section>
      )}

      {ideas.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-display text-lg font-bold">Good to plant now</h3>
          <div className="flex flex-wrap gap-1.5">
            {ideas.map((p) =>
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
