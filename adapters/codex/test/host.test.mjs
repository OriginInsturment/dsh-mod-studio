import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, symlink } from 'node:fs/promises'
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
  const { host } = await fixture()
  assert.equal(typeof host.agent, 'function')
  const reply = await host.dispatch('state')
  assert.equal(reply.body.root, null)
  const status = await host.agent({ action: 'status' })
  assert.equal(status.data.project, null)
  await assert.rejects(host.agent({ action: 'surprise' }), /action|invalid|unknown/i)
})

test('external documents cannot bypass workspace permission', async () => {
  const { host, home } = await fixture()
  const external = path.join(home, 'external.md')
  await writeFile(external, 'outside')
  await assert.rejects(host.dispatch('read-external-doc', { path: external }), /workspace|工作区/i)
})

test('directory junctions and explicit exclusions are rejected before scanning', async () => {
  const { host, workspace, home, config, load } = await fixture()
  const outside = path.join(home, 'outside')
  await mkdir(outside)
  const link = path.join(workspace, 'link')
  await symlink(outside, link, process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(host.dispatch('set-project', { root: link }), /workspace|工作区/i)
  const blocked = path.join(workspace, 'blocked')
  await mkdir(blocked)
  const guarded = await createHost({ ...config, excludedRoots: [blocked] }, load)
  await assert.rejects(guarded.dispatch('set-project', { root: blocked }), /excluded|排除/i)
  const listed = await guarded.dispatch('directory-list', { path: workspace })
  assert.ok(!listed.body.entries.some(entry => entry.name === 'blocked' || entry.name === 'link'))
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
