/**
 * Approximate solar position (NOAA simplified, good to about 1°): enough for
 * lighting a scene and showing where the sun sits through the day.
 */
const rad = Math.PI / 180

export function dayOfYear(iso: string): number {
  const d = new Date(`${iso}T00:00:00Z`)
  return Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000) + 1
}

/** Elevation and azimuth (degrees, azimuth clockwise from north) at local solar time `hour`. */
export function sunPosition(
  latDeg: number,
  doy: number,
  hour: number,
): { elevation: number; azimuth: number } {
  const g = ((2 * Math.PI) / 365) * (doy - 1 + (hour - 12) / 24)
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g)
  const ha = (hour - 12) * 15 * rad
  const lat = latDeg * rad
  const cosZen = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha)
  const zen = Math.acos(Math.min(1, Math.max(-1, cosZen)))
  const elevation = 90 - zen / rad
  const sinZ = Math.sin(zen) || 1e-9
  let az =
    Math.acos(Math.min(1, Math.max(-1, (Math.sin(decl) - Math.sin(lat) * cosZen) / (Math.cos(lat) * sinZ)))) /
    rad
  if (ha > 0) az = 360 - az
  return { elevation, azimuth: az }
}

/** Hours of daylight (sun above the horizon). */
export function dayLength(latDeg: number, doy: number): number {
  let n = 0
  for (let h = 0; h < 24; h += 0.25) if (sunPosition(latDeg, doy, h).elevation > 0) n += 0.25
  return n
}
