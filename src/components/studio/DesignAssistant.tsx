'use client'
/**
 * The studio assistant. House, interior and landscape requests become design operations (from the language model
 * when the server has a key, from the offline parser otherwise) shown as a live preview in the plan and in 3D,
 * then accepted as one undo step or rejected. Smart-garden requests (pumps, lights, watering, tents) still go to
 * the garden actions, which apply directly as before.
 */
import { CheckIcon, PaperPlaneRightIcon, SparkleIcon, WarningIcon, XIcon } from '@phosphor-icons/react'
import { useRef, useState } from 'react'
import { parseDesign } from '@/lib/ai/design'
import { askDesign, type Turn } from '@/lib/ai/client'
import { useDesignPreview } from '@/lib/ai/preview'
import { type AgentReport, parseRequest, runActions } from '@/lib/agent'
import { useHouseView } from '@/lib/property/view'
import { useGarden } from '@/lib/store'
import { useStudio } from '@/lib/studio'

interface Msg {
  from: 'me' | 'bot'
  text: string
  proposal?: boolean
}

const IDEAS = ['Make it japandi', 'Add a reading corner to the living room', 'A cosy outdoor lounge by the pool', 'Plant 6 lavender in the lawn', 'Paint the kitchen walls sage', 'Gable roof', 'Check my design']

/** garden actions that only the smart-garden side knows */
const GARDEN_ONLY = new Set(['ADD_PUMP', 'ADD_LIGHT', 'AUTOMATE_WATERING', 'BUILD_TENT', 'CONNECT_OBJECTS', 'ADD_TRELLIS', 'QUICK_START', 'VALIDATE_SYSTEM'])

export function DesignAssistant({ onClose }: { onClose: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([{ from: 'bot', text: 'Tell me what you want for the house or garden: “make the living room cosier”, “a home office in bedroom 3”, “a Mediterranean garden”. I show it first; you accept or reject.' }])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const history = useRef<Turn[]>([])
  const end = useRef<HTMLDivElement>(null)
  const preview = useDesignPreview()

  const say = (m: Msg[]) => {
    setMsgs((x) => [...x, ...m])
    setTimeout(() => end.current?.scrollIntoView({ block: 'end' }), 30)
  }

  const send = async (raw: string) => {
    const q = raw.trim()
    if (!q || busy) return
    if (useDesignPreview.getState().on) useDesignPreview.getState().reject()
    const s = useGarden.getState()
    if (!s.garden) return
    setText('')
    say([{ from: 'me', text: q }])
    if (/^(check|review)\b/i.test(q)) {
      useStudio.getState().setMode('review')
      return say([{ from: 'bot', text: 'Opened the review: scores, problems and one-click fixes.' }])
    }
    // smart-garden requests keep their own direct actions
    const garden = parseRequest(q, { garden: s.garden, selected: s.selected })
    if (garden.actions.length && garden.actions.every((a) => GARDEN_ONLY.has(a.type))) {
      let report: AgentReport | undefined
      s.edit(
        (d) => {
          report = runActions(d, garden.actions)
        },
        { label: `Assistant: ${q.slice(0, 40)}` },
      )
      return say([{ from: 'bot', text: report?.say || 'Done.' }])
    }
    setBusy(true)
    const model = await askDesign(q, s.garden, history.current, useStudio.getState().pick ?? s.selected)
    setBusy(false)
    const answer = model ?? parseDesign(q, s.garden)
    history.current = [...history.current, { role: 'user' as const, content: q }, { role: 'assistant' as const, content: answer.reply ?? `${answer.ops.length} changes` }].slice(-6)
    if (!answer.ops.length) {
      return say([{ from: 'bot', text: answer.reply ?? (model ? 'I could not turn that into changes. Try naming a room or a thing.' : 'The design model is not set up here, and I did not recognise that offline. Try “add a desk to bedroom 3” or “make it scandinavian”.') }])
    }
    const lines = useDesignPreview.getState().start(q, answer.ops)
    // changes inside the house are hidden under the roof: show them in the cutaway
    const inside = answer.ops.some((o) => (o.op === 'ADD_OBJECT' && !o.zone) || o.op === 'CREATE_ROOM' || o.op === 'RESIZE_ROOM' || o.op === 'SET_ROOM_TYPE' || o.op === 'ADD_CHAIRS')
    if (inside && useGarden.getState().view === '3d' && useHouseView.getState().house === 'exterior') useHouseView.getState().setHouse('cutaway')
    const bad = lines.filter((l) => !l.ok).length
    say([{ from: 'bot', text: `${answer.reply ?? 'Here is what I would change.'}${bad ? ` (${bad} step${bad > 1 ? 's' : ''} could not apply and will be skipped.)` : ''}`, proposal: true }])
  }

  const close = () => {
    if (useDesignPreview.getState().on) useDesignPreview.getState().reject()
    onClose()
  }

  return (
    <div data-testid="agent-panel" className="pointer-events-auto fixed inset-x-0 bottom-[4.1rem] z-40 flex max-h-[60dvh] flex-col gap-2 rounded-t-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)] md:right-auto md:bottom-4 md:left-1/2 md:max-h-[calc(100dvh-7rem)] md:w-[26rem] md:-translate-x-1/2 md:rounded-2xl">
      <div className="flex items-center justify-between">
        <h2 className="font-display flex items-center gap-1.5 text-base font-extrabold">
          <SparkleIcon size={16} weight="fill" /> Design assistant
        </h2>
        <button type="button" aria-label="Close assistant" onClick={close} className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-ink">
          <XIcon size={13} weight="bold" />
        </button>
      </div>
      <div className="flex min-h-24 flex-1 flex-col gap-1.5 overflow-y-auto" data-testid="agent-log">
        {msgs.map((m, i) => (
          <div key={`${i}-${m.from}`} className={`max-w-[92%] rounded-2xl border-2 border-ink px-2.5 py-1.5 text-xs leading-snug ${m.from === 'me' ? 'self-end bg-sprout/60' : 'self-start bg-white'}`}>
            {m.text}
          </div>
        ))}
        {busy && <div className="self-start text-xs text-ink/60 italic">Designing…</div>}
        {preview.on && (
          <div data-testid="proposal" className="flex flex-col gap-1.5 rounded-2xl border-2 border-ink bg-sun/25 p-2">
            <div className="text-[11px] font-bold tracking-wide uppercase opacity-70">Preview — nothing is saved yet</div>
            <ul className="flex flex-col gap-0.5 text-xs">
              {preview.lines.map((l, i) => (
                <li key={i} className={`flex items-start gap-1 ${l.ok ? '' : 'opacity-60'}`} title={l.error}>
                  {l.ok ? <CheckIcon size={13} weight="bold" className="mt-0.5 shrink-0 text-leaf" /> : <WarningIcon size={13} weight="bold" className="mt-0.5 shrink-0 text-bloom" />}
                  <span>
                    {l.text}
                    {l.error ? ` — ${l.error}` : ''}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex gap-1.5">
              <button type="button" data-testid="proposal-accept" disabled={!preview.lines.some((l) => l.ok)} onClick={() => { preview.accept(); say([{ from: 'bot', text: 'Done — one undo takes it all back.' }]) }} className="flex-1 rounded-full border-2 border-ink bg-leaf px-3 py-1 text-sm font-bold disabled:opacity-40">
                Accept
              </button>
              <button type="button" data-testid="proposal-reject" onClick={() => { preview.reject(); say([{ from: 'bot', text: 'Left as it was.' }]) }} className="flex-1 rounded-full border-2 border-ink bg-white px-3 py-1 text-sm font-bold">
                Reject
              </button>
            </div>
          </div>
        )}
        <div ref={end} />
      </div>
      <div className="flex flex-wrap gap-1">
        {IDEAS.map((i) => (
          <button key={i} type="button" onClick={() => send(i)} className="rounded-full border-2 border-ink bg-white px-2 py-0.5 text-[11px] font-semibold">
            {i}
          </button>
        ))}
      </div>
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          send(text)
        }}
      >
        <input data-keys="own" data-testid="agent-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="A home office in bedroom 3…" className="h-10 min-w-0 flex-1 rounded-full border-2 border-ink bg-white px-3 text-sm" />
        <button type="submit" aria-label="Send" disabled={busy} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-ink text-paper disabled:opacity-40">
          <PaperPlaneRightIcon size={16} weight="fill" />
        </button>
      </form>
    </div>
  )
}
