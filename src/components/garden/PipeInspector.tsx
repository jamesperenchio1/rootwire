'use client'
import { ArrowsLeftRightIcon, DropIcon, FlowArrowIcon, GitForkIcon, SprayBottleIcon, TrashIcon, GearSixIcon, XIcon } from '@phosphor-icons/react'
import { getPipeType, PICKER_GROUPS } from '@/catalog/pipes'
import { describePipe, nameOfItem } from '@/lib/connect'
import { isSource, isTarget, itemOf } from '@/lib/pipes'
import { addDrippers, addFitting, deletePipe, flipPipe, pipeLength, removeBend, removeFitting, retypePipe, splitAtTee } from '@/lib/pipes'
import { useGarden } from '@/lib/store'
import { useWater } from '@/lib/useWater'
import type { Pipe } from '@/model/garden'

const FIT_NAME: Record<string, string> = { tee: 'Tee', valve: 'Valve', dripper: 'Dripper', elbow: 'Elbow', 'end-cap': 'End cap' }

/** shows while the Connect water tool is on */
export function ConnectBar() {
  const c = useGarden((s) => s.connecting)
  const connect = useGarden((s) => s.connect)
  if (!c) return null
  return (
    <div className="pointer-events-auto fixed top-20 left-1/2 z-30 flex w-max max-w-[94vw] -translate-x-1/2 items-center gap-2 rounded-3xl border-2 border-ink bg-ink py-1.5 pr-1.5 pl-4 text-sm font-semibold text-paper shadow-[var(--shadow-tile)]">
      <span>
        {c.from ? (
          <>
            Now tap <b className="text-sprout">where the water goes</b>: a bed, pot, plant or tank
          </>
        ) : (
          <>
            Tap <b className="text-amber-300">where the water starts</b>: a tap, tank, pump, or a pipe
          </>
        )}
      </span>
      <button type="button" onClick={() => connect(undefined)} className="flex min-h-10 shrink-0 items-center gap-1 rounded-full bg-paper px-3 py-1 text-xs text-ink md:min-h-0">
        <XIcon size={12} weight="bold" /> {c.from ? 'Cancel' : 'Done'}
      </button>
    </div>
  )
}

/** "Connect water" in the inspector of a tank, pump, tap, bed... (nothing for items without water ports) */
export function ConnectWaterButton({ itemId }: { itemId: string }) {
  const g = useGarden((s) => s.garden)
  const connect = useGarden((s) => s.connect)
  const it = g ? itemOf(g, itemId) : undefined
  if (!g || !it) return null
  const src = isSource(g, it)
  if (!src && !isTarget(g, it)) return null
  return (
    <button
      type="button"
      onClick={() => (src ? connect({ from: { item: itemId } }) : connect({}))}
      className="flex items-center justify-center gap-1.5 rounded-full border-2 border-ink bg-sky-200 px-3 py-1.5 text-sm font-semibold shadow-[var(--shadow-tile)]"
    >
      <DropIcon size={16} weight="fill" /> {src ? 'Connect water from here' : 'Connect water to here'}
    </button>
  )
}

export function PipeInspector() {
  const g = useGarden((s) => s.garden)
  const id = useGarden((s) => s.selectedPipe)
  const edit = useGarden((s) => s.edit)
  const selectPipe = useGarden((s) => s.selectPipe)
  const say = useGarden((s) => s.say)
  const water = useWater(g)
  const pipe = g?.pipes.find((p) => p.id === id)
  if (!g || !pipe) return null
  const type = getPipeType(pipe.kind)
  const res = water?.pipes[pipe.id]
  const upd = (fn: (p: Pipe) => void) =>
    edit((d) => {
      const p = d.pipes.find((q) => q.id === pipe.id)
      if (p) fn(p)
    })
  const len = pipeLength(pipe)
  const btn = 'flex items-center justify-center gap-1.5 rounded-full border-2 border-ink bg-white px-3 py-1.5 text-sm font-semibold hover:bg-sprout/40'
  const warnings = (water?.warnings ?? []).filter((w) => !!type && w.toLowerCase().includes(type.name.toLowerCase().split(' ')[0] ?? '##')).slice(0, 2)
  const waters = Object.entries(res?.delivers ?? {}).filter(([, v]) => v > 0.005)

  return (
    <aside className="pointer-events-auto fixed inset-x-0 bottom-[4.1rem] z-30 flex max-h-[55dvh] flex-col gap-3 overflow-y-auto rounded-t-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)] md:top-20 md:right-3 md:bottom-auto md:left-auto md:max-h-[calc(100dvh-6rem)] md:w-72 md:rounded-2xl">
      <button type="button" aria-label="Close" onClick={() => selectPipe(undefined)} className="absolute top-2 right-2 z-10 flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-paper md:top-3 md:right-3 md:h-7 md:w-7">
        <XIcon size={12} weight="bold" />
      </button>
      <div className="pr-6">
        <div className="flex items-center gap-2">
          <span className="h-3 w-8 rounded-full border-2 border-ink" style={{ background: type?.color }} />
          <h3 className="font-display text-xl leading-tight font-extrabold">{type?.name ?? 'Pipe'}</h3>
        </div>
        <div className="mt-1 text-sm">{describePipe(g, pipe.id)}</div>
        <div className="font-mono text-xs opacity-60">
          {len.toFixed(1)} m long · {type?.innerMm} mm inside
        </div>
      </div>

      <div className="rounded-xl border-2 border-ink bg-white p-2 text-sm">
        <div className="flex items-center gap-1.5 font-semibold">
          <FlowArrowIcon size={16} weight="bold" /> {res && res.inLpm > 0.01 ? `About ${res.inLpm.toFixed(res.inLpm < 1 ? 2 : 1)} L a minute` : 'No water moving'}
        </div>
        {res && res.inLpm > 0.01 ? (
          <div className="text-xs opacity-70">
            with every pump on and tap open · {res.startBar.toFixed(1)} bar at the start
          </div>
        ) : (
          <div className="text-xs opacity-70">Check it starts at a tap, tank or pump, and that the arrows point the way the water should go.</div>
        )}
        {waters.length > 0 && (
          <ul className="mt-1 text-xs">
            {waters.slice(0, 4).map(([k, v]) => (
              <li key={k} className="flex items-center gap-1">
                <DropIcon size={12} weight="fill" className="text-sky-600" /> {nameOfItem(g, k, false)}: {v < 1 ? v.toFixed(2) : v.toFixed(1)} L/min
              </li>
            ))}
          </ul>
        )}
        {warnings.map((w) => (
          <div key={w} className="mt-1 rounded-lg bg-bloom/20 p-1.5 text-xs">
            {w}
          </div>
        ))}
      </div>

      <button
        type="button"
        className={btn}
        onClick={() => {
          upd((p) => flipPipe(p))
          say('Direction flipped. The arrows show which way the water goes.')
        }}
      >
        <ArrowsLeftRightIcon size={16} weight="bold" /> Flip direction
      </button>

      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">What is it made of?</span>
        {PICKER_GROUPS.map((grp) => (
          <div key={grp.label} className="flex flex-col gap-1">
            {grp.ids.map((tid) => {
              const t = getPipeType(tid)
              if (!t) return null
              const on = pipe.kind === tid
              return (
                <button
                  key={tid}
                  type="button"
                  onClick={() => {
                    upd((p) => void retypePipe(p, tid))
                  }}
                  className={`flex items-center gap-2 rounded-xl border-2 border-ink p-1.5 text-left ${on ? 'bg-ink text-paper' : 'bg-white hover:bg-sprout/30'}`}
                >
                  <span className="flex w-10 shrink-0 justify-center">
                    <span className="rounded-full border border-ink" style={{ background: t.color, width: 36, height: Math.max(5, Math.round(t.drawM * 300)) }} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs leading-tight font-bold">{t.name}</span>
                    <span className={`block text-[11px] leading-tight ${on ? 'opacity-80' : 'opacity-60'}`}>{t.hint}</span>
                  </span>
                </button>
              )
            })}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          className={btn}
          onClick={() => {
            let branch = ''
            edit((d) => {
              branch = splitAtTee(d, pipe.id, 0.5)?.branch.id ?? ''
            })
            if (branch) {
              useGarden.getState().selectPipe(branch)
              say('Tee added. Drag the white dot at the end of the new branch onto a bed.')
            }
          }}
        >
          <GitForkIcon size={16} weight="bold" /> Tee
        </button>
        <button
          type="button"
          className={btn}
          onClick={() => {
            edit((d) => void addFitting(d, pipe.id, 'valve', 0.5))
            say('Valve added in the middle of the pipe.')
          }}
        >
          <GearSixIcon size={16} weight="bold" /> Valve
        </button>
        <button
          type="button"
          className={btn}
          onClick={() => {
            let n = 0
            edit((d) => {
              n = addDrippers(d, pipe.id, 4)
            })
            say(n ? 'Added 4 drippers near the end.' : 'Too short for drippers.', !n)
          }}
        >
          <SprayBottleIcon size={16} weight="bold" /> Drippers
        </button>
      </div>
      <p className="text-[11px] opacity-60">Tap the pipe again to add a bend. Drag the yellow dots to move bends, the white dot to move an end.</p>

      {(pipe.fittings.length > 0 || pipe.bends.length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {pipe.fittings.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => edit((d) => removeFitting(d, pipe.id, f.id))}
              className="flex items-center gap-1 rounded-full border-2 border-ink bg-white px-2 py-0.5 text-xs font-semibold"
              title="Remove"
            >
              {FIT_NAME[f.kind]} <XIcon size={10} weight="bold" />
            </button>
          ))}
          {pipe.bends.length > 0 && pipe.auto === false && (
            <button
              type="button"
              onClick={() => upd((p) => void removeBend(p, p.bends.length - 1))}
              className="rounded-full border-2 border-ink bg-white px-2 py-0.5 text-xs font-semibold"
            >
              Remove last bend
            </button>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          edit((d) => deletePipe(d, pipe.id))
          selectPipe(undefined)
        }}
        className="flex items-center justify-center gap-1 rounded-full border-2 border-ink bg-bloom/20 px-3 py-1.5 text-sm font-semibold"
      >
        <TrashIcon size={16} /> Delete pipe
      </button>
    </aside>
  )
}
