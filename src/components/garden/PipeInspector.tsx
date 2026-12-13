'use client'
import {
  ArrowsLeftRightIcon,
  CheckCircleIcon,
  DropIcon,
  FlowArrowIcon,
  GitForkIcon,
  type Icon,
  MinusIcon,
  PlusIcon,
  ProhibitIcon,
  TrashIcon,
  XIcon,
} from '@phosphor-icons/react'
import { getPipeType, PICKER_GROUPS } from '@/catalog/pipes'
import { describePipe, nameOfItem } from '@/lib/connect'
import {
  branchTarget,
  branchesAt,
  dripperLph,
  FITTING_INFO,
  FITTING_ORDER,
  type Fitting,
  type FittingKind,
  fittingOpen,
  fittingsInOrder,
  flowWords,
  isDry,
  setFittingLph,
  setFittingOpen,
} from '@/lib/fittings'
import { isSource, isTarget, itemOf } from '@/lib/pipes'
import { addDrippers, addFitting, deletePipe, flipPipe, pipeLength, removeBend, removeFitting, retypePipe, splitAtTee } from '@/lib/pipes'
import { useLive, usePlay } from '@/lib/play'
import { useGarden } from '@/lib/store'
import { useWater } from '@/lib/useWater'
import type { Garden, Pipe } from '@/model/garden'

const FIT_ICON: Record<FittingKind, Icon> = {
  valve: ProhibitIcon,
  tee: GitForkIcon,
  dripper: DropIcon,
  'end-cap': CheckCircleIcon,
  elbow: ArrowsLeftRightIcon,
}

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

/** what a branch off a tee lands in */
function branchWords(g: Garden | undefined, branch: Pipe): string {
  const it = g ? branchTarget(g, branch) : undefined
  if (it) return it.label ?? (it.thing === 'plant' ? 'a plant' : (nameOfItem(g as Garden, it.id, false) ?? 'something'))
  return 'open ground'
}

function FittingRow({ pipe, fitting }: { pipe: Pipe; fitting: Fitting }) {
  const g = useGarden((s) => s.garden)
  const edit = useGarden((s) => s.edit)
  const say = useGarden((s) => s.say)
  const selectPipe = useGarden((s) => s.selectPipe)
  const type = getPipeType(pipe.kind)
  const info = FITTING_INFO[fitting.kind]
  const Icon = FIT_ICON[fitting.kind]
  const at = `${Math.round(fitting.t * 100)}% along`
  const patch = (fn: (p: Pipe, f: Fitting) => void) =>
    edit((d) => {
      const p = d.pipes.find((q) => q.id === pipe.id)
      const f = p?.fittings.find((q) => q.id === fitting.id)
      if (p && f) fn(p, f)
    })
  const open = fittingOpen(pipe, fitting)
  const lph = dripperLph(pipe, fitting, type?.emitterLph)
  const branches = g && fitting.kind === 'tee' ? branchesAt(g, pipe.id, fitting.id) : []
  const seg = (on: boolean) =>
    `flex min-h-9 items-center justify-center gap-1 rounded-full border-2 border-ink px-2.5 text-xs font-bold md:min-h-0 md:py-0.5 ${on ? 'bg-ink text-paper' : 'bg-white hover:bg-sprout/40'}`

  return (
    <li className="rounded-xl border-2 border-ink bg-white p-1.5 text-sm">
      <div className="flex items-center gap-1.5">
        <Icon size={15} weight="bold" className={fitting.kind === 'valve' && !open ? 'text-bloom' : 'text-ink/70'} />
        <span className="font-semibold">{info.name}</span>
        <span className="min-w-0 flex-1 truncate text-[11px] opacity-60">{at}</span>
        <button
          type="button"
          aria-label={`Remove ${info.name.toLowerCase()}`}
          title="Take this fitting off"
          onClick={() => {
            edit((d) => removeFitting(d, pipe.id, fitting.id))
            say(`${info.name} removed.`)
          }}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-white md:h-6 md:w-6"
        >
          <XIcon size={10} weight="bold" />
        </button>
      </div>

      {fitting.kind === 'valve' && (
        <div className="mt-1.5 flex items-center gap-1.5">
          <button
            type="button"
            aria-pressed={open}
            onClick={() => {
              patch((p, f) => setFittingOpen(p, f.id, true))
              say('Valve open again.')
            }}
            className={seg(open)}
          >
            <DropIcon size={12} weight="fill" /> Open
          </button>
          <button
            type="button"
            aria-pressed={!open}
            onClick={() => {
              patch((p, f) => setFittingOpen(p, f.id, false))
              say('Valve shut. Nothing past this point gets water.', true)
            }}
            className={seg(!open)}
          >
            <ProhibitIcon size={12} weight="bold" /> Shut
          </button>
          <span className="text-[11px] leading-tight opacity-60">{open ? 'Water goes through.' : 'Water stops here.'}</span>
        </div>
      )}

      {fitting.kind === 'dripper' && (
        <div className="mt-1.5 flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Less water"
            disabled={lph <= 1}
            onClick={() => patch((p, f) => setFittingLph(p, f.id, Math.max(1, dripperLph(p, f, type?.emitterLph) - 1)))}
            className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-ink bg-white disabled:opacity-30 md:h-7 md:w-7"
          >
            <MinusIcon size={12} weight="bold" />
          </button>
          <span className="min-w-12 text-center font-mono text-sm font-bold tabular-nums">{lph} L/h</span>
          <button
            type="button"
            aria-label="More water"
            disabled={lph >= 20}
            onClick={() => patch((p, f) => setFittingLph(p, f.id, Math.min(20, dripperLph(p, f, type?.emitterLph) + 1)))}
            className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-ink bg-white disabled:opacity-30 md:h-7 md:w-7"
          >
            <PlusIcon size={12} weight="bold" />
          </button>
          <span className="text-[11px] leading-tight opacity-60">each, per hour</span>
        </div>
      )}

      {fitting.kind === 'tee' && (
        <div className="mt-1 text-[11px] leading-snug">
          {branches.length ? (
            branches.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => selectPipe(b.id)}
                className="flex w-full items-center gap-1 text-left font-semibold underline decoration-dotted underline-offset-2"
              >
                <GitForkIcon size={11} weight="bold" /> Branch → {branchWords(g, b)}
              </button>
            ))
          ) : (
            <span className="opacity-60">No branch on it yet. Add a Tee again to run a second pipe from here.</span>
          )}
        </div>
      )}

      {fitting.kind === 'end-cap' && <div className="mt-1 text-[11px] leading-snug opacity-60">The run stops here: the water is held in, not spilled.</div>}
      {fitting.kind === 'elbow' && <div className="mt-1 text-[11px] leading-snug opacity-60">A tight turn. It costs a little pressure.</div>}
    </li>
  )
}

export function PipeInspector() {
  const g = useGarden((s) => s.garden)
  const id = useGarden((s) => s.selectedPipe)
  const edit = useGarden((s) => s.edit)
  const selectPipe = useGarden((s) => s.selectPipe)
  const say = useGarden((s) => s.say)
  const water = useWater(g)
  const live = useLive()
  const pipe = g?.pipes.find((p) => p.id === id)
  // the running world's figure for this pipe; undefined while planning
  const running = usePlay((s) => (s.snap ? (s.snap.flows[id ?? ''] ?? 0) : undefined))
  if (!g || !pipe) return null
  const type = getPipeType(pipe.kind)
  const res = water?.pipes[pipe.id]
  const upd = (fn: (p: Pipe) => void) =>
    edit((d) => {
      const p = d.pipes.find((q) => q.id === pipe.id)
      if (p) fn(p)
    })
  const len = pipeLength(pipe)
  const btn = 'flex min-h-9 items-center justify-center gap-1.5 rounded-full border-2 border-ink bg-white px-2 py-1 text-xs font-semibold hover:bg-sprout/40 md:min-h-0'
  const warnings = (water?.warnings ?? []).filter((w) => !!type && w.toLowerCase().includes(type.name.toLowerCase().split(' ')[0] ?? '##')).slice(0, 2)
  const waters = Object.entries(res?.delivers ?? {}).filter(([, v]) => v > 0.005)
  const fittings = fittingsInOrder(pipe)
  const lpm = running ?? res?.inLpm
  const dry = isDry(lpm)

  const add = (kind: FittingKind) => {
    if (kind === 'tee') {
      let branch = ''
      edit((d) => {
        branch = splitAtTee(d, pipe.id, 0.5)?.branch.id ?? ''
      })
      if (branch) {
        selectPipe(branch)
        say('Tee added with a branch. Drag the white dot at its end onto a bed.')
      }
      return
    }
    // an end cap caps the far end of the run, where it can actually do its job
    const t = kind === 'end-cap' ? 0.98 : 0.5
    edit((d) => void addFitting(d, pipe.id, kind, t))
    say(
      kind === 'valve'
        ? 'Valve added, open. Shut it to cut the water off past that point.'
        : kind === 'dripper'
          ? 'Dripper added. Set how many litres an hour it gives.'
          : kind === 'end-cap'
            ? 'End cap added at the end of the run.'
            : 'Elbow added.',
    )
  }

  return (
    <aside className="pointer-events-auto fixed inset-x-0 bottom-[4.1rem] z-30 flex max-h-[55dvh] flex-col gap-2.5 overflow-y-auto [&>*]:shrink-0 rounded-t-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)] md:top-20 md:right-3 md:bottom-auto md:left-auto md:max-h-[calc(100dvh-6rem)] md:w-72 md:rounded-2xl">
      <button type="button" aria-label="Close" onClick={() => selectPipe(undefined)} className="absolute top-2 right-2 z-10 flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-paper md:top-3 md:right-3 md:h-7 md:w-7">
        <XIcon size={12} weight="bold" />
      </button>

      <div className="pr-8">
        <div className="flex items-center gap-2">
          <span className={`h-3 w-8 shrink-0 rounded-full border-2 border-ink ${dry && live ? 'opacity-40 grayscale' : ''}`} style={{ background: type?.color }} />
          <h3 className="min-w-0 font-display text-xl leading-tight font-extrabold">{type?.name ?? 'Pipe'}</h3>
        </div>
        <div className="mt-1 text-sm">{describePipe(g, pipe.id)}</div>
        <div className="font-mono text-xs opacity-60">
          {len.toFixed(1)} m long · {type?.innerMm} mm inside
        </div>
      </div>

      <div className={`rounded-xl border-2 border-ink p-2 text-sm ${dry && live ? 'bg-white/60' : 'bg-white'}`} data-testid="pipe-flow">
        <div className="flex items-center gap-1.5 font-semibold">
          <FlowArrowIcon size={16} weight="bold" className={dry ? 'opacity-40' : 'text-water'} />
          {flowWords(lpm)}
          {lpm !== undefined && lpm > 0.005 && <span className="ml-auto font-mono text-xs tabular-nums opacity-70">{lpm.toFixed(lpm < 1 ? 2 : 1)} L/min</span>}
        </div>
        <div className="text-xs opacity-70">
          {live ? 'Right now, in the running garden.' : 'With every pump on and tap open. Press play to watch it.'}
        </div>
        {res && res.inLpm > 0.01 && !live && <div className="text-xs opacity-70">{res.startBar.toFixed(1)} bar at the start</div>}
        {dry && (
          <div className="text-xs opacity-70">
            {fittings.some((f) => f.kind === 'valve' && !fittingOpen(pipe, f))
              ? 'A valve on this run is shut.'
              : 'Check it starts at a tap, tank or pump, and that the arrows point the way the water should go.'}
          </div>
        )}
        {waters.length > 0 && (
          <ul className="mt-1 text-xs">
            {waters.slice(0, 3).map(([k, v]) => (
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

      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between">
          <span className="text-sm font-semibold">Fittings on this run</span>
          <span className="font-mono text-[11px] opacity-60">{fittings.length || 'none'}</span>
        </div>
        {fittings.length === 0 ? (
          <p className="rounded-xl border-2 border-dashed border-ink/30 p-2 text-[11px] leading-snug opacity-70">
            Nothing on this run yet. A valve lets you shut one bed off, a dripper feeds one pot, a tee splits the line in two.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5" data-testid="pipe-fittings">
            {fittings.map((f) => (
              <FittingRow key={f.id} pipe={pipe} fitting={f} />
            ))}
          </ul>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          {FITTING_ORDER.map((k) => (
            <button key={k} type="button" className={btn} onClick={() => add(k)} title={FITTING_INFO[k].does}>
              {k === 'tee' ? <GitForkIcon size={14} weight="bold" /> : k === 'valve' ? <ProhibitIcon size={14} weight="bold" /> : k === 'dripper' ? <DropIcon size={14} weight="fill" /> : <PlusIcon size={14} weight="bold" />}
              {FITTING_INFO[k].name}
            </button>
          ))}
        </div>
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

      <details className="rounded-xl border-2 border-ink bg-white p-2">
        <summary className="cursor-pointer text-sm font-semibold">Pipe type and bore: {type?.name ?? 'unknown'}</summary>
        <div className="mt-1.5 flex flex-col gap-1">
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
                    className={`flex min-h-9 items-center gap-2 rounded-xl border-2 border-ink p-1.5 text-left md:min-h-0 ${on ? 'bg-ink text-paper' : 'bg-white hover:bg-sprout/30'}`}
                  >
                    <span className="flex w-9 shrink-0 justify-center">
                      <span className="rounded-full border border-ink" style={{ background: t.color, width: 32, height: Math.max(5, Math.round(t.drawM * 300)) }} />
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
      </details>

      <div className="flex flex-wrap gap-1.5">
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
          <DropIcon size={14} weight="fill" /> 4 drippers
        </button>
        {pipe.bends.length > 0 && pipe.auto === false && (
          <button type="button" onClick={() => upd((p) => void removeBend(p, p.bends.length - 1))} className={btn}>
            Remove last bend
          </button>
        )}
      </div>
      <p className="text-[11px] leading-snug opacity-60">Tap the pipe again to add a bend. Drag the yellow dots to move bends, the white dot to move an end.</p>

      <button
        type="button"
        onClick={() => {
          edit((d) => deletePipe(d, pipe.id))
          selectPipe(undefined)
        }}
        className="flex min-h-9 items-center justify-center gap-1 rounded-full border-2 border-ink bg-bloom/20 px-3 py-1.5 text-sm font-semibold md:min-h-0"
      >
        <TrashIcon size={16} /> Delete pipe
      </button>
    </aside>
  )
}
