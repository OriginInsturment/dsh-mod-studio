import assert from 'node:assert/strict'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'
import {spawnSync} from 'node:child_process'

const [packs,tmp]=process.argv.slice(2)
assert.equal(homedir(),tmp)
assert.equal(packs,join(tmp,'unpacked'))
const root=join(packs,'dsh','package')
const codex=join(packs,'codex','plugin')
const {apply}=await import(pathToFileURL(join(root,'index.mjs')))
const {callBridge}=await import(pathToFileURL(join(codex,'client.mjs')))
const status=()=>callBridge({action:'status'})
assert.equal((await status()).dsh.online,false)
const disposers=[]
let skill,tool
const ctx={
  effect:f=>disposers.push(f()),
  inject:(_,f)=>f(ctx),
  agentDefaultModel:{currentSelection:()=>({provider:'offline',model:'fixture'})},
  tools:{register:t=>{tool=t;return ()=>{tool=null}}},
  skills:{register:s=>{skill=s;return ()=>{skill=null}}}
}
apply(ctx)
try {
  assert.equal(skill.name,'bridge-to-codex')
  assert.equal(tool.name,'bridge_to_codex')
  for(let i=0;i<100&&!(await status()).dsh.online;i++)await sleep(30)
  const exec={agent:{id:'example-session'}}
  const args={action:'submit',id:'local_trial_01',request:'仅测试注册，不执行模型任务'}
  const call=async payload=>JSON.parse((await tool.execute(payload,exec)).text)
  assert.equal((await call({action:'status'})).dsh.online,true)
  assert.equal((await call(args)).status,'pending')
  assert.equal((await call({action:'cancel',id:args.id})).status,'cancelled')
  const input=[
    {jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18'}},
    {jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'bridge_to_dsh',arguments:{action:'status'}}}
  ].map(x=>JSON.stringify(x)).join('\n')+'\n'
  const mcp=spawnSync(process.execPath,[join(codex,'mcp.mjs')],{input,encoding:'utf8',windowsHide:true,timeout:6000})
  assert.equal(mcp.status,0,mcp.stderr)
  const [init,response]=mcp.stdout.trim().split('\n').map(line=>JSON.parse(line).result)
  const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'))
  assert.equal(init.serverInfo.version,pkg.version)
  assert.deepEqual(JSON.parse(response.content[0].text).dsh.models,['offline/fixture'])
  assert.ok((await readFile(join(tmp,'.ai-bridge','panel.html'),'utf8')).includes('AI Bridge'))
}finally{
  for(const dispose of disposers.reverse())await dispose()
}
assert.equal(tool,null)
assert.equal(skill,null)
assert.equal((await status()).dsh.online,false)
