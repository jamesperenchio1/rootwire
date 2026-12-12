// Inspector kit: click a bed with the mouse, "Auto-water this bed", check what appears.
const L = require('./lib.cjs')

async function run(label, viewport, touch) {
  console.log(`kit (${label})`)
  const { browser, page, errors } = await L.open({ viewport, touch })
  await L.openGarden(page, 'backyard')
  const g0 = await L.garden(page)
  const bed = g0.items.find((i) => i.thing === 'raised-bed-xl' && !i.parent)
  const h = await page.evaluate((id) => window.__lib.sizeOf(window.__garden.getState().garden.items.find((i) => i.id === id)).h, bed.id)
  await L.clickWorld(page, bed.x, h + 0.02, bed.z + 0.5)
  await page.waitForTimeout(500)
  L.check(await page.evaluate((id) => window.__garden.getState().selected === id || !!window.__garden.getState().selected, bed.id), 'clicking a bed selects it')
  const btn = page.getByRole('button', { name: /Auto-water this bed/ })
  L.check(await btn.isVisible(), '"Auto-water this bed" is offered')
  await L.shot(page, `kit-${label}-1-inspector`)
  const n0 = g0.items.length
  await btn.click()
  await page.waitForTimeout(1500)
  const g = await L.garden(page)
  const things = g.items.slice(n0).map((i) => i.thing)
  console.log('   added:', things.join(', '), '| pipes:', g.pipes.length)
  L.check(things.some((t) => /pump/.test(t)), 'a pump was added')
  L.check(things.includes('tank') || g.items.some((i) => i.thing === 'tank'), 'there is a tank')
  L.check(things.some((t) => /sensor-soil/.test(t)), 'a soil sensor was added')
  L.check(g.pipes.length >= 1, 'a pipe joins the pump to the bed')
  const t = await page.evaluate(() => window.__garden.getState().toast)
  console.log('   toast:', t && t.text)
  L.check(!!t && t.text.length > 8, 'a toast explains what happened')
  await L.shot(page, `kit-${label}-2-done`)
  // look closer at the result
  const tank = g.items.find((i) => i.thing === 'tank' && g0.items.every((o) => o.id !== i.id))
  if (tank) {
    await page.evaluate(([x, z]) => {
      const st = window.__three()
      st.controls.target.set(x, 0.2, z)
      st.camera.position.set(x + 1.6, 1.4, z + 2.2)
      st.controls.update()
    }, [tank.x, tank.z])
    await page.waitForTimeout(1200)
    await L.shot(page, `kit-${label}-3-close`)
  }
  L.noErrors(errors, 'kit ' + label)
  await browser.close()
}
;(async () => {
  await run('desktop', L.DESKTOP, false)
  await run('phone', L.PHONE, true)
  L.exit('kit')
})()
