import { CircuitryIcon, DropIcon, PlantIcon, PlayIcon } from '@phosphor-icons/react/dist/ssr'
import Link from 'next/link'
import type { ComponentType } from 'react'
import { Logo } from '@/components/logo'
import { ResumeGarden } from '@/components/ResumeGarden'

type Tile = {
  title: string
  hint: string
  color: string
  href: string
  Icon: ComponentType<{ size?: number; weight?: 'duotone' }>
}

const tiles: Tile[] = [
  { title: 'Plan', hint: 'Beds · Plants · 3D', color: 'var(--color-leaf)', href: '/garden', Icon: PlantIcon },
  { title: 'Water', hint: 'Schedule · Pipes', color: 'var(--color-water)', href: '/garden?tab=water', Icon: DropIcon },
  { title: 'Wire', hint: 'Arduino · ESP32 · Pi', color: 'var(--color-sun)', href: '/garden?tab=smart', Icon: CircuitryIcon },
  { title: 'Play', hint: 'Watch it grow', color: 'var(--color-copper)', href: '/garden?play=1', Icon: PlayIcon },
]

export default function Home() {
  return (
    <main className="paper-grid min-h-dvh">
      <div className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-10 px-5 py-8">
        <header className="flex items-center gap-3">
          <Logo />
          <span className="font-display text-2xl font-extrabold tracking-tight">Rootwire</span>
        </header>

        <section>
          <h1 className="font-display text-5xl leading-[0.95] font-extrabold tracking-tight sm:text-7xl">
            Plan it.
            <br />
            <span className="text-leaf">Wire it. Grow it.</span>
          </h1>
          <p className="mt-4 max-w-xl text-lg opacity-80">
            Design the whole home: draw the house room by room, furnish and finish it in real 3D, landscape the lot, ask the
            design assistant for ideas, then wire a smart garden and press play.
          </p>
        </section>

        <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {tiles.map(({ title, hint, color, href, Icon }) => (
            <Link
              key={title}
              href={href}
              className="flex aspect-square flex-col justify-between rounded-[var(--radius-tile)] border-2 border-[var(--edge)] p-4 text-left shadow-[var(--shadow-tile)] transition-transform hover:-translate-y-1"
              style={{ background: color }}
            >
              <Icon size={44} weight="duotone" />
              <span>
                <span className="block font-display text-2xl font-bold">{title}</span>
                <span className="font-mono text-xs opacity-80">{hint}</span>
              </span>
            </Link>
          ))}
        </section>

        <ResumeGarden />

        <Link
          href="/garden"
          className="mt-auto flex items-center justify-center gap-3 rounded-full border-2 border-[var(--edge)] bg-[var(--color-ink)] px-5 py-4 font-display text-lg font-bold text-[var(--color-paper)] shadow-[var(--shadow-tile)]"
        >
          Start designing
        </Link>
      </div>
    </main>
  )
}
