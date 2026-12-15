import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { register } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { runInNewContext } from 'node:vm'
import { smokeStudio } from '../../shared/smoke.mjs'

// DSH provides this schema dependency at runtime. Resolve just that import in
// the probe process, without changing the package or loading a real profile.
function stubSchema() {
  const schema = 'export default { object: shape => shape, string: () => String, array: () => ({ default: value => value }) }'
  const loader = [
    'export function resolve(name, context, next) {',
    "  if (name === '@deepseek-ai/schemastery') return {shortCircuit:true, url:'data:text/javascript," + encodeURIComponent(schema) + "'}",
    '  return next(name, context)',
    '}',
  ].join('\n')
  register('data:text/javascript,' + encodeURIComponent(loader))
}

function checkClient(source, version) {
  assert.ok(source.includes('v' + version))
  assert.doesNotMatch(source, /codex-t\d+|__DSH_VERSION__|__STUDIO_VERSION_SLOT__/)
  let client
  const slots = new Map()
  runInNewContext(source, { window: { __ModuleLoader__: { load(value) { client = value } } } }, { filename: 'client.js' })
  assert.equal(client.id, 'dsh-mod-studio')
  client.factory(() => ({ createElement: (tag, props, child) => ({ tag, props, child }) })).apply({
    effect: install => install(),
    locale: { bind: () => key => key, register() {} },
    slots: { inject: (_, install) => install(), register: (spec, fn) => slots.set(spec.name, fn) },
    on: event => assert.equal(event, 'theme/change'),
  })
  assert.ok(slots.has('sidebar.panellist'))
  const { child } = slots.get('main')()
  assert.equal(child.tag, 'iframe')
  assert.match(child.props.srcDoc, /<main id="studio">/)
}

async function probe(dir, home) {
  stubSchema()
  const read = name => readFile(path.join(dir, name), 'utf8')
  const { version } = JSON.parse(await read('package.json'))
  checkClient(await read('client.js'), version)
  const { inject, apply } = await import(pathToFileURL(path.join(dir, 'index.js')))
  assert.deepEqual(inject, ['connection'])
  let route
  const tools = new Map()
  const workspace = path.join(home, 'workspace')
  const data = path.join(workspace, '.studio')
  const ctx = {
    inject: (_, install) => install(ctx),
    effect: install => install(),
    tools: { register: tool => tools.set(tool.name, tool) },
    connection: { fetch: { register: value => { route = value } } },
  }
  apply(ctx, { workspace, data })
  assert.deepEqual([...tools.keys()].sort(), ['mod_studio', 'mod_studio_write'])
  for (const tool of tools.values()) assert.ok(tool.description.includes('native DSH ' + version))
  assert.equal(route.path, '/api/mod-studio')
  assert.deepEqual(route.methods, ['POST'])
  async function dispatch(action, payload = {}, headers = {}) {
    const response = await route.fetch(new Request('http://studio.invalid' + route.path, {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ name: 'creation_studio_action', arguments: { action, payload } }),
    }))
    const reply = await response.json()
    assert.equal(response.status, reply.status)
    return reply
  }
  assert.equal((await dispatch('state', {}, { 'sec-fetch-site': 'cross-site' })).status, 403)
  const reader = tools.get('mod_studio'), writer = tools.get('mod_studio_write')
  await assert.rejects(reader.execute({ action: 'sync', write: true }), /只读工具/)
  await assert.rejects(reader.execute({ action: 'clear' }), /不支持/)
  const shared = await smokeStudio(workspace, dispatch, async args =>
    (await (args.write ? writer : reader).execute(args)).data)
  const current = (await reader.execute({ action: 'status' })).data.project.root
  assert.equal(current, (await dispatch('state')).body.root)
  const scope={projectRoot:current,modId:(await dispatch('state')).body.project.modId}
  assert.equal((await dispatch('desktop-rules-read',scope)).status,200)
  assert.equal((await dispatch('desktop-rules-read',{...scope,modId:'Other'})).status,409)
  assert.equal((await dispatch('entry-test-read',scope)).status,200)
  const offline=await dispatch('entry-impl-capability',{...scope,executor:'dsh'})
  assert.equal(offline.body.ok,false)
  assert.match(offline.body.error.message,/普通 DSH 会话接口不可用/)
  const state = path.join(data, 'mod-studio', 'state.json')
  assert.equal(JSON.parse(await readFile(state, 'utf8')).root, current)
  await assert.rejects(readFile(path.join(home, 'mod-studio', 'state.json')), { code: 'ENOENT' })
  const git = reader.output.render({}, { action: 'git-status', text: 'status', data: { repo: false } })
  assert.deepEqual(JSON.parse(git[1].text), { repo: false })
  await assert.rejects(writer.execute({ action: 'clear', projectRoot: home }), /project changed/i)
  assert.equal((await dispatch('state')).body.root, current)
  assert.equal((await writer.execute({ action: 'clear', projectRoot: current })).data.ok, true)
  assert.equal((await dispatch('state')).body.root, null)
  assert.equal(process.env.DSH_HOME, home)
  await assert.rejects(readFile(state), { code: 'ENOENT' })
  // Re-loading the same module may reuse its original data directory, never a
  // mixture of a cached engine with a new configuration.
  apply(ctx, { workspace, data })
  assert.equal((await dispatch('state')).status, 200)
  const alternate = path.join(workspace, '.alternate')
  const old = path.join(alternate, 'mod-studio', 'state.json')
  const stale = JSON.stringify({root:path.join(workspace,'missing-project')})
  await mkdir(path.dirname(old), {recursive:true})
  await writeFile(old, stale)
  await writeFile(old+'.bak', 'original backup')
  apply(ctx, { workspace, data: alternate })
  const rebound = await dispatch('state')
  assert.equal(rebound.status, 400)
  assert.match(rebound.body.error.message, /数据目录已改变/)
  assert.equal(await readFile(old,'utf8'),stale)
  assert.equal(await readFile(old+'.bak','utf8'),'original backup')
  return { version, tools: [...tools.keys()], route: route.path, clientRegistration: true, ...shared }
}

// A fresh process also avoids sharing the vendored engine's ESM home binding
// across consecutive probes of the same artifact.
export async function verifyNative(packageDir) {
  const { stdout } = await promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), path.resolve(packageDir)],
    { windowsHide: true, timeout: 120000 })
  return JSON.parse(stdout)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = path.resolve(process.argv[2])
  const home = await realpath(await mkdtemp(path.join(os.tmpdir(), 'studio-native-')))
  try {
    process.env.DSH_HOME = home
    console.log(JSON.stringify(await probe(dir, home)))
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}
