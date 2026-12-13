'use client'
/** Talk to the design route. Null means "no model here" (no key, offline, timed out): use the offline parser. */
import type { Garden } from '@/model/garden'
import type { Op } from '@/lib/property/ops'
import { designContext, sanitizeOps } from './design'

export type Turn = { role: 'user' | 'assistant'; content: string }

export async function askDesign(text: string, g: Garden, history: Turn[], focus?: string): Promise<{ ops: Op[]; reply?: string; dropped: number } | null> {
  try {
    const r = await fetch('/api/design', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, context: designContext(g, focus), history }),
      signal: AbortSignal.timeout(58000),
    })
    if (!r.ok) return null
    const d = await r.json()
    // validated on the server already; check again here, the app is what applies them
    const { ops, dropped } = sanitizeOps(d.ops)
    return { ops, dropped: dropped + (Number(d.dropped) || 0), reply: typeof d.reply === 'string' ? d.reply.slice(0, 600) : undefined }
  } catch {
    return null
  }
}
