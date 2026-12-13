// The farm game: start, sow a bed, watch it grow and ripen, sell it, buy land and a crew, and see the crew work.
process.env.SHOTS = process.env.SHOTS || '/tmp/g/shots'
const L = require('./lib.cjs')

const gs = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__game.getState().s)))
const plantsIn = (page) => page.evaluate(() => window.__garden.getState().garden.items.filter((i) => i.thing === 'plant').length)

;(async () => {
  const { browser, page, errors } = await L.open()
  await L.goto(page)
  await page.click('[data-testid=play-game]')
  await L.waitScene(page)
  await page.waitForFunction(() => window.__play.getState().snap, null, { timeout: 90000 })

  console.log('start')
  let s = await gs(page)
  L.check(s.coins === 600, `starts with 600 coins (${s.coins})`)
  L.check((await page.evaluate(() => window.__sim.getState().running)) === true, 'the world is running by itself')
  L.check(s.contracts.length === 3, 'three contracts are on the board')
  await L.shot(page, '1-start')

  console.log('sow')
  // a locked crop is refused with a reason
  await page.evaluate(() => window.__garden.getState().place({ kind: 'plant', id: 'tomato-indeterminate' }))
  await L.clickWorld(page, 0, 0.35, 0)
  L.check((await plantsIn(page)) === 0, 'a crop above your level cannot be sown')
  await page.evaluate(() => window.__garden.getState().place({ kind: 'plant', id: 'lettuce-butterhead' }))
  await L.clickWorld(page, 0, 0.35, 0)
  await page.waitForTimeout(500)
  const n = await plantsIn(page)
  L.check(n >= 6, `one tap sows the whole bed (${n} plants)`)
  s = await gs(page)
  L.check(s.coins < 600 + 80 - 20 && s.coins > 400, `seeds cost coins (${s.coins.toFixed(1)} left)`)
  L.check(s.goal >= 1, 'the first goal is ticked off')
  // plants are dated on the game clock, not the wall clock
  const at = await page.evaluate(() => window.__garden.getState().garden.items.find((i) => i.thing === 'plant').plantedAt)
  const clock = (await gs(page)).clock
  L.check(Math.abs(Date.parse(at) - clock) < 5 * 86400000, `plants carry the game date (${at.slice(0, 10)})`)
  await page.evaluate(() => window.__garden.getState().place(undefined))
  await L.shot(page, '2-sown')

  console.log('grow and sell')
  await page.evaluate(() => window.__game.getState().update((d) => void (d.speed = 259200)))
  await page.evaluate(() => window.__sim.getState().setSpeed(259200))
  await page.waitForFunction(() => window.__play.getState().snap && Object.values(window.__play.getState().snap.items).some((i) => i.stage === 'harvest-ready'), null, { timeout: 120000 })
  await L.shot(page, '3-ripe')
  const before = (await gs(page)).coins
  await page.click('[data-testid=pick-all]')
  await page.waitForTimeout(500)
  s = await gs(page)
  L.check(s.coins > before + 20, `picking sells the crop (${before.toFixed(0)} -> ${s.coins.toFixed(0)})`)
  L.check(s.picked >= 6, `${s.picked} plants picked`)
  L.check((await plantsIn(page)) === 0, 'picked annuals leave the bed')
  L.check(s.xp > 0, 'selling gives XP')
  await L.shot(page, '4-sold')

  console.log('farm panel')
  await page.click('[data-testid=farm-open]')
  L.check((await page.locator('[data-testid=contract]').count()) === 3, 'the Farm panel shows three contracts')
  await page.click('[data-testid=farm-tab-upgrades]')
  await L.shot(page, '5-upgrades')
  await page.click('[data-testid=farm-tab-land]')
  await page.evaluate(() => window.__game.getState().update((d) => void (d.coins = 50000, d.xp = 5000)))
  const w0 = (await L.garden(page)).size.w
  await page.click('[data-testid=buy-land]')
  await page.waitForTimeout(300)
  const w1 = (await L.garden(page)).size.w
  L.check(w1 === w0 + 2, `land makes the plot wider (${w0} -> ${w1})`)

  console.log('crew')
  await page.click('[data-testid=farm-tab-upgrades]')
  await page.click('[data-testid=buy-crew]')
  s = await gs(page)
  L.check(s.up.crew === 1, 'a harvest crew is hired')
  await page.click('[data-testid=buy-replant]')
  s = await gs(page)
  L.check(s.up.replant === 1, 'a replanting crew is hired')
  await page.click('button[aria-label=Close]')
  await page.evaluate(() => window.__garden.getState().place({ kind: 'plant', id: 'arugula' }))
  await L.clickWorld(page, 0, 0.35, 0)
  await page.waitForTimeout(400)
  const sown = await plantsIn(page)
  L.check(sown >= 6, `arugula sown (${sown})`)
  const picked0 = (await gs(page)).picked
  await page.waitForFunction((p0) => window.__game.getState().s.picked >= p0 + 6, picked0, { timeout: 120000 })
  L.check(true, 'the crew picked the first batch without a click')
  await page.waitForTimeout(2500)
  L.check((await plantsIn(page)) >= 6, 'the replanting crew sowed the bed again')
  await L.shot(page, '6-crew')

  await L.finish(browser, errors, 'game')
})()
