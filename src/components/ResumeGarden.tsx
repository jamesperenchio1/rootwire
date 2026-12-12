'use client'

import { PlantIcon } from '@phosphor-icons/react'
import Link from 'next/link'
import { useEffect } from 'react'
import { useGarden } from '@/lib/store'

/** the saved garden, if there is one: a way back in from the landing page */
export function ResumeGarden() {
  const garden = useGarden((s) => s.garden)
  const loaded = useGarden((s) => s.loaded)
  const load = useGarden((s) => s.load)
  useEffect(() => {
    void load()
  }, [load])
  // nothing on the server, and nothing until the store has read local storage
  if (!loaded || !garden) return null
  const plants = garden.items.filter((i) => i.thing === 'plant').length
  const things = garden.items.filter((i) => !i.parent && i.thing !== 'plant').length
  const day = new Date(garden.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return (
    <Link
      href="/garden"
      className="group flex items-center gap-3 rounded-[var(--radius-tile)] border-2 border-[var(--edge)] bg-[var(--color-paper)] p-3 shadow-[var(--shadow-tile)] transition-transform hover:-translate-y-0.5"
    >
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[var(--color-leaf)] text-[var(--color-paper)]">
        <PlantIcon size={26} weight="duotone" />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block font-mono text-[10px] font-bold tracking-widest uppercase opacity-60">
          Pick up where you left off
        </span>
        <span className="block truncate font-display text-xl font-extrabold">{garden.name}</span>
        <span className="block font-mono text-xs opacity-70">
          {garden.kind} · {plants} {plants === 1 ? 'plant' : 'plants'} · {things} {things === 1 ? 'thing' : 'things'} · {day}
        </span>
      </span>
      <span className="pr-1 font-display text-lg font-bold opacity-40 transition-opacity group-hover:opacity-100">→</span>
    </Link>
  )
}
