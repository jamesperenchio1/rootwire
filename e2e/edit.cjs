// Edit by hand: drag an item with the mouse, R turns it, Delete removes it, Esc cancels, undo brings it back.
const L = require('./lib.cjs')

;(async () => {
  console.log('edit (desktop)')
  const { browser, page, errors } = await L.open()
  await L.openGarden(page, 'backyard')
  await page.evaluate(() => window.__garden.getState().edit((d) => { d.items = []; d.pipes = []; d.wires = [] }))
  await page.locator('nav').getByRole('button', { name: /Beds & pots/ }).click()
  await page.locator('aside').getByRole('button', { name: /^Raised bed/ }).first().click()
  await L.clickWorld(page, 0, 0, 0)
  await page.keyboard.press('Escape')
  await page.locator('nav').getByRole('button', { name: /Beds & pots/ }).click() // close the panel
  const get = async () => (await L.garden(page)).items.find((i) => i.thing === 'raised-bed')
  let bed = await get()
  const h = 0.3
  L.check(!!bed, 'bed placed')

  // drag with the real mouse
  const a = await L.toScreen(page, bed.x, h, bed.z)
  const b = await L.toScreen(page, bed.x + 1.8, h, bed.z + 0.9)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 6 })
  await L.shot(page, 'edit-1-dragging')
  await page.mouse.move(b.x, b.y, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(400)
  const moved = await get()
  L.check(Math.hypot(moved.x - bed.x, moved.z - bed.z) > 1, `drag moved it (${bed.x},${bed.z}) -> (${moved.x},${moved.z})`)
  L.check(await page.evaluate(() => !window.__garden.getState().dragging), 'drag ended cleanly')

  // select by click, rotate with R
  const c = await L.toScreen(page, moved.x, h, moved.z)
  await page.mouse.click(c.x, c.y)
  await page.waitForTimeout(300)
  L.check(await page.evaluate(() => !!window.__garden.getState().selected), 'click selects')
  const r0 = (await get()).rot
  await page.keyboard.press('r')
  await page.waitForTimeout(200)
  const r1 = (await get()).rot
  L.check(Math.abs(r1 - r0) > 1, `R turns it a quarter (${r0} -> ${r1})`)

  // Esc deselects
  await page.keyboard.press('Escape')
  L.check(await page.evaluate(() => !window.__garden.getState().selected), 'Esc deselects')

  // Esc cancels placing
  await page.locator('nav').getByRole('button', { name: /Plants/ }).click()
  await page.locator('aside').getByRole('button', { name: /Tomato/ }).first().click()
  L.check(await page.evaluate(() => !!window.__garden.getState().placing), 'placing started')
  await page.keyboard.press('Escape')
  L.check(await page.evaluate(() => !window.__garden.getState().placing), 'Esc cancels placing')
  await page.locator('nav').getByRole('button', { name: /Plants/ }).click()

  // Delete key removes, undo restores
  await page.mouse.click(c.x, c.y)
  await page.waitForTimeout(300)
  await page.keyboard.press('Delete')
  await page.waitForTimeout(300)
  L.check(!(await get()), 'Delete removes the selected bed')
  await page.getByRole('button', { name: 'Undo' }).click()
  L.check(!!(await get()), 'Undo brings it back')
  await L.shot(page, 'edit-2-after')
  L.noErrors(errors, 'edit')
  await browser.close()
  L.exit('edit')
})()
