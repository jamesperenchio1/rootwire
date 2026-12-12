'use client'
import { LiveStats } from '@/components/play/LiveStats'
import { useLive } from '@/lib/play'
import { ArrowClockwiseIcon, ArrowCounterClockwiseIcon, CircuitryIcon, PuzzlePieceIcon, InfoIcon, LightningIcon, SparkleIcon, TrashIcon, XIcon } from '@phosphor-icons/react'
import { useMemo } from 'react'
import { getPlant, plants } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { stageNow } from '@/lib/grow'
import { type KitId, kitsFor, applyKit } from '@/lib/kits'
import { fillContainer, removeItem, sizeOf, snap, tankLitres } from '@/lib/layout'
import { overlapping } from '@/lib/placement'
import { waterPlan } from '@/lib/schedule'
import { useGarden } from '@/lib/store'
import { benchBoardFor } from '@/lib/wiring/circuit'
import { useClimate } from '@/lib/useClimate'
import { ConnectWaterButton } from './PipeInspector'
import { PlantPhoto, SmartPic, ThingPic } from './Sidebar'

const STAGE: Record<string, string> = {
  germination: 'Sprouting',
  seedling: 'Seedling',
  vegetative: 'Growing',
  flowering: 'Flowering',
  fruiting: 'Fruiting',
  maturation: 'Ripening',
  dormant: 'Resting',
}

/** the board a smart part is wired to (directly, or through a relay/driver), if any */
function boardOf(g: { items: { id: string; thing: string; label?: string }[]; wires: { from: { item: string }; to: { item: string } }[] }, id: string): string | undefined {
  const seen = new Set([id])
  let frontier = [id]
  while (frontier.length) {
    const next: string[] = []
    for (const cur of frontier)
      for (const w of g.wires) {
        const other = w.from.item === cur ? w.to.item : w.to.item === cur ? w.from.item : undefined
        if (!other || seen.has(other)) continue
        seen.add(other)
        const o = g.items.find((i) => i.id === other)
        const sp = o ? getSmart(o.thing) : undefined
        if (sp?.isBoard) return o?.label ?? sp.name
        next.push(other)
      }
    frontier = next
  }
  return undefined
}

export function Inspector({ onInfo }: { onInfo: (id: string) => void }) {
  const g = useGarden((s) => s.garden)
  const id = useGarden((s) => s.selected)
  const edit = useGarden((s) => s.edit)
  const select = useGarden((s) => s.select)
  const say = useGarden((s) => s.say)
  const openBench = useGarden((s) => s.openBench)
  const openBrain = useGarden((s) => s.openBrain)
  const wx = useClimate((s) => s.wx)
  const live = useLive()
  const it = g?.items.find((i) => i.id === id)
  const kids = useMemo(() => (g && it ? g.items.filter((i) => i.parent === it.id && i.thing === 'plant') : []), [g, it])
  const smartKids = useMemo(() => (g && it ? g.items.filter((i) => i.parent === it.id && getSmart(i.thing)) : []), [g, it])
  const plan = useMemo(() => (g && it && wx ? waterPlan(g, wx.days).find((p) => p.itemId === it.id) : undefined), [g, it, wx])
  if (!g || !it) return null
  const upd = (fn: (x: NonNullable<typeof it>) => void) =>
    edit((d) => {
      const x = d.items.find((i) => i.id === it.id)
      if (x) fn(x)
    })
  const del = () => {
    edit((d) => removeItem(d, it.id))
    select(undefined)
  }
  const rotate = (by: number) =>
    upd((x) => {
      x.rot = Math.round(((x.rot + by) % (Math.PI * 2)) * 1000) / 1000
    })

  const shell = (body: React.ReactNode) => (
    <aside className="pointer-events-auto fixed inset-x-0 bottom-[4.1rem] z-30 flex max-h-[55dvh] flex-col gap-3 overflow-y-auto rounded-t-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)] md:top-20 md:right-3 md:bottom-auto md:left-auto md:max-h-[calc(100dvh-6rem)] md:w-72 md:rounded-2xl">
      <button type="button" aria-label="Close" onClick={() => select(undefined)} className="absolute top-2 right-2 z-10 flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-paper md:top-3 md:right-3 md:h-7 md:w-7">
        <XIcon size={12} weight="bold" />
      </button>
      {live && it.thing !== 'plant' && <LiveStats id={it.id} />}
      {body}
      {live && it.thing === 'plant' && <LiveStats id={it.id} />}
    </aside>
  )

  if (it.thing === 'plant') {
    const p = getPlant(it.plantId ?? '')
    if (!p) return null
    const st = stageNow(p.id, it.plantedAt)
    return shell(
      <>
        <PlantPhoto plant={p} className="-mx-3 -mt-3 h-36 rounded-t-2xl" />
        <div>
          <h3 className="font-display text-2xl font-extrabold leading-tight">{p.common}</h3>
          {st && (
            <div className="text-sm">
              {STAGE[st.stage]} · day {st.day}
              {st.harvestIn > 0 ? ` · harvest in ~${st.harvestIn} days` : ' · ready to harvest'}
            </div>
          )}
        </div>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">Planted on</span>
          <input
            type="date"
            value={(it.plantedAt ?? new Date().toISOString()).slice(0, 10)}
            onChange={(e) => upd((x) => void (x.plantedAt = new Date(`${e.target.value}T09:00:00`).toISOString()))}
            className="rounded-lg border-2 border-ink bg-white px-2 py-1"
          />
        </label>
        <div className="flex gap-2">
          <button type="button" onClick={() => onInfo(p.id)} className="flex flex-1 items-center justify-center gap-1 rounded-full border-2 border-ink bg-white px-3 py-1.5 text-sm font-semibold">
            <InfoIcon size={16} /> Grow guide
          </button>
          <button type="button" onClick={del} className="flex items-center justify-center gap-1 rounded-full border-2 border-ink bg-bloom/20 px-3 py-1.5 text-sm font-semibold">
            <TrashIcon size={16} /> Remove
          </button>
        </div>
        <p className="text-[11px] opacity-60">Drag it to move it. Drop it in another bed or pot to move it there.</p>
      </>,
    )
  }

  const sm = getSmart(it.thing)
  if (sm) {
    const parent = it.parent ? g.items.find((i) => i.id === it.parent) : undefined
    const where = parent ? `Inside ${parent.label ?? getThing(parent.thing)?.name ?? getSmart(parent.thing)?.name ?? 'something'}` : 'On the ground'
    const board = boardOf(g, it.id)
    const free = !parent || parent.thing === 'enclosure' || !!getSmart(it.thing)?.isBoard
    return shell(
      <>
        <SmartPic id={sm.id} className="-mx-3 -mt-3 h-36 rounded-t-2xl" />
        <div>
          <h3 className="font-display text-2xl leading-tight font-extrabold">{sm.name}</h3>
          <div className="font-mono text-xs opacity-60">{where}</div>
        </div>
        <p className="text-sm">{sm.does}</p>
        <div className="rounded-xl border-2 border-ink bg-white p-2 text-sm">
          <div>
            <b>{sm.role === 'controller' ? 'Does' : sm.role === 'actuator' || sm.role === 'driver' ? 'Does' : 'Measures'}:</b> {sm.measures}
          </div>
          {!sm.isBoard && sm.role !== 'box' && (
            <div className="mt-1 flex items-center gap-1.5">
              <LightningIcon size={16} weight={board ? 'fill' : 'regular'} />
              {board ? (
                <span>
                  Connected to <b>{board}</b>
                </span>
              ) : (
                <span className="opacity-70">Not connected to a board yet</span>
              )}
            </div>
          )}
        </div>
        {sm.role === 'box' && (
          <div className="text-sm opacity-80">
            Holds: {g.items.filter((i) => i.parent === it.id).map((i) => getSmart(i.thing)?.name).join(', ') || 'nothing yet'}
          </div>
        )}
        <ConnectWaterButton itemId={it.id} />
        {(sm.isBoard || (sm.role === 'box' && g.items.some((i) => i.parent === it.id && getSmart(i.thing)?.isBoard))) && (
          <button
            type="button"
            data-testid="open-brain"
            onClick={() => openBrain(sm.isBoard ? it.id : g.items.find((i) => i.parent === it.id && getSmart(i.thing)?.isBoard)?.id)}
            className="flex items-center justify-center gap-1 rounded-full border-2 border-ink bg-sun px-3 py-1.5 text-sm font-semibold shadow-[var(--shadow-tile)]"
          >
            <PuzzlePieceIcon size={16} weight="bold" /> Make it smart (puzzle blocks)
          </button>
        )}
        {sm.role !== 'box' && (
          <button
            type="button"
            onClick={() => {
              const b = benchBoardFor(g, it.id)
              if (b) openBench(b)
              else say('Add a brain board first, then you can wire this to it.', true)
            }}
            className="flex items-center justify-center gap-1 rounded-full border-2 border-ink bg-sprout/60 px-3 py-1.5 text-sm font-semibold"
          >
            <CircuitryIcon size={16} /> Wire it
          </button>
        )}
        {!parent && (
          <div className="flex gap-2">
            <button type="button" onClick={() => rotate(-Math.PI / 2)} className="flex flex-1 items-center justify-center gap-1 rounded-full border-2 border-ink bg-white px-2 py-1.5 text-sm font-semibold">
              <ArrowCounterClockwiseIcon size={16} /> Turn
            </button>
          </div>
        )}
        <button type="button" onClick={del} className="flex items-center justify-center gap-1 rounded-full border-2 border-ink bg-bloom/20 px-3 py-1.5 text-sm font-semibold">
          <TrashIcon size={16} /> Delete{sm.role === 'box' ? ' (and what is inside)' : ''}
        </button>
        <p className="text-[11px] opacity-60">{free ? 'Drag it to move it. It snaps to the spots where it fits.' : 'Drag it to move it. It snaps to where it belongs.'}</p>
      </>,
    )
  }

  const t = getThing(it.thing)
  if (!t) return null
  const sz = sizeOf(it)
  const resize = (k: 'w' | 'd', v: number) => {
    const next = { ...sz, [k]: v }
    const hit = overlapping(g, { thing: it.thing, x: it.x, z: it.z, rot: it.rot, w: next.w, d: next.d }, it.id)
    if (hit) return say('No room to make it that big here.', true)
    edit((d) => {
      const x = d.items.find((i) => i.id === it.id)
      if (!x) return
      x[k] = snap(v)
      // plants that no longer fit inside the smaller bed are taken out
      const half = (k === 'w' ? x.w ?? sz.w : x.d ?? sz.d) / 2
      d.items = d.items.filter((c) => c.parent !== x.id || Math.abs(k === 'w' ? c.x : c.z) <= half)
    })
  }
  const inside = [...new Set(kids.map((k) => k.plantId))].map((pid) => getPlant(pid ?? '')).filter(Boolean)
  const fillWith = inside[0]?.id
  const maxSize = t.group === 'structures' ? 20 : t.id === 'row' ? 50 : 5
  return shell(
    <>
      <ThingPic id={t.id} className="-mx-3 -mt-3 h-32 rounded-t-2xl" />
      <div>
        <input
          value={it.label ?? t.name}
          onChange={(e) => upd((x) => void (x.label = e.target.value || undefined))}
          className="w-full bg-transparent font-display text-2xl font-extrabold leading-tight outline-none"
          aria-label="Name"
        />
        <div className="font-mono text-xs opacity-60">
          {t.round ? `${Math.round(sz.w * 100)} cm across` : `${sz.w.toFixed(2)} × ${sz.d.toFixed(2)} m`}
          {t.capacityL ? ` · ${tankLitres(it)} L` : ''}
          {kids.length ? ` · ${kids.length} plant${kids.length > 1 ? 's' : ''}` : ''}
        </div>
      </div>
      {t.looks.length > 1 && (
        <div className="flex flex-col gap-1">
          <span className="text-sm font-semibold">Look</span>
          <div className="flex flex-wrap gap-1.5">
            {t.looks.map((l) => (
              <button key={l.id} type="button" onClick={() => upd((x) => void (x.look = l.id))} className={`flex items-center gap-1.5 rounded-full border-2 border-ink px-2 py-0.5 text-xs font-semibold ${(it.look ?? t.looks[0]?.id) === l.id ? 'bg-ink text-paper' : 'bg-white'}`}>
                <span className="h-3 w-3 rounded-full border border-ink" style={{ background: l.swatch }} />
                {l.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {t.resizable && (
        <div className="flex flex-col gap-2">
          {(['w', 'd'] as const).map((k) => (
            <label key={k} className="flex flex-col text-sm">
              <span className="font-semibold">
                {k === 'w' ? 'Length' : 'Width'} {sz[k].toFixed(2)} m
              </span>
              <input type="range" min={k === 'd' && t.id === 'nft-channel' ? 0.1 : 0.3} max={maxSize} step={0.05} value={sz[k]} onChange={(e) => resize(k, Number(e.target.value))} className="accent-leaf" />
            </label>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={() => rotate(-Math.PI / 2)} className="flex flex-1 items-center justify-center gap-1 rounded-full border-2 border-ink bg-white px-2 py-1.5 text-sm font-semibold">
          <ArrowCounterClockwiseIcon size={16} /> Turn
        </button>
        <button type="button" onClick={() => rotate(Math.PI / 12)} className="flex flex-1 items-center justify-center gap-1 rounded-full border-2 border-ink bg-white px-2 py-1.5 text-sm font-semibold">
          <ArrowClockwiseIcon size={16} /> 15°
        </button>
      </div>
      {t.holdsPlants && (
        <div className="flex flex-col gap-1.5 rounded-xl border-2 border-ink bg-white p-2">
          <span className="text-sm font-semibold">{kids.length ? `Growing: ${inside.map((p) => p?.common).join(', ')}` : 'Empty'}</span>
          <div className="flex flex-wrap gap-1.5">
            {fillWith && (
              <button
                type="button"
                onClick={() => {
                  let n = 0
                  edit((d) => {
                    const c = d.items.find((i) => i.id === it.id)
                    if (c) n = fillContainer(d, c, fillWith, new Date().toISOString())
                  })
                  say(n ? `Added ${n} more ${getPlant(fillWith)?.common.toLowerCase()}` : 'It’s already full', !n)
                }}
                className="flex items-center gap-1 rounded-full border-2 border-ink bg-sprout/50 px-2.5 py-1 text-xs font-semibold"
              >
                <SparkleIcon size={14} /> Fill with {getPlant(fillWith)?.common.toLowerCase()}
              </button>
            )}
            {!fillWith && (
              <select
                className="rounded-full border-2 border-ink bg-white px-2 py-1 text-xs font-semibold"
                value=""
                onChange={(e) => {
                  const pid = e.target.value
                  let n = 0
                  edit((d) => {
                    const c = d.items.find((i) => i.id === it.id)
                    if (c) n = fillContainer(d, c, pid, new Date().toISOString())
                  })
                  say(n ? `Planted ${n} ${getPlant(pid)?.common.toLowerCase()}` : 'Doesn’t fit here', !n)
                }}
              >
                <option value="">Fill with…</option>
                {plants
                  .filter((p) => !p.regulated && p.category !== 'tree' && p.category !== 'tree-fruit')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.common}
                    </option>
                  ))}
              </select>
            )}
            {kids.length > 0 && (
              <button type="button" onClick={() => edit((d) => void (d.items = d.items.filter((i) => i.parent !== it.id || i.thing !== 'plant')))} className="rounded-full border-2 border-ink px-2.5 py-1 text-xs font-semibold">
                Clear plants
              </button>
            )}
          </div>
          {plan && (
            <div className="text-xs opacity-80">
              Uses about <b>{plan.dailyL} L</b> a day · holds {plan.capacityL} L of water in the soil
              {plan.events[0] ? ` · next watering ${new Date(`${plan.events[0].date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' })}, ${Math.round(plan.events[0].litres * 10) / 10} L` : ''}
            </div>
          )}
        </div>
      )}
      {smartKids.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-xl border-2 border-ink bg-white p-2">
          <span className="text-sm font-semibold">Smart parts inside</span>
          <div className="flex flex-wrap gap-1.5">
            {smartKids.map((c) => (
              <button key={c.id} type="button" onClick={() => select(c.id)} className="flex items-center gap-1 rounded-full border-2 border-ink bg-sprout/40 px-2 py-0.5 text-xs font-semibold">
                {getSmart(c.thing)?.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {kitsFor(it.thing).map((k) => {
        const done = g.intents?.find((x) => x.kind === k.id && x.target === it.id && x.items.some((i) => g.items.some((y) => y.id === i)))
        if (!done) return null
        const board = done.items.find((i) => getSmart(g.items.find((y) => y.id === i)?.thing ?? '')?.isBoard)
        const what = k.id === 'auto-water' ? 'Auto-watering' : k.id === 'light' ? 'The light' : 'Tank watching'
        return (
          <div key={`${k.id}-done`} className="flex items-center gap-2 rounded-2xl border-2 border-ink bg-leaf/20 px-3 py-1.5 text-sm font-semibold" data-testid={`kit-done-${k.id}`}>
            <span className="flex-1">✓ {what} is set up</span>
            {board && (
              <button type="button" data-testid={`brain-${k.id}`} onClick={() => openBrain(board)} className="flex items-center gap-1 rounded-full border-2 border-ink bg-sun px-2.5 py-0.5 text-xs font-bold">
                <PuzzlePieceIcon size={14} weight="bold" /> Brain
              </button>
            )}
            {board && (
              <button type="button" onClick={() => openBench(board)} className="flex items-center gap-1 rounded-full border-2 border-ink bg-sprout/60 px-2.5 py-0.5 text-xs font-bold">
                <CircuitryIcon size={14} /> Wire it
              </button>
            )}
          </div>
        )
      })}
      {kitsFor(it.thing).filter((k) => !g.intents?.some((x) => x.kind === k.id && x.target === it.id && x.items.some((i) => g.items.some((y) => y.id === i)))).map((k) => (
        <button
          key={k.id}
          type="button"
          title={k.hint}
          onClick={() => {
            let r: ReturnType<typeof applyKit> | undefined
            edit((d) => {
              r = applyKit(d, k.id as KitId, it.id)
            })
            if (r) say(r.say, !r.ok)
          }}
          className="flex items-center justify-center gap-1 rounded-full border-2 border-ink bg-sprout/50 px-3 py-1.5 text-sm font-semibold"
        >
          <SparkleIcon size={16} /> {k.id === 'light' && it.thing !== 'tent' ? 'Light this bed' : k.id === 'light' ? 'Light this tent' : k.label.replace('this bed', it.thing.startsWith('pot') || it.thing === 'grow-bag' ? 'this pot' : 'this bed')}
        </button>
      ))}
      <ConnectWaterButton itemId={it.id} />
      <button type="button" onClick={del} className="flex items-center justify-center gap-1 rounded-full border-2 border-ink bg-bloom/20 px-3 py-1.5 text-sm font-semibold">
        <TrashIcon size={16} /> Delete{kids.length ? ' (and its plants)' : smartKids.length ? ' (and what is inside)' : ''}
      </button>
      <p className="text-[11px] opacity-60">Drag to move · R to turn · Delete to remove</p>
    </>,
  )
}
