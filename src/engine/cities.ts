/** Climate normals for well-known cities: typical weather there when real weather is switched off. */
import type { Normals } from './weather'

export interface City {
  id: string
  name: string
  country: string
  lat: number
  lon: number
  timezone: string
  normals: Normals
}

// [id, name, country, lat, lon, tz, mean C, swing C (half the warmest-coldest month gap), mean RH %, share of wet days]
const RAW: [string, string, string, number, number, string, number, number, number, number][] = [
  ['london', 'London', 'GB', 51.5, -0.12, 'Europe/London', 11, 6.5, 77, 0.4],
  ['paris', 'Paris', 'FR', 48.85, 2.35, 'Europe/Paris', 12, 8, 73, 0.35],
  ['berlin', 'Berlin', 'DE', 52.5, 13.4, 'Europe/Berlin', 10, 10, 74, 0.33],
  ['madrid', 'Madrid', 'ES', 40.4, -3.7, 'Europe/Madrid', 15, 10, 58, 0.15],
  ['rome', 'Rome', 'IT', 41.9, 12.5, 'Europe/Rome', 16, 9, 70, 0.22],
  ['stockholm', 'Stockholm', 'SE', 59.3, 18.07, 'Europe/Stockholm', 8, 10, 76, 0.33],
  ['moscow', 'Moscow', 'RU', 55.75, 37.6, 'Europe/Moscow', 6, 13, 77, 0.38],
  ['istanbul', 'Istanbul', 'TR', 41, 28.98, 'Europe/Istanbul', 15, 9, 74, 0.28],
  ['cairo', 'Cairo', 'EG', 30, 31.2, 'Africa/Cairo', 22, 8, 50, 0.04],
  ['lagos', 'Lagos', 'NG', 6.5, 3.4, 'Africa/Lagos', 27, 1.5, 82, 0.5],
  ['nairobi', 'Nairobi', 'KE', -1.3, 36.8, 'Africa/Nairobi', 18, 1.8, 66, 0.3],
  ['cape-town', 'Cape Town', 'ZA', -33.9, 18.4, 'Africa/Johannesburg', 17, 4, 73, 0.22],
  ['dubai', 'Dubai', 'AE', 25.2, 55.3, 'Asia/Dubai', 28, 8, 55, 0.04],
  ['mumbai', 'Mumbai', 'IN', 19.1, 72.9, 'Asia/Kolkata', 27, 2.5, 72, 0.3],
  ['delhi', 'Delhi', 'IN', 28.6, 77.2, 'Asia/Kolkata', 25, 9, 55, 0.14],
  ['bangkok', 'Bangkok', 'TH', 13.75, 100.5, 'Asia/Bangkok', 29, 2, 74, 0.4],
  ['singapore', 'Singapore', 'SG', 1.35, 103.8, 'Asia/Singapore', 27.5, 0.8, 82, 0.55],
  ['jakarta', 'Jakarta', 'ID', -6.2, 106.8, 'Asia/Jakarta', 27, 1, 78, 0.5],
  ['manila', 'Manila', 'PH', 14.6, 121, 'Asia/Manila', 28, 1.8, 75, 0.4],
  ['hong-kong', 'Hong Kong', 'HK', 22.3, 114.2, 'Asia/Hong_Kong', 23.5, 6, 78, 0.35],
  ['shanghai', 'Shanghai', 'CN', 31.2, 121.5, 'Asia/Shanghai', 17, 10.5, 74, 0.33],
  ['beijing', 'Beijing', 'CN', 39.9, 116.4, 'Asia/Shanghai', 13, 15, 56, 0.15],
  ['seoul', 'Seoul', 'KR', 37.55, 126.97, 'Asia/Seoul', 12.5, 14, 64, 0.25],
  ['tokyo', 'Tokyo', 'JP', 35.7, 139.7, 'Asia/Tokyo', 16, 10.5, 64, 0.3],
  ['sydney', 'Sydney', 'AU', -33.9, 151.2, 'Australia/Sydney', 18, 4.5, 66, 0.28],
  ['melbourne', 'Melbourne', 'AU', -37.8, 144.96, 'Australia/Melbourne', 15, 5, 65, 0.3],
  ['perth', 'Perth', 'AU', -31.95, 115.86, 'Australia/Perth', 18.5, 5.5, 58, 0.18],
  ['auckland', 'Auckland', 'NZ', -36.85, 174.76, 'Pacific/Auckland', 16, 4, 78, 0.38],
  ['new-york', 'New York', 'US', 40.7, -74, 'America/New_York', 13, 12, 64, 0.32],
  ['chicago', 'Chicago', 'US', 41.9, -87.6, 'America/Chicago', 10, 14, 68, 0.32],
  ['denver', 'Denver', 'US', 39.7, -105, 'America/Denver', 10.5, 12, 50, 0.2],
  ['los-angeles', 'Los Angeles', 'US', 34.05, -118.25, 'America/Los_Angeles', 18, 4.5, 64, 0.08],
  ['seattle', 'Seattle', 'US', 47.6, -122.3, 'America/Los_Angeles', 11.5, 6.5, 74, 0.4],
  ['phoenix', 'Phoenix', 'US', 33.45, -112.07, 'America/Phoenix', 24, 10.5, 35, 0.07],
  ['miami', 'Miami', 'US', 25.8, -80.2, 'America/New_York', 25, 4, 74, 0.38],
  ['toronto', 'Toronto', 'CA', 43.65, -79.4, 'America/Toronto', 9.5, 13, 69, 0.33],
  ['vancouver', 'Vancouver', 'CA', 49.3, -123.1, 'America/Vancouver', 10.5, 6, 78, 0.42],
  ['mexico-city', 'Mexico City', 'MX', 19.4, -99.1, 'America/Mexico_City', 17, 3, 58, 0.25],
  ['bogota', 'Bogota', 'CO', 4.7, -74.07, 'America/Bogota', 14, 0.8, 76, 0.45],
  ['sao-paulo', 'Sao Paulo', 'BR', -23.55, -46.6, 'America/Sao_Paulo', 19.5, 3.2, 75, 0.4],
  ['buenos-aires', 'Buenos Aires', 'AR', -34.6, -58.4, 'America/Argentina/Buenos_Aires', 17.5, 6.5, 72, 0.28],
  ['santiago', 'Santiago', 'CL', -33.45, -70.67, 'America/Santiago', 15, 6.5, 62, 0.12],
  ['reykjavik', 'Reykjavik', 'IS', 64.15, -21.9, 'Atlantic/Reykjavik', 5, 5, 80, 0.5],
]

export const CITIES: City[] = RAW.map(([id, name, country, lat, lon, timezone, tMeanC, tAmpC, rhPct, wetFrac]) => ({ id, name, country, lat, lon, timezone, normals: { tMeanC, tAmpC, rhPct, wetFrac } }))
export const getCity = (id: string) => CITIES.find((c) => c.id === id)
