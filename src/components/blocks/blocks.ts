/**
 * Our garden blocks. Every blank is a dropdown or a number: the dropdowns list what is really in the garden.
 * Block types, field names and meanings must match `src/lib/blocks/toRules.ts` (one block = one part of a Rule).
 */
import * as Blockly from 'blockly'
import { type GardenParts, OPS, splitSensor } from '@/lib/blocks/parts'
import { DAY_CHOICES } from '@/lib/blocks/toRules'
import { B, type BlockJson, type WorkspaceJson } from '@/lib/blocks/types'

let parts: GardenParts = { sensors: [], actuators: [], nameOf: (id) => id, boards: [] }
/** values saved in a program that the garden no longer offers (a deleted pump): kept selectable so nothing silently changes */
const extras: Record<string, Set<string>> = {}

export const setGardenParts = (p: GardenParts) => {
  parts = p
}

/** call before loading a workspace: remembers every part id and odd time the program mentions */
export function registerExtras(ws: WorkspaceJson | undefined) {
  for (const k of Object.keys(extras)) delete extras[k]
  const visit = (b: BlockJson | undefined) => {
    if (!b) return
    for (const [k, v] of Object.entries(b.fields ?? {})) if (typeof v === 'string' || typeof v === 'number') (extras[k] ??= new Set()).add(String(v))
    for (const i of Object.values(b.inputs ?? {})) visit(i.block ?? i.shadow)
    visit(b.next?.block)
  }
  for (const b of ws?.blocks?.blocks ?? []) visit(b)
}

type Opt = [string, string]
const withExtras = (field: string, list: Opt[], ok: (v: string) => boolean, missing: string): Opt[] => {
  const out = [...list]
  for (const v of extras[field] ?? []) if (v && ok(v) && !out.some((o) => o[1] === v)) out.push([missing, v])
  return out.length ? out : [['(nothing yet)', '']]
}

const sensorOpts = (): Opt[] => {
  const list = parts.sensors.map((s) => [s.label, s.value] as Opt)
  return withExtras('SENSOR', list.length ? list : [['(add a sensor first)', '']], (v) => !!splitSensor(v).item, 'A sensor that was removed')
}
const targetOpts = (): Opt[] =>
  withExtras('TARGET', parts.actuators.length ? parts.actuators.map((a) => [a.label, a.item] as Opt) : [['(add a pump or light first)', '']], (v) => v.length > 2, 'A part that was removed')
const hours = (field: string): Opt[] => Array.from({ length: 24 }, (_, i) => [String(i).padStart(2, '0'), String(i)] as Opt).concat([])
const minutes = (field: string): Opt[] => {
  const base = Array.from({ length: 12 }, (_, i) => [String(i * 5).padStart(2, '0'), String(i * 5)] as Opt)
  for (const v of extras[field] ?? []) if (/^\d+$/.test(v) && !base.some((o) => o[1] === v)) base.push([v.padStart(2, '0'), v])
  return base.sort((a, b) => Number(a[1]) - Number(b[1]))
}
const unitOf = (value: unknown) => parts.sensors.find((s) => s.value === value)?.unit ?? ''

const UNITS_SHORT: Opt[] = [
  ['seconds', 's'],
  ['minutes', 'm'],
]
const UNITS_LONG: Opt[] = [
  ['seconds', 's'],
  ['minutes', 'm'],
  ['hours', 'h'],
]
const OP_OPTS: Opt[] = OPS.map((o) => [o.label, o.id])

type Self = Blockly.Block & { appendDummyInput: Blockly.Block['appendDummyInput'] }
const dd = (gen: () => Opt[], v?: (this: Blockly.FieldDropdown, x: string) => string | null | undefined) => {
  const f = new Blockly.FieldDropdown(() => gen())
  if (v) f.setValidator(v as never)
  return f
}
const num = (v = 0) => new Blockly.FieldNumber(v, -1000000, 1000000, undefined)

function sensorRow(self: Self, lead: string) {
  const unit = new Blockly.FieldLabel(unitOf(parts.sensors[0]?.value))
  const sensor = dd(sensorOpts, function (this: Blockly.FieldDropdown, x: string) {
    unit.setValue(unitOf(x))
    return x
  })
  self
    .appendDummyInput()
    .appendField(lead)
    .appendField(sensor, 'SENSOR')
    .appendField('is')
    .appendField(new Blockly.FieldDropdown(OP_OPTS), 'OP')
    .appendField(num(30), 'VALUE')
    .appendField(unit, 'UNIT_LBL')
}
function timeRow(self: Self, lead: string, mid: string, a = ['FH', 'FM'], b = ['TH', 'TM']) {
  self
    .appendDummyInput()
    .appendField(lead)
    .appendField(dd(() => hours(a[0] as string)), a[0])
    .appendField(':')
    .appendField(dd(() => minutes(a[1] as string)), a[1])
    .appendField(mid)
    .appendField(dd(() => hours(b[0] as string)), b[0])
    .appendField(':')
    .appendField(dd(() => minutes(b[1] as string)), b[1])
}

const hat = (self: Self, style: string, tip: string) => {
  self.setStyle(style)
  self.setNextStatement(true, 'rw')
  self.setTooltip(tip)
}
const step = (self: Self, style: string, tip: string) => {
  self.setStyle(style)
  self.setPreviousStatement(true, 'rw')
  self.setNextStatement(true, 'rw')
  self.setTooltip(tip)
}
const define = (type: string, init: (this: Self) => void) => {
  Blockly.Blocks[type] = { init }
}

let done = false
export function defineGardenBlocks() {
  if (done) return
  done = true

  // ---------------------------------------------------------------- When
  define(B.whenSensor, function () {
    sensorRow(this, 'When')
    hat(this, 'when_blocks', 'Starts whenever this sensor reading is true. Snap Check and Do blocks underneath.')
  })
  define(B.whenStart, function () {
    this.appendDummyInput().appendField('When the garden starts')
    hat(this, 'when_blocks', 'Happens once, when the garden starts running.')
  })
  define(B.whenAlways, function () {
    this.appendDummyInput().appendField('All the time')
    hat(this, 'when_blocks', 'Always true. Useful with "Keep on" and a check.')
  })
  define(B.whenTime, function () {
    this.appendDummyInput()
      .appendField('Every')
      .appendField(new Blockly.FieldDropdown(DAY_CHOICES.map((d) => [d.label, d.id] as Opt)), 'DAYS')
      .appendField('at')
      .appendField(dd(() => hours('H')), 'H')
      .appendField(':')
      .appendField(dd(() => minutes('M')), 'M')
    hat(this, 'time_blocks', 'Happens once at this time of day.')
  })
  define(B.whenEvery, function () {
    this.appendDummyInput().appendField('Every').appendField(new Blockly.FieldNumber(10, 1, 100000, 1), 'N').appendField(new Blockly.FieldDropdown(UNITS_LONG), 'UNIT')
    hat(this, 'time_blocks', 'Happens again and again, this often.')
  })
  define(B.whenWindow, function () {
    timeRow(this, 'Between', 'and', ['FH', 'FM'], ['TH', 'TM'])
    hat(this, 'time_blocks', 'True from the first time to the second time, every day. Great for lights.')
  })

  // ---------------------------------------------------------------- Check
  define(B.andSensor, function () {
    sensorRow(this, 'and')
    step(this, 'check_blocks', 'Only go on if this sensor reading is true too.')
  })
  define(B.andTime, function () {
    timeRow(this, 'and time is between', 'and')
    step(this, 'check_blocks', 'Only go on if the time of day is in this range.')
  })
  define(B.andIf, function () {
    this.appendValueInput('COND').setCheck('Boolean').appendField('and only if')
    step(this, 'check_blocks', 'Plug a check into the slot (a sensor check, a time check, "not" or "any of").')
  })
  define(B.condSensor, function () {
    sensorRow(this, '')
    this.setStyle('check_blocks')
    this.setOutput(true, 'Boolean')
    this.setTooltip('A sensor check you can plug into "and only if", "not" or "any of".')
  })
  define(B.condTime, function () {
    timeRow(this, 'time is between', 'and')
    this.setStyle('check_blocks')
    this.setOutput(true, 'Boolean')
    this.setTooltip('A time check you can plug into "and only if", "not" or "any of".')
  })
  define(B.not, function () {
    this.appendValueInput('A').setCheck('Boolean').appendField('not')
    this.setStyle('check_blocks')
    this.setOutput(true, 'Boolean')
    this.setTooltip('True when the check inside is NOT true.')
  })
  define(B.any, function () {
    this.appendValueInput('A').setCheck('Boolean').appendField('any of')
    this.appendValueInput('B').setCheck('Boolean').appendField('or')
    this.appendValueInput('C').setCheck('Boolean').appendField('or')
    this.setInputsInline(false)
    this.setStyle('check_blocks')
    this.setOutput(true, 'Boolean')
    this.setTooltip('True when at least one of the checks is true. Leave a slot empty to skip it.')
  })

  // ---------------------------------------------------------------- Do
  define(B.run, function () {
    this.appendDummyInput()
      .appendField('Run')
      .appendField(dd(targetOpts), 'TARGET')
      .appendField('for')
      .appendField(new Blockly.FieldNumber(10, 1, 100000, 1), 'N')
      .appendField(new Blockly.FieldDropdown(UNITS_SHORT), 'UNIT')
    step(this, 'do_blocks', 'Switches the part on for this long, then off again. Pumps are always cut off after 30 minutes.')
  })
  define(B.turn, function () {
    this.appendDummyInput()
      .appendField('Turn')
      .appendField(dd(targetOpts), 'TARGET')
      .appendField(
        new Blockly.FieldDropdown([
          ['on', 'on'],
          ['off', 'off'],
        ]),
        'STATE',
      )
    step(this, 'do_blocks', 'Switches the part on or off and leaves it that way until another block changes it.')
  })
  define(B.hold, function () {
    this.appendDummyInput().appendField('Keep').appendField(dd(targetOpts), 'TARGET').appendField('on while this is true')
    step(this, 'do_blocks', 'On while the When (and every Check) is true, off again after.')
  })
  define(B.notify, function () {
    this.appendDummyInput()
      .appendField(
        new Blockly.FieldDropdown([
          ['Tell me', 'info'],
          ['Good news', 'good'],
          ['Warn me', 'warn'],
          ['Alert me', 'bad'],
        ]),
        'TONE',
      )
      .appendField(':')
      .appendField(new Blockly.FieldTextInput('Check the garden'), 'TEXT')
    step(this, 'do_blocks', 'Puts a message in the garden log.')
  })
  define(B.cooldown, function () {
    this.appendDummyInput().appendField('then wait').appendField(new Blockly.FieldNumber(10, 0, 100000, 1), 'N').appendField(new Blockly.FieldDropdown(UNITS_LONG), 'UNIT').appendField('before this can happen again')
    step(this, 'do_blocks', 'A rest between runs, so a pump does not run non-stop.')
  })
}
