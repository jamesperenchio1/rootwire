'use client'
/** Quick-start setups: tap one and a complete, wired, planted starting point appears (one undo step). */
import { LightningIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { QUICKSTARTS } from '@/lib/quickstart'
import { useGarden } from '@/lib/store'

export function QuickStartCard() {
  const [open, setOpen] = useState(false)
  const run = (id: string) => {
    const s = useGarden.getState()
    if (!s.garden) return
    const q = QUICKSTARTS.find((x) => x.id === id)
    if (!q) return
    let r: ReturnType<typeof q.build> | undefined
    s.edit((d) => {
      r = q.build(d)
    })
    s.say(r?.say ?? 'Nothing happened.', !r?.ok)
    if (r?.ok) setOpen(false)
  }
  return (
    <div className="col-span-2 flex flex-col gap-1.5">
      <button type="button" data-testid="quickstart-toggle" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 rounded-xl border-2 border-ink bg-sun/40 px-2.5 py-2 text-left shadow-[var(--shadow-tile)]">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-sun">
          <LightningIcon size={18} weight="fill" />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="font-display block text-sm font-extrabold">Quick start</span>
          <span className="block text-[11px] opacity-70">A whole setup in one tap, then change anything.</span>
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-1">
          {QUICKSTARTS.map((q) => (
            <button key={q.id} type="button" data-testid={`quickstart-${q.id}`} onClick={() => run(q.id)} className="rounded-xl border-2 border-ink bg-white px-2.5 py-1.5 text-left active:bg-sprout/50">
              <span className="block text-sm font-bold">{q.name}</span>
              <span className="block text-[11px] opacity-70">{q.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
