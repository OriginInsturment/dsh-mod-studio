import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('original React studio is retained and DSH host dependencies are removed', async () => {
  const { transformClient } = await import('../src/transform-client.mjs')
  const source = await readFile(new URL('../../../client.js', import.meta.url), 'utf8')
  const transformed = transformClient(source)
  assert.match(transformed, /export \{ StudioDirectoryPanel, zh, en \}/)
  assert.ok(/callStudio\(action, \{/.test(transformed), 'bridge preserves the captured projectRoot')
  assert.doesNotMatch(transformed, /window\.__ModuleLoader__|fetch\(new URL\(API/)
  assert.match(transformed, /imageToken\('asset', clean, ACTIVE_PROJECT_ROOT\)/)
  assert.throws(() => transformClient(source.replace('function assetUrl(relative)', 'function changed(relative)')), /anchor|upstream/i)
  assert.ok(transformed.includes("api('project-settings', { ...settings, projectRoot: state.project.root })"), 'settings use the project rendered by their component')
})
