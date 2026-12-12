// Puzzle-block brains: open the editor on an auto-water kit garden, drop the "Water when dry" recipe,
// change the threshold with the real UI, and check the Rule that was saved (and pushed to the sim).
const L = require('./lib.cjs')
const fs = require('fs')
const SHOTS = process.env.SHOTS || '/tmp/claude-0/s/609852314683/scratchpad/shots/m3c'
fs.mkdirSync(SHOTS, { recursive: true })
const shot = (page, n) => page.screenshot({ path: `${SHOTS}/${n}.png` })

async function run(label, viewport, touch) {
  console.log(`blocks (${label})`)
  const { browser, page, errors } = await L.open({ viewport, touch })
  await L.openGarden(page, 'backyard')
  await page.evaluate(() => {
    const s = window.__garden.getState()
    s.edit((d) => {
      d.items = []
      d.pipes = []
      d.wires = []
      d.program = { blocks: {}, mode: 'simple', source: {} }
      d.intents = []
      d.items.push({ id: 'bed', thing: 'raised-bed', x: 0, z: 0, rot: 0 })
      window.__wiring.applyKit(d, 'auto-water', 'bed')
    })
    s.select('bed')
  })
  await page.waitForTimeout(800)

  // open the editor from the bed's Inspector (the kit row has a Brain button)
  await page.getByTestId('brain-auto-water').click()
  await page.getByTestId('blockly').waitFor({ timeout: 60000 })
  await page.waitForTimeout(1500)
  L.check(/Brain for/.test(await page.getByTestId('brain-title').innerText()), 'title says which board: ' + (await page.getByTestId('brain-title').innerText()))
  if (!(await page.getByTestId('sentences').count())) await page.getByRole('button', { name: /What it does/ }).click()
  const seeded = await page.getByTestId('sentences').innerText()
  L.check(/When soil in .* is below 35%/.test(seeded), 'kit rule shows up as blocks and reads back: ' + seeded.slice(0, 120))
  await shot(page, `${label}-1-open`)

  // the side tabs
  const tabs = await page.locator('.rw-blockly .rw-label').allInnerTexts()
  L.check(['When', 'Check', 'Do', 'Time'].every((t) => tabs.includes(t)) && !tabs.includes('Logic'), 'Simple tabs: ' + tabs.join(', '))
  await page.locator('.rw-blockly .rw-row', { hasText: /^Do$/ }).first().click()
  await page.waitForTimeout(700)
  await shot(page, `${label}-2-do-flyout`)
  await page.getByTestId('mode-all').click()
  await page.waitForTimeout(800)
  const tabs2 = await page.locator('.rw-blockly .rw-label').allInnerTexts()
  L.check(['Logic', 'Numbers', 'Memory'].every((t) => tabs2.includes(t)), 'All blocks adds tabs: ' + tabs2.join(', '))
  await page.getByTestId('mode-simple').click()
  await page.waitForTimeout(500)

  // recipes: drop "Water when dry"
  await page.getByTestId('recipes-toggle').click()
  await page.waitForTimeout(400)
  await shot(page, `${label}-3-recipes`)
  await page.getByTestId('drop-water-when-dry').click()
  await page.waitForTimeout(800)
  let topBlocks = await page.evaluate(() => window.__blocks.ws.getTopBlocks(true).length)
  const toast = await page.evaluate(() => window.__garden.getState().toast)
  L.check(topBlocks === 1 && /already have this/.test(toast?.text || ''), 'a matching rule exists: no duplicate dropped, toast says so (' + topBlocks + ' stack)')
  await shot(page, `${label}-3b-already`)
  await page.getByTestId('recipes-toggle').click()
  await page.waitForTimeout(300)
  L.check(/Add another anyway/.test(await page.getByTestId('drop-water-when-dry').innerText()), 'card offers "Add another anyway"')
  await page.getByTestId('drop-water-when-dry').click()
  await page.waitForTimeout(1200)
  topBlocks = await page.evaluate(() => window.__blocks.ws.getTopBlocks(true).length)
  L.check(topBlocks === 2, 'recipe dropped a second stack (' + topBlocks + ' stacks)')
  await shot(page, `${label}-4-dropped`)

  // change the threshold of the new stack with the real UI: click the number field, type, Enter
  const pos = await page.evaluate(() => {
    const ws = window.__blocks.ws
    const hats = ws.getTopBlocks(true).filter((b) => b.type === 'rw_when_sensor')
    const b = hats[hats.length - 1]
    ws.centerOnBlock(b.id, true)
    return b.id
  })
  await page.waitForTimeout(600)
  const box = await page.evaluate((id) => {
    const ws = window.__blocks.ws
    const f = ws.getBlockById(id).getField('VALUE')
    let r = f.getSvgRoot().getBoundingClientRect()
    // phone: blocks are wider than the screen, so slide the workspace until the number is in the middle
    const host = document.querySelector('[data-testid=blockly]').getBoundingClientRect()
    const dx = host.x + host.width * 0.6 - (r.x + r.width / 2)
    if (dx < 0) ws.scroll(ws.scrollX + dx, ws.scrollY)
    r = f.getSvgRoot().getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, pos)
  await page.waitForTimeout(300)
  await page.mouse.click(box.x, box.y)
  await page.waitForTimeout(300)
  await page.keyboard.press('Control+A')
  await page.keyboard.type('45')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1500)
  const g = await L.garden(page)
  const boardId = g.items.find((i) => i.thing.startsWith('board-')).id
  const stored = g.program.blocks[boardId]
  L.check(!!stored && !!stored.workspace, 'workspace JSON saved in garden.program.blocks[board]')
  const water = stored.rules.filter((r) => r.name === 'Water when dry')
  L.check(water.length === 2, 'two Water when dry rules saved')
  L.check(water.some((r) => r.when.value === 45 && r.when.op === '<' && r.when.sensor.channel === 'moisture'), 'threshold changed to 45 in the saved Rule: ' + JSON.stringify(water.map((r) => r.when.value)))
  const rd = await page.getByTestId('sentences').innerText()
  L.check(/below 45%/.test(rd), 'read-back follows: ' + rd.split('\n').pop())
  const w = await page.getByTestId('warnings').innerText().catch(() => '')
  console.log('   warnings:', w.replace(/\n/g, ' | ').slice(0, 300))
  await shot(page, `${label}-5-edited`)

  // undo from the garden's history keeps working (one step per change)
  const past = await page.evaluate(() => window.__garden.getState().past.length)
  L.check(past > 0, 'edits are in the garden undo history')

  // an unwired part: remove all wires -> friendly warning with a Wire it button
  await page.evaluate(() => window.__garden.getState().edit((d) => { d.wires = []; d.intents = [] }))
  await page.waitForTimeout(600)
  const w2 = await page.getByTestId('warnings').innerText()
  L.check(/isn't wired to the board yet/.test(w2), 'unwired warning appears')
  await shot(page, `${label}-6-unwired`)

  // Try it
  await page.evaluate(() => window.__garden.getState().undo())
  await page.getByTestId('try-it').click()
  await page.waitForTimeout(2500)
  const sim = await page.evaluate(() => ({ ready: window.__sim.getState().ready, running: window.__sim.getState().running, speed: window.__sim.getState().speed }))
  L.check(sim.ready && sim.running && sim.speed === 3600, 'Try it starts the sim at 1 h/s ' + JSON.stringify(sim))
  await shot(page, `${label}-7-try-it`)
  if (label === 'desktop') {
    await page.mouse.click(5, 5)
    await page.getByTestId('brain-close').click()
    L.check((await page.getByTestId('brain-editor').count()) === 0, 'editor closes')
  }
  L.noErrors(errors, 'blocks ' + label)
  await browser.close()
}

;(async () => {
  if (process.env.ONLY !== 'phone') await run('desktop', L.DESKTOP, false)
  if (process.env.ONLY !== 'desktop') await run('phone', L.PHONE, true)
  L.exit('blocks')
})()
