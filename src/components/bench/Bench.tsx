'use client'
/**
 * The wiring bench: a full-screen table where the board and every smart part in the garden lie
 * with their pins showing. Drag from pin to pin (or tap one, then the other) to make a wire.
 * Auto-wire does it for you, and the checks panel explains problems in plain words.
 */
import { ArrowCounterClockwiseIcon, CornersOutIcon, MagicWandIcon, PrinterIcon, SquaresFourIcon, TrashIcon, UsbIcon, XIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getSmart } from '@/catalog/smart'
import { useExportUi } from '@/lib/exportUi'
import { useFlashUi } from '@/lib/flashUi'
import { applyKit } from '@/lib/kits'
import type { Wire } from '@/model/garden'
import { useGarden } from '@/lib/store'
import { addWire, autowireGarden, clearWires } from '@/lib/wiring/apply'
import { applyFix, type Check, checksFor } from '@/lib/wiring/checks'
import { type CNode, circuitOf, electronics, isBoardItem, nodeOf } from '@/lib/wiring/circuit'
import { COLOR_CHOICES, colorName } from '@/lib/wiring/pins'
import { arrange, useBenchPos } from './arrange'
import { ChecksPanel } from './ChecksPanel'
import { routeCable } from './curve'
import { type Anchor, cardGeom, type CardGeom, type PinSpot, loadWokwi } from './geom'
import { type PadState, PartCard } from './PartCard'
import { WOKWI } from './wokwiMap'

interface View {
  x: number
  y: number
  k: number
}
interface Hover {
  text: string
  detail: string
  x: number
  y: number
}

/** dev/test helpers in the browser console */
if (typeof window !== 'undefined') Object.assign(window, { __wiring: { applyKit, autowireGarden, checksFor } })

const MIN_K = 0.25
const MAX_K = 2.2

export function Bench() {
  const boardId = useGarden((s) => s.bench)
  const g = useGarden((s) => s.garden)
  if (!boardId || !g || !g.items.some((i) => i.id === boardId)) return null
  return <BenchInner key={boardId} boardId={boardId} />
}

function BenchInner({ boardId: initial }: { boardId: string }) {
  const g = useGarden((s) => s.garden)
  const edit = useGarden((s) => s.edit)
  const say = useGarden((s) => s.say)
  const undo = useGarden((s) => s.undo)
  const openBench = useGarden((s) => s.openBench)
  const focusItem = useGarden((s) => s.selected)
  const saved = useBenchPos((s) => s.pos)
  const setPos = useBenchPos((s) => s.set)
  const resetPos = useBenchPos((s) => s.reset)
  const [boardId, setBoardId] = useState(initial)
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 0.8 })
  const [panel, setPanel] = useState(false)
  const [pending, setPending] = useState<{ node: string; pin: string } | undefined>()
  const [drag, setDrag] = useState<{ from: { node: string; pin: string }; at: { x: number; y: number }; over?: string } | undefined>()
  const [hover, setHover] = useState<Hover | undefined>()
  const [hotWire, setHotWire] = useState<string | undefined>()
  const [wireSel, setWireSel] = useState<{ id: string; x: number; y: number } | undefined>()
  const [focusCheck, setFocusCheck] = useState<Check | undefined>()
  const [last, setLast] = useState<{ notes: string[]; problems: string[] }>({ notes: [], problems: [] })
  const [tick, bump] = useState(0)
  const [narrow, setNarrow] = useState(typeof window !== 'undefined' && window.innerWidth < 768)
  useEffect(() => {
    const on = () => setNarrow(window.innerWidth < 768)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  const stage = useRef<HTMLDivElement>(null)
  const viewRef = useRef(view)
  viewRef.current = view
  const moved = useRef(false)
  const pendingRef = useRef<{ node: string; pin: string } | undefined>(undefined)

  // ---- what is on the bench ----
  const items = useMemo(() => (g ? electronics(g) : []), [g])
  const nodes = useMemo(() => items.map((i) => nodeOf(i)).filter((n): n is CNode => !!n), [items])
  const boards = items.filter(isBoardItem)
  const shownWires = useMemo(() => {
    const ids = new Set(nodes.map((n) => n.id))
    return g ? g.wires.filter((w) => ids.has(w.from.item) && ids.has(w.to.item)) : []
  }, [g, nodes])
  const tags = useMemo(() => new Map((g?.wires ?? []).map((w, i) => [w.id, `C${i + 1}`])), [g?.wires])
  const circuitWires = useMemo(() => shownWires.map((w) => ({ id: w.id, from: { node: w.from.item, pin: w.from.pin }, to: { node: w.to.item, pin: w.to.pin }, color: w.color, auto: w.auto })), [shownWires])

  // real Wokwi art loads in the background; redraw when it arrives
  useEffect(() => {
    let dead = false
    const tags = new Set(nodes.map((n) => WOKWI[n.smartId]?.tag).filter(Boolean))
    for (const t of tags) void loadWokwi(t as never).then(() => !dead && bump((x) => x + 1))
    return () => {
      dead = true
    }
  }, [nodes])

  const arranged = useMemo(() => arrange(nodes, circuitWires, saved, narrow), [nodes, circuitWires, saved, tick, narrow])
  const geoms = useMemo(() => {
    const m = new Map<string, CardGeom>()
    for (const n of nodes) m.set(n.id, cardGeom(n, arranged.facing[n.id] ?? 'left'))
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, arranged, tick])

  const anchorOf = useCallback(
    (node: string, pin: string): (Anchor & { x: number; y: number }) | undefined => {
      const gm = geoms.get(node)
      const p = arranged.pos[node]
      const a = gm?.pins.find((x) => x.name === pin)?.anchor
      if (!gm || !p || !a) return undefined
      return { x: p.x + a.x, y: p.y + a.y, out: a.out }
    },
    [geoms, arranged],
  )

  // ---- checks ----
  const checks = useMemo(() => (g ? checksFor(g, boardId) : []), [g, boardId])
  const problemPins = useMemo(() => new Set(checks.flatMap((c) => c.pins)), [checks])
  const hotItems = useMemo(() => new Set([...(focusCheck?.items ?? []), ...(focusItem ? [focusItem] : [])]), [focusCheck, focusItem])

  // ---- view: fit everything on screen ----
  const fit = useCallback(() => {
    const el = stage.current
    if (!el) return
    const r = el.getBoundingClientRect()
    let minX = Number.POSITIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    for (const n of nodes) {
      const p = arranged.pos[n.id]
      const gm = geoms.get(n.id)
      if (!p || !gm) continue
      minX = Math.min(minX, p.x)
      minY = Math.min(minY, p.y)
      maxX = Math.max(maxX, p.x + gm.w)
      maxY = Math.max(maxY, p.y + gm.h)
    }
    if (!Number.isFinite(minX)) return
    const small = window.innerWidth < 768
    const pad = small ? 14 : 40
    const bottomPad = small ? 80 : 20
    const sidePad = small ? 0 : panel ? 372 : 130
    const fitK = Math.min((r.width - pad * 2 - sidePad) / (maxX - minX), (r.height - pad * 2 - bottomPad) / (maxY - minY))
    // on a phone text must stay readable: never zoom out past 0.6, pan for the rest
    const k = Math.min(MAX_K, Math.max(small ? 0.6 : MIN_K, fitK))
    const w = (maxX - minX) * k
    const h = (maxY - minY) * k
    setView({ k, x: small && w > r.width ? pad - minX * k : (r.width - sidePad - w) / 2 - minX * k, y: small && h > r.height - bottomPad ? pad - minY * k : (r.height - bottomPad - h) / 2 - minY * k + (small ? 0 : 30) })
  }, [nodes, arranged, geoms, panel])
  const touched = useRef(false)
  useEffect(() => {
    if (tick && !touched.current) fit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick])
  const fitted = useRef(false)
  useEffect(() => {
    // fit once the art has had a moment to load, and again whenever the set of parts changes size a lot
    const t = setTimeout(
      () => {
        fit()
        fitted.current = true
      },
      fitted.current ? 0 : 350,
    )
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes.length])

  const toWorld = (cx: number, cy: number) => {
    const r = stage.current?.getBoundingClientRect()
    const v = viewRef.current
    return { x: (cx - (r?.left ?? 0) - v.x) / v.k, y: (cy - (r?.top ?? 0) - v.y) / v.k }
  }

  // ---- panning, pinching, wheel ----
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ d: number; k: number; cx: number; cy: number } | undefined>(undefined)
  const onBgDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-card],[data-wire],button')) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    moved.current = false
    setWireSel(undefined)
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }]
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), k: viewRef.current.k, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }
    }
  }
  const onBgMove = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId)
    if (!p) return
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (Math.abs(dx) + Math.abs(dy) > 1) {
      moved.current = true
      touched.current = true
    }
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      const nk = Math.min(MAX_K, Math.max(MIN_K, pinch.current.k * (d / pinch.current.d)))
      zoomAt(nk, (a.x + b.x) / 2, (a.y + b.y) / 2)
    } else if (pointers.current.size === 1) setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }))
  }
  const onBgUp = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return // the press started on a card, pin or wire
    pointers.current.delete(e.pointerId)
    pinch.current = undefined
    if (!moved.current) {
      setPending(undefined)
      pendingRef.current = undefined
      setHover(undefined)
    }
  }
  const zoomAt = (nk: number, cx: number, cy: number) => {
    const r = stage.current?.getBoundingClientRect()
    setView((v) => {
      const px = cx - (r?.left ?? 0)
      const py = cy - (r?.top ?? 0)
      const wx = (px - v.x) / v.k
      const wy = (py - v.y) / v.k
      return { k: nk, x: px - wx * nk, y: py - wy * nk }
    })
  }
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const on = (e: WheelEvent) => {
      e.preventDefault()
      const v = viewRef.current
      zoomAt(Math.min(MAX_K, Math.max(MIN_K, v.k * Math.exp(-e.deltaY * 0.0015))), e.clientX, e.clientY)
    }
    el.addEventListener('wheel', on, { passive: false })
    return () => el.removeEventListener('wheel', on)
  }, [])

  // ---- dragging a card ----
  const onCardDown = (e: React.PointerEvent, id: string) => {
    if ((e.target as HTMLElement).closest('[data-pin]')) return
    e.stopPropagation()
    const start = toWorld(e.clientX, e.clientY)
    const from = arranged.pos[id] ?? { x: 0, y: 0 }
    let did = false
    const move = (ev: PointerEvent) => {
      const w = toWorld(ev.clientX, ev.clientY)
      if (!did && Math.hypot(w.x - start.x, w.y - start.y) * viewRef.current.k < 4) return
      did = true
      setPos(id, { x: Math.round(from.x + w.x - start.x), y: Math.round(from.y + w.y - start.y) })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  // ---- making wires ----
  const connect = useCallback(
    (a: { node: string; pin: string }, b: { node: string; pin: string }) => {
      if (a.node === b.node) {
        say('A wire needs to go from one part to a different part.', true)
        return
      }
      let made = false
      edit((d) => {
        made = !!addWire(d, { item: a.node, pin: a.pin }, { item: b.node, pin: b.pin })
      })
      if (!made) say('Those two pins are already joined.', true)
    },
    [edit, say],
  )

  const onPinDown = (e: React.PointerEvent, node: string, pin: PinSpot) => {
    e.stopPropagation()
    e.preventDefault()
    setWireSel(undefined)
    const start = { x: e.clientX, y: e.clientY }
    const from = { node, pin: pin.name }
    let dragging = false
    const move = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return
      dragging = true
      const w = toWorld(ev.clientX, ev.clientY)
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-pin]') as HTMLElement | null
      setDrag({ from, at: w, over: el ? `${el.dataset.node}.${el.dataset.pin}` : undefined })
      setHover(undefined)
    }
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setDrag(undefined)
      if (dragging) {
        const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-pin]') as HTMLElement | null
        if (el?.dataset.node && el.dataset.pin) connect(from, { node: el.dataset.node, pin: el.dataset.pin })
        return
      }
      // a tap: first tap picks the pin, second tap on another pin joins them
      const p = pendingRef.current
      if (p && !(p.node === from.node && p.pin === from.pin)) {
        connect(p, from)
        pendingRef.current = undefined
        setPending(undefined)
        setHover(undefined)
      } else if (p) {
        pendingRef.current = undefined
        setPending(undefined)
        setHover(undefined)
      } else {
        pendingRef.current = from
        setPending(from)
        setHover({ text: pin.meta.friendly, detail: `${pin.meta.detail} Tap another pin to join them.`, x: ev.clientX, y: ev.clientY })
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const onPinHover = (e: React.PointerEvent | undefined, _node: string, pin: PinSpot) => {
    if (!e) return setHover((h) => (pending || drag ? h : undefined))
    if (e.pointerType === 'touch' || drag) return
    setHover({ text: pin.meta.friendly, detail: pin.meta.detail, x: e.clientX, y: e.clientY })
  }

  // ---- actions ----
  const runAuto = () => {
    let r: ReturnType<typeof autowireGarden> | undefined
    edit((d) => {
      r = autowireGarden(d, boardId)
    })
    if (!r) return
    setLast({ notes: r.notes, problems: r.problems })
    if (r.problems.length) setPanel(true)
    say(r.problems.length ? 'Wired what I could. Open Checks for the rest.' : r.notes.length ? `Wired everything. ${r.notes[0]}` : 'Everything is wired.', !!r.problems.length)
    setTimeout(fit, 60)
  }
  const doFix = (c: Check) => {
    if (!c.fix) return
    let line = ''
    edit((d) => {
      line = applyFix(d, boardId, c.fix?.action as never)
    })
    setLast({ notes: [], problems: [] })
    say(line || 'Fixed.')
    setTimeout(fit, 60)
  }
  const arrangeAll = () => {
    resetPos(nodes.map((n) => n.id))
    setTimeout(fit, 30)
  }
  const doClear = () => {
    edit((d) => clearWires(d, boardId))
    setLast({ notes: [], problems: [] })
    say('Cleared the wires. Undo brings them back.')
  }
  const wire = g?.wires.find((w) => w.id === wireSel?.id)
  const recolor = (color: string) => {
    if (!wire) return
    edit((d) => {
      const w = d.wires.find((x) => x.id === wire.id)
      if (w) w.color = color
    })
  }
  const removeWire = () => {
    if (!wire) return
    edit((d) => {
      d.wires = d.wires.filter((x) => x.id !== wire.id)
    })
    setWireSel(undefined)
  }

  // keys
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pending || wireSel) {
          setPending(undefined)
          pendingRef.current = undefined
          setHover(undefined)
          setWireSel(undefined)
        } else openBench(undefined)
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && wire) removeWire()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, wireSel, wire])

  if (!g) return null
  const boardItem = g.items.find((i) => i.id === boardId)
  const boardName = boardItem?.label ?? getSmart(boardItem?.thing ?? '')?.name ?? 'board'
  const hasParts = nodes.filter((n) => !n.board).length > 0
  const mine = circuitOf(g, boardId)
  const wiredCount = mine.wires.length

  // pad states by node
  const padState = (node: string): Record<string, PadState> => {
    const m: Record<string, PadState> = {}
    const gm = geoms.get(node)
    for (const p of gm?.pins ?? []) {
      const key = `${node}.${p.name}`
      m[p.name] = {
        wired: shownWires.some((w) => (w.from.item === node && w.from.pin === p.name) || (w.to.item === node && w.to.pin === p.name)),
        problem: problemPins.has(key) || (!!focusCheck && focusCheck.pins.includes(key)),
        pending: pending?.node === node && pending.pin === p.name,
        target: drag?.over === key,
      }
    }
    return m
  }

  const dragFrom = drag && anchorOf(drag.from.node, drag.from.pin)

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#EFE8D6]" role="dialog" aria-label="Cabling">
      {/* top bar */}
      <header className="pointer-events-auto z-30 flex flex-wrap items-center gap-2 border-b-2 border-ink bg-paper px-3 py-2 md:flex-nowrap">
        <div className="order-1 min-w-0 flex-1">
          <h2 className="truncate font-display text-xl leading-tight font-extrabold">Cabling</h2>
          <div className="truncate text-[11px] opacity-70">
            {boards.length > 1 ? (
              <select value={boardId} onChange={(e) => setBoardId(e.target.value)} className="rounded border border-ink bg-white px-1 py-0.5 text-[11px]" aria-label="Which board">
                {boards.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label ?? getSmart(b.thing)?.name}
                  </option>
                ))}
              </select>
            ) : (
              <>
                {boardName} · {wiredCount} {wiredCount === 1 ? 'wire' : 'wires'}
              </>
            )}
          </div>
        </div>
        <div className="order-3 flex w-full items-center gap-2 md:order-2 md:w-auto">
        <button type="button" onClick={runAuto} className="flex items-center gap-1.5 rounded-full border-2 border-ink bg-leaf px-3 py-1.5 text-sm font-bold text-paper shadow-[var(--shadow-tile)] active:translate-y-px" title="Pick pins and add whatever is missing">
          <MagicWandIcon size={18} weight="bold" /> Auto-wire
        </button>
        <button type="button" onClick={() => useFlashUi.getState().show(boardId)} className="flex items-center gap-1.5 rounded-full border-2 border-ink bg-white px-3 py-1.5 text-sm font-bold shadow-[var(--shadow-tile)] active:translate-y-px" title="Compile the program and upload it to the real board over USB" data-testid="bench-flash">
          <UsbIcon size={18} weight="bold" /> Send to my board
        </button>
        <IconBtn label="Undo" onClick={undo} icon={<ArrowCounterClockwiseIcon size={18} weight="bold" />} />
        <IconBtn label="Parts, pins and wiring (print or save as PDF)" onClick={() => useExportUi.getState().show()} icon={<PrinterIcon size={18} weight="bold" />} />
        <IconBtn label="Tidy up the layout" onClick={arrangeAll} icon={<SquaresFourIcon size={18} weight="bold" />} />
        <IconBtn label="Fit to screen" onClick={fit} icon={<CornersOutIcon size={18} weight="bold" />} />
        <IconBtn label="Remove all wires" onClick={doClear} icon={<TrashIcon size={18} weight="bold" />} disabled={!wiredCount} />
        </div>
        <button type="button" aria-label="Close the bench" onClick={() => openBench(undefined)} className="order-2 grid h-9 w-9 place-items-center rounded-full border-2 border-ink bg-ink text-paper md:order-3">
          <XIcon size={18} weight="bold" />
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
      {!narrow && wiredCount > 0 && <CableSchedule wires={shownWires} tags={tags} nodes={nodes} hot={hotWire} onHot={setHotWire} onPick={(id) => setWireSel({ id, x: LIST_POPOVER.x, y: LIST_POPOVER.y })} onRemove={(id) => edit((d) => void (d.wires = d.wires.filter((x) => x.id !== id)))} />}
      {/* stage */}
      <div
        ref={stage}
        className="relative min-h-0 flex-1 touch-none overflow-hidden"
        style={{
          backgroundImage: 'radial-gradient(circle, rgba(20,17,15,.16) 1.2px, transparent 1.4px)',
          backgroundSize: `${28 * view.k}px ${28 * view.k}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
        onPointerDown={onBgDown}
        onPointerMove={onBgMove}
        onPointerUp={onBgUp}
        onPointerCancel={onBgUp}
      >
        <div style={{ position: 'absolute', left: 0, top: 0, transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, transformOrigin: '0 0' }}>
          {/* wires sit under the cards' pins but above the cards, so they read as cables */}
          {nodes.map((n) => {
            const gm = geoms.get(n.id)
            const p = arranged.pos[n.id]
            if (!gm || !p) return null
            return <PartCard key={n.id} node={n} geom={gm} x={p.x} y={p.y} state={padState(n.id)} highlight={hotItems.has(n.id)} onCardDown={onCardDown} onPinDown={onPinDown} onPinHover={onPinHover} />
          })}
          <svg width="1" height="1" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none', zIndex: 2 }}>
            {shownWires.map((w, wi) => {
              const a = anchorOf(w.from.item, w.from.pin)
              const b = anchorOf(w.to.item, w.to.pin)
              if (!a || !b) return null
              const lane = ((wi % 9) - 4) * 8
              const { d, mid } = routeCable(a, a.out, b, b.out, lane)
              const sel = wireSel?.id === w.id
              const on = hotWire === w.id || sel
              const dim = (hotWire || wireSel) && !on
              const tag = tags.get(w.id)
              return (
                <g key={w.id} data-wire={w.id} opacity={dim ? 0.22 : 1} onPointerEnter={() => setHotWire(w.id)} onPointerLeave={() => setHotWire((h) => (h === w.id ? undefined : h))}>
                  {on && <path d={d} fill="none" stroke="#fff" strokeWidth={13} strokeLinecap="round" strokeLinejoin="round" />}
                  <path d={d} fill="none" stroke="#14110F" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" opacity={0.9} />
                  <path d={d} fill="none" stroke={w.color} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
                  <g transform={`translate(${mid.x} ${mid.y})`}>
                    <rect x={-17} y={-9} width={34} height={18} rx={9} fill="#FFFDF6" stroke="#14110F" strokeWidth={2} />
                    <text x={0} y={4} textAnchor="middle" fontSize={11} fontWeight={800} fontFamily="ui-monospace, monospace" fill="#14110F">
                      {tag}
                    </text>
                  </g>
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={22}
                    strokeLinecap="round"
                    style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      setWireSel({ id: w.id, x: e.clientX, y: e.clientY })
                      setPending(undefined)
                    }}
                  />
                </g>
              )
            })}
            {drag && dragFrom && (
              <path d={routeCable(dragFrom, dragFrom.out, drag.at, { x: dragFrom.out.x * -1, y: 0 }).d} fill="none" stroke="#1FBF5B" strokeWidth={5} strokeDasharray="10 7" strokeLinecap="round" />
            )}
          </svg>
        </div>

        {!hasParts && (
          <div className="pointer-events-none absolute inset-x-0 top-24 mx-auto max-w-sm rounded-2xl border-2 border-ink bg-paper p-4 text-center shadow-[var(--shadow-tile)]">
            <div className="font-display text-lg font-extrabold">Nothing to wire yet</div>
            <p className="text-sm opacity-80">Place a sensor, pump or light in the garden and it shows up here on its own.</p>
          </div>
        )}
        {hasParts && wiredCount === 0 && (
          <div className="pointer-events-none absolute inset-x-0 top-3 mx-auto w-fit max-w-[92%] rounded-full border-2 border-ink bg-paper px-4 py-1.5 text-center text-xs shadow-[var(--shadow-tile)]">
            Drag from one pin to another to make a wire, or press <b>Auto-wire</b>.
          </div>
        )}

        {/* hover / pending tooltip */}
        {hover && (
          <div className="pointer-events-none fixed z-40 max-w-[240px] rounded-xl border-2 border-ink bg-ink px-2.5 py-1.5 text-paper shadow-lg" style={{ left: Math.min(hover.x + 14, window.innerWidth - 250), top: Math.max(8, hover.y - 62) }}>
            <div className="font-mono text-xs font-bold">{hover.text}</div>
            <div className="text-[11px] opacity-80">{hover.detail}</div>
          </div>
        )}

        <ChecksPanel checks={checks} notes={last.notes} problems={last.problems} open={panel} onToggle={() => setPanel((o) => !o)} onFix={doFix} onFocus={setFocusCheck} focus={focusCheck?.id} hasParts={hasParts} />

        {pending && (
          <div className="pointer-events-none absolute inset-x-0 bottom-24 mx-auto w-fit rounded-full border-2 border-ink bg-sun px-4 py-1.5 text-sm font-bold shadow-[var(--shadow-tile)] md:bottom-4">Joining {pending.pin}: now tap another pin</div>
        )}

        {/* wire popover */}
        {wire && wireSel && (
          <div className="fixed z-40 flex flex-col gap-2 rounded-2xl border-2 border-ink bg-paper p-2.5 shadow-[var(--shadow-tile)]" style={{ left: Math.min(Math.max(8, wireSel.x - 100), window.innerWidth - 220), top: Math.min(Math.max(8, wireSel.y + 12), window.innerHeight - 140) }} onPointerDown={(e) => e.stopPropagation()}>
            <div className="text-xs font-semibold opacity-70">
              {colorName(wire.color)} wire · {wire.auto ? 'auto-wired' : 'by hand'}
            </div>
            <div className="flex gap-1.5">
              {COLOR_CHOICES.map((c) => (
                <button key={c.value} type="button" aria-label={c.name} onClick={() => recolor(c.value)} className="h-7 w-7 rounded-full border-2 border-ink" style={{ background: c.value, outline: wire.color.toLowerCase() === c.value.toLowerCase() ? '3px solid #1FBF5B' : undefined, outlineOffset: 1 }} />
              ))}
            </div>
            <button type="button" onClick={removeWire} className="flex items-center justify-center gap-1 rounded-full border-2 border-ink bg-bloom/20 px-3 py-1 text-sm font-semibold">
              <TrashIcon size={16} /> Delete wire
            </button>
          </div>
        )}
      </div>
      </div>
    </div>
  )
}

/** where the cable popover opens when a cable is picked from the list */
const LIST_POPOVER = { x: 340, y: 160 }

function CableSchedule({ wires, tags, nodes, hot, onHot, onPick, onRemove }: { wires: Wire[]; tags: Map<string, string>; nodes: CNode[]; hot?: string; onHot: (id?: string) => void; onPick: (id: string) => void; onRemove: (id: string) => void }) {
  const labels = new Map(nodes.map((n) => [n.id, n.label]))
  const name = (id: string) => labels.get(id) ?? id
  return (
    <aside className="flex w-72 shrink-0 flex-col border-r-2 border-ink bg-paper" aria-label="Cable list">
      <div className="border-b-2 border-ink/20 px-3 py-2">
        <div className="font-display text-sm font-extrabold">Cables</div>
        <div className="text-[11px] opacity-60">{wires.length} in this build. Hover one to find it in the diagram.</div>
      </div>
      <ul className="min-h-0 flex-1 overflow-auto">
        {wires.map((w) => (
          <li key={w.id} onPointerEnter={() => onHot(w.id)} onPointerLeave={() => onHot(undefined)} className={`group flex items-center gap-2 border-b border-ink/10 px-3 py-1.5 text-xs ${hot === w.id ? 'bg-sun/40' : ''}`}>
            <span className="rounded-full border-2 border-ink bg-white px-1.5 font-mono text-[10px] font-extrabold">{tags.get(w.id)}</span>
            <span className="h-3 w-3 shrink-0 rounded-sm border border-ink" style={{ background: w.color }} title={colorName(w.color)} />
            <button type="button" className="min-w-0 flex-1 text-left leading-tight" onClick={() => onPick(w.id)}>
              <span className="block truncate font-semibold">{name(w.from.item)} · {w.from.pin}</span>
              <span className="block truncate opacity-70">to {name(w.to.item)} · {w.to.pin}</span>
            </button>
            <button type="button" aria-label={`Remove cable ${tags.get(w.id)}`} onClick={() => onRemove(w.id)} className="rounded-full p-1 opacity-0 group-hover:opacity-100 hover:bg-bloom/20">
              <TrashIcon size={14} />
            </button>
          </li>
        ))}
      </ul>
    </aside>
  )
}

function IconBtn({ label, icon, onClick, disabled }: { label: string; icon: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className="grid h-9 w-9 place-items-center rounded-full border-2 border-ink bg-white disabled:opacity-40">
      {icon}
    </button>
  )
}
