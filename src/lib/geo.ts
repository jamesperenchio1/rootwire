import type { Place } from '@/model/garden'

/** Ask the browser where we are; resolves undefined if refused or slow. */
export function browserPosition(timeoutMs = 9000): Promise<{ lat: number; lon: number } | undefined> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(undefined)
    const t = setTimeout(() => resolve(undefined), timeoutMs)
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(t)
        resolve({ lat: p.coords.latitude, lon: p.coords.longitude })
      },
      () => {
        clearTimeout(t)
        resolve(undefined)
      },
      { enableHighAccuracy: false, maximumAge: 3600_000, timeout: timeoutMs },
    )
  })
}

/**
 * Place name for coordinates. BigDataCloud's free client-side endpoint (no key) also
 * falls back to the visitor's IP location when called without coordinates.
 */
export async function reverseGeocode(pos?: { lat: number; lon: number }): Promise<Place | undefined> {
  const q = pos ? `latitude=${pos.lat}&longitude=${pos.lon}&` : ''
  try {
    const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?${q}localityLanguage=en`, { signal: AbortSignal.timeout(7000) })
    if (!r.ok) throw new Error()
    const j = (await r.json()) as { latitude: number; longitude: number; city?: string; locality?: string; principalSubdivision?: string; countryName?: string; countryCode?: string }
    const country = j.countryName && j.countryName.length <= 14 ? j.countryName : j.countryCode
    const name = [j.city || j.locality, j.principalSubdivision, country].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ')
    return { name: name || 'My place', lat: pos?.lat ?? j.latitude, lon: pos?.lon ?? j.longitude, countryCode: j.countryCode, source: pos ? 'gps' : 'search' }
  } catch {
    return pos ? { name: `${pos.lat.toFixed(2)}, ${pos.lon.toFixed(2)}`, lat: pos.lat, lon: pos.lon, source: 'gps' } : undefined
  }
}

/** Find where you are: GPS first, then the network's rough location. */
export async function locate(): Promise<Place | undefined> {
  const pos = await browserPosition()
  return reverseGeocode(pos)
}

export async function searchPlaces(q: string, signal?: AbortSignal): Promise<Place[]> {
  if (q.trim().length < 2) return []
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q.trim())}&count=6&language=en&format=json`, { signal })
  if (!r.ok) return []
  const j = (await r.json()) as { results?: { name: string; admin1?: string; country?: string; country_code?: string; latitude: number; longitude: number; timezone?: string }[] }
  return (j.results ?? []).map((x) => ({
    name: [x.name, x.admin1, x.country].filter(Boolean).join(', '),
    lat: x.latitude,
    lon: x.longitude,
    timezone: x.timezone,
    countryCode: x.country_code,
    source: 'search' as const,
  }))
}
