// Performance probe (software GL, so numbers are relative): backyard + auto-water kit playing at 1 day/s.
// Frame times, JS heap growth, three.js resource counts (no leaks), draw calls.
process.env.SHOTS = process.env.SHOTS || '/tmp/claude-0/s/609852314683/scratchpad/shots/m3qa'
const L = require('./lib.cjs')
;(async () => {
  const { browser, page, errors } = await L.open({})
  await L.openGarden(page, 'backyard')
  const bedId = await page.evaluate(() => window.__garden.getState().garden.items.find((i) => i.thing === 'raised-bed-xl').id)
  await page.evaluate((id) => window.__garden.getState().select(id), bedId)
  await page.getByRole('button', { name: /Auto-water this bed/ }).click()
  await page.waitForTimeout(800)
  await page.evaluate(() => window.__garden.getState().select(undefined))
  await page.getByTestId('play-toggle').click()
  await page.waitForFunction(() => window.__play.getState().snap, null, { timeout: 90000 })
  await page.locator('[data-speed="86400"]').click()
  const sample = (ms) =>
    page.evaluate(
      (ms) =>
        new Promise((res) => {
          const t0 = performance.now()
          const d = []
          let last = t0
          const info = () => {
            const r = window.__three().gl.info
            return { geometries: r.memory.geometries, textures: r.memory.textures, programs: r.programs?.length ?? 0 }
          }
          const before = info()
          const heap0 = performance.memory ? performance.memory.usedJSHeapSize : 0
          let calls = 0
          const f = (t) => {
            d.push(t - last)
            last = t
            calls = window.__three().gl.info.render.calls
            if (t - t0 < ms) requestAnimationFrame(f)
            else res({ frames: d.length, avg: d.reduce((a, b) => a + b, 0) / d.length, max: Math.max(...d), before, after: info(), heap0, heap1: performance.memory ? performance.memory.usedJSHeapSize : 0, calls })
          }
          requestAnimationFrame(f)
        }),
      ms,
    )
  const a = await sample(15000)
  const b = await sample(15000)
  for (const [n, r] of [['1st 15 s', a], ['2nd 15 s', b]]) console.log(`${n}: ${r.frames} frames, avg ${r.avg.toFixed(0)} ms, worst ${r.max.toFixed(0)} ms, draw calls ${r.calls}, heap ${(r.heap0 / 1e6).toFixed(1)} -> ${(r.heap1 / 1e6).toFixed(1)} MB, geometries ${r.before.geometries}->${r.after.geometries}, textures ${r.before.textures}->${r.after.textures}`)
  const day = await page.evaluate(() => window.__play.getState().snap.day)
  console.log('sim days elapsed:', day)
  L.check(b.after.geometries <= a.after.geometries + 2 && b.after.textures <= a.after.textures + 2, 'no growth in GPU resources while playing (no leak)')
  L.check(b.heap1 - a.heap1 < 40e6 || !b.heap1, 'JS heap did not run away (' + ((b.heap1 - a.heap1) / 1e6).toFixed(1) + ' MB over 15 s)')
  L.noErrors(errors, 'perf')
  await browser.close()
  L.exit('perf')
})()
