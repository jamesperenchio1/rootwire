/**
 * Pipes, hoses and drip lines. Inner diameters and Hazen-Williams C values are typical
 * published figures (PVC/PE pressure pipe, vinyl garden hose, perforated soaker).
 */
export type PipeKind = 'pipe' | 'drip' | 'soaker' | 'hose' | 'sprinkler'

export interface PipeType {
  id: string
  name: string
  kind: PipeKind
  /** inside diameter, mm */
  innerMm: number
  /** Hazen-Williams roughness coefficient (higher = smoother) */
  hazenC: number
  /** drip lines: litres per hour of each pressure-compensating emitter */
  emitterLph?: number
  /** drip lines: metres between emitters. Without it the line has one dripper at its end */
  emitterSpacingM?: number
  /** soaker: litres per hour per metre when fed at 0.7 bar (rises with the square root of pressure) */
  soakLphPerM?: number
  /** sprinkler: L/min per sqrt(bar) */
  kFactor?: number
  /** rated working pressure, bar */
  maxBar: number
  /** colour in the 3D view */
  color: string
  /** drawn thickness in the 3D view, metres (a bit fatter than real for thin lines) */
  drawM: number
  /** one plain line for the picker */
  hint: string
}

export const pipeTypes: PipeType[] = [
  { id: 'pvc-25', name: 'PVC pipe 25 mm', kind: 'pipe', innerMm: 22, hazenC: 150, maxBar: 10, color: '#EDEBE6', drawM: 0.048, hint: 'Hard white pipe. Big and smooth: for long main runs.' },
  { id: 'pvc-32', name: 'PVC pipe 32 mm', kind: 'pipe', innerMm: 28, hazenC: 150, maxBar: 10, color: '#EDEBE6', drawM: 0.058, hint: 'Manifold and multi-channel hydro runs.' },
  { id: 'pvc-40', name: 'PVC pipe 40 mm', kind: 'pipe', innerMm: 36, hazenC: 150, maxBar: 10, color: '#EDEBE6', drawM: 0.068, hint: 'Big feed for a rack or a bank of channels.' },
  { id: 'pvc-50', name: 'PVC pipe 50 mm', kind: 'pipe', innerMm: 44, hazenC: 150, maxBar: 10, color: '#EDEBE6', drawM: 0.078, hint: 'Main drain for a large system.' },
  { id: 'pvc-90', name: 'Channel 90 mm', kind: 'pipe', innerMm: 82, hazenC: 150, maxBar: 6, color: '#F2F0EA', drawM: 0.1, hint: 'NFT channel: roots and film in one.' },
  { id: 'pvc-110', name: 'Channel 110 mm', kind: 'pipe', innerMm: 100, hazenC: 150, maxBar: 6, color: '#F2F0EA', drawM: 0.12, hint: 'Wide channel for big root mats.' },
  { id: 'pvc-20', name: 'PVC pipe 20 mm', kind: 'pipe', innerMm: 17.4, hazenC: 150, maxBar: 10, color: '#EDEBE6', drawM: 0.04, hint: 'Hard white pipe. A good all-rounder.' },
  { id: 'pvc-16', name: 'PVC pipe 16 mm', kind: 'pipe', innerMm: 13.6, hazenC: 150, maxBar: 10, color: '#EDEBE6', drawM: 0.035, hint: 'Hard white pipe. Carries water without watering anything on the way.' },
  { id: 'drip-16', name: 'Drip line 16 mm', kind: 'drip', innerMm: 13.6, hazenC: 140, emitterLph: 2, emitterSpacingM: 0.3, maxBar: 4, color: '#222222', drawM: 0.036, hint: 'Black pipe that drips 2 litres an hour every 30 cm. Lay it along a bed.' },
  { id: 'micro-4', name: 'Micro-tube 4 mm', kind: 'drip', innerMm: 3.2, hazenC: 130, emitterLph: 4, maxBar: 3, color: '#2B2B2B', drawM: 0.024, hint: 'Thin tube with one dripper at the end (4 litres an hour). Feeds one pot.' },
  { id: 'soaker', name: 'Soaker hose', kind: 'soaker', innerMm: 13, hazenC: 100, soakLphPerM: 12, maxBar: 2, color: '#6B4A30', drawM: 0.042, hint: 'Porous hose that seeps water all along it. Cheap, but weak at the far end.' },
  { id: 'hose-13', name: 'Garden hose 1/2"', kind: 'hose', innerMm: 12.7, hazenC: 120, maxBar: 6, color: '#37B24D', drawM: 0.046, hint: 'Green hose. Easy to move, but narrow and bendy so it wastes pressure.' },
  { id: 'hose-19', name: 'Garden hose 3/4"', kind: 'hose', innerMm: 19, hazenC: 120, maxBar: 6, color: '#2F9E44', drawM: 0.056, hint: 'Fatter green hose. Carries about three times more than 1/2".' },
  { id: 'sprinkler', name: 'Sprinkler head', kind: 'sprinkler', innerMm: 13, hazenC: 140, kFactor: 4, maxBar: 4, color: '#3B82C4', drawM: 0.036, hint: 'A short riser with a spray head. Waters a patch of ground.' },
]

const byId = new Map(pipeTypes.map((p) => [p.id, p]))
export const getPipeType = (id: string) => byId.get(id)

/** types the picker offers when you change a pipe */
export const PICKER_GROUPS: { label: string; ids: string[] }[] = [
  { label: 'Pipe', ids: ['pvc-16', 'pvc-20', 'pvc-25', 'pvc-32', 'pvc-40', 'pvc-50'] },
  { label: 'Channel', ids: ['pvc-90', 'pvc-110'] },
  { label: 'Drip line', ids: ['drip-16', 'micro-4'] },
  { label: 'Soaker', ids: ['soaker'] },
  { label: 'Hose', ids: ['hose-13', 'hose-19'] },
  { label: 'Sprinkler', ids: ['sprinkler'] },
]
