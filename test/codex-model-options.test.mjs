import test from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {mkdtemp, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {codexStatus, runCodex} from '../codex.mjs'

const task = {prompt: '测试', mode: 'text', display: 'background'}
const entry = {
  slug: 'example-1', display_name: 'Example 1', visibility: 'list', default_reasoning_level: 'low',
  supported_reasoning_levels: ['high', 'bogus', 'persistent', 'low', 'high'].map(effort => ({effort})),
  instructions: 'private'
}

async function fixture(t, models = [entry]) {
  const home = await mkdtemp(join(tmpdir(), 'bridge-codex-options-'))
  t.after(() => rm(home, {force: true, recursive: true}))
  for (const [key, value] of Object.entries({CODEX_HOME: home, AI_BRIDGE_CODEX_BIN: process.execPath})) {
    const previous = process.env[key]
    process.env[key] = value
    t.after(() => {
      if (previous === undefined) delete process.env[key]
      else process.env[key] = previous
    })
  }
  await writeFile(join(home, 'models_cache.json'), JSON.stringify({models}))
  const fake = {calls: [], start: {}, end: {}}
  t.mock.method(childProcess, 'spawn', (_, args) => {
    fake.calls.push(args)
    const cli = new EventEmitter()
    cli.kill = () => {}
    cli.stdout = new PassThrough()
    cli.stdin = new PassThrough()
    queueMicrotask(() => {
      if (args.includes('exec')) {
        cli.stdout.end([
          {type: 'thread.started', thread_id: '12345678-1234-4321-abcd-123456789012'},
          {type: 'turn.started', ...fake.start},
          {type: 'item.completed', item: {type: 'agent_message', text: '回复', model: 'ignore'}},
          {type: 'turn.completed', ...fake.end}
        ].map(row => JSON.stringify(row)).join('\n'))
      } else if (args.includes('list')) {
        cli.stdout.end('No MCP servers configured yet. Try `codex mcp add my-tool -- my-command`.')
      }
      cli.emit('close', 0)
    })
    return cli
  })
  return fake
}

test('Codex 模型列表过滤隐藏项和未知强度，不把目录默认值当作用户选择', async t => {
  const fake = await fixture(t, [
    null, entry, entry, {...entry, slug: '--bad'}, {...entry, slug: 'hidden', hidden: true},
    {...entry, slug: 'invisible', visibility: 'hide'},
    {...entry, slug: 'legacy', display_name: '<unsafe>', supported_reasoning_levels: null}
  ])
  assert.deepEqual(await codexStatus(), {
    available: true, models: ['example-1', 'legacy'],
    modelOptions: [
      {id: 'example-1', label: 'Example 1', efforts: ['low', 'high']},
      {id: 'legacy', label: 'legacy', efforts: []}
    ]
  })
  assert.deepEqual(fake.calls, [['login', 'status']])
})

test('单次选择仅写入本轮 exec，回执优先采用完成事件报告的模型和用量', async t => {
  const fake = await fixture(t)
  fake.start = {model: 'first'}
  fake.end = {model: 'reported-2', usage: {input_tokens: 10, cached_input_tokens: 3, output_tokens: 4, extra: 'private'}}
  assert.deepEqual(await runCodex({...task, model: 'example-1', effort: 'high'}), {
    text: '回复', reportedModel: 'reported-2', usage: {inputTokens: 10, outputTokens: 4, cachedInputTokens: 3}
  })
  const args = fake.calls.at(-1)
  const offset = args.indexOf('--model')
  assert.deepEqual(args.slice(offset, offset + 4), ['--model', 'example-1', '-c', 'model_reasoning_effort="high"'])
  fake.start = fake.end = {}
  assert.equal(await runCodex(task), '回复')
  for (const call of fake.calls.filter(call => call !== args)) {
    assert.ok(!call.some(arg => arg === '--model' || arg.startsWith('model_reasoning_effort=')))
  }
})

test('禁用的强度、不匹配的模型和非法参数均在投递前拒绝', async t => {
  const fake = await fixture(t)
  for (const effort of ['persistent', 'high"\nfoo="x', 'max', 'HIGH', ['low'], false, null]) {
    await assert.rejects(runCodex({...task, model: 'example-1', effort}))
  }
  await assert.rejects(runCodex({...task, model: 'absent', effort: 'low'}))
  assert.deepEqual(fake.calls, [])
})

test('可仅设置强度，缺少模型证据时不猜测，缺失用量不补零', async t => {
  const fake = await fixture(t)
  fake.end = {model: 'bad\nmodel', usage: {input_tokens: 3, output_tokens: 0}}
  assert.deepEqual(await runCodex({...task, effort: 'low'}), {
    text: '回复', usage: {inputTokens: 3, outputTokens: 0}
  })
  assert.ok(!fake.calls.at(-1).includes('--model'))
  assert.ok(fake.calls.at(-1).includes('model_reasoning_effort="low"'))
  fake.end = {usage: {input_tokens: -1, output_tokens: '2'}}
  assert.equal(await runCodex({...task, model: 'example-1'}), '回复')
  fake.start = {model_slug: 'reported-1'}
  assert.deepEqual(await runCodex(task), {text: '回复', reportedModel: 'reported-1'})
})
test('只指定模型时也检查最新目录，空目录拒绝',async t=>{
  const fake=await fixture(t,[])
  await assert.rejects(runCodex({...task,model:'example-1'}))
  assert.equal(fake.calls.length,0)
})
