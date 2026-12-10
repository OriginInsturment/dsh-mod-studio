import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, readdir, link, symlink } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { RECORD_KINDS, recordFile, readRecord, writeRecord, appendRecord } from '../src/project-data.mjs'

async function tempDir(prefix) {
  return mkdtemp(path.join(os.tmpdir(), prefix))
}
const rejects = code => error => error.code === code

test('records live under .modstudio/<kind> and round-trip', async () => {
  const root = await tempDir('studio-data-')
  assert.deepEqual(RECORD_KINDS, ['design', 'records'])
  await writeRecord(root, 'records', 'migrations', { a: 1 })
  assert.deepEqual(await readRecord(root, 'records', 'migrations'), { a: 1 })
  const file = await recordFile(root, 'records', 'migrations')
  assert.ok(path.isAbsolute(file))
  assert.ok(file.endsWith(path.join('.modstudio', 'records', 'migrations.json')))
})

test('missing record reads as null', async () => {
  const root = await tempDir('studio-data-')
  assert.equal(await readRecord(root, 'design', 'none'), null)
})

test('invalid kind or name is rejected', async () => {
  const root = await tempDir('studio-data-')
  await assert.rejects(recordFile(root, 'manifest', 'ok'), rejects('studio-codex/record-path'))
  for (const name of ['../x', 'Manifest', 'a/b', '']) {
    await assert.rejects(readRecord(root, 'records', name), rejects('studio-codex/record-path'))
    await assert.rejects(writeRecord(root, 'records', name, {}), rejects('studio-codex/record-path'))
  }
})

test('a junction under .modstudio cannot escape the project', async () => {
  const root = await tempDir('studio-data-')
  const outside = await tempDir('studio-outside-')
  await mkdir(path.join(root, '.modstudio'))
  await symlink(outside, path.join(root, '.modstudio', 'records'), process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(writeRecord(root, 'records', 'escape', { a: 1 }), rejects('studio-codex/record-path'))
  await assert.rejects(readRecord(root, 'records', 'escape'), rejects('studio-codex/record-path'))
  assert.deepEqual(await readdir(outside), [])
})

test('append keeps the newest entries up to the limit', async () => {
  const root = await tempDir('studio-data-')
  let result
  for (let n = 1; n <= 5; n++) result = await appendRecord(root, 'records', 'log', { n }, { limit: 3 })
  assert.deepEqual(result, { entries: 3 })
  const saved = await readRecord(root, 'records', 'log')
  assert.equal(saved.version, 1)
  assert.deepEqual(saved.entries.map(e => e.n), [3, 4, 5])
})

test('oversized entries are refused', async () => {
  const root = await tempDir('studio-data-')
  await assert.rejects(
    appendRecord(root, 'records', 'log', { text: 'x'.repeat(70000) }),
    rejects('studio-codex/record-too-large')
  )
  assert.equal(await readRecord(root, 'records', 'log'), null)
})

test('the ownership manifest is never touched', async () => {
  const root = await tempDir('studio-data-')
  const manifest = path.join(root, '.modstudio', 'manifest.json')
  await mkdir(path.dirname(manifest), { recursive: true })
  await writeFile(manifest, '{"keep":true}')
  await writeRecord(root, 'design', 'plan', { a: 1 })
  await writeRecord(root, 'records', 'migrations', { a: 1 })
  await appendRecord(root, 'records', 'log', { n: 1 })
  await readRecord(root, 'design', 'plan')
  assert.equal(await readFile(manifest, 'utf8'), '{"keep":true}')
})

test('refuses invalid limits and never follows an existing temp file', async () => {
  const root = await tempDir('record-')
  await assert.rejects(appendRecord(root,'records','log',{}, { limit: 0 }))
  const tmp = await recordFile(root,'records','log') + '.tmp'
  await mkdir(path.dirname(tmp), { recursive:true })
  await writeFile(tmp,'keep')
  await writeRecord(root,'records','log',{})
  assert.equal(await readFile(tmp,'utf8'),'keep')
})
test('rejects linked .modstudio and links to external records', async () => {
  const root = await tempDir('record-'), external = await tempDir('outside-')
  await symlink(external,path.join(root,'.modstudio'),'junction')
  await assert.rejects(writeRecord(root,'records','log',{}),rejects('studio-codex/record-path'))
  const second = await tempDir('second-')
  const file = await recordFile(second,'records','record')
  await mkdir(path.dirname(file),{recursive:true})
  await writeFile(path.join(external,'test.json'),'{}')
  await link(path.join(external,'test.json'),file)
  await assert.rejects(readRecord(second,'records','record'),rejects('studio-codex/record-path'))
})

test('incompatible record envelopes stay intact',async()=>{
  const root=await tempDir('record-')
  for(const value of [null,{version:2,entries:[]},{version:1,entries:1}]){
    await writeRecord(root,'records','log',value)
    const file=await recordFile(root,'records','log'), before=await readFile(file)
    await assert.rejects(appendRecord(root,'records','log',{}),rejects('studio-codex/record-format'))
    assert.deepEqual(await readFile(file),before)
  }
})
