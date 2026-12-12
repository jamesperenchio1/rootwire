import { z } from 'zod'

// ---------- Boards ----------

export const PinCap = z.enum([
  'digital',
  'analog',
  'pwm',
  'dac',
  'touch',
  'i2c-sda',
  'i2c-scl',
  'spi',
  'uart',
  /** input only: cannot drive outputs */
  'input-only',
  /** sampled at boot; external pulls can stop the board from booting */
  'strapping',
  /** ESP32 ADC2: unusable while Wi-Fi is active */
  'adc2',
  /** connected to flash/PSRAM: never use */
  'reserved',
  /** USB data lines */
  'usb',
])

export const BoardPin = z.object({
  name: z.string(),
  kind: z.enum(['gpio', 'power', 'ground', 'reset', 'nc', 'ref']),
  gpio: z.number().int().optional(),
  caps: z.array(PinCap).default([]),
  /** power pins: the voltage they supply */
  supplyV: z.number().optional(),
  /** power pins: max current they can source (mA) */
  maxMa: z.number().optional(),
  /** header placement for the breadboard art */
  side: z.enum(['left', 'right', 'top', 'bottom']),
  index: z.number().int().min(0),
  note: z.string().optional(),
})

export const Board = z.object({
  id: z.string(),
  name: z.string(),
  maker: z.string(),
  /** manufacturer SKU / exact model */
  model: z.string(),
  mcu: z.string(),
  runtime: z.enum(['arduino', 'micropython', 'linux-python']),
  platformio: z.object({ platform: z.string(), board: z.string(), framework: z.string() }).optional(),
  logicV: z.union([z.literal(3.3), z.literal(5)]),
  /** max per-GPIO current (mA) */
  gpioMaxMa: z.number(),
  adcBits: z.number().int().optional(),
  wifi: z.boolean(),
  bluetooth: z.boolean(),
  ethernet: z.boolean().default(false),
  i2c: z.object({ sda: z.string(), scl: z.string() }),
  pins: z.array(BoardPin),
  quirks: z.array(z.string()).default([]),
  codegen: z.boolean().default(true),
  industrial: z.boolean().default(false),
  datasheet: z.url().optional(),
  art: z.object({
    w: z.number(),
    h: z.number(),
    pcb: z.string(),
    accent: z.string().default('#E6E1D3'),
  }),
})

// ---------- Parts ----------

export const PinRole = z.enum([
  'vcc',
  'gnd',
  'signal-out',
  'signal-in',
  'i2c-sda',
  'i2c-scl',
  'onewire',
  'uart-tx',
  'uart-rx',
  'load+',
  'load-',
  'contact-com',
  'contact-no',
  'contact-nc',
  'supply+',
  'supply-',
  'ac-l',
  'ac-n',
  'ac-pe',
  'ac-in-l',
  'ac-in-n',
  'ac-out-l',
  'ac-out-n',
  'passive',
  'gate',
  'drain',
  'source',
  'anode',
  'cathode',
])

export const PartPin = z.object({
  name: z.string(),
  role: PinRole,
  /** supply pins: acceptable range */
  minV: z.number().optional(),
  maxV: z.number().optional(),
  /** a mains-side terminal */
  mains: z.boolean().default(false),
  /** wired by the installer outside the design (e.g. plug); exempt from floating checks */
  external: z.boolean().default(false),
})

export const Channel = z.object({
  name: z.string(),
  direction: z.enum(['in', 'out']),
  kind: z.enum(['analog', 'digital', 'pwm', 'i2c', 'onewire', 'uart']),
  unit: z.string(),
  min: z.number(),
  max: z.number(),
  /** pin that carries the signal (analog/digital/pwm channels) */
  pin: z.string().optional(),
})

export const PartCategory = z.enum([
  'sensor',
  'actuator',
  'driver',
  'power',
  'passive',
  'display',
  'comms',
  'protection',
  'camera',
  'structure',
])

export const Part = z.object({
  id: z.string(),
  name: z.string(),
  maker: z.string(),
  model: z.string(),
  /** commodity part without one canonical maker; named by spec */
  generic: z.boolean().default(false),
  category: PartCategory,
  pins: z.array(PartPin),
  channels: z.array(Channel).default([]),
  /** logic/supply voltage range for the low-voltage side */
  supply: z.object({ minV: z.number(), maxV: z.number(), typMa: z.number() }).optional(),
  /** load side for actuators (what it consumes) */
  load: z
    .object({
      volts: z.number(),
      amps: z.number(),
      ac: z.boolean().default(false),
      inductive: z.boolean().default(false),
    })
    .optional(),
  /** switching capability for drivers */
  switching: z
    .object({
      maxV: z.number(),
      maxA: z.number(),
      ac: z.boolean(),
      dc: z.boolean(),
      /** minimum control voltage to switch reliably */
      minControlV: z.number().optional(),
      activeLow: z.boolean().default(false),
    })
    .optional(),
  /** power supplies */
  output: z.object({ volts: z.number(), amps: z.number(), mainsInput: z.boolean() }).optional(),
  i2cAddresses: z.array(z.number().int()).default([]),
  needs: z
    .array(
      z.object({
        kind: z.enum(['pullup', 'flyback', 'gate-pulldown', 'fuse', 'rcd', 'enclosure', 'level-shift']),
        pin: z.string().optional(),
        note: z.string(),
      }),
    )
    .default([]),
  libraries: z
    .object({
      arduino: z.string().optional(),
      micropython: z.string().optional(),
      python: z.string().optional(),
    })
    .default({}),
  /** simulation constants (flow L/min, PPFD, watts, response curves…) */
  physics: z.record(z.string(), z.number()).default({}),
  quirks: z.array(z.string()).default([]),
  datasheet: z.url().optional(),
  art: z.object({
    style: z.enum([
      'module',
      'probe',
      'psu',
      'pump',
      'light',
      'valve',
      'fan',
      'passive',
      'relay',
      'ssr',
      'switch',
      'display',
      'camera',
      'mains',
      'heater',
    ]),
    w: z.number(),
    h: z.number(),
    color: z.string(),
    label: z.string().optional(),
  }),
})

// ---------- Plants ----------

export const Range = z.tuple([z.number(), z.number()])

export const Stage = z.object({
  name: z.enum(['germination', 'seedling', 'vegetative', 'flowering', 'fruiting', 'maturation', 'dormant']),
  days: z.number().positive(),
  dli: Range.optional(),
  ec: Range.optional(),
  photoperiodH: z.number().optional(),
  kc: z.number().optional(),
})

export const PlantCategory = z.enum([
  'leafy',
  'herb',
  'fruiting-veg',
  'root',
  'brassica',
  'legume',
  'allium',
  'cucurbit',
  'berry',
  'tree-fruit',
  'tree',
  'vine-fruit',
  'grain',
  'flower',
  'houseplant',
  'microgreen',
  'fungus',
  'tropical',
])

export const Plant = z.object({
  id: z.string(),
  common: z.string(),
  scientific: z.string(),
  category: PlantCategory,
  /** subject to legal restrictions somewhere; UI shows a neutral notice */
  regulated: z.boolean().default(false),
  lifecycle: z.enum(['annual', 'biennial', 'perennial']),
  baseTempC: z.number(),
  tempDayC: Range,
  tempNightC: Range,
  frostKillC: z.number(),
  rhPct: Range,
  ph: Range,
  ec: Range,
  dli: Range,
  photoperiod: z.enum(['day-neutral', 'long-day', 'short-day']),
  kc: z.object({ ini: z.number(), mid: z.number(), end: z.number() }),
  stages: z.array(Stage).min(1),
  spacingCm: z.number().positive(),
  heightCm: z.number().positive(),
  rootDepthCm: z.number().positive(),
  /** typical fresh yield per plant per cycle (g) */
  yieldG: z.number().nonnegative(),
  /** light-use efficiency for the crop model: g dry matter per mol photons */
  lue: z.number().positive(),
  harvestIndex: z.number().min(0).max(1),
  methods: z.array(z.string()).min(1),
  companions: z.array(z.string()).default([]),
  antagonists: z.array(z.string()).default([]),
  color: z.string(),
  glyph: z.string(),
  sources: z.array(z.string()).min(1),
  /** true where values are informed estimates rather than directly cited */
  estimate: z.boolean().default(false),
})

// ---------- Methods & media ----------

export const Method = z.object({
  id: z.string(),
  name: z.string(),
  family: z.enum(['soil', 'hydroponic', 'aquaponic', 'aeroponic', 'substrate']),
  summary: z.string(),
  needsReservoir: z.boolean(),
  recirculating: z.boolean(),
  needsPump: z.boolean(),
  needsAir: z.boolean(),
  needsPower: z.boolean(),
  defaultMedium: z.string(),
  difficulty: z.number().int().min(1).max(5),
  scale: z.array(z.enum(['home', 'hobby', 'commercial', 'industrial'])),
  /** litres of solution per plant site (water culture) */
  solutionLPerPlant: z.number().optional(),
  /** sensible pump schedule defaults */
  pump: z
    .object({ mode: z.enum(['continuous', 'interval', 'on-demand']), onMin: z.number(), offMin: z.number() })
    .optional(),
  color: z.string(),
  glyph: z.string(),
})

export const Medium = z.object({
  id: z.string(),
  name: z.string(),
  /** volumetric water content at field capacity (%) */
  fieldCapacityPct: z.number(),
  /** volumetric water content at permanent wilting point (%) */
  wiltingPct: z.number(),
  /** air-filled porosity after drainage (%) */
  airPct: z.number(),
  ph: Range,
  /** relative nutrient-holding (cation exchange) 0..1 */
  cec: z.number().min(0).max(1),
  reusable: z.boolean(),
  color: z.string(),
})

export const Source = z.object({ key: z.string(), title: z.string(), url: z.url().optional() })

export type Board = z.infer<typeof Board>
export type BoardPin = z.infer<typeof BoardPin>
export type PinCap = z.infer<typeof PinCap>
export type Part = z.infer<typeof Part>
export type PartPin = z.infer<typeof PartPin>
export type PinRole = z.infer<typeof PinRole>
export type Channel = z.infer<typeof Channel>
export type Plant = z.infer<typeof Plant>
export type Stage = z.infer<typeof Stage>
export type Method = z.infer<typeof Method>
export type Medium = z.infer<typeof Medium>
export type Source = z.infer<typeof Source>
export type BoardInput = z.input<typeof Board>
export type PartInput = z.input<typeof Part>
export type PlantInput = z.input<typeof Plant>
