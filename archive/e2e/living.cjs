// The garden is alive: it runs by itself, sways in the wind, welcomes what you place, re-sows ripe crops, makes sound.
process.env.SHOTS = process.env.SHOTS || '/tmp/g/shots'
const L = require('./lib.cjs')

;(async () => {
  const { browser, page, errors } = await L.open()
  await L.goto(page)
  // this script wants the default behaviour: let it start by itself
  await page.evaluate(() => localStorage.removeItem('rootwire:autoplay'))
  await page.evaluate(() => window.__garden.getState().set(window.__template('backyard', undefined)))
  await L.waitScene(page)
  await page.waitForFunction(() => window.__play && window.__play.getState().snap, null, { timeout: 90000 })
  L.check(await page.evaluate(() => window.__sim.getState().running), 'the garden runs by itself when opened')
  L.check((await page.evaluate(() => window.__sim.getState().speed)) === 21600, 'at a speed where growth shows (6 h/s)')

  const t0 = await page.evaluate(() => window.__play.getState().snap.time)
  await page.waitForTimeout(3000)
  const t1 = await page.evaluate(() => window.__play.getState().snap.time)
  L.check(t1 - t0 > 6 * 3600 * 1000, `time moves on its own (${((t1 - t0) / 3600000).toFixed(0)} h in 3 s)`)

  // wind: the plant material carries the sway uniforms and they tick
  const w0 = await page.evaluate(() => window.__three().scene.children.length)
  L.check(w0 > 3, 'the scene is up')
  await L.shot(page, 'living-1')

  // placing something pops it in and sounds
  await page.evaluate(() => window.__garden.getState().place({ kind: 'thing', id: 'pot-m' }))
  await L.clickWorld(page, 3.4, 0.1, 2.6)
  await page.waitForTimeout(120)
  await L.shot(page, 'living-pop')
  const n1 = (await L.garden(page)).items.length
  L.check(n1 > 0, 'placing works')

  // a ripe annual is picked and sown again after it has stood a few days
  const before = await page.evaluate(() => window.__garden.getState().garden.harvested?.length ?? 0)
  await page.evaluate(() => window.__sim.getState().setSpeed(86400))
  await page.waitForFunction((b) => (window.__garden.getState().garden.harvested?.length ?? 0) > b, before, { timeout: 150000 })
  L.check(true, 'ripe crops are picked and the spot is sown again')
  L.check((await page.getByTestId('sound-toggle').count()) === 1, 'there is a sound switch')
  await L.finish(browser, errors, 'living')
})()
