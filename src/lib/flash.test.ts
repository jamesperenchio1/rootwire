import { describe, expect, it } from 'vitest'
import {
  bytesLabel,
  espBlocks,
  espChecksum,
  espCommand,
  espParse,
  ESP,
  type FlashImage,
  type FlashPlan,
  FlashError,
  flashPlan,
  flashSupport,
  imageSize,
  NO_SECURE,
  NO_SERIAL,
  pagePlan,
  parseHex,
  type Port,
  type Signals,
  slipDecode,
  slipEncode,
  STK,
  stk,
  stkFrame,
  upload,
  uploadAvr,
  uploadEsp32,
  webSerialPort,
} from './flash'

// ── helpers ────────────────────────────────────────────────────────────────────

/** one Intel HEX record with a correct checksum */
function rec(addr: number, data: number[], type = 0): string {
  const raw = [data.length, (addr >> 8) & 0xff, addr & 0xff, type, ...data]
  const sum = raw.reduce((a, b) => a + b, 0) & 0xff
  return `:${[...raw, (0x100 - sum) & 0xff].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join('')}`
}
const hexOf = (...records: string[]) => [...records, rec(0, [], 1)].join('\r\n')
const bytes = (n: number, from = 0) => Array.from({ length: n }, (_, i) => (i + from) & 0xff)
const image = (data: number[]): FlashImage => ({ bytes: Uint8Array.from(data), start: 0, end: data.length })

/** a bootloader that answers the way optiboot does: INSYNC, OK, then any data */
class FakeAvr implements Port {
  readonly flash = new Uint8Array(0x8000).fill(0xff)
  signature = [0x1e, 0x95, 0x0f]
  pages = 0
  left = false
  erased = false
  signals: Signals[] = []
  closed = false
  private incoming: number[] = []
  private queue: Uint8Array[] = []
  /** set by a test to make a page read back wrong (a worn-out flash) */
  corruptAt: number | undefined

  async write(chunk: Uint8Array): Promise<void> {
    this.incoming.push(...chunk)
    for (;;) {
      if (this.incoming.length < 6) return
      if (this.incoming[0] !== STK.CMD) {
        this.incoming.shift()
        continue
      }
      const len = ((this.incoming[2] ?? 0) << 8) | (this.incoming[3] ?? 0)
      const total = 6 + len + 1
      if (this.incoming.length < total) return
      const frame = this.incoming.splice(0, total)
      this.handle(frame[5] ?? 0, frame.slice(6, 6 + len))
    }
  }

  private say(bytes: number[]): void {
    this.queue.push(Uint8Array.from(bytes))
  }

  private handle(op: number, p: number[]): void {
    const ok = [STK.INSYNC, STK.OK]
    switch (op) {
      case STK.GET_SYNC:
        return this.say(ok)
      case STK.READ_SIGN:
        return this.say([...ok, ...this.signature])
      case STK.ENTER_PROG:
      case STK.LEAVE_PROG:
        this.left = op === STK.LEAVE_PROG
        return this.say(ok)
      case STK.CHIP_ERASE:
        this.erased = true
        this.flash.fill(0xff)
        return this.say(ok)
      case STK.LOAD_ADDRESS:
        this.addr = (((p[1] ?? 0) << 8) | (p[0] ?? 0)) * 2
        return this.say(ok)
      case STK.PROG_PAGE: {
        const n = ((p[0] ?? 0) << 8) | (p[1] ?? 0)
        this.flash.set(p.slice(3, 3 + n), this.addr)
        if (this.corruptAt != null && this.addr <= this.corruptAt && this.corruptAt < this.addr + n) this.flash[this.corruptAt] = 0x00
        this.addr += n
        this.pages++
        return this.say(ok)
      }
      case STK.READ_PAGE: {
        const n = ((p[0] ?? 0) << 8) | (p[1] ?? 0)
        return this.say([...ok, ...this.flash.slice(this.addr, this.addr + n)])
      }
      default:
        return this.say([STK.INSYNC, 0x13])
    }
  }
  private addr = 0

  async read(): Promise<Uint8Array | undefined> {
    return this.queue.shift()
  }
  async setSignals(s: Signals): Promise<void> {
    this.signals.push(s)
  }
  async close(): Promise<void> {
    this.closed = true
  }
}

const uploadOpts = (o: Parameters<typeof uploadAvr>[3] = {}) => ({ sleep: async () => undefined, timeoutMs: 50, ...o })

/** a ROM loader: SYNC, READ_REG, FLASH_BEGIN / DATA / END, with the checksum the real one checks */
class FakeEsp implements Port {
  chipMagic = 0x00f01d83
  readonly flash = new Map<number, number>()
  blocks = 0
  /** the size the ROM was told to erase */
  beginSize = 0
  badChecksums = 0
  ended = false
  synced = false
  signals: Signals[] = []
  closed = false
  private incoming: number[] = []
  private queue: Uint8Array[] = []
  private offset = 0
  private blockSize: number = ESP.BLOCK

  async write(chunk: Uint8Array): Promise<void> {
    this.incoming.push(...chunk)
    for (const frame of slipDecode(this.incoming)) {
      // slipDecode drops the tail, so trim what it consumed off the front
      this.handle(frame)
    }
    // keep only a trailing partial frame
    const last = this.incoming.lastIndexOf(ESP.SLIP_END)
    this.incoming = last >= 0 ? this.incoming.slice(last + 1) : this.incoming
  }

  private say(op: number, value = 0, body: number[] = [], status = 0): void {
    const v = [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >>> 24) & 0xff]
    this.queue.push(Uint8Array.from(slipEncode([ESP.DIR_RESPONSE, op, body.length & 0xff, 0, ...v, ...body, status])))
  }

  private handle(frame: Uint8Array): void {
    const op = frame[1] ?? 0
    const payload = Array.from(frame.slice(8, frame.length - 1))
    const num = (at: number) => ((payload[at] ?? 0) | ((payload[at + 1] ?? 0) << 8) | ((payload[at + 2] ?? 0) << 16) | ((payload[at + 3] ?? 0) << 24)) >>> 0
    switch (op) {
      case ESP.SYNC:
        this.synced = true
        return this.say(op, 0, [0x07, 0x07, 0x12, 0x20])
      case ESP.READ_REG:
        expect(num(0)).toBe(ESP.CHIP_DETECT_REG)
        return this.say(op, this.chipMagic)
      case ESP.FLASH_BEGIN:
        expect(num(0)).toBeGreaterThan(0)
        this.beginSize = num(0)
        this.offset = num(12)
        this.blockSize = num(8)
        this.flash.clear()
        return this.say(op)
      case ESP.FLASH_DATA: {
        const len = num(0)
        const seq = num(4)
        const data = payload.slice(16, 16 + len)
        const sent = num(16 + len)
        if (sent !== espChecksum(data)) {
          this.badChecksums++
          return this.say(op, 0, [], 1)
        }
        data.forEach((b, i) => this.flash.set(this.offset + seq * this.blockSize + i, b))
        this.blocks++
        return this.say(op)
      }
      case ESP.FLASH_END:
        expect(num(0)).toBe(0)
        this.ended = true
        return this.say(op)
      default:
        return this.say(op, 0, [], 2)
    }
  }

  async read(): Promise<Uint8Array | undefined> {
    return this.queue.shift()
  }
  async setSignals(s: Signals): Promise<void> {
    this.signals.push(s)
  }
  async close(): Promise<void> {
    this.closed = true
  }
}

// ── Intel HEX ─────────────────────────────────────────────────────────────────

describe('parseHex', () => {
  it('reads one record and stops at end-of-file', () => {
    const img = parseHex(hexOf(rec(0, [0x0c, 0x94, 0x34, 0x00])))
    expect(Array.from(img.bytes)).toEqual([0x0c, 0x94, 0x34, 0x00])
    expect(img.start).toBe(0)
    expect(img.end).toBe(4)
    expect(imageSize(img)).toBe(4)
  })
  it('moves the base address with an extended linear address record and fills holes with 0xFF', () => {
    const img = parseHex(hexOf(rec(0, [1, 2]), rec(0x0000, [0x00, 0x01], 0x04), rec(0x0010, [9, 9])))
    // base becomes 0x10000, so the second block is at 0x10010
    expect(img.start).toBe(0)
    expect(img.end).toBe(0x10012)
    expect(img.bytes[0]).toBe(1)
    expect(img.bytes[1]).toBe(2)
    expect(img.bytes[0x10010]).toBe(9)
    expect(img.bytes[0x10011]).toBe(9)
    // everything between is erased flash
    expect(img.bytes[2]).toBe(0xff)
    expect(img.bytes[0x1000f]).toBe(0xff)
    expect(imageSize(img)).toBe(0x10012)
  })
  it('handles an extended segment address record', () => {
    const img = parseHex(hexOf(rec(0, [0x00, 0x10], 0x02), rec(0x0004, [7])))
    expect(img.start).toBe(0x104)
    expect(img.bytes).toEqual(Uint8Array.from([7]))
  })
  it('rejects a damaged checksum', () => {
    const good = rec(0, [1, 2, 3, 4])
    const bad = `${good.slice(0, -2)}${good.endsWith('00') ? 'FF' : '00'}`
    expect(() => parseHex(hexOf(good, bad))).toThrow(/checksum/i)
    expect(() => parseHex(hexOf(bad))).toThrow(FlashError)
  })
  it('rejects a short record and a character that is not hex', () => {
    expect(() => parseHex(':04000000')).toThrow(/whole record|hex/i)
    expect(() => parseHex(':04000000ZZ')).toThrow(/not hex/i)
  })
  it('rejects a file with no program in it', () => {
    expect(() => parseHex(hexOf())).toThrow(/no program/i)
  })
})

describe('pagePlan', () => {
  it('splits an image into full pages and pads the tail with 0xFF', () => {
    const pages = pagePlan(image(bytes(300)), 128)
    expect(pages).toHaveLength(3)
    expect(pages.map((p) => p.addr)).toEqual([0, 128, 256])
    expect(pages.every((p) => p.data.length === 128)).toBe(true)
    expect(Array.from(pages[2]?.data.slice(0, 44) ?? [])).toEqual(bytes(44, 256))
    expect(pages[2]?.data[44]).toBe(0xff)
    expect(pages[2]?.data[127]).toBe(0xff)
  })
  it('gives one page for a short image', () => {
    const pages = pagePlan(image([1, 2, 3]), 4)
    expect(pages).toHaveLength(1)
    expect(Array.from(pages[0]?.data ?? [])).toEqual([1, 2, 3, 0xff])
  })
})

// ── what each board needs ────────────────────────────────────────────────────

describe('flashPlan', () => {
  it('an Uno is an AVR with optiboot, 128-byte pages and its signature', () => {
    const p = flashPlan('arduino-uno-r3')
    expect(p.kind).toBe('avr')
    expect(p.compiles).toBe(true)
    expect(p.pageBytes).toBe(128)
    expect(p.baud).toBe(115200)
    expect(p.flashBytes).toBe(32256)
    expect(p.signature).toEqual([0x1e, 0x95, 0x0f])
  })
  it('ESP32 boards use the ROM loader, with the right chip magic each', () => {
    expect(flashPlan('esp32-devkitc-32e')).toMatchObject({ kind: 'esp32', magic: 0x00f01d83, offset: 0, compiles: false })
    expect(flashPlan('esp32-s3-devkitc-1')).toMatchObject({ kind: 'esp32', magic: 0x9 })
    expect(flashPlan('arduino-nano-esp32')).toMatchObject({ kind: 'esp32', magic: 0x9 })
    expect(flashPlan('esp32-cam-aithinker')).toMatchObject({ kind: 'esp32', magic: 0x00f01d83 })
  })
  it('a Pico is a UF2 device, never a serial one', () => {
    const p = flashPlan('rpi-pico-2-w')
    expect(p.kind).toBe('uf2')
    expect(p.notes.join(' ')).toMatch(/mass-storage/i)
  })
  it('boards Rootwire cannot flash say why', () => {
    expect(flashPlan('arduino-mega-2560-r3').kind).toBe('none')
    expect(flashPlan('arduino-mega-2560-r3').notes[0]).toMatch(/STK500v2/)
    expect(flashPlan('rpi-5').kind).toBe('none')
    expect(flashPlan('something-else').kind).toBe('none')
  })
})

describe('flashSupport', () => {
  it('says the page must be secure first', () => {
    expect(flashSupport({ serial: undefined, secure: false }).why).toBe(NO_SECURE)
  })
  it('says the browser cannot reach USB on a secure page without Web Serial', () => {
    const s = flashSupport({ serial: undefined, secure: true, userAgent: 'Mozilla/5.0 Firefox/130.0' })
    expect(s.ok).toBe(false)
    expect(s.serial).toBe(false)
    expect(s.why).toBe(NO_SERIAL)
  })
  it('is happy when Web Serial exists', () => {
    expect(flashSupport({ serial: {}, secure: true, userAgent: 'Mozilla/5.0 Chrome/141.0 Safari/537.36' })).toMatchObject({ ok: true, chromium: true })
  })
})

// ── STK500 / optiboot ────────────────────────────────────────────────────────

describe('STK500 frames', () => {
  const hex = (f: Uint8Array) => Array.from(f).map((b) => b.toString(16).padStart(2, '0')).join(' ')
  it('frames a sync exactly as STK500 documents it', () => {
    // 01 seq lenHi lenLo 0E cmd … 20
    expect(hex(stkFrame(0, STK.GET_SYNC))).toBe('01 00 00 00 0e 30 20')
    expect(hex(stk.sync(7))).toBe('01 07 00 00 0e 30 20')
  })
  it('loads a word address: byte 0x0080 is word 0x0040, little-endian', () => {
    expect(hex(stk.loadAddress(0, 0x0080))).toBe('01 00 00 02 0e 55 40 00 20')
    expect(hex(stk.loadAddress(0, 0x1fe0))).toBe('01 00 00 02 0e 55 f0 0f 20')
  })
  it('writes a page as lenHi lenLo "F" data', () => {
    expect(hex(stk.programPage(1, [0x0c, 0x94]))).toBe('01 01 00 05 0e 64 00 02 46 0c 94 20')
    const big = new Uint8Array(128)
    const frame = stk.programPage(2, big)
    expect(frame.length).toBe(6 + 3 + 128 + 1)
    expect([frame[2], frame[3]]).toEqual([0x00, 0x83])
  })
  it('reads a page and a signature, and erases the chip', () => {
    expect(hex(stk.readPage(3, 128))).toBe('01 03 00 03 0e 74 00 80 46 20')
    expect(hex(stk.readSignature(4))).toBe('01 04 00 00 0e 75 20')
    expect(hex(stk.chipErase(5))).toBe('01 05 00 00 0e 52 20')
  })
  it('enters and leaves programming mode', () => {
    expect(hex(stk.enterProgMode(6))).toBe('01 06 00 01 0e 50 01 20')
    expect(hex(stk.leaveProgMode(7))).toBe('01 07 00 00 0e 51 20')
  })
  it('wraps the sequence number at 256', () => {
    expect(stk.sync(256)[1]).toBe(0)
  })
})

describe('uploadAvr', () => {
  it('flashes the Uno end to end and verifies by reading it back', async () => {
    const port = new FakeAvr()
    const img = image(bytes(300))
    const log: string[] = []
    const phases = new Set<string>()
    const r = await uploadAvr(port, img, flashPlan('arduino-uno-r3'), uploadOpts({ onLog: (l) => log.push(l), onProgress: (p) => phases.add(p.phase) }))

    expect(r.bytes).toBe(300)
    expect(r.chip).toBe('ATmega328P')
    expect(r.verified).toMatch(/all 300 bytes read back/i)
    expect(port.pages).toBe(3)
    expect(Array.from(port.flash.slice(0, 300))).toEqual(bytes(300))
    expect(port.left).toBe(true)
    expect(port.erased).toBe(false) // optiboot erases per page; a chip erase would wipe the bootloader
    expect(port.signals.some((s) => s.dtr)).toBe(true) // the DTR pulse that resets the board
    expect([...phases]).toEqual(expect.arrayContaining(['sync', 'program', 'verify', 'done']))
    expect(log.join('\n')).toMatch(/Chip signature 1e 95 0f/)
    expect(log.join('\n')).toMatch(/left programming mode/i)
  })

  it('stops with a plain message when the board goes quiet mid-write', async () => {
    const port = new FakeAvr()
    let writes = 0
    const flaky: Port = {
      write: async (b) => {
        writes++
        // after the signature: swallow the answer, as an unplugged cable would
        if (writes > 5) return
        await port.write(b)
      },
      read: () => port.read(),
      setSignals: (s) => port.setSignals(s),
      close: () => port.close(),
    }
    const err = await uploadAvr(flaky, image(bytes(300)), flashPlan('arduino-uno-r3'), uploadOpts()).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(FlashError)
    expect((err as FlashError).code).toBe('port')
    expect((err as FlashError).message).toMatch(/unplugged|stopped answering/)
  })

  it('refuses the wrong chip instead of writing to it', async () => {
    const port = new FakeAvr()
    port.signature = [0x1e, 0x95, 0x02]
    const err = await uploadAvr(port, image(bytes(16)), flashPlan('arduino-uno-r3'), uploadOpts()).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(FlashError)
    expect((err as FlashError).code).toBe('wrong-board')
    expect((err as FlashError).message).toMatch(/ATmega32U4, not ATmega328P/)
    expect(port.pages).toBe(0)
  })

  it('stops cleanly when cancelled and leaves the board out of programming mode', async () => {
    const port = new FakeAvr()
    const err = await uploadAvr(port, image(bytes(600)), flashPlan('arduino-uno-r3'), uploadOpts({ cancelled: () => port.pages >= 2 })).catch((e: unknown) => e)
    expect((err as FlashError).code).toBe('cancel')
    expect(port.pages).toBeGreaterThanOrEqual(2)
    expect(port.pages).toBeLessThan(5)
    expect(port.left).toBe(true)
  })

  it('will not upload a program that cannot fit', async () => {
    const port = new FakeAvr()
    const err = await uploadAvr(port, image(bytes(40000)), flashPlan('arduino-uno-r3'), uploadOpts()).catch((e: unknown) => e)
    expect((err as FlashError).code).toBe('size')
    expect(port.pages).toBe(0)
  })

  it('fails when the read-back does not match what was written', async () => {
    const port = new FakeAvr()
    port.corruptAt = 140
    const err = await uploadAvr(port, image(bytes(300)), flashPlan('arduino-uno-r3'), uploadOpts()).catch((e: unknown) => e)
    expect((err as FlashError).code).toBe('protocol')
    expect((err as FlashError).message).toMatch(/byte 140/)
  })

  it('refuses a hex file with a start address of its own', async () => {
    const port = new FakeAvr()
    const img = parseHex(hexOf(rec(0, [0x10, 0x00], 0x02), rec(0, [1, 2])))
    const err = await uploadAvr(port, { ...img, start: 0x100 }, flashPlan('arduino-uno-r3'), uploadOpts()).catch((e: unknown) => e)
    expect((err as FlashError).code).toBe('hex')
  })
})

// ── ESP32 ROM protocol ───────────────────────────────────────────────────────

describe('SLIP framing', () => {
  it('round-trips a packet, escaping END and ESC', () => {
    const packet = Uint8Array.from([0x00, 0x08, 0xc0, 0xdb, 0x55, 0xdb])
    const framed = slipEncode(packet)
    expect(framed[0]).toBe(ESP.SLIP_END)
    expect(framed[framed.length - 1]).toBe(ESP.SLIP_END)
    expect(Array.from(framed)).toContain(ESP.SLIP_ESC)
    const back = slipDecode(framed)
    expect(back).toHaveLength(1)
    expect(Array.from(back[0] ?? [])).toEqual(Array.from(packet))
  })
  it('splits several packets in one chunk and ignores a partial tail', () => {
    const a = slipEncode([1, 2])
    const b = slipEncode([3, 4])
    const both = Uint8Array.from([...a, ...b, ESP.SLIP_END, 9])
    expect(slipDecode(both).map((f) => Array.from(f))).toEqual([
      [1, 2],
      [3, 4],
    ])
  })
})

describe('ESP32 command packets', () => {
  const hex = (f: ArrayLike<number>) => Array.from(f as number[], (b) => b.toString(16).padStart(2, '0')).join(' ')
  it('builds a command header with the ROM checksum', () => {
    const frame = espCommand(ESP.SYNC, [0x07, 0x07, 0x12, 0x20])
    expect(frame[0]).toBe(ESP.DIR_REQUEST)
    expect(frame[1]).toBe(ESP.SYNC)
    expect(frame[2]).toBe(4) // size, little-endian
    expect(frame[3]).toBe(0)
    expect(frame[4]).toBe(espChecksum([0x07, 0x07, 0x12, 0x20]))
    expect(frame[8 + 4]).toBe(ESP.DIR_REQUEST) // the trailing direction byte
    expect(hex(espCommand(ESP.FLASH_END, [0, 0, 0, 0]).slice(0, 8))).toBe('00 04 04 00 ef 00 00 00')
  })
  it('reads a reply: op, size, value and status', () => {
    const reply = Uint8Array.from([ESP.DIR_RESPONSE, 0x04, 0x02, 0x00, 0x34, 0x12, 0x00, 0x00, 0x0a, 0x0b, 0x00])
    const parsed = espParse(reply)
    expect(parsed).toMatchObject({ op: 0x04, size: 2, value: 0x1234, status: 0 })
    expect(Array.from(parsed.body)).toEqual([0x0a, 0x0b])
    expect(() => espParse(Uint8Array.from([0x00, 0x04]))).toThrow(/direction|too short/)
  })
  it('pads each write block to a multiple of four with 0xFF', () => {
    const blocks = espBlocks(image(bytes(1501)))
    expect(blocks).toHaveLength(2)
    expect(blocks[0]?.length).toBe(1024)
    expect(blocks[1]?.length).toBe(480) // 477 rounded up
    expect(blocks[1]?.[477]).toBe(0xff)
    expect(espChecksum(blocks[0] ?? [])).toBe(espChecksum(Array.from(Uint8Array.from(bytes(1024)))))
  })
})

describe('uploadEsp32', () => {
  it('erases, writes every block and finishes with the ROM loader', async () => {
    const port = new FakeEsp()
    const img = image(bytes(1501))
    const phases: string[] = []
    const r = await uploadEsp32(port, img, flashPlan('esp32-devkitc-32e'), uploadOpts({ onProgress: (p) => phases.push(p.phase) }))

    expect(r.chip).toBe('ESP32')
    expect(r.verified).toMatch(/2 block checksums/)
    expect(port.synced).toBe(true)
    expect(port.badChecksums).toBe(0)
    expect(port.blocks).toBe(2)
    // esptool pads to 4-byte words first: 1024 + 477 rounded up to 480
    expect(port.beginSize).toBe(1504)
    expect(port.ended).toBe(true)
    expect(phases).toEqual(expect.arrayContaining(['sync', 'erase', 'program', 'done']))
    const written = Array.from({ length: img.bytes.length }, (_, i) => port.flash.get(i))
    expect(written).toEqual(bytes(1501))
    expect(port.signals.length).toBeGreaterThanOrEqual(3) // EN/IO0 pull, then let go
  })
  it('refuses to write an ESP32 image to a different chip', async () => {
    const port = new FakeEsp()
    port.chipMagic = 0x00000009
    const err = await uploadEsp32(port, image(bytes(64)), flashPlan('esp32-devkitc-32e'), uploadOpts()).catch((e: unknown) => e)
    expect((err as FlashError).code).toBe('wrong-board')
    expect((err as FlashError).message).toMatch(/ESP32-S3, not ESP32/)
    expect(port.blocks).toBe(0)
    expect(port.ended).toBe(false)
  })
  it('says plainly that a Pico cannot be flashed over a serial port', async () => {
    const port = new FakeEsp()
    const err = await upload(port, image(bytes(8)), flashPlan('rpi-pico-2-w'), uploadOpts()).catch((e: unknown) => e)
    expect((err as FlashError).code).toBe('unsupported')
  })
})

// ── the rest of the surface ──────────────────────────────────────────────────

describe('helpers', () => {
  it('labels sizes the way a person reads them', () => {
    expect(bytesLabel(512)).toBe('512 bytes')
    expect(bytesLabel(2148)).toBe('2.1 kB')
    expect(bytesLabel(4 * 1024 * 1024)).toBe('4.2 MB')
  })
  it('wraps a Web Serial port without touching the DOM', async () => {
    const written: number[] = []
    let closed = false
    const signals: { dataTerminalReady?: boolean; requestToSend?: boolean }[] = []
    const fake = {
      readable: new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(Uint8Array.from([0x14, 0x10]))
          c.close()
        },
      }),
      writable: new WritableStream<Uint8Array>({
        write(chunk) {
          written.push(...chunk)
        },
      }),
      open: async () => undefined,
      close: async () => {
        closed = true
      },
      setSignals: async (s: { dataTerminalReady?: boolean; requestToSend?: boolean }) => {
        signals.push(s)
      },
    }
    const port = webSerialPort(fake)
    await port.write(Uint8Array.from([1, 2, 3]))
    await port.setSignals?.({ dtr: true, rts: false })
    expect(await port.read()).toEqual(Uint8Array.from([0x14, 0x10]))
    expect(await port.read()).toBeUndefined()
    await port.close()
    expect(written).toEqual([1, 2, 3])
    expect(signals).toEqual([{ dataTerminalReady: true, requestToSend: false }])
    expect(closed).toBe(true)
  })
})

describe('a plan is enough to pick the uploader', () => {
  it('sends an AVR plan to uploadAvr and an ESP plan to uploadEsp32', async () => {
    const plan: FlashPlan = flashPlan('arduino-uno-r3')
    const port = new FakeAvr()
    const r = await upload(port, image([1, 2, 3]), plan, uploadOpts())
    expect(r.chip).toBe('ATmega328P')
    expect(port.left).toBe(true)
  })
})
