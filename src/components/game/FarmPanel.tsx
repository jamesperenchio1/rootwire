'use client'
import { XIcon } from '@phosphor-icons/react'
import { cropOf, crewRate, LAND_STEP_M, levelOf, UPGRADES, type UpgradeId, upgradeDef } from '@/game/balance'
import { buyUpgrade, landPrice, nextUpgradeCost, offerFor, plantName, upLevel } from '@/game/state'
import { type PanelTab, useGame } from '@/game/store'
import { useGarden } from '@/lib/store'

const nf = (n: number) => Math.floor(n).toLocaleString()
const TABS: { id: PanelTab; label: string }[] = [
  { id: 'contracts', label: 'Contracts' },
  { id: 'upgrades', label: 'Upgrades' },
  { id: 'land', label: 'Land' },
  { id: 'market', label: 'Market' },
]

export function buyLand() {
  const g = useGame.getState()
  const s = g.s
  if (!s) return
  const price = landPrice(s)
  if (s.coins < price) return g.say(`Need ${nf(price - s.coins)} more coins for land`, 'bad')
  g.update((d) => {
    d.coins -= price
    d.land++
  })
  useGarden.getState().edit(
    (d) => {
      d.size = { w: d.size.w + LAND_STEP_M, d: d.size.d + LAND_STEP_M }
    },
    { free: true },
  )
  const sz = useGarden.getState().garden?.size
  g.say(`New land: the plot is now ${sz?.w} × ${sz?.d} m`, 'good')
}

function Contracts() {
  const s = useGame((x) => x.s)
  if (!s) return null
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs opacity-70">Deliver crops you pick from now on. They pay well over the market price and there is always another one: they only get bigger.</p>
      {s.contracts.map((c) => (
        <div key={c.id} className="rounded-xl border-2 border-ink bg-white p-2" data-testid="contract">
          <div className="flex items-center justify-between gap-2">
            <b className="text-sm">
              {c.need} × {plantName(c.plantId)}
            </b>
            <span className="rounded-full bg-sun px-2 font-mono text-xs font-bold">+{nf(c.reward)}</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full border-2 border-ink">
            <div className="h-full bg-leaf" style={{ width: `${(c.have / c.need) * 100}%` }} />
          </div>
          <div className="mt-0.5 font-mono text-[10px] opacity-60">
            {c.have} / {c.need} delivered · +{nf(c.xp)} XP
          </div>
        </div>
      ))}
      <div className="font-mono text-[11px] opacity-60">{s.contractsDone} contracts finished</div>
    </div>
  )
}

function Upgrades() {
  const s = useGame((x) => x.s)
  const say = useGame((x) => x.say)
  const update = useGame((x) => x.update)
  if (!s) return null
  const level = levelOf(s.xp)
  return (
    <div className="flex flex-col gap-2">
      {UPGRADES.map((u) => {
        const lv = upLevel(s, u.id)
        const cost = nextUpgradeCost(s, u.id)
        const locked = level < u.level
        const buy = (id: UpgradeId) => {
          let err: string | undefined
          update((d) => {
            err = buyUpgrade(d, id)
          })
          if (err) say(err, 'bad')
          else say(`${upgradeDef(id).name} level ${lv + 1}`, 'good')
        }
        return (
          <div key={u.id} className={`rounded-xl border-2 border-ink bg-white p-2 ${locked ? 'opacity-60' : ''}`} data-testid={`up-${u.id}`}>
            <div className="flex items-center justify-between gap-2">
              <b className="text-sm">
                {u.name} <span className="font-mono text-[11px] opacity-60">{lv}/{u.maxLevel}</span>
              </b>
              <button
                type="button"
                data-testid={`buy-${u.id}`}
                disabled={locked || cost === undefined || s.coins < (cost ?? 0)}
                onClick={() => buy(u.id)}
                className="min-h-8 rounded-full border-2 border-ink bg-sun px-3 py-0.5 text-xs font-bold disabled:bg-white disabled:opacity-50"
              >
                {locked ? `Level ${u.level}` : cost === undefined ? 'Max' : `${nf(cost)} coins`}
              </button>
            </div>
            <div className="text-xs opacity-70">{u.blurb}</div>
            <div className="font-mono text-[10px] opacity-60">
              now: {u.effect(lv)}
              {cost !== undefined && !locked ? ` → next: ${u.effect(lv + 1)}` : ''}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Land() {
  const s = useGame((x) => x.s)
  const g = useGarden((x) => x.garden)
  if (!s || !g) return null
  const price = landPrice(s)
  return (
    <div className="flex flex-col gap-2">
      <div className="rounded-xl border-2 border-ink bg-white p-3">
        <div className="font-display text-2xl font-extrabold">
          {g.size.w} × {g.size.d} m
        </div>
        <div className="font-mono text-xs opacity-60">{Math.round(g.size.w * g.size.d)} m² · {s.land} plots bought</div>
      </div>
      <button type="button" data-testid="buy-land" onClick={buyLand} className="min-h-10 rounded-full border-2 border-ink bg-sun px-4 py-1.5 text-sm font-bold disabled:opacity-50" disabled={s.coins < price}>
        Buy more land · {nf(price)} coins
      </button>
      <p className="text-xs opacity-70">Each plot makes the garden {LAND_STEP_M} m wider and {LAND_STEP_M} m deeper, all the way round. The price goes up a third every time and never stops: that is the point. The land surveyor upgrade makes it cheaper.</p>
    </div>
  )
}

function Market() {
  const s = useGame((x) => x.s)
  if (!s) return null
  const crews = crewRate(upLevel(s, 'crew'))
  const rows = Object.entries(s.sold).sort((a, b) => b[1] - a[1])
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs opacity-70">Each crop has its own market. The more you flood it, the lower the price, and it recovers as days pass. Grow a bit of everything. Crews pick {crews} plants a day.</p>
      {rows.length === 0 && <div className="rounded-xl border-2 border-dashed border-ink/40 p-3 text-sm opacity-70">Nothing sold yet.</div>}
      {rows.map(([id, n]) => {
        const base = cropOf(id)?.unit ?? 1
        const now = offerFor(s, id)
        const ratio = base > 0 ? Math.min(1.5, now / base) : 1
        return (
          <div key={id} className="rounded-xl border-2 border-ink bg-white p-2">
            <div className="flex justify-between text-sm">
              <b>{plantName(id)}</b>
              <span className="font-mono text-xs">
                {now.toFixed(1)} coins each · sold {nf(n)}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full border border-ink">
              <div className={`h-full ${ratio < 0.6 ? 'bg-bloom' : ratio < 0.9 ? 'bg-sun' : 'bg-leaf'}`} style={{ width: `${Math.min(100, ratio * 66)}%` }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function FarmPanel() {
  const panel = useGame((x) => x.panel)
  const setPanel = useGame((x) => x.setPanel)
  const on = useGarden((x) => !!x.garden?.game)
  if (!panel || !on) return null
  return (
    <div className="pointer-events-auto fixed inset-x-2 top-[11rem] z-40 mx-auto flex max-h-[calc(100dvh-16rem)] w-auto max-w-lg flex-col gap-2 rounded-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)] md:top-[11rem] md:max-h-[calc(100dvh-12rem)]" data-testid="farm-panel">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl font-extrabold">Your farm</h2>
        <button type="button" aria-label="Close" onClick={() => setPanel(undefined)} className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-ink hover:bg-sprout/40">
          <XIcon size={14} weight="bold" />
        </button>
      </div>
      <div className="flex gap-1.5">
        {TABS.map((t) => (
          <button key={t.id} type="button" data-testid={`farm-tab-${t.id}`} onClick={() => setPanel(t.id)} className={`rounded-full border-2 border-ink px-3 py-0.5 text-xs font-bold ${panel === t.id ? 'bg-ink text-paper' : 'bg-white'}`}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-1">
        {panel === 'contracts' && <Contracts />}
        {panel === 'upgrades' && <Upgrades />}
        {panel === 'land' && <Land />}
        {panel === 'market' && <Market />}
      </div>
    </div>
  )
}
