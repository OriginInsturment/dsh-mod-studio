import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import os from 'node:os'
import path from 'node:path'
const execute = promisify(execFile)
const git = async (repo, ...args) => (await execute('git', ['-C', repo, ...args])).stdout.trim()
async function fixture() {
  const repo = await mkdtemp(path.join(os.tmpdir(), 'studio-update-'))
  await git(repo, 'init', '-b', 'main')
  await writeFile(path.join(repo, 'source.txt'), 'pinned\n')
  await git(repo, 'add', 'source.txt')
  await git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-m', 'baseline')
  await git(repo, 'remote', 'add', 'origin', path.join(repo, 'unavailable-remote'))
  return { repo, commit: await git(repo, 'rev-parse', 'HEAD') }
}
test('offline update check preserves HEAD and installed data', async () => {
  const { checkUpstream } = await import('../update-upstream.mjs')
  const { repo, commit } = await fixture()
  await assert.rejects(checkUpstream({ repo, pinnedCommit: commit }), /fetch|remote|repository|access/i)
  assert.equal(await git(repo, 'rev-parse', 'HEAD'), commit)
  assert.equal(await readFile(path.join(repo, 'source.txt'), 'utf8'), 'pinned\n')
})
test('dirty source tree is reported before fetch or merge', async () => {
  const { checkUpstream } = await import('../update-upstream.mjs')
  const { repo, commit } = await fixture()
  await writeFile(path.join(repo, 'source.txt'), 'user edit\n')
  await assert.rejects(checkUpstream({ repo, pinnedCommit: commit }), /uncommitted|dirty|commit/i)
  assert.equal(await git(repo, 'rev-parse', 'HEAD'), commit)
})

test('recording a reviewed merged revision pins canonical source hashes', async () => {
  const { recordUpstream } = await import('../update-upstream.mjs')
  const { repo } = await fixture()
  for (const file of ['index.js', 'client.js', 'semantic.js', 'design.js', 'scaffold.js', 'docx.js']) await writeFile(path.join(repo, file), 'export const value = 1\r\n')
  await writeFile(path.join(repo, 'package.json'), '{"version":"2.0.0"}')
  await git(repo, 'add', '.')
  await git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-m', 'reviewed source')
  const record = await recordUpstream({ repo, revision: 'HEAD' })
  assert.equal(record.version, '2.0.0')
  assert.equal(record.commit, await git(repo, 'rev-parse', 'HEAD'))
  assert.equal(Object.keys(record.files).length, 6)
  assert.equal(record.files['index.js'].length, 64)
})
