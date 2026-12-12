'use client'
import { ArrowsClockwiseIcon, CopySimpleIcon, TrashIcon, XIcon } from '@phosphor-icons/react'
import { copySelection, deleteSelection, describeIds, duplicateSelection, rotateSelection } from '@/lib/input/actions'
import { pretty } from '@/lib/input/keymap'
import { useUi } from '@/lib/input/ui'
import { useGarden } from '@/lib/store'

/** the rubber band while you drag to select */
export function BoxOverlay() {
  const b = useUi((s) => s.box)
  if (!b) return null
  return <div className="pointer-events-none fixed z-40 rounded-md border-2 border-dashed border-leaf bg-leaf/15" style={{ left: b.x0, top: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 }} data-testid="box-select" />
}

/** when several things are selected: what you can do with all of them */
export function MultiBar() {
  const n = useGarden((s) => s.selection.length)
  const g = useGarden((s) => s.garden)
  const ids = useGarden((s) => s.selection)
  const select = useGarden((s) => s.select)
  if (n < 2 || !g) return null
  const btn = 'flex min-h-10 items-center gap-1 rounded-full border-2 border-ink bg-white px-3 py-1 text-xs font-bold md:min-h-0'
  return (
    <div data-testid="multi-bar" className="pointer-events-auto fixed top-20 left-1/2 z-30 flex w-max max-w-[94vw] -translate-x-1/2 items-center gap-1.5 rounded-3xl border-2 border-ink bg-paper py-1.5 pr-1.5 pl-4 shadow-[var(--shadow-tile)]">
      <span className="mr-1 text-sm font-semibold">
        <b>{n}</b> selected <span className="hidden opacity-60 sm:inline">· {describeIds(ids)}</span>
      </span>
      <button type="button" className={btn} title={`Turn (R)`} onClick={() => rotateSelection(Math.PI / 2)}>
        <ArrowsClockwiseIcon size={14} weight="bold" /> Turn
      </button>
      <button type="button" className={btn} title={`Duplicate (${pretty('Mod+D')})`} onClick={() => duplicateSelection()}>
        <CopySimpleIcon size={14} weight="bold" /> Duplicate
      </button>
      <button type="button" className={`${btn} hidden sm:flex`} title={`Copy (${pretty('Mod+C')})`} onClick={() => copySelection()}>
        Copy
      </button>
      <button type="button" className={`${btn} bg-bloom/20`} title="Delete (Del)" onClick={() => deleteSelection()}>
        <TrashIcon size={14} weight="bold" /> Delete
      </button>
      <button type="button" aria-label="Deselect" className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-paper" onClick={() => select(undefined)}>
        <XIcon size={12} weight="bold" />
      </button>
    </div>
  )
}
