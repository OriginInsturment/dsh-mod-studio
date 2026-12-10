import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import vm from 'node:vm'
import test from 'node:test'

const source = await (async () => {
  for (const file of ['client.js', 'client.js']) {
    try { return await fs.readFile(file, 'utf8') } catch {}
  }
  throw new Error('client.js not found for client-races test')
})()
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }
function harness(component = 'Panel', componentProps) {
  let spec, cursor = 0, pending = [], tree
  const cells = [], timers = new Map(), requests = []
  let timerId = 0
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(initial) { const i = cursor++; cells[i] ??= { value: typeof initial === 'function' ? initial() : initial }; return [cells[i].value, (value) => { cells[i].value = typeof value === 'function' ? value(cells[i].value) : value }] },
    useRef(initial) { const i = cursor++; cells[i] ??= { current: initial }; return cells[i] },
    useCallback(fn) { cursor++; return fn },
    useEffect(fn, deps) { const i = cursor++; const old = cells[i]; if (!old || deps.some((v, j) => v !== old.deps[j])) { cells[i] = { deps, cleanup: old?.cleanup }; pending.push(() => { cells[i].cleanup?.(); cells[i].cleanup = fn() }) } },
  }
  const context = vm.createContext({ console, URL, Set, Map, Date, document: { baseURI: 'http://localhost/' }, window: { addEventListener() {}, removeEventListener() {}, __ModuleLoader__: { load(value) { spec = value } }, localStorage: { getItem: () => null, setItem() {} } }, setTimeout: (fn) => { timers.set(++timerId, fn); return timerId }, clearTimeout: (id) => timers.delete(id), fetch: (_url, options) => { const request = { body: JSON.parse(options.body), ...deferred() }; requests.push(request); return request.promise } })
  // Expose the real component and queue without maintaining a second implementation.
  vm.runInContext(source.replace('      inject: [\'slots\', \'locale\'],', '      Panel: ModStudioPanel, Source: SourceAreaPage, queue: createDraftSaveQueue,\n      inject: [\'slots\', \'locale\'],'), context)
  const plugin = spec.factory(() => React)
  const render = () => { cursor = 0; tree = plugin[component](componentProps || { t: (key) => key, pickDirectory: async () => 'B' }); const effects = pending; pending = []; effects.forEach((fn) => fn()); return tree }
  const nodes = (value = tree) => !value || typeof value !== 'object' ? [] : Array.isArray(value) ? value.flatMap(nodes) : [value, ...value.children.flatMap(nodes)]
  const find = (predicate) => nodes().find(predicate)
  const respond = (request, body) => request.resolve({ ok: true, status: 200, json: async () => ({ ok: true, ...body }) })
  const state = (root, title = 'old') => ({ project: { root }, drafts: { design: [{ uid: 'doc', title }] } })
  const init = async () => { render(); respond(requests.find((r) => r.body.action === 'state'), state('A')); respond(requests.find((r) => r.body.action === 'source-state'), { state: { configured: true, exists: true, hasProject: true } }); await tick(); render(); render() }
  const design = () => { find((n) => n.props.className?.startsWith('ms2-navItem') && n.children.some((c) => c?.children?.includes('tab.design'))).props.onClick(); render(); return find((n) => n.type?.name === 'DesignPage').props }
  return { plugin, render, find, requests, respond, state, init, design, timers }
}

test('save queue serializes writes and continues after a rejected save', async () => {
  const h = harness(), first = deferred(), calls = []
  const save = h.plugin.queue(async (s) => { calls.push(s); if (s === 1) await first.promise })
  const a = save(1); const rejection = assert.rejects(a, /offline/); const b = save(2)
  await tick(); assert.deepEqual(calls, [1]); first.reject(new Error('offline')); await rejection; await b; assert.deepEqual(calls, [1, 2])
})

test('project switch waits for dirty snapshot save with its original root', async () => {
  const h = harness(); await h.init(); const oldDesign = h.design()
  oldDesign.onChange([{ uid: 'doc', title: 'new' }]); h.render()
  const choose = h.find((n) => n.props.title === 'project.choose').props.onClick()
  await tick()
  const save = h.requests.find((r) => r.body.action === 'save-drafts')
  assert.equal(save.body.projectRoot, 'A'); assert.equal(save.body.drafts.design[0].title, 'new')
  assert.equal(h.requests.some((r) => r.body.action === 'set-project'), false)
  h.respond(save, {}); await tick()
  const change = h.requests.find((r) => r.body.action === 'set-project'); assert.equal(change.body.root, 'B')
  h.respond(change, h.state('B', 'B doc')); await choose; h.render()
  // A delayed import callback belonging to A must not change B.
  oldDesign.onChange([{ uid: 'bad', title: 'A leaked' }]); h.render()
  assert.equal(h.design().docs[0].title, 'B doc')
})

test('failed flush prevents project switch and retains editable drafts', async () => {
  const h = harness(); await h.init(); h.design().onChange([{ uid: 'doc', title: 'new' }]); h.render()
  const choose = h.find((n) => n.props.title === 'project.choose').props.onClick(); await tick()
  h.requests.find((r) => r.body.action === 'save-drafts').reject(new Error('offline')); await choose; h.render()
  assert.equal(h.requests.some((r) => r.body.action === 'set-project'), false)
  assert.equal(h.design().docs[0].title, 'new')
  assert.ok(h.find((n) => n.type === 'button' && n.children.includes('common.retry')))
})

test('sync locks editing and waits for the prior draft write', async () => {
  const h = harness(); await h.init(); const design = h.design(); design.onChange([{ uid: 'doc', title: 'saved' }]); h.render()
  h.find((n) => n.type === 'button' && n.children.includes('sync.button')).props.onClick(); h.render()
  const syncing = h.find((n) => n.type === 'button' && n.children.includes('sync.confirm')).props.onClick(); h.render(); await tick()
  assert.equal(h.find((n) => n.type === 'fieldset').props.disabled, true)
  design.onChange([{ uid: 'doc', title: 'late' }]); h.render()
  assert.equal(h.requests.some((r) => r.body.action === 'sync'), false)
  h.respond(h.requests.find((r) => r.body.action === 'save-drafts'), {}); await tick()
  const sync = h.requests.find((r) => r.body.action === 'sync'); assert.equal(sync.body.projectRoot, 'A'); assert.equal(sync.body.drafts.design[0].title, 'saved')
  h.respond(sync, h.state('A', 'saved')); await syncing; h.render()
  assert.equal(h.design().docs[0].title, 'saved')
})

test('late source pagination cannot replace a newer selected file', async () => {
  const h = harness('Source', { t: (key) => key, status: { root: 'source', configured: true, exists: true, hasProject: true } })
  h.render(); h.respond(h.requests[0], { entries: [{ path: 'a', name: 'a' }, { path: 'b', name: 'b' }] }); await tick(); h.render()
  const clickFile = (name) => h.find((n) => n.props.className === 'ms2-sourceRow' && n.props.key === name).props.onClick()
  const openingA = clickFile('a'); h.respond(h.requests.at(-1), { path: 'a', offset: 1, lines: 1, text: 'a1' }); await openingA; h.render()
  const more = h.find((n) => n.type === 'button' && n.children.includes('source.loadMore')).props.onClick(); const moreRequest = h.requests.at(-1)
  const openingB = clickFile('b'); h.respond(h.requests.at(-1), { path: 'b', offset: 1, lines: 1, text: 'b1' }); await openingB; h.render()
  h.respond(moreRequest, { path: 'a', offset: 2, lines: 1, text: 'a2' }); await more; h.render()
  assert.equal(h.find((n) => n.props.className === 'ms2-sourceCode' || n.props.className === 'ms2-pre ms2-sourceCode').children[0], '1: b1')
})

test('rescan replaces project and index together without replacing dirty drafts', async () => {
  const h = harness(); await h.init()
  h.design().onChange([{ uid: 'doc', title: 'unsaved local' }]); h.render()
  const pending = h.find(n => n.props.title === 'project.refresh').props.onClick(); await tick()
  const result = { ...h.state('A', 'server old'), project: { root: 'A', cards: [{ className: 'NewCard' }] }, scan: { filesScanned: 2, items: [{ className: 'NewCard' }] }, lastSync: null }
  h.respond(h.requests.find(r => r.body.action === 'scan'), result); await pending; h.render()
  const design = h.design()
  assert.equal(design.project.cards[0].className, 'NewCard')
  assert.equal(design.docs[0].title, 'unsaved local')
})

test('switching project removes the previous sync report from the panel', async () => {
  const h = harness(); await h.init()
  h.find(n => n.type === 'button' && n.children.includes('sync.button')).props.onClick(); h.render()
  const syncing = h.find(n => n.type === 'button' && n.children.includes('sync.confirm')).props.onClick(); await tick()
  h.respond(h.requests.find(r => r.body.action === 'sync'), { ...h.state('A'), report: { at: '2026-01-01' }, lastSync: { at: '2026-01-01', written: ['A.cs'] } }); await syncing; h.render()
  assert.ok(h.find(n => n.type?.name === 'SyncReport').props.report)
  const choose = h.find(n => n.props.title === 'project.choose').props.onClick(); await tick()
  h.respond(h.requests.find(r => r.body.action === 'set-project'), { ...h.state('B'), lastSync: null }); await choose; h.render()
  assert.equal(h.find(n => n.type?.name === 'SyncReport').props.report, null)
})

test('package file list contains exported client entry', async () => {
  const manifestPath = await (async () => {
    for (const file of ['package.json', 'package.json']) {
      try { await fs.access(file); return file } catch {}
    }
    throw new Error('package.json not found')
  })()
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
  assert.ok(manifest.files.includes(manifest.exports['./client'].replace(/^\.\//, '')))
})
