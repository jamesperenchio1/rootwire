/** Build the compact JSON picture of the world that the UI draws from. */
import { getSmart } from '@/catalog/smart'
import { readSensor, sensorChannels } from './electronics'
import { clockLabel, dateLabel } from './events'
import { downReason } from './hydro/faults'
import { AILMENTS, qualityDamage } from './hydro/problems'
import { moisturePct } from './soil'
import { type Chem, ppmOf, NUTRIENTS } from './hydro/chem'
import type { Gauge, ItemState, PlantState, Snapshot, WaterReport, World } from './types'

const reportOf = (c: Chem | undefined): WaterReport | undefined =>
  c
    ? {
        ppm: Object.fromEntries(NUTRIENTS.map((n) => [n, r2(ppmOf(c, n))])),
        no3: r1(c.ions.NO3),
        nh4: r1(c.ions.NH4),
        alkMgL: Math.round(c.alk * 50.04),
        h2o2: r1(c.h2o2),
        pathogen: r2(c.pathogen),
        algae: r2(c.algae),
        benefic: r2(c.benefic),
      }
    : undefined

/** how good the crop would be if picked now */
function qualityOf(p: PlantState): NonNullable<ItemState['quality']> {
  const dmg = qualityDamage(p.ail ?? {})
  const score = r2(Math.max(0, Math.min(1, (0.55 + 0.45 * Math.min(1, p.vig ?? 1)) * (1 - dmg))))
  const notes: string[] = []
  for (const al of AILMENTS) if ((p.ail?.[al.id] ?? 0) > 0.15 && al.qualityHit > 0.3) notes.push(`${al.name.toLowerCase()} marks the crop`)
  if ((p.vig ?? 1) < 0.7) notes.push('stressed growth: small and tough')
  return { score, grade: score > 0.85 ? 'A' : score > 0.65 ? 'B' : score > 0.4 ? 'C' : 'cull', notes }
}

/** a stable 0..1 from an id */
function jitter(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return ((h >>> 0) % 1000) / 1000
}
const r1 = (x: number) => Math.round(x * 10) / 10
const r2 = (x: number) => Math.round(x * 100) / 100

export function makeSnapshot(w: World, o: { speed: number; running: boolean; sinceSeq: number }): Snapshot {
  const items: Record<string, ItemState> = {}
  const gauges: Gauge[] = []
  const set = (id: string, patch: ItemState) => {
    items[id] = { ...items[id], ...patch }
  }

  for (const c of w.containers) {
    if (c.virtual) continue
    if (c.kind === 'soil') set(c.id, { dome: c.dome, moisture: r1(moisturePct(c)), waterL: r1(c.waterL - c.wiltL), ppfd: Math.round(c.ppfd), puddleL: c.puddleL > 0.05 ? r1(c.puddleL) : undefined })
    else if (c.hydro === 'bucket') set(c.id, { level: r2(c.volumeL / c.capacityL), volumeL: r1(c.volumeL), ec: r2(c.ec), ph: r2(c.ph), tempC: r1(c.tempC), doMgL: r1(c.doMgL), ppfd: Math.round(c.ppfd), water: reportOf(c.chem) })
    else set(c.id, { ec: r2(c.ec), ph: r2(c.ph), ppfd: Math.round(c.ppfd), note: c.supply ? undefined : 'No pump is feeding this channel' })
  }
  for (const t of Object.values(w.tanks)) {
    const frac = t.volumeL / t.capacityL
    set(t.id, { level: r2(frac), volumeL: r1(t.volumeL), ec: r2(t.ec), ph: r2(t.ph), tempC: r1(t.tempC), doMgL: r1(t.doMgL), puddleL: t.puddleL > 0.05 ? r1(t.puddleL) : undefined, water: reportOf(t.chem) })
    if (w.faultState.leak[t.id]) items[t.id] = { ...items[t.id], note: 'Leaking' }
    gauges.push({ item: t.id, label: t.name, value: Math.round(frac * 100), unit: '%', frac, tone: frac < 0.15 ? 'bad' : frac < 0.3 ? 'low' : 'ok' })
  }
  for (const p of w.plants) {
    const growth = p.future ? 0 : r2(Math.min(1, p.devDays / p.harvestDays))
    const yieldG = p.future || p.dead ? 0 : r1(p.harvestG)
    for (const id of p.items) {
      // plants of a cohort wilt a little out of step with each other, so a bed does not droop in lockstep
      const stagger = p.count > 1 ? 0.8 + 0.4 * jitter(id) : 1
      items[id] = {
        wilt: r2(p.dead ? 1 : Math.min(1, p.wilt * stagger)),
        growth,
        health: r2(p.dead ? 0 : p.health),
        stage: p.stage,
        yieldG,
        dead: p.dead || undefined,
        problem: p.problem,
        signs: p.signs?.length ? p.signs : undefined,
        quality: p.future || p.dead ? undefined : qualityOf(p),
      }
    }
  }
  for (const a of Object.values(w.circuit.actuators)) {
    const d = w.duty[a.item] ?? 0
    set(a.item, { on: d > 0.001, duty: r2(d), flowLpm: a.kind === 'pump' || a.kind === 'valve' ? r2(w.itemFlow[a.item] ?? 0) : undefined, burnt: w.burnt[a.item] || undefined, status: downReason(w, a.item) ?? a.issues[0] })
  }
  for (const l of Object.values(w.lights)) {
    const d = w.duty[l.id] ?? 0
    set(l.id, { on: d > 0.001, duty: r2(d), ppfd: Math.round((l.ppf * d * 0.8) / l.coverM2) })
  }
  for (const [id, sw] of Object.entries(w.circuit.switches)) set(id, { on: sw.on, duty: r2(sw.duty) })
  for (const [id, b] of Object.entries(w.circuit.boards)) set(id, { powered: b.powered, pins: { ...b.pins } })
  for (const [id, psu] of Object.entries(w.circuit.psus)) set(id, { amps: r2(w.psuAmps[id] ?? 0), maxAmps: psu.amps })
  for (const id of w.taps) set(id, { on: w.manual[id]?.on ?? w.tapOpen[id] ?? false })
  for (const s of Object.values(w.circuit.sensors)) {
    const chans = sensorChannels(s.smartId)
    const first = chans[0] as string
    const r = readSensor(w, s.item, first)
    const fault = w.faults[s.item]
    if (!r || Number.isNaN(r.value)) {
      set(s.item, { status: r?.why ?? 'no reading', fault, burnt: w.burnt[s.item] || undefined })
      continue
    }
    const st: ItemState = { value: r.value, unit: r.unit, status: 'ok', fault }
    const second = chans[1]
    if (second && s.smartId !== 'sensor-level' && s.smartId !== 'sensor-rain') {
      const r2_ = readSensor(w, s.item, second)
      if (r2_ && !Number.isNaN(r2_.value)) {
        st.value2 = r2_.value
        st.unit2 = r2_.unit
      }
    }
    set(s.item, st)
    gauges.push(gaugeFor(w, s.item, s.smartId, r.value, r.unit, st.value2, st.unit2))
  }
  for (const z of w.zones) {
    if (z.item) set(z.item, { tempC: r1(z.tempC), rhPct: Math.round(z.rhPct), co2ppm: Math.round(z.co2ppm ?? 420), airflow: r2(z.airflow ?? 0), ach: r1(z.ach ?? 0) })
    for (const d of z.devices ?? []) set(d.id, { on: d.running, setpoint: d.setpoint, status: d.enabled ? (d.running ? 'running' : 'standby') : 'off' })
  }

  const t = w.t
  // what a harvest would pick right now: the standing crop on every ripe plant (a bed of one crop counts each plant)
  let cropG = 0
  for (const p of w.plants) if (!p.dead && !p.future && p.stage === 'harvest-ready') cropG += p.harvestG * p.count
  return {
    v: 1,
    time: t,
    clock: clockLabel(w, t),
    date: dateLabel(w, t),
    day: Math.floor((t - w.startT) / 86_400_000),
    speed: o.speed,
    running: o.running,
    weather: {
      tempC: r1(w.now.tempC),
      rhPct: Math.round(w.now.rhPct),
      rainMmH: r2(w.now.rainMmH),
      cloud: r2(w.now.cloud),
      windKmh: Math.round(w.now.windKmh),
      solarWm2: Math.round(w.now.solarWm2),
      et0MmH: r2(w.now.et0MmH),
      isDay: w.now.isDay,
      sunElevation: r1(w.now.elevation),
      sunAzimuth: Math.round(w.now.azimuth),
      source: w.wx.source,
    },
    items,
    flows: Object.fromEntries(Object.entries(w.flows).map(([k, v]) => [k, r2(v)])),
    events: w.events.filter((e) => e.seq > o.sinceSeq),
    gauges,
    warnings: w.warnings,
    totals: {
      mainsL: r1(w.totals.mainsL),
      rainL: r1(w.totals.rainL),
      runoffL: r1(w.totals.runoffL),
      pumpedL: r1(w.totals.pumpedL),
      energyWh: r1(w.totals.energyWh),
      cropG: r1(cropG),
      harvested: w.garden.harvested?.length ?? 0,
    },
    steps: w.steps,
    ...(w.serialOut.length ? { serial: w.serialOut.splice(0) } : {}),
  }
}

function gaugeFor(w: World, item: string, smartId: string, v: number, unit: string, v2?: number, unit2?: string): Gauge {
  const sm = getSmart(smartId)
  const label = w.names[item] ?? sm?.name ?? 'Sensor'
  let tone: Gauge['tone'] = 'ok'
  let frac: number | undefined
  switch (smartId) {
    case 'sensor-soil':
      tone = v < 30 ? 'low' : v > 90 ? 'high' : 'ok'
      frac = v / 100
      break
    case 'sensor-float':
      return { item, label, value: v >= 0.5 ? 'Water OK' : 'Tank low', tone: v >= 0.5 ? 'ok' : 'bad' }
    case 'sensor-level':
      tone = v < 15 ? 'bad' : v < 30 ? 'low' : 'ok'
      return { item, label, value: Math.round(v), unit, frac: v / 100, tone }
    case 'sensor-ph':
      tone = v < 5.5 ? 'low' : v > 7 ? 'high' : 'ok'
      frac = v / 14
      return { item, label, value: r1(v), unit: 'pH', frac, tone }
    case 'sensor-ec':
      tone = v < 0.8 ? 'low' : v > 2.5 ? 'high' : 'ok'
      break
    case 'sensor-dht22':
    case 'sensor-sht45':
      tone = v > 32 ? 'high' : v < 5 ? 'low' : 'ok'
      return { item, label, value: v2 !== undefined ? `${r1(v)}${unit} · ${Math.round(v2)}${unit2}` : r1(v), unit: v2 !== undefined ? undefined : unit, tone }
    case 'sensor-rain':
      return { item, label, value: v >= 0.5 && unit === 'on/off' ? 'Raining' : unit === 'on/off' ? 'Dry' : Math.round(v), unit: unit === 'on/off' ? undefined : unit, tone: 'ok' }
    case 'sensor-light':
      return { item, label, value: Math.round(v), unit, tone: v < 2000 ? 'low' : 'ok' }
  }
  return { item, label, value: r1(v), unit, frac, tone }
}
