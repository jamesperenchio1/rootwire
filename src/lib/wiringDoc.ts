/**
 * The printable page: shopping list, pin table and a schematic wiring diagram, as one self-contained
 * HTML file (pictures inlined as data URLs, no fonts or scripts fetched). Print it to PDF from the
 * browser — no PDF library, no server.
 *
 * Everything here is pure string building from the garden, so the tests can assert on it.
 */
import { getBoard } from '@/catalog'
import { getSmart } from '@/catalog/smart'
import { bomFor, bomText } from './bom'
import { colorName } from './wiring/pins'
import { buildNetlist } from './wiring/netlist'
import { circuitOf } from './wiring/circuit'
import type { Garden } from '@/model/garden'

/** one wire, in plain words, for the pin table */
export interface PinRow {
  board: string
  /** the board's pin name, or an em dash when neither end is the board */
  boardPin: string
  part: string
  partPin: string
  color: string
  colourName: string
}

export interface BoardWiring {
  id: string
  name: string
  /** board pin → what it drives */
  rows: PinRow[]
  /** an honest note when the board has nothing wired to it */
  note?: string
}

/** every board in the garden with the wires that touch it */
export function wiringFor(g: Garden): BoardWiring[] {
  const boards = g.items.filter((it) => !!getSmart(it.thing)?.isBoard)
  return boards.map((b) => {
    const c = circuitOf(g, b.id)
    const nl = buildNetlist(c)
    const label = (id: string) => nl.nodes.get(id)?.label ?? 'a part'
    const name = nl.nodes.get(b.id)?.label ?? b.label ?? getBoard(getSmart(b.thing)?.catalogId ?? '')?.name ?? 'Board'
    const rows: PinRow[] = []
    for (const w of c.wires) {
      const fromCtl = nl.nodes.get(w.from.node)?.kind === 'controller'
      const toCtl = nl.nodes.get(w.to.node)?.kind === 'controller'
      const ctl = fromCtl ? w.from : toCtl ? w.to : undefined
      const near = fromCtl ? w.to : toCtl ? w.from : w.from
      const far = fromCtl ? w.to : toCtl ? w.from : w.to
      rows.push({
        board: name,
        boardPin: ctl?.pin ?? '—',
        // a part-to-part wire (through a relay or fuse) has no board pin: name both ends
        part: ctl ? label(near.node) : `${label(near.node)} → ${label(far.node)}`,
        partPin: near.pin,
        color: w.color,
        colourName: colorName(w.color),
      })
    }
    return {
      id: b.id,
      name,
      rows,
      note: rows.length ? undefined : 'Nothing is wired to this board yet. Open the bench and press Auto-wire, or drag from pin to pin.',
    }
  })
}

/* ------------------------------------------------------------------ the diagram */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * A schematic (not a photo) of one board: the board as a box, its pins up the right edge, and a lead
 * to each part. Readable printed on A4 because the rows are 22 px apart and the labels are 10–12 px.
 * Leads are drawn as a cable: a dark casing with the wire's own colour on top, so a yellow or white
 * wire still shows its colour on white paper.
 */
export function boardSvg(bw: BoardWiring): string {
  // every lead leaves the board's right edge; part-to-part wires live in the pin table only
  const rows = bw.rows.filter((r) => r.boardPin !== '—')
  const rowH = 22
  const pad = 16
  const boxW = 190
  const leadEnd = boxW + 60
  const rightW = 250
  const width = pad * 2 + leadEnd + rightW
  const n = Math.max(1, rows.length)
  const boxTop = pad + 30
  const boxH = Math.max(74, n * rowH + 26)
  const height = boxTop + boxH + pad
  const out: string[] = []
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Wiring diagram for ${esc(bw.name)}">`)
  out.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`)
  out.push(`<text x="${pad}" y="${pad + 16}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="15" font-weight="700" fill="#14110f">${esc(bw.name)}</text>`)
  out.push(`<rect x="${pad}" y="${boxTop}" width="${boxW}" height="${boxH}" rx="6" fill="#f4f1e9" stroke="#14110f" stroke-width="2"/>`)
  out.push(`<text x="${pad + 10}" y="${boxTop + 18}" font-family="ui-monospace,monospace" font-size="10" fill="#5b554d">${esc(bw.name)}</text>`)
  rows.forEach((r, i) => {
    const y = boxTop + 40 + i * rowH
    const stub = 16
    // pin label inside the box, hard against its right edge
    out.push(
      `<text x="${pad + boxW - 10}" y="${y + 4}" text-anchor="end" font-family="ui-monospace,monospace" font-size="11" font-weight="700" fill="#14110f">${esc(r.boardPin)}</text>`,
    )
    out.push(`<line x1="${pad + boxW}" y1="${y}" x2="${pad + boxW + stub}" y2="${y}" stroke="#14110f" stroke-width="1.5"/>`)
    // the lead: dark casing, then the wire's own colour
    const d = `M ${pad + boxW + stub} ${y} H ${pad + leadEnd}`
    out.push(`<path d="${d}" fill="none" stroke="#14110f" stroke-width="3.6" stroke-linecap="round"/>`)
    out.push(`<path d="${d}" fill="none" stroke="${esc(r.color)}" stroke-width="2.2" stroke-linecap="round"/>`)
    out.push(`<circle cx="${pad + leadEnd}" cy="${y}" r="3.2" fill="${esc(r.color)}" stroke="#14110f" stroke-width="1"/>`)
    out.push(
      `<text x="${pad + leadEnd + 9}" y="${y - 2}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="11" font-weight="600" fill="#14110f">${esc(r.part)}</text>`,
    )
    out.push(
      `<text x="${pad + leadEnd + 9}" y="${y + 10}" font-family="ui-monospace,monospace" font-size="10" fill="#5b554d">${esc(r.partPin)} · ${esc(r.colourName.toLowerCase())} wire</text>`,
    )
  })
  if (!rows.length) {
    out.push(
      `<text x="${pad + boxW + 14}" y="${boxTop + 40}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="12" fill="#5b554d">${esc(bw.note ?? 'Nothing wired to the board.')}</text>`,
    )
  }
  out.push('</svg>')
  return out.join('\n')
}

/* ------------------------------------------------------------------ the HTML page */

export interface HtmlOptions {
  /** thumbnail data URLs by smart/thing id, from the app's thumb cache */
  images?: Record<string, string>
  /** when this page was made, for the footer */
  madeAt?: Date
}

const groupRows = (group: { rows: { key: string; name: string; model?: string; vendor?: string; spec?: string; qty: number; thumb?: string; note?: string }[] }, images: Record<string, string>) =>
  group.rows
    .map((r) => {
      const src = r.thumb ? images[r.thumb] : undefined
      const pic = src ? `<img src="${esc(src)}" alt="">` : '<span class="nopic"></span>'
      const model = [[r.vendor, r.model].filter(Boolean).join(' '), r.spec].filter(Boolean).join(' · ')
      return `<tr><td class="pic">${pic}</td><td><b>${esc(r.name)}</b>${r.note ? `<br><span class="dim">${esc(r.note)}</span>` : ''}</td><td class="dim">${esc(model)}</td><td class="qty">${r.qty}</td></tr>`
    })
    .join('\n')

/** the whole printable page, self-contained */
export function gardenHtml(g: Garden, opts: HtmlOptions = {}): string {
  const images = opts.images ?? {}
  const bom = bomFor(g)
  const boards = wiringFor(g)
  const made = (opts.madeAt ?? new Date()).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
  const shopping = bom.groups
    .map(
      (grp) => `<h2>${esc(grp.title)} <span class="dim">${grp.rows.reduce((n, r) => n + r.qty, 0)}</span></h2>
<p class="dim">${esc(grp.hint)}</p>
<table class="parts"><thead><tr><th></th><th>Part</th><th>Model</th><th class="qty">Qty</th></tr></thead><tbody>
${groupRows(grp, images)}
</tbody></table>`,
    )
    .join('\n')

  const pipeTable = bom.pipes.length
    ? `<h2>Pipe <span class="dim">${bom.pipes.length} kinds</span></h2>
<table><thead><tr><th>Pipe</th><th>Inside</th><th class="qty">Runs</th><th class="qty">Length</th></tr></thead><tbody>
${bom.pipes.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.boreMm} mm</td><td class="qty">${p.qty}</td><td class="qty">${p.lengthM >= 10 ? Math.round(p.lengthM) : p.lengthM.toFixed(1)} m</td></tr>`).join('\n')}
</tbody></table>`
    : ''

  const fittingTable = bom.fittings.length
    ? `<h2>Fittings <span class="dim">${bom.fittings.reduce((n, f) => n + f.qty, 0)}</span></h2>
<table><thead><tr><th>Fitting</th><th>What it does</th><th class="qty">Qty</th></tr></thead><tbody>
${bom.fittings.map((f) => `<tr><td>${esc(f.name)}</td><td class="dim">${esc(f.hint)}</td><td class="qty">${f.qty}</td></tr>`).join('\n')}
</tbody></table>`
    : ''

  const pinTable = boards.some((b) => b.rows.length)
    ? boards
        .filter((b) => b.rows.length)
        .map(
          (b) => `<h3>${esc(b.name)}</h3>
<table><thead><tr><th>Board pin</th><th>Part</th><th>Part pin</th><th>Wire</th></tr></thead><tbody>
${b.rows.map((r) => `<tr><td class="mono"><b>${esc(r.boardPin)}</b></td><td>${esc(r.part)}</td><td class="mono">${esc(r.partPin)}</td><td><span class="swatch" style="background:${esc(r.color)}"></span>${esc(r.colourName)}</td></tr>`).join('\n')}
</tbody></table>`,
        )
        .join('\n')
    : '<p class="dim">Nothing is wired yet. Open the bench, press Auto-wire, and print this page again.</p>'

  const diagrams = boards.length
    ? boards.map((b) => `<figure>${boardSvg(b)}<figcaption>${esc(b.name)}</figcaption></figure>`).join('\n')
    : '<p class="dim">There is no board in this garden yet.</p>'

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(g.name)} — parts, pins and wiring</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: #14110f; margin: 0 auto; max-width: 190mm; padding: 24px 16px 60px; line-height: 1.45; }
  h1 { font-size: 24px; margin: 0 0 2px; }
  h2 { font-size: 15px; text-transform: uppercase; letter-spacing: .06em; margin: 26px 0 4px; border-bottom: 2px solid #14110f; padding-bottom: 3px; }
  h3 { font-size: 13px; margin: 16px 0 4px; }
  p, td, th { font-size: 12px; }
  .dim { color: #5b554d; font-weight: 400; text-transform: none; letter-spacing: 0; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  table { width: 100%; border-collapse: collapse; margin: 4px 0 8px; }
  th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .05em; color: #5b554d; border-bottom: 1px solid #c9c4b8; padding: 3px 4px; }
  td { border-bottom: 1px solid #e4e0d6; padding: 4px; vertical-align: middle; }
  .qty { text-align: right; width: 46px; font-variant-numeric: tabular-nums; }
  .pic { width: 52px; }
  .pic img { width: 46px; height: 46px; object-fit: contain; display: block; }
  .nopic { display: block; width: 46px; height: 46px; border: 1px dashed #c9c4b8; border-radius: 6px; }
  .swatch { display: inline-block; width: 10px; height: 10px; border-radius: 2px; border: 1px solid #14110f55; margin-right: 5px; vertical-align: -1px; }
  figure { margin: 6px 0 14px; page-break-inside: avoid; }
  figure svg { max-width: 100%; height: auto; border: 1px solid #e4e0d6; border-radius: 8px; }
  figcaption { font-size: 10px; color: #5b554d; }
  footer { margin-top: 26px; border-top: 1px solid #c9c4b8; padding-top: 8px; font-size: 10px; color: #5b554d; }
  .bar { position: sticky; top: 0; display: flex; gap: 8px; align-items: center; background: #f4f1e9; border: 2px solid #14110f; border-radius: 999px; padding: 6px 8px 6px 14px; margin-bottom: 18px; }
  .bar button { font: inherit; font-size: 12px; font-weight: 700; border: 2px solid #14110f; background: #fff; border-radius: 999px; padding: 4px 12px; cursor: pointer; }
  .bar span { font-size: 12px; color: #5b554d; }
  @media print { .bar { display: none; } body { padding: 0; max-width: none; } a { color: inherit; } }
</style>
</head>
<body>
<div class="bar"><button onclick="window.print()">Print / Save as PDF</button><span>Everything below is on this page — it works offline.</span></div>
<h1>${esc(g.name)}</h1>
<p class="dim">Parts, pins and wiring · ${esc(made)} · ${bom.count} things to buy</p>
${shopping}
${pipeTable}
${fittingTable}
<h2>Pin table</h2>
${pinTable}
<h2>Wiring diagram</h2>
${diagrams}
<footer>Made with Rootwire. Model strings come from the built-in catalogue; shop names, prices and stock are not included. Always check a part's voltage and current against its datasheet before wiring it to mains.</footer>
</body>
</html>`
}

/** shopping list + pin table as plain text, for the clipboard */
export function exportText(g: Garden): string {
  const out = [bomText(g), '', 'PIN TABLE']
  const boards = wiringFor(g)
  if (!boards.some((b) => b.rows.length)) out.push('  Nothing is wired yet.')
  for (const b of boards) {
    if (!b.rows.length) continue
    out.push('', b.name)
    for (const r of b.rows) out.push(`  ${r.boardPin.padEnd(8)} → ${r.part} · ${r.partPin} (${r.colourName.toLowerCase()} wire)`)
  }
  return out.join('\n')
}

/** the file name a downloaded page gets */
export const htmlFileName = (g: Garden) => `${slug(g.name)}-parts-and-wiring.html`

export const slug = (s: string) =>
  (s || 'garden')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'garden'
