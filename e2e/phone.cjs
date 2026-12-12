// Phone layout (390x844): rail at the bottom, sheets usable, no overflow, tap targets >= 40px.
const L = require('./lib.cjs')

async function overflow(page) {
  return page.evaluate(() => {
    const out = []
    if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page scrolls sideways')
    document.querySelectorAll('aside, header, nav, [class*="fixed"]').forEach((el) => {
      const r = el.getBoundingClientRect()
      if (r.width && (r.right > innerWidth + 1 || r.left < -1)) out.push(`${el.tagName}.${String(el.className).slice(0, 30)} spills (${Math.round(r.left)}..${Math.round(r.right)})`)
      if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX !== 'auto') out.push(`${el.tagName} content wider than box`)
    })
    return out
  })
}
/** does the sheet cover the tab bar? */
async function sheetClearsRail(page) {
  return page.evaluate(() => {
    const nav = document.querySelector('nav').getBoundingClientRect()
    return [...document.querySelectorAll('aside')].every((a) => a.getBoundingClientRect().bottom <= nav.top + 1)
  })
}

;(async () => {
  console.log('phone layout')
  const { browser, page, errors } = await L.open({ viewport: L.PHONE, touch: true })
  await L.openGarden(page, 'backyard')
  const rail = await page.evaluate(() => { const r = document.querySelector('nav').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, w: r.width } })
  L.check(Math.abs(rail.bottom - 844) < 2 && rail.w >= 388, 'rail sits along the bottom')

  const report = async (name) => {
    const small = await L.smallTargets(page)
    const of = await overflow(page)
    L.check(small.length === 0, `${name}: tap targets >= 40px` + (small.length ? ' -> ' + JSON.stringify(small.slice(0, 6)) : ''))
    L.check(of.length === 0, `${name}: nothing overflows` + (of.length ? ' -> ' + of.join('; ') : ''))
    L.check(await sheetClearsRail(page), `${name}: sheet clears the tab bar`)
    await L.shot(page, `phone-${name}`)
  }
  await report('idle')
  for (const [tab, name] of [[/^Plants/, 'plants'], [/Beds & pots/, 'beds'], [/Hydro/, 'hydro'], [/^Water/, 'water'], [/Build/, 'build'], [/Smart parts/, 'smart'], [/Today/, 'today']]) {
    await page.locator('nav').getByRole('button', { name: tab }).click()
    await page.waitForTimeout(500)
    await report('tab-' + name)
  }
  await page.locator('nav').getByRole('button', { name: /Today/ }).click() // close
  // inspector for a bed
  const g = await L.garden(page)
  const bed = g.items.find((i) => i.thing === 'raised-bed-xl' && !i.parent)
  await L.clickWorld(page, bed.x, 0.42, bed.z + 0.5)
  await page.waitForTimeout(600)
  await report('inspector-bed')
  // settings
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Garden settings' }).click()
  await page.waitForTimeout(300)
  await report('settings')
  await page.getByRole('button', { name: 'Garden settings' }).click()
  L.noErrors(errors, 'phone')
  await browser.close()
  L.exit('phone')
})()
