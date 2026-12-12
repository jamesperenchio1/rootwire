'use client'
import { DropIcon, PlantIcon, RulerIcon, SunIcon, ThermometerIcon, TimerIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { getPlant, type Plant } from '@/catalog'
import { problemsFor } from '@/catalog/pests'
import type { Frost } from '@/lib/climate'
import { daysToHarvest } from '@/lib/grow'
import { useWiki, wikiInfo } from '@/lib/photos'
import { plantingWindows, season } from '@/lib/schedule'
import { useGarden } from '@/lib/store'
import { useClimate } from '@/lib/useClimate'

const sunWord = (p: Plant) => (p.dli[0] >= 20 ? 'Full sun' : p.dli[0] >= 10 ? 'Sun or part shade' : 'Bright shade')
const waterWord = (p: Plant) => (p.kc.mid >= 1.05 ? 'Thirsty' : p.kc.mid >= 0.85 ? 'Regular' : 'Light')
const WHAT = { 'sow-indoors': 'Sow indoors', sow: 'Sow outside', 'plant-out': 'Plant out', harvest: 'Harvest' } as const
const COLOR = { 'sow-indoors': '#B8F35A', sow: '#1FBF5B', 'plant-out': '#1A8CFF', harvest: '#D9822B' } as const

function Year({ p, frost }: { p: Plant; frost?: Frost }) {
  const now = new Date()
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const end = new Date(Date.UTC(now.getUTCFullYear() + 1, now.getUTCMonth(), 1))
  const span = end.getTime() - start.getTime()
  const wins = plantingWindows(p, frost, now)
  const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1)))
  const pct = (d: Date) => Math.max(0, Math.min(100, ((d.getTime() - start.getTime()) / span) * 100))
  const rows = (['sow-indoors', 'sow', 'plant-out', 'harvest'] as const).filter((w) => wins.some((x) => x.what === w))
  return (
    <div className="flex flex-col gap-1">
      <div className="ml-24 grid grid-cols-12 font-mono text-[9px] opacity-60">
        {months.map((m) => (
          <span key={m.toISOString()}>{m.toLocaleDateString(undefined, { month: 'narrow' })}</span>
        ))}
      </div>
      {rows.map((r) => (
        <div key={r} className="flex items-center gap-2">
          <span className="w-22 shrink-0 text-xs font-semibold">{WHAT[r]}</span>
          <div className="relative h-4 flex-1 rounded bg-ink/5">
            {wins
              .filter((w) => w.what === r)
              .map((w) => (
                <div key={w.from.toISOString()} className="absolute top-0 h-full rounded border border-ink/40" style={{ left: `${pct(w.from)}%`, width: `${Math.max(1.5, pct(w.to) - pct(w.from))}%`, background: COLOR[r] }} />
              ))}
            <div className="absolute top-[-3px] h-[22px] w-0.5 bg-bloom" style={{ left: '1%' }} title="Today" />
          </div>
        </div>
      ))}
    </div>
  )
}

function ProblemPhoto({ title }: { title: string }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => {
    let live = true
    wikiInfo({ id: `pest:${title}`, common: title, scientific: title } as Plant).then((i) => live && setSrc(i?.thumb))
    return () => {
      live = false
    }
  }, [title])
  return src ? (
    // biome-ignore lint/performance/noImgElement: remote CC images
    <img src={src} alt="" className="h-14 w-14 shrink-0 rounded-lg border-2 border-ink object-cover" />
  ) : (
    <div className="h-14 w-14 shrink-0 rounded-lg border-2 border-ink bg-ink/5" />
  )
}

export function PlantCard({ id, onClose }: { id: string; onClose: () => void }) {
  const p = getPlant(id)
  const info = useWiki(p)
  const frost = useClimate((s) => s.frost)
  const place = useGarden((s) => s.place)
  if (!p) return null
  const names = (ids: string[]) => ids.map((i) => getPlant(i)?.common ?? i).join(', ')
  const probs = problemsFor(p)
  const facts = [
    { Icon: TimerIcon, k: 'Ready in', v: p.category === 'tree' ? 'Years' : `${daysToHarvest(p)} days` },
    { Icon: RulerIcon, k: 'Spacing', v: `${p.spacingCm} cm · ${p.heightCm >= 200 ? `${(p.heightCm / 100).toFixed(1)} m` : `${p.heightCm} cm`} tall` },
    { Icon: SunIcon, k: 'Light', v: sunWord(p) },
    { Icon: DropIcon, k: 'Water', v: waterWord(p) },
    { Icon: ThermometerIcon, k: 'Likes', v: `${p.tempDayC[0]}–${p.tempDayC[1]}°C · frost kills at ${p.frostKillC}°C` },
    { Icon: PlantIcon, k: 'Soil', v: `pH ${p.ph[0]}–${p.ph[1]} · roots ${p.rootDepthCm} cm deep` },
  ]
  return (
    <div className="pointer-events-auto fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 md:items-center md:p-6" onClick={onClose}>
      <article className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border-2 border-ink bg-paper shadow-[var(--shadow-tile)] md:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="relative h-48 shrink-0 bg-leaf/20 md:h-56">
          {info?.image && (
            // biome-ignore lint/performance/noImgElement: remote CC images
            <img src={info.thumb?.replace(/\/\d+px-/, '/800px-') ?? info.image} alt={p.common} className="h-full w-full object-cover" />
          )}
          <button type="button" aria-label="Close" onClick={onClose} className="absolute top-3 right-3 rounded-full border-2 border-ink bg-paper p-1.5">
            <XIcon size={16} weight="bold" />
          </button>
        </div>
        <div className="flex flex-col gap-5 overflow-y-auto p-5">
          <header className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-display text-3xl font-extrabold leading-none">{p.common}</h2>
              <div className="mt-1 text-sm italic opacity-70">{p.scientific}</div>
            </div>
            <button
              type="button"
              onClick={() => {
                place({ kind: 'plant', id: p.id })
                onClose()
              }}
              className="rounded-full border-2 border-ink bg-ink px-4 py-2 font-display font-bold text-paper"
            >
              Plant this
            </button>
          </header>
          {info?.extract && <p className="text-sm leading-relaxed">{info.extract}</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {facts.map(({ Icon, k, v }) => (
              <div key={k} className="rounded-xl border-2 border-ink bg-white p-2">
                <div className="flex items-center gap-1 text-[11px] font-semibold uppercase opacity-60">
                  <Icon size={13} weight="bold" /> {k}
                </div>
                <div className="text-sm font-semibold">{v}</div>
              </div>
            ))}
          </div>
          <section className="flex flex-col gap-2">
            <h3 className="font-display text-lg font-bold">When, where you live</h3>
            <Year p={p} frost={frost} />
            <p className="text-xs opacity-70">
              {frost?.lastSpring
                ? `Last frost around ${new Date(`2001-${frost.lastSpring}`).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}, first frost around ${new Date(`2001-${frost.firstAutumn}`).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })} ${frost.estimated ? '(a rough guess from your latitude while local history loads)' : '(10 years of local weather)'} · zone ${frost.zone}.`
                : frost
                  ? `Frost is rare here (zone ${frost.zone}), so you can grow ${season(p) === 'cool' ? 'it in the cooler months' : 'it most of the year'}.`
                  : 'Loading your frost dates…'}
            </p>
          </section>
          {(p.companions.length > 0 || p.antagonists.length > 0) && (
            <section className="grid gap-2 sm:grid-cols-2">
              {p.companions.length > 0 && (
                <div className="rounded-xl border-2 border-ink bg-leaf/10 p-2 text-sm">
                  <div className="font-semibold">Good neighbours</div>
                  {names(p.companions)}
                </div>
              )}
              {p.antagonists.length > 0 && (
                <div className="rounded-xl border-2 border-ink bg-bloom/10 p-2 text-sm">
                  <div className="font-semibold">Keep apart from</div>
                  {names(p.antagonists)}
                </div>
              )}
            </section>
          )}
          {probs.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="font-display text-lg font-bold">Problems to watch for</h3>
              {probs.map((x) => (
                <details key={x.id} className="rounded-xl border-2 border-ink bg-white p-2">
                  <summary className="flex cursor-pointer items-center gap-3">
                    <ProblemPhoto title={x.wiki} />
                    <div>
                      <div className="font-semibold">{x.name}</div>
                      <div className="text-xs opacity-70">{x.see}</div>
                    </div>
                  </summary>
                  <dl className="mt-2 grid gap-1 text-sm">
                    <dt className="font-semibold">Fix it naturally</dt>
                    <dd>{x.organic}</dd>
                    {x.chemical && (
                      <>
                        <dt className="font-semibold">If that fails</dt>
                        <dd>{x.chemical}</dd>
                      </>
                    )}
                    <dt className="font-semibold">Prevent it</dt>
                    <dd>{x.prevent}</dd>
                  </dl>
                </details>
              ))}
            </section>
          )}
          <footer className="text-[11px] opacity-60">
            {p.estimate ? 'Some values are informed estimates. ' : ''}Growing data from FAO-56 and extension guides. Photo and summary from{' '}
            {info?.url ? (
              <a className="underline" href={info.url} target="_blank" rel="noreferrer">
                Wikipedia
              </a>
            ) : (
              'Wikipedia'
            )}{' '}
            (CC BY-SA).
          </footer>
        </div>
      </article>
    </div>
  )
}
