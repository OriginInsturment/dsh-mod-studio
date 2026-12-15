import test from 'node:test'
import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, readFile, readdir, realpath, rename, rmdir, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { prepareWorkspace } from '../workspace.mjs'

const proposal = (file = 'sub/a.txt', content = '新内容\n') =>
  JSON.stringify({ summary: '修改建议', change: { file, content } })

async function fixture(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'bridge-workspace-'))
  const sub = join(root, 'sub')
  const a = join(sub, 'a.txt')
  const b = join(root, 'b.txt')
  await mkdir(sub)
  await writeFile(a, '原内容\r\n')
  await writeFile(b, 'other')
  t.after(async () => {
    await unlink(a)
    await unlink(b)
    await rmdir(sub)
    await rmdir(root)
  })
  const grant = { root, files: ['sub/a.txt'] }
  return { root, sub, a, b, grant }
}

test('only authorized UTF-8 reaches the model, preview precedes one atomic replacement', async t => {
  const { root, sub, a, b, grant } = await fixture(t)
  const { prompt, parse } = await prepareWorkspace(grant, 'sample')
  assert.ok(!prompt.includes('other') && !prompt.includes(root))
  assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)).files, [{ file: 'sub/a.txt', content: '原内容\r\n' }])
  const { summary, preview, apply } = parse(proposal())
  assert.equal(summary, '修改建议')
  assert.ok(preview.includes('原内容\r\n') && preview.includes('新内容\n'))
  assert.equal(await readFile(a, 'utf8'), '原内容\r\n')
  await apply()
  assert.equal(await readFile(a, 'utf8'), '新内容\n')
  assert.equal(await readFile(b, 'utf8'), 'other')
  assert.deepEqual(await readdir(sub), ['a.txt'])
  await assert.rejects(apply())
})

test('summary only and unchanged text offer no write action', async t => {
  const { grant } = await fixture(t)
  const { parse } = await prepareWorkspace(grant, { prompt: 'test' })
  assert.equal(parse('{"summary":"OK"}').apply, undefined)
  assert.equal(parse(proposal('sub/a.txt', '原内容\r\n')).apply, undefined)
})

test('rejects ambiguous, unlisted or multi-file proposals', async t => {
  const { grant, b } = await fixture(t)
  const { parse } = await prepareWorkspace(grant, 'test')
  for (const file of ['../b.txt', 'b.txt', b, 'sub/../sub/a.txt', 'sub/a.txt:foo', '__proto__'])
    assert.throws(() => parse(proposal(file)))
  for (const raw of ['{}', 'plain text', '{"summary":"x","changes":[]}', '{"summary":"x","change":[]}',
    proposal('sub/a.txt', 'a\0b'), proposal('sub/a.txt', '\ud800')]) assert.throws(() => parse(raw))
})

test('rejects traversal, absolute paths, hard links and binary input at grant time', async t => {
  const { root, a, b, grant } = await fixture(t)
  for (const files of [[], [a], ['../a.txt'], ['..\\a.txt'], ['.:stream'], ['b.txt', 'b.txt'], ['NUL']])
    await assert.rejects(prepareWorkspace({ root, files }, 'test'))
  const alias = join(root, 'alias')
  await link(a, alias)
  try {
    await assert.rejects(prepareWorkspace(grant, 'test'), /链接/)
  } finally { await unlink(alias) }
  for (const bytes of [Buffer.from([0xff]), Buffer.from([0, 42])]) {
    await writeFile(b, bytes)
    await assert.rejects(prepareWorkspace({ root, files: ['b.txt'] }, 'test'))
  }
})

test('refuses changed target or changed reference files and removes staging file', async t => {
  const { grant, sub, a, b } = await fixture(t)
  grant.files.push('b.txt')
  const first = await prepareWorkspace(grant, 'test')
  await writeFile(b, 'OTHER')
  await assert.rejects(first.parse(proposal()).apply())
  assert.deepEqual(await readdir(sub), ['a.txt'])
  const second = await prepareWorkspace(grant, 'test')
  await writeFile(a, 'external')
  await assert.rejects(second.parse(proposal()).apply())
  assert.equal(await readFile(a, 'utf8'), 'external')
})

test('replacing a directory by a junction or symlink prevents reading and writing', async t => {
  const { root, sub, grant } = await fixture(t)
  const { parse } = await prepareWorkspace(grant, 'test')
  const moved = join(root, 'moved')
  await rename(sub, moved)
  try {
    await symlink(moved, sub, process.platform === 'win32' ? 'junction' : 'dir')
    try {
      await assert.rejects(prepareWorkspace(grant, 'test'), /链接/)
      await assert.rejects(parse(proposal()).apply(), /链接/)
    } finally {
      if (process.platform === 'win32') await rmdir(sub)
      else await unlink(sub)
    }
  } finally { await rename(moved, sub) }
})
