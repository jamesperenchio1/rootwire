/**
 * Smart parts: the electronics catalog (parts.ts / boards.ts) turned into things you can place
 * in the garden. Each one knows where it belongs (`mount`), how big it is, and what it looks like.
 * Item.thing for a placed smart part is `SmartPart.id`; `catalogId` is the parts/boards id.
 */
import type { PumpSpec } from './ports'
import type { Port } from './ports'
import { setSmartWaterLookup } from './ports'

export type SmartGroup = 'boards' | 'sensors' | 'water' | 'lights' | 'air' | 'power'

/** things a smart part can live in or next to (ids from the things catalog) */
export const TANKS = ['tank', 'rain-barrel']
export const RESERVOIRS = ['tank', 'rain-barrel', 'dwc-bucket', 'tower']
export const isReservoir = (it: { thing: string } | undefined) => !!it && RESERVOIRS.includes(it.thing)
/** beds, pots and rows: where soil is */
export const SOIL = ['bato-bucket', 'pot-s', 'pot-m', 'pot-l', 'grow-bag', 'planter', 'raised-bed', 'raised-bed-xl', 'row']
export const LIGHTABLE = [...SOIL, 'tent', 'nft-channel', 'dwc-bucket']
export const BOXES = ['enclosure']

export type MountRule =
  /** inside a tank/bucket, standing on the bottom */
  | { kind: 'in-tank'; hosts: string[]; none: string }
  /** in the water, hanging or standing in the solution */
  | { kind: 'in-solution'; hosts: string[]; none: string }
  /** on the inside wall of a tank, at the low-water mark */
  | { kind: 'tank-wall'; hosts: string[]; none: string }
  /** on the tank lid, centred, pointing down */
  | { kind: 'tank-lid'; hosts: string[]; none: string }
  /** on the ground beside a host, within `gap` metres */
  | { kind: 'beside'; hosts: string[]; gap: number; none: string }
  /** pushed into the soil at root depth, between plants */
  | { kind: 'in-soil'; none: string }
  /** above plants, plant height plus a gap */
  | { kind: 'over-plants'; hosts: string[]; gap: number; none: string; /** hang in the corners, high up, not over the middle */ corners?: boolean }
  /** on a stake at canopy height, in or beside a bed */
  | { kind: 'canopy'; none: string }
  /** open ground, not under a greenhouse or tent */
  | { kind: 'open-ground'; none: string }
  /** on open ground anywhere free (boxes) */
  | { kind: 'ground'; none: string }
  /** inside an enclosure; a box is added beside the nearest tank or bed when there is none */
  | { kind: 'dry-box'; none: string }

export interface SmartPart {
  id: string
  /** id in parts.ts or boards.ts */
  catalogId: string
  name: string
  group: SmartGroup
  /** metres; w along x, d along z, h up (when standing as mounted) */
  size: { w: number; d: number; h: number }
  mount: MountRule
  /** water ports (local metres from the part's bottom centre) */
  ports?: Port[]
  pump?: PumpSpec
  /** what it is, one plain sentence */
  does: string
  /** what it measures or does, short */
  measures: string
  hint: string
  /** colour of its picture placeholder */
  color: string
  isBoard?: boolean
  /** a tiny helper (resistor, diode, fuse) the auto-wirer adds; never shown in the parts list */
  helper?: boolean
  /** a controller or driver that sensors/actuators connect to */
  role?: 'controller' | 'driver' | 'power' | 'sensor' | 'actuator' | 'box'
  /** a dosing pump: what it pours into the tank beside it, and how fast */
  dose?: { kind: 'ph-down' | 'ph-up' | 'nutrient'; mlPerS: number }
}

const T = (n: string) => `${n}. Add a water tank first.`

export const smartParts: SmartPart[] = [
  // ---------------- boards ----------------
  {
    id: 'board-uno', catalogId: 'arduino-uno-r3', name: 'Arduino Uno R3', group: 'boards', size: { w: 0.0686, d: 0.0534, h: 0.016 },
    mount: { kind: 'dry-box', none: 'Boards stay dry in a box.' }, isBoard: true, role: 'controller', color: '#00878F',
    does: 'A simple, sturdy brain board that reads sensors and switches pumps and lights.', measures: 'Runs your program · 5 V pins', hint: 'Classic brain',
  },
  {
    id: 'board-esp32', catalogId: 'esp32-devkitc-32e', name: 'ESP32 DevKitC', group: 'boards', size: { w: 0.0555, d: 0.0285, h: 0.014 },
    mount: { kind: 'dry-box', none: 'Boards stay dry in a box.' }, isBoard: true, role: 'controller', color: '#1B1B1B',
    does: 'A small Wi-Fi brain board. Good for most garden projects.', measures: 'Runs your program · Wi-Fi', hint: 'Wi-Fi brain',
  },
  {
    id: 'board-pico', catalogId: 'rpi-pico-2-w', name: 'Raspberry Pi Pico 2 W', group: 'boards', size: { w: 0.051, d: 0.021, h: 0.01 },
    mount: { kind: 'dry-box', none: 'Boards stay dry in a box.' }, isBoard: true, role: 'controller', color: '#2E7D32',
    does: 'A tiny, cheap Wi-Fi brain board that runs MicroPython.', measures: 'Runs your program · Wi-Fi', hint: 'Tiny & cheap',
  },
  {
    id: 'board-pi5', catalogId: 'rpi-5', name: 'Raspberry Pi 5', group: 'boards', size: { w: 0.085, d: 0.056, h: 0.02 },
    mount: { kind: 'dry-box', none: 'Boards stay dry in a box.' }, isBoard: true, role: 'controller', color: '#2E7D32',
    does: 'A full small computer. It can run the whole garden hub and cameras.', measures: 'Runs Linux · Wi-Fi · Ethernet', hint: 'Mini computer',
  },
  {
    id: 'board-pi4', catalogId: 'rpi-4b', name: 'Raspberry Pi 4', group: 'boards', size: { w: 0.085, d: 0.056, h: 0.02 },
    mount: { kind: 'dry-box', none: 'Boards stay dry in a box.' }, isBoard: true, role: 'controller', color: '#2E7D32',
    does: 'A small computer for bigger projects and cameras.', measures: 'Runs Linux · Wi-Fi · Ethernet', hint: 'Mini computer',
  },

  // ---------------- sensors ----------------
  {
    id: 'sensor-soil', catalogId: 'dfrobot-sen0193', name: 'Soil moisture sensor', group: 'sensors', size: { w: 0.023, d: 0.004, h: 0.098 },
    mount: { kind: 'in-soil', none: 'Soil sensors go in soil. Add a bed or pot first.' }, role: 'sensor', color: '#1B1B1B',
    does: 'Pushed into the soil, it tells you how wet the roots are.', measures: 'Soil wetness, 0 to 100 %', hint: 'Goes in soil',
  },
  {
    id: 'sensor-dht22', catalogId: 'dht22', name: 'Air temp & humidity (DHT22)', group: 'sensors', size: { w: 0.027, d: 0.02, h: 0.05 },
    mount: { kind: 'canopy', none: 'This goes at plant height. Add a bed or pot first.' }, role: 'sensor', color: '#EEEEEE',
    does: 'Checks how warm and humid the air is around your plants.', measures: 'Air temperature and humidity', hint: 'At plant height',
  },
  {
    id: 'sensor-sht45', catalogId: 'sensirion-sht45', name: 'Air temp & humidity (SHT45)', group: 'sensors', size: { w: 0.02, d: 0.015, h: 0.05 },
    mount: { kind: 'canopy', none: 'This goes at plant height. Add a bed or pot first.' }, role: 'sensor', color: '#2E7D32',
    does: 'A more accurate air temperature and humidity sensor.', measures: 'Air temperature and humidity', hint: 'More accurate',
  },
  {
    id: 'sensor-light', catalogId: 'rohm-bh1750', name: 'Light sensor (BH1750)', group: 'sensors', size: { w: 0.019, d: 0.014, h: 0.05 },
    mount: { kind: 'canopy', none: 'This goes at plant height. Add a bed or pot first.' }, role: 'sensor', color: '#3F51B5',
    does: 'Measures how bright it is where your plants are.', measures: 'Brightness in lux', hint: 'At plant height',
  },
  {
    id: 'sensor-float', catalogId: 'float-switch-vertical', name: 'Water float switch', group: 'sensors', size: { w: 0.02, d: 0.02, h: 0.06 },
    mount: { kind: 'tank-wall', hosts: RESERVOIRS, none: T('A float switch goes on a tank wall') }, role: 'sensor', color: '#ECEFF1',
    does: 'A little float that clicks when the water drops below the low mark.', measures: 'Tank low: yes or no', hint: 'On the tank wall',
  },
  {
    id: 'sensor-level', catalogId: 'jsn-sr04t', name: 'Tank level sensor (ultrasonic)', group: 'sensors', size: { w: 0.041, d: 0.041, h: 0.03 },
    mount: { kind: 'tank-lid', hosts: TANKS, none: T('A level sensor goes on a tank lid') }, role: 'sensor', color: '#1B5E20',
    does: 'Listens for the echo off the water to tell how full the tank is.', measures: 'Water level, in cm', hint: 'On the lid',
  },
  {
    id: 'sensor-ph', catalogId: 'dfrobot-sen0161-v2', name: 'pH probe', group: 'sensors', size: { w: 0.02, d: 0.02, h: 0.2 },
    mount: { kind: 'in-solution', hosts: RESERVOIRS, none: T('A pH probe goes in the nutrient water') }, role: 'sensor', color: '#1565C0',
    does: 'Dipped in the water, it tells you if it is too sour or too soapy for the plants.', measures: 'pH, 0 to 14', hint: 'In the water',
  },
  {
    id: 'sensor-ec', catalogId: 'dfrobot-sen0244', name: 'EC / TDS probe', group: 'sensors', size: { w: 0.02, d: 0.02, h: 0.15 },
    mount: { kind: 'in-solution', hosts: RESERVOIRS, none: T('An EC probe goes in the nutrient water') }, role: 'sensor', color: '#E65100',
    does: 'Dipped in the water, it tells you how strong the plant food is.', measures: 'Nutrient strength (EC / TDS)', hint: 'In the water',
  },
  {
    id: 'sensor-watertemp', catalogId: 'ds18b20-probe', name: 'Water temperature probe', group: 'sensors', size: { w: 0.008, d: 0.008, h: 0.1 },
    mount: { kind: 'in-solution', hosts: RESERVOIRS, none: T('A water thermometer goes in the water') }, role: 'sensor', color: '#B0BEC5',
    does: 'A waterproof thermometer for your tank or bucket.', measures: 'Water temperature, °C', hint: 'In the water',
  },
  {
    id: 'sensor-rain', catalogId: 'yl-83-rain', name: 'Rain sensor', group: 'sensors', size: { w: 0.054, d: 0.04, h: 0.4 },
    mount: { kind: 'open-ground', none: 'A rain sensor needs open sky.' }, role: 'sensor', color: '#1B1B1B',
    does: 'Out in the open, it notices when rain falls so you can skip watering.', measures: 'Rain: yes or no', hint: 'Open sky',
  },

  // ---------------- water ----------------
  {
    id: 'pump-submersible', catalogId: 'pump-12v-submersible', name: 'Submersible pump', group: 'water', size: { w: 0.06, d: 0.05, h: 0.07 },
    mount: { kind: 'in-tank', hosts: TANKS, none: T('Pumps go in a tank') }, role: 'actuator', color: '#263238',
    ports: [{ name: 'out', role: 'out', x: 0.035, y: 0.05, z: 0, dir: 'x+' }],
    pump: { maxFlowLph: 500, maxHeadM: 3 },
    does: 'Sits at the bottom of a tank and pushes the water out through a pipe.', measures: 'Pumps up to 500 litres an hour', hint: 'Goes in a tank',
  },
  {
    id: 'pump-inline', catalogId: 'pump-diaphragm-12v', name: 'Inline pump', group: 'water', size: { w: 0.12, d: 0.05, h: 0.055 },
    mount: { kind: 'beside', hosts: TANKS, gap: 0.5, none: T('An inline pump sits on the ground beside a tank') }, role: 'actuator', color: '#1B1B1B',
    ports: [
      { name: 'in', role: 'in', x: -0.065, y: 0.025, z: 0, dir: 'x-' },
      { name: 'out', role: 'out', x: 0.065, y: 0.025, z: 0, dir: 'x+' },
    ],
    pump: { maxFlowLph: 240, maxHeadM: 20 },
    does: 'Sucks water from a tank next to it and pushes it along the pipe.', measures: 'Pumps about 4 litres a minute', hint: 'Beside a tank',
  },
  {
    id: 'valve-solenoid', catalogId: 'solenoid-valve-12v-nc', name: 'Solenoid valve', group: 'water', size: { w: 0.08, d: 0.05, h: 0.085 },
    mount: { kind: 'beside', hosts: ['tap', 'tank', 'rain-barrel'], gap: 0.4, none: 'A valve goes beside a tap or tank. Add a tap or tank first.' }, role: 'actuator', color: '#6B7075',
    ports: [
      { name: 'in', role: 'in', x: -0.045, y: 0.03, z: 0, dir: 'x-' },
      { name: 'out', role: 'out', x: 0.045, y: 0.03, z: 0, dir: 'x+' },
    ],
    does: 'An electric tap. It opens when it gets power and shuts when it does not.', measures: 'Opens or closes a pipe', hint: 'Beside a tap',
  },
  {
    id: 'pump-air', catalogId: 'air-pump-12v', name: 'Air pump + stone', group: 'water', size: { w: 0.07, d: 0.05, h: 0.045 },
    mount: { kind: 'beside', hosts: ['dwc-bucket', 'tank'], gap: 0.4, none: 'An air pump goes beside a bucket or tank. Add one first.' }, role: 'actuator', color: '#37474F',
    does: 'Blows bubbles through a stone so the roots get oxygen.', measures: 'About 3 litres of air a minute', hint: 'Beside a bucket',
  },

  {
    id: 'doser-ph-down', catalogId: 'kamoer-nkp-12v', name: 'Dosing pump: pH Down', group: 'water', size: { w: 0.04, d: 0.04, h: 0.07 },
    mount: { kind: 'beside', hosts: RESERVOIRS, gap: 0.6, none: T('A dosing pump stands beside a tank') }, role: 'actuator', color: '#C62828',
    dose: { kind: 'ph-down', mlPerS: 1.2 },
    does: 'A small peristaltic pump on a bottle of pH Down. Each second it runs puts about 1 mL of acid in the tank beside it.', measures: 'About 1.2 mL a second', hint: 'Lowers pH',
  },
  {
    id: 'doser-ph-up', catalogId: 'kamoer-nkp-12v', name: 'Dosing pump: pH Up', group: 'water', size: { w: 0.04, d: 0.04, h: 0.07 },
    mount: { kind: 'beside', hosts: RESERVOIRS, gap: 0.6, none: T('A dosing pump stands beside a tank') }, role: 'actuator', color: '#1565C0',
    dose: { kind: 'ph-up', mlPerS: 1.2 },
    does: 'A small peristaltic pump on a bottle of pH Up. Each second it runs puts about 1 mL of base in the tank beside it.', measures: 'About 1.2 mL a second', hint: 'Raises pH',
  },
  {
    id: 'doser-nutrient', catalogId: 'kamoer-nkp-12v', name: 'Dosing pump: nutrients', group: 'water', size: { w: 0.04, d: 0.04, h: 0.07 },
    mount: { kind: 'beside', hosts: RESERVOIRS, gap: 0.6, none: T('A dosing pump stands beside a tank') }, role: 'actuator', color: '#2E7D32',
    dose: { kind: 'nutrient', mlPerS: 1.2 },
    does: 'A small peristaltic pump on a bottle of nutrient concentrate. Each second it runs adds about 1 mL to the tank beside it.', measures: 'About 1.2 mL a second', hint: 'Feeds the tank',
  },

  // ---------------- lights ----------------
  {
    id: 'light-bar', catalogId: 'led-grow-strip-12v', name: 'LED grow light bar', group: 'lights', size: { w: 0.6, d: 0.06, h: 0.03 },
    mount: { kind: 'over-plants', hosts: LIGHTABLE, gap: 0.3, none: 'A grow light hangs over plants. Add a bed, pot or tent first.' }, role: 'actuator', color: '#FFE9A8',
    does: 'A full-spectrum light that hangs above your plants and gives them daylight.', measures: '30 W of plant light', hint: 'Hangs above plants',
  },

  // ---------------- air ----------------
  {
    id: 'fan-tent', catalogId: 'fan-12v-120mm', name: 'Tent fan', group: 'air', size: { w: 0.12, d: 0.04, h: 0.12 },
    mount: { kind: 'over-plants', hosts: ['tent'], gap: 0.3, corners: true, none: 'A fan hangs inside a grow tent. Add a tent first.' }, role: 'actuator', color: '#5D4037',
    does: 'Moves air through the tent so it does not get hot, damp or stale.', measures: '120 m³ of air an hour', hint: 'Cools and dries a tent',
  },

  // ---------------- power ----------------
  {
    id: 'outlet-mains', catalogId: 'mains-inlet', name: 'Mains socket', group: 'power', size: { w: 0.09, d: 0.05, h: 0.09 },
    mount: { kind: 'ground', none: 'A socket goes on free ground, by a wall or post.' }, role: 'power', color: '#FAFAFA',
    does: 'Where the garden plugs into the mains. Power supplies and chargers plug in here.', measures: 'Mains supply point', hint: 'Where power comes in',
  },
  {
    id: 'relay-1ch', catalogId: 'relay-module-1ch-5v', name: 'Relay module', group: 'power', size: { w: 0.051, d: 0.026, h: 0.019 },
    mount: { kind: 'dry-box', none: 'Relays stay dry in a box.' }, role: 'driver', color: '#1565C0',
    does: 'An electric switch your board can flip to turn a pump or light on and off.', measures: 'Switches one device', hint: 'Switch for pumps',
  },
  {
    id: 'mosfet-driver', catalogId: 'irlz44n', name: 'MOSFET driver', group: 'power', size: { w: 0.032, d: 0.022, h: 0.016 },
    mount: { kind: 'dry-box', none: 'Drivers stay dry in a box.' }, role: 'driver', color: '#37474F',
    does: 'A quiet electronic switch. It can also dim lights and slow pumps.', measures: 'Switches or dims 12 V devices', hint: 'Dims and switches',
  },
  {
    id: 'psu-12v', catalogId: 'meanwell-lrs-50-12', name: '12 V power supply', group: 'power', size: { w: 0.099, d: 0.082, h: 0.03 },
    mount: { kind: 'dry-box', none: 'Power supplies stay dry in a box.' }, role: 'power', color: '#C0C4C8',
    does: 'Turns wall power into safe 12 volts for your pumps and lights.', measures: '12 V, up to 4 amps', hint: 'Wall to 12 V',
  },
  {
    id: 'buck-5v', catalogId: 'buck-lm2596', name: 'Buck converter', group: 'power', size: { w: 0.043, d: 0.021, h: 0.014 },
    mount: { kind: 'dry-box', none: 'Converters stay dry in a box.' }, role: 'power', color: '#1E3A8A',
    does: 'Steps 12 volts down to 5 volts for your brain board.', measures: '12 V in, 5 V out', hint: '12 V to 5 V',
  },
  {
    id: 'enclosure', catalogId: 'enclosure-ip65', name: 'Weatherproof box', group: 'power', size: { w: 0.32, d: 0.22, h: 0.13 },
    mount: { kind: 'ground', none: 'The box goes on free ground.' }, role: 'box', color: '#9AA0A6',
    does: 'A splash-proof box with a clear lid that keeps boards and modules dry.', measures: 'Holds any board or module that fits inside', hint: 'Anywhere · any board',
  },

  // ---------------- helpers (added by auto-wire, never listed in the sidebar) ----------------
  {
    id: 'helper-pullup', catalogId: 'resistor-4k7', name: '4.7 kΩ pull-up resistor', group: 'power', size: { w: 0.012, d: 0.005, h: 0.004 }, helper: true,
    mount: { kind: 'dry-box', none: 'Resistors stay dry in a box.' }, role: 'driver', color: '#D7C9A3',
    does: 'A tiny resistor that keeps a sensor wire steady so the board reads it cleanly.', measures: 'Pull-up for a one-wire sensor', hint: 'Added for you',
  },
  {
    id: 'helper-gate-resistor', catalogId: 'resistor-10k', name: '10 kΩ gate resistor', group: 'power', size: { w: 0.012, d: 0.005, h: 0.004 }, helper: true,
    mount: { kind: 'dry-box', none: 'Resistors stay dry in a box.' }, role: 'driver', color: '#D7C9A3',
    does: 'Keeps a MOSFET switch off while the board starts up.', measures: 'Keeps the switch off at boot', hint: 'Added for you',
  },
  {
    id: 'helper-diode', catalogId: 'diode-1n4007', name: 'Flyback diode', group: 'power', size: { w: 0.01, d: 0.004, h: 0.004 }, helper: true,
    mount: { kind: 'dry-box', none: 'Diodes stay dry in a box.' }, role: 'driver', color: '#1B1B1B',
    does: 'Soaks up the voltage spike when a pump or valve switches off, so it cannot hurt your board.', measures: 'Protects against spikes', hint: 'Added for you',
  },
  {
    id: 'helper-fuse', catalogId: 'fuse-12v-inline', name: '12 V fuse', group: 'power', size: { w: 0.03, d: 0.012, h: 0.012 }, helper: true,
    mount: { kind: 'dry-box', none: 'Fuses stay dry in a box.' }, role: 'driver', color: '#D84315',
    does: 'Cuts the power if something draws far too much current, so wires cannot overheat.', measures: 'Protects the 12 V wiring', hint: 'Added for you',
  },
]

const byId = new Map(smartParts.map((s) => [s.id, s]))
export const getSmart = (id: string) => byId.get(id)
export const isSmart = (id: string) => byId.has(id)
export const smartByCatalog = (catalogId: string) => smartParts.find((s) => s.catalogId === catalogId)

export const SMART_GROUPS: { id: SmartGroup; name: string }[] = [
  { id: 'boards', name: 'Boards' },
  { id: 'sensors', name: 'Sensors' },
  { id: 'water', name: 'Water' },
  { id: 'lights', name: 'Lights' },
  { id: 'air', name: 'Air' },
  { id: 'power', name: 'Power' },
]

setSmartWaterLookup((id) => {
  const s = getSmart(id)
  return s && (s.ports || s.pump) ? { ports: s.ports ?? [], pump: s.pump } : undefined
})
