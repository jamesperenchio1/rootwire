/**
 * Sending a program to a real board from the browser.
 *
 * Three things live here:
 *  - Intel HEX → a contiguous image (§ `parseHex`), and a board → upload plan (§ `flashPlan`);
 *  - the two wire protocols Rootwire speaks itself: STK500/optiboot for the AVR Uno and the ESP32's
 *    ROM serial protocol (SLIP framing + command frames). No stub is uploaded: the ROM loader is
 *    enough to erase, write and acknowledge a flash image;
 *  - two uploaders built on a four-method `Port`, so a test can drive the whole state machine with a
 *    fake bootloader and the app can drive a real one through Web Serial.
 *
 * Everything here is DOM-free except `serialApi()` and `webSerialPort()`; the UI owns the port.
 *
 * Honest limits (also shown in the UI, see `FlashPanel.tsx`):
 *  - AVR: optiboot (the Uno R3 bootloader). It erases each page as it writes, so no full-chip erase is
 *    sent; verification is a byte-for-byte read-back, and the signature is checked first.
 *  - ESP32: the ROM loader at 115200 baud, so it is slower than esptool's stub. Each block's CRC is
 *    checked by the ROM and every command is acknowledged; a read-back would need the stub.
 *  - Pico: a UF2 mass-storage device, not a serial port — the panel guides instead of pretending.
 */
import { getBoard } from '@/catalog'

// ════════════════════════════════════════════════════════════════════════════════
// Intel HEX
// ════════════════════════════════════════════════════════════════════════════════

export type FlashCode = 'hex' | 'size' | 'port' | 'timeout' | 'protocol' | 'wrong-board' | 'cancel' | 'unsupported'

/** something went wrong, in a sentence a person can act on */
export class FlashError extends Error {
  readonly code: FlashCode
  /** one line of advice, shown under the message */
  readonly hint: string
  constructor(message: string, code: FlashCode, hint = '') {
    super(message)
    this.name = 'FlashError'
    this.code = code
    this.hint = hint
  }
}

/** a program in memory: `bytes[0]` is address `start` */
export interface FlashImage {
  bytes: Uint8Array
  start: number
  end: number
}

const hexNibble = (c: number): number => {
  if (c >= 48 && c <= 57) return c - 48
  if (c >= 65 && c <= 70) return c - 55
  if (c >= 97 && c <= 102) return c - 87
  return -1
}

/** ":LLAAAATT<data>CC" → the record's bytes, checksum included */
function hexRecord(line: string, no: number): Uint8Array {
  const digits = line.length - 1
  if (digits < 10 || digits % 2 !== 0) throw new FlashError(`Line ${no} of the hex file is not a whole record.`, 'hex')
  const out = new Uint8Array(digits / 2)
  for (let i = 0; i < out.length; i++) {
    const hi = hexNibble(line.charCodeAt(1 + i * 2))
    const lo = hexNibble(line.charCodeAt(2 + i * 2))
    if (hi < 0 || lo < 0) throw new FlashError(`Line ${no} of the hex file has a character that is not hex ("${line[1 + i * 2]}").`, 'hex')
    out[i] = (hi << 4) | lo
  }
  return out
}

/**
 * Parse an Intel HEX file into one contiguous image. Sparse gaps (the compiler leaves holes between
 * sections) are filled with 0xFF, which is what erased flash reads as. Types 02/04 move the base
 * address, 03/05 carry a start address that is not part of the image.
 */
export function parseHex(text: string): FlashImage {
  const holes: { addr: number; data: Uint8Array }[] = []
  let base = 0
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] ?? '').trim()
    if (!line) continue
    const no = i + 1
    if (!line.startsWith(':')) throw new FlashError(`Line ${no} of the hex file should start with ":", but it starts with "${line.slice(0, 1)}".`, 'hex')
    const rec = hexRecord(line, no)
    const len = rec[0] ?? 0
    if (rec.length !== len + 5) throw new FlashError(`Line ${no} of the hex file says it holds ${len} bytes but holds ${rec.length - 5}.`, 'hex')
    let sum = 0
    for (const b of rec) sum = (sum + b) & 0xff
    if (sum !== 0) throw new FlashError(`Line ${no} of the hex file failed its checksum, so the file is damaged.`, 'hex', 'Compile again and download a fresh copy.')
    const addr = ((rec[1] ?? 0) << 8) | (rec[2] ?? 0)
    const type = rec[3] ?? 0
    const data = rec.subarray(4, 4 + len)
    if (type === 0x00) {
      if (len) holes.push({ addr: base + addr, data: new Uint8Array(data) })
    } else if (type === 0x01) break
    else if (type === 0x02) base = ((((data[0] ?? 0) << 8) | (data[1] ?? 0)) << 4) >>> 0
    else if (type === 0x04) base = ((((data[0] ?? 0) << 8) | (data[1] ?? 0)) << 16) >>> 0
    else if (type === 0x03 || type === 0x05) continue
    else throw new FlashError(`Line ${no} of the hex file uses record type ${type}, which the Uno cannot contain.`, 'hex')
  }
  if (!holes.length) throw new FlashError('The hex file has no program in it.', 'hex')
  let start = Number.POSITIVE_INFINITY
  let end = 0
  for (const h of holes) {
    start = Math.min(start, h.addr)
    end = Math.max(end, h.addr + h.data.length)
  }
  const bytes = new Uint8Array(end - start).fill(0xff)
  for (const h of holes) bytes.set(h.data, h.addr - start)
  return { bytes, start: Number.isFinite(start) ? start : 0, end }
}

/** how many bytes the program takes */
export const imageSize = (image: FlashImage): number => image.bytes.length

export interface Page {
  /** byte address inside the image (word-aligned for AVR) */
  addr: number
  /** always exactly `pageBytes` long, the tail padded with 0xFF */
  data: Uint8Array
}

/** cut an image into the pages a bootloader writes at once */
export function pagePlan(image: FlashImage, pageBytes: number): Page[] {
  if (!Number.isFinite(pageBytes) || pageBytes < 1) throw new FlashError(`A page cannot be ${pageBytes} bytes.`, 'size')
  const pages: Page[] = []
  for (let off = 0; off < image.bytes.length; off += pageBytes) {
    const data = new Uint8Array(pageBytes).fill(0xff)
    data.set(image.bytes.subarray(off, Math.min(off + pageBytes, image.bytes.length)))
    pages.push({ addr: off, data })
  }
  return pages
}

// ════════════════════════════════════════════════════════════════════════════════
// What each board needs
// ════════════════════════════════════════════════════════════════════════════════

export type FlashKind = 'avr' | 'esp32' | 'uf2' | 'none'

export interface FlashPlan {
  kind: FlashKind
  /** the serial speed the uploader opens the port at */
  baud: number
  /** bytes written in one go */
  pageBytes: number
  /** Rootwire builds this board's program in the browser (only the AVR compiler is here) */
  compiles: boolean
  /** usable program bytes, where the chip's own limit is known */
  flashBytes?: number
  /** the whole flash, for the "x of y" line */
  totalBytes?: number
  /** the chip we expect to hear from */
  chip: string
  /** AVR: the three signature bytes the bootloader reports */
  signature?: number[]
  /** ESP32: the value of the chip-detect register at 0x40001000 */
  magic?: number
  /** ESP32: where the image is written */
  offset?: number
  /** short, true sentences for the panel */
  notes: string[]
}

/** the ROM loader's write block, needed by the plans and by `espBlocks` */
const ESP_BLOCK = 1024

const UNO: FlashPlan = {
  kind: 'avr',
  baud: 115200,
  pageBytes: 128,
  compiles: true,
  // 32 KB of flash minus the 512-byte optiboot bootloader
  flashBytes: 32256,
  totalBytes: 32768,
  chip: 'ATmega328P',
  signature: [0x1e, 0x95, 0x0f],
  notes: ['Writes through the Uno’s own USB serial port with optiboot (STK500), then reads every byte back.'],
}

const espPlan = (o: { chip: string; magic: number; totalBytes: number; notes: string[] }): FlashPlan => ({
  kind: 'esp32',
  baud: 115200,
  pageBytes: ESP_BLOCK,
  compiles: false,
  totalBytes: o.totalBytes,
  chip: o.chip,
  magic: o.magic,
  offset: 0,
  notes: o.notes,
})

const PLANS: Record<string, FlashPlan> = {
  'arduino-uno-r3': UNO,
  'esp32-devkitc-32e': espPlan({
    chip: 'ESP32',
    magic: 0x00f01d83,
    totalBytes: 4 * 1024 * 1024,
    notes: [
      'Talks to the ESP32 ROM loader directly over USB: Rootwire pulls EN and IO0 to enter the bootloader.',
      'No ESP32 compiler in the browser yet — download the sketch, build it in Arduino IDE, then pick the .bin it exports.',
      'Use the merged image (Tools → Export compiled binary gives .ino.merged.bin) so it can start at 0x0.',
      'No speed-up stub is uploaded, so it stays at 115200 baud: a large image takes a few minutes.',
    ],
  }),
  'esp32-s3-devkitc-1': espPlan({
    chip: 'ESP32-S3',
    magic: 0x00000009,
    totalBytes: 8 * 1024 * 1024,
    notes: [
      'Talks to the ESP32-S3 ROM loader directly over USB: Rootwire pulls EN and IO0 to enter the bootloader.',
      'No ESP32 compiler in the browser yet — download the sketch, build it in Arduino IDE, then pick the .bin it exports.',
      'Use the merged image (.ino.merged.bin) so it can start at 0x0.',
      'No speed-up stub is uploaded, so it stays at 115200 baud: a large image takes a few minutes.',
    ],
  }),
  'esp32-cam-aithinker': espPlan({
    chip: 'ESP32',
    magic: 0x00f01d83,
    totalBytes: 4 * 1024 * 1024,
    notes: [
      'The ESP32-CAM has no USB socket: wire a USB-UART adapter to TX/RX/GND/5V and tie GPIO0 to GND while you plug it in.',
      'No ESP32 compiler in the browser yet — download the sketch, build it in Arduino IDE, then pick the merged .bin.',
      'No speed-up stub is uploaded, so it stays at 115200 baud: a large image takes a few minutes.',
    ],
  }),
  'arduino-nano-esp32': espPlan({
    chip: 'ESP32-S3',
    magic: 0x00000009,
    totalBytes: 16 * 1024 * 1024,
    notes: [
      'The Nano ESP32 needs a double-tap on RESET to show its bootloader port, then Rootwire can flash it.',
      'No ESP32 compiler in the browser yet — download the sketch, build it in Arduino IDE, then pick the merged .bin.',
      'No speed-up stub is uploaded, so it stays at 115200 baud: a large image takes a few minutes.',
    ],
  }),
  'rpi-pico-2-w': {
    kind: 'uf2',
    baud: 1200,
    pageBytes: 512,
    compiles: false,
    totalBytes: 4 * 1024 * 1024,
    chip: 'RP2350',
    notes: [
      'A Pico is a USB mass-storage device, not a serial port, so a browser cannot flash it.',
      'Rootwire hands you the program and walks you through the BOOTSEL drag-and-drop instead.',
    ],
  },
}

const NONE: Record<string, string> = {
  'arduino-mega-2560-r3': 'The Mega 2560 uses STK500v2, a different protocol from the Uno’s. Rootwire does not implement it yet — use the Arduino IDE for this board.',
  'arduino-uno-r4-wifi': 'The Uno R4 has a Renesas RA4M1 and its own bootloader, which Rootwire does not speak yet. Download the sketch and use the Arduino IDE.',
  'arduino-opta-wifi': 'The Opta is an STM32 PLC programmed through Arduino Cloud or the IDE. Rootwire does not export code for it yet.',
  'rpi-5': 'A Raspberry Pi is a computer running Linux: there is no firmware to flash from here. Run the MicroPython program on it with Python.',
  'rpi-4b': 'A Raspberry Pi is a computer running Linux: there is no firmware to flash from here. Run the MicroPython program on it with Python.',
  'rpi-zero-2-w': 'A Raspberry Pi is a computer running Linux: there is no firmware to flash from here. Run the MicroPython program on it with Python.',
}

/** everything the panel and the uploaders need to know about one board */
export function flashPlan(catalogId: string): FlashPlan {
  const plan = PLANS[catalogId]
  if (plan) return plan
  const why = NONE[catalogId]
  if (why) return { kind: 'none', baud: 115200, pageBytes: 0, compiles: false, chip: getBoard(catalogId)?.mcu ?? 'this chip', notes: [why] }
  return {
    kind: 'none',
    baud: 115200,
    pageBytes: 0,
    compiles: false,
    chip: getBoard(catalogId)?.mcu ?? 'this board',
    notes: ['Rootwire does not know how to flash this board. Download the sketch and use the board’s own tool.'],
  }
}

/** the chip a bootloader signature belongs to, for the "wrong board" sentence */
const AVR_SIGNATURES: Record<string, string> = {
  '1e950f': 'ATmega328P',
  '1e9502': 'ATmega32U4',
  '1e9514': 'ATmega328P (old)',
  '1e9801': 'ATmega2560',
  '1e9587': 'ATmega32U4',
  '1e930c': 'ATmega168P',
}

export const avrChipName = (sig: ArrayLike<number>): string | undefined =>
  AVR_SIGNATURES[Array.from(sig).map((b) => b.toString(16).padStart(2, '0')).join('')]

/** the chip an ESP32 chip-detect value belongs to */
const ESP_MAGIC: { magic: number; name: string }[] = [
  { magic: 0x00f01d83, name: 'ESP32' },
  { magic: 0x00000009, name: 'ESP32-S3' },
  { magic: 0x000007c6, name: 'ESP32-S2' },
  { magic: 0x6921506f, name: 'ESP32-C3' },
  { magic: 0x1b31506f, name: 'ESP32-C3' },
  { magic: 0xeb004136, name: 'ESP32-S3 (beta 2)' },
  { magic: 0xfff0c101, name: 'ESP8266' },
]
export const espChipName = (magic: number): string | undefined =>
  ESP_MAGIC.find((c) => c.magic === (magic >>> 0))?.name

// ════════════════════════════════════════════════════════════════════════════════
// The port: Web Serial in the app, a fake in tests
// ════════════════════════════════════════════════════════════════════════════════

export interface Signals {
  dtr: boolean
  rts: boolean
}

/** the four things an uploader needs from a serial port */
export interface Port {
  write(bytes: Uint8Array): Promise<void>
  /** the next chunk from the board, or undefined when it went away */
  read(): Promise<Uint8Array | undefined>
  /** DTR and RTS: they reach RESET and IO0 on the board */
  setSignals?(signals: Signals): Promise<void>
  close(): Promise<void>
}

/** the slice of Web Serial Rootwire uses (typed here so it does not depend on the TS DOM version) */
export interface SerialLike {
  readable: ReadableStream<Uint8Array> | null
  writable: WritableStream<Uint8Array> | null
  open(options: { baudRate: number; dataBits?: 7 | 8; stopBits?: 1 | 2; parity?: 'none' | 'even' | 'odd'; bufferSize?: number; flowControl?: 'none' | 'hardware' }): Promise<void>
  close(): Promise<void>
  setSignals(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>
  getInfo?(): { usbVendorId?: number; usbProductId?: number }
}

export interface SerialApi {
  requestPort(options?: unknown): Promise<SerialLike>
  getPorts(): Promise<SerialLike[]>
}

/** `navigator.serial`, when the browser has it */
export function serialApi(): SerialApi | undefined {
  if (typeof navigator === 'undefined') return undefined
  return (navigator as unknown as { serial?: SerialApi }).serial
}

export interface BrowserSupport {
  ok: boolean
  serial: boolean
  secure: boolean
  chromium: boolean
  /** the one sentence to show when `ok` is false */
  why?: string
}

export const NO_SERIAL = "This browser can't talk to USB. Use Chrome or Edge, on https or localhost."
export const NO_SECURE = 'USB only works on a secure page. Open Rootwire on https or on localhost.'
export const NO_CHROMIUM = "This browser can't talk to USB. Use Chrome or Edge, on https or localhost."

/** can this browser open a serial port at all? (never throws, works without a DOM) */
export function flashSupport(o: { serial?: unknown; secure?: boolean; userAgent?: string } = {}): BrowserSupport {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined
  const serial = o.serial !== undefined ? !!o.serial : !!serialApi()
  const secure = o.secure ?? (typeof window !== 'undefined' ? !!window.isSecureContext : false)
  const ua = o.userAgent ?? nav?.userAgent ?? ''
  const chromium = /Chrome\/|Chromium\/|Edg\//.test(ua) && !/Firefox\/|FxiOS\//.test(ua)
  if (!secure) return { ok: false, serial, secure, chromium, why: NO_SECURE }
  if (!serial) return { ok: false, serial, secure, chromium, why: chromium ? NO_SERIAL : NO_CHROMIUM }
  return { ok: true, serial, secure, chromium }
}

/** the real thing: a Web Serial port wearing the four-method Port */
export function webSerialPort(port: SerialLike): Port {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let writer: WritableStreamDefaultWriter<Uint8Array> | undefined
  return {
    async write(bytes) {
      if (!port.writable) throw new FlashError('The serial port is not open.', 'port', 'Press Connect and pick the board again.')
      writer ??= port.writable.getWriter()
      await writer.write(bytes)
    },
    async read() {
      if (!port.readable) throw new FlashError('The serial port is not open.', 'port')
      reader ??= port.readable.getReader()
      const r = await reader.read()
      return r.done ? undefined : r.value
    },
    async setSignals(signals) {
      await port.setSignals({ dataTerminalReady: signals.dtr, requestToSend: signals.rts })
    },
    async close() {
      try {
        await reader?.cancel()
      } catch {
        /* already gone */
      }
      reader = undefined
      try {
        writer?.releaseLock()
      } catch {
        /* already gone */
      }
      writer = undefined
      await port.close().catch(() => undefined)
    },
  }
}

// ════════════════════════════════════════════════════════════════════════════════
// Reading from a port: a buffer, and a timeout that says something useful
// ════════════════════════════════════════════════════════════════════════════════

const realSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export interface UploadOptions {
  /** the panel's scrolling log: steps and answers, never a wall of hex */
  onLog?: (line: string, tone?: 'info' | 'ok' | 'warn' | 'bad') => void
  onProgress?: (p: Progress) => void
  /** asked between pages; true means stop cleanly */
  cancelled?: () => boolean
  /** injected so tests do not wait */
  sleep?: (ms: number) => Promise<void>
  /** how long to wait for an answer before saying the board went quiet */
  timeoutMs?: number
}

export interface Progress {
  phase: 'sync' | 'erase' | 'program' | 'verify' | 'done'
  done: number
  total: number
}

export interface UploadResult {
  /** bytes of program written */
  bytes: number
  /** what was actually checked before claiming success */
  verified: string
  /** the chip that answered */
  chip: string
}

class Wire {
  private buf = new Uint8Array(0)
  constructor(
    private readonly port: Port,
    private readonly o: { timeoutMs: number },
  ) {}

  /** bytes already in hand, not yet consumed */
  get buffered(): number {
    return this.buf.length
  }

  private async chunk(label: string, timeoutMs: number): Promise<Uint8Array> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), timeoutMs)
    })
    let got: Uint8Array | undefined | 'late'
    try {
      got = await Promise.race([this.port.read(), late])
    } finally {
      if (timer) clearTimeout(timer)
    }
    if (got === 'late') throw new FlashError(`The board stopped answering while ${label}.`, 'timeout', 'Check the cable, then press Connect again.')
    if (!got) throw new FlashError(`The board was unplugged while ${label}.`, 'port', 'Plug it back in and press Connect again.')
    return got
  }

  async read(n: number, label: string, timeoutMs = this.o.timeoutMs): Promise<Uint8Array> {
    while (this.buf.length < n) {
      const got = await this.chunk(label, timeoutMs)
      const next = new Uint8Array(this.buf.length + got.length)
      next.set(this.buf)
      next.set(got, this.buf.length)
      this.buf = next
    }
    const out = this.buf.slice(0, n)
    this.buf = this.buf.slice(n)
    return out
  }

  /** throw away anything the board said before this command */
  flush(): void {
    this.buf = new Uint8Array(0)
  }
}

// ════════════════════════════════════════════════════════════════════════════════
// STK500 / optiboot (Arduino Uno)
// ════════════════════════════════════════════════════════════════════════════════

export const STK = {
  CMD: 0x01,
  TOKEN: 0x0e,
  EOP: 0x20,
  INSYNC: 0x14,
  OK: 0x10,
  GET_SYNC: 0x30,
  ENTER_PROG: 0x50,
  LEAVE_PROG: 0x51,
  CHIP_ERASE: 0x52,
  LOAD_ADDRESS: 0x55,
  PROG_PAGE: 0x64,
  READ_PAGE: 0x74,
  READ_SIGN: 0x75,
  PAGE_FLASH: 0x46,
} as const

/**
 * One STK500 command: `01 seq lenHi lenLo 0E op params… 20`.
 * The last byte is CRC_EOP (a fixed 0x20), not a checksum; the length field counts the parameters
 * *after* the opcode and is big-endian.
 */
export function stkFrame(seq: number, op: number, params: ArrayLike<number> = []): Uint8Array {
  const n = params.length
  const out = new Uint8Array(6 + n + 1)
  out[0] = STK.CMD
  out[1] = seq & 0xff
  out[2] = (n >> 8) & 0xff
  out[3] = n & 0xff
  out[4] = STK.TOKEN
  out[5] = op
  for (let i = 0; i < n; i++) out[6 + i] = params[i] ?? 0
  out[6 + n] = STK.EOP
  return out
}

/** the command builders, one per thing the bootloader understands */
export const stk = {
  /** are you there? (the bootloader answers INSYNC, OK) */
  sync: (seq: number) => stkFrame(seq, STK.GET_SYNC),
  /** always in programming mode; some clones acknowledge this, optiboot ignores it */
  enterProgMode: (seq: number) => stkFrame(seq, STK.ENTER_PROG, [0x01]),
  /** write the application and start it */
  leaveProgMode: (seq: number) => stkFrame(seq, STK.LEAVE_PROG),
  /** whole-chip erase — optiboot does not implement it (it erases each page as it writes) */
  chipErase: (seq: number) => stkFrame(seq, STK.CHIP_ERASE),
  /** STK500 addresses flash in words, not bytes */
  loadAddress: (seq: number, byteAddr: number) => {
    const word = (byteAddr >> 1) & 0xffff
    return stkFrame(seq, STK.LOAD_ADDRESS, [word & 0xff, word >> 8])
  },
  programPage: (seq: number, data: ArrayLike<number>) =>
    stkFrame(seq, STK.PROG_PAGE, [(data.length >> 8) & 0xff, data.length & 0xff, STK.PAGE_FLASH, ...Array.from(data)]),
  readPage: (seq: number, bytes: number) => stkFrame(seq, STK.READ_PAGE, [(bytes >> 8) & 0xff, bytes & 0xff, STK.PAGE_FLASH]),
  readSignature: (seq: number) => stkFrame(seq, STK.READ_SIGN),
}

const hex2 = (n: number): string => n.toString(16).padStart(2, '0')

/**
 * Read one reply. optiboot (the Uno R3 bootloader) replies `INSYNC OK [data]`; the full STK500
 * `INSYNC seq len … TOKEN` frame is not what optiboot sends, and hardware STK500 programmers are not
 * supported (see the notes in the panel).
 */
async function stkReply(w: Wire, n: number, label: string): Promise<Uint8Array> {
  const head = await w.read(2, label)
  if (head[0] !== STK.INSYNC) throw new FlashError(`The board answered "${label}" with ${hex2(head[0] ?? 0)} instead of INSYNC — it is not talking bootloader.`, 'protocol', 'Unplug it, plug it back in and press Connect again.')
  if (head[1] !== STK.OK) throw new FlashError(`The board refused "${label}" (it answered ${hex2(head[1] ?? 0)}).`, 'protocol')
  return n > 0 ? await w.read(n, label) : new Uint8Array(0)
}

/** a command whose refusal is fine (enter programming mode, for one) */
async function stkOptional(port: Port, w: Wire, frame: Uint8Array, readBack: number): Promise<boolean> {
  w.flush()
  await port.write(frame)
  try {
    await stkReply(w, readBack, 'an optional command')
    return true
  } catch {
    return false
  }
}

/** pulse DTR: the Uno has a 0.1 µF capacitor from DTR to RESET */
async function avrReset(port: Port, sleep: (ms: number) => Promise<void>): Promise<boolean> {
  if (!port.setSignals) return false
  try {
    await port.setSignals({ dtr: false, rts: false })
    await sleep(50)
    await port.setSignals({ dtr: true, rts: false })
    return true
  } catch {
    return false
  }
}

/**
 * Flash an AVR through the optiboot bootloader: wake it, check the signature, write the pages, read
 * every byte back, then leave programming mode so the sketch starts.
 */
export async function uploadAvr(port: Port, image: FlashImage, plan: FlashPlan, o: UploadOptions = {}): Promise<UploadResult> {
  const log = o.onLog ?? (() => undefined)
  const progress = o.onProgress ?? (() => undefined)
  const sleep = o.sleep ?? realSleep
  const w = new Wire(port, { timeoutMs: o.timeoutMs ?? 2500 })
  const check = () => {
    if (o.cancelled?.()) throw new FlashError('Upload stopped.', 'cancel')
  }
  if (plan.kind !== 'avr') throw new FlashError(`${plan.chip} is not an AVR, so it cannot be flashed over STK500.`, 'unsupported')
  if (image.start !== 0) throw new FlashError(`This hex file starts at address 0x${image.start.toString(16)}, but the bootloader only writes from 0x0.`, 'hex', 'Compile it again — an Arduino sketch is linked from address 0.')
  if (plan.flashBytes != null && image.bytes.length > plan.flashBytes)
    throw new FlashError(`The program is ${image.bytes.length} bytes and only ${plan.flashBytes} fit.`, 'size', 'Trim the program, compile again, then upload.')

  let seq = 0
  const next = () => seq++ & 0xff
  try {
    // 1. wake the bootloader
    progress({ phase: 'sync', done: 0, total: 1 })
    log('Pulling DTR to reset the board into its bootloader…')
    const canReset = await avrReset(port, sleep)
    if (!canReset) log('This port cannot toggle DTR, so the board has to be reset by hand.', 'warn')
    await sleep(canReset ? 250 : 0)
    let awake = false
    for (let i = 0; i < 8 && !awake; i++) {
      check()
      w.flush()
      try {
        await port.write(stk.sync(next()))
        await stkReply(w, 0, 'waking the bootloader')
        awake = true
      } catch {
        await sleep(120)
      }
    }
    if (!awake)
      throw new FlashError(
        'No answer from the bootloader.',
        'protocol',
        canReset
          ? 'Press RESET on the board and try again within a second; some clones need a longer pulse.'
          : 'Press RESET on the board, then press Upload again straight away.',
      )
    log('Bootloader is listening.', 'ok')
    progress({ phase: 'sync', done: 1, total: 1 })

    // 2. which chip is this?
    check()
    w.flush()
    await port.write(stk.readSignature(next()))
    const sig = await stkReply(w, 3, 'reading the chip signature')
    const name = avrChipName(sig) ?? `an unknown chip (${Array.from(sig).map(hex2).join(' ')})`
    if (plan.signature && Array.from(sig).some((b, i) => b !== plan.signature?.[i]))
      throw new FlashError(`Wrong board — the chip signature says ${name}, not ${plan.chip}.`, 'wrong-board', 'Pick the board that is actually plugged in.')
    log(`Chip signature ${Array.from(sig).map(hex2).join(' ')} — that is ${name}.`, 'ok')

    // 3. the bootloader is always in programming mode; say so rather than pretend to erase
    const entered = await stkOptional(port, w, stk.enterProgMode(next()), 0)
    log(entered ? 'Entered programming mode.' : 'The bootloader is already in programming mode (it ignores the request).', entered ? 'info' : 'warn')
    log('Optiboot erases each page as it writes it, so no full-chip erase is sent.', 'info')

    // 4. write
    const pages = pagePlan(image, plan.pageBytes)
    log(`Writing ${pages.length} pages (${image.bytes.length} bytes) at 115200 baud…`)
    for (let i = 0; i < pages.length; i++) {
      check()
      const p = pages[i] as Page
      w.flush()
      await port.write(stk.loadAddress(next(), p.addr))
      await stkReply(w, 0, 'setting the write address')
      await port.write(stk.programPage(next(), p.data))
      await stkReply(w, 0, 'writing a page')
      progress({ phase: 'program', done: i + 1, total: pages.length })
      if (i % 24 === 0) await sleep(0)
    }
    log('The bootloader accepted every page.', 'ok')

    // 5. verify by reading it back — never claim success without this
    progress({ phase: 'verify', done: 0, total: pages.length })
    let checked = 0
    for (let i = 0; i < pages.length; i++) {
      check()
      const p = pages[i] as Page
      w.flush()
      await port.write(stk.loadAddress(next(), p.addr))
      await stkReply(w, 0, 'setting the read address')
      await port.write(stk.readPage(next(), plan.pageBytes))
      const back = await stkReply(w, plan.pageBytes, 'reading a page back')
      const n = Math.min(plan.pageBytes, image.bytes.length - p.addr)
      for (let k = 0; k < n; k++) {
        if (back[k] !== image.bytes[p.addr + k])
          throw new FlashError(`The board read back ${hex2(back[k] ?? 0)} at byte ${p.addr + k}, but ${hex2(image.bytes[p.addr + k] ?? 0)} was written.`, 'protocol', 'Upload again; if it keeps failing, the flash may be worn out.')
      }
      checked += n
      progress({ phase: 'verify', done: i + 1, total: pages.length })
      if (i % 24 === 0) await sleep(0)
    }
    log(`Read all ${checked} bytes back and they match.`, 'ok')

    // 6. let go: the bootloader starts the sketch
    w.flush()
    await port.write(stk.leaveProgMode(next()))
    await sleep(50)
    progress({ phase: 'done', done: 1, total: 1 })
    log('Left programming mode: the board is running your sketch.', 'ok')
    return { bytes: image.bytes.length, verified: `all ${checked} bytes read back and matched`, chip: name }
  } catch (e) {
    // leave the board in a known state: out of programming mode, application running (old or new)
    try {
      w.flush()
      await port.write(stk.leaveProgMode(next()))
    } catch {
      /* the port may already be gone */
    }
    if (e instanceof FlashError && e.code === 'cancel') log('Stopped. The board was released into the program it already had.', 'warn')
    throw e
  }
}

// ════════════════════════════════════════════════════════════════════════════════
// ESP32 ROM serial protocol
// ════════════════════════════════════════════════════════════════════════════════

export const ESP = {
  SLIP_END: 0xc0,
  SLIP_ESC: 0xdb,
  SLIP_ESC_END: 0xdc,
  SLIP_ESC_ESC: 0xdd,
  DIR_REQUEST: 0x00,
  DIR_RESPONSE: 0x01,
  CHECKSUM_MAGIC: 0xef,
  SYNC: 0x08,
  READ_REG: 0x0a,
  FLASH_BEGIN: 0x02,
  FLASH_DATA: 0x03,
  FLASH_END: 0x04,
  /** the ROM loader's write block */
  BLOCK: 1024,
  /** where every chip model puts its own magic number */
  CHIP_DETECT_REG: 0x40001000,
} as const

/** XOR of every byte, seeded with ESP_CHECKSUM_MAGIC — the checksum the ROM checks */
export function espChecksum(data: ArrayLike<number>, seed = ESP.CHECKSUM_MAGIC): number {
  let sum = seed >>> 0
  for (let i = 0; i < data.length; i++) sum ^= data[i] ?? 0
  return sum >>> 0
}

/** SLIP: 0xC0 frames the packet, 0xDB escapes a 0xC0/0xDB inside it */
export function slipEncode(data: ArrayLike<number>): Uint8Array {
  const out: number[] = [ESP.SLIP_END]
  for (let i = 0; i < data.length; i++) {
    const b = data[i] ?? 0
    if (b === ESP.SLIP_END) out.push(ESP.SLIP_ESC, ESP.SLIP_ESC_END)
    else if (b === ESP.SLIP_ESC) out.push(ESP.SLIP_ESC, ESP.SLIP_ESC_ESC)
    else out.push(b)
  }
  out.push(ESP.SLIP_END)
  return Uint8Array.from(out)
}

/** every complete packet in `bytes`; a partial tail is dropped (the reader keeps its own buffer) */
export function slipDecode(bytes: ArrayLike<number>): Uint8Array[] {
  const frames: Uint8Array[] = []
  let cur: number[] = []
  let escaped = false
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] ?? 0
    if (b === ESP.SLIP_END) {
      if (cur.length) frames.push(Uint8Array.from(cur))
      cur = []
      escaped = false
      continue
    }
    if (escaped) {
      cur.push(b === ESP.SLIP_ESC_END ? ESP.SLIP_END : b === ESP.SLIP_ESC_ESC ? ESP.SLIP_ESC : b)
      escaped = false
      continue
    }
    if (b === ESP.SLIP_ESC) {
      escaped = true
      continue
    }
    cur.push(b)
  }
  return frames
}

/** one ROM command packet, before SLIP framing */
export function espCommand(op: number, payload: ArrayLike<number> = []): Uint8Array {
  const chk = espChecksum(payload)
  const out = new Uint8Array(8 + payload.length + 1)
  out[0] = ESP.DIR_REQUEST
  out[1] = op
  out[2] = payload.length & 0xff
  out[3] = (payload.length >> 8) & 0xff
  out[4] = chk & 0xff
  out[5] = (chk >> 8) & 0xff
  out[6] = (chk >> 16) & 0xff
  out[7] = (chk >> 24) & 0xff
  for (let i = 0; i < payload.length; i++) out[8 + i] = payload[i] ?? 0
  out[8 + payload.length] = ESP.DIR_REQUEST
  return out
}

export interface EspReply {
  op: number
  size: number
  /** the 32-bit value a READ_REG returns */
  value: number
  body: Uint8Array
  /** 0 = OK; anything else is the ROM refusing */
  status: number
}

/** `01 op size(2) value(4) body… status` */
export function espParse(frame: ArrayLike<number>): EspReply {
  if (frame.length < 8) throw new FlashError(`The ESP32 sent a ${frame.length}-byte reply, which is too short to be a packet.`, 'protocol')
  if (frame[0] !== ESP.DIR_RESPONSE) throw new FlashError(`The ESP32 answered with direction ${frame[0]}, not a reply.`, 'protocol')
  const size = (frame[2] ?? 0) | ((frame[3] ?? 0) << 8)
  const value = (((frame[4] ?? 0) | ((frame[5] ?? 0) << 8) | ((frame[6] ?? 0) << 16) | ((frame[7] ?? 0) << 24)) | 0) >>> 0
  const rest = Array.from(frame).slice(8)
  const status = rest.length ? (rest[rest.length - 1] ?? 0) : 0
  return { op: frame[1] ?? 0, size, value, body: Uint8Array.from(rest.slice(0, Math.max(0, rest.length - 1))), status }
}

const le32 = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff]

/** SLIP over a Wire: send a command, wait for its reply */
class EspLink {
  constructor(
    private readonly port: Port,
    private readonly w: Wire,
    private readonly timeoutMs: number,
  ) {}

  async send(op: number, payload: ArrayLike<number> = []): Promise<void> {
    await this.port.write(slipEncode(espCommand(op, payload)))
  }

  async recv(label: string, timeoutMs = this.timeoutMs): Promise<EspReply> {
    const bytes: number[] = []
    for (;;) {
      const b = (await this.w.read(1, label, timeoutMs))[0] ?? ESP.SLIP_END
      if (b === ESP.SLIP_END) {
        if (bytes.length) break
        continue
      }
      bytes.push(b)
    }
    const frames = slipDecode(Uint8Array.from([...bytes, ESP.SLIP_END]))
    const frame = frames[0]
    if (!frame) throw new FlashError(`The ESP32's reply to "${label}" was empty.`, 'protocol')
    return espParse(frame)
  }

  async command(op: number, payload: ArrayLike<number>, label: string, timeoutMs = this.timeoutMs): Promise<EspReply> {
    this.w.flush()
    await this.send(op, payload)
    return this.recv(label, timeoutMs)
  }
}

/** the classic esptool reset: DTR drives IO0, RTS drives EN */
async function espBootloaderReset(port: Port, sleep: (ms: number) => Promise<void>): Promise<boolean> {
  if (!port.setSignals) return false
  try {
    await port.setSignals({ dtr: false, rts: true })
    await sleep(100)
    await port.setSignals({ dtr: true, rts: false })
    await sleep(50)
    await port.setSignals({ dtr: false, rts: false })
    return true
  } catch {
    return false
  }
}

export async function espHardReset(port: Port, sleep: (ms: number) => Promise<void> = realSleep): Promise<void> {
  if (!port.setSignals) return
  try {
    await port.setSignals({ dtr: false, rts: true })
    await sleep(120)
    await port.setSignals({ dtr: false, rts: false })
  } catch {
    /* the port may already be gone */
  }
}

/** split an image into ROM write blocks, padding each to a multiple of four with 0xFF */
export function espBlocks(image: FlashImage, block = ESP.BLOCK): Uint8Array[] {
  const out: Uint8Array[] = []
  for (let off = 0; off < image.bytes.length; off += block) {
    const slice = image.bytes.subarray(off, Math.min(off + block, image.bytes.length))
    const pad = (4 - (slice.length % 4)) % 4
    const data = new Uint8Array(slice.length + pad).fill(0xff)
    data.set(slice)
    out.push(data)
  }
  return out
}

/**
 * Flash an ESP32 through its ROM loader (no stub): reset into the bootloader, SYNC, check the chip
 * magic, FLASH_BEGIN (the erase), FLASH_DATA per 1 KiB block, FLASH_END.
 */
export async function uploadEsp32(port: Port, image: FlashImage, plan: FlashPlan, o: UploadOptions = {}): Promise<UploadResult> {
  const log = o.onLog ?? (() => undefined)
  const progress = o.onProgress ?? (() => undefined)
  const sleep = o.sleep ?? realSleep
  const w = new Wire(port, { timeoutMs: o.timeoutMs ?? 3000 })
  const link = new EspLink(port, w, o.timeoutMs ?? 3000)
  const check = () => {
    if (o.cancelled?.()) throw new FlashError('Upload stopped.', 'cancel')
  }
  if (plan.kind !== 'esp32') throw new FlashError(`${plan.chip} is not an ESP32, so it cannot use the ROM loader protocol.`, 'unsupported')
  const offset = plan.offset ?? 0
  if (image.start !== 0) throw new FlashError(`This image starts at 0x${image.start.toString(16)}; pick the merged .bin that starts at 0x0.`, 'hex')

  try {
    progress({ phase: 'sync', done: 0, total: 1 })
    log('Pulling EN and IO0 to put the ESP32 into its bootloader…')
    const canReset = await espBootloaderReset(port, sleep)
    if (!canReset) log('This port cannot toggle DTR/RTS: hold BOOT, tap RESET, let go of BOOT, then press Upload.', 'warn')
    await sleep(80)

    let synced = false
    for (let i = 0; i < 10 && !synced; i++) {
      check()
      const payload = [0x07, 0x07, 0x12, 0x20, ...new Array<number>(32).fill(0x55)]
      try {
        const r = await link.command(ESP.SYNC, payload, 'syncing with the bootloader', 400)
        synced = r.status === 0 && r.op === ESP.SYNC
      } catch {
        await sleep(120)
      }
    }
    if (!synced)
      throw new FlashError(
        'The ESP32 did not answer.',
        'protocol',
        canReset
          ? 'Hold the BOOT button, tap RESET, let go of BOOT, then press Upload again.'
          : 'Hold BOOT while you plug the board in, then press Upload again.',
      )
    log('Bootloader answered the sync.', 'ok')
    progress({ phase: 'sync', done: 1, total: 1 })

    check()
    const reg = await link.command(ESP.READ_REG, le32(ESP.CHIP_DETECT_REG), 'reading the chip type')
    const magic = reg.value >>> 0
    const name = espChipName(magic) ?? `an unknown chip (0x${magic.toString(16).padStart(8, '0')})`
    if (plan.magic != null && magic !== plan.magic)
      throw new FlashError(`Wrong board — the chip says ${name}, not ${plan.chip}.`, 'wrong-board', 'Pick the board that is actually plugged in.')
    log(`Chip detect register says ${name}.`, 'ok')

    const blocks = espBlocks(image)
    // esptool pads the image to a whole number of 4-byte words before it starts, and the ROM erases
    // exactly the size it is given, so the padded length is what goes in the command
    const padded = blocks.reduce((n, b) => n + b.length, 0)
    check()
    progress({ phase: 'erase', done: 0, total: 1 })
    log(`Erasing ${padded} bytes at 0x${offset.toString(16)}… this is the slow part.`)
    const begin = await link.command(ESP.FLASH_BEGIN, [...le32(padded), ...le32(blocks.length), ...le32(ESP.BLOCK), ...le32(offset)], 'starting the flash', 60000)
    if (begin.status !== 0) throw new FlashError(`The ESP32 refused to start flashing (status ${begin.status}).`, 'protocol')
    log('Flash erased and ready.', 'ok')
    progress({ phase: 'erase', done: 1, total: 1 })

    for (let i = 0; i < blocks.length; i++) {
      check()
      const data = blocks[i] as Uint8Array
      const sum = espChecksum(data)
      const reply = await link.command(ESP.FLASH_DATA, [...le32(data.length), ...le32(i), ...le32(0), ...le32(0), ...Array.from(data), ...le32(sum)], `writing block ${i + 1}`, 5000)
      if (reply.status !== 0) throw new FlashError(`The ESP32 rejected block ${i + 1} (status ${reply.status}).`, 'protocol', 'Check the USB cable and try again.')
      progress({ phase: 'program', done: i + 1, total: blocks.length })
      if (i % 16 === 0) await sleep(0)
    }
    log(`The ROM loader checked the checksum of all ${blocks.length} blocks.`, 'ok')

    check()
    const end = await link.command(ESP.FLASH_END, le32(0), 'finishing the flash', 10000)
    if (end.status !== 0) throw new FlashError(`The ESP32 did not accept the end of the flash (status ${end.status}).`, 'protocol')
    progress({ phase: 'done', done: 1, total: 1 })
    log('Flash finished and the board was released to start your program.', 'ok')
    return {
      bytes: image.bytes.length,
      verified: `the ROM loader accepted all ${blocks.length} block checksums and reported the flash done`,
      chip: name,
    }
  } catch (e) {
    await espHardReset(port, sleep)
    if (e instanceof FlashError && e.code === 'cancel') log('Stopped and reset the board. The image on it is incomplete, so flash it again before you rely on it.', 'warn')
    throw e
  }
}

/** flash whatever `plan.kind` says, or explain why it cannot be done */
export async function upload(port: Port, image: FlashImage, plan: FlashPlan, o: UploadOptions = {}): Promise<UploadResult> {
  if (plan.kind === 'avr') return uploadAvr(port, image, plan, o)
  if (plan.kind === 'esp32') return uploadEsp32(port, image, plan, o)
  throw new FlashError(`Rootwire cannot flash a ${plan.chip} over a serial port.`, 'unsupported', plan.notes[0] ?? '')
}

/** "12.3 kB", "1.4 MB" — for the size line */
export function bytesLabel(n: number): string {
  if (n < 1000) return `${n} bytes`
  if (n < 1000 * 1000) return `${(n / 1000).toFixed(1)} kB`
  return `${(n / (1000 * 1000)).toFixed(1)} MB`
}
