/**
 * A "blueprint" is a whole build (a hydro system, a grow tent) that is about to be put down as one piece. The builder
 * panels register one here and switch the garden into placing mode, so the person chooses where it goes with a ghost
 * that follows the pointer, exactly like a bed or a plant. The panel's settings stay captured in the closures.
 */
import type { Garden, Item } from '@/model/garden'

export interface Blueprint {
  id: string
  name: string
  /** footprint on the ground, in metres, centred on the pointer */
  w: number
  d: number
  /** plain-words reason it cannot go here, or undefined when it fits */
  check: (g: Garden, x: number, z: number) => string | undefined
  /** the parts to draw in the ghost when it fits (top-level things only) */
  ghost?: (g: Garden, x: number, z: number) => Item[]
  /** build it for real; returns true when it was placed */
  commit: (x: number, z: number) => boolean
}

let current: Blueprint | undefined

export const setBlueprint = (b?: Blueprint) => {
  current = b
}
export const getBlueprint = () => current
