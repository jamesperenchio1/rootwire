/**
 * Weather and sun for the simulation.
 *
 * - Real data: hourly arrays (Open-Meteo shape) or the daily forecast the app already caches (`Day[]`).
 * - Fallback: "typical" weather made from the latitude and the date, deterministic for a seed.
 * Everything is a pure function of (time, inputs) so a run is repeatable.
 */
import { dayOfYear, sunPosition } from '@/lib/sun'
import { hashSeed, rngFrom, unit } from './rng'

/** Hourly weather as Open-Meteo returns it (all arrays the same length, one per hour, from `startMs`). */
export interface HourlyWeather {
  /** UTC ms of the first hour */
  startMs: number
  tempC: number[]
  rhPct: number[]
  /** mm that fell in that hour */
  rainMm: number[]
  /** 0..100 */
  cloudPct?: number[]
  windKmh?: number[]
  /** mm reference evapotranspiration in that hour, when the source has it */
  et0Mm?: number[]
}

/** daily numbers like `Day` in climate.ts (kept structural so the engine does not import the browser-only module) */
export interface DailyWeather {
  /** local calendar date, YYYY-MM-DD */
  date: string
  tMax: number
  tMin: number
  rainMm: number
  et0Mm?: number
  code?: number
}

/** climate normals of a place, for typical weather: yearly mean and swing (deg C), mean humidity, share of wet days */
export interface Normals {
  tMeanC: number
  tAmpC: number
  rhPct: number
  wetFrac: number
}

export interface WeatherInput {
  normals?: Normals
  hourly?: HourlyWeather
  days?: DailyWeather[]
}

export interface Wx {
  tempC: number
  rhPct: number
  rainMmH: number
  cloud: number
  windKmh: number
  /** shortwave on a flat surface, W/m2 */
  solarWm2: number
  et0MmH: number
  isDay: boolean
  elevation: number
  azimuth: number
}

/* -------------------------------------------------------------- time zones */

const fmtCache = new Map<string, Intl.DateTimeFormat>()
/** minutes to add to UTC to get the wall clock in `tz` at `ms` (0 when the zone is unknown) */
export function tzOffsetMin(tz: string | undefined, ms: number): number {
  if (!tz) return 0
  try {
    let f = fmtCache.get(tz)
    if (!f) {
      f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
      fmtCache.set(tz, f)
    }
    const p: Record<string, number> = {}
    for (const part of f.formatToParts(new Date(ms))) if (part.type !== 'literal') p[part.type] = Number(part.value)
    const asUtc = Date.UTC(p.year ?? 1970, (p.month ?? 1) - 1, p.day ?? 1, p.hour ?? 0, p.minute ?? 0, p.second ?? 0)
    return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000)
  } catch {
    return 0
  }
}

/* -------------------------------------------------------------- sun */

const rad = Math.PI / 180

/** where the sun is at a UTC time for a place (uses local solar time from longitude) */
export function sunAt(lat: number, lon: number, ms: number): { elevation: number; azimuth: number } {
  const d = new Date(ms)
  const utcHour = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600
  let solar = utcHour + lon / 15
  let shift = 0
  if (solar >= 24) {
    solar -= 24
    shift = 1
  } else if (solar < 0) {
    solar += 24
    shift = -1
  }
  const iso = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + shift)).toISOString().slice(0, 10)
  return sunPosition(lat, dayOfYear(iso), solar)
}

/** clear-sky shortwave W/m2 from sun elevation, reduced by cloud (Kasten-Czeplak) */
export function solarWm2(elevationDeg: number, cloud: number): number {
  if (elevationDeg <= 0) return 0
  const s = Math.sin(elevationDeg * rad)
  const clear = 1000 * s ** 1.15
  return clear * (1 - 0.75 * cloud ** 3.4)
}

/** saturation vapour pressure, kPa */
export const satVp = (t: number) => 0.6108 * Math.exp((17.27 * t) / (t + 237.3))
export const vpd = (t: number, rh: number) => satVp(t) * (1 - Math.min(100, Math.max(0, rh)) / 100)

/** reference evapotranspiration for an hour, mm (radiation term plus a dryness term) */
export function et0Hour(tempC: number, rhPct: number, solar: number, windKmh: number): number {
  const es = satVp(tempC)
  const delta = (4098 * es) / (tempC + 237.3) ** 2
  const rad_ = (1.26 * (delta / (delta + 0.066)) * 0.6 * solar * 0.0036) / 2.45
  const aero = 0.02 * vpd(tempC, rhPct) * (1 + windKmh / 30)
  return Math.max(0, rad_ + aero)
}

/** how much of the hour [h, h+1) lies inside [a, b), 0..1 */
const overlap = (h: number, a: number, b: number) => Math.max(0, Math.min(h + 1, b) - Math.max(h, a))

/* -------------------------------------------------------------- typical weather */

/** annual mean temperature by latitude (rough, good enough for a believable fallback) */
export const meanTempC = (lat: number) => 27 - 0.0087 * lat * lat
const doyOf = (ms: number) => {
  const d = new Date(ms)
  return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86_400_000)
}

interface DayWx {
  tMean: number
  dtr: number
  cloud: number
  rainMm: number
  rainStartH: number
  rainLenH: number
  rhMean: number
  wind: number
}

/** a typical day: seasonal mean and swing from latitude, plus a seeded dry/wet spell */
export function typicalDay(lat: number, dayIndex: number, doy: number, seed: number, n?: Normals): DayWx {
  const r = rngFrom(hashSeed(seed, 'day', dayIndex))
  const amp = n ? n.tAmpC : 0.2 * Math.abs(lat)
  const wetK = n ? n.wetFrac / 0.3 : 1
  const rhK = n ? n.rhPct - 62 : 0
  const peak = lat >= 0 ? 202 : 20
  const season = Math.cos(((doy - peak) / 365) * 2 * Math.PI)
  // a slow weather drift across days (smooth noise from nearby days)
  const drift = (unit(seed, 'drift', Math.floor(dayIndex / 4)) * (1 - ((dayIndex % 4) / 4)) + unit(seed, 'drift', Math.floor(dayIndex / 4) + 1) * ((dayIndex % 4) / 4) - 0.5) * 8
  const wetSpell = unit(seed, 'wet', Math.floor(dayIndex / 3)) < 0.28 * wetK
  const wet = wetSpell ? r() < 0.7 : r() < 0.06 * wetK
  const tMean = (n ? n.tMeanC : meanTempC(lat)) + amp * season + drift + (wet ? -1.5 : 0)
  const cloud = wet ? 0.7 + r() * 0.3 : Math.min(0.85, r() * r() * 1.2)
  const rainMm = wet ? 2 + r() * r() * 22 : 0
  return {
    tMean,
    dtr: (wet ? 5 : 9) * (1 + 0.2 * Math.cos((lat * rad) * 2)),
    cloud,
    rainMm,
    rainStartH: 4 + r() * 14,
    rainLenH: 2 + r() * 6,
    rhMean: Math.max(20, Math.min(98, (wet ? 85 : 55 + 15 * r()) + rhK * (wet ? 0.3 : 1))),
    wind: 6 + r() * 14,
  }
}

/* -------------------------------------------------------------- the model the world uses */

export interface WeatherModel {
  at(ms: number, offsetMin: number): Wx
  /** where the numbers came from, for the UI */
  source: 'real' | 'forecast' | 'typical'
}

const smooth = (a: number[], i: number, f: number) => (a[i] ?? a[a.length - 1] ?? 0) * (1 - f) + (a[i + 1] ?? a[i] ?? a[a.length - 1] ?? 0) * f

function finish(lat: number, lon: number, ms: number, c: { tempC: number; rhPct: number; rainMmH: number; cloud: number; windKmh: number; et0MmH?: number }, sunMs = ms): Wx {
  const sun = sunAt(lat, lon, sunMs)
  const solar = solarWm2(sun.elevation, c.rainMmH > 0.1 ? Math.max(c.cloud, 0.85) : c.cloud)
  return {
    tempC: c.tempC,
    rhPct: Math.max(5, Math.min(100, c.rhPct)),
    rainMmH: c.rainMmH,
    cloud: c.cloud,
    windKmh: c.windKmh,
    solarWm2: solar,
    et0MmH: c.et0MmH ?? et0Hour(c.tempC, c.rhPct, solar, c.windKmh),
    isDay: sun.elevation > 0,
    elevation: sun.elevation,
    azimuth: sun.azimuth,
  }
}

/** the "mild temperate spring" day of the year used when there is no real place: mid June in the north, mid December in the south */
const MILD_DOY = (lat: number) => (lat >= 0 ? 160 : 342)

function typicalModel(lat: number, lon: number, seed: number, mild = false, normals?: Normals): WeatherModel {
  const cache = new Map<number, DayWx>()
  const day = (di: number, ms: number) => {
    let d = cache.get(di)
    if (!d) {
      d = typicalDay(lat, di, mild ? MILD_DOY(lat) : doyOf(ms), seed, normals)
      if (cache.size > 40) cache.clear()
      cache.set(di, d)
    }
    return d
  }
  return {
    source: 'typical',
    at(ms, offsetMin) {
      const local = ms + offsetMin * 60000
      const di = Math.floor(local / 86_400_000)
      const h = (local / 3_600_000) % 24
      const d = day(di, local)
      // diurnal curve: coldest ~05:00, warmest ~15:00
      // mild: a gentle warm-up so tender crops (tomatoes like 16 C nights) are comfortable on a first run
      const tempC = d.tMean + (mild ? 3 : 0) + (d.dtr / 2) * Math.cos(((h - 15) / 24) * 2 * Math.PI)
      const rainMmH = d.rainMm > 0 ? (d.rainMm / d.rainLenH) * overlap(Math.floor(h), d.rainStartH, d.rainStartH + d.rainLenH) : 0
      const raining = rainMmH > 0
      const rh = d.rhMean + 18 * Math.cos(((h - 5) / 24) * 2 * Math.PI) - (tempC - d.tMean) * 1.2
      // mild: the sun follows the same spring date as the temperatures (same time of day, shifted date)
      const sunMs = mild ? ms + (MILD_DOY(lat) - doyOf(ms)) * 86_400_000 : ms
      return finish(lat, lon, ms, { tempC, rhPct: raining ? 95 : rh, rainMmH, cloud: raining ? 0.95 : d.cloud, windKmh: d.wind }, sunMs)
    },
  }
}

function hourlyModel(lat: number, lon: number, w: HourlyWeather, fallback: WeatherModel): WeatherModel {
  const n = w.tempC.length
  const end = w.startMs + n * 3_600_000
  return {
    source: 'real',
    at(ms, offsetMin) {
      if (ms < w.startMs || ms >= end - 3_600_000) return fallback.at(ms, offsetMin)
      const x = (ms - w.startMs) / 3_600_000
      const i = Math.floor(x)
      const f = x - i
      const rain = w.rainMm[i] ?? 0
      return finish(lat, lon, ms, {
        tempC: smooth(w.tempC, i, f),
        rhPct: smooth(w.rhPct, i, f),
        rainMmH: rain,
        cloud: w.cloudPct ? smooth(w.cloudPct, i, f) / 100 : rain > 0.1 ? 0.9 : 0.3,
        windKmh: w.windKmh ? smooth(w.windKmh, i, f) : 8,
        et0MmH: w.et0Mm ? w.et0Mm[i] : undefined,
      })
    },
  }
}

/** build hourly-like weather from the daily forecast: diurnal temperature, rain spread over a few hours */
function dailyModel(lat: number, lon: number, days: DailyWeather[], fallback: WeatherModel, seed: number): WeatherModel {
  const byDate = new Map(days.map((d) => [d.date, d]))
  return {
    source: 'forecast',
    at(ms, offsetMin) {
      const local = ms + offsetMin * 60000
      const iso = new Date(local).toISOString().slice(0, 10)
      const d = byDate.get(iso)
      if (!d) return fallback.at(ms, offsetMin)
      const h = (local / 3_600_000) % 24
      const mean = (d.tMax + d.tMin) / 2
      const half = (d.tMax - d.tMin) / 2
      const tempC = mean + half * Math.cos(((h - 15) / 24) * 2 * Math.PI)
      const r = rngFrom(hashSeed(seed, 'rain', iso))
      const start = 3 + r() * 15
      const len = 2 + r() * 5
      const rainMmH = d.rainMm >= 0.3 ? (d.rainMm / len) * overlap(Math.floor(h), start, start + len) : 0
      const raining = rainMmH > 0
      const cloud = d.rainMm >= 0.3 ? 0.85 : Math.min(0.8, (d.code ?? 0) >= 2 ? 0.55 : 0.15 + r() * 0.2)
      const rh = 75 - ((tempC - d.tMin) / Math.max(1, d.tMax - d.tMin)) * 30
      let et0: number | undefined
      if (d.et0Mm !== undefined) {
        // spread the day's ET0 along the sun
        const sun = sunAt(lat, lon, ms)
        let total = 0
        for (let k = 0; k < 24; k++) total += Math.max(0, sunAt(lat, lon, Math.floor(local / 86_400_000) * 86_400_000 - offsetMin * 60000 + k * 3_600_000).elevation) ** 1.15
        et0 = total > 0 ? (d.et0Mm * Math.max(0, sun.elevation) ** 1.15) / total : d.et0Mm / 24
      }
      return finish(lat, lon, ms, { tempC, rhPct: raining ? 95 : rh, rainMmH, cloud: raining ? 0.95 : cloud, windKmh: 8, et0MmH: et0 })
    },
  }
}

/**
 * `mild`: with no real place and no forecast, use a mild temperate spring day instead of whatever the
 * calendar says (a first impression in December should not be a frozen garden).
 */
export function makeWeather(lat: number, lon: number, seed: number, input?: WeatherInput, mild = false): WeatherModel {
  const typ = typicalModel(lat, lon, seed, mild, input?.normals)
  const daily = input?.days?.length ? dailyModel(lat, lon, input.days, typ, seed) : typ
  return input?.hourly?.tempC.length ? hourlyModel(lat, lon, input.hourly, daily) : daily
}
