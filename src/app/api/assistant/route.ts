// Turns a plain sentence into garden actions with a language model. The key lives only in the server's
// environment (ASSISTANT_API_KEY); with no key this answers 503 and the app falls back to its built-in parser.
// The model only proposes actions: the app checks every one against the real garden before running it.
const BASE = process.env.ASSISTANT_BASE_URL || 'https://opencode.ai/zen/go/v1'
const MODEL = process.env.ASSISTANT_MODEL || 'deepseek-v4.1-flash'

const SYSTEM = `You turn a gardener's request into actions for a garden planner. Reply with ONLY JSON: {"actions":[...],"reply":"short plain-language note"}.
Action types (use only these):
{"type":"ADD_OBJECT","thing":<catalog id>,"target"?:<item id>,"count"?:number}
{"type":"REMOVE_OBJECT","id":<item id>}
{"type":"MOVE_OBJECT","id":<item id>,"x":number,"z":number}
{"type":"ROTATE_OBJECT","id":<item id>,"rot":number}
{"type":"CONNECT_OBJECTS","from":<item id>,"to":<item id>}
{"type":"ADD_PUMP","target"?:<item id>}
{"type":"ADD_LIGHT","target"?:<item id>,"count"?:number}
{"type":"ADD_PLANT","plantId":string,"target"?:<item id>}
{"type":"ADD_TRELLIS","target"?:<item id>,"net"?:boolean}
{"type":"AUTOMATE_WATERING","target":<item id>}
{"type":"BUILD_TENT","config":{"size"?:metres,"heightM"?:number,"method"?:"dwc"|"dutch-bucket"|"soil-container"|"kratky","plants"?:number,"lights"?:number,"fans"?:number,"airSensor"?:boolean,"waterSensor"?:boolean,"trellis"?:boolean}}
{"type":"BUILD_HYDRO","method":"nft"|"dwc"|"dutch-bucket"|"kratky"|"drip"|"ebb-flow"|"tower" (use ids from the context),"config"?:{"sites"?:number,"rows"?:number,"lengthM"?:metres,"spacingM"?:metres,"flowLph"?:number,"reservoirL"?:litres}}
{"type":"QUICK_START","id":<quick start id>}
{"type":"RESIZE_OBJECT","id":<item id>,"scale"?:number}
{"type":"VALIDATE_SYSTEM"}
Only use item ids, catalog ids and quick start ids from the context. "here"/"this" means the selected item. If the request is unclear or impossible, return no actions and ask one short question in reply.`

export async function POST(req: Request) {
  const key = process.env.ASSISTANT_API_KEY
  if (!key) return Response.json({ error: 'not configured' }, { status: 503 })
  let body: { text?: unknown; context?: unknown }
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'bad request' }, { status: 400 })
  }
  const text = typeof body.text === 'string' ? body.text.slice(0, 500) : ''
  const context = JSON.stringify(body.context ?? {}).slice(0, 12000)
  if (!text) return Response.json({ error: 'empty' }, { status: 400 })
  try {
    const r = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'x-opencode-session': 'rootwire-assistant' },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        max_tokens: 4000,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: `Context: ${context}\n\nRequest: ${text}` },
        ],
      }),
      signal: AbortSignal.timeout(50000),
    })
    if (!r.ok) {
      console.error('assistant upstream', r.status, (await r.text()).slice(0, 200))
      return Response.json({ error: 'model error' }, { status: 502 })
    }
    const data = await r.json()
    const raw: string = data?.choices?.[0]?.message?.content ?? ''
    const parsed = JSON.parse(raw.replace(/^```(?:json)?|```$/g, '').trim())
    return Response.json({ actions: Array.isArray(parsed.actions) ? parsed.actions.slice(0, 12) : [], reply: typeof parsed.reply === 'string' ? parsed.reply : undefined })
  } catch (e) {
    console.error('assistant:', e instanceof Error ? e.message : e)
    return Response.json({ error: 'model error' }, { status: 502 })
  }
}
