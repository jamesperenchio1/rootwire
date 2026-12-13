// Several gardens: create, edit, switch, reload, rename, duplicate, delete; and each stays independent.
// All of it goes through the one Projects screen (the folder button in the top bar).
const L = require('./lib.cjs')
;(async () => {
  const { browser, page, errors } = await L.open()
  await L.openGarden(page, 'backyard')
  const g = () => L.garden(page)
  // the page is busy drawing in software GL, so wait for the state rather than for a fixed time
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60000 })
  const rowCount = () => page.locator('[data-testid^=project-row-]').count()
  const openSheet = async () => {
    if (!(await page.getByTestId('projects-sheet').isVisible().catch(() => false))) await page.getByTestId('open-projects').click()
    await page.getByTestId('projects-sheet').waitFor()
  }
  const first = await g()
  await page.evaluate(() => window.__garden.getState().edit((d) => { d.items.push({ id: 'marker', thing: 'raised-bed', x: 0, z: 0, rot: 0 }) }))
  await openSheet()
  await page.getByTestId('new-garden-balcony').click()
  await until((id) => window.__garden.getState().garden.id !== id, first.id)
  let cur = await g()
  L.check(cur.id !== first.id && cur.kind === 'balcony' && cur.items.length === 0, 'new garden is open, empty and separate')
  await page.evaluate(() => window.__garden.getState().edit((d) => { d.items.push({ id: 'pot1', thing: 'pot-l', x: 0, z: 0, rot: 0 }) }))
  // switch back
  await openSheet()
  await page.getByTestId(`project-row-${first.id}`).getByRole('button', { name: /Open/ }).click()
  await until((id) => window.__garden.getState().garden.id === id, first.id)
  cur = await g()
  L.check(cur.id === first.id && cur.items.some((i) => i.id === 'marker') && !cur.items.some((i) => i.id === 'pot1'), 'switching back restores the first garden untouched')
  // reload keeps the active garden
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__garden && window.__garden.getState().garden, null, { timeout: 60000 })
  L.check((await g()).id === first.id, 'reload opens the garden you were in')
  // rename + duplicate
  await openSheet()
  await page.getByTestId(`project-row-${first.id}`).getByRole('button', { name: /^Rename/ }).click()
  await page.getByLabel('Project name').fill('Backyard plot')
  await page.keyboard.press('Enter')
  await until(() => window.__garden.getState().garden.name === 'Backyard plot')
  L.check((await g()).name === 'Backyard plot', 'rename works')
  await until(() => document.querySelectorAll('[data-testid^=project-row-]').length === 2)
  await page.getByRole('button', { name: /^Duplicate Backyard plot/ }).click()
  await until(() => document.querySelectorAll('[data-testid^=project-row-]').length === 3)
  L.check((await rowCount()) === 3, 'duplicate adds a third garden')
  // delete the copy
  page.on('dialog', (d) => d.accept())
  await page.getByRole('button', { name: /^Delete Backyard plot \(copy\)/ }).click()
  await until(() => document.querySelectorAll('[data-testid^=project-row-]').length === 2)
  L.check((await rowCount()) === 2, 'delete removes it')
  L.noErrors(errors, 'gardens')
  await browser.close()
  L.exit('gardens')
})()
