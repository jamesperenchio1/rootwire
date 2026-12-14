'use client'
import { type UnitSystem, useUnits } from '@/lib/units'

const OPTIONS: [UnitSystem, string][] = [
  ['metric', 'Metric (m, L, °C)'],
  ['imperial', 'Imperial (ft, gal, °F)'],
]

/** metric / imperial, remembered on this device */
export function UnitToggle() {
  const system = useUnits((s) => s.system)
  const set = useUnits((s) => s.set)
  return (
    <div className="flex gap-1" role="group" aria-label="Units" data-testid="unit-toggle">
      {OPTIONS.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={system === id} onClick={() => set(id)} className={`flex-1 rounded-full border-2 border-ink px-2 py-0.5 text-[11px] font-semibold ${system === id ? 'bg-leaf text-paper' : 'bg-white'}`}>
          {label}
        </button>
      ))}
    </div>
  )
}
