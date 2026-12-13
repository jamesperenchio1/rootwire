'use client'
/**
 * On-screen controls for walking, for anyone who does not know WASD: hold a button to move or turn, one button
 * to go back to where you started. They feed `useWalk().pad`, which the first-person rig reads next to the keys.
 */
import { ArrowBendUpLeftIcon, ArrowClockwiseIcon, ArrowCounterClockwiseIcon, CaretDownIcon, CaretUpIcon, ArrowFatLeftIcon, ArrowFatRightIcon, ArrowFatUpIcon, ArrowFatDownIcon } from '@phosphor-icons/react'
import { entryPose, useWalk } from '@/lib/walk'
import { useGarden } from '@/lib/store'

type Axis = 'fwd' | 'side' | 'turn' | 'tilt'

function Hold({ axis, value, label, children, testid }: { axis: Axis; value: number; label: string; children: React.ReactNode; testid: string }) {
  const set = useWalk((s) => s.setPad)
  const on = () => set({ [axis]: value })
  const off = () => set({ [axis]: 0 })
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-testid={testid}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        on()
      }}
      onPointerUp={off}
      onPointerCancel={off}
      onLostPointerCapture={off}
      onContextMenu={(e) => e.preventDefault()}
      className="pointer-events-auto flex h-12 w-12 touch-none items-center justify-center rounded-2xl border-2 border-ink bg-paper/95 shadow-[var(--shadow-tile)] select-none active:bg-sprout"
    >
      {children}
    </button>
  )
}

export function WalkPad() {
  const back = () => {
    const g = useGarden.getState().garden
    if (g) useWalk.getState().setPose(entryPose(g))
  }
  return (
    <div data-testid="walk-pad" className="pointer-events-none absolute inset-x-0 bottom-[7.2rem] flex items-end justify-between px-3 md:bottom-6">
      <div className="grid grid-cols-3 gap-1" role="group" aria-label="Move">
        <span />
        <Hold axis="fwd" value={1} label="Walk forward" testid="pad-forward">
          <ArrowFatUpIcon size={22} weight="fill" />
        </Hold>
        <span />
        <Hold axis="side" value={-1} label="Step left" testid="pad-left">
          <ArrowFatLeftIcon size={22} weight="fill" />
        </Hold>
        <Hold axis="fwd" value={-1} label="Walk backward" testid="pad-back">
          <ArrowFatDownIcon size={22} weight="fill" />
        </Hold>
        <Hold axis="side" value={1} label="Step right" testid="pad-right">
          <ArrowFatRightIcon size={22} weight="fill" />
        </Hold>
      </div>
      <div className="flex flex-col items-end gap-1.5" role="group" aria-label="Look">
        <button type="button" data-testid="pad-reset" onClick={back} className="pointer-events-auto flex min-h-10 items-center gap-1.5 rounded-full border-2 border-ink bg-paper px-3 py-1 text-xs font-bold shadow-[var(--shadow-tile)]">
          <ArrowBendUpLeftIcon size={15} weight="bold" /> Back to start
        </button>
        <div className="flex gap-1">
          <Hold axis="turn" value={-1} label="Turn left" testid="pad-turn-left">
            <ArrowCounterClockwiseIcon size={22} weight="bold" />
          </Hold>
          <div className="flex flex-col gap-1">
            <Hold axis="tilt" value={-1} label="Look up" testid="pad-look-up">
              <CaretUpIcon size={20} weight="bold" />
            </Hold>
            <Hold axis="tilt" value={1} label="Look down" testid="pad-look-down">
              <CaretDownIcon size={20} weight="bold" />
            </Hold>
          </div>
          <Hold axis="turn" value={1} label="Turn right" testid="pad-turn-right">
            <ArrowClockwiseIcon size={22} weight="bold" />
          </Hold>
        </div>
      </div>
    </div>
  )
}
