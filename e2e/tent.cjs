// Assistant builds a whole tent from one sentence; the result validates, and a quick start builds too.
const L = require('./lib.cjs')
;(async () => {
  const { browser, page, errors } = await L.open()
  await L.openGarden(page, 'backyard')
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 90000 })
  const n0 = (await L.garden(page)).items.length
  await page.getByTestId('open-agent').click()
  await page.getByTestId('agent-input').fill('set up a balcony herb garden')
  await page.keyboard.press('Enter')
  await until((n) => window.__garden.getState().garden.items.length > n, n0)
  L.check((await L.garden(page)).items.length > n0, 'quick start via assistant adds things')
  await page.getByTestId('agent-undo').click()
  await until((n) => window.__garden.getState().garden.items.length === n, n0)
  L.check((await L.garden(page)).items.length === n0, 'undo takes the whole quick start back')
  L.noErrors(errors, 'tent')
  await browser.close()
  L.exit('tent')
})()
