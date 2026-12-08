import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import test from 'node:test'

const source = await fs.readFile('client.js', 'utf8')
const tick = async () => { for (let i = 0; i < 30; i++) await Promise.resolve() }
function harness(name, props) {
  let spec, cursor = 0, effects = [], tree
  const cells = []
  const React = {
    Fragment: 'fragment', createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(initial) { const i = cursor++; cells[i] ??= { value: typeof initial === 'function' ? initial() : initial }; return [cells[i].value, v => { cells[i].value = typeof v === 'function' ? v(cells[i].value) : v }] },
    useRef(initial) { const i = cursor++; cells[i] ??= { current: initial }; return cells[i] },
    useEffect(fn, deps) { const i = cursor++; const old = cells[i]; if (!old || deps.some((v, j) => v !== old.deps[j])) { cells[i] = { deps, cleanup: old?.cleanup }; effects.push(() => { cells[i].cleanup?.(); cells[i].cleanup = fn() }) } },
  }
  vm.runInNewContext(source.replace("      inject: ['slots', 'locale'],", "      Wrapper: StudioDirectoryPanel, Browser: DirectoryBrowser,\n      inject: ['slots', 'locale'],"), { window: { __ModuleLoader__: { load: value => { spec = value } } }, AbortController, console })
  const plugin = spec.factory(() => React)
  const render = () => { cursor = 0; tree = plugin[name](props); const pending = effects; effects = []; pending.forEach(fn => fn()); return tree }
  const nodes = (v = tree) => !v || typeof v !== 'object' ? [] : Array.isArray(v) ? v.flatMap(nodes) : [v, ...v.children.flatMap(nodes)]
  return { render, nodes, unmount: () => cells.forEach(c => c.cleanup?.()) }
}
const base = { t: key => key }
test('local Desktop bridge precedes Host capability; remote connections do not use local bridge', async () => {
  let spec, panel, nativeCalls = 0, hostCalls = 0
  const desktop = { pick: async () => { nativeCalls++; return null } }
  const context = { window: { __ModuleLoader__: { load: value => { spec = value } } }, __DSH_DIRECTORY_PICKER__: desktop, URL, document: { baseURI: 'http://localhost/' }, fetch: async () => { hostCalls++; return { ok: true, json: async () => ({ ok: true, kind: 'browse' }) } } }
  vm.runInNewContext(source, context)
  let isLoopback = true
  const ctx = { locale: { bind: () => base.t, register() {} }, effect: fn => fn(), slots: { inject: (_name, fn) => fn(), register: options => { if (options.name === 'main') panel = options.inject() } }, get: name => name === 'remote' ? { $host: { isLoopback } } : undefined }
  spec.factory(() => ({})).apply(ctx)
  assert.equal(await panel.directoryKind(), 'native'); assert.equal(hostCalls, 0)
  assert.equal(await panel.pickNativeDirectory(), null); assert.equal(nativeCalls, 1)
  isLoopback = false
  assert.equal(await panel.directoryKind(), 'browse'); assert.equal(hostCalls, 1); assert.equal(nativeCalls, 1)
})
test('browse backend never calls native pick; shares request and resolves selection', async () => {
  let native = 0
  const h = harness('Wrapper', { ...base, directoryKind: async () => 'browse', pickNativeDirectory: async () => { native++ } })
  const pick = h.render().children[0].props.pickDirectory
  const a = pick(), b = pick(); assert.equal(a, b)
  await tick(); h.render()
  h.nodes().find(n => n.type?.name === 'DirectoryBrowser').props.onPicked('D:\\Mods')
  assert.equal(await a, 'D:\\Mods'); assert.equal(native, 0)
})
test('native cancellation stays null; failures do not start browse', async () => {
  const h = harness('Wrapper', { ...base, directoryKind: async () => 'native', pickNativeDirectory: async () => null })
  assert.equal(await h.render().children[0].props.pickDirectory(), null)
  const bad = harness('Wrapper', { ...base, directoryKind: async () => 'native', pickNativeDirectory: async () => { throw new Error('denied') } })
  await assert.rejects(bad.render().children[0].props.pickDirectory(), /denied/)
  assert.equal(bad.render().children[1], null)
})
test('unknown capability reports manual path fallback; unmount settles pending request', async () => {
  const bad = harness('Wrapper', { ...base, directoryKind: async () => 'future' })
  await assert.rejects(bad.render().children[0].props.pickDirectory(), /source.pickUnavailable/)
  const h = harness('Wrapper', { ...base, directoryKind: async () => 'browse' })
  const pending = h.render().children[0].props.pickDirectory(); await tick(); h.render(); h.unmount()
  assert.equal(await pending, null)
})
test('directory navigation aborts stale scans and confirms only a successfully listed path', async () => {
  const calls = []
  const h = harness('Browser', { ...base, listDirectory: (target, signal) => new Promise(resolve => calls.push({ target, signal, resolve })) })
  h.render()
  const listing = path => ({ path, entries: [{ path: path + '/child', name: 'child' }], crumbs: [{ path: '/', name: '/' }], truncated: false })
  calls[0].resolve(listing('/a')); await tick(); h.render()
  h.nodes().find(n => n.props.className === 'ms2-sourceRow').props.onClick(); h.render()
  h.nodes().find(n => n.type === 'nav').children[0][0].props.onClick(); h.render()
  assert.equal(calls[1].signal.aborted, true)
  calls[2].resolve(listing('/')); await tick(); h.render()
  calls[1].resolve(listing('/stale')); await tick(); h.render()
  const input = h.nodes().find(n => n.type === 'input')
  assert.equal(input.props.value, '/')
  input.props.onChange({ target: { value: 'E:\\Other' } }); h.render()
  assert.equal(h.nodes().find(n => n.children.includes('directory.select')).props.disabled, true)
  h.unmount(); assert.equal(calls[2].signal.aborted, true)
})

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-compat-'))
process.env.DSH_HOME = temp
const { apply } = await import('../index.js')
test('host capability uses declared kind, not guessed methods; tool respects queued cancellation and renders data', async () => {
  let kind = 'browse', route, tool
  const scoped = { get: name => name === 'directoryPicker' ? { capability: () => ({ kind }) } : undefined, effect: fn => fn(), connection: { fetch: { register: r => { if (r.path === 'api/mod-studio' || r.path === '/api/mod-studio') route = r } } }, tools: { register: t => { tool = t } } }
  apply({ inject: (deps, fn) => { if (!deps.includes('systemPrompt')) fn(scoped) } })
  const call = async () => (await route.fetch(new Request('http://localhost/api/mod-studio', { method: 'POST', body: JSON.stringify({ action: 'directory-capability' }) }))).json()
  try {
    assert.equal((await call()).kind, 'browse'); kind = 'native'; assert.equal((await call()).kind, 'native'); kind = 'future'; assert.equal((await call()).kind, 'unsupported')
    for (const args of [null, {}, { action: 'unknown' }, { action: 'sync', write: 'true' }, { action: 'parse', kinds: ['unknown'] }, { action: 'status', extra: true }]) await assert.rejects(tool.execute(args), /Invalid mod_studio argument/)
    const controller = new AbortController()
    const queued = tool.execute({ action: 'status' }, { signal: controller.signal }); controller.abort()
    await assert.rejects(queued, { name: 'AbortError' })
    for (const action of ['preview', 'drafts']) {
      const rendered = tool.output.render({}, { action, text: 'summary', data: { content: 'actual document' } })
      assert.match(rendered[1].text, /actual document/)
    }
  } finally { await fs.rm(temp, { recursive: true, force: true }) }
})
