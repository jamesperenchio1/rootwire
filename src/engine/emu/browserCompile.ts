/** Compile an Arduino sketch for the Uno in the browser (AVR GCC built for WebAssembly, served from /avr by scripts/fetch-emu-assets.mjs). */
import type { Compile } from './prepare'

let busy: Promise<unknown> = Promise.resolve()

export const browserCompile: Compile = (source) => {
  // one build at a time: each one is a fresh worker with its own copy of the compiler in memory
  const run = busy.then(
    () =>
      new Promise<{ hex: string }>((resolve, reject) => {
        const base = `${location.origin}/avr/`
        let w: Worker
        try {
          // a plain URL string on purpose: the bundler must leave this worker alone
          w = new Worker(`${base}worker.js`, { type: 'module' })
        } catch (e) {
          return reject(new Error('The in-browser compiler could not start.'))
        }
        const done = (f: () => void) => {
          w.terminate()
          f()
        }
        w.onmessage = (ev: MessageEvent) => {
          const { ok, result, error } = ev.data as { ok: boolean; result?: { hex: string }; error?: { message: string } }
          done(() => (ok && result ? resolve(result) : reject(new Error(error?.message ?? 'The compiler failed.'))))
        }
        w.onerror = () => done(() => reject(new Error('The compiler could not be loaded. Run "pnpm assets" to fetch it.')))
        w.postMessage({ id: 1, source, sensors: [], assetsBase: base })
      }),
  )
  busy = run.catch(() => undefined)
  return run
}
