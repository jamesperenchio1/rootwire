// Shared helpers for the Rootwire end-to-end scripts (plain Node + playwright).
const { chromium } = require('playwright')
const fs = require('fs')

const BASE = process.env.BASE || 'http://localhost:3300'
const SHOTS = process.env.SHOTS || '/tmp/claude-0/s/609852314683/scratchpad/shots/qa'
fs.mkdirSync(SHOTS, { recursive: true })

const DESKTOP = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }

async function open(opts = {}) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || (require('fs').existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  const ctx = await browser.newContext({
    viewport: opts.viewport || DESKTOP,
    hasTouch: !!opts.touch,
    isMobile: !!opts.touch,
    ...(opts.noGeo ? {} : { geolocation: { latitude: 51.5, longitude: -0.12 }, permissions: ['geolocation'] }),
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 300)))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/wikipedia|wikimedia|ERR_FAILED|ERR_NAME|429|open-meteo|nominatim|Failed to load resource/i.test(m.text())) errors.push('console: ' + m.text().slice(0, 300))
  })
  return { browser, page, errors }
}

async function goto(page, { clean = true } = {}) {
  await page.goto(BASE + '/garden', { waitUntil: 'domcontentloaded', timeout: 120000 })
  if (clean) {
    await page.evaluate(() => indexedDB.databases && indexedDB.databases().then((ds) => ds.forEach((d) => indexedDB.deleteDatabase(d.name))))
    await page.evaluate(() => (localStorage.clear(), localStorage.setItem('rootwire:autoplay', 'off')))
    await page.reload({ waitUntil: 'domcontentloaded' })
  }
  await page.waitForFunction(() => window.__garden, null, { timeout: 120000 })
  await page.waitForTimeout(800)
}

/** open a ready-made garden (skips onboarding) and wait for the 3D scene */
async function openGarden(page, kind = 'backyard') {
  await goto(page)
  await page.evaluate((k) => {
    const s = window.__garden.getState()
    s.set(window.__template(k, undefined))
  }, kind)
  await waitScene(page)
}

async function waitScene(page) {
  await page.waitForFunction(() => window.__three && window.__three().scene.children.length > 3, null, { timeout: 120000 })
  await page.waitForTimeout(2500)
}

const state = (page, fn, arg) => page.evaluate(fn, arg)

/** world point (x,y,z) -> {x,y} in page pixels */
async function toScreen(page, x, y, z) {
  return page.evaluate(
    ([x, y, z]) => {
      const st = window.__three()
      const v = st.camera.position.clone().set(x, y, z).project(st.camera)
      const r = st.gl.domElement.getBoundingClientRect()
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height }
    },
    [x, y, z],
  )
}

/** click a world point with the real mouse */
async function clickWorld(page, x, y, z, opts) {
  const p = await toScreen(page, x, y, z)
  await page.mouse.move(p.x, p.y)
  await page.waitForTimeout(150)
  await page.mouse.click(p.x, p.y, opts)
  return p
}

const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png` })

let failed = 0
function check(cond, msg) {
  if (cond) console.log('  ok   ' + msg)
  else {
    failed++
    console.log('  FAIL ' + msg)
  }
}
const garden = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__garden.getState().garden)))

async function finish(browser, errors, name) {
  const real = errors.filter((e) => !/Download the React DevTools/.test(e))
  check(real.length === 0, `${name}: no console/page errors` + (real.length ? '\n       ' + real.slice(0, 5).join('\n       ') : ''))
  await browser.close()
  console.log(failed ? `\n${name}: ${failed} FAILED` : `\n${name}: all good`)
  process.exit(failed ? 1 : 0)
}

/** every visible button/link must be at least 40px in both directions (phone rule) */
async function smallTargets(page, min = 40) {
  return page.evaluate((min) => {
    const out = []
    document.querySelectorAll('button, a, [role=button], input[type=checkbox], input[type=range]').forEach((el) => {
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none') return
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return
      if (el.closest('[aria-hidden=true]')) return
      if (r.width < min - 0.5 || r.height < min - 0.5) out.push({ t: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) })
    })
    return out
  }, min)
}

function exit(name) {
  console.log(failed ? `\n${name}: ${failed} FAILED` : `\n${name}: all good`)
  process.exit(failed ? 1 : 0)
}
function noErrors(errors, name) {
  check(errors.length === 0, `${name}: no console/page errors` + (errors.length ? '\n       ' + errors.slice(0, 5).join('\n       ') : ''))
}

module.exports = { exit, noErrors, BASE, SHOTS, DESKTOP, PHONE, open, goto, openGarden, waitScene, toScreen, clickWorld, shot, check, garden, finish, state, smallTargets }
