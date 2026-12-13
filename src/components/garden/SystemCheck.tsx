'use client'
/**
 * "Does my garden work?" in plain words. One button in the top bar with a count; opens a list of what is
 * wrong (red), what to look at (amber) and what is fine (green). Tapping a line selects the parts it is about.
 * All the thinking is in `lib/validate.ts`; this only shows it.
 */
import { CheckCircleIcon, ShieldCheckIcon, WarningCircleIcon, WarningIcon, XIcon } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { useGarden } from '@/lib/store'
import { type Finding, validateGarden } from '@/lib/validate'

const ICON = { problem: WarningCircleIcon, warning: WarningIcon, ok: CheckCircleIcon } as const
const TONE = { problem: 'text-red-600', warning: 'text-amber-600', ok: 'text-green-700' } as const

export function SystemCheck() {
  const garden = useGarden((s) => s.garden)
  const select = useGarden((s) => s.select)
  const [open, setOpen] = useState(false)
  // only computed while the panel is open or for the badge; both are cheap and memoised on the garden
  const findings: Finding[] = useMemo(() => (garden ? validateGarden(garden) : []), [garden])
  if (!garden) return null
  const bad = findings.filter((f) => f.level !== 'ok').length
  const worst = findings.some((f) => f.level === 'problem') ? 'problem' : bad ? 'warning' : 'ok'
  return (
    <div className="relative">
      <button
        type="button"
        data-testid="system-check"
        aria-label={bad ? `System check: ${bad} things to look at` : 'System check: all good'}
        title="Does my garden work?"
        onClick={() => setOpen((o) => !o)}
        className="relative flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-white sm:h-auto sm:w-auto sm:p-1.5"
      >
        <ShieldCheckIcon size={18} className={TONE[worst]} />
        {bad > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-4 rounded-full border-2 border-ink bg-amber-300 px-1 text-center text-[10px] leading-3.5 font-bold">{bad}</span>}
      </button>
      {open && (
        <div data-testid="system-check-panel" className="absolute right-0 z-40 mt-2 flex max-h-[60vh] w-[min(22rem,calc(100vw-1.5rem))] flex-col gap-1.5 overflow-y-auto rounded-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)]">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-extrabold">Does my garden work?</h2>
            <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-ink">
              <XIcon size={13} weight="bold" />
            </button>
          </div>
          {findings.length === 0 && <p className="text-sm opacity-70">Nothing to check yet. Add some beds, a pump or a light and I’ll tell you if it hangs together.</p>}
          {findings.map((f) => {
            const Icon = ICON[f.level]
            return (
              <button key={f.id} type="button" onClick={() => f.items[0] && select(f.items[0])} className="flex items-start gap-2 rounded-xl border-2 border-ink bg-white p-2 text-left text-xs leading-snug">
                <Icon size={16} weight="fill" className={`mt-px shrink-0 ${TONE[f.level]}`} />
                <span>{f.title}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
