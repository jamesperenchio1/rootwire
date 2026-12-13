'use client'
/**
 * The parts / pins / wiring sheet: a printable shopping list with pictures and exact model names,
 * the pin table, the schematic wiring diagram, and the sketch download. Everything it shows comes
 * from the garden already on screen, so it works with no server and no network.
 */
import { ClipboardIcon, DownloadSimpleIcon, FileCodeIcon, PrinterIcon, UsbIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useMemo, useState } from 'react'
import { bomFor } from '@/lib/bom'
import { useExportUi } from '@/lib/exportUi'
import { useFlashUi } from '@/lib/flashUi'
import { downloadBlob } from '@/lib/gardenFile'
import { sketchSummary, sketchesFor } from '@/lib/sketch'
import { useThumbs } from '@/lib/thumbs'
import { exportText, gardenHtml, htmlFileName, slug, wiringFor } from '@/lib/wiringDoc'
import { useGarden } from '@/lib/store'

const btn = 'flex min-h-10 items-center justify-center gap-1.5 rounded-full border-2 border-ink bg-white px-3 py-1 text-sm font-bold shadow-[var(--shadow-tile)] active:translate-y-px disabled:opacity-40 md:min-h-0'
const primary = 'flex min-h-10 items-center justify-center gap-1.5 rounded-full border-2 border-ink bg-ink px-3 py-1 text-sm font-bold text-paper shadow-[var(--shadow-tile)] active:translate-y-px md:min-h-0'

/** closed, this costs nothing: the bill of materials, wiring, sketches and the printable page are only built while the sheet is open */
export function ExportSheet() {
  const open = useExportUi((s) => s.open)
  return open ? <ExportSheetOpen /> : null
}

function ExportSheetOpen() {
  const open = true
  const hide = useExportUi((s) => s.hide)
  const g = useGarden((s) => s.garden)
  const say = useGarden((s) => s.say)
  const images = useThumbs((s) => s.urls)
  const want = useThumbs((s) => s.want)
  const [showHtml, setShowHtml] = useState(false)

  const bom = useMemo(() => (g ? bomFor(g) : undefined), [g])
  const wires = useMemo(() => (g ? wiringFor(g) : []), [g])
  const sketch = useMemo(() => (g ? sketchesFor(g) : undefined), [g])
  const html = useMemo(() => (g ? gardenHtml(g, { images }) : ''), [g, images])

  // make sure the picture for every row gets rendered by the thumb factory
  useEffect(() => {
    if (!open || !bom) return
    for (const grp of bom.groups) for (const r of grp.rows) if (r.thumb) want(r.thumb)
  }, [open, bom, want])

  useEffect(() => {
    if (!open) return setShowHtml(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && hide()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [open, hide])

  if (!open || !g || !bom) return null

  const print = () => {
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
    const w = window.open(url, '_blank')
    // same-origin blob: the new tab can be asked to print once its content is in
    if (w) {
      try {
        w.onload = () => {
          w.focus()
          w.print()
        }
      } catch {
        /* leave it to the page's own Print button */
      }
    }
    say(w ? 'Printable page opened. Choose "Save as PDF" in the print dialog.' : 'Allow pop-ups to open the printable page.', !w)
  }

  const copy = async () => {
    const text = exportText(g)
    try {
      await navigator.clipboard.writeText(text)
      say('Shopping list and pin table copied as text.')
    } catch {
      say('The browser would not let me use the clipboard. Try the download instead.', true)
    }
  }

  const download = () => {
    downloadBlob(new Blob([html], { type: 'text/html' }), htmlFileName(g))
    say(`Saved ${htmlFileName(g)}`)
  }

  const downloadSketch = () => {
    if (!sketch) return
    if (sketch.empty) {
      say(sketch.reason ?? 'There is no program to download yet.', true)
      return
    }
    for (const f of sketch.files) downloadBlob(new Blob([f.code], { type: 'text/plain;charset=utf-8' }), f.filename)
    say(sketchSummary(sketch))
  }

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[#EFE8D6]" role="dialog" aria-modal="true" aria-label="Parts, pins and wiring" data-testid="export-sheet">
      <header className="flex flex-wrap items-center gap-2 border-b-2 border-ink bg-paper px-3 py-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-xl leading-tight font-extrabold">Parts, pins and wiring</h2>
          <div className="truncate text-[11px] opacity-70">
            {g.name} · {bom.count} things to buy · {wires.reduce((n, b) => n + b.rows.length, 0)} {wires.reduce((n, b) => n + b.rows.length, 0) === 1 ? 'wire' : 'wires'}
          </div>
        </div>
        <button type="button" onClick={print} className={primary} title="Open the printable page and print it or save it as a PDF">
          <PrinterIcon size={16} weight="bold" /> <span className="hidden sm:inline">Print / PDF</span>
          <span className="sm:hidden">Print</span>
        </button>
        <button type="button" onClick={copy} aria-label="Copy the shopping list and pin table as text" className={btn} title="Copy the shopping list and pin table as plain text">
          <ClipboardIcon size={16} weight="bold" /> <span className="hidden sm:inline">Copy as text</span>
        </button>
        <button type="button" onClick={download} aria-label="Download the printable page as an HTML file" className={btn} data-testid="export-download" title="Download a self-contained HTML page you can keep or print later">
          <DownloadSimpleIcon size={16} weight="bold" /> <span className="hidden sm:inline">Download .html</span>
        </button>
        <button type="button" aria-label="Close" onClick={hide} className="grid h-10 w-10 place-items-center rounded-full border-2 border-ink bg-ink text-paper md:h-9 md:w-9">
          <XIcon size={18} weight="bold" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* the sketch strip always shows, because it is the one thing people look for after wiring */}
        <section className="mx-auto w-full max-w-3xl px-3 pt-3" aria-labelledby="export-sketch">
          <div className="rounded-2xl border-2 border-ink bg-white p-3 shadow-[var(--shadow-tile)]">
            <div className="flex flex-wrap items-center gap-2">
              <FileCodeIcon size={18} weight="bold" />
              <h3 id="export-sketch" className="flex-1 font-display text-base font-extrabold">
                Download the sketch
              </h3>
              <button type="button" onClick={downloadSketch} className={sketch?.empty ? btn : primary} data-testid="export-sketch" disabled={!sketch}>
                <DownloadSimpleIcon size={16} weight="bold" />
                {sketch?.files.length === 1 ? sketch.files[0]?.filename : sketch?.files.length ? `Download ${sketch.files.length} files` : 'Download sketch'}
              </button>
              <button
                type="button"
                onClick={() => useFlashUi.getState().show(sketch?.files[0]?.boardId)}
                className={btn}
                data-testid="export-flash"
                title="Compile the program and upload it to the real board over USB"
              >
                <UsbIcon size={16} weight="bold" />
                <span className="hidden sm:inline">Send to my board</span>
                <span className="sm:hidden">Upload</span>
              </button>
            </div>
            {sketch?.empty ? (
              <p className="mt-1.5 text-xs leading-snug opacity-70" data-testid="export-sketch-empty">
                {sketch.reason}
              </p>
            ) : (
              <ul className="mt-1.5 flex flex-col gap-1 text-xs">
                {sketch?.files.map((f) => (
                  <li key={f.boardId}>
                    <b>{f.board}</b> · <span className="font-mono">{f.filename}</span>
                    <span className="opacity-60"> · {f.lang === 'arduino' ? 'Arduino C++' : 'MicroPython'}{f.custom ? ' (your edited code)' : ''}</span>
                    {f.issues.length > 0 && <div className="opacity-60">{f.issues[0]}</div>}
                  </li>
                ))}
                {sketch && sketch.skipped.length > 0 && <li className="opacity-60">{sketch.skipped.join(', ')}: no blocks saved yet, so nothing to download for it.</li>}
              </ul>
            )}
          </div>
        </section>

        <section className="mx-auto flex w-full max-w-3xl items-center gap-2 px-3 pt-3">
          <button type="button" onClick={() => setShowHtml((v) => !v)} className={btn} aria-pressed={showHtml}>
            {showHtml ? 'Hide the printable page' : 'Preview the printable page'}
          </button>
          <span className="text-[11px] leading-snug opacity-60">The page has the shopping list, pin table and wiring diagram, all offline.</span>
        </section>

        {showHtml ? (
          <div className="mx-auto w-full max-w-5xl px-3 py-3">
            <iframe title="Printable parts and wiring page" srcDoc={html} className="h-[70vh] w-full rounded-xl border-2 border-ink bg-white" />
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-5xl gap-3 px-3 py-3 md:grid-cols-2">
            {bom.groups.map((grp) => (
              <div key={grp.id} className="rounded-2xl border-2 border-ink bg-white p-2.5">
                <h3 className="font-display text-base font-extrabold">
                  {grp.title} <span className="font-mono text-xs opacity-60">{grp.rows.reduce((n, r) => n + r.qty, 0)}</span>
                </h3>
                <p className="mb-1.5 text-[11px] leading-snug opacity-60">{grp.hint}</p>
                <ul className="flex flex-col gap-1">
                  {grp.rows.map((r) => (
                    <li key={r.key} className="flex items-center gap-2 text-sm">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-ink/15 bg-paper font-display text-sm font-extrabold text-ink/35" title={r.thumb && !images[r.thumb] ? 'Picture is being drawn' : undefined}>
                        {r.thumb && images[r.thumb] ? (
                          <img src={images[r.thumb]} alt="" className="h-8 w-8 object-contain" />
                        ) : (
                          <span aria-hidden>{r.name.slice(0, 1)}</span>
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{r.name}</span>
                        {(r.vendor || r.model) && <span className="block truncate font-mono text-[10px] opacity-60">{[r.vendor, r.model].filter(Boolean).join(' ')}</span>}
                        {r.note && !r.model && <span className="block truncate text-[10px] opacity-60">{r.note}</span>}
                        {r.spec && <span className="block truncate text-[10px] opacity-60">{r.spec}</span>}
                      </span>
                      <span className="font-mono text-xs font-bold tabular-nums">×{r.qty}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="rounded-2xl border-2 border-ink bg-white p-2.5">
              <h3 className="font-display text-base font-extrabold">Pipe</h3>
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {bom.pipes.length === 0 && <li className="text-xs opacity-60">No pipes yet.</li>}
                {bom.pipes.map((p) => (
                  <li key={p.key} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    <span className="font-mono text-[11px] opacity-60">{p.boreMm} mm</span>
                    <span className="font-mono text-xs font-bold tabular-nums">
                      {p.lengthM >= 10 ? Math.round(p.lengthM) : p.lengthM.toFixed(1)} m
                    </span>
                  </li>
                ))}
              </ul>
              <h3 className="mt-2 font-display text-base font-extrabold">Fittings</h3>
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {bom.fittings.length === 0 && <li className="text-xs opacity-60">No fittings yet. Select a pipe and add a valve, dripper or tee.</li>}
                {bom.fittings.map((f) => (
                  <li key={f.key} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <span className="font-mono text-xs font-bold tabular-nums">×{f.qty}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-2xl border-2 border-ink bg-white p-2.5 md:col-span-2">
              <h3 className="font-display text-base font-extrabold">Pin table</h3>
              {wires.every((b) => !b.rows.length) ? (
                <p className="mt-1 text-xs leading-snug opacity-60">Nothing is wired yet. Open the bench, press Auto-wire, then come back here.</p>
              ) : (
                wires
                  .filter((b) => b.rows.length)
                  .map((b) => (
                    <div key={b.id} className="mt-2">
                      <div className="text-xs font-bold">{b.name}</div>
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="opacity-60">
                            <th className="font-normal">Board pin</th>
                            <th className="font-normal">Part</th>
                            <th className="font-normal">Part pin</th>
                            <th className="font-normal">Wire</th>
                          </tr>
                        </thead>
                        <tbody>
                          {b.rows.map((r, i) => (
                            <tr key={`${b.id}-${i}`} className="border-t border-ink/10">
                              <td className="font-mono font-bold">{r.boardPin}</td>
                              <td>{r.part}</td>
                              <td className="font-mono">{r.partPin}</td>
                              <td>
                                <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm border border-ink/40 align-middle" style={{ background: r.color }} />
                                {r.colourName}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))
              )}
            </div>
          </div>
        )}
        <p className="mx-auto max-w-3xl px-3 pb-8 text-[11px] leading-snug opacity-60">
          Model strings come from the built-in catalogue. Shop names, prices and stock are not included, and the sketch is the program as it is right now — {slug(g.name)}.
        </p>
      </div>
    </div>
  )
}
