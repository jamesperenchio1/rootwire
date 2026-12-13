'use client'
/**
 * "Send to my board": really flashes the board that is plugged in.
 *
 * What is genuinely supported and what is only guided is stated on the panel itself, per board:
 *  - Arduino Uno R3 — compiled here in the browser (AVR GCC → WebAssembly), uploaded through the
 *    Uno's own optiboot bootloader over Web Serial, signature checked, every byte read back.
 *  - ESP32 / ESP32-S3 boards — the sketch is not compiled here (there is no ESP32 compiler in the
 *    browser), but the .bin Arduino IDE exports is flashed through the ESP32 ROM loader itself.
 *  - Pico — a UF2 mass-storage device; a web page cannot touch it, so it is a guided download.
 */
import { CircleNotchIcon, CpuIcon, DownloadSimpleIcon, PlugIcon, UsbIcon, WarningIcon, XIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getSmart } from '@/catalog/smart'
import { codeFor, rulesForBoard } from '@/lib/blocks/generators'
import { useFlashUi } from '@/lib/flashUi'
import { downloadBlob } from '@/lib/gardenFile'
import { sketchesFor } from '@/lib/sketch'
import {
  bytesLabel,
  type BrowserSupport,
  type FlashImage,
  FlashError,
  flashPlan,
  flashSupport,
  imageSize,
  NO_CHROMIUM,
  type Port,
  type Progress,
  parseHex,
  serialApi,
  type SerialLike,
  type UploadResult,
  upload,
  webSerialPort,
} from '@/lib/flash'
import { useGarden } from '@/lib/store'

const btn = 'flex min-h-10 items-center justify-center gap-1.5 rounded-full border-2 border-ink bg-white px-3 py-1 text-sm font-bold shadow-[var(--shadow-tile)] active:translate-y-px disabled:opacity-40 md:min-h-0'
const primary = 'flex min-h-10 items-center justify-center gap-1.5 rounded-full border-2 border-ink bg-ink px-3 py-1 text-sm font-bold text-paper shadow-[var(--shadow-tile)] active:translate-y-px disabled:opacity-40 md:min-h-0'

type Tone = 'info' | 'ok' | 'warn' | 'bad'
interface Line {
  id: number
  text: string
  tone: Tone
}
type Stage = 'idle' | 'compiling' | 'ready' | 'uploading' | 'done' | 'failed'

/** dev/test helper: the pure core, so the e2e run can check the plan without a board */
if (typeof window !== 'undefined') Object.assign(window, { __flash: { flashPlan, flashSupport, parseHex, upload } })

export function FlashPanel() {
  const open = useFlashUi((s) => s.open)
  const wanted = useFlashUi((s) => s.board)
  const hide = useFlashUi((s) => s.hide)
  const g = useGarden((s) => s.garden)
  const say = useGarden((s) => s.say)

  const boards = useMemo(() => {
    const all = (g?.items ?? []).filter((i) => !!getSmart(i.thing)?.isBoard)
    return all.map((i) => {
      const smart = getSmart(i.thing)
      const catalogId = smart?.catalogId ?? ''
      return { id: i.id, name: i.label ?? smart?.name ?? 'Board', catalogId, plan: flashPlan(catalogId) }
    })
  }, [g])

  const [boardId, setBoardId] = useState<string | undefined>(wanted)
  useEffect(() => {
    if (!open) return
    const pick = wanted && boards.some((b) => b.id === wanted) ? wanted : boards.find((b) => b.plan.kind === 'avr' || b.plan.kind === 'esp32')?.id ?? boards[0]?.id
    setBoardId(pick)
  }, [open, wanted, boards])

  const board = boards.find((b) => b.id === boardId) ?? boards[0]
  const plan = board?.plan ?? flashPlan('')
  /** no blocks belong to this board and no hand-written code, so the sketch compiles to an empty program */
  const emptyProgram = useMemo(() => {
    if (!g || !board) return false
    const code = codeFor(g, board.id)
    return !code.custom && rulesForBoard(g, board.id).length === 0
  }, [g, board])

  const [support, setSupport] = useState<BrowserSupport | undefined>()
  const [stage, setStage] = useState<Stage>('idle')
  const [lines, setLines] = useState<Line[]>([])
  const [image, setImage] = useState<FlashImage | undefined>()
  const [binName, setBinName] = useState<string | undefined>()
  const [progress, setProgress] = useState<Progress>({ phase: 'sync', done: 0, total: 1 })
  const [portName, setPortName] = useState<string | undefined>()
  const [result, setResult] = useState<UploadResult | undefined>()
  const [failure, setFailure] = useState<{ text: string; hint?: string } | undefined>()
  const [stopping, setStopping] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const port = useRef<Port | undefined>(undefined)
  const cancel = useRef(false)
  const nextId = useRef(1)

  const log = useCallback((text: string, tone: Tone = 'info') => {
    setLines((all) => [...all.slice(-39), { id: nextId.current++, text, tone }])
  }, [])

  // the browser's Web Serial support can only be measured on the client
  useEffect(() => {
    if (!open) return
    setSupport(flashSupport())
  }, [open])

  // a fresh board (or a close) drops the compiled image: it belongs to one board
  useEffect(() => {
    if (!open) return
    setStage('idle')
    setImage(undefined)
    setBinName(undefined)
    setResult(undefined)
    setFailure(undefined)
    setProgress({ phase: 'sync', done: 0, total: 1 })
    setLines([])
    setStopping(false)
  }, [open, boardId])

  // the port is ours: close it when the panel closes
  useEffect(() => {
    if (open) return
    const p = port.current
    port.current = undefined
    setPortName(undefined)
    if (p) void p.close()
  }, [open])
  useEffect(
    () => () => {
      void port.current?.close()
      port.current = undefined
    },
    [],
  )

  useEffect(() => {
    if (stage !== 'uploading') return
    const started = Date.now()
    setSeconds(0)
    const t = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 500)
    return () => clearInterval(t)
  }, [stage])

  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && stage !== 'uploading') hide()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [open, hide, stage])

  if (!open || !g) return null

  const sketchFile = () => sketchesFor(g).files.find((f) => f.boardId === board?.id)

  const compile = async () => {
    if (!board) return
    setStage('compiling')
    setFailure(undefined)
    setResult(undefined)
    log(`Compiling the sketch for ${board.name} in the browser…`)
    try {
      const [compiler, prep] = await Promise.all([import('@/engine/emu/browserCompile'), import('@/engine/emu/prepare')])
      const { clock, weekday } = prep.localClock(g, Date.now())
      const source = prep.withBootClock(codeFor(g, board.id).code, clock, weekday)
      log(`The program starts its own clock at ${clock} — the time it was flashed.`)
      const built = await compiler.browserCompile(source)
      const img = parseHex(built.hex)
      setImage(img)
      setStage('ready')
      const size = imageSize(img)
      log(`Compiled: ${bytesLabel(size)} of program.`, 'ok')
      if (plan.flashBytes != null && size > plan.flashBytes) {
        log(`That is ${size - plan.flashBytes} bytes more than the ${bytesLabel(plan.flashBytes)} this board has room for.`, 'bad')
        setFailure({ text: `The program is ${bytesLabel(size)} and only ${bytesLabel(plan.flashBytes)} fit on this board.`, hint: 'Turn off a few rules or rename things to make it shorter, then compile again.' })
        setStage('failed')
      }
    } catch (e) {
      setStage('failed')
      const raw = e instanceof Error ? e.message : ''
      const missing = /did not produce|assets|worker|compiler/i.test(raw)
      setFailure({
        text: raw.split('\n')[0] || 'The compiler failed.',
        hint: missing
          ? 'The compiler files may be missing or refused to start. Run "pnpm assets" and try again.'
          : 'If you edited the code by hand, check it starts with #include <Arduino.h> and that every function it calls exists. Reload the page if it keeps happening.',
      })
      log('Compiling failed.', 'bad')
    }
  }

  const pickBin = async (file: File | undefined) => {
    if (!file) return
    try {
      const buf = new Uint8Array(await file.arrayBuffer())
      setImage({ bytes: buf, start: 0, end: buf.length })
      setBinName(file.name)
      setStage('ready')
      setFailure(undefined)
      setResult(undefined)
      log(`Loaded ${file.name} (${bytesLabel(buf.length)}).`, 'ok')
      if (plan.totalBytes != null && buf.length > plan.totalBytes) {
        setFailure({ text: `${file.name} is ${bytesLabel(buf.length)}, bigger than this board's ${bytesLabel(plan.totalBytes)} of flash.`, hint: 'Check you picked the image for the board you have.' })
        setStage('failed')
      }
    } catch {
      setFailure({ text: 'That file could not be read.', hint: 'Pick the .bin file Arduino IDE exported.' })
    }
  }

  const portLabel = (name: string, serial: SerialLike): string => {
    const info = serial.getInfo?.()
    const ids = info?.usbVendorId != null ? `${info.usbVendorId.toString(16).padStart(4, '0')}:${(info.usbProductId ?? 0).toString(16).padStart(4, '0')}` : undefined
    return ids ? `${name} · USB ${ids}` : name
  }

  const connect = async () => {
    const api = serialApi()
    if (!api) {
      setFailure({ text: support?.chromium === false ? NO_CHROMIUM : "This browser can't talk to USB. Use Chrome or Edge, on https or localhost." })
      return
    }
    setFailure(undefined)
    try {
      const serial = await api.requestPort({ filters: [] })
      await serial.open({ baudRate: plan.baud })
      port.current = webSerialPort(serial)
      const name = portLabel(board?.name ?? 'the board', serial)
      setPortName(name)
      log(`Opened ${name} at ${plan.baud} baud.`, 'ok')
    } catch (e) {
      const name = e instanceof DOMException ? e.name : ''
      if (name === 'NotFoundError') {
        log('You closed the port picker, so no board was chosen.', 'warn')
        setFailure({ text: 'You closed the port picker, so no board was chosen.', hint: 'Press Connect again and pick the board from the list.' })
      } else if (name === 'NetworkError' || name === 'InvalidStateError') {
        log('The port could not be opened.', 'bad')
        setFailure({ text: 'That port would not open.', hint: 'Unplug the board, plug it back in, then press Connect again. Close the Arduino IDE or any serial monitor that may be holding the port.' })
      } else {
        log('The port could not be opened.', 'bad')
        setFailure({ text: e instanceof Error ? e.message : 'The port could not be opened.', hint: 'Close anything else that is using the board (the Arduino IDE, a serial monitor) and try again.' })
      }
    }
  }

  const disconnect = async () => {
    const p = port.current
    port.current = undefined
    setPortName(undefined)
    if (p) await p.close()
    log('Closed the port.')
  }

  const start = async () => {
    if (!image || !port.current) return
    cancel.current = false
    setStopping(false)
    setResult(undefined)
    setFailure(undefined)
    setStage('uploading')
    try {
      const done = await upload(port.current, image, plan, {
        onLog: log,
        onProgress: setProgress,
        cancelled: () => cancel.current,
        timeoutMs: 5000,
      })
      setResult(done)
      setStage('done')
      setStopping(false)
      say(`Flashed ${board?.name ?? 'the board'} — ${done.verified}.`)
    } catch (e) {
      setStage('failed')
      setStopping(false)
      const plain = explain(e)
      setFailure({ text: plain[0] ?? 'The upload failed.', hint: plain[1] })
      log(plain[0] ?? 'The upload failed.', 'bad')
    }
  }

  const stop = () => {
    cancel.current = true
    setStopping(true)
    log('Stopping after the piece being written — the board is reset when it stops…', 'warn')
  }

  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0
  const uploading = stage === 'uploading'
  const size = image ? imageSize(image) : 0
  const over = plan.flashBytes != null && size > plan.flashBytes
  const canConnect = support?.ok === true && plan.kind !== 'none' && plan.kind !== 'uf2'
  const ready = !!image && !over && (stage === 'ready' || stage === 'done' || stage === 'failed')

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-[#EFE8D6]" role="dialog" aria-modal="true" aria-label="Send to my board" data-testid="flash-panel">
      <header className="flex flex-wrap items-center gap-2 border-b-2 border-ink bg-paper px-3 py-2">
        <UsbIcon size={22} weight="bold" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-xl leading-tight font-extrabold">Send to my board</h2>
          <div className="truncate text-[11px] opacity-70">
            {portName ? `Connected to ${portName}` : plan.kind === 'none' ? 'No serial upload for this board' : 'Flash the program you built here onto the real board'}
          </div>
        </div>
        <button type="button" aria-label="Close" onClick={hide} disabled={stage === 'uploading'} className="grid h-10 w-10 place-items-center rounded-full border-2 border-ink bg-ink text-paper disabled:opacity-40 md:h-9 md:w-9">
          <XIcon size={18} weight="bold" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-3 py-3">
          {/* which board */}
          <section className="rounded-2xl border-2 border-ink bg-white p-3 shadow-[var(--shadow-tile)]">
            <label htmlFor="flash-board" className="mb-1.5 block font-display text-base font-extrabold">
              Board
            </label>
            {boards.length === 0 ? (
              <p className="text-xs leading-snug opacity-70">There is no board in this garden yet. Add an Arduino, ESP32 or Pico from the parts list first.</p>
            ) : (
              <>
                <select
                  id="flash-board"
                  data-testid="flash-board"
                  value={board?.id ?? ''}
                  onChange={(e) => setBoardId(e.target.value)}
                  className="min-h-10 w-full rounded-xl border-2 border-ink bg-white px-2 py-1 text-sm font-semibold md:min-h-0"
                >
                  {boards.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} — {b.plan.chip}
                      {b.plan.flashBytes ? ` · ${bytesLabel(b.plan.flashBytes)} for your code` : b.plan.totalBytes ? ` · ${bytesLabel(b.plan.totalBytes)} flash` : ''}
                    </option>
                  ))}
                </select>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-snug opacity-70" data-testid="flash-plan">
                  <CpuIcon size={13} weight="bold" />
                  <span className="font-mono">{plan.chip}</span>
                  <span>·</span>
                  <span>{plan.kind === 'avr' ? 'optiboot / STK500 over USB serial' : plan.kind === 'esp32' ? 'ESP32 ROM loader over USB serial' : plan.kind === 'uf2' ? 'UF2 drag-and-drop' : 'no upload path'}</span>
                  {plan.kind !== 'none' && plan.kind !== 'uf2' && (
                    <>
                      <span>·</span>
                      <span className="font-mono">{plan.baud} baud</span>
                    </>
                  )}
                </div>
                <ul className="mt-1.5 flex flex-col gap-0.5 text-[11px] leading-snug opacity-70">
                  {plan.notes.map((n) => (
                    <li key={n}>· {n}</li>
                  ))}
                </ul>
              </>
            )}
          </section>

          {/* browser support */}
          {support && !support.ok && (
            <section className="rounded-2xl border-2 border-ink bg-bloom/15 p-3" data-testid="flash-support">
              <div className="flex items-start gap-2">
                <WarningIcon size={18} weight="bold" className="mt-0.5 shrink-0" />
                <div>
                  <div className="font-display text-sm font-extrabold">{support.why}</div>
                  <p className="text-[11px] leading-snug opacity-80">
                    Web Serial is a Chrome and Edge feature. Over https or on localhost it can open the board&apos;s USB serial port, which is what flashing needs. Everything else on this page still works: you can
                    download the sketch and flash it with the Arduino IDE.
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* pico: guided, never pretend */}
          {plan.kind === 'uf2' && <PicoSteps boardName={board?.name ?? 'Pico'} file={sketchFile()} say={say} />}

          {/* a board with no path at all */}
          {plan.kind === 'none' && (
            <section className="rounded-2xl border-2 border-ink bg-white p-3">
              <div className="font-display text-sm font-extrabold">Flashing this one is not supported</div>
              <p className="mt-1 text-xs leading-snug opacity-80">{plan.notes[0]}</p>
              <button
                type="button"
                className={`${btn} mt-2`}
                onClick={() => {
                  const f = sketchFile()
                  if (!f) return say('There is no sketch to download for this board yet.', true)
                  downloadBlob(new Blob([f.code], { type: 'text/plain;charset=utf-8' }), f.filename)
                  say(`Saved ${f.filename}`)
                }}
              >
                <DownloadSimpleIcon size={16} weight="bold" /> Download the sketch
              </button>
            </section>
          )}

          {/* step 1: the program */}
          {(plan.kind === 'avr' || plan.kind === 'esp32') && (
            <section className="rounded-2xl border-2 border-ink bg-white p-3">
              <h3 className="font-display text-base font-extrabold">1 · The program</h3>
              {plan.compiles ? (
                <>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <button type="button" className={primary} onClick={compile} disabled={stage === 'compiling' || stage === 'uploading'} data-testid="flash-compile">
                      {stage === 'compiling' ? <CircleNotchIcon size={16} weight="bold" className="animate-spin" /> : <CpuIcon size={16} weight="bold" />}
                      {stage === 'compiling' ? 'Compiling…' : image ? 'Compile again' : 'Compile the sketch'}
                    </button>
                    {image && (
                      <span className={`text-xs font-semibold tabular-nums ${over ? 'text-bloom' : ''}`} data-testid="flash-size">
                        {bytesLabel(size)}
                        {plan.flashBytes ? ` of ${bytesLabel(plan.flashBytes)}` : ''}
                        {plan.flashBytes ? ` (${Math.round((size / plan.flashBytes) * 100)}%)` : ''}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-snug opacity-60">
                    The Arduino compiler runs in this browser tab (AVR GCC built for WebAssembly), so nothing is uploaded to a server — only the finished bytes go down the USB cable.
                  </p>
                  {emptyProgram && (
                    <p className="mt-2 rounded-xl border-2 border-ink/30 bg-sun/30 px-2 py-1.5 text-xs leading-snug" data-testid="flash-empty">
                      No blocks belong to this board yet, so this compiles to an empty program: the board would run it and do nothing. Add a few blocks in the editor first if you expected it to water or switch anything.
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p className="mt-1 text-xs leading-snug opacity-80">
                    Rootwire has no ESP32 compiler in the browser, so it cannot build the image itself. Download the sketch, let Arduino IDE compile it (<b>Sketch → Export compiled binary</b>), then pick the{' '}
                    <span className="font-mono">.ino.merged.bin</span> it exports. Rootwire will flash that for real.
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className={btn}
                      onClick={() => {
                        const f = sketchFile()
                        if (!f) return say('There is no sketch to download for this board yet.', true)
                        downloadBlob(new Blob([f.code], { type: 'text/plain;charset=utf-8' }), f.filename)
                        say(`Saved ${f.filename}`)
                      }}
                    >
                      <DownloadSimpleIcon size={16} weight="bold" /> Download the sketch
                    </button>
                    <label className={`${btn} cursor-pointer`}>
                      <UsbIcon size={16} weight="bold" /> {binName ? 'Pick another .bin' : 'Pick the .bin'}
                      <input type="file" accept=".bin,application/octet-stream" className="sr-only" onChange={(e) => void pickBin(e.target.files?.[0])} data-testid="flash-bin" />
                    </label>
                    {image && (
                      <span className="text-xs font-semibold tabular-nums" data-testid="flash-size">
                        {binName} · {bytesLabel(size)}
                      </span>
                    )}
                  </div>
                </>
              )}
              {over && (
                <p className="mt-2 rounded-xl border-2 border-bloom/60 bg-bloom/10 px-2 py-1.5 text-xs leading-snug" data-testid="flash-oversize">
                  This is {bytesLabel(size - (plan.flashBytes ?? 0))} too big for {plan.chip}. It will not start — make the program shorter and compile again.
                </p>
              )}
            </section>
          )}

          {/* step 2: the cable */}
          {(plan.kind === 'avr' || plan.kind === 'esp32') && (
            <section className="rounded-2xl border-2 border-ink bg-white p-3">
              <h3 className="font-display text-base font-extrabold">2 · The cable</h3>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {portName ? (
                  <>
                    <span className="flex min-h-10 items-center gap-1.5 rounded-full border-2 border-leaf bg-leaf/10 px-3 py-1 text-sm font-bold md:min-h-0" data-testid="flash-port">
                      <PlugIcon size={16} weight="bold" /> {portName}
                    </span>
                    <button type="button" className={btn} onClick={() => void disconnect()} disabled={stage === 'uploading'}>
                      Disconnect
                    </button>
                  </>
                ) : (
                  <button type="button" className={primary} onClick={() => void connect()} disabled={!canConnect || stage === 'uploading'} data-testid="flash-connect">
                    <PlugIcon size={16} weight="bold" /> Connect
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-[11px] leading-snug opacity-60">
                {plan.kind === 'avr'
                  ? 'Plug the Uno in with its USB cable. Close the Arduino IDE first: only one program can hold the port. Rootwire pulls DTR to reset the board into its bootloader for you.'
                  : 'Plug the ESP32 in with a data cable (some are charge-only). Rootwire pulls EN and IO0 so the ROM bootloader answers, so you should not need to hold BOOT.'}
              </p>
            </section>
          )}

          {/* step 3: upload */}
          {(plan.kind === 'avr' || plan.kind === 'esp32') && (
            <section className="rounded-2xl border-2 border-ink bg-white p-3">
              <h3 className="font-display text-base font-extrabold">3 · Upload</h3>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <button type="button" className={primary} onClick={() => void start()} disabled={!ready || !portName || uploading} data-testid="flash-upload">
                  <UsbIcon size={16} weight="bold" /> {stage === 'done' ? 'Flash again' : 'Upload to the board'}
                </button>
                {uploading && (
                  <button type="button" className={`${btn} border-bloom`} onClick={stop} disabled={stopping} data-testid="flash-cancel">
                    {stopping ? 'Stopping…' : 'Cancel'}
                  </button>
                )}
                {uploading && (
                  <span className="text-xs font-semibold tabular-nums opacity-70">
                    {progress.phase} · {seconds}s
                  </span>
                )}
              </div>

              {(uploading || stage === 'done') && (
                <div className="mt-2">
                  <div className="h-3 w-full overflow-hidden rounded-full border-2 border-ink bg-paper" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
                    <div className="h-full bg-leaf transition-[width] duration-150" style={{ width: `${stage === 'done' ? 100 : pct}%` }} data-testid="flash-bar" />
                  </div>
                  <div className="mt-1 flex justify-between font-mono text-[11px] tabular-nums opacity-70">
                    <span>{stage === 'done' ? 'finished' : `${progress.phase} ${pct}%`}</span>
                    <span>
                      {progress.done * (plan.pageBytes || 1) > size ? size : progress.done * (plan.pageBytes || 1)} / {size} bytes
                    </span>
                  </div>
                </div>
              )}

              {result && (
                <p className="mt-2 rounded-xl border-2 border-leaf bg-leaf/10 px-2 py-1.5 text-xs leading-snug" data-testid="flash-done">
                  <b>Flashed and checked.</b> {result.bytes} bytes went to {result.chip}, and {result.verified}.
                </p>
              )}
              {failure && (
                <p className="mt-2 rounded-xl border-2 border-bloom/60 bg-bloom/10 px-2 py-1.5 text-xs leading-snug" data-testid="flash-failure">
                  <b>{failure.text}</b>
                  {failure.hint ? <span className="block opacity-80">{failure.hint}</span> : null}
                </p>
              )}
            </section>
          )}

          {/* the log */}
          {lines.length > 0 && (
            <section className="rounded-2xl border-2 border-ink bg-white p-3">
              <h3 className="font-display text-base font-extrabold">What was sent and what answered</h3>
              <ol className="mt-1 max-h-56 overflow-y-auto font-mono text-[11px] leading-relaxed" data-testid="flash-log">
                {lines.map((l) => (
                  <li key={l.id} className={l.tone === 'bad' ? 'text-bloom' : l.tone === 'ok' ? 'text-leaf' : l.tone === 'warn' ? 'opacity-90' : 'opacity-70'}>
                    {l.tone === 'ok' ? '✓ ' : l.tone === 'bad' ? '✗ ' : l.tone === 'warn' ? '! ' : '· '}
                    {l.text}
                  </li>
                ))}
              </ol>
            </section>
          )}

          <p className="px-1 pb-6 text-[11px] leading-snug opacity-60">
            Rootwire talks to the board itself: optiboot (STK500) on the Uno and the ROM loader on the ESP32, both over the Web Serial API. It never says “done” without an answer from the chip — the Uno’s memory
            is read back and compared, and every ESP32 block checksum is acknowledged. A browser cannot reach a USB mass-storage drive, so the Pico is a guided drag-and-drop.
          </p>
        </div>
      </div>
    </div>
  )
}

/** plain-English failures: the DOMException names people actually hit, and our own errors */
function explain(e: unknown): [string, string?] {
  if (e instanceof FlashError) return [e.message, e.hint || undefined]
  if (typeof DOMException !== 'undefined' && e instanceof DOMException) {
    if (e.name === 'NotFoundError') return ['You closed the port picker, so no board was chosen.', 'Press Connect and choose the board from the list.']
    if (e.name === 'NetworkError') return ['The board went away while it was being written to.', 'Check the USB cable — charge-only cables have no data wires — then reconnect and upload again.']
    if (e.name === 'SecurityError') return ["This browser won't let the page use USB.", 'Open Rootwire on https or on localhost, in Chrome or Edge.']
    if (e.name === 'InvalidStateError' || e.name === 'BreakError') return ['The port closed itself.', 'Unplug the board, plug it back in, press Connect, then upload.']
  }
  if (e instanceof Error) return [e.message.split('\n')[0] ?? e.message]
  return ['Something went wrong while flashing.']
}

/** the Pico: a real file download and honest steps, because a page cannot touch a USB drive */
function PicoSteps({ boardName, file, say }: { boardName: string; file?: { code: string; filename: string }; say: (t: string, bad?: boolean) => void }) {
  const steps = [
    'Hold the BOOTSEL button and plug the Pico in. Let go: a drive called RPI-RP2 appears on your computer.',
    'If this Pico has never run MicroPython, drag the official MicroPython .uf2 from raspberrypi.com onto that drive. It reboots on its own.',
    'Open Thonny (or run mpremote), pick the board’s serial port, and save the file you download here to the board as main.py.',
    'Press the board’s RUN button once: your pumps, valves and lights are now driven by the Pico.',
  ]
  return (
    <section className="rounded-2xl border-2 border-ink bg-white p-3" data-testid="flash-pico">
      <h3 className="font-display text-base font-extrabold">How to put this on the {boardName}</h3>
      <p className="mt-1 text-xs leading-snug opacity-80">
        A Pico shows up as a USB <b>drive</b>, not a serial port, and a web page cannot write to a drive. Rootwire hands you the program and the exact steps instead of pretending to flash it.
      </p>
      <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-5 text-xs leading-snug">
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <button
        type="button"
        className={`${btn} mt-2`}
        onClick={() => {
          if (!file) return say('There is no MicroPython program for this board yet.', true)
          downloadBlob(new Blob([file.code], { type: 'text/plain;charset=utf-8' }), file.filename)
          say(`Saved ${file.filename} — copy it onto the Pico as main.py.`)
        }}
        data-testid="flash-pico-file"
      >
        <DownloadSimpleIcon size={16} weight="bold" /> Download {file?.filename ?? 'main.py'}
      </button>
    </section>
  )
}
