'use client'
import { BugIcon, DropIcon, PlantIcon, RulerIcon, SunIcon, ThermometerIcon, TimerIcon, XIcon } from '@phosphor-icons/react'
import { type ReactNode, useEffect, useState } from 'react'
import { getPlant, type Plant } from '@/catalog'
import { type Problem, problemsFor } from '@/catalog/pests'
import type { Frost } from '@/lib/climate'
import { daysToHarvest } from '@/lib/grow'
import { type CommonsImage, useCommonsImages, useWiki } from '@/lib/photos'
import { plantingWindows, season } from '@/lib/schedule'
import { useGarden } from '@/lib/store'
import { useClimate } from '@/lib/useClimate'

const sunWord = (p: Plant) => (p.dli[0] >= 20 ? 'Full sun' : p.dli[0] >= 10 ? 'Sun or part shade' : 'Bright shade')
const waterWord = (p: Plant) => (p.kc.mid >= 1.05 ? 'Thirsty' : p.kc.mid >= 0.85 ? 'Regular' : 'Light')
const WHAT = { 'sow-indoors': 'Sow indoors', sow: 'Sow outside', 'plant-out': 'Plant out', harvest: 'Harvest' } as const
const COLOR = { 'sow-indoors': '#B8F35A', sow: '#1FBF5B', 'plant-out': '#1A8CFF', harvest: '#D9822B' } as const

/** one picture, opened large inside the panel */
interface Shot {
  /** original first, then a smaller rendition: the viewer walks down the list */
  srcs: (string | undefined)[]
  alt: string
  credit?: string
  licence?: string
  page?: string
  /** drawn instead of the photo when nothing loads */
  fallback: ReactNode
}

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

/**
 * A photo that walks down a fallback chain and never shows a broken box. Wikipedia
 * thumbnails 404 when you rewrite their width (upscaling is refused), so the original
 * upload is tried first and every URL is used exactly as it came back. The drawn
 * placeholder sits underneath the image, so a slow or failed load shows that instead
 * of an empty hole.
 */
function Photo({ srcs, alt, className = '', fallback, eager = false }: { srcs: (string | undefined)[]; alt: string; className?: string; fallback: ReactNode; eager?: boolean }) {
  const list = srcs.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
  const key = list.join(' ')
  const [step, setStep] = useState(0)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    setStep(0)
    setLoaded(false)
  }, [key])
  const src = list[step]
  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
      <div className={`flex h-full w-full items-center justify-center transition-opacity duration-300 ${loaded ? 'opacity-0' : 'opacity-100'}`}>{fallback}</div>
      {src && (
        // biome-ignore lint/performance/noImgElement: remote CC images
        <img
          src={src}
          alt={alt}
          className={`absolute inset-0 ${className}`}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => {
            setLoaded(false)
            setStep((n) => n + 1)
          }}
        />
      )}
    </div>
  )
}

/** the drawn stand-in: the plant's own colour and glyph, so an empty photo still looks made */
function Fallback({ color, glyph, className = 'h-full w-full', compact = false }: { color: string; glyph: string; className?: string; compact?: boolean }) {
  const tint = `color-mix(in srgb, ${color} ${compact ? '22%' : '15%'}, var(--color-paper))`
  if (compact)
    return (
      <div className={`flex items-center justify-center ${className}`} style={{ background: tint }}>
        <PlantIcon size={22} weight="duotone" style={{ color }} />
      </div>
    )
  return (
    <div className={`relative flex items-center justify-center overflow-hidden ${className}`} style={{ background: tint }}>
      <span aria-hidden className="pointer-events-none absolute inset-0 flex select-none items-center justify-center text-center font-display text-[2.1rem] leading-none font-extrabold uppercase tracking-[0.18em] opacity-20 md:text-[2.6rem]" style={{ color }}>
        {glyph}
      </span>
      <span className="absolute bottom-2.5 left-2.5 flex h-11 w-11 items-center justify-center rounded-full border-2 border-ink/15 bg-paper/80">
        <PlantIcon size={22} weight="duotone" className="opacity-80" style={{ color }} />
      </span>
    </div>
  )
}

/** same idea for a pest or disease, which has no glyph of its own */
function PestFallback({ className = 'h-full w-full' }: { className?: string }) {
  return (
    <div className={`flex items-center justify-center bg-bloom/10 ${className}`}>
      <BugIcon size={22} weight="duotone" className="text-bloom opacity-40" />
    </div>
  )
}

function Credit({ credit, licence, page }: { credit?: string; licence?: string; page?: string }) {
  return (
    <span className="font-mono text-[10px] leading-snug opacity-70">
      {credit ? `Photo: ${credit}` : 'Wikimedia Commons'}
      {licence ? ` · ${licence}` : ''}
      {page && (
        <>
          {' · '}
          <a href={page} target="_blank" rel="noreferrer" className="underline decoration-dotted">
            file page
          </a>
        </>
      )}
    </span>
  )
}

function shotOf(c: CommonsImage, alt: string, fallback: ReactNode): Shot {
  return { srcs: [c.url, c.thumb], alt, credit: c.credit, licence: c.licence, page: c.page, fallback }
}

/** a bigger look at one photo, laid over the panel rather than over the garden */
function Lightbox({ shot, onClose }: { shot: Shot; onClose: () => void }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={shot.alt} onClick={onClose} className="absolute inset-0 z-30 flex flex-col gap-2 bg-ink p-3">
      <button type="button" aria-label="Close picture" onClick={onClose} className="absolute top-3 right-3 flex h-10 w-10 items-center justify-center rounded-full border-2 border-paper/70 bg-ink text-paper md:h-8 md:w-8">
        <XIcon size={14} weight="bold" />
      </button>
      <div className="relative min-h-0 flex-1" onClick={(e) => e.stopPropagation()}>
        <div className="absolute inset-2 flex items-center justify-center">
          <Photo
            srcs={shot.srcs}
            alt={shot.alt}
            className="h-full w-full object-contain"
            eager
            fallback={<div className="h-56 w-full max-w-sm overflow-hidden rounded-xl border-2 border-paper/25">{shot.fallback}</div>}
          />
        </div>
      </div>
      <div className="shrink-0 px-2 text-center text-paper/80">
        <Credit credit={shot.credit} licence={shot.licence} page={shot.page} />
      </div>
    </div>
  )
}

/** the strip of extra photos for a plant, from Wikimedia Commons */
function Gallery({ p, onOpen }: { p: Plant; onOpen: (s: Shot) => void }) {
  // "Tomato (indeterminate)" is a poor search; Commons knows the plain common name
  const query = p.common.replace(/\s*\([^)]*\)\s*$/, '')
  const photos = useCommonsImages(query, 8)
  const shots = (photos ?? []).slice(0, 8)
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-display text-lg font-bold">Photos</h3>
        <span className="font-mono text-[10px] opacity-50">Wikimedia Commons</span>
      </div>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {photos === undefined &&
          [0, 1, 2].map((i) => <div key={i} className="h-20 w-24 shrink-0 animate-pulse rounded-lg border-2 border-ink/25 bg-ink/5" />)}
        {shots.map((c) => (
          <button
            key={c.url}
            type="button"
            onClick={() => onOpen(shotOf(c, p.common, <Fallback color={p.color} glyph={p.glyph} compact />))}
            title={[c.credit, c.licence].filter(Boolean).join(' · ') || `Photo of ${p.common}`}
            className="h-20 w-24 shrink-0 overflow-hidden rounded-lg border-2 border-ink bg-white hover:border-leaf"
          >
            <Photo srcs={[c.thumb, c.url]} alt={p.common} className="h-full w-full object-cover" fallback={<Fallback color={p.color} glyph={p.glyph} compact />} eager />
          </button>
        ))}
        {photos?.length === 0 && (
          <div className="flex h-20 w-24 shrink-0 items-center justify-center rounded-lg border-2 border-ink/25 border-dashed">
            <Fallback color={p.color} glyph={p.glyph} compact />
          </div>
        )}
      </div>
      <p className="text-[11px] leading-snug opacity-60">
        {shots.length
          ? 'Tap a photo for the photographer and licence.'
          : photos === undefined
            ? 'Looking for more photos…'
            : 'No extra photos came back this time. The picture above and the growing data still tell the story.'}
      </p>
    </section>
  )
}

/** three photos of one pest or disease, in the open problem */
function ProblemShots({ problem, onOpen }: { problem: Problem; onOpen: (s: Shot) => void }) {
  const photos = useCommonsImages(problem.wiki, 3)
  const shots = (photos ?? []).slice(0, 3)
  if (photos?.length === 0) return null
  return (
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
      {photos === undefined
        ? [0, 1, 2].map((i) => <div key={i} className="h-16 w-16 shrink-0 animate-pulse rounded-lg border-2 border-ink/25 bg-ink/5" />)
        : shots.map((c) => (
            <button
              key={c.url}
              type="button"
              onClick={() => onOpen(shotOf(c, problem.name, <PestFallback />))}
              title={[c.credit, c.licence].filter(Boolean).join(' · ') || problem.name}
              className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 border-ink bg-white hover:border-leaf"
            >
              <Photo srcs={[c.thumb, c.url]} alt={problem.name} className="h-full w-full object-cover" fallback={<PestFallback />} />
            </button>
          ))}
    </div>
  )
}

/** the photo on the collapsed problem row; the rest are inside */
function ProblemThumb({ problem }: { problem: Problem }) {
  const photos = useCommonsImages(problem.wiki, 3)
  const first = photos?.[0]
  return <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 border-ink bg-ink/5">{first ? <Photo srcs={[first.thumb, first.url]} alt={problem.name} className="h-full w-full object-cover" fallback={<PestFallback />} /> : <PestFallback />}</div>
}

export function PlantCard({ id, onClose }: { id: string; onClose: () => void }) {
  const p = getPlant(id)
  const info = useWiki(p)
  const frost = useClimate((s) => s.frost)
  const place = useGarden((s) => s.place)
  const [shot, setShot] = useState<Shot>()
  // the lightbox owns Esc while it is open; otherwise the garden's keymap closes the panel
  useEffect(() => {
    if (!shot) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      setShot(undefined)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [shot])
  if (!p) return null
  const names = (ids: string[]) => ids.map((i) => getPlant(i)?.common ?? i).join(', ')
  const probs = problemsFor(p)
  const hero: Shot = {
    srcs: [info?.image, info?.thumb],
    alt: p.common,
    credit: 'Wikipedia',
    licence: 'CC BY-SA',
    page: info?.url,
    fallback: <Fallback color={p.color} glyph={p.glyph} />,
  }
  const facts = [
    { Icon: TimerIcon, k: 'Ready in', v: p.category === 'tree' ? 'Years' : `${daysToHarvest(p)} days` },
    { Icon: RulerIcon, k: 'Spacing', v: `${p.spacingCm} cm · ${p.heightCm >= 200 ? `${(p.heightCm / 100).toFixed(1)} m` : `${p.heightCm} cm`} tall` },
    { Icon: SunIcon, k: 'Light', v: sunWord(p) },
    { Icon: DropIcon, k: 'Water', v: waterWord(p) },
    { Icon: ThermometerIcon, k: 'Likes', v: `${p.tempDayC[0]}–${p.tempDayC[1]}°C · frost kills at ${p.frostKillC}°C` },
    { Icon: PlantIcon, k: 'Soil', v: `pH ${p.ph[0]}–${p.ph[1]} · roots ${p.rootDepthCm} cm deep` },
  ]
  const canZoom = !!hero.srcs[0]
  return (
    <div className="pointer-events-none fixed inset-0 z-40">
      {/* on a phone the sheet needs a scrim to tap away; on a desk the garden stays visible and usable */}
      <div className="pointer-events-auto absolute inset-0 bg-ink/30 md:hidden" onClick={onClose} />
      <article
        role="dialog"
        aria-label={`${p.common} grow guide`}
        className="pointer-events-auto absolute inset-x-0 bottom-[4.1rem] flex max-h-[78dvh] flex-col overflow-hidden rounded-t-2xl border-2 border-ink bg-paper shadow-[var(--shadow-tile)] md:top-20 md:right-3 md:bottom-3 md:left-auto md:max-h-none md:w-[26rem] md:rounded-2xl"
      >
        <div className="relative h-40 shrink-0 border-b-2 border-ink bg-leaf/15 md:h-44">
          {canZoom ? (
            <button type="button" onClick={() => setShot(hero)} aria-label={`Enlarge the photo of ${p.common}`} className="block h-full w-full cursor-zoom-in">
              <Photo srcs={hero.srcs} alt={p.common} className="h-full w-full object-cover" fallback={hero.fallback} eager />
            </button>
          ) : (
            <Photo srcs={hero.srcs} alt={p.common} className="h-full w-full object-cover" fallback={hero.fallback} eager />
          )}
          <button type="button" aria-label="Close" onClick={onClose} className="absolute top-2 right-2 flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-paper md:h-7 md:w-7">
            <XIcon size={13} weight="bold" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3.5">
          <header className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-display text-2xl font-extrabold leading-none">{p.common}</h2>
              <div className="mt-1 text-sm italic opacity-70">{p.scientific}</div>
            </div>
            <button
              type="button"
              onClick={() => {
                place({ kind: 'plant', id: p.id })
                onClose()
              }}
              className="rounded-full border-2 border-ink bg-ink px-4 py-2 font-display font-bold text-paper shadow-[var(--shadow-tile)]"
            >
              Plant this
            </button>
          </header>

          {info?.extract && <p className="text-sm leading-relaxed">{info.extract}</p>}

          <Gallery p={p} onOpen={setShot} />

          <div className="grid grid-cols-2 gap-2">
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
                    <ProblemThumb problem={x} />
                    <div>
                      <div className="font-semibold">{x.name}</div>
                      <div className="text-xs opacity-70">{x.see}</div>
                    </div>
                  </summary>
                  <div className="mt-2 flex flex-col gap-2">
                    <ProblemShots problem={x} onOpen={setShot} />
                    <dl className="grid gap-1 text-sm">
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
                  </div>
                </details>
              ))}
            </section>
          )}

          <footer className="text-[11px] leading-snug opacity-60">
            {p.estimate ? 'Some values are informed estimates. ' : ''}Growing data from FAO-56 and extension guides. Photos from Wikimedia Commons, summary from{' '}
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

        {shot && <Lightbox shot={shot} onClose={() => setShot(undefined)} />}
      </article>
    </div>
  )
}
