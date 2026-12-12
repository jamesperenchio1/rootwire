/**
 * Free, keyless climate data from Open-Meteo: live weather + 7-day forecast,
 * air quality, and 10 years of history for frost dates and hardiness zone.
 * (Open-Meteo is free for non-commercial use; a paid launch needs their commercial plan.)
 */
import { get as idbGet, set as idbSet } from 'idb-keyval'

export interface Day {
  date: string
  tMax: number
  tMin: number
  rainMm: number
  rainChance: number
  et0Mm: number
  uvMax: number
  code: number
}

export interface Weather {
  timezone: string
  now: { tempC: number; rhPct: number; rainMm: number; windKmh: number; code: number; uv: number; isDay: boolean; soilMoisture?: number }
  days: Day[]
  /** last 3 days (for "it rained yesterday") */
  past: Day[]
  fetchedAt: number
}

export interface Air {
  usAqi?: number
  pm25?: number
  pm10?: number
  ozone?: number
  pollen?: { name: string; level: number }[]
  fetchedAt: number
}

export interface Frost {
  /** median last spring frost, day of the growing-season year (MM-DD) */
  lastSpring?: string
  firstAutumn?: string
  /** frost-free days per year (median) */
  freeDays: number
  /** years in 10 that had any frost */
  frostYears: number
  /** mean of each year's coldest night (°C) */
  extremeMinC: number
  zone: string
  hemisphere: 'N' | 'S'
  /** a latitude guess, not 10 years of local weather */
  estimated?: boolean
}

const key = (kind: string, lat: number, lon: number) => `rootwire:${kind}:${lat.toFixed(2)},${lon.toFixed(2)}`

async function cached<T extends { fetchedAt: number }>(k: string, maxAgeMs: number, load: () => Promise<T>): Promise<T> {
  const hit = (await idbGet(k).catch(() => undefined)) as T | undefined
  if (hit && Date.now() - hit.fetchedAt < maxAgeMs) return hit
  try {
    const fresh = await load()
    void idbSet(k, fresh).catch(() => {})
    return fresh
  } catch (e) {
    if (hit) return hit
    throw e
  }
}

export function weather(lat: number, lon: number): Promise<Weather> {
  return cached(key('wx', lat, lon), 30 * 60_000, async () => {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      '&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,weather_code,uv_index,is_day,soil_moisture_3_to_9cm' +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,et0_fao_evapotranspiration,uv_index_max,weather_code' +
      '&timezone=auto&forecast_days=7&past_days=3'
    const r = await fetch(url, { signal: AbortSignal.timeout(9000) })
    if (!r.ok) throw new Error(`weather ${r.status}`)
    const j = await r.json()
    const d = j.daily
    const days: Day[] = d.time.map((t: string, i: number) => ({
      date: t,
      tMax: d.temperature_2m_max[i] ?? 0,
      tMin: d.temperature_2m_min[i] ?? 0,
      rainMm: d.precipitation_sum[i] ?? 0,
      rainChance: d.precipitation_probability_max[i] ?? 0,
      et0Mm: d.et0_fao_evapotranspiration[i] ?? 0,
      uvMax: d.uv_index_max[i] ?? 0,
      code: d.weather_code[i] ?? 0,
    }))
    const c = j.current
    return {
      timezone: j.timezone,
      now: {
        tempC: c.temperature_2m,
        rhPct: c.relative_humidity_2m,
        rainMm: c.precipitation,
        windKmh: c.wind_speed_10m,
        code: c.weather_code,
        uv: c.uv_index ?? 0,
        isDay: !!c.is_day,
        soilMoisture: c.soil_moisture_3_to_9cm ?? undefined,
      },
      past: days.slice(0, 3),
      days: days.slice(3),
      fetchedAt: Date.now(),
    }
  })
}

export function air(lat: number, lon: number): Promise<Air> {
  return cached(key('air', lat, lon), 60 * 60_000, async () => {
    const url =
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      '&current=us_aqi,pm2_5,pm10,ozone,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,olive_pollen,ragweed_pollen&timezone=auto'
    const r = await fetch(url, { signal: AbortSignal.timeout(9000) })
    if (!r.ok) throw new Error(`air ${r.status}`)
    const c = (await r.json()).current ?? {}
    const pollen = ['alder', 'birch', 'grass', 'mugwort', 'olive', 'ragweed']
      .map((n) => ({ name: n, level: c[`${n}_pollen`] as number }))
      .filter((p) => typeof p.level === 'number' && p.level > 0)
    return { usAqi: c.us_aqi, pm25: c.pm2_5, pm10: c.pm10, ozone: c.ozone, pollen, fetchedAt: Date.now() }
  })
}

const pad = (n: number) => String(n).padStart(2, '0')
const md = (d: Date) => `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`

/** USDA-style hardiness zone from the mean annual extreme minimum (°C) */
export function hardinessZone(minC: number): string {
  const f = (minC * 9) / 5 + 32
  const z = Math.floor((f + 60) / 10) + 1
  const half = (f + 60) % 10 >= 5 ? 'b' : 'a'
  if (z < 1) return '1a'
  if (z > 13) return '13b'
  return `${z}${half}`
}

/**
 * Frost statistics from daily minimum temperatures. Seasons run Jan–Dec in the north
 * and Jul–Jun in the south so "spring" always comes before "autumn".
 */
export function frostStats(dates: string[], mins: (number | null)[], lat: number): Frost {
  const hemisphere = lat >= 0 ? 'N' : 'S'
  const seasons = new Map<number, { t: number; v: number }[]>()
  for (let i = 0; i < dates.length; i++) {
    const v = mins[i]
    if (v == null) continue
    const d = new Date(`${dates[i]}T00:00:00Z`)
    let y = d.getUTCFullYear()
    let start = Date.UTC(y, 0, 1)
    if (hemisphere === 'S') {
      if (d.getUTCMonth() < 6) y -= 1
      start = Date.UTC(y, 6, 1)
    }
    const t = Math.floor((d.getTime() - start) / 86_400_000)
    if (!seasons.has(y)) seasons.set(y, [])
    seasons.get(y)?.push({ t, v })
  }
  const lasts: number[] = []
  const firsts: number[] = []
  const free: number[] = []
  const extremes: number[] = []
  let frostYears = 0
  for (const [, days] of seasons) {
    if (days.length < 300) continue
    extremes.push(Math.min(...days.map((x) => x.v)))
    const frosty = days.filter((x) => x.v <= 0)
    if (!frosty.length) {
      free.push(365)
      continue
    }
    frostYears++
    const spring = frosty.filter((x) => x.t < 182).map((x) => x.t)
    const autumn = frosty.filter((x) => x.t >= 182).map((x) => x.t)
    const last = spring.length ? Math.max(...spring) : 0
    const first = autumn.length ? Math.min(...autumn) : 365
    lasts.push(last)
    firsts.push(first)
    free.push(Math.max(0, first - last - 1))
  }
  const median = (a: number[]) => {
    if (!a.length) return Number.NaN
    const s = [...a].sort((x, y) => x - y)
    return s[Math.floor(s.length / 2)] as number
  }
  const toMd = (t: number) => {
    if (!Number.isFinite(t)) return undefined
    const base = hemisphere === 'N' ? Date.UTC(2001, 0, 1) : Date.UTC(2001, 6, 1)
    return md(new Date(base + t * 86_400_000))
  }
  const years = seasons.size || 1
  const mostlyFree = frostYears < Math.ceil(years / 3)
  const extremeMinC = extremes.length ? extremes.reduce((a, b) => a + b, 0) / extremes.length : 10
  return {
    lastSpring: mostlyFree ? undefined : toMd(median(lasts)),
    firstAutumn: mostlyFree ? undefined : toMd(median(firsts)),
    freeDays: Math.round(median(free)),
    frostYears: Math.round((frostYears / years) * 10),
    extremeMinC: Math.round(extremeMinC * 10) / 10,
    zone: hardinessZone(extremeMinC),
    hemisphere,
  }
}

export function frost(lat: number, lon: number): Promise<Frost & { fetchedAt: number }> {
  return cached(key('frost', lat, lon), 90 * 86_400_000, async () => {
    const y = new Date().getUTCFullYear()
    const url =
      `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
      `&start_date=${y - 10}-01-01&end_date=${y - 1}-12-31&daily=temperature_2m_min&timezone=auto`
    const r = await fetch(url, { signal: AbortSignal.timeout(9000) })
    if (!r.ok) throw new Error(`history ${r.status}`)
    const j = await r.json()
    return { ...frostStats(j.daily.time, j.daily.temperature_2m_min, lat), fetchedAt: Date.now() }
  })
}

/** WMO weather code → words + emoji-free icon key */
export function sky(code: number): { text: string; icon: 'sun' | 'cloud-sun' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm' } {
  if (code === 0) return { text: 'Clear', icon: 'sun' }
  if (code <= 2) return { text: 'Partly cloudy', icon: 'cloud-sun' }
  if (code === 3) return { text: 'Cloudy', icon: 'cloud' }
  if (code <= 48) return { text: 'Fog', icon: 'fog' }
  if (code <= 67 || (code >= 80 && code <= 82)) return { text: 'Rain', icon: 'rain' }
  if (code <= 77 || code === 85 || code === 86) return { text: 'Snow', icon: 'snow' }
  return { text: 'Storms', icon: 'storm' }
}

export function aqiWord(aqi?: number): { text: string; tone: 'good' | 'ok' | 'bad' | 'awful' } {
  if (aqi == null) return { text: '—', tone: 'ok' }
  if (aqi <= 50) return { text: 'Good', tone: 'good' }
  if (aqi <= 100) return { text: 'Moderate', tone: 'ok' }
  if (aqi <= 150) return { text: 'Unhealthy for some', tone: 'bad' }
  return { text: 'Unhealthy', tone: 'awful' }
}

/**
 * Rough frost dates from latitude alone, used only until (or if) the real history
 * can't be loaded. Marked as an estimate in the UI.
 */
export function frostGuess(lat: number): Frost {
  const a = Math.abs(lat)
  const hemisphere = lat >= 0 ? 'N' : 'S'
  if (a < 28) return { freeDays: 365, frostYears: 0, extremeMinC: 5, zone: '11a', hemisphere, estimated: true }
  const shift = Math.round((a - 28) * 4.2)
  const base = hemisphere === 'N' ? Date.UTC(2001, 1, 1) : Date.UTC(2001, 7, 1)
  const last = new Date(base + shift * 86_400_000)
  const first = new Date(base + (300 - shift * 1.6) * 86_400_000)
  const minC = 10 - (a - 28) * 1.1
  return { lastSpring: md(last), firstAutumn: md(first), freeDays: Math.max(60, Math.round(270 - shift * 2.6)), frostYears: 10, extremeMinC: Math.round(minC), zone: hardinessZone(minC), hemisphere, estimated: true }
}
