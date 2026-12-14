'use client'
import type { ItemState } from '@/engine/types'
import { usePlay } from '@/lib/play'
import { fmtFlow, fmtLen, fmtTemp, fmtVol, tempUnit, toTempUnit, useUnits } from '@/lib/units'

function bar(frac: number, color: string) {
  return (
    <div className="h-2 flex-1 overflow-hidden rounded-full border border-ink/60 bg-white">
      <div className="h-full rounded-full" style={{ width: `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%`, background: color }} />
    </div>
  )
}

function soilWord(m: number) {
  if (m < 15) return { t: 'Bone dry', c: '#E8523F' }
  if (m < 30) return { t: 'Dry', c: '#F2B33D' }
  if (m < 60) return { t: 'Nicely moist', c: '#2FBF63' }
  if (m < 85) return { t: 'Wet', c: '#2F9BE8' }
  return { t: 'Soaked', c: '#2F6FE8' }
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-[13px]">
      <span className="w-24 shrink-0 opacity-70">{k}</span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5 font-semibold">{children}</span>
    </div>
  )
}

function rows(s: ItemState) {
  const out: React.ReactNode[] = []
  if (s.moisture !== undefined) {
    const w = soilWord(s.moisture)
    out.push(
      <Row key="m" k="Soil moisture">
        {bar(s.moisture / 100, w.c)}
        <span className="font-mono tabular-nums">{Math.round(s.moisture)}%</span>
        <span className="text-[11px] opacity-70">{w.t}</span>
      </Row>,
    )
  }
  if (s.level !== undefined) {
    out.push(
      <Row key="l" k="Water level">
        {bar(s.level, s.level < 0.2 ? '#E8523F' : '#2F9BE8')}
        <span className="font-mono tabular-nums">{Math.round(s.level * 100)}%</span>
        {s.volumeL !== undefined && <span className="text-[11px] opacity-70">{fmtVol(s.volumeL, undefined, 0)}</span>}
      </Row>,
    )
  }
  if (s.ph !== undefined) out.push(<Row key="ph" k="Acidity (pH)"><span className="font-mono">{s.ph.toFixed(1)}</span></Row>)
  if (s.ec !== undefined) out.push(<Row key="ec" k="Nutrients (EC)"><span className="font-mono">{s.ec.toFixed(2)} mS/cm</span></Row>)
  if (s.tempC !== undefined) out.push(<Row key="t" k="Temperature"><span className="font-mono">{fmtTemp(s.tempC)}</span></Row>)
  if (s.on !== undefined) {
    out.push(
      <Row key="on" k="Right now">
        <span className={`rounded-full px-2 text-xs ${s.burnt ? 'bg-bloom text-paper' : s.on ? 'bg-leaf text-ink' : 'bg-ink/10'}`}>{s.burnt ? 'Burnt out' : s.on ? 'Running' : 'Off'}</span>
        {s.on && s.flowLpm !== undefined && s.flowLpm > 0 && <span className="font-mono text-xs">{fmtFlow(s.flowLpm)}</span>}
      </Row>,
    )
  }
  if (s.ppfd !== undefined && s.ppfd > 0) out.push(<Row key="pp" k="Light on plants"><span className="font-mono">{Math.round(s.ppfd)} µmol</span></Row>)
  if (s.value !== undefined) {
    out.push(
      <Row key="v" k="Reads">
        <span className="font-mono">
          {Number.isInteger(s.value) ? s.value : s.value.toFixed(1)} {s.unit}
          {s.value2 !== undefined ? ` · ${s.value2.toFixed(0)} ${s.unit2 ?? ''}` : ''}
        </span>
      </Row>,
    )
  } else if (s.status && s.status !== 'ok') {
    out.push(
      <Row key="st" k="Reads">
        <span className="text-bloom">{s.status}</span>
      </Row>,
    )
  }
  if (s.fault) out.push(<Row key="f" k="Fault"><span className="text-bloom">{s.fault}</span></Row>)
  if (s.growth !== undefined) {
    out.push(
      <Row key="g" k="Growth">
        {bar(s.growth, '#2FBF63')}
        <span className="font-mono tabular-nums">{Math.round(s.growth * 100)}%</span>
      </Row>,
    )
    if (s.stage) out.push(<Row key="s" k="Stage">{s.stage}</Row>)
    out.push(
      <Row key="h" k="Health">
        {s.dead ? <span className="text-bloom">Died</span> : (<>{bar(s.health ?? 1, (s.health ?? 1) < 0.5 ? '#E8523F' : '#2FBF63')}<span className="font-mono tabular-nums">{Math.round((s.health ?? 1) * 100)}%</span></>)}
      </Row>,
    )
    if (s.wilt !== undefined && s.wilt > 0.05 && !s.dead) out.push(<Row key="w" k="Wilting">{bar(s.wilt, '#F2B33D')}<span className="font-mono">{Math.round(s.wilt * 100)}%</span></Row>)
    if (s.problem) out.push(<Row key="pr" k="Problem"><span className="text-bloom">{s.problem}</span></Row>)
  }
  if (s.powered !== undefined) out.push(<Row key="pw" k="Power"><span className={`rounded-full px-2 text-xs ${s.powered ? 'bg-leaf' : 'bg-ink/10'}`}>{s.powered ? 'On' : 'No power'}</span></Row>)
  if (s.amps !== undefined && s.maxAmps) out.push(<Row key="am" k="Load">{bar(s.amps / s.maxAmps, s.amps > s.maxAmps ? '#E8523F' : '#2FBF63')}<span className="font-mono text-xs">{s.amps.toFixed(1)} / {s.maxAmps} A</span></Row>)
  if (s.puddleL !== undefined && s.puddleL > 0.05) out.push(<Row key="pd" k="Puddle"><span className="font-mono">{fmtVol(s.puddleL)} spilled</span></Row>)
  if (s.note) out.push(<Row key="n" k="Note">{s.note}</Row>)
  return out
}

/** the live numbers for the selected item while the garden plays (shown in the Inspector) */
export function LiveStats({ id }: { id: string }) {
  useUnits((s) => s.system) // re-print in the other units when they are switched
  const s = usePlay((p) => p.snap?.items[id])
  if (!s) return null
  const list = rows(s)
  if (list.length === 0) return null
  return (
    <section data-testid="live-stats" className="flex flex-col gap-1 rounded-xl border-2 border-ink bg-sprout/25 px-2.5 py-2">
      <h4 className="flex items-center gap-1.5 font-display text-sm font-extrabold">
        <span className="h-2 w-2 animate-pulse rounded-full bg-leaf" />
        Live now
      </h4>
      {list}
    </section>
  )
}
