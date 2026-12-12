/** The Blockly toolbox (side tabs), built from the garden so every block starts with real parts filled in. */
import type { GardenParts } from '@/lib/blocks/parts'
import { B } from '@/lib/blocks/types'

export type ToolboxMode = 'simple' | 'all'

interface Cat {
  id: string
  name: string
  style: string
  chip: string
  contents: unknown[]
}

const blk = (type: string, fields?: Record<string, unknown>, inputs?: Record<string, unknown>) => ({ kind: 'block', type, ...(fields ? { fields } : {}), ...(inputs ? { inputs } : {}) })
const label = (text: string) => ({ kind: 'label', text })

export function buildToolbox(p: GardenParts, mode: ToolboxMode) {
  const soil = p.sensors.find((s) => s.channel === 'moisture') ?? p.sensors[0]
  const other = p.sensors.find((s) => s.channel === 'temperature') ?? p.sensors[1] ?? p.sensors[0]
  const water = p.actuators.find((a) => a.kind === 'pump' || a.kind === 'valve') ?? p.actuators[0]
  const any = p.actuators[0]
  const light = p.actuators.find((a) => a.kind === 'light') ?? any
  const sensorFields = (s: typeof soil, op = '<') => (s ? { SENSOR: s.value, OP: op, VALUE: s.start } : { OP: op })
  const advanced = label('Advanced: needs real code mode. These blocks are saved but do not run in the simulator.')

  const when: unknown[] = [blk(B.whenSensor, sensorFields(soil)), blk(B.whenStart)]
  const check: unknown[] = [blk(B.andSensor, sensorFields(other, '>')), blk(B.andTime, { FH: '6', FM: '0', TH: '22', TM: '0' })]
  const doIt: unknown[] = [
    blk(B.run, { TARGET: water?.item ?? '', N: 10, UNIT: 's' }),
    blk(B.turn, { TARGET: (light ?? any)?.item ?? '', STATE: 'on' }),
    blk(B.hold, { TARGET: (light ?? any)?.item ?? '' }),
    blk(B.notify, { TONE: 'info', TEXT: 'Check the garden' }),
    blk(B.cooldown, { N: 10, UNIT: 'm' }),
  ]
  const time: unknown[] = [blk(B.whenTime, { DAYS: 'all', H: '7', M: '0' }), blk(B.whenEvery, { N: 10, UNIT: 'm' }), blk(B.whenWindow, { FH: '6', FM: '0', TH: '22', TM: '0' })]

  const cats: Cat[] = [
    { id: 'when', name: 'When', style: 'when_category', chip: 'when', contents: when },
    { id: 'check', name: 'Check', style: 'check_category', chip: 'check', contents: check },
    { id: 'do', name: 'Do', style: 'do_category', chip: 'do', contents: doIt },
    { id: 'time', name: 'Time', style: 'time_category', chip: 'time', contents: time },
  ]
  if (mode === 'all') {
    when.push(blk(B.whenAlways))
    check.push(
      blk(B.andIf, undefined, { COND: { block: { type: B.condSensor, fields: sensorFields(other, '>') } } }),
      label('Plug into "and only if"'),
      blk(B.condSensor, sensorFields(other, '>')),
      blk(B.condTime, { FH: '6', FM: '0', TH: '22', TM: '0' }),
      blk(B.not),
      blk(B.any),
    )
    cats.push(
      {
        id: 'logic',
        name: 'Logic',
        style: 'logic_category',
        chip: 'logic',
        contents: [advanced, blk('controls_if'), blk('logic_compare'), blk('logic_operation'), blk('logic_negate'), blk('logic_boolean')],
      },
      {
        id: 'numbers',
        name: 'Numbers',
        style: 'math_category',
        chip: 'numbers',
        contents: [advanced, blk('math_number'), blk('math_arithmetic'), blk('math_round'), blk('math_random_int', undefined, { FROM: { shadow: { type: 'math_number', fields: { NUM: 1 } } }, TO: { shadow: { type: 'math_number', fields: { NUM: 100 } } } })],
      },
      { id: 'memory', name: 'Memory', style: 'variable_category', chip: 'memory', contents: [] },
    )
  }
  return {
    kind: 'categoryToolbox',
    contents: cats.map((c) =>
      c.id === 'memory'
        ? { kind: 'category', name: c.name, categorystyle: c.style, custom: 'VARIABLE', cssConfig: cssFor(c) }
        : { kind: 'category', name: c.name, categorystyle: c.style, contents: c.contents, cssConfig: cssFor(c) },
    ),
  }
}

/** Blockly lets a category carry CSS class names: that is how the tabs get their icon chips */
function cssFor(c: Cat) {
  return { container: 'blocklyToolboxCategory', row: 'rw-row', icon: `rw-icon rw-icon-${c.chip} rw-chip-${c.chip}`, label: 'rw-label' }
}
