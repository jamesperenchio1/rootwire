// Spaces: pick a kind of space, draw walls to scale, put a door and a window in, remove them.
const L = require('./lib.cjs')
;(async () => {
  console.log('space (desktop)')
  const { browser, page, errors } = await L.open({ viewport: L.DESKTOP })
  await L.openGarden(page, 'indoor')
  const walls = async () => (await L.garden(page)).space?.walls ?? []
  const nav = (n) => page.locator('nav').getByRole('button', { name: n })

  await nav(/^Space/).click()
  await page.getByTestId('space-panel').waitFor({ timeout: 10000 })
  await page.getByTestId('space-style-warehouse').click()
  await page.waitForTimeout(800)
  let g = await L.garden(page)
  L.check(g.space?.style === 'warehouse' && g.space.walls.length === 4, 'warehouse has four walls: ' + g.space?.walls.length)
  L.check(g.space.walls.some((w) => w.openings.some((o) => o.kind === 'roller')), 'warehouse has a roller door')
  await L.shot(page, 'space-1-warehouse')

  // back to a room, draw a partition wall with the mouse
  await page.getByTestId('space-style-room').click()
  await page.waitForTimeout(500)
  const before = (await walls()).length
  await page.getByTestId('space-tool-wall').click()
  await L.clickWorld(page, 0, 0.02, -1)
  await L.clickWorld(page, 0, 0.02, 1)
  await page.waitForTimeout(400)
  let ws = await walls()
  L.check(ws.length === before + 1, 'a wall was drawn: ' + before + ' -> ' + ws.length)
  const w = ws[ws.length - 1]
  L.check(w && Math.abs(Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z) - 2) < 0.15, 'it is 2 m long (to scale)')

  // a window in it
  await page.getByTestId('space-tool-window').click()
  await L.clickWorld(page, 0, 0.02, 0)
  await page.waitForTimeout(400)
  ws = await walls()
  L.check(ws.find((x) => x.id === w.id)?.openings.length === 1, 'a window went into the new wall')
  await L.shot(page, 'space-2-drawn')

  // remove the window, then the wall
  await page.getByTestId('space-tool-erase').click()
  await L.clickWorld(page, 0, 0.02, 0)
  await page.waitForTimeout(300)
  ws = await walls()
  L.check(ws.find((x) => x.id === w.id)?.openings.length === 0, 'the window is gone')
  await L.clickWorld(page, 0, 0.02, 0)
  await page.waitForTimeout(300)
  L.check((await walls()).length === before, 'the wall is gone')

  // survives a reload
  await page.waitForTimeout(1200)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.__garden && window.__garden.getState().garden, null, { timeout: 60000 })
  g = await L.garden(page)
  L.check(g.space?.style === 'room', 'space restored after reload')
  L.noErrors(errors, 'space')
  await browser.close()
  L.exit('space')
})()
