// 2D toggle must show the garden (not a blank background) for every kind.
const L = require('./lib.cjs')
;(async () => {
  const { browser, page, errors } = await L.open()
  for (const kind of ['backyard', 'balcony', 'farm']) {
    console.log('2D view: ' + kind)
    await L.openGarden(page, kind)
    await page.getByRole('button', { name: '2D', exact: true }).click()
    await page.waitForTimeout(3500)
    await L.shot(page, `2d-${kind}`)
    // sample the canvas: a blank/fogged view is a single flat colour
    const spread = await page.evaluate(() => {
      const c = document.createElement('canvas')
      const src = window.__three().gl.domElement
      window.__three().gl.render(window.__three().scene, window.__three().camera)
      c.width = 64; c.height = 64
      const x = c.getContext('2d'); x.drawImage(src, 0, 0, 64, 64)
      const d = x.getImageData(0, 0, 64, 64).data
      const seen = new Set()
      for (let i = 0; i < d.length; i += 4) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`)
      return seen.size
    })
    L.check(spread > 12, `2D ${kind} is not blank (${spread} distinct colours)`)
    await page.getByRole('button', { name: '3D', exact: true }).click()
    await page.waitForTimeout(1500)
  }
  L.noErrors(errors, '2D view')
  await browser.close()
  L.exit('view2d')
})()
