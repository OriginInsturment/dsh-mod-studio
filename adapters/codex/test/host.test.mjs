import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, symlink, realpath } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHost } from '../src/host.mjs'

async function fixture() {
  const home = await mkdtemp(path.join(os.tmpdir(), 'studio-host-'))
  const workspace = path.join(home, 'workspace')
  await mkdir(workspace)
  const data = path.join(workspace, 'data')
  const config = { workspace, data, excludedRoots: [] }
  const load = () => import(new URL(`../../../index.js?host=${crypto.randomUUID()}`, import.meta.url))
  return { home, workspace, data, config, load, host: await createHost(config, load) }
}

test('isolated empty Host exposes the same model tool and HTTP store', async () => {
  const { host, workspace } = await fixture()
  assert.equal(typeof host.agent, 'function')
  const reply = await host.dispatch('state')
  assert.equal(reply.body.root, null)
  const status = await host.agent({ action: 'status' })
  assert.equal(status.data.project, null)
  const defaults = await host.agent({ action: 'defaults' })
  const parent = await realpath(workspace)
  assert.equal(defaults.data.defaultParent, parent)
  assert.ok(defaults.text.includes('Default parent: ' + parent))
  await assert.rejects(host.agent({ action: 'surprise' }), /action|invalid|unknown/i)
})

test('external documents are explicit absolute picks and other formats stay rejected', async () => {
  const { host, home } = await fixture()
  const external = path.join(home, 'external.md')
  await writeFile(external, 'outside')
  // 1.1.2 lets the user reference a picked document anywhere, but only documents.
  assert.equal((await host.dispatch('read-external-doc', { path: external })).body.text, 'outside')
  const image = path.join(home, 'photo.png')
  await writeFile(image, 'png')
  await assert.rejects(host.dispatch('read-external-doc', { path: image }), /Markdown|文本|DOCX/)
})

test('new upstream project actions reject stale project identities before execution', async () => {
  const { host } = await fixture()
  for (const action of ['delete-character', 'pools', 'create-pool', 'delete-pool', 'compile-project', 'concept', 'parse-concept', 'save-concept', 'clear-concept']) {
    const reply = await host.dispatch(action, { projectRoot: 'stale-project' })
    assert.equal(reply.status, 409, action)
  }
})

test('concept imports cannot read outside the authorized workspace or project', async () => {
  const { host, home, workspace } = await fixture()
  const file = path.join(home, 'outside-concept.md')
  await writeFile(file, '# Outside concept')
  let project = path.join(workspace, 'ConceptExample')
  await mkdir(project)
  await writeFile(path.join(project, 'project.godot'), 'config_version=5\n')
  await writeFile(path.join(project, 'ConceptExample.csproj'), '<Project><PropertyGroup><RootNamespace>ConceptExample</RootNamespace></PropertyGroup></Project>')
  const source = path.join(workspace, 'ConceptSource')
  await mkdir(source)
  await writeFile(path.join(source, 'project.godot'), 'config_version=5\n')
  await host.agent({ action: 'open', project, source })
  project = (await host.dispatch('state')).body.root
  await assert.rejects(host.agent({ action: 'concept-import', path: file }), /workspace|selected project/i)
  await host.dispatch('save-drafts', { projectRoot: project, drafts: { design: [{ uid: 'external', title: 'External', sourcePath: file, content: '' }] } })
  await assert.rejects(host.agent({ action: 'concept-import', docUid: 'external' }), /workspace|selected project/i)
  for (const action of ['parse-concept', 'save-concept']) {
    await assert.rejects(host.dispatch(action, { projectRoot: project, docUid: 'external' }), /workspace|selected project/i)
  }
  const allowed = path.join(project, 'concept.md')
  await writeFile(allowed, '# Authorized concept')
  await host.dispatch('save-drafts', { projectRoot: project, drafts: { design: [{ uid: 'internal', title: 'Internal', sourcePath: allowed, content: '' }] } })
  const parsed = await host.dispatch('parse-concept', { projectRoot: project, docUid: 'internal' })
  assert.equal(parsed.status, 200)
  assert.equal(parsed.body.document.path, await realpath(allowed))
})

test('concept storage cannot follow an external data junction', async () => {
  const { home, data, config, load } = await fixture()
  const external = path.join(home, 'external-concepts')
  await mkdir(external)
  await mkdir(path.join(data, 'mod-studio'), { recursive: true })
  await symlink(external, path.join(data, 'mod-studio', 'concepts'), process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(createHost(config, load), /data|workspace/i)
})

test('source and project pickers browse external directories and show drive roots', async () => {
  const { host, home, workspace } = await fixture()
  const source = path.join(home, 'GameSource')
  await mkdir(path.join(source, 'src'), { recursive: true })
  await writeFile(path.join(source, 'project.godot'), 'config_version=5\n')
  const listed = await host.dispatch('directory-list', { path: source, purpose: 'source' })
  assert.equal(listed.body.path, await realpath(source))
  assert.ok(listed.body.entries.some(entry => entry.name === 'src'))
  assert.ok(listed.body.crumbs.some(entry => entry.path === path.parse(source).root))
  const parent = await host.dispatch('directory-list', { path: home, purpose: 'source' })
  assert.ok(parent.body.entries.some(entry => entry.name === 'GameSource'))
  assert.equal((await host.dispatch('source-configure', { path: source })).body.ok, true)
  const projectListing = await host.dispatch('directory-list', { path: source, purpose: 'project' })
  assert.equal(projectListing.body.path, await realpath(source))
  assert.ok(projectListing.body.roots.length > 0)
  assert.ok(projectListing.body.crumbs.some(entry => entry.path === path.parse(source).root))
  await assert.rejects(host.dispatch('directory-list', { path: workspace, purpose: 'invalid' }), /purpose/i)
})

test('source picker shows all folders but still rejects entering excluded paths and aliases', async () => {
  const { home, workspace, data, config, load } = await fixture()
  const excluded = path.join(home, 'ExcludedExample')
  await mkdir(excluded)
  const alias = path.join(home, 'SourceAlias')
  await symlink(excluded, alias, process.platform === 'win32' ? 'junction' : 'dir')
  for (const name of ['.agents', '.dotnet_home', 'node_modules']) await mkdir(path.join(home, name))
  const host = await createHost({ ...config, excludedRoots: [excluded] }, load)
  const listed = await host.dispatch('directory-list', { path: home, purpose: 'source' })
  for (const name of ['ExcludedExample', 'SourceAlias', '.agents', '.dotnet_home', 'node_modules']) {
    assert.ok(listed.body.entries.some(entry => entry.name === name), `Folder must remain visible: ${name}`)
  }
  const workspaceListing = await host.dispatch('directory-list', { path: workspace, purpose: 'source' })
  assert.ok(workspaceListing.body.entries.some(entry => entry.path === data))
  await assert.rejects(host.dispatch('directory-list', { path: excluded, purpose: 'source' }), /excluded/i)
  await assert.rejects(host.dispatch('directory-list', { path: alias, purpose: 'source' }), /excluded/i)
  await assert.rejects(host.dispatch('directory-list', { path: data, purpose: 'source' }), /data/i)
  await assert.rejects(host.dispatch('source-configure', { path: excluded }), /excluded/i)
})

test('project selection validates the actual directory and still rejects explicit exclusions', async () => {
  const { host, workspace, home, config, load } = await fixture()
  const outside = path.join(home, 'outside')
  await mkdir(outside)
  const link = path.join(workspace, 'link')
  await symlink(outside, link, process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(host.dispatch('set-project', { root: link }), /project|directory|工程/i)
  const blocked = path.join(workspace, 'blocked')
  await mkdir(blocked)
  const guarded = await createHost({ ...config, excludedRoots: [blocked] }, load)
  await assert.rejects(guarded.dispatch('set-project', { root: blocked }), /excluded|排除/i)
  for (const name of ['.agents', 'node_modules']) await mkdir(path.join(workspace, name))
  const listed = await guarded.dispatch('directory-list', { path: workspace })
  for (const name of ['blocked', 'link', '.agents', 'node_modules', 'data']) {
    assert.ok(listed.body.entries.some(entry => entry.name === name), `Folder must remain visible: ${name}`)
  }
})

test('malformed saved state is not silently erased', async () => {
  const { config, load, data } = await fixture()
  await mkdir(path.join(data, 'mod-studio'), { recursive: true })
  await writeFile(path.join(data, 'mod-studio', 'state.json'), '{broken')
  await assert.rejects(createHost(config, load), /JSON|state/i)
})

test('source clear and HTTP errors retain upstream semantics', async () => {
  const { host } = await fixture()
  const clear = await host.dispatch('source-clear')
  assert.equal(clear.body.ok, true)
  const invalid = await host.dispatch('not-an-action')
  assert.equal(invalid.status, 400)
  assert.equal(invalid.body.ok, false)
  assert.equal((await host.image('asset', 'anything', 'stale-project')).url, '')
})

test('data directory junction cannot load selections outside the workspace', async () => {
  const { home, workspace, config, load } = await fixture()
  const data = path.join(workspace, 'junction-data')
  const external = path.join(home, 'external-data')
  await mkdir(external)
  await symlink(external, data, process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(createHost({ ...config, data }, load), /data|workspace/i)
})

test('configuration requires an explicit workspace and accepts portable arguments', async () => {
  const { readConfig } = await import('../src/config.mjs')
  await assert.rejects(readConfig({ env: {}, argv: [] }), /STUDIO_WORKSPACE|workspace/i)
  const workspace = path.resolve('sample-workspace')
  const config = await readConfig({ env: {}, argv: ['--workspace', workspace] })
  assert.equal(config.workspace, workspace)
  assert.equal(config.data, path.join(workspace, 'studio-data'))
})

test('a top-level file cannot redirect project scanning to its parent', async () => {
  const { host, workspace } = await fixture()
  const file = path.join(workspace, 'project.csproj')
  await writeFile(file, '<Project />')
  await assert.rejects(host.dispatch('set-project', { root: file }), /directory/i)
  await assert.rejects(host.agent({ action: 'open', project: file }), /directory/i)
})
