// Real code (M4): open the code view on an Uno brain, run the sketch in the emulator in Play and watch the pump.
const L = require('./lib.cjs')
const fs = require('fs')
const SHOTS = process.env.SHOTS || '/tmp/claude-0/s/609852314683/scratchpad/shots/m4'
fs.mkdirSync(SHOTS, { recursive: true })
const shot = (page, n) => page.screenshot({ path: `${SHOTS}/${n}.png` })

async function run(label, viewport, touch) {
  console.log(`code (${label})`)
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
      const b = d.items.find((i) => i.thing.startsWith('board-'))
      b.thing = 'board-uno'
      d.wires = []
      window.__wiring.autowireGarden(d, b.id)
    })
    s.select('bed')
  })
  await page.waitForTimeout(800)
  await page.getByTestId('brain-auto-water').click()
  await page.getByTestId('blockly').waitFor({ timeout: 60000 })
  await page.waitForTimeout(1200)
  await page.getByTestId('show-code').click()
  await page.getByTestId('code-text').waitFor({ timeout: 20000 })
  const text = await page.getByTestId('code-text').innerText()
  L.check(/void setup\(\)/.test(text) && /PIN_/.test(text), 'Arduino sketch is shown with pin constants')
  await shot(page, `${label}-1-code`)

  // edit: becomes custom code, warning shows, then back to blocks
  await page.getByTestId('code-edit').click()
  await page.getByTestId('code-editor').fill(text + '\n// my change\n')
  await page.waitForTimeout(400)
  L.check(await page.getByTestId('custom-warning').isVisible(), 'editing shows the custom code warning')
  const src = await page.evaluate(() => Object.keys(window.__garden.getState().garden.program.source))
  L.check(src.length === 1, 'edited source is stored in program.source: ' + src.join(','))
  await shot(page, `${label}-2-custom`)
  await page.getByTestId('code-back-to-blocks').click()
  await page.waitForTimeout(300)
  const src2 = await page.evaluate(() => Object.keys(window.__garden.getState().garden.program.source))
  L.check(src2.length === 0, 'back to blocks removes the custom code')

  // run it for real
  await page.getByTestId('code-mode').check()
  const mode = await page.evaluate(() => window.__garden.getState().garden.program.mode)
  L.check(mode === 'code', 'mode is code')
  if (label === 'desktop') {
    await page.evaluate(() => {
      window.__startSim(1)
    })
    await page.waitForFunction(() => window.__sim.getState().ready, null, { timeout: 90000 }).catch(() => {})
    const note = await page.evaluate(() => window.__play.getState().emuNotes.join(' | '))
    console.log('  notes:', note)
    L.check(/runs your sketch for real/.test(note), 'the Uno sketch was compiled and loaded')
    await page.evaluate(() => window.__sim.getState().poke && window.__sim.getState().poke('bed', { moisture: 12 }))
    await page.waitForFunction(() => window.__sim.getState().serial.length > 0, null, { timeout: 60000 }).catch(() => {})
    await page.waitForTimeout(6000)
    const ser = await page.evaluate(() => window.__sim.getState().serial.map((l) => l.line).join('\n'))
    console.log(ser.split('\n').slice(0, 6).join('\n'))
    L.check(/Rootwire garden brain started/.test(ser), 'serial monitor receives the sketch output')
    await shot(page, `${label}-3-running`)
  }
  L.noErrors(errors, label)
  await browser.close()
}

;(async () => {
  await run('desktop', { width: 1440, height: 900 }, false)
  await run('phone', { width: 390, height: 844 }, true)
  L.exit('code')
})()
