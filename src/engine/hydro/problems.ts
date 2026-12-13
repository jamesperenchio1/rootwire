/**
 * What goes wrong with a crop besides its water: pests, moulds, tipburn, blossom end rot, bolting.
 * Each ailment has a cause you can find and act on (air, heat, humidity, calcium, a neighbour's bugs) rather than a dice roll
 * that only decides whether you suffer. The dice only decide *when* a pest first arrives.
 */
import type { Plant } from '@/catalog'
import { unit } from '../rng'

export type AilmentKind = 'pest' | 'disease' | 'disorder'

export interface Ailment {
  id: string
  name: string
  kind: AilmentKind
  /** the sign you would see; `early` is what close inspection shows before it is obvious */
  sign: string
  early: string
  /** what a grower would do about it */
  fix: string
  /** the crops it troubles */
  hosts: (p: Plant) => boolean
  /** what it does to growth at full severity (0 = nothing, 1 = stops it) and to the quality of the harvest */
  growthHit: number
  qualityHit: number
}

const CATS = (...c: Plant['category'][]) => (p: Plant) => c.includes(p.category)
const BOLTERS = /lettuce|spinach|arugula|cilantro|bok-choy|dill|radish|kale|swiss-chard|basil|parsley/

export const AILMENTS: Ailment[] = [
  { id: 'aphids', name: 'Aphids', kind: 'pest', sign: 'Clusters of tiny green or black insects on shoot tips and under leaves, sticky leaves, curled growth.', early: 'A few tiny insects under the youngest leaves.', fix: 'Insecticidal soap or neem, ladybirds, yellow sticky traps. Do not overfeed nitrogen.', hosts: CATS('leafy', 'brassica', 'fruiting-veg', 'herb', 'legume', 'cucurbit', 'berry', 'flower', 'vine-fruit'), growthHit: 0.55, qualityHit: 0.5 },
  { id: 'spider-mites', name: 'Spider mites', kind: 'pest', sign: 'Fine pale speckling on leaves, fine webbing between them, leaves bronzing. Hot, dry air makes it explode.', early: 'Tiny pale dots on the top of a few leaves, specks moving under a magnifier.', fix: 'Raise humidity, predatory mites, neem or soap sprays, cool the room.', hosts: CATS('fruiting-veg', 'cucurbit', 'berry', 'herb', 'flower', 'legume', 'houseplant', 'vine-fruit'), growthHit: 0.7, qualityHit: 0.6 },
  { id: 'whitefly', name: 'Whitefly', kind: 'pest', sign: 'Clouds of tiny white flies when a leaf is shaken, sticky honeydew, black sooty patches.', early: 'A few small white flies on yellow sticky cards.', fix: 'Yellow sticky traps, neem or soap, parasitic wasps (Encarsia).', hosts: CATS('fruiting-veg', 'cucurbit', 'herb', 'houseplant', 'brassica'), growthHit: 0.5, qualityHit: 0.5 },
  { id: 'thrips', name: 'Thrips', kind: 'pest', sign: 'Silvery streaks and black specks on leaves, distorted new growth.', early: 'Silvery scratches on a few leaves, slim insects in flowers.', fix: 'Blue sticky traps, predatory mites, spinosad or neem.', hosts: CATS('leafy', 'fruiting-veg', 'allium', 'flower', 'herb', 'cucurbit'), growthHit: 0.45, qualityHit: 0.7 },
  { id: 'fungus-gnats', name: 'Fungus gnats', kind: 'pest', sign: 'Small black flies hovering around wet media and the reservoir; seedling roots eaten.', early: 'A few flies on sticky cards near the pots.', fix: 'Let media dry, cover reservoirs, Bti (mosquito dunks), sticky traps, stop algae.', hosts: CATS('microgreen', 'herb', 'houseplant', 'leafy', 'fruiting-veg'), growthHit: 0.35, qualityHit: 0.2 },
  { id: 'powdery-mildew', name: 'Powdery mildew', kind: 'disease', sign: 'White flour-like patches on leaves that spread, leaves yellow and dry.', early: 'A few white dusty spots on older leaves.', fix: 'More air movement, humidity under 60 %, sulfur or potassium bicarbonate, pick off the worst leaves.', hosts: CATS('cucurbit', 'fruiting-veg', 'legume', 'berry', 'herb', 'flower', 'vine-fruit'), growthHit: 0.5, qualityHit: 0.6 },
  { id: 'botrytis', name: 'Grey mould (botrytis)', kind: 'disease', sign: 'Fuzzy grey mould on leaves, flowers, fruit and soft stems, in damp still air.', early: 'Soft brown patches on lower leaves and flowers.', fix: 'Humidity under 70 %, strong air movement, remove dead leaves, never wet the leaves.', hosts: CATS('leafy', 'fruiting-veg', 'berry', 'flower', 'vine-fruit', 'herb', 'cucurbit'), growthHit: 0.6, qualityHit: 0.9 },
  { id: 'damping-off', name: 'Damping off', kind: 'disease', sign: 'Seedlings pinch at the soil line, flop over and die in patches.', early: 'A few seedlings leaning, stems thin and water-soaked at the base.', fix: 'Take the dome off, move air over the tray, let the surface dry, keep it warm and do not overwater.', hosts: () => true, growthHit: 1, qualityHit: 0.5 },
  { id: 'tipburn', name: 'Tipburn', kind: 'disorder', sign: 'Brown, crisp edges on the inner young leaves of lettuce and cabbage.', early: 'Slightly translucent, browning leaf edges deep in the heart.', fix: 'Move the air over the leaves (circulation fan), keep calcium up, avoid very high EC and a hot, humid, bright room.', hosts: CATS('leafy', 'brassica'), growthHit: 0.1, qualityHit: 0.85 },
  { id: 'blossom-end-rot', name: 'Blossom end rot', kind: 'disorder', sign: 'Dark, sunken leathery patch at the bottom of the fruit.', early: 'Pale water-soaked spot at the tip of young fruit.', fix: 'Even watering and enough calcium in the water, not too much potassium or ammonium, a moderate EC.', hosts: (p) => /tomato|pepper|eggplant|chili|zucchini|cucumber|melon|squash/.test(p.id), growthHit: 0.05, qualityHit: 0.9 },
  { id: 'bolting', name: 'Bolting', kind: 'disorder', sign: 'A flower stalk shoots up, leaves turn bitter and the plant stops being worth harvesting.', early: 'The centre of the plant starts to stretch.', fix: 'Harvest now. Keep leafy crops cool (under about 24 C), give 12-14 h of light rather than 18.', hosts: (p) => (p.category === 'leafy' || p.category === 'herb' || p.category === 'brassica') && BOLTERS.test(p.id), growthHit: 0.3, qualityHit: 1 },
]
export const getAilment = (id: string) => AILMENTS.find((a) => a.id === id)

export interface AilmentEnv {
  tempC: number
  rhPct: number
  /** 0..1 air moving over the leaves */
  airflow: number
  outdoors: boolean
  /** hydro crops: water temperature, algae in the reservoir, 0..1 */
  algae: number
  /** moisture of the media for gnats, 0..1 (hydro: 0.9) */
  wet: number
  /** tissue calcium 0..1 and EC of the water for tipburn / blossom end rot */
  caTissue: number
  ec: number
  ecHi: number
  /** light hours in the last day and the daily light integral, mol/m2/d */
  photoperiodH: number
  dli: number
  stage: string
  /** share of the crop's growth speed right now (fast growth makes tipburn worse) */
  vigour: number
}

const ramp = (x: number, a: number, b: number) => Math.max(0, Math.min(1, (x - a) / (b - a)))

/** growth rate per day of the population/spread, given the surroundings, and its natural ceiling */
function rateOf(id: string, e: AilmentEnv, p: Plant): number {
  switch (id) {
    case 'aphids':
      return 0.5 * ramp(e.tempC, 10, 22) * (1 - ramp(e.tempC, 28, 36)) - (e.outdoors ? 0.12 : 0.02)
    case 'spider-mites':
      return 0.8 * ramp(e.tempC, 20, 31) * (1 - ramp(e.rhPct, 45, 75)) - 0.04
    case 'whitefly':
      return 0.45 * ramp(e.tempC, 16, 27) - (e.outdoors ? 0.1 : 0.03)
    case 'thrips':
      return 0.5 * ramp(e.tempC, 18, 28) * (1 - ramp(e.rhPct, 50, 85)) - 0.05
    case 'fungus-gnats':
      return 0.55 * ramp(e.wet, 0.55, 0.95) * (0.5 + 0.5 * ramp(e.algae, 0, 0.3)) * ramp(e.tempC, 14, 24) - 0.1
    case 'powdery-mildew':
      // dry leaves in humid, stagnant air at moderate temperature
      return 0.4 * ramp(e.rhPct, 55, 85) * (1 - ramp(e.rhPct, 96, 100)) * ramp(e.tempC, 15, 24) * (1 - ramp(e.tempC, 30, 36)) * (1 - 0.8 * e.airflow) - 0.05
    case 'botrytis':
      return 0.55 * ramp(e.rhPct, 82, 97) * (1 - ramp(e.tempC, 24, 30)) * ramp(e.tempC, 8, 16) * (1 - e.airflow) ** 2 - 0.04
    case 'damping-off': {
      if (!/germ|seedl/.test(e.stage)) return -0.5
      return 0.8 * ramp(e.wet, 0.7, 0.95) * ramp(e.rhPct, 75, 95) * ramp(e.tempC, 10, 20) * (1 - ramp(e.tempC, 24, 30)) * (1 - e.airflow) ** 1.5 - 0.1
    }
    case 'tipburn': {
      // inner leaves grow fast, transpiration is low: calcium cannot reach them
      const humid = ramp(e.rhPct, 70, 95)
      const slow = 1 - e.airflow
      const lowCa = 1 - e.caTissue
      return 0.25 * (0.3 * humid * slow + 1.2 * lowCa + 0.5 * ramp(e.ec, e.ecHi, e.ecHi * 1.6)) * e.vigour * ramp(e.dli, 8, 20) - 0.03
    }
    case 'blossom-end-rot': {
      const fruiting = /flower|fruit/.test(e.stage) ? 1 : 0
      return fruiting * 0.35 * (1.6 * (1 - e.caTissue) + 0.5 * ramp(e.ec, e.ecHi, e.ecHi * 1.5) + 0.2 * ramp(e.rhPct, 85, 99)) - 0.02
    }
    case 'bolting': {
      const hot = ramp(e.tempC, p.tempDayC[1] + 1, p.tempDayC[1] + 9)
      const longDay = ramp(e.photoperiodH, 13, 18)
      return 0.12 * hot * (0.4 + longDay) - 0.01
    }
  }
  return 0
}

export interface AilmentStepArgs {
  /** current severity per ailment 0..1 (mutated) */
  ail: Record<string, number>
  /** until when (sim ms) a treatment protects against each ailment (mutated by the caller's actions) */
  shield: Record<string, number>
  plant: Plant
  env: AilmentEnv
  /** sim time ms, step length in days, a stable id and seed for the first arrival dice */
  t: number
  dtDays: number
  seed: number
  key: string
  /** pests come in with: outdoors air, new plants. Chance per day of a first arrival (indoors it is small). */
  arrivalPerDay: number
  /** when you have sticky cards or predators in place, flying pests grow slower */
  trapped: boolean
}

export interface AilmentEdge {
  id: string
  /** first appeared / got bad */
  started?: boolean
  bad?: boolean
}

/** advance every ailment that can trouble this crop; returns edges for the log */
export function stepAilments(a: AilmentStepArgs): AilmentEdge[] {
  const edges: AilmentEdge[] = []
  for (const al of AILMENTS) {
    if (!al.hosts(a.plant)) continue
    const before = a.ail[al.id] ?? 0
    let s = before
    const shielded = (a.shield[al.id] ?? 0) > a.t
    const r = rateOf(al.id, a.env, a.plant)
    if (al.kind === 'disorder') {
      // disorders build up with the conditions and ease off a little when they are fixed (the damage that is done stays)
      s = Math.max(0, Math.min(1, s + r * a.dtDays * (1 - s)))
    } else {
      if (s <= 0.001) {
        // a first arrival: the dice decide when, the conditions decide whether it can establish
        if (r > 0 && !shielded) {
          const roll = unit(a.seed, 'arrive', a.key, al.id, Math.floor(a.t / 600_000))
          const p = a.arrivalPerDay * a.dtDays * (a.env.outdoors || al.kind === 'disease' ? 1 : 0.4)
          if (roll < p) s = 0.02
        }
      } else {
        const grow = shielded ? Math.min(r, 0) - 0.05 : r * (a.trapped && al.kind === 'pest' ? 0.55 : 1)
        // logistic: slow at first (hard to spot), then quick, then it fills the plant
        s = Math.max(0, Math.min(1, s + grow * a.dtDays * Math.max(0.15, s) * (1 - s) * 3 + (grow > 0 ? 0.002 * a.dtDays : 0)))
        if (s < 0.004) s = 0
      }
    }
    a.ail[al.id] = s
    if (before < 0.1 && s >= 0.1) edges.push({ id: al.id, started: true })
    if (before < 0.4 && s >= 0.4) edges.push({ id: al.id, bad: true })
  }
  return edges
}

/** combined hit on growth (0..1 multiplier) from everything wrong */
export function growthFactor(ail: Record<string, number>): number {
  let f = 1
  for (const al of AILMENTS) {
    const s = ail[al.id] ?? 0
    if (s > 0) f *= 1 - al.growthHit * s
  }
  return Math.max(0.03, f)
}

/** how much harm is done to the saleable quality of the harvest (0 none .. 1 worthless), as the sum of what is on the plant */
export function qualityDamage(ail: Record<string, number>): number {
  let keep = 1
  for (const al of AILMENTS) {
    const s = ail[al.id] ?? 0
    if (s > 0) keep *= 1 - al.qualityHit * s
  }
  return 1 - keep
}

export interface AilmentSign {
  id: string
  label: string
  text: string
  part: 'whole plant' | 'old leaves' | 'new leaves' | 'tips' | 'fruit' | 'roots' | 'stems'
  sev: number
  tint?: string
  cause: string
}

const PART: Record<string, AilmentSign['part']> = { aphids: 'new leaves', 'spider-mites': 'old leaves', whitefly: 'old leaves', thrips: 'new leaves', 'fungus-gnats': 'roots', 'powdery-mildew': 'old leaves', botrytis: 'old leaves', 'damping-off': 'stems', tipburn: 'new leaves', 'blossom-end-rot': 'fruit', bolting: 'whole plant' }
const TINT: Record<string, string> = { aphids: '#8fbf5a', 'spider-mites': '#c9c07a', whitefly: '#e9e6d0', thrips: '#b9b7aa', 'fungus-gnats': '#5c4a30', 'powdery-mildew': '#f1f1ea', botrytis: '#8a8a82', 'damping-off': '#6a7a4a', tipburn: '#8a6234', 'blossom-end-rot': '#3a2a1a', bolting: '#d6e08a' }

/** what shows on the plant: early signs only under close inspection, plain signs once it is established */
export function ailmentSigns(ail: Record<string, number>): AilmentSign[] {
  const out: AilmentSign[] = []
  for (const al of AILMENTS) {
    const s = ail[al.id] ?? 0
    if (s < 0.04) continue
    out.push({ id: `ail-${al.id}`, label: al.name.toLowerCase(), text: s < 0.2 ? al.early : al.sign, part: PART[al.id] ?? 'whole plant', sev: s, tint: TINT[al.id], cause: `${al.name}: ${al.fix}` })
  }
  return out
}

/* ------------------------------------------------------------------------------------------------ treatments */

export interface Treatment {
  id: string
  name: string
  /** ailment id -> share of the severity that is left after the treatment, and the days it keeps new infestations off */
  works: Record<string, { left: number; protectDays: number }>
  hint: string
}

const PESTS = ['aphids', 'spider-mites', 'whitefly', 'thrips', 'fungus-gnats']

export const TREATMENTS: Treatment[] = [
  { id: 'neem', name: 'Neem oil spray', works: Object.fromEntries(PESTS.map((p) => [p, { left: 0.45, protectDays: 7 }])), hint: 'Knocks most pests back and puts them off for a week. Spray in the evening.' },
  { id: 'soap', name: 'Insecticidal soap', works: Object.fromEntries(PESTS.map((p) => [p, { left: 0.35, protectDays: 1 }])), hint: 'A fast knockdown with little staying power. Repeat every few days.' },
  { id: 'predators', name: 'Predatory insects and mites', works: { aphids: { left: 0.6, protectDays: 30 }, 'spider-mites': { left: 0.5, protectDays: 30 }, thrips: { left: 0.6, protectDays: 30 }, whitefly: { left: 0.7, protectDays: 30 } }, hint: 'Slow and lasting: they keep the pests down for a month. Not with sprays.' },
  { id: 'sticky-cards', name: 'Sticky traps', works: { traps: { left: 1, protectDays: 30 } }, hint: 'Catch flying pests and show you what you have. Slows them down.' },
  { id: 'bti', name: 'Bti (mosquito dunks)', works: { 'fungus-gnats': { left: 0.1, protectDays: 14 } }, hint: 'Kills gnat larvae in the water and media.' },
  { id: 'sulfur', name: 'Sulfur or potassium bicarbonate', works: { 'powdery-mildew': { left: 0.4, protectDays: 10 } }, hint: 'Halts powdery mildew. Never with oil sprays.' },
  { id: 'fungicide', name: 'Fungicide', works: { 'powdery-mildew': { left: 0.2, protectDays: 14 }, botrytis: { left: 0.25, protectDays: 14 } }, hint: 'A strong, short fix. The real fix is less humidity and more air.' },
  { id: 'prune-leaves', name: 'Pick off infected leaves', works: { botrytis: { left: 0.5, protectDays: 0 }, 'powdery-mildew': { left: 0.55, protectDays: 0 }, tipburn: { left: 0.6, protectDays: 0 } }, hint: 'Cut and bin them. Costs the plant a little.' },
]
export const getTreatment = (id: string) => TREATMENTS.find((t) => t.id === id)

/** returns what was affected, for the log */
export function applyTreatment(ail: Record<string, number>, shield: Record<string, number>, id: string, t: number): string[] {
  const tr = getTreatment(id)
  if (!tr) return []
  const hit: string[] = []
  for (const [k, v] of Object.entries(tr.works)) {
    if (k === 'traps') {
      shield.traps = t + v.protectDays * 86_400_000
      hit.push('traps')
      continue
    }
    if ((ail[k] ?? 0) > 0) {
      ail[k] = (ail[k] as number) * v.left
      hit.push(k)
    }
    if (v.protectDays > 0) shield[k] = Math.max(shield[k] ?? 0, t + v.protectDays * 86_400_000)
  }
  return hit
}
