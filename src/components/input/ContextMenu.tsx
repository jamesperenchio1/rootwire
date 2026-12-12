'use client'
import {
  ArrowArcLeftIcon,
  ArrowsClockwiseIcon,
  ArrowsInIcon,
  ClipboardTextIcon,
  CircuitryIcon,
  CopyIcon,
  CopySimpleIcon,
  DropIcon,
  InfoIcon,
  MagnifyingGlassPlusIcon,
  PlusIcon,
  PuzzlePieceIcon,
  ScissorsIcon,
  SelectionAllIcon,
  TrashIcon,
  ArrowsLeftRightIcon,
  PaletteIcon,
  CubeIcon,
} from '@phosphor-icons/react'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { getSmart } from '@/catalog/smart'
import { getThing } from '@/catalog/things'
import { copySelection, deleteSelection, duplicateSelection, frame, pasteAt, rotateSelection, selectAll } from '@/lib/input/actions'
import { pretty } from '@/lib/input/keymap'
import { useUi } from '@/lib/input/ui'
import { flipPipe } from '@/lib/pipes'
import { isSource, isTarget } from '@/lib/pipes'
import { useGarden } from '@/lib/store'
import { benchBoardFor } from '@/lib/wiring/circuit'

interface Row {
  label: string
  icon: ReactNode
  key?: string
  danger?: boolean
  disabled?: boolean
  run: () => void
}
type Entry = Row | 'sep' | { looks: { id: string; name: string; swatch: string }[]; current?: string; id: string }

export function ContextMenu() {
  const menu = useUi((s) => s.menu)
  const close = useUi((s) => s.closeMenu)
  const clip = useUi((s) => s.clip)
  const g = useGarden((s) => s.garden)
  const view = useGarden((s) => s.view)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number }>()
  const [hot, setHot] = useState(0)

  useLayoutEffect(() => {
    if (!menu || !ref.current) return setPos(undefined)
    const r = ref.current.getBoundingClientRect()
    setPos({ x: Math.max(8, Math.min(menu.x, window.innerWidth - r.width - 8)), y: Math.max(8, Math.min(menu.y, window.innerHeight - r.height - 8)) })
    setHot(0)
  }, [menu])

  useEffect(() => {
    if (!menu) return
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    const off = () => close()
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('wheel', off, { passive: true })
    window.addEventListener('resize', off)
    window.addEventListener('blur', off)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('wheel', off)
      window.removeEventListener('resize', off)
      window.removeEventListener('blur', off)
    }
  }, [menu, close])

  const entries: Entry[] = []
  const t = menu?.target
  const s = useGarden.getState()
  const done = (fn: () => void) => () => {
    close()
    fn()
  }
  if (menu && g && t) {
    if (t.kind === 'item') {
      const sel = s.selection.includes(t.id) ? s.selection : [t.id]
      const it = g.items.find((i) => i.id === t.id)
      const multi = sel.length > 1
      const sm = it ? getSmart(it.thing) : undefined
      const th = it ? getThing(it.thing) : undefined
      entries.push({ label: 'Turn 90°', icon: <ArrowsClockwiseIcon size={18} />, key: 'R', run: done(() => rotateSelection(Math.PI / 2)) })
      entries.push({ label: multi ? `Duplicate ${sel.length}` : 'Duplicate', icon: <CopySimpleIcon size={18} />, key: pretty('Mod+D'), run: done(duplicateSelection) })
      entries.push({ label: 'Copy', icon: <CopyIcon size={18} />, key: pretty('Mod+C'), run: done(() => copySelection()) })
      entries.push({ label: 'Cut', icon: <ScissorsIcon size={18} />, key: pretty('Mod+X'), run: done(() => copySelection(true)) })
      if (clip) entries.push({ label: 'Paste here', icon: <ClipboardTextIcon size={18} />, key: pretty('Mod+V'), run: done(() => pasteAt(menu.at.x, menu.at.z)) })
      entries.push('sep')
      if (!multi && it) {
        entries.push({ label: 'Zoom to it', icon: <MagnifyingGlassPlusIcon size={18} />, key: 'F', run: done(() => frame([it.id])) })
        if (it.thing === 'plant' && it.plantId) entries.push({ label: 'About this plant', icon: <InfoIcon size={18} />, key: 'Enter', run: done(() => useUi.getState().setInfo(it.plantId)) })
        if (sm && benchBoardFor(g, it.id)) entries.push({ label: 'Wire it', icon: <CircuitryIcon size={18} />, key: 'K', run: done(() => s.openBench(benchBoardFor(g, it.id))) })
        const board = sm?.isBoard ? it.id : sm?.role === 'box' ? g.items.find((i) => i.parent === it.id && getSmart(i.thing)?.isBoard)?.id : undefined
        if (board) entries.push({ label: 'Brain (puzzle blocks)', icon: <PuzzlePieceIcon size={18} />, run: done(() => s.openBrain(board)) })
        if (isSource(g, it) || isTarget(g, it)) entries.push({ label: isSource(g, it) ? 'Connect water from here' : 'Connect water to here', icon: <DropIcon size={18} />, key: 'N', run: done(() => (isSource(g, it) ? s.connect({ from: { item: it.id } }) : s.connect({}))) })
        if (th && th.looks.length > 1) entries.push({ looks: th.looks, current: it.look ?? th.looks[0]?.id, id: it.id })
      }
      entries.push('sep')
      entries.push({ label: multi ? `Delete ${sel.length}` : 'Delete', icon: <TrashIcon size={18} />, key: 'Del', danger: true, run: done(deleteSelection) })
    } else if (t.kind === 'pipe') {
      const id = t.id
      entries.push({ label: 'Pipe options', icon: <CubeIcon size={18} />, run: done(() => s.selectPipe(id)) })
      entries.push({
        label: 'Flip direction',
        icon: <ArrowsLeftRightIcon size={18} />,
        run: done(() =>
          s.edit((d) => {
            const p = d.pipes.find((q) => q.id === id)
            if (p) flipPipe(p)
          }),
        ),
      })
      entries.push('sep')
      entries.push({ label: 'Delete pipe', icon: <TrashIcon size={18} />, key: 'Del', danger: true, run: done(() => (s.selectPipe(id), deleteSelection())) })
    } else {
      entries.push({ label: 'Paste here', icon: <ClipboardTextIcon size={18} />, key: pretty('Mod+V'), disabled: !clip, run: done(() => pasteAt(menu.at.x, menu.at.z)) })
      entries.push({ label: 'Add something here…', icon: <PlusIcon size={18} />, key: pretty('Mod+K'), run: done(() => useUi.getState().setQuick({ at: menu.at })) })
      entries.push('sep')
      entries.push({ label: 'Select everything', icon: <SelectionAllIcon size={18} />, key: pretty('Mod+A'), run: done(selectAll) })
      entries.push({ label: 'See the whole garden', icon: <ArrowsInIcon size={18} />, key: 'F', run: done(() => frame(undefined)) })
      entries.push({ label: view === '3d' ? 'Top-down 2D view' : '3D view', icon: <CubeIcon size={18} />, key: 'T', run: done(() => s.setView(view === '3d' ? '2d' : '3d')) })
      entries.push({ label: 'Undo', icon: <ArrowArcLeftIcon size={18} />, key: pretty('Mod+Z'), disabled: !s.past.length, run: done(() => s.undo()) })
    }
  }
  const rows = entries.filter((e): e is Row => typeof e === 'object' && 'run' in e && !e.disabled)

  useEffect(() => {
    if (!menu) return
    const on = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        e.stopPropagation()
        setHot((h) => (h + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % Math.max(1, rows.length))
      } else if (e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        rows[hot]?.run()
      }
    }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  })

  if (!menu || !entries.length) return null
  let ri = -1
  return (
    <div
      ref={ref}
      role="menu"
      data-testid="context-menu"
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[60] w-60 rounded-2xl border-2 border-ink bg-paper p-1.5 text-sm shadow-[var(--shadow-tile)]"
      style={{ left: pos?.x ?? menu.x, top: pos?.y ?? menu.y, visibility: pos ? 'visible' : 'hidden' }}
    >
      {entries.map((e, i) => {
        if (e === 'sep') return <div key={`sep${i}`} className="my-1 h-0.5 rounded bg-ink/15" />
        if ('looks' in e)
          return (
            <div key="looks" className="flex items-center gap-1.5 px-2 py-1.5">
              <PaletteIcon size={18} />
              <span className="mr-1 font-semibold">Look</span>
              {e.looks.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  title={l.name}
                  aria-label={l.name}
                  onClick={() => {
                    close()
                    s.edit((d) => {
                      const x = d.items.find((q) => q.id === e.id)
                      if (x) x.look = l.id
                    })
                  }}
                  className="h-6 w-6 rounded-full border-2 border-ink"
                  style={{ background: l.swatch, outline: e.current === l.id ? '3px solid #1FBF5B' : undefined, outlineOffset: 1 }}
                />
              ))}
            </div>
          )
        const idx = e.disabled ? -1 : ++ri
        return (
          <button
            key={e.label}
            type="button"
            role="menuitem"
            disabled={e.disabled}
            onMouseEnter={() => idx >= 0 && setHot(idx)}
            onClick={e.run}
            className={`flex min-h-10 w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left font-semibold md:min-h-0 ${e.disabled ? 'opacity-40' : idx === hot ? (e.danger ? 'bg-bloom/25' : 'bg-sprout/60') : ''} ${e.danger ? 'text-bloom' : ''}`}
          >
            {e.icon}
            <span className="flex-1">{e.label}</span>
            {e.key && <kbd className="font-mono text-[10px] opacity-60">{e.key}</kbd>}
          </button>
        )
      })}
    </div>
  )
}
