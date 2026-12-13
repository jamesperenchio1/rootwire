// Downloads CC0 textures (ambientCG) and the HDRI sky (Poly Haven) into public/ at build time,
// so the repo holds no large binaries. Skips files that already exist.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import sharp from 'sharp'

const OUT = join(import.meta.dirname, '..', 'public')
const TEX = { grass: 'Grass004', soil: 'Ground048', wood: 'Planks037A', concrete: 'Concrete034', gravel: 'Gravel043', paving: 'PavingStones138', bark: 'Bark012', plastic: 'Plastic010', woodfloor: 'WoodFloor051', tiles: 'Tiles107', bricks: 'Bricks076C', marble: 'Marble012', plaster: 'PaintedPlaster017', fabric: 'Fabric030', roof: 'RoofingTiles013A', stone: 'Rock030' }
const MAPS = { Color: 'color', NormalGL: 'normal', Roughness: 'rough' }
const UA = { 'User-Agent': 'rootwire-build/0.1' }

async function get(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: UA })
      if (!r.ok) throw new Error(`${r.status} ${url}`)
      return new Uint8Array(await r.arrayBuffer())
    } catch (e) {
      if (i >= tries) throw e
      await new Promise((res) => setTimeout(res, 2000 * i))
    }
  }
}

async function texture(name, asset) {
  const dest = join(OUT, 'textures', name)
  if (Object.values(MAPS).every((m) => existsSync(join(dest, `${m}.jpg`)))) return
  mkdirSync(dest, { recursive: true })
  const files = unzipSync(await get(`https://ambientcg.com/get?file=${asset}_1K-JPG.zip`))
  for (const [member, data] of Object.entries(files))
    for (const [key, short] of Object.entries(MAPS))
      if (member.endsWith(`_${key}.jpg`)) await sharp(data).resize(512, 512).jpeg({ quality: 82 }).toFile(join(dest, `${short}.jpg`))
  console.log('texture', name)
}

async function hdri(asset = 'kloofendal_48d_partly_cloudy_puresky') {
  const dest = join(OUT, 'hdri', 'sky.hdr')
  if (existsSync(dest)) return
  mkdirSync(join(OUT, 'hdri'), { recursive: true })
  const files = JSON.parse(new TextDecoder().decode(await get(`https://api.polyhaven.com/files/${asset}`)))
  writeFileSync(dest, await get(files.hdri['1k'].hdr.url))
  console.log('hdri', asset)
}

await Promise.all([...Object.entries(TEX).map(([n, a]) => texture(n, a)), hdri()])
