// Plants: place a raised bed from the Beds tab, tap tomato, tap the bed (spaced plants), tap bare ground (auto container).
const L = require('./lib.cjs')

async function wipe(page) {
  await page.evaluate(() => window.__garden.getState().edit((d) => { d.items = []; d.pipes = []; d.wires = [] }))
  await page.waitForTimeout(500)
}
const topItems = (g) => g.items.filter((i) => !i.parent)

;(async () => {
  for (const [label, viewport, touch] of [['desktop', L.DESKTOP, false], ['phone', L.PHONE, true]]) {
    console.log(`plants (${label})`)
    const { browser, page, errors } = await L.open({ viewport, touch })
    await L.openGarden(page, 'backyard')
    await wipe(page)

    // 1. a raised bed from the Beds & pots tab
    await page.getByRole('button', { name: /Beds & pots/ }).click()
    await page.getByRole('button', { name: /^Raised bed/ }).first().click()
    await L.shot(page, `plants-${label}-1-placing-bed`)
    const c0 = await L.toScreen(page, 0, 0, 0)
    L.check((await page.getByRole('button', { name: 'Close' }).count()) === (label === 'phone' ? 0 : 1), 'on a phone the sheet folds away so you can tap the garden')
    await L.clickWorld(page, 0, 0, 0)
    await page.waitForTimeout(500)
    let g = await L.garden(page)
    const bed = topItems(g).find((i) => i.thing === 'raised-bed')
    L.check(!!bed, 'raised bed placed with a tap on the ground')
    if (!bed) { await browser.close(); continue }
    const bedPos = await page.evaluate((id) => { const s = window.__garden.getState().garden; const it = s.items.find((i) => i.id === id); return { ...window.__lib.worldPos(s, it), h: window.__lib.sizeOf(it).h } }, bed.id)
    await page.keyboard.press('Escape')

    // 2. tomato -> bed
    await page.getByRole('button', { name: /^Plants/ }).click()
    await page.getByPlaceholder('Search plants').fill('tomato')
    await page.waitForTimeout(300)
    await page.getByRole('button', { name: /Tomato/ }).first().click()
    for (const dx of [-0.4, 0, 0.4]) {
      await L.clickWorld(page, bedPos.x + dx, bedPos.h, bedPos.z)
      await page.waitForTimeout(400)
    }
    g = await L.garden(page)
    const kids = g.items.filter((i) => i.parent === bed.id)
    L.check(kids.length >= 2, `tomato plants appear in the bed, spaced out (${kids.length})`)
    let minD = 9
    for (const a of kids) for (const b of kids) if (a !== b) minD = Math.min(minD, Math.hypot(a.x - b.x, a.z - b.z))
    L.check(kids.length < 2 || minD > 0.2, `plants do not overlap (closest ${minD.toFixed(2)} m)`)
    await L.shot(page, `plants-${label}-2-tomatoes`)

    // 3. tomato -> bare ground makes its own container
    const spot = { x: 2.2, z: 1.6 }
    const before = topItems(g).length
    await L.clickWorld(page, spot.x, 0, spot.z)
    await page.waitForTimeout(600)
    g = await L.garden(page)
    const added = topItems(g).slice(before)
    L.check(added.length >= 1, `tapping bare ground adds a container (${added.map((a) => a.thing).join(',')})`)
    const cont = added.find((a) => g.items.some((i) => i.parent === a.id))
    L.check(!!cont, 'the new container holds the plant')
    await L.shot(page, `plants-${label}-3-auto-container`)
    await page.keyboard.press('Escape')
    L.check(await page.evaluate(() => !window.__garden.getState().placing), 'Esc stops placing')
    L.noErrors(errors, 'plants ' + label)
    await browser.close()
  }
  L.exit('plants')
})()
