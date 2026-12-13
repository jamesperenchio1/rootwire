'use client'
/**
 * The garden assistant: type what you want in plain words and it edits the real garden through structured actions
 * (`lib/agent.ts`), then tells you what it did and what is still wrong. Each request is one undo step.
 */
import { PaperPlaneRightIcon, SparkleIcon, XIcon } from '@phosphor-icons/react'
import { useRef, useState } from 'react'
import { type AgentReport, askModel, parseRequest, runActions } from '@/lib/agent'
import { useGarden } from '@/lib/store'
import { DesignAssistant } from '@/components/studio/DesignAssistant'

interface Msg {
  from: 'me' | 'bot'
  text: string
  undoable?: boolean
}

const IDEAS = ['Check my garden', 'Build a 4x4 grow tent with 4 plants and two lights', 'Put a pump here', 'Two lights in this tent', 'Automate watering for this bed', 'Add a trellis', 'Make this tent huge']

export function AgentButton() {
  const [open, setOpen] = useState(false)
  // a house project gets the design assistant (it still handles the smart-garden requests)
  const property = useGarden((s) => !!s.garden?.property)
  return (
    <>
      <button type="button" data-testid="open-agent" aria-label="Garden assistant" title="Ask the garden assistant" onClick={() => setOpen((o) => !o)} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-sprout sm:h-auto sm:w-auto sm:p-1.5">
        <SparkleIcon size={18} weight="fill" />
      </button>
      {open && (property ? <DesignAssistant onClose={() => setOpen(false)} /> : <AgentPanel onClose={() => setOpen(false)} />)}
    </>
  )
}

function AgentPanel({ onClose }: { onClose: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([{ from: 'bot', text: 'Tell me what to build or change, like “put a pump here” or “two lights in this tent”. Select something first so I know what “here” means.' }])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)

  const send = async (raw: string) => {
    const q = raw.trim()
    if (!q) return
    const s = useGarden.getState()
    if (!s.garden) return
    setText('')
    // the built-in parser answers first-class phrases instantly; the language model handles everything else
    let parsed = parseRequest(q, { garden: s.garden, selected: s.selected })
    if (!parsed.actions.length) {
      setBusy(true)
      const m = await askModel(q, s.garden, s.selected)
      setBusy(false)
      if (m) parsed = m
    }
    const { actions, reply } = parsed
    const next: Msg[] = [{ from: 'me', text: q }]
    if (!actions.length) next.push({ from: 'bot', text: reply ?? 'Tell me what to do.' })
    else {
      let report: AgentReport | undefined
      // one edit = one undo step, however many things the request touched
      useGarden.getState().edit((d) => {
        report = runActions(d, actions)
      })
      const mutating = actions.some((a) => a.type !== 'VALIDATE_SYSTEM')
      next.push({ from: 'bot', text: report?.say || 'Done.', undoable: mutating && !!report?.ok })
    }
    setMsgs((m) => [...m, ...next])
    setTimeout(() => end.current?.scrollIntoView({ block: 'end' }), 30)
  }

  return (
    <div data-testid="agent-panel" className="pointer-events-auto fixed inset-x-0 bottom-[4.1rem] z-40 flex max-h-[60dvh] flex-col gap-2 rounded-t-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)] md:right-auto md:bottom-24 md:left-1/2 md:w-[24rem] md:-translate-x-1/2 md:rounded-2xl">
      <div className="flex items-center justify-between">
        <h2 className="font-display flex items-center gap-1.5 text-base font-extrabold">
          <SparkleIcon size={16} weight="fill" /> Garden assistant
        </h2>
        <button type="button" aria-label="Close assistant" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-ink">
          <XIcon size={13} weight="bold" />
        </button>
      </div>
      <div className="flex min-h-24 flex-1 flex-col gap-1.5 overflow-y-auto" data-testid="agent-log">
        {msgs.map((m, i) => (
          <div key={`${i}-${m.from}`} className={`max-w-[92%] rounded-2xl border-2 border-ink px-2.5 py-1.5 text-xs leading-snug ${m.from === 'me' ? 'self-end bg-sprout/60' : 'self-start bg-white'}`}>
            {m.text}
            {m.undoable && (
              <button type="button" data-testid="agent-undo" onClick={() => useGarden.getState().undo()} className="mt-1 block rounded-full border-2 border-ink bg-paper px-2 py-0.5 text-[11px] font-bold">
                Undo that
              </button>
            )}
          </div>
        ))}
        {busy && <div className="self-start text-xs italic text-ink/60">Thinking…</div>}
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
        <input data-keys="own" data-testid="agent-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Put a pump here…" className="h-10 min-w-0 flex-1 rounded-full border-2 border-ink bg-white px-3 text-sm" />
        <button type="submit" aria-label="Send" className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-ink text-paper">
          <PaperPlaneRightIcon size={16} weight="fill" />
        </button>
      </form>
    </div>
  )
}
