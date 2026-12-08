import path from 'node:path'
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const workspace = path.resolve('.')
const pluginDir = workspace
let failed = 0
const check = (name, condition, detail) => {
  if (condition) console.log(`PASS ${name}`)
  else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 500)}`)
  }
}

const manifest = JSON.parse(await fs.readFile(path.join(pluginDir, 'package.json'), 'utf8'))
check('manifest name', manifest.name === 'dsh-mod-studio', manifest.name)
check('manifest exports client', manifest.exports['./client'] === './client.js', manifest.exports)
check('manifest bundle patch', manifest.dsh?.bundle?.patch === './cordis.patch.yml', manifest.dsh)
const knowledgeFiles = ['basics.md', 'ritsulib.md', 'ritsulib-start.md', 'ritsulib-content.md', 'ritsulib-systems.md', 'ritsulib-tools.md', 'card-text.md', 'relic-text.md', 'description-text.md']
const knowledgePresent = (await Promise.all(knowledgeFiles.map((file) => fs.stat(path.join(pluginDir, 'knowledge', file)).then(() => true).catch(() => false)))).every(Boolean)
check('knowledge files exist', knowledgePresent)

for (const locale of ['en', 'zh']) {
  const meta = JSON.parse(await fs.readFile(path.join(pluginDir, 'locale', `${locale}.json`), 'utf8'))
  check(`${locale} metadata title/description`, typeof meta.meta?.title === 'string' && typeof meta.meta?.description === 'string', meta)
}
check('icon is small SVG', (await fs.stat(path.join(pluginDir, 'icon.svg'))).size < 256 * 1024)
const frameFiles = ['attack', 'skill', 'power', 'default', 'ancient', 'quest', 'banner', 'ancient-banner', 'card-default', 'power-default']
const framesPresent = (await Promise.all(frameFiles.map((name) => fs.stat(path.join(pluginDir, 'assets', 'frames', `${name}.png`)).then(() => true).catch(() => false)))).every(Boolean)
check('card frame assets exist', framesPresent)

let captured = null
globalThis.window = { __ModuleLoader__: { load(spec) { captured = spec } } }
await import(pathToFileURL(path.join(pluginDir, 'client.js')).href)
check('module id matches package', captured?.id === manifest.name, captured?.id)

let dictionaries = null
const ctx = {
  locale: {
    bind: () => (key) => key,
    register: (_ns, dicts) => { dictionaries = dicts; return () => {} },
  },
  slots: {
    inject: (_slot, callback) => { callback(); return () => {} },
    register: () => () => {},
  },
  effect: (fn) => { fn(); return () => {} },
  get: () => undefined,
}
const plugin = captured.factory((id) => {
  if (id !== 'react') throw new Error(`unexpected require: ${id}`)
  return {}
})
check('plugin injects slots/locale', Array.isArray(plugin.inject) && plugin.inject.includes('slots') && plugin.inject.includes('locale'), plugin.inject)
plugin.apply(ctx)
check('registers dictionaries', dictionaries !== null)
if (dictionaries) {
  const enKeys = Object.keys(dictionaries.en).sort()
  const zhKeys = Object.keys(dictionaries.zh).sort()
  check('en/zh key sets match', enKeys.length === zhKeys.length && enKeys.every((key, index) => key === zhKeys[index]), { en: enKeys.length, zh: zhKeys.length })
  const source = await fs.readFile(path.join(pluginDir, 'client.js'), 'utf8')
  const referenced = new Set()
  for (const match of source.matchAll(/\bt\('([^']+)'\)/g)) referenced.add(match[1])
  const missing = [...referenced].filter((key) => !(key in dictionaries.en) || !(key in dictionaries.zh)).sort()
  check('all referenced copy keys exist', missing.length === 0, missing)
  check('tab keys exist', ['overview', 'design', 'character', 'cards', 'powers', 'relics', 'events', 'potions', 'enchantments', 'code', 'knowledge', 'more'].every((key) => `tab.${key}` in dictionaries.zh))
  check('source has no window.React', !source.includes('window.React'))
  check('source only requires react', [...source.matchAll(/require\('([^']+)'\)/g)].every((match) => match[1] === 'react'))
}

console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
