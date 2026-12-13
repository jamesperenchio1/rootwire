/**
 * Plain-English rules: type "if pH is above 6.2, dose pH down for 3 seconds" and get a rule.
 *
 * It is a small, honest grammar, not a language model: it understands one trigger and one action per sentence, and when
 * it does not understand it says which part it could not follow. The rule it builds is the same `Rule` the block editor
 * makes, and the read-back is the same sentence `describeRule` writes, so what you typed and what the board will do can
 * be compared by eye before you accept it.
 *
 *   if pH is above 6.2 dose pH down for 3 seconds, wait 30 minutes
 *   when the soil moisture is below 30% water the bed for 2 minutes
 *   every day at 7:30 run the pump for 90 seconds
 *   every 6 hours run the pump for 20 seconds
 *   keep the light on from 06:00 to 22:00
 *   when the air temperature is above 28 turn the fan on until it is below 25
 *   when the tank level is below 20% warn me
 */
import type { Cmp, Rule, Trigger } from '@/engine/rules'
import type { Garden } from '@/model/garden'
import { uid } from '@/model/garden'
import { type ActuatorChoice, type GardenParts, partsOf, type SensorChoice } from './parts'

export type English = { ok: true; rule: Rule; note?: string } | { ok: false; error: string }

const NUM = '(-?\\d+(?:\\.\\d+)?)'

/** how people say each channel */
const CHANNEL_WORDS: Record<string, RegExp> = {
  ph: /\bph\b/,
  ec: /\bec\b|feed strength|nutrient strength|\btds\b/,
  moisture: /moist|\bsoil\b|\bdry\b|\bwet\b/,
  temperature: /temp|\bhot\b|\bcold\b|\bwarm\b/,
  humidity: /humid/,
  percent: /level|\bfull\b|\bempty\b|\blow\b/,
  lux: /\blight level\b|\blux\b|bright/,
  level: /float|water ok/,
  raining: /\brain/,
}


const toSeconds = (n: number, unit: string) => (/^h/.test(unit) ? n * 3600 : /^m/.test(unit) ? n * 60 : n)

function time(s: string): string | undefined {
  const m = s.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i)
  if (!m) return undefined
  let h = Number(m[1])
  const min = Number(m[2] ?? 0)
  const ap = m[3]?.toLowerCase()
  if (ap === 'pm' && h < 12) h += 12
  if (ap === 'am' && h === 12) h = 0
  if (h > 23 || min > 59) return undefined
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

function pickSensor(text: string, parts: GardenParts): SensorChoice | undefined {
  const hits = parts.sensors.filter((s) => CHANNEL_WORDS[s.channel]?.test(text))
  if (!hits.length) return undefined
  const water = /\bwater\b|\btank\b|\bnutrient/.test(text)
  const score = (s: SensorChoice) => (s.label.toLowerCase().split(/\W+/).filter((w) => w.length > 2 && text.includes(w)).length) + (water && /water|tank/i.test(s.label) ? 1 : 0)
  return [...hits].sort((a, b) => score(b) - score(a))[0]
}

function pickActuator(text: string, parts: GardenParts): ActuatorChoice | undefined {
  const dose = /ph[ -]?down|lower the ph|acid/.test(text) ? 'ph-down' : /ph[ -]?up|raise the ph|base\b/.test(text) ? 'ph-up' : /nutrient|\bfeed\b|fertili[sz]er|dose.*\bec\b/.test(text) ? 'nutrient' : undefined
  if (dose) return parts.actuators.find((a) => a.dose === dose)
  const kind = /\blight|\blamp|\bled\b/.test(text) ? 'light' : /\bfan\b/.test(text) ? 'fan' : /\bvalve\b|\btap\b/.test(text) ? 'valve' : /\bair\b|bubbl|aerat/.test(text) ? 'air' : /\bpump\b|\bwater\b|irrigat/.test(text) ? 'pump' : undefined
  const pool = parts.actuators.filter((a) => (kind ? a.kind === kind : a.kind !== 'doser'))
  const named = pool.find((a) => a.label.toLowerCase().split(/\W+/).some((w) => w.length > 3 && text.includes(w)))
  return named ?? pool[0]
}

export function parseRule(g: Garden, raw: string, boardId?: string, parts: GardenParts = partsOf(g)): English {
  const text = raw.toLowerCase().replace(/[,;]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!text) return { ok: false, error: 'Type a rule, for example: if pH is above 6.2, dose pH down for 3 seconds.' }
  const id = uid('r')
  const base = { id, board: boardId }
  const warn = /\b(warn|tell|alert|notify|message)\b/.test(text)
  const target = warn ? undefined : pickActuator(text, parts)
  if (!warn && !target) return { ok: false, error: 'I could not tell which part to switch. Name it: the pump, the light, the fan, the pH down pump.' }

  const forM = text.match(new RegExp(`for ${NUM}\\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\\b`))
  const waitM = text.match(new RegExp(`(?:wait|at most every|no more than every|then rest)\\s*${NUM}\\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\\b`))
  const isDose = !!target?.dose
  const forS = forM ? toSeconds(Number(forM[1]), forM[2] as string) : isDose ? 3 : 30
  const cooldownS = waitM ? toSeconds(Number(waitM[1]), waitM[2] as string) : isDose ? 1800 : undefined
  const action = warn
    ? ({ do: 'notify', text: raw.replace(/^(if|when)\b.*?\b(warn me|tell me|alert me)\b\s*/i, '').trim() || 'Check the garden', tone: 'warn' } as const)
    : { do: 'run', target: { item: (target as ActuatorChoice).item }, forS, ...(isDose ? { maxRunS: 60 } : {}) }

  // ---- every N minutes/hours
  const every = text.match(new RegExp(`every ${NUM}\\s*(minutes?|mins?|hours?|hrs?|h|m)\\b`))
  if (every) {
    const when: Trigger = { type: 'every', everyS: toSeconds(Number(every[1]), every[2] as string) }
    return { ok: true, rule: { ...base, when, do: [action as Rule['do'][number]] } }
  }
  // ---- from X to Y: keep it on in a window
  const win = text.match(/(?:from|between)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s+(?:to|and|until|till)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/)
  if (win && target) {
    const from = time(win[1] as string)
    const to = time(win[2] as string)
    if (!from || !to) return { ok: false, error: 'I could not read those times. Use 24-hour times like 06:00 to 22:00.' }
    return { ok: true, rule: { ...base, when: { type: 'window', from, to }, do: [{ do: 'hold', target: { item: target.item } }] } }
  }
  // ---- sensor trigger
  const trig = text.match(new RegExp(`^(?:if|when|whenever|once)\\s+(.*?)\\s*(?:(?:is |goes |gets |drops |falls )?(?:above|over|higher than|greater than|more than|below|under|lower than|less than|drops below|falls below))\\s*${NUM}\\s*(?:%|c|°c|ph|ms)?`))
  if (trig) {
    const sensor = pickSensor(trig[1] as string, parts) ?? pickSensor(text, parts)
    if (!sensor) return { ok: false, error: `I could not find a sensor for "${trig[1]}". The sensors here: ${parts.sensors.map((s) => s.label).join(', ') || 'none yet'}.` }
    const above = /(above|over|higher than|greater than|more than)\s*-?\d/.test(text)
    const value = Number(trig[2])
    const untilM = text.match(new RegExp(`until (?:it (?:is|gets|drops|falls|goes) )?(?:below|under|above|over)?\\s*${NUM}`))
    const hold = !warn && /\b(on|keep|hold)\b/.test(text) && !forM
    const when: Trigger = { type: 'sensor', sensor: { item: sensor.item, channel: sensor.channel }, op: (above ? '>' : '<') as Cmp, value, ...(hold && untilM ? { release: Number(untilM[1]) } : {}) }
    const act = hold && target ? ({ do: 'hold', target: { item: target.item } } as const) : action
    return { ok: true, rule: { ...base, when, do: [act as Rule['do'][number]], ...(cooldownS ? { cooldownS } : {}) } }
  }
  // ---- at a time of day
  const at = text.match(/(?:every (?:day|morning|evening|night)|daily|each day|at)\s*(?:at\s*)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/)
  if (at || /every morning/.test(text)) {
    const t = at ? time(at[1] as string) : '07:00'
    if (!t) return { ok: false, error: 'I could not read that time. Use something like 7:30 or 6pm.' }
    return { ok: true, rule: { ...base, when: { type: 'time', at: t }, do: [action as Rule['do'][number]] } }
  }
  return { ok: false, error: 'I did not follow that. Try: "if pH is above 6.2, dose pH down for 3 seconds", "every day at 7:30 run the pump for 90 seconds", or "keep the light on from 06:00 to 22:00".' }
}
