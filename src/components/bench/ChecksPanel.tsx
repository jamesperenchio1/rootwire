'use client'
import { CaretDownIcon, CaretUpIcon, CheckCircleIcon, WarningCircleIcon, WarningIcon } from '@phosphor-icons/react'
import type { Check } from '@/lib/wiring/checks'

interface Props {
  checks: Check[]
  notes: string[]
  problems: string[]
  open: boolean
  onToggle: () => void
  onFix: (c: Check) => void
  onFocus: (c?: Check) => void
  focus?: string
  hasParts: boolean
}

export function ChecksPanel({ checks, notes, problems, open, onToggle, onFix, onFocus, focus, hasParts }: Props) {
  const bad = checks.filter((c) => c.level === 'problem').length
  const soft = checks.length - bad + problems.length
  const clean = checks.length === 0 && problems.length === 0 && hasParts
  const summary = clean ? 'All good' : `${bad ? `${bad} to fix` : ''}${bad && soft ? ' · ' : ''}${soft ? `${soft} heads-up` : ''}`
  return (
    <section
      aria-label="Checks"
      className={`pointer-events-auto absolute right-0 bottom-0 left-0 z-20 flex max-h-[62%] flex-col rounded-t-3xl border-2 border-b-0 border-ink bg-paper shadow-[var(--shadow-tile)] md:top-[68px] md:right-3 md:bottom-3 md:left-auto md:max-h-none md:w-[360px] md:rounded-3xl md:border-b-2 ${open ? '' : 'md:bottom-auto'}`}
    >
      <button type="button" onClick={onToggle} className="flex items-center gap-2 px-4 py-3 text-left">
        {clean ? <CheckCircleIcon size={26} weight="fill" className="text-leaf" /> : bad ? <WarningCircleIcon size={26} weight="fill" className="text-bloom" /> : <WarningIcon size={26} weight="fill" className="text-sun" />}
        <div className="min-w-0 flex-1">
          <div className="font-display text-lg leading-tight font-extrabold">{clean ? 'All good' : 'Checks'}</div>
          <div className="text-xs opacity-70">{clean ? 'Everything is wired safely.' : hasParts ? summary : 'Add some parts to check.'}</div>
        </div>
        {open ? <CaretDownIcon size={20} weight="bold" /> : <CaretUpIcon size={20} weight="bold" />}
      </button>
      {open && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pb-3">
          {clean && <p className="rounded-xl border-2 border-ink bg-sprout/40 p-3 text-sm">Every part has power, ground and a wire to the board, and nothing is wired the wrong way. Press play when you are ready.</p>}
          {checks.map((c) => (
            <div
              key={c.id}
              onPointerEnter={() => onFocus(c)}
              onPointerLeave={() => onFocus(undefined)}
              className={`flex flex-col gap-2 rounded-xl border-2 border-ink p-2.5 text-sm ${focus === c.id ? 'bg-sun/30' : 'bg-white'}`}
            >
              <div className="flex gap-2">
                {c.level === 'problem' ? <WarningCircleIcon size={20} weight="fill" className="mt-0.5 shrink-0 text-bloom" /> : <WarningIcon size={20} weight="fill" className="mt-0.5 shrink-0 text-sun" />}
                <span className="leading-snug">{c.title}</span>
              </div>
              {c.fix && (
                <button type="button" onClick={() => onFix(c)} className="self-start rounded-full border-2 border-ink bg-leaf px-3 py-1 text-sm font-bold text-paper shadow-[var(--shadow-tile)] active:translate-y-px">
                  {c.fix.label}
                </button>
              )}
            </div>
          ))}
          {problems.map((p) => (
            <div key={p} className="flex gap-2 rounded-xl border-2 border-ink bg-white p-2.5 text-sm">
              <WarningIcon size={20} weight="fill" className="mt-0.5 shrink-0 text-sun" />
              <span className="leading-snug">{p}</span>
            </div>
          ))}
          {notes.length > 0 && (
            <div className="rounded-xl border-2 border-dashed border-ink/40 p-2.5 text-xs opacity-80">
              <b>Auto-wire added:</b>
              <ul className="mt-1 list-disc pl-4">
                {notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
