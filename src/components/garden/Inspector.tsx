'use client'
import { LiveStats } from '@/components/play/LiveStats'
import { useLive, usePlay } from '@/lib/play'
import { ArrowClockwiseIcon, ArrowCounterClockwiseIcon, BasketIcon, CircuitryIcon, EyesIcon, PuzzlePieceIcon, InfoIcon, LightningIcon, PlusIcon, SparkleIcon, TrashIcon, XIcon } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { cycleDays, getPlant, plants, type Plant } from '@/catalog'
import { getSmart, smartParts } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { stageNow } from '@/lib/grow'
import { frame } from '@/lib/input/actions'
import { type KitId, kitsFor, applyKit } from '@/lib/kits'
import { fillContainer, removeItem, sizeOf, snap, tankLitres } from '@/lib/layout'
import { addToBox, boxContents, boxInterior, fitsInBox, takeOutOfBox } from '@/lib/mount'
import { overlapping } from '@/lib/placement'
import { fmtGrams, pickPlant, waterPlan } from '@/lib/schedule'
import { useGarden } from '@/lib/store'
import { benchBoardFor } from '@/lib/wiring/circuit'
import { useClimate } from '@/lib/useClimate'
import type { Garden, Item } from '@/model/garden'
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
  'harvest-ready': 'Ready to pick',
  dead: 'Dead',
}

/**
 * One plant's progress and, when it is ripe, the pick itself. Its own component so the live readings can be narrow
 * selectors instead of subscribing the whole inspector to the snapshot.
 */
function PlantHarvest({ it, p }: { it: Item; p: Plant }) {
  const itemId = it.id
  const live = useLive()
  const stage = usePlay((s) => s.snap?.items[itemId]?.stage)
  const grams = usePlay((s) => s.snap?.items[itemId]?.yieldG)
  const edit = useGarden((s) => s.edit)
  const say = useGarden((s) => s.say)
  const st = stageNow(p.id, it.plantedAt)
  const nowStage = (live && stage ? stage : st?.stage) ?? ''
  // the engine calls a plant harvest-ready at the end of its cycle, so the countdown uses the same clock
  const daysIn = st ? Math.max(0, cycleDays(p) - st.day) : 0
  const ripe = live ? stage === 'harvest-ready' : daysIn === 0
  // playing: the mass the crop model has built up. Not playing: the catalogue's yield for the crop, once it is ripe
  const readyG = Math.round(live ? (grams ?? 0) : ripe ? p.yieldG : 0)
  const harvest = () => {
    let picked = 0
    let perennial = false
    edit((d) => {
      const r = pickPlant(d, itemId, readyG)
      if (r) {
        picked = r.picked.g
        perennial = r.perennial
      }
    })
    const crop = p.common.toLowerCase()
    say(picked > 0 ? `Picked ${fmtGrams(picked)} of ${crop}${perennial ? ' · it stays put and fruits again' : ' · the spot is free to sow again'}` : `Picked the ${crop}`)
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border-2 border-ink bg-white p-2">
      {st && (
        <div className="text-sm">
          {STAGE[nowStage] ?? nowStage} · day {st.day}
          {!ripe && daysIn > 0 ? ` · ready in ~${daysIn} day${daysIn === 1 ? '' : 's'}` : ''}
        </div>
      )}
      {readyG > 0 && (
        <div className="font-mono text-xs opacity-70" data-testid="plant-grams">
          {fmtGrams(readyG)} {ripe ? 'ready to pick' : 'on the plant so far'}
        </div>
      )}
      {ripe && (
        <button
          type="button"
          data-testid="inspector-harvest"
          onClick={harvest}
          className="flex min-h-10 items-center justify-center gap-1 rounded-full border-2 border-ink bg-sun px-3 py-1.5 text-sm font-bold shadow-[var(--shadow-tile)]"
        >
          <BasketIcon size={16} weight="bold" /> Harvest {readyG > 0 ? fmtGrams(readyG) : ''}
        </button>
      )}
    </div>
  )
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
    return shell(
      <>
        <PlantPhoto plant={p} className="-mx-3 -mt-3 h-36 rounded-t-2xl" />
        <div>
          <h3 className="font-display text-2xl font-extrabold leading-tight">{p.common}</h3>
          <div className="font-mono text-xs opacity-60">{p.scientific}</div>
        </div>
        <PlantHarvest it={it} p={p} />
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
        {sm.role === 'box' && <BoxInside g={g} box={it} />}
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
        <p className="text-[11px] opacity-60">
          {sm.role === 'box'
            ? 'Drag it to move it: a box goes anywhere free. R turns it while placing.'
            : free
              ? 'Drag it to move it. It snaps to the spots where it fits.'
              : 'Drag it to move it. It snaps to where it belongs.'}
        </p>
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
  /** plant every free spot in this bed with one species */
  const fill = (pid: string) => {
    let n = 0
    edit((d) => {
      const c = d.items.find((i) => i.id === it.id)
      if (c) n = fillContainer(d, c, pid, new Date().toISOString())
    })
    say(n ? `Planted ${n} ${getPlant(pid)?.common.toLowerCase()}` : 'No free spot for that one', !n)
  }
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
          <span className="text-sm font-semibold">{kids.length ? `Growing ${inside.map((p) => p?.common).join(', ')}` : 'Empty bed'}</span>
          <span className="flex items-center gap-1 text-xs opacity-70">
            <SparkleIcon size={13} /> Tap a plant to fill every free spot.
          </span>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {plants
              .filter((p) => !p.regulated && p.category !== 'tree' && p.category !== 'tree-fruit')
              .sort((a, b) => Number(inside.some((i) => i?.id === b.id)) - Number(inside.some((i) => i?.id === a.id)))
              .slice(0, 24)
              .map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => fill(p.id)}
                  title={`Fill every free spot with ${p.common}`}
                  className="flex w-16 shrink-0 flex-col items-center gap-1 rounded-lg border-2 border-ink bg-paper p-1 text-center"
                >
                  <PlantPhoto plant={p} className="h-10 w-full rounded" />
                  <span className="line-clamp-2 text-[10px] leading-tight font-semibold">{p.common}</span>
                </button>
              ))}
          </div>
          {kids.length > 0 && (
            <button type="button" onClick={() => edit((d) => void (d.items = d.items.filter((i) => i.parent !== it.id || i.thing !== 'plant')))} className="self-start rounded-full border-2 border-ink px-2.5 py-1 text-xs font-semibold">
              Clear plants
            </button>
          )}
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

/**
 * The inside of a weatherproof box: what is in it and what can go in. Any board or module that
 * physically fits the inside (its own size less the walls) can be added, whatever the board is.
 */
const BOX_GROUPS: { id: string; label: string }[] = [
  { id: 'boards', label: 'boards' },
  { id: 'power', label: 'power & switches' },
  { id: 'water', label: 'water' },
  { id: 'sensors', label: 'sensors' },
  { id: 'lights', label: 'lights' },
]

function BoxInside({ g, box }: { g: Garden; box: Item }) {
  const edit = useGarden((s) => s.edit)
  const select = useGarden((s) => s.select)
  const say = useGarden((s) => s.say)
  const inside = boxContents(g, box.id)
  const [adding, setAdding] = useState(inside.length === 0)
  const room = boxInterior(box)
  const options = smartParts.filter((p) => !p.helper && p.role !== 'box' && fitsInBox(box, p.size))
  const board = inside.find((c) => getSmart(c.thing)?.isBoard) ?? inside[0]
  const name = (box.label ?? getSmart(box.thing)?.name ?? 'box').toLowerCase()

  const add = (smartId: string) => {
    let r: ReturnType<typeof addToBox> | undefined
    edit((d) => {
      r = addToBox(d, box.id, smartId)
    })
    if (r && 'reason' in r) say(r.reason, true)
    else say(`${getSmart(smartId)?.name} went inside the ${name}.`)
  }
  const take = (id: string) => {
    let r: ReturnType<typeof takeOutOfBox> | undefined
    edit((d) => {
      r = takeOutOfBox(d, id)
    })
    if (r && 'reason' in r) say(r.reason, true)
    else say(`Stood it on the ground beside the ${name}.`)
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border-2 border-ink bg-white p-2" data-testid="box-inside">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold">What’s inside</span>
        <span className="font-mono text-[10px] opacity-60">
          fits {Math.floor(room.w * 100)} × {Math.floor(room.d * 100)} × {Math.floor(room.h * 100)} cm
        </span>
      </div>
      {inside.length === 0 ? (
        <p className="text-xs opacity-70">Empty. Add a board and whatever it drives.</p>
      ) : (
        <div className="flex flex-col gap-1">
          {inside.map((c) => (
            <div key={c.id} className="flex items-center gap-1.5">
              <button key={c.id} type="button" onClick={() => select(c.id)} data-testid={`box-part-${c.thing}`} className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full border-2 border-ink bg-sprout/40 py-0.5 pr-2 pl-0.5 text-left">
                <SmartPic id={c.thing} className="h-7 w-7 shrink-0 overflow-hidden rounded-full border-2 border-ink" />
                <span className="min-w-0 flex-1 truncate text-xs font-semibold">{c.label ?? getSmart(c.thing)?.name}</span>
              </button>
              <button type="button" data-testid={`take-out-${c.thing}`} onClick={() => take(c.id)} className="shrink-0 rounded-full border-2 border-ink bg-paper px-2 py-0.5 text-[11px] font-semibold">
                Take out
              </button>
            </div>
          ))}
        </div>
      )}
      {board && (
        <button
          type="button"
          data-testid="see-inside"
          onClick={() => {
            select(board.id)
            frame([board.id])
          }}
          className="flex items-center justify-center gap-1 rounded-full border-2 border-ink bg-sky-200 px-3 py-1.5 text-sm font-semibold"
        >
          <EyesIcon size={16} weight="bold" /> See inside
        </button>
      )}
      <button type="button" data-testid="box-add-toggle" onClick={() => setAdding(!adding)} className="flex items-center justify-center gap-1 rounded-full border-2 border-ink bg-sprout/50 px-3 py-1.5 text-sm font-semibold">
        <PlusIcon size={14} weight="bold" /> {adding ? 'Hide what fits' : 'Add a board or module'}
      </button>
      {adding && (
        <div className="-mx-1 flex max-h-56 flex-col gap-2 overflow-y-auto px-1 pb-1">
          {BOX_GROUPS.map((group) => {
            const list = options.filter((p) => p.group === group.id)
            if (!list.length) return null
            return (
              <div key={group.id} className="flex flex-col gap-1">
                <span className="font-mono text-[10px] tracking-wide uppercase opacity-60">{group.label}</span>
                <div className="flex flex-col gap-1">
                  {list.map((p) => (
                    <button key={p.id} type="button" data-testid={`box-add-${p.id}`} title={p.does} onClick={() => add(p.id)} className="flex min-w-0 items-center gap-1.5 rounded-full border-2 border-ink bg-paper py-0.5 pr-1.5 pl-0.5 text-left">
                      <SmartPic id={p.id} className="h-6 w-6 shrink-0 overflow-hidden rounded-full border border-ink" />
                      <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">{p.name}</span>
                      <span className="shrink-0 font-mono text-[9px] opacity-50">
                        {Math.round(p.size.w * 100)}×{Math.round(p.size.d * 100)}
                      </span>
                      <PlusIcon size={11} weight="bold" className="shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
          {options.length === 0 && <p className="text-xs opacity-70">Nothing in the catalogue fits this box.</p>}
        </div>
      )}
    </div>
  )
}
