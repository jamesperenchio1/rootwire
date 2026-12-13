'use client'
/**
 * The grow-tent builder: pick the size, growing method, plants, lights, fans, sensors and trellis, turn the 3D
 * preview around, then "Place in garden". The preview is `buildTent` on a scratch garden; the button runs the same
 * `buildTent` on the real one, as one undo step.
 */
import { TentIcon, XIcon } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { type TentConfig, TENT_METHODS, buildTent, tentDefaults, tentFit, tentGarden, tentSpot } from '@/lib/tent'
import { useGarden } from '@/lib/store'
import { setBlueprint } from '@/lib/blueprint'
import { NumberField } from './HydroPanel'
import { GardenPreview3D } from './HydroPreview3D'

function Toggle({ id, label, on, onChange }: { id: string; label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-2 rounded-xl border-2 border-ink bg-white px-2.5 py-2 text-xs font-bold">
      {label}
      <input data-testid={id} type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 accent-[var(--color-water)]" />
    </label>
  )
}

export function TentPanel({ onClose, start }: { onClose: () => void; start?: Partial<TentConfig> }) {
  const [c, setC] = useState<TentConfig>(() => ({ ...tentDefaults(), ...start }))
  const patch = (p: Partial<TentConfig>) => setC((x) => ({ ...x, ...p }))
  const preview = useMemo(() => tentGarden(c), [c])
  const warnings = useMemo(() => tentFit(c), [c])
  /** the panel closes and a ghost of the tent follows the pointer until you click where it should go */
  const place = () => {
    const s = useGarden.getState()
    if (!s.garden) return
    const half = c.size / 2 + 0.2
    setBlueprint({
      id: 'tent',
      name: 'Grow tent',
      w: half * 2,
      d: half * 2,
      check: (g, x, z) => {
        if (Math.abs(x) + half > g.size.w / 2 + 1e-6 || Math.abs(z) + half > g.size.d / 2 + 1e-6) return 'The tent would stick out of your garden.'
        const dry = buildTent({ ...g, items: [...g.items], pipes: [...g.pipes] }, c, { x, z })
        return dry.ok ? undefined : (dry.reason ?? 'That does not fit here.')
      },
      commit: (x, z) => {
        const s2 = useGarden.getState()
        let res: ReturnType<typeof buildTent> | undefined
        s2.edit((d) => {
          res = buildTent(d, c, { x, z })
        })
        if (res?.ok) {
          s2.say(`Grow tent built with ${c.plants} plants.${res.notes.length ? ` ${res.notes[0]}` : ''}`)
          return true
        }
        s2.say(res?.reason ?? 'That does not fit here.', true)
        return false
      },
    })
    s.place({ kind: 'build', id: 'tent' })
    onClose()
  }
  return (
    <div data-testid="tent-panel" className="pointer-events-auto fixed inset-x-0 bottom-[4.1rem] z-40 flex max-h-[calc(100dvh-8rem)] flex-col gap-2 overflow-y-auto rounded-t-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)] md:top-16 md:right-3 md:bottom-3 md:left-auto md:max-h-none md:w-[26rem] md:rounded-2xl">
      <div className="sticky top-0 z-10 -mx-3 -mt-3 flex items-center justify-between gap-2 border-b-2 border-ink bg-paper px-3 py-2">
        <div>
          <h2 className="font-display text-xl leading-none font-extrabold">Build a grow tent</h2>
          <p className="mt-0.5 text-[11px] opacity-70">Set it up here, turn it around, then place it.</p>
        </div>
        <button type="button" aria-label="Close builder" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink hover:bg-sprout/40 md:h-8 md:w-8">
          <XIcon size={15} weight="bold" />
        </button>
      </div>
      <GardenPreview3D garden={preview} empty="That setup does not fit in the tent. Use fewer plants or a bigger tent." />
      {warnings.map((w) => (
        <p key={w} className="rounded-lg border-2 border-ink bg-sun/30 px-2 py-1 text-[11px] font-semibold">
          {w}
        </p>
      ))}
      <label className="flex items-center justify-between gap-2 rounded-xl border-2 border-ink bg-white px-2.5 py-1.5">
        <span className="text-xs font-bold">Growing method</span>
        <select data-testid="tent-method" value={c.method} onChange={(e) => patch({ method: e.target.value as TentConfig['method'] })} className="h-10 rounded-lg border-2 border-ink bg-paper px-1.5 text-xs font-semibold md:h-8">
          {TENT_METHODS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <NumberField id="tent-size" label="Tent size (square)" value={c.size} min={0.6} max={3} step={0.3} unit="m" hint={`About ${Math.round(c.size * 3.28)} × ${Math.round(c.size * 3.28)} ft`} onChange={(v) => patch({ size: v })} />
      <NumberField id="tent-plants" label="Plants" value={c.plants} min={1} max={16} step={1} onChange={(v) => patch({ plants: v })} />
      <NumberField id="tent-lights" label="Lights" value={c.lights} min={0} max={6} step={1} onChange={(v) => patch({ lights: v })} />
      <NumberField id="tent-fans" label="Fans" value={c.fans} min={0} max={4} step={1} onChange={(v) => patch({ fans: v })} />
      <Toggle id="tent-air" label="Temperature and humidity sensor" on={c.airSensor} onChange={(v) => patch({ airSensor: v })} />
      <Toggle id="tent-water" label="Water level sensor" on={c.waterSensor} onChange={(v) => patch({ waterSensor: v })} />
      <Toggle id="tent-trellis" label="Trellis net" on={c.trellis} onChange={(v) => patch({ trellis: v })} />
      <button type="button" data-testid="tent-place" disabled={!preview} onClick={place} className="sticky bottom-0 flex items-center justify-center gap-2 rounded-full border-2 border-ink bg-leaf px-4 py-2.5 font-display text-base font-extrabold shadow-[var(--shadow-tile)] disabled:opacity-40">
        <TentIcon size={18} weight="bold" /> Choose where to put it
      </button>
    </div>
  )
}

export function TentBuildCard() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" data-testid="build-tent" onClick={() => setOpen(true)} className="col-span-2 flex w-full items-center gap-2 rounded-xl border-2 border-ink bg-leaf/25 px-2.5 py-2 text-left shadow-[var(--shadow-tile)] active:bg-leaf/40">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-leaf">
          <TentIcon size={18} weight="fill" />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="font-display block text-sm font-extrabold">Build a grow tent</span>
          <span className="block text-[11px] opacity-70">Plants, lights, fans and sensors, wired up. Preview it in 3D first.</span>
        </span>
      </button>
      {open && typeof document !== 'undefined' && createPortal(<TentPanel onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}
