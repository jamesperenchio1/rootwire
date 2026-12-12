'use client'
import { KeyboardIcon, MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { type Group, pretty, SHORTCUTS } from '@/lib/input/keymap'
import { useUi } from '@/lib/input/ui'

const ORDER: Group[] = ['Select & edit', 'Move & turn', 'Copy & paste', 'Camera', 'Play', 'Panels', 'Mouse & touch', 'Wiring bench']

export function Kbd({ children }: { children: string }) {
  return <kbd className="rounded-md border-2 border-ink bg-white px-1.5 py-0.5 font-mono text-[11px] leading-none font-bold shadow-[0_2px_0_var(--color-ink)]">{children}</kbd>
}

export function ShortcutsSheet() {
  const open = useUi((s) => s.help)
  const setHelp = useUi((s) => s.setHelp)
  const [q, setQ] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (open) {
      setQ('')
      setTimeout(() => input.current?.focus(), 30)
    }
  }, [open])
  const groups = useMemo(() => {
    const s = q.trim().toLowerCase()
    return ORDER.map((g) => ({
      g,
      rows: SHORTCUTS.filter((x) => x.group === g && (!s || x.label.toLowerCase().includes(s) || x.keys.some((k) => pretty(k).toLowerCase().includes(s)) || g.toLowerCase().includes(s))),
    })).filter((x) => x.rows.length)
  }, [q])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/40 p-0 md:items-center md:p-6" onPointerDown={(e) => e.target === e.currentTarget && setHelp(false)} data-testid="shortcuts-sheet">
      <div role="dialog" aria-label="Keyboard shortcuts" className="flex max-h-[92dvh] w-full max-w-4xl flex-col gap-3 rounded-t-3xl border-2 border-ink bg-paper p-4 shadow-[var(--shadow-tile)] md:rounded-3xl">
        <div className="flex items-center gap-3">
          <KeyboardIcon size={26} weight="duotone" />
          <h2 className="font-display text-2xl font-extrabold">Keyboard shortcuts</h2>
          <div className="ml-auto flex min-w-0 flex-1 items-center gap-2 rounded-full border-2 border-ink bg-white px-3 py-1.5 md:max-w-xs">
            <MagnifyingGlassIcon size={16} />
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a shortcut" className="w-full bg-transparent text-sm outline-none" />
          </div>
          <button type="button" aria-label="Close" onClick={() => setHelp(false)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-white md:h-8 md:w-8">
            <XIcon size={16} weight="bold" />
          </button>
        </div>
        <div className="grid min-h-0 gap-x-8 gap-y-4 overflow-y-auto pb-2 md:grid-cols-2">
          {groups.length === 0 && <p className="col-span-2 py-8 text-center opacity-60">Nothing matches “{q}”.</p>}
          {groups.map(({ g, rows }) => (
            <section key={g}>
              <h3 className="mb-1.5 text-xs font-extrabold tracking-wider uppercase opacity-60">{g}</h3>
              <ul className="flex flex-col gap-1.5">
                {rows.map((r) => (
                  <li key={r.id} className="flex items-center gap-2 text-sm">
                    <span className="flex flex-1 flex-wrap items-center gap-1">
                      {r.keys.map((k, i) => (
                        <span key={k} className="flex items-center gap-1">
                          {i > 0 && <span className="text-xs opacity-50">or</span>}
                          <Kbd>{pretty(k)}</Kbd>
                        </span>
                      ))}
                    </span>
                    <span className="w-1/2 text-right font-medium md:w-3/5 md:text-left">{r.label}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <p className="text-xs opacity-60">Press <b>?</b> any time to see this. Inside the puzzle-block editor, Blockly keeps its own keys.</p>
      </div>
    </div>
  )
}
