// The design assistant: a plain sentence about the house or garden in, design operations out. The key lives only
// in the server's environment (ASSISTANT_API_KEY, shared with /api/assistant); without it this answers 503 and the
// app uses its offline parser. The model only proposes: the app validates every op again, previews the result and
// waits for the user to accept it.
import { parseModelReply, systemPrompt } from '@/lib/ai/design'

const BASE = process.env.ASSISTANT_BASE_URL || 'https://opencode.ai/zen/go/v1'
const MODEL = process.env.ASSISTANT_MODEL || 'deepseek-v4.1-flash'

export const maxDuration = 60

// built once per server instance: the schema and catalogue do not change at runtime
let SYSTEM: string | undefined

export async function POST(req: Request) {
  const key = process.env.ASSISTANT_API_KEY
  if (!key) return Response.json({ error: 'not configured' }, { status: 503 })
  let body: { text?: unknown; context?: unknown; history?: unknown }
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'bad request' }, { status: 400 })
  }
  const text = typeof body.text === 'string' ? body.text.slice(0, 800) : ''
  if (!text) return Response.json({ error: 'empty' }, { status: 400 })
  const context = JSON.stringify(body.context ?? {}).slice(0, 30000)
  // the last few turns, so "make it bigger" or "no, the other bedroom" make sense
  const history = (Array.isArray(body.history) ? body.history : [])
    .slice(-6)
    .filter((m): m is { role: 'user' | 'assistant'; content: string } => !!m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content.slice(0, 600) }))
  SYSTEM ??= systemPrompt()
  try {
    const r = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'x-opencode-session': 'rootwire-design' },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.2,
        max_tokens: 6000,
        response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: SYSTEM }, ...history, { role: 'user', content: `Design now: ${context}\n\nRequest: ${text}` }],
      }),
      signal: AbortSignal.timeout(55000),
    })
    if (!r.ok) {
      console.error('design upstream', r.status, (await r.text()).slice(0, 200))
      return Response.json({ error: 'model error' }, { status: 502 })
    }
    const data = await r.json()
    const raw: string = data?.choices?.[0]?.message?.content ?? ''
    const out = parseModelReply(raw)
    return Response.json(out)
  } catch (e) {
    console.error('design:', e instanceof Error ? e.message : e)
    return Response.json({ error: 'model error' }, { status: 502 })
  }
}
