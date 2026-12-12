/**
 * Compile an Arduino sketch to an Uno hex inside Node (tests only). It is the same compiler the browser uses; Node's
 * `fetch` cannot read `file:` URLs, so we give it a tiny wrapper while the compiler asks for its own files.
 */
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export interface Build {
  hex: string
  flashBytes: number
  fitsTarget: boolean
  stderr: string[]
}

type Builder = { buildFirmware: (o: { source: string; sensors?: string[]; assetsBase?: string }) => Promise<Build> }
let builder: Builder | undefined
let base = ''

async function start() {
  if (builder) return
  const req = createRequire(import.meta.url)
  const pkg = dirname(req.resolve('@horang-corp/avr-gcc-wasm/package.json'))
  base = `${pathToFileURL(pkg).href}/`
  const real = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = String(input instanceof Request ? input.url : input)
    if (u.startsWith('file:')) {
      const buf = await readFile(fileURLToPath(u))
      return new Response(buf, { status: 200, headers: { 'content-type': u.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } })
    }
    return real(input, init)
  }) as typeof fetch
  builder = await import(/* @vite-ignore */ pathToFileURL(join(pkg, 'firmware-builder.js')).href)
}

export async function compileUnoNode(source: string, sensors: string[] = []): Promise<Build> {
  await start()
  return (builder as Builder).buildFirmware({ source, assetsBase: base, sensors })
}
