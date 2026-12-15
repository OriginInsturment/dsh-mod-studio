import assert from 'node:assert/strict'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

const root=process.argv[2]
assert.ok(root)
const {apply}=await import(pathToFileURL(join(root,'index.mjs')))
const disposers=[]
let skill,tool
const ctx={
  effect:f=>disposers.push(f()),
  inject:(_,f)=>f(ctx),
  tools:{register:t=>{tool=t;return ()=>{tool=null}}},
  skills:{register:s=>{skill=s;return ()=>{skill=null}}}
}
apply(ctx)
try {
  assert.equal(skill.name,'bridge-to-codex')
  assert.equal(tool.name,'bridge_to_codex')
  const exec={agent:{id:'example-session'}}
  const args={action:'submit',id:'local_trial_01',request:'仅测试注册，不执行模型任务'}
  const call=async payload=>JSON.parse((await tool.execute(payload,exec)).text)
  assert.equal((await call(args)).status,'pending')
  assert.equal((await call({action:'cancel',id:args.id})).status,'cancelled')
  assert.ok((await readFile(join(homedir(),'.ai-bridge','panel.html'),'utf8')).includes('AI Bridge'))
}finally{
  for(const dispose of disposers.reverse())await dispose()
}
assert.equal(tool,null)
assert.equal(skill,null)
