'use client'
import { useMemo } from 'react'
import type { Garden } from '@/model/garden'
import { allOn, type Solution, solveNetwork } from './hydraulics'

/** the water picture with every pump on and every tap open: cached until pipes or items change */
export function useWater(g: Garden | undefined): Solution | undefined {
  // biome-ignore lint/correctness/useExhaustiveDependencies: only pipes and items matter
  return useMemo(() => (g && g.pipes.length ? solveNetwork(g, allOn(g)) : undefined), [g?.pipes, g?.items])
}
