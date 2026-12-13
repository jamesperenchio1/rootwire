'use client'
/**
 * Sound, made in the browser (no files): a living ambience that follows the simulated weather (wind, rain, birds by day,
 * crickets by night, running water when a pump runs) and small feedback sounds for placing, picking and mistakes.
 * Nothing plays until the first tap or key (browsers insist), and one switch mutes everything.
 */
import { create } from 'zustand'
import { useSim } from './sim'

const KEY = 'rootwire:sound'
export const useSound = create<{ on: boolean; set: (on: boolean) => void }>((set) => ({
  on: typeof localStorage === 'undefined' ? true : localStorage.getItem(KEY) !== 'off',
  set: (on) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, on ? 'on' : 'off')
    set({ on })
    master(on)
  },
}))

let ctx: AudioContext | undefined
let out: GainNode | undefined
let layers: { wind: Layer; rain: Layer; water: Layer } | undefined
interface Layer {
  gain: GainNode
  filter: BiquadFilterNode
}

function noiseBuffer(c: AudioContext, seconds = 3) {
  const b = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate)
  const d = b.getChannelData(0)
  let last = 0
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1
    last = (last + 0.02 * w) / 1.02 // brownish: soft rumble rather than hiss
    d[i] = last * 3.2
  }
  return b
}
function whiteBuffer(c: AudioContext, seconds = 2) {
  const b = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return b
}

function layer(c: AudioContext, buf: AudioBuffer, type: BiquadFilterType, freq: number, q = 0.7): Layer {
  const src = c.createBufferSource()
  src.buffer = buf
  src.loop = true
  const filter = c.createBiquadFilter()
  filter.type = type
  filter.frequency.value = freq
  filter.Q.value = q
  const gain = c.createGain()
  gain.gain.value = 0
  src.connect(filter).connect(gain).connect(out as GainNode)
  src.start()
  return { gain, filter }
}

function master(on: boolean) {
  if (!ctx || !out) return
  out.gain.setTargetAtTime(on ? 0.55 : 0, ctx.currentTime, 0.15)
}

function start() {
  if (ctx || typeof window === 'undefined') return
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AC) return
  ctx = new AC()
  out = ctx.createGain()
  out.gain.value = 0
  out.connect(ctx.destination)
  layers = {
    wind: layer(ctx, noiseBuffer(ctx), 'lowpass', 500),
    rain: layer(ctx, whiteBuffer(ctx), 'bandpass', 4200, 0.6),
    water: layer(ctx, whiteBuffer(ctx), 'bandpass', 1400, 1.2),
  }
  master(useSound.getState().on)
  setInterval(tick, 250)
  scheduleBird()
}

const lerpTo = (p: AudioParam, v: number, t = 0.6) => ctx && p.setTargetAtTime(v, ctx.currentTime, t)

let isDay = true
let fast = false
let windNow = 0.2
function tick() {
  if (!ctx || !layers) return
  const snap = useSim.getState().snap
  const w = snap?.weather
  fast = (snap?.speed ?? 0) >= 21600
  isDay = w ? w.isDay : true
  windNow = Math.min(1, (w?.windKmh ?? 8) / 40)
  const rain = w ? Math.min(1, w.rainMmH / 5) : 0
  let flow = 0
  if (snap) for (const k in snap.flows) flow += snap.flows[k] as number
  lerpTo(layers.wind.gain.gain, 0.05 + 0.3 * windNow)
  lerpTo(layers.wind.filter.frequency, 250 + 900 * windNow)
  lerpTo(layers.rain.gain.gain, fast ? rain * 0.04 : rain * 0.16)
  lerpTo(layers.water.gain.gain, fast ? 0 : Math.min(0.12, flow * 0.02), 0.3)
}

function chirp(freq: number, dur: number, at = 0, vol = 0.05) {
  if (!ctx || !out) return
  const t = ctx.currentTime + at
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = 'sine'
  o.frequency.setValueAtTime(freq, t)
  o.frequency.exponentialRampToValueAtTime(freq * (1.2 + Math.random() * 0.6), t + dur * 0.6)
  o.frequency.exponentialRampToValueAtTime(freq * 0.9, t + dur)
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(vol, t + 0.015)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(out)
  o.start(t)
  o.stop(t + dur + 0.05)
}

function scheduleBird() {
  const wait = 2500 + Math.random() * 7000
  setTimeout(() => {
    if (ctx && !fast && useSound.getState().on && windNow < 0.7) {
      if (isDay) {
        const base = 2400 + Math.random() * 1800
        const n = 2 + Math.floor(Math.random() * 4)
        for (let i = 0; i < n; i++) chirp(base * (1 + (i % 2) * 0.12), 0.09 + Math.random() * 0.07, i * 0.13)
      } else chirp(4300, 0.06, 0, 0.018) // a cricket
    }
    scheduleBird()
  }, wait)
}

/** feedback sounds */
export type Sfx = 'place' | 'remove' | 'pick' | 'nope' | 'click'
export function sfx(kind: Sfx) {
  if (!ctx || !out || !useSound.getState().on) return
  const t = ctx.currentTime
  const tone = (f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine', at = 0) => {
    const o = (ctx as AudioContext).createOscillator()
    const g = (ctx as AudioContext).createGain()
    o.type = type
    o.frequency.setValueAtTime(f0, t + at)
    o.frequency.exponentialRampToValueAtTime(f1, t + at + dur)
    g.gain.setValueAtTime(0, t + at)
    g.gain.linearRampToValueAtTime(vol, t + at + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur)
    o.connect(g).connect(out as GainNode)
    o.start(t + at)
    o.stop(t + at + dur + 0.03)
  }
  if (kind === 'place') {
    tone(180, 70, 0.16, 0.5) // a soft thud
    tone(520, 780, 0.1, 0.12, 'triangle', 0.02)
  } else if (kind === 'remove') tone(420, 140, 0.18, 0.2, 'triangle')
  else if (kind === 'pick') {
    tone(660, 990, 0.1, 0.18, 'triangle')
    tone(990, 1320, 0.14, 0.14, 'triangle', 0.07)
  } else if (kind === 'nope') {
    tone(160, 110, 0.18, 0.18, 'square')
  } else tone(900, 700, 0.04, 0.08, 'triangle')
}

if (typeof window !== 'undefined') {
  const go = () => {
    start()
    void ctx?.resume()
  }
  window.addEventListener('pointerdown', go, { once: false, passive: true })
  window.addEventListener('keydown', go, { once: false, passive: true })
}
