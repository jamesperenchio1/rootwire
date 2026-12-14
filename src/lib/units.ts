'use client'
/**
 * Metric or imperial, for everything a person reads: lengths, volumes, flow and temperature. The engine and the saved
 * garden stay metric; this only changes what is printed (and what typed numbers mean). pH, EC and PPFD have no
 * imperial form and are never converted.
 */
import { create } from 'zustand'

export type UnitSystem = 'metric' | 'imperial'
const KEY = 'rootwire:units'

const initial = (): UnitSystem => {
  if (typeof localStorage === 'undefined') return 'metric'
  const v = localStorage.getItem(KEY)
  if (v === 'imperial' || v === 'metric') return v
  // a first visit in the US, Liberia or Myanmar starts on imperial
  return typeof navigator !== 'undefined' && /-(US|LR|MM)\b/i.test(navigator.language) ? 'imperial' : 'metric'
}

export const useUnits = create<{ system: UnitSystem; set: (s: UnitSystem) => void }>((set) => ({
  system: initial(),
  set: (system) => {
    try {
      localStorage.setItem(KEY, system)
    } catch {}
    set({ system })
  },
}))

const sys = (s?: UnitSystem) => s ?? useUnits.getState().system
const r = (v: number, d: number) => +v.toFixed(d)

export const L_PER_GAL = 3.785411784
export const M_PER_FT = 0.3048

/** °C as °C or °F */
export function fmtTemp(c: number, s?: UnitSystem, d = 1) {
  return sys(s) === 'imperial' ? `${r(c * 1.8 + 32, d)} °F` : `${r(c, d)} °C`
}
/** a temperature difference (no 32 offset) */
export const toTempUnit = (c: number, s?: UnitSystem) => (sys(s) === 'imperial' ? c * 1.8 + 32 : c)
export const fromTempUnit = (v: number, s?: UnitSystem) => (sys(s) === 'imperial' ? (v - 32) / 1.8 : v)
export const tempUnit = (s?: UnitSystem) => (sys(s) === 'imperial' ? '°F' : '°C')

/** litres as L or US gallons */
export function fmtVol(l: number, s?: UnitSystem, d = 1) {
  return sys(s) === 'imperial' ? `${r(l / L_PER_GAL, d)} gal` : `${r(l, d)} L`
}
/** L/min as L/min or gal/min */
export function fmtFlow(lpm: number, s?: UnitSystem, d = 1) {
  return sys(s) === 'imperial' ? `${r(lpm / L_PER_GAL, d + 1)} gal/min` : `${r(lpm, d)} L/min`
}
/** metres as m, or feet and inches (below 10 ft) / feet */
export function fmtLen(m: number, s?: UnitSystem, d = 1) {
  if (sys(s) === 'metric') return `${r(m, d)} m`
  const ft = m / M_PER_FT
  return ft < 10 ? `${Math.floor(ft)}′ ${Math.round((ft - Math.floor(ft)) * 12) % 12}″`.replace(/ 0″$/, '') : `${r(ft, 1)} ft`
}
/** metres as plain feet or metres, with a unit word, for sliders */
export const lenValue = (m: number, s?: UnitSystem) => (sys(s) === 'imperial' ? r(m / M_PER_FT, 1) : m)
export const lenUnit = (s?: UnitSystem) => (sys(s) === 'imperial' ? 'ft' : 'm')
/** millimetres as mm or inches */
export const fmtMm = (mm: number, s?: UnitSystem) => (sys(s) === 'imperial' ? `${r(mm / 25.4, 2)} in` : `${r(mm, 1)} mm`)
