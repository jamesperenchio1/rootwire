import type { Op } from '@/lib/property/ops'

export const CATEGORIES = [
  { id: 'clearance', name: 'Furniture clearance' },
  { id: 'circulation', name: 'Circulation' },
  { id: 'space', name: 'Space & proportion' },
  { id: 'function', name: 'Functionality' },
  { id: 'lighting', name: 'Lighting' },
  { id: 'outdoor', name: 'Outdoor flow' },
  { id: 'landscape', name: 'Landscape' },
  { id: 'privacy', name: 'Privacy' },
  { id: 'safety', name: 'Safety' },
  { id: 'style', name: 'Style & materials' },
  { id: 'maintenance', name: 'Maintenance' },
  { id: 'accessibility', name: 'Accessibility' },
] as const

export type Category = (typeof CATEGORIES)[number]['id']
export type Severity = 'bad' | 'warn' | 'info'

export interface Finding {
  /** stable across runs for the same problem (rule + targets) */
  id: string
  rule: string
  category: Category
  severity: Severity
  message: string
  /** entity ids it is about (select them to show the problem) */
  targets: string[]
  /** where to look on the plan, lot metres */
  at?: { x: number; z: number; floor?: string }
  /** a structured change that resolves it, when there is an obvious one */
  fix?: { label: string; ops: Op[] }
}

export interface Report {
  findings: Finding[]
  /** 0..100 per category; categories with nothing to judge are omitted */
  scores: Partial<Record<Category, number>>
  overall: number
  /** headline facts */
  stats: { rooms: number; floorArea: number; zones: number; outdoorArea: number; objects: number; plants: number; budget: number }
}
