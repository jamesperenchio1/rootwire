// M3b: press play. Backyard + Auto-water kit -> play at 1 h/s -> the feed logs a pump run, the bed gets wetter,
// water flows in the pipe. Saves screenshots (desktop + phone) incl. a mid-watering frame.
const L = require('./lib.cjs')

const OUT = process.env.SHOTS || '/tmp/claude-0/s/609852314683/scratchpad/shots/m3b'
process.env.SHOTS = OUT

const snap = (page) => page.evaluate(() => window.__play.getState().snap)

async function setup(page) {
  await L.openGarden(page, 'backyard')
  // an auto-water kit on the first big raised bed, through the real Inspector button
  const bedId = await page.evaluate(() => window.__garden.getState().garden.items.find((i) => i.thing === 'raised-bed-xl').id)
  await page.evaluate((id) => window.__garden.getState().select(id), bedId)
  await page.getByRole('button', { name: /Auto-water this bed/ }).click()
  await page.waitForTimeout(800)
  return bedId
}

/** jump the sim clock to a local time today ("08:00") */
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
  await L.shot(page, `${label}-0-kit-added`)

  // 1. the play bar is there, big, and idle
  const toggle = page.getByTestId('play-toggle')
  L.check(await toggle.isVisible(), 'play button is visible')
  L.check(/Play/.test(await toggle.innerText()), 'it says Play')
  await page.keyboard.press('Escape')

  // 2. press play with the real mouse/finger
  await toggle.click()
  await page.waitForFunction(() => window.__play.getState().snap, null, { timeout: 60000 })
  L.check(true, 'first snapshot arrived')
  await clockTo(page, '07:30')
  await page.waitForTimeout(500)
  // speed pill: 1 h/s
  await page.locator('[data-speed="3600"]').click()
  L.check((await page.evaluate(() => window.__sim.getState().speed)) === 3600, 'speed pill sets 1 hour per second')
  // make the bed thirsty so the auto-water rule fires soon
  await page.evaluate((id) => window.__sim.getState().poke(id, { moisture: 22 }), bedId)
  L.check(await page.getByTestId('play-clock').isVisible(), 'clock, date and day count are shown')
  L.check(await page.getByTestId('play-weather').isVisible(), 'weather chip is shown')
  await L.shot(page, `${label}-1-playing`)

  // 3. wait for a pump run, flows > 0 and the bed moisture to rise
  let first
  let sawFlow = false
  let sawPump = false
  let peak = 0
  let shotWater = false
  const t0 = Date.now()
  while (Date.now() - t0 < 90000) {
    const s = await snap(page)
    if (!s) {
      await page.waitForTimeout(200)
      continue
    }
    const m = s.items[bedId]?.moisture
    if (first === undefined && m !== undefined) first = m
    peak = Math.max(peak, m ?? 0)
    const flowing = Object.values(s.flows).some((f) => f > 0)
    if (flowing) sawFlow = true
    const pumpOn = Object.entries(s.items).some(([, v]) => v.on && v.flowLpm !== undefined)
    if (pumpOn) sawPump = true
    if (flowing && !shotWater) {
      shotWater = true
      await page.waitForTimeout(250)
      await L.shot(page, `${label}-2-watering`)
    }
    const ran = await page.evaluate(() => window.__sim.getState().log.some((e) => /pump ran|ran \d+/i.test(e.text)))
    if (ran && sawFlow && peak > first + 1) break
    await page.waitForTimeout(250)
  }
  const log = await page.evaluate(() => window.__sim.getState().log.map((e) => e.clock + ' ' + e.text))
  console.log('   log tail:', log.slice(-6))
  L.check(sawFlow, 'a pipe carried water (flows > 0)')
  L.check(sawPump, 'a pump was switched on')
  L.check(log.some((e) => /ran/i.test(e)), 'the event feed logs a pump run')
  L.check(peak > first, `the bed got wetter (${Math.round(first)}% -> ${Math.round(peak)}%)`)
  await page.getByTestId('event-feed-toggle').click()
  L.check(await page.getByTestId('event-list').isVisible(), 'event list opens')
  await L.shot(page, `${label}-3-feed-open`)

  // 4. a gauge floats over a sensor
  L.check((await page.getByTestId('gauge').count()) > 0, 'floating gauges are on screen')

  // 5. tap an event: selects the item and flies there
  const clickable = page.locator('[data-testid="event-list"] button:not([disabled])').first()
  if (await clickable.count()) {
    await clickable.click()
    await page.waitForTimeout(1500)
    L.check(!!(await page.evaluate(() => window.__garden.getState().selected)), 'tapping an event selects its item')
    L.check((await page.getByTestId('live-stats').count()) > 0, 'Inspector shows live numbers')
    await L.shot(page, `${label}-4-event-fly`)
  }

  // 6. what-if: heavy rain
  await page.getByRole('button', { name: /What if/ }).click()
  await page.getByRole('button', { name: /Make it rain/ }).click()
  await page.waitForTimeout(1500)
  L.check((await snap(page)).weather.rainMmH > 1, 'what-if: it rains')
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.__garden.getState().select(undefined))
  await page.waitForTimeout(800)
  await L.shot(page, `${label}-5-rain`)

  // 7. pause and reset
  await page.getByTestId('play-toggle').click()
  await page.waitForTimeout(400)
  L.check(!(await page.evaluate(() => window.__sim.getState().running)), 'pause stops the clock')
  await L.finish(browser, errors, `play-${label}`)
}

const which = process.argv[2] || 'desktop'
if (which === 'phone') run('phone', L.PHONE, true)
else run('desktop', L.DESKTOP, false)
