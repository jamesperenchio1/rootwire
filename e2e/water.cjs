// Water: connect tap -> bed with the Connect tool, click the pipe with the mouse, flip / retype / tee / delete, undo / redo.
const L = require('./lib.cjs')

async function run(label, viewport, touch) {
  console.log(`water (${label})`)
  const { browser, page, errors } = await L.open({ viewport, touch })
  await L.openGarden(page, 'backyard')
  await page.evaluate(() => window.__garden.getState().edit((d) => { d.items = []; d.pipes = []; d.wires = [] }))
  await page.waitForTimeout(400)
  const nav = (n) => page.locator('nav').getByRole('button', { name: n })
  const pipes = async () => (await L.garden(page)).pipes
  const toast = () => page.evaluate(() => window.__garden.getState().toast)

  // a tap and a raised bed, placed with the mouse
  await nav(/^Water/).click()
  await page.locator('aside').getByRole('button', { name: /Garden tap/ }).click()
  await L.clickWorld(page, -2.5, 0, 0)
  await page.keyboard.press('Escape')
  await nav(/Beds & pots/).click()
  await page.locator('aside').getByRole('button', { name: /^Raised bed/ }).first().click()
  await L.clickWorld(page, 1.5, 0, 0)
  await page.keyboard.press('Escape')
  let g = await L.garden(page)
  const tap = g.items.find((i) => i.thing === 'tap')
  const bed = g.items.find((i) => i.thing === 'raised-bed')
  L.check(!!tap && !!bed, 'tap and bed placed')
  const tapH = await page.evaluate((id) => window.__lib.sizeOf(window.__garden.getState().garden.items.find((i) => i.id === id)).h, tap.id)
  const bedH = await page.evaluate((id) => window.__lib.sizeOf(window.__garden.getState().garden.items.find((i) => i.id === id)).h, bed.id)

  // connect tool
  await nav(/^Water/).click()
  await page.locator('aside').getByRole('button', { name: /Connect water/ }).click()
  L.check(await page.getByText(/where the water starts/).isVisible(), 'bar says where the water starts')
  await L.clickWorld(page, tap.x, tapH * 0.5, tap.z)
  await page.waitForTimeout(300)
  L.check(await page.getByText(/where the water goes/).isVisible(), 'bar asks where the water goes')
  await L.shot(page, `water-${label}-1-pick-target`)
  await L.clickWorld(page, bed.x, bedH, bed.z)
  await page.waitForTimeout(700)
  let ps = await pipes()
  L.check(ps.length === 1, 'one pipe made')
  L.check(await page.getByRole('heading', { name: /pipe|hose|drip/i }).first().isVisible(), 'pipe inspector opens')
  await L.shot(page, `water-${label}-2-pipe-made`)

  // click the pipe itself with the mouse (deselect first)
  await page.keyboard.press('Escape')
  L.check(await page.evaluate(() => !window.__garden.getState().selectedPipe), 'pipe deselected')
  const mid = await page.evaluate((p) => window.__lib.pointAt(p, 0.5), ps[0])
  await L.clickWorld(page, mid.x, Math.max(mid.y, 0.05), mid.z)
  await page.waitForTimeout(500)
  L.check(await page.evaluate(() => !!window.__garden.getState().selectedPipe), 'clicking the pipe with the mouse selects it')
  await L.shot(page, `water-${label}-3-pipe-selected`)

  // flip
  const f0 = ps[0].from.item
  await page.getByRole('button', { name: /Flip direction/ }).click()
  ps = await pipes()
  L.check(ps[0].from.item !== f0, 'flip swaps the ends')
  await page.getByRole('button', { name: /Flip direction/ }).click()

  // retype to hose (the bore picker lives in a collapsed section now)
  await page.locator('summary', { hasText: 'Pipe type and bore' }).click()
  await page.getByRole('button', { name: /Garden hose/i }).first().click()
  ps = await pipes()
  L.check(/hose/.test(ps[0].kind), 'retyped to a hose (' + ps[0].kind + ')')
  await L.shot(page, `water-${label}-4-hose`)

  // tee
  await page.getByRole('button', { name: /^Tee/ }).click()
  ps = await pipes()
  L.check(ps.length === 2, 'tee adds a branch pipe')
  await page.waitForTimeout(400)
  await L.shot(page, `water-${label}-5-tee`)

  // undo / redo through the real buttons
  await page.getByRole('button', { name: 'Undo' }).click()
  L.check((await pipes()).length === 1, 'undo removes the branch')
  if (label === 'desktop') {
    await page.getByRole('button', { name: 'Redo' }).click()
    L.check((await pipes()).length === 2, 'redo brings it back')
  } else {
    await page.keyboard.press('Control+Shift+z')
    L.check((await pipes()).length === 2, 'redo (keyboard) brings it back')
  }

  // delete from the inspector
  await page.getByRole('button', { name: /Delete pipe/ }).click()
  ps = await pipes()
  L.check(ps.length === 1, 'delete pipe removes the selected one')
  // and with the Delete key
  const left = ps[0]
  const m2 = await page.evaluate((p) => window.__lib.pointAt(p, 0.5), left)
  await L.clickWorld(page, m2.x, Math.max(m2.y, 0.05), m2.z)
  await page.waitForTimeout(400)
  await page.keyboard.press('Delete')
  L.check((await pipes()).length === 0, 'Delete key removes the pipe')
  L.noErrors(errors, 'water ' + label)
  await browser.close()
}

;(async () => {
  await run('desktop', L.DESKTOP, false)
  await run('phone', L.PHONE, true)
  L.exit('water')
})()
