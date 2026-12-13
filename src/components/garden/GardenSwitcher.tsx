'use client'
/** Switch between gardens, and create, rename, duplicate and delete them. Each one is its own document. */
import { CopyIcon, PencilSimpleIcon, PlusIcon, SquaresFourIcon, TrashIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import { type GardenInfo, createGame, createGarden, deleteGarden, duplicateGarden, listGardens, renameGarden, switchGarden } from '@/lib/library'
import { useGarden } from '@/lib/store'
import { KIND_INFO, type GardenKind } from '@/model/garden'

export function GardenSwitcher() {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<GardenInfo[]>([])
  const [editing, setEditing] = useState<string>()
  const [name, setName] = useState('')
  const current = useGarden((s) => s.garden?.id)
  const currentName = useGarden((s) => s.garden?.name)
  const refresh = useCallback(() => void listGardens().then(setList), [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh when the open garden or its name changes
  useEffect(() => {
    if (open) refresh()
  }, [open, current, currentName, refresh])
  const run = (p: Promise<unknown>) => void p.then(refresh, (e) => console.error('garden library:', e))
  return (
    <div className="relative">
      <button type="button" data-testid="open-gardens" aria-label="My gardens" title="My gardens" onClick={() => setOpen((o) => !o)} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-white sm:h-auto sm:w-auto sm:p-1.5">
        <SquaresFourIcon size={18} />
      </button>
      {open && (
        <div data-testid="gardens-panel" className="absolute right-0 z-40 mt-2 flex max-h-[60vh] w-[min(22rem,calc(100vw-1.5rem))] flex-col gap-1.5 overflow-y-auto rounded-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)]">
          <h2 className="font-display text-base font-extrabold">My gardens</h2>
          {list.map((g) => (
            <div key={g.id} data-testid={`garden-row-${g.id}`} className={`flex items-center gap-1.5 rounded-xl border-2 border-ink p-1.5 ${g.active ? 'bg-sprout/50' : 'bg-white'}`}>
              {editing === g.id ? (
                <form
                  className="flex min-w-0 flex-1 gap-1"
                  onSubmit={(e) => {
                    e.preventDefault()
                    setEditing(undefined)
                    run(renameGarden(g.id, name))
                  }}
                >
                  <input data-keys="own" data-testid="garden-rename-input" autoFocus value={name} onChange={(e) => setName(e.target.value)} className="h-8 min-w-0 flex-1 rounded-lg border-2 border-ink px-2 text-sm" />
                </form>
              ) : (
                <button type="button" onClick={() => !g.active && run(switchGarden(g.id))} className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-sm font-bold">{g.name}</span>
                  <span className="block font-mono text-[10px] opacity-60">
                    {KIND_INFO[g.kind].label} · {g.items} things{g.active ? ' · open now' : ''}
                  </span>
                </button>
              )}
              <button type="button" aria-label={`Rename ${g.name}`} onClick={() => (setName(g.name), setEditing(g.id))} className="rounded-full p-1.5 hover:bg-ink/10">
                <PencilSimpleIcon size={14} />
              </button>
              <button type="button" aria-label={`Duplicate ${g.name}`} onClick={() => run(duplicateGarden(g.id))} className="rounded-full p-1.5 hover:bg-ink/10">
                <CopyIcon size={14} />
              </button>
              <button type="button" aria-label={`Delete ${g.name}`} disabled={list.length < 2} onClick={() => window.confirm(`Delete “${g.name}” for good?`) && run(deleteGarden(g.id))} className="rounded-full p-1.5 hover:bg-ink/10 disabled:opacity-30">
                <TrashIcon size={14} />
              </button>
            </div>
          ))}
          <div className="mt-1 flex flex-wrap gap-1">
            <button type="button" data-testid="new-game" onClick={() => run(createGame())} className="flex items-center gap-1 rounded-full border-2 border-ink bg-sun px-2 py-0.5 text-[11px] font-bold">
              <PlusIcon size={11} weight="bold" /> New game
            </button>
            {(Object.keys(KIND_INFO) as GardenKind[]).map((k) => (
              <button key={k} type="button" data-testid={`new-garden-${k}`} onClick={() => run(createGarden(k))} className="flex items-center gap-1 rounded-full border-2 border-ink bg-white px-2 py-0.5 text-[11px] font-semibold">
                <PlusIcon size={11} weight="bold" /> {KIND_INFO[k].label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
