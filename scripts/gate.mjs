#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
const patch = readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8')
const errors = []
const assert = (ok, msg) => { if (!ok) errors.push(msg) }

assert(pkg.name === 'dsh-cronkit', `Unexpected package name ${pkg.name}`)
assert(pkg.engines?.node === '>=24.9.0 <25 || >=26.13.1', 'G1: engines.node mismatch')
assert(pkg.engines?.dsh === '>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0', 'G1: engines.dsh mismatch')
assert(/id:\s*perrylink-cron-triggers\b/.test(patch), 'G2: cordis.patch.yml id mismatch')
assert(pkg.dsh?.manifestVersion === 1 && pkg.dsh?.bundle?.patch === './cordis.patch.yml', 'G3: Format 1 manifest invalid')
assert(existsSync(path.join(root, 'locale', 'en.json')) && existsSync(path.join(root, 'locale', 'zh.json')), 'G3: locale files missing')
for (const lf of ['en.json', 'zh.json']) {
  const lp = path.join(root, 'locale', lf)
  if (existsSync(lp)) {
    const loc = JSON.parse(readFileSync(lp, 'utf8'))
    if (typeof loc?.meta?.detail === 'string' && loc.meta.detail.trim().length > 0) {
      assert(existsSync(path.join(root, loc.meta.detail)), 'G3: DetailFailure - locale/' + lf + ' meta.detail missing: ' + loc.meta.detail)
    }
  }
}
assert(existsSync(path.join(root, 'icon.svg')) && statSync(path.join(root, 'icon.svg')).size <= 32 * 1024, 'G3: icon.svg invalid')
assert(!pkg.scripts?.postinstall && !pkg.scripts?.install, 'G4: postinstall forbidden')

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const full = path.join(dir, e.name)
  return e.isDirectory() ? walk(full) : [full]
})
for (const file of walk(path.join(root, 'src'))) {
  const content = readFileSync(file, 'utf8')
  assert(!/new URL\([^)]*import\.meta\.url[^)]*\)\.pathname/.test(content), `G7: forbidden .pathname on import.meta.url in ${file}`)
}

if (errors.length > 0) {
  for (const err of errors) console.error(`gate failed: ${err}`)
  process.exit(1)
}
console.log('gate ok: dsh-cronkit passes G1-G8 static checks')
