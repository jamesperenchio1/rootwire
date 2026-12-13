// The whole story, mouse-driven (M3 QA). Fresh onboarding -> backyard -> a raised bed -> tomatoes -> "Auto-water this bed"
// -> "Wire it" bench says All good -> Brain editor, change the threshold -> Try it at 1 h/s -> water flows, the bed gets
// wetter, the pump LED lights, the feed says the pump ran, the tank drops -> What if: make it rain -> the pump stops
// because the soil is wet. Then: reload restores the garden and the rules. Desktop and phone.
//   node e2e/story.cjs [desktop|phone]
process.env.SHOTS = process.env.SHOTS || '/tmp/claude-0/s/609852314683/scratchpad/shots/m3qa'
const L = require('./lib.cjs')

const snap = (page) => page.evaluate(() => window.__play.getState().snap)
const click = async (loc, touch) => (touch ? loc.tap() : loc.click())

async function run(label, viewport, touch) {
  console.log(`story (${label})`)
  // desktop: nobody tells the app where they are (first impression: a mild typical day); phone: London (real season)
  const located = !!touch
  const { browser, page, errors } = await L.open({ viewport, touch, })
  const tap = (loc) => click(loc, touch)
  await L.goto(page)

  // 1. onboarding: backyard, empty (no example), open it
  await page.getByText('London, England').first().waitFor({ timeout: 30000 })
  await tap(page.getByRole('button', { name: /Backyard/ }))
  await L.shot(page, `${label}-01-onboarding`)
  await tap(page.getByRole('button', { name: /Open my garden/ }))
  await L.waitScene(page)
  let g = await L.garden(page)
  L.check(g.kind === 'backyard' && g.items.length === 0, 'an empty backyard opens')
  L.check(/London/.test(g.place?.name ?? ''), 'location kept: ' + g.place?.name)
  if (!located) {
    // desktop: forget the place (the first-impression path: nobody said where they are)
    await page.evaluate(() => window.__garden.getState().edit((d) => { d.place = undefined }))
    L.check(!(await L.garden(page)).place, 'no location is set')
  }

  // 2. a raised bed from the Beds & pots tab, tomatoes into it
  await tap(page.getByRole('button', { name: /Beds & pots/ }))
  await tap(page.getByRole('button', { name: /^Raised bed/ }).first())
  await L.clickWorld(page, 0, 0, 0)
  await page.waitForTimeout(500)
  await page.keyboard.press('Escape')
  g = await L.garden(page)
  const bed = g.items.find((i) => i.thing === 'raised-bed')
  L.check(!!bed, 'raised bed placed')
  const bedPos = await page.evaluate((id) => {
    const s = window.__garden.getState().garden
    const it = s.items.find((i) => i.id === id)
    return { ...window.__lib.worldPos(s, it), h: window.__lib.sizeOf(it).h }
  }, bed.id)
  await tap(page.getByRole('button', { name: /^Plants/ }))
  await page.getByPlaceholder('Search plants').fill('tomato')
  await page.waitForTimeout(300)
  await tap(page.getByRole('button', { name: /Tomato/ }).first())
  for (const dx of [-0.4, 0.4]) {
    await L.clickWorld(page, bedPos.x + dx, bedPos.h, bedPos.z)
    await page.waitForTimeout(700)
  }
  await page.keyboard.press('Escape')
  g = await L.garden(page)
  const toms = g.items.filter((i) => i.parent === bed.id && i.plantId)
  L.check(toms.length >= 2, `tomatoes are in the bed (${toms.length})`)
  await L.shot(page, `${label}-02-tomatoes`)

  // the Plants sheet stays open on a desktop: close it so the garden has room
  const closeSheet = page.locator('aside').getByRole('button', { name: 'Close' }).first()
  if (!touch && (await closeSheet.count())) await closeSheet.click()

  // 3. click the bed with the mouse, Inspector offers "Auto-water this bed"
  await L.clickWorld(page, bedPos.x, bedPos.h + 0.02, bedPos.z + 0.25)
  await page.waitForTimeout(500)
  if ((await page.evaluate(() => window.__garden.getState().selected)) !== bed.id) {
    console.log('   (the tap landed on a plant, selecting the bed directly)')
    await page.evaluate((id) => window.__garden.getState().select(id), bed.id)
    await page.waitForTimeout(400)
  }
  const kitBtn = page.getByRole('button', { name: /Auto-water this bed/ })
  L.check(await kitBtn.isVisible(), 'Inspector offers "Auto-water this bed"')
  await tap(kitBtn)
  await page.waitForTimeout(1500)
  g = await L.garden(page)
  const tank = g.items.find((i) => i.thing === 'tank')
  const pump = g.items.find((i) => i.thing === 'pump-submersible')
  const sensor = g.items.find((i) => i.thing === 'sensor-soil')
  const board = g.items.find((i) => i.thing.startsWith('board-'))
  L.check(!!tank && !!pump && !!sensor && !!board, 'kit added a tank, a pump, a soil sensor and a board')
  const litres = await page.evaluate((id) => {
    const t = window.__garden.getState().garden.items.find((i) => i.id === id)
    const s = window.__lib.sizeOf(t)
    return Math.round(60 * ((s.w * s.d * s.h) / (0.5 * 0.35 * 0.4)))
  }, tank.id)
  L.check([60, 120, 200, 500, 1000].includes(litres), `the tank is a real size (${litres} L)`)
  L.check(g.pipes.some((p) => p.to.item === bed.id && /drip/.test(p.kind)), 'a drip line serves the bed')
  await L.shot(page, `${label}-03-kit`)

  // 4. the wiring bench: All good
  await tap(page.getByRole('button', { name: /Wire it/ }).first())
  await page.getByRole('dialog', { name: 'Wiring bench' }).waitFor({ timeout: 30000 })
  await page.waitForTimeout(2000)
  if (touch) {
    const open = page.getByRole('button', { name: /check/i }).first()
    if (await open.count()) await tap(open).catch(() => {})
  }
  const good = await page.getByText('All good').first().isVisible().catch(() => false)
  L.check(good, 'the bench says "All good"')
  await L.shot(page, `${label}-04-bench`)
  await tap(page.getByRole('button', { name: 'Close the bench' }))
  await page.waitForTimeout(500)

  // 5. the Brain editor: change the threshold with the real UI
  await tap(page.getByTestId('brain-auto-water'))
  await page.getByTestId('blockly').waitFor({ timeout: 60000 })
  await page.waitForTimeout(1800)
  if (!(await page.getByTestId('sentences').count())) await tap(page.getByRole('button', { name: /What it does/ }))
  L.check(/below 35%/.test(await page.getByTestId('sentences').innerText()), 'the brain reads "below 35%"')
  const hatId = await page.evaluate(() => {
    const ws = window.__blocks.ws
    const b = ws.getTopBlocks(true).find((x) => x.type === 'rw_when_sensor')
    ws.centerOnBlock(b.id, true)
    return b.id
  })
  await page.waitForTimeout(600)
  const box = await page.evaluate((id) => {
    const ws = window.__blocks.ws
    const f = ws.getBlockById(id).getField('VALUE')
    let r = f.getSvgRoot().getBoundingClientRect()
    const host = document.querySelector('[data-testid=blockly]').getBoundingClientRect()
    const dx = host.x + host.width * 0.6 - (r.x + r.width / 2)
    if (dx < 0) ws.scroll(ws.scrollX + dx, ws.scrollY)
    r = f.getSvgRoot().getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, hatId)
  await page.waitForTimeout(300)
  await page.mouse.click(box.x, box.y)
  await page.waitForTimeout(300)
  await page.keyboard.press('Control+A')
  await page.keyboard.type('40')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1500)
  L.check(/below 40%/.test(await page.getByTestId('sentences').innerText()), 'the read-back follows the new number: below 40%')
  await L.shot(page, `${label}-05-brain`)

  // 6. Try it (desktop) / Play: 1 hour per second
  if (touch) {
    await tap(page.getByTestId('try-it'))
    await page.waitForTimeout(1500)
    L.check((await page.getByTestId('brain-editor').count()) === 0, 'on a phone Try it folds the editor away so you can watch')
  } else {
    await tap(page.getByTestId('try-it'))
  }
  await page.waitForFunction(() => window.__play.getState().snap && window.__sim.getState().running, null, { timeout: 120000 })
  L.check((await page.evaluate(() => window.__sim.getState().speed)) === 3600, 'plays at 1 hour per second')
  // jump to mid-morning so the pictures are in daylight
  await page.evaluate(() => {
    const s = window.__play.getState().snap
    const [ch, cm] = s.clock.split(':').map(Number)
    let d = (10 * 60 - (ch * 60 + cm)) * 60000
    if (d < 0) d += 86400000
    window.__sim.getState().setTime(s.time + d)
  })
  const w0 = (await snap(page)).weather
  console.log(`   weather at the start: ${Math.round(w0.tempC)} C, ${w0.source}`)
  if (!located) L.check(w0.tempC > 6, 'no location: a mild typical day, not a frozen December (' + Math.round(w0.tempC) + ' C)')
  // the world starts the way a first-time user sees it: a typical mild day, no frost, plants fine
  await page.evaluate(
    ([bedId, pumpId, tankId, sensorId]) => {
      const p = (window.__probe = { maxFlow: 0, low: 1e9, rise: 0, pumpOn: false, tankStart: undefined, tankMin: 1, gaugeLow: 1e9, gaugeRise: 0, flowTicks: 0, ran: false, ledOn: false })
      window.__sim.subscribe((s) => {
        const sn = s.snap
        if (!sn) return
        const fl = Math.max(...Object.values(sn.flows), 0)
        p.maxFlow = Math.max(p.maxFlow, fl)
        if (fl > 0) p.flowTicks++
        const m = sn.items[bedId]?.moisture
        if (m !== undefined) {
          p.low = Math.min(p.low, m)
          p.rise = Math.max(p.rise, m - p.low)
        }
        if (sn.items[pumpId]?.on) p.pumpOn = true
        const lv = sn.items[tankId]?.level
        if (lv !== undefined) {
          p.tankStart ??= lv
          p.tankMin = Math.min(p.tankMin, lv)
        }
        const gg = sn.gauges.find((x) => x.item === sensorId)
        if (gg) {
          p.gaugeLow = Math.min(p.gaugeLow, gg.value)
          p.gaugeRise = Math.max(p.gaugeRise, gg.value - p.gaugeLow)
        }
        if (s.log.some((e) => /ran/i.test(e.text))) p.ran = true
      })
    },
    [bed.id, pump.id, tank.id, sensor.id],
  )
  await page.evaluate((id) => window.__sim.getState().poke(id, { moisture: 15 }), bed.id)
  await L.shot(page, `${label}-06-playing`)
  await page.waitForFunction(() => window.__probe.ran && window.__probe.maxFlow > 0 && window.__probe.rise > 1 && window.__probe.gaugeRise > 1, null, { timeout: 150000, polling: 400 })
  const pr = await page.evaluate(() => window.__probe)
  const log = await page.evaluate(() => window.__sim.getState().log.map((e) => e.clock + ' ' + e.text))
  console.log('   feed:', log)
  const frostWarn = log.findIndex((e) => /Frost tonight/.test(e))
  const frostKill = log.findIndex((e) => /killed by frost/.test(e))
  if (!located) L.check(frostKill < 0, 'no plant was killed by frost on the mild day')
  else if (frostKill >= 0) L.check(frostWarn >= 0 && frostWarn < frostKill, 'a frost warning came BEFORE the frost killed anything')
  L.check(pr.maxFlow > 0, `water flows in the pipes (peak ${pr.maxFlow.toFixed(2)} L/min)`)
  L.check(pr.pumpOn, 'the pump LED is on (pump on in the snapshot)')
  L.check(pr.rise > 1, `bed moisture rose (+${pr.rise.toFixed(1)} points from ${Math.round(pr.low)}%)`)
  L.check(pr.gaugeRise > 1, `the moisture gauge rose (+${pr.gaugeRise.toFixed(1)})`)
  L.check(log.some((e) => /ran/i.test(e)), 'the event feed says the pump ran')
  L.check(pr.tankStart !== undefined && pr.tankMin < pr.tankStart - 0.005, `the tank level dropped (${(pr.tankStart * 100).toFixed(0)}% -> ${(pr.tankMin * 100).toFixed(0)}%)`)

  if (!touch) {
    await tap(page.getByTestId('brain-close'))
    await page.waitForTimeout(500)
  }
  // a close look at the water: camera at the bed, freeze when water is flowing
  await page.evaluate(
    ([b, mobile]) => {
      const th = window.__three()
      th.controls.target.set(b.x, 0.2, b.z + 0.4)
      th.camera.position.set(b.x + (mobile ? 0.6 : 1.5), mobile ? 2.4 : 1.6, b.z + (mobile ? 3.4 : 3))
      th.controls.update()
    },
    [bedPos, !!touch],
  )
  await page.waitForTimeout(1500)
  L.check((await page.getByTestId('gauge').count()) > 0, 'floating gauges are on screen')
  await L.shot(page, `${label}-07-watering`)

  // 7. What if: make it rain -> rain shows, the pump stops because the soil is wet
  await page.getByRole('button', { name: /What if/ }).click()
  await tap(page.getByRole('button', { name: /Make it rain/ }))
  await page.waitForFunction(() => window.__play.getState().snap.weather.rainMmH > 1, null, { timeout: 60000 })
  L.check(true, 'what-if: it rains')
  await page.evaluate(() => {
    const th = window.__three()
    th.controls.target.set(0, 0.4, 0)
    th.camera.position.set(3.5, 2.5, 5.5)
    th.controls.update()
  })
  await page.waitForTimeout(2000)
  await L.shot(page, `${label}-08-rain`)
  await page.waitForFunction(() => window.__play.getState().snap.weather.rainMmH < 0.05, null, { timeout: 120000, polling: 500 })
  const after = await page.evaluate(
    ([bedId, pumpId]) => {
      const sn = window.__play.getState().snap
      return { m: sn.items[bedId].moisture, on: !!sn.items[pumpId].on }
    },
    [bed.id, pump.id],
  )
  L.check(after.m > 45, `the rain soaked the bed (${Math.round(after.m)}%)`)
  // a few more sim hours: the pump stays off while the soil is wet
  let ranAfter = false
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(700)
    const s = await page.evaluate((id) => !!window.__play.getState().snap?.items[id]?.on, pump.id)
    ranAfter = ranAfter || s
  }
  L.check(!ranAfter && !after.on, 'the pump does not run: the soil is wet')
  await L.shot(page, `${label}-09-after-rain`)

  // 8. the garden and its rules survive a reload
  await page.getByTestId('play-stop').click()
  await page.waitForTimeout(1500)
  const before = await L.garden(page)
  const rulesBefore = JSON.stringify(before.program.blocks[board.id]?.rules ?? null)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__garden && window.__garden.getState().garden, null, { timeout: 60000 })
  const restored = await L.garden(page)
  L.check(restored.items.length === before.items.length && restored.pipes.length === before.pipes.length && restored.wires.length === before.wires.length, `reload restores the garden (${restored.items.length} items, ${restored.pipes.length} pipes, ${restored.wires.length} wires)`)
  L.check(JSON.stringify(restored.program.blocks[board.id]?.rules ?? null) === rulesBefore && /40/.test(rulesBefore), 'reload restores the rules (threshold 40)')
  L.noErrors(errors, 'story ' + label)
  await browser.close()
}

;(async () => {
  const only = process.argv[2]
  if (only !== 'phone') await run('desktop', L.DESKTOP, false)
  if (only !== 'desktop') await run('phone', L.PHONE, true)
  L.exit('story')
})()
