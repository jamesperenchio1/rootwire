import * as Blockly from 'blockly'
import { TAB_ICONS } from './icons'

/** the category colours: friendly, bright, and dark text reads on every one */
export const COLOURS = {
  when: '#5FD38D',
  check: '#FFD25A',
  do: '#6CB8FF',
  time: '#FFA45B',
  logic: '#C3B5F7',
  numbers: '#F7A8C0',
  memory: '#B8C2CC',
} as const

const INK = '#14110F'
const shade = (hex: string, f: number) => {
  const n = Number.parseInt(hex.slice(1), 16)
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)))
  return `#${[c(n >> 16), c((n >> 8) & 255), c(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}
const style = (hex: string) => ({ colourPrimary: hex, colourSecondary: shade(hex, 1.08), colourTertiary: INK })

export const rootwireTheme = Blockly.Theme.defineTheme('rootwire', {
  name: 'rootwire',
  base: Blockly.Themes.Classic,
  blockStyles: {
    when_blocks: style(COLOURS.when),
    check_blocks: style(COLOURS.check),
    do_blocks: style(COLOURS.do),
    time_blocks: style(COLOURS.time),
    logic_blocks: style(COLOURS.logic),
    loop_blocks: style(COLOURS.logic),
    math_blocks: style(COLOURS.numbers),
    variable_blocks: style(COLOURS.memory),
    variable_dynamic_blocks: style(COLOURS.memory),
    text_blocks: style(COLOURS.numbers),
    list_blocks: style(COLOURS.memory),
    procedure_blocks: style(COLOURS.memory),
  },
  categoryStyles: {
    when_category: { colour: COLOURS.when },
    check_category: { colour: COLOURS.check },
    do_category: { colour: COLOURS.do },
    time_category: { colour: COLOURS.time },
    logic_category: { colour: COLOURS.logic },
    math_category: { colour: COLOURS.numbers },
    variable_category: { colour: COLOURS.memory },
  },
  componentStyles: {
    workspaceBackgroundColour: '#FBF7EE',
    toolboxBackgroundColour: '#F3ECDB',
    toolboxForegroundColour: INK,
    flyoutBackgroundColour: '#FFFDF7',
    flyoutForegroundColour: INK,
    flyoutOpacity: 1,
    scrollbarColour: '#14110F',
    scrollbarOpacity: 0.25,
    insertionMarkerColour: '#14110F',
    insertionMarkerOpacity: 0.25,
    markerColour: '#1A8CFF',
    cursorColour: '#1A8CFF',
  },
  fontStyle: { family: '"Bricolage Grotesque Variable", ui-sans-serif, system-ui, sans-serif', weight: '700', size: 13 },
  startHats: true,
})

const svgUrl = (paths: string[]) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256' fill='#14110F'>${paths.map((d) => `<path d='${d}'/>`).join('')}</svg>`)}")`

/** CSS for the editor (injected once): chunky blocks with 2px ink edges, side tabs with icons */
export function editorCss(): string {
  const icons = Object.entries(TAB_ICONS)
    .map(([k, p]) => `.rw-blockly .rw-icon-${k}{background-image:${svgUrl(p)}}`)
    .join('\n')
  const chips = Object.entries(COLOURS)
    .map(([k, c]) => `.rw-blockly .rw-chip-${k}{background-color:${c}}`)
    .join('\n')
  return `
.rw-blockly .blocklyPath{stroke-width:2px}
.rw-blockly .blocklyText,.rw-blockly .blocklyNonEditableText>text,.rw-blockly .blocklyEditableText>text{fill:${INK}}
.rw-blockly .blocklyFlyoutLabelText{fill:${INK}}
.rw-blockly .blocklyDropdownText,.rw-blockly .blocklyHtmlInput{font-family:inherit;font-weight:700}
.rw-blockly .blocklyMainBackground{stroke:none}
.rw-blockly .blocklyToolbox{padding:6px 4px;border-right:2px solid ${INK}}
.rw-blockly .blocklyToolboxCategory{margin:3px 2px}
.rw-blockly .rw-row{display:flex;flex-direction:column;align-items:center;gap:2px;padding:7px 2px 5px;min-width:68px;border-radius:16px;border:2px solid transparent;cursor:pointer}
.rw-blockly .rw-row.blocklyToolboxCategorySelected,.rw-blockly .blocklyToolboxSelected .rw-row,.rw-blockly .rw-row[aria-selected=true]{border-color:${INK};background:#fff;box-shadow:0 2px 0 ${INK}}
.rw-blockly .blocklyToolboxCategory{height:auto!important;padding:0!important}
.rw-blockly .blocklyToolboxCategoryContainer,.rw-blockly .blocklyToolboxContents{gap:2px}
.rw-blockly .rw-icon{width:40px;height:40px;box-sizing:border-box;border-radius:14px;border:2px solid ${INK};background-size:24px;background-repeat:no-repeat;background-position:center}
.rw-blockly .rw-label{position:static!important;margin:0!important;display:block;font:800 11px/1.1 "Bricolage Grotesque Variable",ui-sans-serif,system-ui,sans-serif;color:${INK};text-align:center;white-space:nowrap}
.rw-blockly .blocklyToolboxCategoryLabel{color:${INK}}
.rw-blockly .blocklyFlyout{border-right:2px solid ${INK}}
.rw-blockly .blocklyTrash{opacity:.9}
${icons}
${chips}
@media (max-width:767px){.rw-blockly .rw-row{min-width:56px;padding:6px 1px 4px}.rw-blockly .rw-icon{width:36px;height:36px}.rw-blockly .rw-label{font-size:10px}}
`
}
