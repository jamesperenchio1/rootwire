/** The event log: plain-English lines in a ring buffer. */
import type { EventTone, World } from './types'

export const MAX_EVENTS = 300

/** "HH:MM" on the garden's wall clock at sim time `t` */
export function clockLabel(w: Pick<World, 'offsetMin'>, t: number): string {
  const local = new Date(t + w.offsetMin * 60000)
  return `${String(local.getUTCHours()).padStart(2, '0')}:${String(local.getUTCMinutes()).padStart(2, '0')}`
}

/** "YYYY-MM-DD" on the garden's wall clock */
export const dateLabel = (w: Pick<World, 'offsetMin'>, t: number) => new Date(t + w.offsetMin * 60000).toISOString().slice(0, 10)

export function emit(w: World, text: string, tone: EventTone = 'info', item?: string) {
  w.seq++
  w.events.push({ seq: w.seq, t: w.t, clock: clockLabel(w, w.t), day: Math.floor((w.t - w.startT) / 86_400_000), text, tone, item })
  if (w.events.length > MAX_EVENTS) w.events.splice(0, w.events.length - MAX_EVENTS)
}

/** emit only if this key has not fired in the last `everyS` sim seconds */
export function emitOnce(w: World, key: string, everyS: number, text: string, tone: EventTone = 'info', item?: string): boolean {
  const last = w.seen[key]
  if (last !== undefined && w.t - last < everyS * 1000) return false
  w.seen[key] = w.t
  emit(w, text, tone, item)
  return true
}
