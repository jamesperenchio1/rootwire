/**
 * Inline pipe fittings (tee, valve, dripper, elbow, end cap) and the settings that make them do something.
 *
 * A fitting lives in `pipe.fittings` as `{ id, kind, t }` — where along the run it sits. The settings a
 * user changes (a shut valve, a dripper's litres an hour) are kept in `pipe.params`, keyed by the fitting
 * id, so the persisted garden shape needs no new fields and old gardens still load:
 *
 *   pipe.params['fit/<fittingId>/open'] = false     a hand valve that is shut
 *   pipe.params['fit/<fittingId>/lph']  = 4         one dripper's flow, litres an hour
 *
 * Everything in here is pure and mutates the pipe it is handed (call it inside `useGarden.edit`).
 */
import type { Item, Pipe } from '@/model/garden'

export type Fitting = Pipe['fittings'][number]
export type FittingKind = Fitting['kind']

const key = (id: string, what: 'open' | 'lph') => `fit/${id}/${what}`
const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : Number.NaN
  return Number.isFinite(n) ? n : undefined
}

/** fittings ordered along the run, the way the water meets them */
export const fittingsInOrder = (p: Pick<Pipe, 'fittings'>): Fitting[] => [...p.fittings].sort((a, b) => a.t - b.t)

/** is a hand valve open? Everything but a valve is always "open" (tees, drippers and caps do not block). */
export function fittingOpen(p: Pick<Pipe, 'params'>, f: Pick<Fitting, 'id'>): boolean {
  const v = p.params?.[key(f.id, 'open')]
  return !(v === false || v === 'false' || v === 0)
}

/** a dripper's flow in litres an hour, if the user set one */
export const fittingLph = (p: Pick<Pipe, 'params'>, f: Pick<Fitting, 'id'>): number | undefined => num(p.params?.[key(f.id, 'lph')])

/** the dripper's litre-an-hour figure, falling back to the pipe's own emitter rating */
export const dripperLph = (p: Pick<Pipe, 'params'>, f: Pick<Fitting, 'id'>, fallback: number | undefined): number => fittingLph(p, f) ?? fallback ?? 2

/** the id → open map `solveNetwork` wants for the hand valves on every pipe */
export function valveStates(g: { pipes: Pipe[] }): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  for (const p of g.pipes) for (const f of p.fittings) if (f.kind === 'valve') out[f.id] = fittingOpen(p, f)
  return out
}

function write(p: Pipe, k: string, v: number | boolean | undefined) {
  const next: Record<string, string | number | boolean> = { ...(p.params ?? {}) }
  if (v === undefined) delete next[k]
  else next[k] = v
  if (Object.keys(next).length) p.params = next
  else delete p.params
}

export function setFittingOpen(p: Pipe, id: string, open: boolean) {
  // open is the default, so an open valve stores nothing at all
  write(p, key(id, 'open'), open ? undefined : false)
}

export function setFittingLph(p: Pipe, id: string, lph: number | undefined) {
  write(p, key(id, 'lph'), lph === undefined ? undefined : Math.max(0.25, Math.min(60, Math.round(lph * 4) / 4)))
}

/** for an already-selected pipe: set the setting on the pipe with this id in a garden draft */
export function editFitting(g: { pipes: Pipe[] }, pipeId: string, fn: (p: Pipe, f: Fitting) => void, fittingId: string) {
  const p = g.pipes.find((q) => q.id === pipeId)
  const f = p?.fittings.find((q) => q.id === fittingId)
  if (p && f) fn(p, f)
}

/* ------------------------------------------------------------------ what each kind is */

export interface FittingInfo {
  kind: FittingKind
  /** one or two words, for a chip */
  name: string
  /** what it does, in plain words */
  does: string
  /** what changing it changes */
  control: string
}

export const FITTING_INFO: Record<FittingKind, FittingInfo> = {
  valve: { kind: 'valve', name: 'Valve', does: 'A hand valve you can shut.', control: 'Shut it and nothing past this point gets water.' },
  tee: { kind: 'tee', name: 'Tee', does: 'Splits the run in two.', control: 'A second pipe leaves from here.' },
  dripper: { kind: 'dripper', name: 'Dripper', does: 'Lets a set amount of water out.', control: 'Litres an hour: bigger drippers empty a tank faster.' },
  'end-cap': { kind: 'end-cap', name: 'End cap', does: 'Closes the end of the run.', control: 'Stops the water going any further, so nothing spills on the ground.' },
  elbow: { kind: 'elbow', name: 'Elbow', does: 'A tight bend.', control: 'Costs a little pressure.' },
}

/** the order the "Add a fitting" row shows them in */
export const FITTING_ORDER: FittingKind[] = ['valve', 'dripper', 'tee', 'end-cap', 'elbow']

/* ------------------------------------------------------------------ where a tee goes */

/** pipes whose end sits on this fitting (a branch off the tee) */
export function branchesAt(g: { pipes: Pipe[] }, pipeId: string, fittingId: string): Pipe[] {
  return g.pipes.filter((q) => (q.from.item === pipeId && q.from.port === fittingId) || (q.to.item === pipeId && q.to.port === fittingId))
}

/** the bed / pot / item a branch ends in, for "the tee also feeds …" */
export function branchTarget(g: { pipes: Pipe[]; items: Item[] }, branch: Pipe): Item | undefined {
  for (const e of [branch.to, branch.from]) {
    if (!e.item) continue
    const it = g.items.find((i) => i.id === e.item)
    if (it) return it
  }
  return undefined
}

/* ------------------------------------------------------------------ reading a pipe's flow */

/** plain words for a pipe's live flow */
export function flowWords(lpm: number | undefined): string {
  if (lpm === undefined) return 'Not playing yet'
  if (lpm <= 0.005) return 'No water moving'
  if (lpm < 0.1) return 'A trickle'
  if (lpm < 1) return `${Math.round(lpm * 60)} litres an hour`
  const n = Math.round(lpm * 10) / 10
  return `${n} ${n === 1 ? 'litre' : 'litres'} a minute`
}

/** a pipe is "dry" when the last step moved no water through it */
export const isDry = (lpm: number | undefined) => lpm === undefined || lpm <= 0.005

/**
 * A short shopping-list line for a fitting, e.g. "16 mm barbed valve".
 * `bore` is the pipe's inside diameter in mm; fittings are listed by the pipe they fit.
 */
export function fittingLine(kind: FittingKind, bore: number): string {
  const b = Math.round(bore)
  switch (kind) {
    case 'valve':
      return `${b} mm inline valve`
    case 'tee':
      return `${b} mm tee`
    case 'dripper':
      return `Dripper (adjustable, 2–16 L/h)`
    case 'elbow':
      return `${b} mm elbow`
    case 'end-cap':
      return `${b} mm end cap`
  }
}
