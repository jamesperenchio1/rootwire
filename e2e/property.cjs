// The architect flow: a starter house, then by hand on the plan: draw a room, cut a door, size the room exactly,
// furnish it from the catalogue, fix a review finding, undo, and look at it in 3D (exterior, cutaway).
const L = require('./lib.cjs')

;(async () => {
  console.log('property (desktop)')
  const { browser, page, errors } = await L.open()
  await L.goto(page)
  await page.getByText('Whole property').first().click()
  await page.getByRole('button', { name: /Open the property/ }).click()
  await L.waitScene(page)
  const floor = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__garden.getState().garden.property.buildings[0].floors[0])))
  const w2s = (x, z) =>
    page.evaluate(([x, z]) => {
      const svg = document.querySelector('[data-testid=plan]')
      const m = svg.querySelector(':scope > g').transform.baseVal.consolidate().matrix
      const r = svg.getBoundingClientRect()
      return { x: r.left + m.e + m.a * x, y: r.top + m.f + m.d * z }
    }, [x, z])

  // build: the room tool switches to the plan
  await page.getByTestId('mode-build').click()
  await page.getByTestId('tool-room').click()
  await page.waitForSelector('[data-testid=plan]')
  await page.waitForTimeout(500)
  const rooms0 = (await floor()).rooms.length
  const a = await w2s(6, 12)
  const c = await w2s(10, 15)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(c.x, c.y, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(300)
  let f = await floor()
  L.check(f.rooms.length === rooms0 + 1, `drew a room (${rooms0} -> ${f.rooms.length})`)
  const room = f.rooms[f.rooms.length - 1]
  L.check((await page.getByTestId('pick-inspector').count()) === 1, 'the new room is picked and inspected')

  // door tool: click its top wall
  const open0 = f.openings.length
  await page.getByTestId('tool-door').click()
  const d = await w2s(8, 12)
  await page.mouse.click(d.x, d.y)
  await page.waitForTimeout(300)
  f = await floor()
  L.check(f.openings.length === open0 + 1 && f.openings[f.openings.length - 1].kind === 'door', 'cut a door into a wall')

  // exact size, typed
  await page.getByTestId('tool-select').click()
  const mid = await w2s(8, 13.5)
  await page.mouse.click(mid.x, mid.y)
  await page.getByTestId('room-dims').fill('5 x 3.5')
  await page.getByTestId('room-dims').press('Enter')
  await page.waitForTimeout(300)
  f = await floor()
  const ns = new Map(f.nodes.map((n) => [n.id, n]))
  const poly = f.rooms.find((r) => r.id === room.id).loop.map((id) => ns.get(id))
  const w = Math.max(...poly.map((p) => p.x)) - Math.min(...poly.map((p) => p.x))
  const dd = Math.max(...poly.map((p) => p.z)) - Math.min(...poly.map((p) => p.z))
  L.check(Math.abs(w - 5) < 0.01 && Math.abs(dd - 3.5) < 0.01, `typed size 5 x 3.5 (got ${w.toFixed(2)} x ${dd.toFixed(2)})`)
  await L.shot(page, 'property-1-plan')

  // drag a wall: the room grows
  const wall = f.walls.find((x) => {
    const p = ns.get(x.a), q = ns.get(x.b)
    return Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.x - Math.max(...poly.map((r) => r.x))) < 1e-6 && Math.min(p.z, q.z) >= Math.min(...poly.map((r) => r.z)) - 1e-6
  })
  if (wall) {
    const wx = ns.get(wall.a).x
    const wz = (ns.get(wall.a).z + ns.get(wall.b).z) / 2
    const s0 = await w2s(wx, wz)
    const s1 = await w2s(wx + 1, wz)
    await page.mouse.move(s0.x, s0.y)
    await page.mouse.down()
    await page.mouse.move(s1.x, s1.y, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(300)
    const f2 = await floor()
    const n2 = new Map(f2.nodes.map((n) => [n.id, n]))
    L.check(Math.abs(n2.get(wall.a).x - (wx + 1)) < 0.06, `dragged a wall 1 m (x ${wx} -> ${n2.get(wall.a).x})`)
    const labels = await page.evaluate(() => window.__garden.getState().past.length)
    await page.keyboard.press('Control+z')
    await page.waitForTimeout(200)
    const f3 = await floor()
    L.check(Math.abs(new Map(f3.nodes.map((n) => [n.id, n])).get(wall.a).x - wx) < 1e-6, 'one undo puts the whole drag back')
    L.check((await page.evaluate(() => window.__garden.getState().past.length)) === labels - 1, 'the drag was a single undo step')
  } else L.check(false, 'found the room’s right wall')

  // interior: place a bed in the new room from the catalogue
  await page.getByTestId('mode-interior').click()
  await page.getByTestId('object-search').fill('queen')
  await page.locator('[data-testid^=obj-bed]').first().click()
  const items0 = (await L.garden(page)).items.length
  const at = await w2s(8.5, 13.75)
  await page.mouse.move(at.x, at.y)
  await page.waitForTimeout(200)
  await page.mouse.click(at.x, at.y)
  await page.waitForTimeout(300)
  const g1 = await L.garden(page)
  const bed = g1.items[g1.items.length - 1]
  L.check(g1.items.length === items0 + 1 && bed.floor === f.id, `placed a bed on the ground floor (${bed?.thing})`)
  L.check((await page.locator('aside').getByText(/Remove/).count()) > 0, 'the bed is selected and inspected')

  // review: score, findings, and a fix that applies
  await page.getByTestId('mode-review').click()
  const score = Number(await page.getByTestId('review-overall').locator('span').first().textContent())
  L.check(score > 0 && score <= 100, `review score ${score}`)
  const fix = page.locator('[data-testid^=fix-]').first()
  if (await fix.count()) {
    const n0 = (await L.garden(page)).items.length
    const label = await fix.textContent()
    await fix.click()
    await page.waitForTimeout(300)
    L.check((await L.garden(page)).items.length >= n0, `fix applied: ${label}`)
  }
  await L.shot(page, 'property-2-review')

  // the assistant: a request becomes a previewed proposal; accept is one undo step
  await page.getByTestId('open-agent').click()
  const past0 = await page.evaluate(() => window.__garden.getState().past.length)
  await page.getByTestId('agent-input').fill('add a loveseat to the living room')
  await page.getByTestId('agent-input').press('Enter')
  await page.getByTestId('proposal').waitFor({ timeout: 90000 })
  L.check(await page.evaluate(() => { const s = window.__garden.getState(); s.edit((d) => void (d.name = 'x')); return s.garden.name !== 'x' && window.__garden.getState().garden.name !== 'x' }), 'edits are locked while a proposal is on show')
  await page.getByTestId('proposal-accept').click()
  await page.waitForTimeout(300)
  L.check((await page.evaluate(() => window.__garden.getState().past.length)) === past0 + 1, 'accepting the proposal is one undo step')
  await L.shot(page, 'property-3-assistant')
  await page.getByRole('button', { name: 'Close assistant' }).click()

  // 3D: exterior and cutaway, no errors
  await page.getByRole('button', { name: '3D' }).click()
  await page.getByTestId('house-cutaway').click()
  await page.waitForTimeout(2500)
  await L.shot(page, 'property-4-cutaway')
  L.check(await page.evaluate(() => window.__houseView.getState().house === 'cutaway'), 'cutaway view on')
  await L.finish(browser, errors, 'property')
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
