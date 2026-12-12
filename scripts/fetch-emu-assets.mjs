// Prepares the real-code emulators (M4): copies the in-browser AVR compiler out of node_modules into public/avr/ and
// downloads the official MicroPython image for the Pico into public/emu/. Both are gitignored and fetched at build time.
// Fails soft: if something is missing the app still works (the board then runs on the rule runner and says so).
// Set ROOTWIRE_NO_AVR=1 to leave the AVR compiler out (its tools are GPL-3.0+, see public/credits.json).
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const PUB = join(ROOT, 'public')
const UF2 = 'RPI_PICO-20260406-v1.28.0.uf2'
const UF2_URL = `https://micropython.org/resources/firmware/${UF2}`

function avr() {
  if (process.env.ROOTWIRE_NO_AVR) return console.log('avr compiler: skipped (ROOTWIRE_NO_AVR)')
  const src = join(ROOT, 'node_modules', '@horang-corp', 'avr-gcc-wasm')
  const dest = join(PUB, 'avr')
  if (existsSync(join(dest, 'worker.js')) && existsSync(join(dest, 'tools'))) return
  if (!existsSync(src)) return console.warn('avr compiler: package not installed, skipping')
  mkdirSync(dest, { recursive: true })
  for (const f of ['index.js', 'worker.js', 'firmware-builder.js', 'tools', 'assets', 'THIRD_PARTY_NOTICES.md']) cpSync(join(src, f), join(dest, f), { recursive: true })
  console.log('avr compiler -> public/avr')
}

async function pico() {
  const dest = join(PUB, 'emu', 'rp2-pico.uf2')
  if (existsSync(dest)) return
  try {
    const r = await fetch(UF2_URL, { headers: { 'User-Agent': 'rootwire-build/0.1' } })
    if (!r.ok) throw new Error(`${r.status}`)
    mkdirSync(join(PUB, 'emu'), { recursive: true })
    writeFileSync(dest, new Uint8Array(await r.arrayBuffer()))
    console.log('micropython image', UF2)
  } catch (e) {
    console.warn(`micropython image: could not download ${UF2_URL} (${e instanceof Error ? e.message : e}); Pico boards will use the rule runner`)
  }
}

avr()
await pico()
