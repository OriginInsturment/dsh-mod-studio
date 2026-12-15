import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { AiRunnerError, createAiRunner, runAi } from '../src/ai-runner.mjs'
import {mcpList} from './cli-profile-fixture.mjs'

const schema = {type:'object', properties:{text:{type:'string'}}, required:['text'], additionalProperties:false}
const prompt = '假想设计稿：测试中文\n--resume "a" $env:STUDIO_WORKSPACE & | ; 📘'
const request = {prompt, schema}

// A real, local Node child exercises OS pipe/exit ordering without ever invoking a model.
function fake(script, {timeoutMs, onLaunch} = {}) {
  const calls = []
  const run = createAiRunner({
    timeoutMs,
    executable: () => process.execPath,
    launch(file, args, options) {
      if(args.at(-1)==='list')return mcpList()
      const schemaPath = args[args.indexOf('--output-schema') + 1]
      const root = path.dirname(options.cwd)
      const call = {
        file, args, options, root, schemaPath, cwdContents: readdirSync(options.cwd),
        contents: readdirSync(root), schema: JSON.parse(readFileSync(schemaPath, 'utf8'))
      }
      calls.push(call)
      call.child = spawn(file, ['-e', script], options)
      onLaunch?.()
      return call.child
    }
  })
  return {run, calls}
}

const echo = "let text=''; process.stdin.setEncoding('utf8').on('data',x=>text+=x).on('end',()=>process.stdout.write(JSON.stringify({text})))"
const hang = 'setInterval(()=>{}, 1000)'

test('background CLI uses a fresh empty cwd, explicit lockdown, piped UTF-8 only and no shell', async () => {
  const {run, calls} = fake(echo)
  const results = await Promise.all([run(request), run({...request, prompt:'另一个虚构输入'})])
  assert.deepEqual(results, [{text:prompt}, {text:'另一个虚构输入'}])
  assert.notEqual(calls[0].root, calls[1].root)
  for (const {args, options, root, schemaPath, schema:read, contents, cwdContents} of calls) {
    assert.equal(options.shell, false)
    assert.equal(options.windowsHide, true)
    assert.deepEqual(options.stdio, ['pipe','pipe','pipe'])
    assert.equal(path.dirname(schemaPath), root)
    assert.deepEqual(cwdContents, [])
    assert.deepEqual(contents.sort(), ['empty','schema.json'])
    assert.deepEqual(read, schema)
    assert.ok(!JSON.stringify([args, options]).includes('假想设计稿'))
    for (const key of ['STUDIO_WORKSPACE','CODEX_THREAD_ID','OPENAI_API_KEY','OPENAI_BASE_URL'])
      assert.ok(!(key in options.env))
    assert.deepEqual(args.slice(0, 3), ['--ask-for-approval', 'never', 'exec'])
    assert.ok(!args.includes('--ignore-user-config')&&!args.some(a=>a.startsWith('model_provider=')))
    for (const flag of ['--ephemeral','--skip-git-repo-check','--strict-config',
      'web_search="disabled"','mcp_servers={}','project_doc_max_bytes=0']) assert.ok(args.includes(flag))
    for (const name of ['shell_tool','unified_exec','apps','plugins','hooks','memories','browser_use','multi_agent'])
      assert.equal(args[args.indexOf(name)-1], '--disable')
    assert.equal(args[args.indexOf('--sandbox')+1], 'read-only')
    assert.equal(args.at(-1), '-')
    assert.ok(!existsSync(root))
  }
})

test('pre-cancel or invalid input never starts the CLI', async () => {
  await assert.rejects(runAi({...request,signal:AbortSignal.abort('sensitive')}), /已取消/)
  await assert.rejects(runAi({...request, prompt:'   '}), /请求无效/)
  await assert.rejects(runAi({...request, schema:{type:'array'}}), /请求无效/)
})

test('cancel, timeout and oversized output kill the process and clean only after exit', async () => {
  const controller = new AbortController()
  for (const [script, opts, signal, reason] of [
    [hang, {onLaunch:()=>setImmediate(()=>controller.abort())},controller.signal,/已取消/],
    [hang, {timeoutMs:40},undefined,/超时/],
    ["process.stdout.write('A'.repeat(4194305));" + hang, {},undefined,/过大/]
  ]) {
    const {run, calls} = fake(script, opts)
    await assert.rejects(run({...request, signal}), reason)
    assert.equal(calls[0].child.killed, true)
    assert.ok(!existsSync(calls[0].root))
  }
})

test('invalid JSON, non-object and nonzero exit are rejected without echoing the child output', async () => {
  for (const script of [
    "console.log('private-input-not-json')", "console.log('[]')", "console.log('null')",
    "console.log('{}'); console.error('private-input'); process.exitCode=1"
  ]) {
    const {run, calls} = fake(script)
    await assert.rejects(run(request), err => err instanceof AiRunnerError && /AI 识别/.test(err.message) && !err.message.includes('private-input'))
    assert.ok(!existsSync(calls[0].root))
  }
})

test('missing executable does not expose local paths', async () => {
  const run = createAiRunner({executable:()=>path.join(process.execPath, 'private-path', 'missing-cli')})
  await assert.rejects(run(request), err => err instanceof AiRunnerError && /无法启动|无法确认.*MCP/.test(err.message) && !err.message.includes('private-path'))
})

test('反馈分析仅将已核准截图以独立临时文件交给 CLI，模型工作目录为空，结束清理',async()=>{
  const {run,calls}=fake(echo)
  const image={name:'../original.png',data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}
  assert.deepEqual(await run({...request,images:[image,image]}),{text:prompt})
  const [{args,contents,root,cwdContents}]=calls
  assert.equal(args.filter(k=>k==='--image').length,2)
  assert.deepEqual(cwdContents,[])
  for(const [i,key] of args.entries())if(key==='--image'){
    assert.equal(path.dirname(args[i+1]),root)
    assert.ok(contents.includes(path.basename(args[i+1])))
  }
  assert.doesNotMatch(JSON.stringify(args),/original|iVBOR/)
  assert.equal(existsSync(root),false)
  await assert.rejects(run({...request,images:[image,{data:'file:///invalid'}]}))
  assert.equal(calls.length,1)
})

test('CLI 准备好发送后再次验证，临时材料过期时不启动执行进程',async()=>{
  const {run,calls}=fake(echo)
  const beforeSend=async()=>{throw Error('预览已过期')}
  await assert.rejects(run({...request,beforeSend}),/过期/)
  assert.deepEqual(calls,[])
})

test('CLI 实际启动参数按识别、解析、单文件、批量和反馈选择固定指令，保留工具隔离',async()=>{
  const {implementationProvider,feedbackProvider}=await import('../../dsh-native/src/native-host.mjs')
  const {implementationSchema}=await import('../src/implementation-diff.mjs')
  const {schema:batchSchema}=await import('../src/implementation-batch-diff.mjs')
  const {run,calls}=fake(echo)
  const providers={run,login:async()=>{},verify:async()=>{}}
  const write=implementationProvider(providers),feedback=feedbackProvider(providers)
  const args={...request,signal:new AbortController().signal,settings:{model:'gpt-6.2-sol',effort:'medium'},
    executor:'cli',profile:write.cliProfile(),beforeSend:async()=>{}}
  await run(request)
  await run({...request,purpose:'analysis'})
  await write({...args,schema:implementationSchema})
  await write({...args,schema:batchSchema})
  await feedback(args)
  assert.equal(calls.length,5)
  for(const [i,expected] of [/Only extract/,/analyze.*code/i,/C#.*replacement/i,/C#.*replacement/i,/feedback/i].entries()){
    const {args}=calls[i]
    const instructions=args.filter(x=>x.startsWith('developer_instructions='))
    assert.equal(instructions.length,1)
    assert.match(instructions[0],expected)
    assert.match(instructions[0],/Never use tools or inspect files/)
    if(i)assert.doesNotMatch(instructions[0],/Only extract/)
    assert.equal(args[args.indexOf('--sandbox')+1],'read-only')
  }
  await assert.rejects(run({...request,purpose:'arbitrary'}))
  assert.equal(calls.length,5)
})
