import type { BoardInput, PinCap } from './types'

type Side = 'left' | 'right' | 'top' | 'bottom'
type P = BoardInput['pins'][number]

const pw = (name: string, supplyV: number, side: Side, index: number, maxMa?: number): P => ({
  name,
  kind: 'power',
  supplyV,
  maxMa,
  side,
  index,
})
const gnd = (side: Side, index: number): P => ({ name: 'GND', kind: 'ground', side, index })
const io = (
  name: string,
  gpio: number | undefined,
  caps: PinCap[],
  side: Side,
  index: number,
  note?: string,
): P => ({
  name,
  kind: 'gpio',
  gpio,
  caps,
  side,
  index,
  note,
})

/** Merge duplicate physical pins (e.g. several GND) into one logical pin. */
function dedupe(pins: P[]): P[] {
  const seen = new Set<string>()
  return pins.filter((p) => {
    if (seen.has(p.name)) return false
    seen.add(p.name)
    return true
  })
}

// ---------- ESP32-DevKitC-32E (38-pin, ESP32-WROOM-32E) ----------
const esp32Caps = (g: number): PinCap[] => {
  const c: PinCap[] = ['digital']
  if ([34, 35, 36, 39].includes(g)) c.push('input-only')
  else c.push('pwm')
  if ([32, 33, 34, 35, 36, 39].includes(g)) c.push('analog')
  if ([0, 2, 4, 12, 13, 14, 15, 25, 26, 27].includes(g)) c.push('analog', 'adc2')
  if ([0, 2, 5, 12, 15].includes(g)) c.push('strapping')
  if ([6, 7, 8, 9, 10, 11].includes(g)) c.push('reserved')
  if ([25, 26].includes(g)) c.push('dac')
  if ([0, 2, 4, 12, 13, 14, 15, 27, 32, 33].includes(g)) c.push('touch')
  if (g === 21) c.push('i2c-sda')
  if (g === 22) c.push('i2c-scl')
  if ([1, 3].includes(g)) c.push('uart')
  if ([18, 19, 23, 5].includes(g)) c.push('spi')
  return [...new Set(c)]
}
const devkitcLeft: (string | number)[] = [
  '3V3',
  'EN',
  36,
  39,
  34,
  35,
  32,
  33,
  25,
  26,
  27,
  14,
  12,
  'GND',
  13,
  9,
  10,
  11,
  '5V',
]
const devkitcRight: (string | number)[] = [
  'GND',
  23,
  22,
  1,
  3,
  21,
  'GND',
  19,
  18,
  5,
  17,
  16,
  4,
  0,
  2,
  15,
  8,
  7,
  6,
]
function esp32Header(list: (string | number)[], side: Side): P[] {
  return list.map((v, i) => {
    if (v === '3V3') return pw('3V3', 3.3, side, i, 500)
    if (v === '5V') return pw('5V', 5, side, i, 500)
    if (v === 'GND') return gnd(side, i)
    if (v === 'EN') return { name: 'EN', kind: 'reset', side, index: i }
    const g = v as number
    return io(`GPIO${g}`, g, esp32Caps(g), side, i)
  })
}

const esp32DevkitC: BoardInput = {
  id: 'esp32-devkitc-32e',
  name: 'ESP32-DevKitC-32E',
  maker: 'Espressif',
  model: 'ESP32-DevKitC-32E',
  mcu: 'ESP32-D0WD-V3 (WROOM-32E)',
  runtime: 'arduino',
  platformio: { platform: 'espressif32', board: 'esp32dev', framework: 'arduino' },
  logicV: 3.3,
  gpioMaxMa: 40,
  adcBits: 12,
  wifi: true,
  bluetooth: true,
  i2c: { sda: 'GPIO21', scl: 'GPIO22' },
  pins: dedupe([...esp32Header(devkitcLeft, 'left'), ...esp32Header(devkitcRight, 'right')]),
  quirks: [
    'ADC2 pins (GPIO0,2,4,12-15,25-27) cannot read analog while Wi-Fi is on; use ADC1 (GPIO32-39).',
    'GPIO34-39 are input-only and have no internal pull-ups.',
    'GPIO6-11 connect to the SPI flash; never use them.',
    'Strapping pins GPIO0, 2, 5, 12, 15 must not be held in the wrong state at boot.',
    '5V pin is USB VBUS when USB-powered; GPIO is not 5 V tolerant.',
  ],
  datasheet: 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html',
  art: { w: 28, h: 55, pcb: '#1B1B1B', accent: '#C9B87A' },
}

// ---------- ESP32-S3-DevKitC-1 (N8R8) ----------
const s3Caps = (g: number): PinCap[] => {
  const c: PinCap[] = ['digital', 'pwm']
  if (g >= 1 && g <= 10) c.push('analog')
  if (g >= 11 && g <= 20) c.push('analog', 'adc2')
  if ([0, 3, 45, 46].includes(g)) c.push('strapping')
  if ([35, 36, 37].includes(g)) c.push('reserved')
  if ([19, 20].includes(g)) c.push('usb')
  if ([43, 44].includes(g)) c.push('uart')
  if (g >= 1 && g <= 14) c.push('touch')
  if (g === 8) c.push('i2c-sda')
  if (g === 9) c.push('i2c-scl')
  return [...new Set(c)]
}
const s3J1: (string | number)[] = [
  '3V3',
  'RST',
  4,
  5,
  6,
  7,
  15,
  16,
  17,
  18,
  8,
  3,
  46,
  9,
  10,
  11,
  12,
  13,
  14,
  '5V',
  'GND',
]
const s3J3: (string | number)[] = [
  'GND',
  43,
  44,
  1,
  2,
  42,
  41,
  40,
  39,
  38,
  37,
  36,
  35,
  0,
  45,
  48,
  47,
  21,
  20,
  19,
  'GND',
]
function s3Header(list: (string | number)[], side: Side): P[] {
  return list.map((v, i) => {
    if (v === '3V3') return pw('3V3', 3.3, side, i, 500)
    if (v === '5V') return pw('5V', 5, side, i, 500)
    if (v === 'GND') return gnd(side, i)
    if (v === 'RST') return { name: 'RST', kind: 'reset', side, index: i }
    const g = v as number
    return io(`GPIO${g}`, g, s3Caps(g), side, i, g === 48 ? 'On-board RGB LED' : undefined)
  })
}
const esp32S3: BoardInput = {
  id: 'esp32-s3-devkitc-1',
  name: 'ESP32-S3-DevKitC-1',
  maker: 'Espressif',
  model: 'ESP32-S3-DevKitC-1-N8R8',
  mcu: 'ESP32-S3 (WROOM-1-N8R8)',
  runtime: 'arduino',
  platformio: { platform: 'espressif32', board: 'esp32-s3-devkitc-1', framework: 'arduino' },
  logicV: 3.3,
  gpioMaxMa: 40,
  adcBits: 12,
  wifi: true,
  bluetooth: true,
  i2c: { sda: 'GPIO8', scl: 'GPIO9' },
  pins: dedupe([...s3Header(s3J1, 'left'), ...s3Header(s3J3, 'right')]),
  quirks: [
    'ADC2 (GPIO11-20) is unavailable while Wi-Fi is on; prefer GPIO1-10 for analog.',
    'GPIO35-37 are used by octal PSRAM on N8R8 modules.',
    'GPIO19/20 are the native USB data lines.',
    'Strapping pins: GPIO0, 3, 45, 46.',
  ],
  datasheet:
    'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide.html',
  art: { w: 28, h: 63, pcb: '#1B1B1B', accent: '#C9B87A' },
}

// ---------- AI-Thinker ESP32-CAM ----------
const esp32Cam: BoardInput = {
  id: 'esp32-cam-aithinker',
  name: 'ESP32-CAM',
  maker: 'AI-Thinker',
  model: 'ESP32-CAM (OV2640)',
  mcu: 'ESP32-S (with 4 MB PSRAM)',
  runtime: 'arduino',
  platformio: { platform: 'espressif32', board: 'esp32cam', framework: 'arduino' },
  logicV: 3.3,
  gpioMaxMa: 40,
  adcBits: 12,
  wifi: true,
  bluetooth: true,
  i2c: { sda: 'GPIO14', scl: 'GPIO15' },
  pins: dedupe([
    pw('5V', 5, 'left', 0),
    gnd('left', 1),
    io('GPIO12', 12, ['digital', 'pwm', 'adc2', 'strapping'], 'left', 2, 'Shared with SD card'),
    io('GPIO13', 13, ['digital', 'pwm', 'adc2'], 'left', 3, 'Shared with SD card'),
    io('GPIO15', 15, ['digital', 'pwm', 'adc2', 'strapping', 'i2c-scl'], 'left', 4),
    io('GPIO14', 14, ['digital', 'pwm', 'adc2', 'i2c-sda'], 'left', 5),
    io('GPIO2', 2, ['digital', 'pwm', 'adc2', 'strapping'], 'left', 6),
    io('GPIO4', 4, ['digital', 'pwm', 'adc2'], 'left', 7, 'Flash LED'),
    pw('3V3', 3.3, 'right', 0, 300),
    io('GPIO16', 16, ['reserved'], 'right', 1, 'PSRAM'),
    io('GPIO0', 0, ['digital', 'strapping'], 'right', 2, 'Tie to GND to flash'),
    gnd('right', 3),
    pw('VCC', 3.3, 'right', 4),
    io('GPIO3', 3, ['uart'], 'right', 5, 'U0R'),
    io('GPIO1', 1, ['uart'], 'right', 6, 'U0T'),
  ]),
  quirks: [
    'No USB: flash through a USB-UART adapter (GPIO0 to GND at boot) or an ESP32-CAM-MB shield.',
    'Few free GPIOs: camera and SD card take most of them.',
    'Needs a solid 5 V / 500 mA supply; brownouts cause camera resets.',
  ],
  art: { w: 27, h: 40, pcb: '#1D1D1D', accent: '#C9B87A' },
}

// ---------- Arduino Uno R3 / R4 WiFi share the Uno header ----------
function unoPins(): P[] {
  const pins: P[] = [
    { name: 'IOREF', kind: 'ref', side: 'bottom', index: 0 },
    { name: 'RESET', kind: 'reset', side: 'bottom', index: 1 },
    pw('3V3', 3.3, 'bottom', 2, 50),
    pw('5V', 5, 'bottom', 3, 500),
    gnd('bottom', 4),
    pw('VIN', 9, 'bottom', 6),
  ]
  for (let a = 0; a <= 5; a++) {
    const caps: PinCap[] = ['analog', 'digital']
    if (a === 4) caps.push('i2c-sda')
    if (a === 5) caps.push('i2c-scl')
    pins.push(io(`A${a}`, 14 + a, caps, 'bottom', 7 + a))
  }
  for (let d = 0; d <= 13; d++) {
    const caps: PinCap[] = ['digital']
    if ([3, 5, 6, 9, 10, 11].includes(d)) caps.push('pwm')
    if (d <= 1) caps.push('uart')
    if (d >= 10) caps.push('spi')
    pins.push(io(`D${d}`, d, caps, 'top', 13 - d + 4))
  }
  pins.push(gnd('top', 2))
  pins.push({ name: 'AREF', kind: 'ref', side: 'top', index: 3 })
  pins.push(io('SDA', undefined, ['i2c-sda'], 'top', 0, 'Same as A4'))
  pins.push(io('SCL', undefined, ['i2c-scl'], 'top', 1, 'Same as A5'))
  return dedupe(pins)
}

const unoR3: BoardInput = {
  id: 'arduino-uno-r3',
  name: 'Arduino Uno R3',
  maker: 'Arduino',
  model: 'A000066',
  mcu: 'ATmega328P',
  runtime: 'arduino',
  platformio: { platform: 'atmelavr', board: 'uno', framework: 'arduino' },
  logicV: 5,
  gpioMaxMa: 20,
  adcBits: 10,
  wifi: false,
  bluetooth: false,
  i2c: { sda: 'A4', scl: 'A5' },
  pins: unoPins(),
  quirks: [
    '5 V logic: 3.3 V-only sensors need a level shifter or a 3.3 V-tolerant breakout.',
    'No Wi-Fi: runs fully offline; pair with a Raspberry Pi hub for cloud features.',
    '2 KB RAM: keep programs small.',
  ],
  datasheet: 'https://docs.arduino.cc/hardware/uno-rev3/',
  art: { w: 68.6, h: 53.4, pcb: '#00878F', accent: '#F2EFE6' },
}

const unoR4Wifi: BoardInput = {
  ...unoR3,
  id: 'arduino-uno-r4-wifi',
  name: 'Arduino Uno R4 WiFi',
  model: 'ABX00087',
  mcu: 'Renesas RA4M1 + ESP32-S3 (Wi-Fi)',
  platformio: { platform: 'renesas-ra', board: 'uno_r4_wifi', framework: 'arduino' },
  adcBits: 14,
  gpioMaxMa: 8,
  wifi: true,
  bluetooth: true,
  quirks: [
    '5 V logic like the Uno R3.',
    'GPIO source/sink limit is about 8 mA: drive relays through a module, never directly.',
    'A0 doubles as a 12-bit DAC.',
  ],
  datasheet: 'https://docs.arduino.cc/hardware/uno-r4-wifi/',
  art: { w: 68.6, h: 53.4, pcb: '#00878F', accent: '#F2EFE6' },
}

// ---------- Arduino Mega 2560 Rev3 ----------
function megaPins(): P[] {
  const pins: P[] = [
    pw('3V3', 3.3, 'bottom', 0, 50),
    pw('5V', 5, 'bottom', 1, 500),
    gnd('bottom', 2),
    pw('VIN', 9, 'bottom', 3),
    { name: 'RESET', kind: 'reset', side: 'bottom', index: 4 },
  ]
  for (let a = 0; a <= 15; a++) pins.push(io(`A${a}`, 54 + a, ['analog', 'digital'], 'bottom', 5 + a))
  for (let d = 0; d <= 53; d++) {
    const caps: PinCap[] = ['digital']
    if ((d >= 2 && d <= 13) || (d >= 44 && d <= 46)) caps.push('pwm')
    if ([0, 1, 14, 15, 16, 17, 18, 19].includes(d)) caps.push('uart')
    if (d === 20) caps.push('i2c-sda')
    if (d === 21) caps.push('i2c-scl')
    if (d >= 50) caps.push('spi')
    pins.push(io(`D${d}`, d, caps, d < 22 ? 'top' : 'right', d < 22 ? d : d - 22))
  }
  return dedupe(pins)
}
const mega: BoardInput = {
  id: 'arduino-mega-2560-r3',
  name: 'Arduino Mega 2560 Rev3',
  maker: 'Arduino',
  model: 'A000067',
  mcu: 'ATmega2560',
  runtime: 'arduino',
  platformio: { platform: 'atmelavr', board: 'megaatmega2560', framework: 'arduino' },
  logicV: 5,
  gpioMaxMa: 20,
  adcBits: 10,
  wifi: false,
  bluetooth: false,
  i2c: { sda: 'D20', scl: 'D21' },
  pins: megaPins(),
  quirks: ['5 V logic.', 'No Wi-Fi.', '54 digital + 16 analog pins: good for large relay banks.'],
  datasheet: 'https://docs.arduino.cc/hardware/mega-2560/',
  art: { w: 101.5, h: 53.3, pcb: '#00878F', accent: '#F2EFE6' },
}

// ---------- Arduino Nano ESP32 ----------
function nanoEsp32Pins(): P[] {
  const pins: P[] = [
    pw('3V3', 3.3, 'left', 1, 500),
    { name: 'B0', kind: 'nc', side: 'left', index: 2, note: 'Boot' },
    pw('VBUS', 5, 'right', 12),
    pw('VIN', 5, 'right', 14),
    gnd('right', 13),
    { name: 'RST', kind: 'reset', side: 'right', index: 2 },
  ]
  for (let a = 0; a <= 7; a++) {
    const caps: PinCap[] = ['analog', 'digital', 'pwm']
    if (a === 4) caps.push('i2c-sda')
    if (a === 5) caps.push('i2c-scl')
    pins.push(io(`A${a}`, undefined, caps, 'left', 4 + a))
  }
  for (let d = 0; d <= 13; d++) {
    const caps: PinCap[] = ['digital', 'pwm']
    if (d <= 1) caps.push('uart')
    if (d >= 10) caps.push('spi')
    pins.push(
      io(
        `D${d}`,
        undefined,
        caps,
        d <= 1 ? 'right' : d === 13 ? 'left' : 'right',
        d <= 1 ? 1 - d : d === 13 ? 0 : 15 - d,
      ),
    )
  }
  return dedupe(pins)
}
const nanoEsp32: BoardInput = {
  id: 'arduino-nano-esp32',
  name: 'Arduino Nano ESP32',
  maker: 'Arduino',
  model: 'ABX00083',
  mcu: 'ESP32-S3 (u-blox NORA-W106)',
  runtime: 'arduino',
  platformio: { platform: 'espressif32', board: 'arduino_nano_esp32', framework: 'arduino' },
  logicV: 3.3,
  gpioMaxMa: 40,
  adcBits: 12,
  wifi: true,
  bluetooth: true,
  i2c: { sda: 'A4', scl: 'A5' },
  pins: nanoEsp32Pins(),
  quirks: ['3.3 V logic in a classic Nano footprint: 5 V Nano shields may not be compatible.'],
  datasheet: 'https://docs.arduino.cc/hardware/nano-esp32/',
  art: { w: 18, h: 45, pcb: '#00878F', accent: '#F2EFE6' },
}

// ---------- Raspberry Pi Pico 2 W ----------
function picoPins(): P[] {
  // Physical pins 1-20 on the left (top to bottom), 21-40 on the right (bottom to top).
  const left: (string | number)[] = [
    0,
    1,
    'GND',
    2,
    3,
    4,
    5,
    'GND',
    6,
    7,
    8,
    9,
    'GND',
    10,
    11,
    12,
    13,
    'GND',
    14,
    15,
  ]
  const right: (string | number)[] = [
    'VBUS',
    'VSYS',
    'GND',
    '3V3_EN',
    '3V3',
    'ADC_VREF',
    28,
    'GND',
    27,
    26,
    'RUN',
    22,
    'GND',
    21,
    20,
    19,
    18,
    'GND',
    17,
    16,
  ]
  const caps = (g: number): PinCap[] => {
    const c: PinCap[] = ['digital', 'pwm']
    if ([26, 27, 28].includes(g)) c.push('analog')
    if ([0, 4, 8, 12, 16, 20].includes(g)) c.push('i2c-sda')
    if ([1, 5, 9, 13, 17, 21].includes(g)) c.push('i2c-scl')
    if ([0, 1, 4, 5, 8, 9, 12, 13, 16, 17].includes(g)) c.push('uart')
    if ([2, 3, 6, 7, 10, 11, 18, 19].includes(g)) c.push('spi')
    return c
  }
  const make = (v: string | number, side: Side, i: number): P => {
    if (v === 'GND') return gnd(side, i)
    if (v === 'VBUS') return pw('VBUS', 5, side, i)
    if (v === 'VSYS') return pw('VSYS', 5, side, i)
    if (v === '3V3') return pw('3V3', 3.3, side, i, 300)
    if (v === 'RUN') return { name: 'RUN', kind: 'reset', side, index: i }
    if (v === '3V3_EN' || v === 'ADC_VREF') return { name: v, kind: 'ref', side, index: i }
    const g = v as number
    return io(`GP${g}`, g, caps(g), side, i)
  }
  return dedupe([...left.map((v, i) => make(v, 'left', i)), ...right.map((v, i) => make(v, 'right', 19 - i))])
}
const pico2w: BoardInput = {
  id: 'rpi-pico-2-w',
  name: 'Raspberry Pi Pico 2 W',
  maker: 'Raspberry Pi',
  model: 'Pico 2 W',
  mcu: 'RP2350 + CYW43439 (Wi-Fi)',
  runtime: 'micropython',
  logicV: 3.3,
  gpioMaxMa: 12,
  adcBits: 12,
  wifi: true,
  bluetooth: true,
  i2c: { sda: 'GP4', scl: 'GP5' },
  pins: picoPins(),
  quirks: [
    'Only GP26-28 can read analog.',
    'VBUS is 5 V only when USB-powered.',
    'GPIO is not 5 V tolerant.',
  ],
  datasheet: 'https://www.raspberrypi.com/documentation/microcontrollers/pico-series.html',
  art: { w: 21, h: 51, pcb: '#2E7D32', accent: '#E8E2CF' },
}

// ---------- Raspberry Pi 40-pin header (4B, 5, Zero 2 W) ----------
function rpiHeader(): P[] {
  const layout: (string | number)[] = [
    '3V3',
    '5V',
    2,
    '5V',
    3,
    'GND',
    4,
    14,
    'GND',
    15,
    17,
    18,
    27,
    'GND',
    22,
    23,
    '3V3',
    24,
    10,
    'GND',
    9,
    25,
    11,
    8,
    'GND',
    7,
    0,
    1,
    5,
    'GND',
    6,
    12,
    13,
    'GND',
    19,
    16,
    26,
    20,
    'GND',
    21,
  ]
  const caps = (g: number): PinCap[] => {
    const c: PinCap[] = ['digital']
    if ([12, 13, 18, 19].includes(g)) c.push('pwm')
    if (g === 2) c.push('i2c-sda')
    if (g === 3) c.push('i2c-scl')
    if ([14, 15].includes(g)) c.push('uart')
    if ([7, 8, 9, 10, 11].includes(g)) c.push('spi')
    if ([0, 1].includes(g)) c.push('reserved')
    return c
  }
  return dedupe(
    layout.map((v, i) => {
      const side: Side = i % 2 === 0 ? 'left' : 'right'
      const index = Math.floor(i / 2)
      if (v === '3V3') return pw('3V3', 3.3, side, index, 50)
      if (v === '5V') return pw('5V', 5, side, index)
      if (v === 'GND') return gnd(side, index)
      const g = v as number
      return io(`GPIO${g}`, g, caps(g), side, index)
    }),
  )
}
const rpiCommon = {
  runtime: 'linux-python' as const,
  logicV: 3.3 as const,
  gpioMaxMa: 16,
  i2c: { sda: 'GPIO2', scl: 'GPIO3' },
  pins: rpiHeader(),
}
const rpiQuirks = [
  'No analog inputs: use an ADS1115 or I2C sensors.',
  'GPIO is 3.3 V and not 5 V tolerant.',
  'Runs Linux: shut down cleanly; use a quality power supply.',
]
const rpi5: BoardInput = {
  ...rpiCommon,
  id: 'rpi-5',
  name: 'Raspberry Pi 5',
  maker: 'Raspberry Pi',
  model: 'Raspberry Pi 5',
  mcu: 'BCM2712 + RP1',
  wifi: true,
  bluetooth: true,
  ethernet: true,
  quirks: [
    ...rpiQuirks,
    'Needs the 27 W USB-C supply for full USB power.',
    'Ideal for the Rootwire Hub and cameras.',
  ],
  datasheet: 'https://www.raspberrypi.com/documentation/computers/raspberry-pi.html',
  art: { w: 85, h: 56, pcb: '#2E7D32', accent: '#E8E2CF' },
}
const rpi4: BoardInput = {
  ...rpi5,
  id: 'rpi-4b',
  name: 'Raspberry Pi 4 Model B',
  model: 'Raspberry Pi 4 Model B',
  mcu: 'BCM2711',
  quirks: rpiQuirks,
}
const rpiZero2: BoardInput = {
  ...rpiCommon,
  id: 'rpi-zero-2-w',
  name: 'Raspberry Pi Zero 2 W',
  maker: 'Raspberry Pi',
  model: 'Raspberry Pi Zero 2 W',
  mcu: 'RP3A0',
  wifi: true,
  bluetooth: true,
  quirks: [...rpiQuirks, 'Header often unpopulated: solder the 40-pin header.'],
  datasheet: 'https://www.raspberrypi.com/documentation/computers/raspberry-pi.html',
  art: { w: 65, h: 30, pcb: '#2E7D32', accent: '#E8E2CF' },
}

// ---------- Arduino Opta (industrial micro-PLC) ----------
const opta: BoardInput = {
  id: 'arduino-opta-wifi',
  name: 'Arduino Opta WiFi',
  maker: 'Arduino',
  model: 'Opta WiFi',
  mcu: 'STM32H747XI',
  runtime: 'arduino',
  logicV: 3.3,
  gpioMaxMa: 0,
  wifi: true,
  bluetooth: true,
  ethernet: true,
  i2c: { sda: 'NC', scl: 'NC' },
  pins: [
    pw('+24V', 24, 'top', 0),
    gnd('top', 1),
    ...Array.from({ length: 8 }, (_, i) =>
      io(
        `I${i + 1}`,
        undefined,
        ['analog', 'digital', 'input-only'],
        'top',
        2 + i,
        '0-10 V or digital 24 V input',
      ),
    ),
    ...Array.from({ length: 4 }, (_, i) =>
      io(`RELAY${i + 1}`, undefined, ['digital'], 'bottom', i, '10 A / 250 VAC relay output'),
    ),
  ],
  quirks: [
    'DIN-rail PLC with 4 x 10 A relays and 8 x 0-10 V inputs; powered from 12-24 V DC.',
    'Rootwire exports a wiring plan and logic; code export for Opta comes later.',
  ],
  codegen: false,
  industrial: true,
  datasheet: 'https://docs.arduino.cc/hardware/opta/',
  art: { w: 70, h: 90, pcb: '#E9E6DE', accent: '#00878F' },
}

export const boards: BoardInput[] = [
  esp32DevkitC,
  esp32S3,
  nanoEsp32,
  unoR4Wifi,
  unoR3,
  mega,
  pico2w,
  esp32Cam,
  rpi5,
  rpi4,
  rpiZero2,
  opta,
]
