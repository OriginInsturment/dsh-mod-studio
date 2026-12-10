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

test('shell anchors replace navigation, header, start screen and dispatch',async()=>{
  const { transformClient }=await import('../src/transform-client.mjs')
  const source=await readFile(new URL('../../../client.js',import.meta.url),'utf8')
  const output=transformClient(source)
  for(const marker of ['const NAV_GROUPS = SHELL_NAV_GROUPS','renderShellPage(tab, shellContext())','h(ProtoHeader,shellContext())','h(ProtoNav,','return h(StartScreen, shellContext())',"'pending-summary'"])assert.ok(output.includes(marker),marker)
  assert.ok(!output.includes("['more', 'more']"))
  assert.throws(()=>transformClient(source.replace('const renderTab = () => {','const changed = () => {')),/anchor/)
})
test('the packaged compile process receives request cancellation',async()=>{
  const {transformServer}=await import('../src/transform-server.mjs')
  const output=transformServer(await readFile(new URL('../../../index.js',import.meta.url),'utf8'))
  assert.ok(output.includes('signal: request.signal'))
  assert.ok(output.includes('signal: input.signal'))
})

test('creating and switching protect drafts, confirmation and compile identity', async()=>{
  const {transformClient}=await import('../src/transform-client.mjs')
  const body=transformClient(await readFile(new URL('../../../client.js',import.meta.url),'utf8'))
  for(const marker of ['beforeCreate: beforeChange','await navigation.flush();await flushDrafts()',"await beforeCreate?.()\n          const result = await api('create-project'",'setConfirmSync(false); setConfirmRemove(false); setTransfer(null); setFocusFile(null); lastAttempt.current = null','lastAttempt.current = compileId.current']) assert.ok(body.includes(marker),marker)
})

test('character layout preserves the original class actions and removes duplicate empty panels',async()=>{
  const {transformClient}=await import('../src/transform-client.mjs')
  const body=transformClient(await readFile(new URL('../../../client.js',import.meta.url),'utf8'))
  for(const text of ['React.cloneElement(contentExtra,{update,applyProject','setConfirmDelete(true)','onDeleteCharacter(deleteTarget.className)','onRescan: rescan'])assert.ok(body.includes(text),text)
})
test('starting equipment counts repeated entries and preserves fallback lists',async()=>{
  const {startingCount}=await import('../src/shell/model.mjs')
  assert.equal(startingCount([{count:3},{count:1}],['A','B']),4)
  assert.equal(startingCount([],['A','B']),2)
  assert.equal(startingCount(),0)
})
