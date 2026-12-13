// Smart parts: a pump has nowhere to go without a tank (red ghost + reason), then glowing spots, click one with the mouse.
const L = require('./lib.cjs')

const toast = (page) => page.evaluate(() => window.__garden.getState().toast)

async function run(label, viewport, touch) {
  console.log(`smart parts (${label})`)
  const { browser, page, errors } = await L.open({ viewport, touch })
  await L.openGarden(page, 'backyard')
  await page.evaluate(() => window.__garden.getState().edit((d) => { d.items = []; d.pipes = []; d.wires = [] }))
  await page.waitForTimeout(400)
  const pickPump = async () => {
    await page.locator('nav').getByRole('button', { name: /Electronics/ }).click()
    await page.locator('aside').getByRole('button', { name: 'Water', exact: true }).click()
    await page.getByRole('button', { name: /Submersible pump/ }).click()
  }

  // A. no tank yet: invalid
  await pickPump()
  const hint = (await page.locator('text=/glow|glowing/').count())
  await L.clickWorld(page, 1.5, 0, 1)
  await page.waitForTimeout(500)
  let t = await toast(page)
  let g = await L.garden(page)
  L.check(g.items.length === 0, 'pump is NOT dropped on bare ground')
  L.check(!!t && t.bad && t.text.length > 10, 'a plain-words reason toast appears: "' + (t && t.text) + '"')
  await page.mouse.move((await L.toScreen(page, -1.5, 0, 1)).x, (await L.toScreen(page, -1.5, 0, 1)).y)
  await page.waitForTimeout(700)
  await L.shot(page, `smart-${label}-1-invalid-ghost`)
  await page.getByRole('button', { name: /Done/ }).click()

  // B. add a tank with the mouse
  await page.locator('nav').getByRole('button', { name: /Plumbing/ }).click()
  await page.getByRole('button', { name: /^Water tank/ }).first().click()
  await L.clickWorld(page, 0, 0, 0)
  await page.waitForTimeout(500)
  g = await L.garden(page)
  const tank = g.items.find((i) => i.thing === 'tank')
  L.check(!!tank, 'tank placed')
  await page.keyboard.press('Escape')

  // C. the pump: glowing spots, then a real click on the glow
  await pickPump()
  await page.waitForTimeout(1500)
  const spots = await page.evaluate(() => window.__lib.validSpots(window.__garden.getState().garden, 'pump-submersible').map((s) => ({ ...window.__lib.spotWorld(window.__garden.getState().garden, s), label: s.label })))
  L.check(spots.length >= 1, `glowing spots exist (${spots.map((s) => s.label).join(' | ')})`)
  await L.shot(page, `smart-${label}-2-glow`)
  const sp = spots[0]
  const px = await L.toScreen(page, sp.x, sp.y, sp.z)
  await page.mouse.move(px.x, px.y)
  await page.waitForTimeout(600)
  await L.shot(page, `smart-${label}-3-hover-spot`)
  await page.mouse.click(px.x, px.y)
  await page.waitForTimeout(600)
  g = await L.garden(page)
  const pump = g.items.find((i) => i.thing === 'pump-submersible')
  L.check(!!pump, 'pump placed by clicking the glow')
  L.check(pump && pump.parent === tank.id, 'pump sits inside the tank')
  L.check(pump && (pump.y ?? 0) < 0.06, 'pump is on the tank bottom (y=' + (pump && pump.y) + ')')
  t = await toast(page)
  console.log('   toast:', t && t.text)
  await L.shot(page, `smart-${label}-4-placed`)
  L.noErrors(errors, 'smart ' + label)
  await browser.close()
}

;(async () => {
  await run('desktop', L.DESKTOP, false)
  await run('phone', L.PHONE, true)
  L.exit('smart')
})()
