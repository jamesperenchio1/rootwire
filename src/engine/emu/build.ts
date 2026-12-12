import type { EmuHub } from './hub'
import type { EmuProgram } from './types'

/** where the MicroPython image for the Pico is served from (see scripts/fetch-emu-assets.mjs) */
export const PICO_UF2_URL = '/emu/rp2-pico.uf2'

/** make a hub for some programs (loads the emulator code and the MicroPython image only when they are needed) */
export async function buildHub(programs: EmuProgram[], o: { origin?: string } = {}): Promise<EmuHub> {
  const { EmuHub: Hub } = await import('./hub')
  let uf2: Uint8Array | undefined
  if (programs.some((p) => p.kind === 'rp2040')) {
    const base = o.origin ?? (typeof self !== 'undefined' && self.location ? self.location.origin : '')
    const res = await fetch(`${base}${PICO_UF2_URL}`)
    if (!res.ok) throw new Error('The MicroPython image for the Pico was not found. Run "pnpm assets" to download it.')
    uf2 = new Uint8Array(await res.arrayBuffer())
  }
  return new Hub(programs, { uf2 })
}
