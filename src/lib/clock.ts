/**
 * "Now" for things that stamp the garden (sowing dates, picking times). Normally the real clock. In a game the world
 * runs on its own clock, days faster than the wall, so a seed sown "now" must carry the game's date or it would
 * be planted in the past (or future) of the simulation. The game sets the source; nothing else needs to know.
 */
let source: (() => number) | undefined

export const setClockSource = (f: (() => number) | undefined) => {
  source = f
}
export const nowMs = () => (source ? source() : Date.now())
export const nowIso = () => new Date(nowMs()).toISOString()
export const nowDate = () => new Date(nowMs())
