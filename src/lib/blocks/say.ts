/** Plain-English read-back of a program ("When soil in Bed 1 is below 30%, the pump runs for 10 s ..."). */
import type { Action, Condition, Rule, Trigger } from '@/engine/rules'
import type { Garden } from '@/model/garden'
import { channelOf, type GardenParts, lc, opWords, partsOf } from './parts'
import { DAY_CHOICES } from './toRules'

export function dur(s: number): string {
  if (s < 90 && s !== 60) return `${s} s`
  if (s < 3600 * 2 && s % 60 === 0) return s === 60 ? '1 min' : `${s / 60} min`
  if (s % 3600 === 0) return `${s / 3600} h`
  if (s < 3600) return `${Math.round(s / 6) / 10} min`
  return `${Math.round(s / 360) / 10} h`
}

const unitText = (u: string, n: number) => {
  if (!u || u.startsWith('(')) return ''
  return u === '%' || u === '°C' ? u : ` ${u}`
}
const numText = (n: number) => String(Math.round(n * 100) / 100)

export function sensorPhrase(g: Garden, p: GardenParts, ref: { item: string; channel?: string }): string {
  const ch = channelOf(g, ref)
  const found = p.sensors.find((s) => s.item === ref.item && s.channel === (ref.channel ?? ch?.id))
  return found?.phrase ?? 'a sensor that was removed'
}

function condText(g: Garden, p: GardenParts, c: Condition): string {
  switch (c.kind) {
    case 'sensor': {
      const ch = channelOf(g, c.sensor)
      return `${sensorPhrase(g, p, c.sensor)} ${opWords(c.op)} ${numText(c.value)}${unitText(ch?.unit ?? '', c.value)}`
    }
    case 'time':
      return `the time is between ${c.from} and ${c.to}`
    case 'not':
      return `not (${condText(g, p, c.cond)})`
    case 'any':
      return `any of: ${c.conds.map((x) => condText(g, p, x)).join(' / ')}`
  }
}

function trigText(g: Garden, p: GardenParts, t: Trigger): string {
  switch (t.type) {
    case 'sensor': {
      const ch = channelOf(g, t.sensor)
      return `When ${sensorPhrase(g, p, t.sensor)} ${opWords(t.op)} ${numText(t.value)}${unitText(ch?.unit ?? '', t.value)}`
    }
    case 'time': {
      const d = DAY_CHOICES.find((x) => (x.days ? t.days && x.days.length === t.days.length && x.days.every((y) => t.days?.includes(y)) : !t.days))
      return `Every ${d?.words ?? 'chosen day'} at ${t.at}`
    }
    case 'every':
      return t.everyS === 60 ? 'Every minute' : t.everyS === 3600 ? 'Every hour' : `Every ${dur(t.everyS).replace(' s', ' seconds').replace(' min', ' minutes').replace(' h', ' hours')}`
    case 'window':
      return `Between ${t.from} and ${t.to}`
    case 'start':
      return 'When the garden starts'
    case 'always':
      return 'All the time'
  }
}

function actText(p: GardenParts, a: Action): string {
  const nm = (item: string) => p.actuators.find((x) => x.item === item)?.phrase ?? `the ${lc(p.nameOf(item))}`
  switch (a.do) {
    case 'run':
      return `${nm(a.target.item)} runs for ${dur(a.forS)}`
    case 'on':
      return `turn ${nm(a.target.item)} on`
    case 'off':
      return `turn ${nm(a.target.item)} off`
    case 'hold':
      return `keep ${nm(a.target.item)} on`
    case 'notify':
      return `${a.tone === 'warn' ? 'warn me' : a.tone === 'bad' ? 'alert me' : 'tell me'}: "${a.text}"`
  }
}

/** one sentence per rule */
export function describeRule(g: Garden, r: Rule, parts: GardenParts = partsOf(g)): string {
  let s = trigText(g, parts, r.when)
  if (r.if?.length) s += `, and only if ${r.if.map((c) => condText(g, parts, c)).join(' and ')}`
  s += `, ${r.do.map((a) => actText(parts, a)).join(', then ')}`
  if (r.cooldownS !== undefined && r.cooldownS > 0 && r.when.type !== 'window' && r.when.type !== 'time')
    s += ` (at most every ${dur(r.cooldownS)})`
  if (r.enabled === false) s += ' [switched off]'
  return `${s}.`
}

export const describeRules = (g: Garden, rules: Rule[]): string[] => {
  const p = partsOf(g)
  return rules.map((r) => describeRule(g, r, p))
}

/** a short name for the event log: "Run pump when soil is dry" style */
export function autoName(g: Garden, r: Rule, parts: GardenParts = partsOf(g)): string {
  const a = r.do[0]
  const target = a && a.do !== 'notify' ? lc(parts.nameOf(a.target.item)) : ''
  switch (a?.do) {
    case 'run':
      return `Run ${target}`
    case 'hold':
    case 'on':
      return `Switch ${target} on`
    case 'off':
      return `Switch ${target} off`
    case 'notify':
      return 'Tell me'
    default:
      return 'Rule'
  }
}
