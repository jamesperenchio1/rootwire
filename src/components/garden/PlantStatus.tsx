'use client'
/**
 * A plant at a glance: stage, health, water, nutrients, light, air, support, where it grows. The numbers are the
 * simulation's while it plays; before that it shows what the setup will give it (the container, the medium, the
 * support) and says the live readings appear on play. Each row is plain words with a bar where a bar helps.
 */
import { getMedium } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { sizeOf, toLocal, worldPos } from '@/lib/layout'
import { usePlay } from '@/lib/play'
import { useGarden } from '@/lib/store'
import { needsSupport, supportProblem } from '@/lib/support'
import type { Item } from '@/model/garden'

function Bar({ frac, tone }: { frac: number; tone: 'ok' | 'warn' | 'bad' }) {
  const c = tone === 'ok' ? 'bg-leaf' : tone === 'warn' ? 'bg-sun' : 'bg-bloom'
  return (
    <span className="block h-2 w-full overflow-hidden rounded-full border border-ink/40 bg-paper">
      <span className={`block h-full ${c}`} style={{ width: `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%` }} />
    </span>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_1fr] items-center gap-2 text-xs">
      <span className="font-semibold">{label}</span>
      <span className="min-w-0">{children}</span>
    </div>
  )
}

export function PlantStatus({ it }: { it: Item }) {
  const g = useGarden((s) => s.garden)
  const hostId = it.parent
  const own = usePlay((s) => s.snap?.items[it.id])
  const host = usePlay((s) => (hostId ? s.snap?.items[hostId] : undefined))
  const weatherT = usePlay((s) => s.snap?.weather.tempC)
  // the tent or greenhouse it stands in, if any
  const room = (() => {
    if (!g) return undefined
    const w = worldPos(g, it)
    return g.items.find((s) => {
      if (s.thing !== 'tent' && s.thing !== 'greenhouse') return false
      const l = toLocal(g, s, w.x, w.z)
      const sz = sizeOf(s)
      return Math.abs(l.x) <= sz.w / 2 && Math.abs(l.z) <= sz.d / 2
    })
  })()
  const roomState = usePlay((s) => (room ? s.snap?.items[room.id] : undefined))
  if (!g) return null
  const container = hostId ? g.items.find((i) => i.id === hostId) : undefined
  const ct = container ? getThing(container.thing) : undefined
  const hydro = ct?.group === 'hydro'
  const medium = typeof container?.params?.medium === 'string' ? getMedium(container.params.medium)?.name : hydro ? undefined : 'soil'
  const live = !!own
  const airT = roomState?.tempC ?? weatherT
  const wilt = own?.wilt ?? 0
  const water = host?.moisture !== undefined ? host.moisture / 100 : host?.level
  const sup = needsSupport(it.plantId) ? supportProblem(g, it) : undefined
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border-2 border-ink bg-white p-2" data-testid="plant-status">
      <span className="text-sm font-semibold">How it’s doing</span>
      <Row label="Grows in">
        {container ? `${container.label ?? ct?.name ?? getSmart(container.thing)?.name ?? 'container'}${medium ? ` · ${medium}` : ''}` : 'Open ground'}
      </Row>
      {live ? (
        <>
          <Row label="Stage">{own?.stage ?? '—'}</Row>
          <Row label="Health">
            <Bar frac={own?.health ?? 1} tone={(own?.health ?? 1) > 0.7 ? 'ok' : (own?.health ?? 1) > 0.4 ? 'warn' : 'bad'} />
          </Row>
          <Row label="Water">
            {water !== undefined ? <Bar frac={water} tone={wilt > 0.5 ? 'bad' : wilt > 0.15 ? 'warn' : 'ok'} /> : <span className="opacity-60">—</span>}
          </Row>
          <Row label="Nutrients">{host?.ec !== undefined ? `EC ${host.ec.toFixed(1)}${host.ph !== undefined ? ` · pH ${host.ph.toFixed(1)}` : ''}` : <span className="opacity-60">from the soil</span>}</Row>
          <Row label="Light">{host?.ppfd !== undefined ? `${Math.round(host.ppfd)} µmol/m²/s` : <span className="opacity-60">sunlight</span>}</Row>
          <Row label="Air">{airT !== undefined ? `${Math.round(airT)}°C${room ? ` inside the ${room.thing}` : ' outside'}` : '—'}</Row>
          {own?.problem && <p className="rounded-lg border-2 border-ink bg-sun/30 px-2 py-1 text-[11px] font-semibold">{own.problem}</p>}
        </>
      ) : (
        <p className="text-[11px] opacity-60">Press play to see its health, water, nutrients, light and air here.</p>
      )}
      {needsSupport(it.plantId) && <Row label="Support">{sup ?? 'Tied and held up'}</Row>}
    </div>
  )
}
