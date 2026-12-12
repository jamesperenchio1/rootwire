'use client'
/**
 * The real code behind a brain: the Arduino sketch or MicroPython program the blocks turn into, with colours, Copy and
 * Download. It can be edited (then the program is "custom code" and the blocks no longer drive it) and, in Play, a
 * board in code mode runs this code in an emulator. Serial output of the running board shows in a small drawer.
 */
import { ArrowCounterClockwiseIcon, CheckIcon, CopyIcon, DownloadSimpleIcon, InfoIcon, PencilSimpleIcon, TerminalWindowIcon, WarningIcon } from '@phosphor-icons/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { emulationSupport } from '@/engine/emu/bridge'
import { EMU_MAX_SPEED } from '@/engine/emu/types'
import { codeFor, LANGS, sourceKey, type Lang } from '@/lib/blocks/generators'
import { usePlay } from '@/lib/play'
import { useSim } from '@/lib/sim'
import { useGarden } from '@/lib/store'
import { highlight, TOKEN_CLASS } from './highlight'

const LANG_NAME: Record<Lang, string> = { arduino: 'Arduino (C++)', micropython: 'MicroPython' }
const seg = (on: boolean) => `min-h-9 px-3 text-xs font-bold ${on ? 'bg-ink text-paper' : 'bg-white hover:bg-sprout/40'}`
const btn = 'flex min-h-9 items-center gap-1.5 rounded-full border-2 border-ink bg-white px-3 text-xs font-bold hover:bg-sprout/40 disabled:opacity-40'

export function CodeView({ board }: { board: string }) {
  const garden = useGarden((s) => s.garden)
  const edit = useGarden((s) => s.edit)
  const say = useGarden((s) => s.say)
  const [lang, setLang] = useState<Lang | undefined>()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [copied, setCopied] = useState(false)
  const [serialOpen, setSerialOpen] = useState(true)

  const c = useMemo(() => (garden ? codeFor(garden, board, { lang }) : undefined), [garden, board, lang])
  const serial = useSim((s) => s.serial)
  const speed = useSim((s) => s.speed)
  const running = useSim((s) => s.running)
  const emuBusy = usePlay((s) => s.emuBusy)
  const emuNotes = usePlay((s) => s.emuNotes)
  const lines = useMemo(() => serial.filter((l) => l.board === board).slice(-120), [serial, board])
  const tail = useRef<HTMLDivElement>(null)
  useEffect(() => {
    tail.current?.scrollIntoView({ block: 'end' })
  }, [lines.length, serialOpen])

  const shown = useMemo(() => (c ? highlight(c.code, c.lang) : []), [c])
  if (!garden || !c) return null

  const family = c.hw.family
  const key = sourceKey(board, c.lang, family)
  const langs = LANGS[family] as readonly Lang[]
  const codeMode = garden.program.mode === 'code'
  const support = emulationSupport(c.hw)
  const setSource = (text: string | undefined) =>
    edit(
      (d) => {
        if (text === undefined || text === '') delete d.program.source[key]
        else d.program.source[key] = text
        // any hand-written source puts the program in code mode; going back to blocks is the user's call
      },
      { coalesce: `code:${key}` },
    )

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(c.code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      say('Could not copy. Select the code and copy it by hand.', true)
    }
  }
  const download = () => {
    const url = URL.createObjectURL(new Blob([c.code], { type: 'text/plain' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: c.filename })
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const startEditing = () => {
    setDraft(c.code)
    setEditing(true)
  }
  const stopEditing = () => setEditing(false)
  const toBlocks = () => {
    setSource(undefined)
    setEditing(false)
    say('Back to blocks. Your hand-written code was removed.')
  }

  const emuNote = !codeMode
    ? 'Play runs your blocks as rules. Turn on "Run this code in Play" to run the code itself.'
    : support.ok
      ? speed > EMU_MAX_SPEED && running
        ? 'Real code runs at real time (1x). At this speed Play uses your blocks as rules instead.'
        : family === 'uno'
          ? 'Play runs this sketch for real on an emulated Arduino Uno. It runs at real time (1x).'
          : 'Play runs this program for real on an emulated Raspberry Pi Pico. It runs at real time (1x).'
      : support.why[0]

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#1B2420] text-[#F2EFE6]" data-testid="code-view">
      <div className="flex flex-wrap items-center gap-1.5 border-b-2 border-ink bg-paper px-2.5 py-1.5 text-ink">
        {langs.length > 1 ? (
          <div className="flex overflow-hidden rounded-full border-2 border-ink" role="group" aria-label="Language">
            {langs.map((l) => (
              <button key={l} type="button" className={seg(c.lang === l)} aria-pressed={c.lang === l} onClick={() => { setLang(l); setEditing(false) }} data-testid={`lang-${l}`}>
                {LANG_NAME[l]}
              </button>
            ))}
          </div>
        ) : (
          <span className="rounded-full border-2 border-ink bg-white px-3 py-1.5 text-xs font-bold">{LANG_NAME[c.lang]}</span>
        )}
        <span className="min-w-0 flex-1 truncate font-mono text-xs opacity-60">{c.filename}</span>
        <button type="button" className={btn} onClick={copy} data-testid="code-copy">
          {copied ? <CheckIcon size={15} weight="bold" /> : <CopyIcon size={15} weight="bold" />} {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" className={btn} onClick={download} data-testid="code-download">
          <DownloadSimpleIcon size={15} weight="bold" /> Download
        </button>
        <button type="button" className={`${btn} ${editing ? '!bg-sun' : ''}`} onClick={editing ? stopEditing : startEditing} aria-pressed={editing} data-testid="code-edit">
          <PencilSimpleIcon size={15} weight="bold" /> {editing ? 'Done' : 'Edit'}
        </button>
      </div>

      <div className="flex flex-col gap-1 border-b-2 border-ink bg-[#FFFDF7] px-2.5 py-1.5 text-xs text-ink">
        <label className="flex min-h-8 cursor-pointer items-center gap-2 font-bold">
          <input
            type="checkbox"
            checked={codeMode}
            onChange={(e) => edit((d) => { d.program.mode = e.target.checked ? 'code' : 'simple' })}
            className="h-4 w-4 accent-[#2F9E5B]"
            data-testid="code-mode"
          />
          Run this code in Play
          {emuBusy && <span className="font-normal opacity-60">building…</span>}
        </label>
        <p className="flex gap-1.5 font-medium opacity-80" data-testid="code-note">
          <InfoIcon size={14} weight="bold" className="mt-0.5 shrink-0" />
          <span>{emuNote}</span>
        </p>
        {codeMode && emuNotes.length > 0 && running && (
          <ul className="ml-5 list-disc font-medium opacity-70">
            {emuNotes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        {c.custom && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-ink bg-sun/50 px-2 py-1 font-semibold" data-testid="custom-warning">
            <WarningIcon size={15} weight="fill" className="shrink-0" />
            <span className="min-w-0 flex-1 basis-56">This is your own code now. The blocks no longer match it, so changing blocks will not change this code.</span>
            <button type="button" className="flex min-h-8 items-center gap-1 rounded-full border-2 border-ink bg-white px-2.5 font-bold" onClick={toBlocks} data-testid="code-back-to-blocks">
              <ArrowCounterClockwiseIcon size={14} weight="bold" /> Back to blocks
            </button>
          </div>
        )}
        {c.issues.length > 0 && (
          <ul className="ml-5 list-disc font-medium" data-testid="code-issues">
            {c.issues.slice(0, 4).map((i) => (
              <li key={i.text}>{i.text}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="relative min-h-0 flex-1 overflow-auto" data-testid="code-body">
        {editing ? (
          <textarea
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value)
              setSource(e.target.value === c.generated ? undefined : e.target.value)
            }}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-label={`Edit the ${LANG_NAME[c.lang]} code`}
            data-testid="code-editor"
            className="block h-full min-h-full w-full resize-none bg-transparent p-3 font-mono text-[12.5px] leading-5 whitespace-pre text-[#F2EFE6] outline-none"
            wrap="off"
          />
        ) : (
          <pre className="min-w-max p-3 font-mono text-[12.5px] leading-5" data-testid="code-text" tabIndex={0} aria-label={`${LANG_NAME[c.lang]} code for this board`}>
            {shown.map((ln, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: lines never reorder
              <div key={i} className="flex">
                <span className="mr-3 inline-block w-8 shrink-0 text-right text-[#6C7F75] select-none">{i + 1}</span>
                <span>
                  {ln.length === 0 ? '​' : ln.map((t, j) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: tokens never reorder
                    <span key={j} className={TOKEN_CLASS[t.kind]}>{t.text}</span>
                  ))}
                </span>
              </div>
            ))}
          </pre>
        )}
      </div>

      <section className="border-t-2 border-ink bg-[#101613]" aria-label="Serial monitor" data-testid="serial-monitor">
        <button type="button" onClick={() => setSerialOpen((o) => !o)} aria-expanded={serialOpen} className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-xs font-bold text-[#CFE9D8]">
          <TerminalWindowIcon size={16} weight="bold" />
          <span className="flex-1">Serial monitor</span>
          <span className="opacity-60">{serialOpen ? 'Hide' : 'Show'}</span>
        </button>
        {serialOpen && (
          <div className="max-h-32 overflow-auto px-3 pb-2 font-mono text-[11.5px] leading-4 text-[#9BE3B5]" data-testid="serial-lines">
            {lines.length === 0 ? (
              <div className="opacity-60">{codeMode ? 'Nothing printed yet. Press Play, at 1x, to see what the board says.' : 'Run this code in Play to see what the board prints.'}</div>
            ) : (
              lines.map((l, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: an append-only log
                <div key={i} className="whitespace-pre-wrap">{l.line}</div>
              ))
            )}
            <div ref={tail} />
          </div>
        )}
      </section>
    </div>
  )
}

export default CodeView
