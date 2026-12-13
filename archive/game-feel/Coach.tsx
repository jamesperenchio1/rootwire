'use client'
/**
 * "What now?": one friendly card, bottom left, that looks at the garden and says the next sensible thing to do, with
 * a button that does it. It steps aside while you are placing, inspecting or walking, and can be put away for good.
 */
import { CaretRightIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { getSmart } from '@/catalog/smart'
import { startSim } from '@/lib/play'
import { useSim } from '@/lib/sim'
import { useGarden, type Tab } from '@/lib/store'
import { useWalk } from '@/lib/walk'
import type { Garden } from '@/model/garden'

const KEY = 'rootwire.coach.off'

export interface Step {
  id: string
  title: string
  body: string
  action: string
  /** open a sidebar tab, or run something */
  tab?: Tab
  run?: 'play'
}

/** the one next thing worth doing in this garden (pure, so it can be tested) */
export function nextStep(g: Garden, playing: boolean): Step {
  const top = g.items.filter((i) => !i.parent)
  const plants = g.items.filter((i) => i.thing === 'plant')
  const holders = top.filter((i) => i.thing !== 'plant' && !getSmart(i.thing) && !/^(fence|path|bench|shelf|wall)/.test(i.thing))
  const smart = g.items.filter((i) => !!getSmart(i.thing))
  if (plants.length === 0 && holders.length === 0)
    return { id: 'bed', title: 'Start with somewhere to grow', body: 'Pick a bed or a pot, then click on the ground where you want it. You will see a preview first.', action: 'Choose a bed or pot', tab: 'beds' }
  if (plants.length === 0)
    return { id: 'plant', title: 'Plant something', body: 'Pick a plant, then click inside a bed or pot to put it there. Green means it fits, red means it will not.', action: 'Choose a plant', tab: 'plants' }
  if (g.pipes.length === 0 && smart.length === 0)
    return { id: 'water', title: 'Give it water', body: 'Add a tank or tap and pipe it to your beds, so the plants are not left to the weather.', action: 'Open water', tab: 'water' }
  if (!playing) return { id: 'play', title: 'See it come alive', body: 'Press play to watch time pass: plants grow, water flows and anything you wired reacts.', action: 'Play my garden', run: 'play' }
  if (smart.length === 0)
    return { id: 'smart', title: 'Make it smart', body: 'Add a controller and a sensor from Smart parts, then wire them up on the bench so it can water by itself.', action: 'Open smart parts', tab: 'smart' }
  return { id: 'done', title: 'Keep building', body: 'Click anything to inspect it up close, add more plants, or ask the assistant for ideas.', action: 'Add more plants', tab: 'plants' }
}

export function Coach() {
  const garden = useGarden((s) => s.garden)
  const placing = useGarden((s) => s.placing)
  const selected = useGarden((s) => s.selected)
  const tab = useGarden((s) => s.tab)
  const openTab = useGarden((s) => s.openTab)
  const running = useSim((s) => s.running)
  const walking = useWalk((s) => s.on)
  const focus = useWalk((s) => s.focus)
  const [off, setOff] = useState(true)
  useEffect(() => setOff(localStorage.getItem(KEY) === '1'), [])
  if (off || !garden || placing || walking || focus || selected || tab) return null
  const step = nextStep(garden, running)
  const go = () => {
    if (step.run === 'play') void startSim()
    else if (step.tab) openTab(step.tab)
  }
  return (
    <div className="pointer-events-auto fixed bottom-3 left-3 z-20 hidden w-72 flex-col gap-1.5 rounded-2xl border-2 border-ink bg-paper/95 p-3 shadow-[var(--shadow-tile)] md:flex" data-testid="coach" data-step={step.id}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <span className="font-mono text-[10px] uppercase opacity-60">What now?</span>
          <b className="font-display block text-sm leading-tight">{step.title}</b>
        </div>
        <button
          type="button"
          aria-label="Hide tips"
          title="Hide tips"
          onClick={() => {
            localStorage.setItem(KEY, '1')
            setOff(true)
          }}
          className="rounded-full border-2 border-ink bg-white p-1"
        >
          <XIcon size={11} weight="bold" />
        </button>
      </div>
      <p className="text-xs leading-snug">{step.body}</p>
      {(
        <button type="button" onClick={go} className="flex items-center justify-center gap-1 rounded-full border-2 border-ink bg-sprout px-3 py-1.5 text-xs font-bold">
          {step.action} <CaretRightIcon size={12} weight="bold" />
        </button>
      )}
    </div>
  )
}
