// M3b: press play. Backyard + Auto-water kit -> play at 1 h/s -> the feed logs a pump run, a bed gets wetter,
// water flows in the pipe. Then a close frame mid-watering (water dashes and drips visible), the feed, the Inspector's
// live numbers, a what-if rain. Desktop and phone. Screenshots go to $SHOTS (default .../shots/m3b).
process.env.SHOTS = process.env.SHOTS || '/tmp/claude-0/s/609852314683/scratchpad/shots/m3b'
const L = require('./lib.cjs')

const snap = (page) => page.evaluate(() => window.__play.getState().snap)

async function setup(page) {
  await L.openGarden(page, 'backyard')
  const bedId = await page.evaluate(() => window.__garden.getState().garden.items.find((i) => i.thing === 'raised-bed-xl').id)
  await page.evaluate((id) => window.__garden.getState().select(id), bedId)
  await page.getByRole('button', { name: /Auto-water this bed/ }).click()
  await page.waitForTimeout(800)
  return bedId
}

/** jump the sim clock to a local time (next "HH:MM") */
async function clockTo(page, hhmm) {
  await page.evaluate((hhmm) => {
    const s = window.__play.getState().snap
    const [h, m] = hhmm.split(':').map(Number)
    const [ch, cm] = s.clock.split(':').map(Number)
    let d = (h * 60 + m - (ch * 60 + cm)) * 60000
    if (d < 0) d += 86400000
    window.__sim.getState().setTime(s.time + d)
  }, hhmm)
}

async function run(label, viewport, touch) {
  console.log(`play (${label})`)
  const { browser, page, errors } = await L.open({ viewport, touch })
  const bedId = await setup(page)

  // the kit button turns into "set up" (QA note)
  L.check((await page.getByTestId('kit-done-auto-water').count()) === 1, 'Inspector says auto-watering is set up (button not offered again)')
  L.check((await page.getByRole('button', { name: /Auto-water this bed/ }).count()) === 0, 'no second Auto-water button')
  await L.shot(page, `${label}-0-kit-added`)

  // 1. the play bar: big, tappable, not covering the sheet
  const toggle = page.getByTestId('play-toggle')
  L.check(await toggle.isVisible(), 'play button is visible')
  L.check(/Play/.test(await toggle.innerText()), 'it says Play')
  const box = await toggle.boundingBox()
  L.check(box.height >= 40 && box.width >= 40, `play button is at least 40px (${Math.round(box.width)}x${Math.round(box.height)})`)
  const insp = await page.locator('aside').first().boundingBox()
  if (insp && touch) L.check(box.y + box.height <= insp.y + 2 || box.y >= insp.y + insp.height, 'on a phone the play button does not cover the Inspector sheet')
  await page.evaluate(() => window.__garden.getState().select(undefined))

  // 2. press Play (real click/tap), then use the speed pill
  if (touch) await toggle.tap()
  else await toggle.click()
  await page.waitForFunction(() => window.__play.getState().snap, null, { timeout: 90000 })
  L.check(true, 'first snapshot arrived')
  // watch everything that happens, even between our slow polls (software GL renders about 1 frame a second)
  await page.evaluate((id) => {
    const p = (window.__probe = { maxFlow: 0, low: 1e9, rise: 0, pumpOn: false })
    window.__sim.subscribe((s) => {
      const sn = s.snap
      if (!sn) return
      p.maxFlow = Math.max(p.maxFlow, ...Object.values(sn.flows), 0)
      const m = sn.items[id]?.moisture
      if (m !== undefined) {
        p.low = Math.min(p.low, m)
        p.rise = Math.max(p.rise, m - p.low)
      }
      if (Object.values(sn.items).some((v) => v.on && v.flowLpm !== undefined)) p.pumpOn = true
    })
  }, bedId)
  await clockTo(page, '07:30')
  await page.locator('[data-speed="3600"]').click()
  L.check((await page.evaluate(() => window.__sim.getState().speed)) === 3600, 'speed pill sets 1 hour per second')
  await page.evaluate((id) => window.__sim.getState().poke(id, { moisture: 22 }), bedId)
  L.check(await page.getByTestId('play-clock').isVisible(), 'clock, date and day count are shown')
  L.check(await page.getByTestId('play-weather').isVisible(), 'weather chip is shown')
  await L.shot(page, `${label}-1-playing`)

  // 3. let it run: a pump run in the feed, flows > 0, the bed gets wetter
  await page.waitForFunction(() => window.__sim.getState().log.some((e) => /ran/i.test(e.text)) && window.__probe.maxFlow > 0 && window.__probe.rise > 1, null, { timeout: 120000, polling: 500 })
  const pr = await page.evaluate(() => window.__probe)
  const log = await page.evaluate(() => window.__sim.getState().log.map((e) => e.clock + ' ' + e.text))
  console.log('   log tail:', log.slice(-4))
  L.check(pr.maxFlow > 0, `a pipe carried water (peak ${pr.maxFlow.toFixed(2)} L/min)`)
  L.check(pr.pumpOn, 'a pump was switched on')
  L.check(log.some((e) => /ran/i.test(e)), 'the event feed logs a pump run')
  L.check(pr.rise > 1, `the bed got wetter (up ${pr.rise.toFixed(1)} points from ${Math.round(pr.low)}%)`)

  // 4. a close frame in the middle of watering: slow to real time, thirsty bed, camera at the bed, freeze on the first flow
  // real time: a pump run lasts minutes of real time, plenty to take a picture in the middle of it
  // (a fresh run, so the earlier pump runs and their cooldowns are gone)
  await page.getByTestId('play-stop').click()
  await page.getByTestId('play-toggle').click()
  await page.waitForFunction(() => window.__play.getState().snap && window.__sim.getState().running, null, { timeout: 90000 })
  await page.locator('[data-speed="1"]').click()
  await clockTo(page, '09:00')
  await page.waitForTimeout(800)
  const spot = await page.evaluate((id) => {
    const g = window.__garden.getState().garden
    const b = g.items.find((i) => i.id === id)
    return { x: b.x, z: b.z }
  }, bedId)
  await page.evaluate(
    ([id, s, mobile]) => {
      window.__sim.getState().poke(id, { moisture: 18 })
      for (const t of window.__garden.getState().garden.items.filter((i) => i.thing === 'tank')) window.__sim.getState().poke(t.id, { fill: 1 })
      const th = window.__three()
      th.controls.target.set(s.x + 0.2, 0.25, s.z + 0.1)
      th.camera.position.set(s.x + (mobile ? 0.8 : 1.4), mobile ? 2.3 : 1.5, s.z + (mobile ? 3.4 : 3))
      th.controls.update()
    },
    [bedId, spot, !!touch],
  )
  await page.waitForFunction(() => {
    return Object.values(window.__play.getState().snap.flows).some((x) => x > 0)
  }, null, { timeout: 120000, polling: 50 })
  L.check(true, 'a pipe is carrying water right now (snapshot flows > 0)')
  L.check((await page.getByTestId('gauge').count()) > 0, 'floating gauges are on screen')
  await L.shot(page, `${label}-2-watering`)

  // 5. the feed
  await page.getByTestId('event-feed-toggle').click()
  L.check(await page.getByTestId('event-list').isVisible(), 'event list opens')
  await L.shot(page, `${label}-3-feed-open`)

  // 6. tap an event: selects its item and the camera flies there; the Inspector shows live numbers
  const row = page.locator('[data-testid="event-list"] button:not([disabled])').first()
  if (await row.count()) {
    await row.hover()
    if (touch) await row.tap()
    else await row.click()
    await page.waitForTimeout(1800)
    L.check(!!(await page.evaluate(() => window.__garden.getState().selected)), 'tapping an event selects its item')
    L.check((await page.getByTestId('live-stats').count()) > 0, 'Inspector shows live numbers')
    await L.shot(page, `${label}-4-event-fly`)
  } else L.check(false, 'an event with an item to tap')

  // 7. what-if: heavy rain
  await page.getByTestId('event-feed-toggle').click()
  await page.evaluate(() => window.__garden.getState().select(undefined))
  await page.getByRole('button', { name: /What if/ }).click()
  await page.getByRole('button', { name: /Make it rain/ }).click()
  await page.waitForFunction(() => window.__play.getState().snap.weather.rainMmH > 1, null, { timeout: 60000 })
  L.check(true, 'what-if: it rains')
  await page.evaluate(() => {
    const th = window.__three()
    th.controls.target.set(0, 0.5, 0)
    th.camera.position.set(4, 3, 7)
    th.controls.update()
  })
  await page.waitForTimeout(1500)
  await L.shot(page, `${label}-5-rain`)

  // 8. pause, stop
  await page.getByTestId('play-toggle').click()
  await page.waitForTimeout(500)
  L.check(!(await page.evaluate(() => window.__sim.getState().running)), 'pause stops the clock')
  await page.getByTestId('play-stop').click()
  await page.waitForTimeout(500)
  L.check(!(await snap(page)), 'stop goes back to planning')
  await L.finish(browser, errors, `play-${label}`)
}

const which = process.argv[2] || 'desktop'
if (which === 'phone') run('phone', L.PHONE, true)
else run('desktop', L.DESKTOP, false)
