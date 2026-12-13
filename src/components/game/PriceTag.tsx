'use client'
import { CoinsIcon, LockSimpleIcon } from '@phosphor-icons/react'
import { levelOf } from '@/game/balance'
import { shopInfo } from '@/game/shop'
import { useGame } from '@/game/store'

/** price or lock badge on a palette tile; renders nothing outside a game */
export function PriceTag({ kind, id }: { kind: 'plant' | 'thing' | 'smart'; id: string }) {
  // re-render when the player's coins or level change enough to flip the tag
  useGame((g) => (g.s ? `${levelOf(g.s.xp)}|${Math.floor(g.s.coins / 5)}|${g.s.up.seeds ?? 0}` : ''))
  const i = shopInfo(kind, id)
  if (!i) return null
  if (i.locked)
    return (
      <span className="pointer-events-none absolute top-1 left-1 flex items-center gap-0.5 rounded-full border-2 border-ink bg-ink/85 px-1.5 text-[10px] font-bold text-paper">
        <LockSimpleIcon size={10} weight="fill" /> Lv {i.level}
      </span>
    )
  if (i.cost <= 0) return null
  return (
    <span className={`pointer-events-none absolute top-1 left-1 flex items-center gap-0.5 rounded-full border-2 border-ink px-1.5 text-[10px] font-bold ${i.afford ? 'bg-sun' : 'bg-bloom text-paper'}`}>
      <CoinsIcon size={10} weight="fill" /> {i.cost >= 10 ? Math.round(i.cost) : i.cost}
    </span>
  )
}
