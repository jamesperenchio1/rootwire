import { describe, expect, it } from 'vitest'
import { kitGarden } from '@/lib/blocks/generators/testkit'
import { START, fixedWeather } from '../testkit'
import { SimRunner } from '../runner'
import { compileUnoNode } from './compile.testkit'
import { EmuHub } from './hub'
import { localClock, prepareEmu, withBootClock } from './prepare'

const opts = { seed: 1, startMs: START, weather: { hourly: fixedWeather({ tempC: 20, days: 5 }) }, options: { gardener: false } }

describe('real code inside the engine', () => {
  it('an Uno running the generated sketch waters the bed when the soil is dry (and only at real time)', async () => {
    const { g, bed } = kitGarden('board-uno')
    g.program.mode = 'code'
    const prep = await prepareEmu(g, { startMs: START, compile: compileUnoNode })
    expect(prep.programs).toHaveLength(1)
    expect(prep.notes.join(' ')).toMatch(/runs your sketch for real/)

    const pump = g.items.find((i) => i.thing === 'pump-submersible')?.id as string
    const r = new SimRunner()
    r.load(g, { ...opts, emu: new EmuHub(prep.programs) })
    r.poke(bed, { moisture: 15 })
    r.play(1)
    expect(r.world!.emu?.enabled).toBe(true)

    let pumpRan = false
    let serial = ''
    for (let i = 0; i < 80 && !pumpRan; i++) {
      r.advance(500, 5000)
      const s = r.snapshot()
      serial += (s.serial ?? []).map((c) => c.text).join('')
      if (s.items[pump]?.on) pumpRan = true
    }
    expect(pumpRan).toBe(true)
    expect(serial).toContain('Rootwire garden brain started.')

    // fast speeds hand control back to the rule runner
    r.setSpeed(3600)
    expect(r.world!.emu?.enabled).toBe(false)
    r.setSpeed(1)
    expect(r.world!.emu?.enabled).toBe(true)
  }, 120000)

  it('sets the power-on clock to the garden local time', () => {
    const { g } = kitGarden('board-uno')
    const c = localClock(g, Date.UTC(2026, 5, 10, 6, 30, 15))
    expect(c.clock).toMatch(/^\d\d:\d\d:15$/)
    const out = withBootClock('const uint32_t BOOT_CLOCK = 0UL; // seconds after midnight when you power the board on (00:00)\nconst uint8_t BOOT_WEEKDAY = 0;', '07:30:00', 3)
    expect(out).toContain('27000UL')
    expect(out).toContain('BOOT_WEEKDAY = 3;')
  })
})
