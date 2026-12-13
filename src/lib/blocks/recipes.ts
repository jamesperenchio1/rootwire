/**
 * Recipes: ready-made rule stacks that use the parts that are really in the garden.
 * A recipe is just a list of Rules, so dropping one in goes through `fromRules` like everything else.
 * When the garden lacks a part the recipe says plainly what to add, and (where a starter kit does it) offers the kit.
 */
import { autoWaterRules, lightRules, type Rule, watchTankRules } from '@/engine/rules'
import { getSmart } from '@/catalog/smart'
import { nearestReservoir } from '@/lib/dosing'
import { type KitId, kitsFor } from '@/lib/kits'
import { type Garden, type Item, uid } from '@/model/garden'
import { type ActuatorChoice, channelOf, partsOf, type SensorChoice } from './parts'
import { boardsReached } from './validate'

export interface RecipeKit {
  id: KitId
  label: string
  /** the bed, pot, tent or tank the kit button applies to */
  target: string
}
export interface RecipeResult {
  ok: boolean
  rules: Rule[]
  /** plain words: what to add when ok is false */
  missing?: string
  kit?: RecipeKit
  /** a friendly remark when the recipe made a choice for you */
  note?: string
}
export interface Recipe {
  id: string
  name: string
  hint: string
  /** phosphor icon name the editor shows */
  icon: 'drop' | 'sun' | 'bell' | 'flask' | 'fan'
  build: (g: Garden, boardId?: string) => RecipeResult
}

/** parts wired to (or looked after by) this board come first */
function prefer<T extends { item: string }>(g: Garden, list: T[], boardId?: string): T[] {
  if (!boardId) return list
  const mine = list.filter((x) => boardsReached(g, x.item).includes(boardId))
  const rest = list.filter((x) => !mine.includes(x))
  return [...mine, ...rest]
}

function kitFor(g: Garden, id: KitId): RecipeKit | undefined {
  const target = g.items.find((i) => kitsFor(i.thing).some((k) => k.id === id))
  const k = target ? kitsFor(target.thing).find((x) => x.id === id) : undefined
  return target && k ? { id, label: k.label.replace('this bed', 'this bed'), target: target.id } : undefined
}

const bySmart = (g: Garden, smartId: string): Item[] => g.items.filter((i) => getSmart(i.thing)?.id === smartId)
const rid = () => uid('r')

/** "when a reading crosses a line, dose for a few seconds, then wait for it to mix" */
function doseRecipe(o: { id: string; name: string; hint: string; channel: 'ph' | 'ec'; op: '<' | '>'; value: number; dose: 'ph-down' | 'ph-up' | 'nutrient'; forS: number; cooldownS: number; say: string; probe: string; pump: string }): Recipe {
  return {
    id: o.id,
    name: o.name,
    hint: o.hint,
    icon: 'flask',
    build(g, boardId) {
      const p = partsOf(g)
      const probe = prefer(g, p.sensors.filter((s) => s.channel === o.channel), boardId)[0]
      // the pump has to stand at the tank the probe is in, or it would dose water nobody is measuring
      const tank = probe ? nearestReservoir(g, probe.item) : undefined
      const pump = prefer(g, p.actuators.filter((a) => a.dose === o.dose && nearestReservoir(g, a.item) === tank), boardId)[0]
      if (!probe || !pump) {
        const need = [!probe && o.probe, !pump && o.pump].filter(Boolean).join(' and ')
        return { ok: false, rules: [], missing: `Needs ${need}. Add them from Smart parts (the pump stands beside the same tank as the probe), then wire them to the board.` }
      }
      const rule: Rule = {
        id: rid(),
        name: o.name,
        when: { type: 'sensor', sensor: { item: probe.item, channel: o.channel }, op: o.op, value: o.value },
        do: [
          { do: 'notify', text: o.say, tone: 'warn' },
          { do: 'run', target: { item: pump.item }, forS: o.forS, maxRunS: 60 },
        ],
        cooldownS: o.cooldownS,
      }
      return { ok: true, rules: [rule], note: `Uses ${probe.label} and ${pump.label}.` }
    },
  }
}

export const RECIPES: Recipe[] = [
  {
    id: 'water-when-dry',
    name: 'Water when dry',
    hint: 'When the soil is dry, run the pump for a bit, then rest.',
    icon: 'drop',
    build(g, boardId) {
      const p = partsOf(g)
      const soil = prefer(g, p.sensors.filter((s) => s.channel === 'moisture'), boardId)
      const pumps = prefer(g, p.actuators.filter((a) => a.kind === 'pump' || a.kind === 'valve'), boardId)
      if (!soil.length || !pumps.length) {
        const need = [!soil.length && 'a soil moisture sensor', !pumps.length && 'a water pump'].filter(Boolean).join(' and ')
        return { ok: false, rules: [], missing: `Needs ${need}. The "Auto-water" kit adds both.`, kit: kitFor(g, 'auto-water') }
      }
      // keep a sensor and pump that the auto-water kit paired up together
      const kit = (g.intents ?? []).find((k) => k.kind === 'auto-water' && k.items.some((id) => soil.some((s) => s.item === id)) && k.items.some((id) => pumps.some((a) => a.item === id)))
      const s: SensorChoice = (kit && soil.find((x) => kit.items.includes(x.item))) || (soil[0] as SensorChoice)
      const a: ActuatorChoice = (kit && pumps.find((x) => kit.items.includes(x.item))) || (pumps[0] as ActuatorChoice)
      return { ok: true, rules: autoWaterRules({ id: rid(), sensor: s.item, pump: a.item, below: 30, runS: 10, cooldownS: 600, name: 'Water when dry' }), note: `Uses ${s.label} and ${a.label}.` }
    },
  },
  {
    id: 'lights-timer',
    name: 'Lights on a timer',
    hint: 'The grow light is on from 06:00 to 22:00 every day.',
    icon: 'sun',
    build(g, boardId) {
      const p = partsOf(g)
      const lights = prefer(g, p.actuators.filter((a) => a.kind === 'light'), boardId)
      if (!lights.length) return { ok: false, rules: [], missing: 'Needs a grow light. The "Light this" kit adds one.', kit: kitFor(g, 'light') }
      return { ok: true, rules: lightRules({ id: rid(), light: (lights[0] as ActuatorChoice).item, from: '06:00', to: '22:00', name: 'Lights on a timer' }), note: `Uses ${(lights[0] as ActuatorChoice).label}.` }
    },
  },
  {
    id: 'tank-low',
    name: 'Warn me when the tank is low',
    hint: 'Sends you a warning when the water tank drops under 20%.',
    icon: 'bell',
    build(g, boardId) {
      const p = partsOf(g)
      const level = prefer(g, p.sensors.filter((s) => s.channel === 'percent'), boardId)[0]
      const float = prefer(g, p.sensors.filter((s) => getSmart(g.items.find((i) => i.id === s.item)?.thing ?? '')?.id === 'sensor-float'), boardId)[0]
      if (!level && !float) return { ok: false, rules: [], missing: 'Needs a tank level sensor or a float switch. The "Watch my tank" kit adds both.', kit: kitFor(g, 'watch-tank') }
      const rules = watchTankRules({ id: rid(), level: level?.item, float: level ? undefined : float?.item, below: 20, name: 'Warn me when the tank is low' }).map((r) => ({ ...r, id: rid() }))
      return { ok: true, rules, note: `Uses ${(level ?? float)?.label}.` }
    },
  },
  doseRecipe({
    id: 'keep-ph',
    name: 'Keep pH down',
    hint: 'If the nutrient water goes above pH 6.2, dose pH Down for 3 seconds, then wait half an hour for it to mix.',
    channel: 'ph',
    op: '>',
    value: 6.2,
    dose: 'ph-down',
    forS: 3,
    cooldownS: 1800,
    say: 'The pH is above 6.2. Dosing a little pH Down.',
    probe: 'a pH probe',
    pump: 'a pH Down dosing pump',
  }),
  doseRecipe({
    id: 'raise-ph',
    name: 'Keep pH up',
    hint: 'If the nutrient water drops below pH 5.6, dose pH Up for 3 seconds, then wait half an hour.',
    channel: 'ph',
    op: '<',
    value: 5.6,
    dose: 'ph-up',
    forS: 3,
    cooldownS: 1800,
    say: 'The pH is below 5.6. Dosing a little pH Up.',
    probe: 'a pH probe',
    pump: 'a pH Up dosing pump',
  }),
  doseRecipe({
    id: 'feed-ec',
    name: 'Keep the feed strong',
    hint: 'If the feed strength drops below EC 1.2, dose nutrients for 5 seconds, then wait half an hour.',
    channel: 'ec',
    op: '<',
    value: 1.2,
    dose: 'nutrient',
    forS: 5,
    cooldownS: 1800,
    say: 'The feed is weak (EC below 1.2). Dosing nutrients.',
    probe: 'an EC probe',
    pump: 'a nutrient dosing pump',
  }),
  {
    id: 'fan-hot',
    name: 'Fan when hot',
    hint: 'The fan is on while the air is hotter than 28 °C.',
    icon: 'fan',
    build(g, boardId) {
      const p = partsOf(g)
      const temp = prefer(g, p.sensors.filter((s) => s.channel === 'temperature' && getSmart(g.items.find((i) => i.id === s.item)?.thing ?? '')?.id !== 'sensor-watertemp'), boardId)[0]
      const fan = prefer(g, p.actuators.filter((a) => a.kind === 'fan'), boardId)[0]
      if (!temp || !fan) {
        const need = [!temp && 'an air temperature sensor', !fan && 'a fan'].filter(Boolean).join(' and ')
        return { ok: false, rules: [], missing: `Needs ${need}. Add them from Smart parts and wire them to the board.${!fan && !bySmart(g, 'fan').length ? ' (Fans are not in the Smart parts list yet; name a part "Fan" to use it here.)' : ''}` }
      }
      const rule: Rule = {
        id: rid(),
        name: 'Fan when hot',
        when: { type: 'sensor', sensor: { item: temp.item, channel: 'temperature' }, op: '>', value: 28, release: 25 },
        do: [{ do: 'hold', target: { item: fan.item } }],
      }
      return { ok: true, rules: [rule], note: `Uses ${temp.label} and ${fan.label}.` }
    },
  },
]

export const getRecipe = (id: string) => RECIPES.find((r) => r.id === id)

const sigOf = (g: Garden, r: Rule): string => {
  const w = r.when
  const trig = w.type === 'sensor' ? `sensor:${w.sensor.item}|${channelOf(g, w.sensor)?.id ?? w.sensor.channel ?? ''}` : w.type
  const targets = r.do
    .map((a) => (a.do === 'notify' ? 'notify' : a.target.item))
    .sort()
    .join(',')
  return `${trig}>${targets}`
}

/** an existing rule that does the same job as `rule` (same trigger sensor/kind and same parts), if any: its index in `existing` */
export function similarRule(g: Garden, existing: Rule[], rule: Rule): number {
  const want = sigOf(g, rule)
  return existing.findIndex((r) => sigOf(g, r) === want)
}
