// Main-thread script cost per edit (CDP ScriptDuration), independent of GL speed.

const L = require('./lib.cjs')
;(async () => {
  const { browser, page } = await L.open({})
  await L.openGarden(page, process.env.KIND || 'farm')
  const c = await page.context().newCDPSession(page)
  await c.send('Performance.enable')
  const metric = async () => Object.fromEntries((await c.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
  const n = await page.evaluate(() => window.__garden.getState().garden.items.length)
  console.log(process.env.KIND || 'farm', 'items', n)
  const bed = await page.evaluate(() => window.__garden.getState().garden.items.find((i) => i.thing !== 'plant' && !i.parent)?.id)
  const scen = {
    'add plant in bed': (k) => "s.edit((d)=>void d.items.push({id:'a" + k + "',parent:'" + bed + "',thing:'plant',plantId:'basil',plantedAt:new Date().toISOString(),x:0.1*" + k + ",z:0,rot:0}))",
    'add bed': (k) => "s.edit((d)=>void d.items.push({id:'b" + k + "',thing:'raised-bed-xl',x:-5+" + k + "*0.1,z:-9,rot:0,look:'cedar'}))",
    'move item': (k) => "s.edit((d)=>{const i=d.items.find(i=>i.id==='" + bed + "'); i.x+=0.1})",
    'remove plant': (k) => "s.edit((d)=>{d.items=d.items.filter(i=>i.id!=='a" + k + "')})",
    'select': (k) => "s.select(" + (k % 2 ? "'" + bed + "'" : 'undefined') + ")",
  }
  for (const [name, mk] of Object.entries(scen)) {
    const costs = []
    for (let k = 0; k < 6; k++) {
      const code = mk(k)
      const m0 = await metric()
      await page.evaluate(async (code) => { new Function('s', code)(window.__garden.getState()); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))) }, code)
      await page.waitForTimeout(500)
      const m1 = await metric()
      costs.push((m1.ScriptDuration - m0.ScriptDuration) * 1000)
    }
    const s = costs.slice(1)
    console.log(name.padEnd(18), 'script ms/edit avg', (s.reduce((a, b) => a + b, 0) / s.length).toFixed(0), 'max', Math.max(...s).toFixed(0))
  }
  await browser.close()
})()
