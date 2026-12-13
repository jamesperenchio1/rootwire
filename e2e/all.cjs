// Runs every e2e script in turn. Needs the app running (BASE, default http://localhost:3300).
const { spawnSync } = require('child_process')
const files = ['onboarding', 'view2d', 'plants', 'smart', 'water', 'kit', 'edit', 'gardens', 'tent', 'property', 'phone', 'living']
const bad = []
for (const f of files) {
  console.log(`\n=== ${f} ===`)
  const r = spawnSync('node', [`${__dirname}/${f}.cjs`], { stdio: 'inherit', env: process.env })
  if (r.status !== 0) bad.push(f)
}
console.log(bad.length ? `\nFAILED: ${bad.join(', ')}` : '\nAll e2e flows passed')
process.exit(bad.length ? 1 : 0)
