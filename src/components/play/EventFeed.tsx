'use client'
import { CaretDownIcon, CaretUpIcon, CheckCircleIcon, InfoIcon, WarningCircleIcon, WarningIcon } from '@phosphor-icons/react'
import { useMemo, useRef, useState } from 'react'
import type { SimEvent } from '@/engine/types'
import { usePlay } from '@/lib/play'
import { useSim } from '@/lib/sim'
import { useGarden } from '@/lib/store'

const TONE = {
  info: { Icon: InfoIcon, dot: 'text-ink/60', row: 'hover:bg-ink/5' },
  good: { Icon: CheckCircleIcon, dot: 'text-leaf', row: 'bg-leaf/10 hover:bg-leaf/20' },
  warn: { Icon: WarningIcon, dot: 'text-copper', row: 'bg-sun/20 hover:bg-sun/35' },
  bad: { Icon: WarningCircleIcon, dot: 'text-bloom', row: 'bg-bloom/15 hover:bg-bloom/25' },
} as const

function pick(e: SimEvent) {
  const g = useGarden.getState().garden
  if (!e.item || !g?.items.some((i) => i.id === e.item)) return
  useGarden.getState().select(e.item)
  usePlay.getState().flyTo(e.item)
}

function Row({ e }: { e: SimEvent }) {
  const t = TONE[e.tone] ?? TONE.info
  const clickable = !!e.item
  return (
    <li>
      <button type="button" disabled={!clickable} onClick={() => pick(e)} data-tone={e.tone} className={`flex w-full items-start gap-1.5 rounded-lg px-1.5 py-1 text-left text-[13px] leading-snug ${t.row} ${clickable ? 'cursor-pointer' : 'cursor-default'}`}>
        <t.Icon size={15} weight="fill" className={`mt-0.5 shrink-0 ${t.dot}`} />
        <span className="shrink-0 font-mono text-[11px] tabular-nums opacity-60">
          {e.day > 0 ? `D${e.day + 1} ` : ''}
          {e.clock}
        </span>
        <span className="min-w-0 flex-1">{e.text}</span>
      </button>
    </li>
  )
}

export function EventFeed() {
  const log = useSim((s) => s.log)
  const warnings = usePlay((s) => s.snap?.warnings)
  const open = usePlay((s) => s.feedOpen)
  const setOpen = usePlay((s) => s.setFeed)
  const latest = log[log.length - 1]
  // while a finger or mouse is over the list it stops shifting, so the row you are aiming at stays put
  const [held, setHeld] = useState<SimEvent[] | undefined>()
  const release = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const hold = () => {
    clearTimeout(release.current)
    setHeld((h) => h ?? log)
  }
  const letGo = (after = 0) => {
    clearTimeout(release.current)
    release.current = setTimeout(() => setHeld(undefined), after)
  }
  const shown = held ?? log
  const rows = useMemo(() => [...shown].reverse().slice(0, 80), [shown])
  const nWarn = warnings?.length ?? 0
  return (
    <section data-testid="event-feed" aria-label="What is happening" className="pointer-events-auto w-[min(30rem,96vw)] overflow-hidden rounded-2xl border-2 border-ink bg-paper shadow-[var(--shadow-tile)]">
      {/* the log itself is a list of buttons; screen readers get the newest line announced */}
      <div aria-live="polite" className="sr-only">
        {latest ? `${latest.clock} ${latest.text}` : ''}
      </div>
      <div role="status" className="sr-only">
        {nWarn > 0 ? `${nWarn} thing${nWarn === 1 ? '' : 's'} need attention` : ''}
      </div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="event-feed-toggle" className="flex min-h-10 w-full items-center gap-2 px-2.5 py-1 text-left text-xs sm:min-h-0">
        <span className="font-display text-sm font-extrabold">What’s happening</span>
        {nWarn > 0 && <span className="rounded-full bg-sun px-1.5 text-[11px] font-bold">{nWarn} to fix</span>}
        {!open && latest && <span className="min-w-0 flex-1 truncate opacity-80">{latest.text}</span>}
        {open && <span className="flex-1" />}
        <span className="shrink-0 rounded-full bg-ink px-1.5 font-mono text-[10px] text-paper">{log.length}</span>
        {open ? <CaretDownIcon size={14} weight="bold" /> : <CaretUpIcon size={14} weight="bold" />}
      </button>
      {open && (
        <div onPointerEnter={hold} onPointerMove={hold} onPointerLeave={(e) => e.pointerType === 'mouse' && letGo(0)} onPointerUp={(e) => e.pointerType !== 'mouse' && letGo(2500)} className="max-h-[32dvh] overflow-y-auto border-t-2 border-ink px-1.5 py-1.5 md:max-h-[40dvh]">
          {nWarn > 0 && (
            <ul className="mb-1.5 flex flex-col gap-0.5">
              {warnings?.map((w) => (
                <li key={w} className="flex items-start gap-1.5 rounded-lg bg-sun/30 px-1.5 py-1 text-[13px] leading-snug">
                  <WarningIcon size={15} weight="fill" className="mt-0.5 shrink-0 text-copper" />
                  {w}
                </li>
              ))}
            </ul>
          )}
          {rows.length === 0 ? (
            <p className="px-1.5 py-2 text-sm opacity-70">Nothing yet. Press play and watch.</p>
          ) : (
            <ul className="flex flex-col gap-0.5" data-testid="event-list">
              {rows.map((e) => (
                <Row key={e.seq} e={e} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
