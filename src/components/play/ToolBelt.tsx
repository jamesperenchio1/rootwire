'use client'
/**
 * The tool belt: a hotbar while you walk, and the inventory sheet (Tab) with every tool's real spec.
 *
 * Keys while walking: 1-9 and 0 pick a tool, [ and ] cycle, F or a click uses it on what the crosshair is on,
 * X puts down what you are holding, Tab opens the inventory. All of it is also clickable, nothing needs a keyboard.
 */
import { BackpackIcon, DropIcon, EyedropperIcon, FlaskIcon, GaugeIcon, HandIcon, LinkIcon, ScissorsIcon, ShovelIcon, SunIcon, ThermometerIcon, TestTubeIcon, WindIcon, XIcon, CopyIcon } from '@phosphor-icons/react'
import { useEffect } from 'react'
import { BOTTLE_FULL, type BottleId, type MeterId, POURS, TOOLS, type ToolDef, type ToolId, toolOf, useTools } from '@/lib/tools'
import { useGarden } from '@/lib/store'
import { pickAtEye, useWalk } from '@/lib/walk'

const ICON: Record<ToolId, typeof HandIcon> = {
  hand: HandIcon,
  'ph-pen': TestTubeIcon,
  'ec-meter': GaugeIcon,
  'do-meter': WindIcon,
  thermometer: ThermometerIcon,
  'par-meter': SunIcon,
  'moisture-probe': EyedropperIcon,
  'bottle-nutrient': FlaskIcon,
  'bottle-ph-down': FlaskIcon,
  'bottle-ph-up': FlaskIcon,
  jug: DropIcon,
  scissors: ScissorsIcon,
  ties: LinkIcon,
  trowel: ShovelIcon,
  'clone-kit': CopyIcon,
}
const TINT: Partial<Record<ToolId, string>> = { 'bottle-nutrient': '#2E7D32', 'bottle-ph-down': '#C62828', 'bottle-ph-up': '#1565C0', jug: '#1A8CFF' }
const SLOT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']

const fmtMl = (ml: number) => (ml >= 1000 ? `${+(ml / 1000).toFixed(1)} L` : `${+ml.toFixed(1)} mL`)
const isBottle = (id: ToolId): id is BottleId => id in BOTTLE_FULL
const isMeter = (id: ToolId): id is MeterId => toolOf(id).kind === 'meter'

/** what the crosshair is on right now */
export function aimedItem(): string | undefined {
  const w = useWalk.getState()
  const g = useGarden.getState().garden
  if (!g) return undefined
  return w.hover ?? pickAtEye(g, w.pose)
}

/** key and mouse handling while walking; mounts nothing visible */
function useBeltKeys(active: boolean) {
  useEffect(() => {
    if (!active) return
    const typing = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"], [data-keys="own"]')
    const down = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      const s = useTools.getState()
      const k = e.key
      // these keys are the belt's while you walk, so the planner's own shortcuts (frame, rotate, tabs) stay out of it
      const lower = k.toLowerCase()
      const mine = SLOT_KEYS.includes(k) || k === '[' || k === ']' || k === 'Tab' || lower === 'f' || lower === 'r' || lower === 'i' || (lower === 'x' && !!s.held)
      if (mine) e.stopPropagation()
      const slot = SLOT_KEYS.indexOf(k)
      if (slot >= 0 && TOOLS[slot]) {
        e.preventDefault()
        s.select((TOOLS[slot] as ToolDef).id)
      } else if (k === ']') s.cycle(1)
      else if (k === '[') s.cycle(-1)
      else if (k.toLowerCase() === 'f') {
        e.preventDefault()
        s.use(aimedItem())
      } else if (k.toLowerCase() === 'x') {
        if (s.held) {
          e.preventDefault()
          s.dropHeld()
        }
      } else if (k === 'Tab' || k.toLowerCase() === 'i') {
        e.preventDefault()
        s.setInventory(!s.inventoryOpen)
      } else if (k === 'Escape' && s.inventoryOpen) {
        e.preventDefault()
        e.stopPropagation()
        s.setInventory(false)
      } else if (k.toLowerCase() === 'r') {
        const t = s.selected
        if (isBottle(t)) {
          const opts = POURS[t]
          s.setPour(t, opts[(opts.indexOf(s.pour[t]) + 1) % opts.length] as number)
        }
      }
    }
    // a click while the mouse is captured is "use": looking around needs no click once you are locked in
    const click = (e: MouseEvent) => {
      if (e.button !== 0) return
      const w = useWalk.getState()
      if (!w.locked || w.focus) return
      useTools.getState().use(aimedItem())
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('mousedown', click, true)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('mousedown', click, true)
    }
  }, [active])
}

function Slot({ t, n }: { t: ToolDef; n: number }) {
  const selected = useTools((s) => s.selected === t.id)
  const ml = useTools((s) => (isBottle(t.id) ? s.ml[t.id] : undefined))
  const Icon = ICON[t.id]
  return (
    <button
      type="button"
      data-testid={`slot-${t.id}`}
      aria-label={t.name}
      aria-pressed={selected}
      title={`${t.name} (${SLOT_KEYS[n] ?? ''})`}
      onClick={() => useTools.getState().select(t.id)}
      className={`pointer-events-auto relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-ink shadow-[var(--shadow-tile)] ${selected ? 'bg-sprout -translate-y-1' : 'bg-paper/95'}`}
    >
      <Icon size={22} weight={selected ? 'fill' : 'bold'} color={TINT[t.id]} />
      {SLOT_KEYS[n] && <span className="absolute top-0 left-0.5 font-mono text-[9px] font-bold opacity-60">{SLOT_KEYS[n]}</span>}
      {ml !== undefined && (
        <span className="absolute inset-x-1 bottom-0.5 h-1 overflow-hidden rounded bg-ink/20">
          <span className="block h-full" style={{ width: `${Math.min(100, (ml / BOTTLE_FULL[t.id as BottleId]) * 100)}%`, background: TINT[t.id] ?? '#000' }} />
        </span>
      )}
    </button>
  )
}

function Detail() {
  const sel = useTools((s) => s.selected)
  const pour = useTools((s) => (isBottle(s.selected) ? s.pour[s.selected] : undefined))
  const ml = useTools((s) => (isBottle(s.selected) ? s.ml[s.selected] : undefined))
  const drift = useTools((s) => (s.selected === 'ph-pen' ? s.drift['ph-pen'] : undefined))
  const held = useTools((s) => s.held)
  const t = toolOf(sel)
  return (
    <div className="pointer-events-auto max-w-[min(36rem,94vw)] rounded-2xl border-2 border-ink bg-paper/95 px-3 py-1.5 text-center text-[11px] shadow-[var(--shadow-tile)]" data-testid="tool-detail">
      <b className="text-xs">{t.name}</b>
      {isBottle(sel) && pour !== undefined && ml !== undefined && (
        <span className="ml-2 font-mono">
          {fmtMl(ml)} left ·{' '}
          <button type="button" data-testid="pour-size" onClick={() => useTools.getState().setPour(sel, POURS[sel][(POURS[sel].indexOf(pour) + 1) % POURS[sel].length] as number)} className="rounded-full border border-ink bg-white px-1.5 font-bold">
            pour {fmtMl(pour)}
          </button>
        </span>
      )}
      {drift !== undefined && drift >= 0.2 && <span className="ml-2 font-semibold text-[#B35A00]">drifting: calibrate (Tab)</span>}
      <div className="opacity-70">{held ? `Holding a ${held.kind === 'cutting' ? 'cutting' : 'plant'}: click a bed, pot or channel to plant it · X puts it back` : t.does}</div>
    </div>
  )
}

function Say() {
  const say = useTools((s) => s.say)
  const n = say?.n
  useEffect(() => {
    if (n === undefined) return
    const id = window.setTimeout(() => useTools.setState((s) => (s.say?.n === n ? { say: undefined } : {})), 5000)
    return () => window.clearTimeout(id)
  }, [n])
  if (!say) return null
  return (
    <div role="status" data-testid="tool-say" className={`pointer-events-none max-w-[min(36rem,94vw)] rounded-full border-2 border-ink px-3 py-1 text-xs font-bold shadow-[var(--shadow-tile)] ${say.bad ? 'bg-[#FFD9A8]' : 'bg-sprout'}`}>
      {say.text}
    </div>
  )
}

function LastReading() {
  const last = useTools((s) => s.last)
  const name = useGarden((s) => (last ? s.garden?.items.find((i) => i.id === last.target)?.label : undefined))
  if (!last) return null
  return (
    <div className="pointer-events-none absolute top-20 right-3 rounded-2xl border-2 border-ink bg-paper/95 px-3 py-2 font-mono shadow-[var(--shadow-tile)]" data-testid="last-reading">
      <div className="text-[10px] uppercase opacity-60">Last reading{name ? ` · ${name}` : ''}</div>
      <div className="text-lg font-extrabold tabular-nums">{last.text}</div>
      <div className="text-[10px] opacity-60">{last.label}</div>
    </div>
  )
}

export function Inventory() {
  const open = useTools((s) => s.inventoryOpen)
  const sel = useTools((s) => s.selected)
  const ml = useTools((s) => s.ml)
  const drift = useTools((s) => s.drift)
  if (!open) return null
  const st = useTools.getState()
  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-ink/40 p-4" role="dialog" aria-label="Inventory" data-testid="inventory">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border-2 border-ink bg-paper shadow-[var(--shadow-tile)]">
        <div className="flex items-center gap-3 border-b-2 border-ink px-4 py-2.5">
          <BackpackIcon size={20} weight="bold" />
          <h2 className="font-display text-lg font-extrabold">Inventory</h2>
          <button type="button" data-testid="restock" onClick={() => st.restock()} className="ml-auto rounded-full border-2 border-ink bg-sprout px-3 py-1 text-xs font-bold">
            Refill bottles and calibrate
          </button>
          <button type="button" aria-label="Close" onClick={() => st.setInventory(false)} className="rounded-full border-2 border-ink p-1">
            <XIcon size={14} weight="bold" />
          </button>
        </div>
        <div className="grid gap-2 overflow-auto p-3 sm:grid-cols-2">
          {TOOLS.map((t) => {
            const Icon = ICON[t.id]
            return (
              <div key={t.id} className={`flex items-start gap-3 rounded-2xl border-2 border-ink p-2.5 ${sel === t.id ? 'bg-sprout/60' : 'bg-white'}`}>
                <Icon size={26} weight="bold" color={TINT[t.id]} className="mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <b className="text-sm">{t.name}</b>
                    <button type="button" data-testid={`take-${t.id}`} onClick={() => st.select(t.id)} className="ml-auto rounded-full border-2 border-ink bg-paper px-2 text-[11px] font-bold">
                      {sel === t.id ? 'In hand' : 'Take'}
                    </button>
                  </div>
                  <div className="text-[11px] opacity-80">{t.does}</div>
                  <div className="mt-0.5 font-mono text-[10px] opacity-60">{t.spec}</div>
                  {isBottle(t.id) && <div className="mt-0.5 font-mono text-[11px] font-bold">{fmtMl(ml[t.id])} of {fmtMl(BOTTLE_FULL[t.id])}</div>}
                  {isMeter(t.id) && t.id === 'ph-pen' && (
                    <div className="mt-0.5 flex items-center gap-2 text-[11px]">
                      <span className="font-mono">{drift['ph-pen'] < 0.08 ? 'calibrated' : `off by about ${drift['ph-pen'].toFixed(2)} pH`}</span>
                      <button type="button" data-testid="calibrate-ph" onClick={() => st.calibrate('ph-pen')} className="rounded-full border-2 border-ink bg-white px-2 font-bold">
                        Calibrate in buffer
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** the belt while walking: hotbar, what is in hand, the last thing that happened */
export function ToolBelt() {
  const on = useWalk((s) => s.on)
  const focus = useWalk((s) => s.focus)
  useBeltKeys(on && !focus)
  if (!on || focus) return <Inventory />
  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 flex flex-col items-center gap-1.5 px-2" data-testid="tool-belt">
        <Say />
        <Detail />
        <div className="flex max-w-full items-end gap-1 overflow-x-auto pb-1">
          {TOOLS.map((t, i) => (
            <Slot key={t.id} t={t} n={i} />
          ))}
          <button type="button" data-testid="use-tool" onClick={() => useTools.getState().use(aimedItem())} className="pointer-events-auto ml-1 h-11 shrink-0 rounded-xl border-2 border-ink bg-sun px-3 text-xs font-extrabold shadow-[var(--shadow-tile)]">
            Use (F)
          </button>
          <button type="button" aria-label="Inventory" data-testid="open-inventory" onClick={() => useTools.getState().setInventory(true)} className="pointer-events-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-ink bg-paper shadow-[var(--shadow-tile)]">
            <BackpackIcon size={22} weight="bold" />
          </button>
        </div>
      </div>
      <LastReading />
      <Inventory />
    </>
  )
}


