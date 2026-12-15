import test from 'node:test'
import assert from 'node:assert/strict'
import {createBridge,loadDshSkill} from './core.mjs'

function fixture(from='codex', layer='chat', display='background', mode='text') {
  const host = from === 'codex' ? 'dsh' : 'codex'
  const target = layer === 'chat' ? 'new' : 'example'
  const grant = {id:'1',from,project:'demo',depth:0,layer,target,display,mode}
  const calls = []
  const endpoint = {
    route:[layer,target,mode,display],
    canEnforce:()=>true,
    async run(input) {
      calls.push(input)
      return {id:'1',project:'demo',host,status:'completed',text:'ok'}
    }
  }
  const catalog=[endpoint]
  const {submit}=createBridge({[host]:{catalog}})
  return {grant,submit,calls,endpoint,catalog}
}
for(const from of ['codex','dsh']){
  for(const layer of ['chat','skill','tool']){
    for(const display of layer==='tool'?['direct']:['background','visible']){
      for(const mode of layer==='tool'?['agent']:['text','agent']){
        test([from,layer,display,mode].join(' '),async()=>{
          const {grant,submit,calls}=fixture(from,layer,display,mode)
          const task=submit(grant,'虚拟材料')
          assert.equal(task,submit(grant,'虚拟材料'))
          assert.equal(await task.result,'ok')
          assert.equal(task.status(),'completed')
          assert.equal(calls.length,1)
          assert.equal(calls[0].grant.depth,1)
          assert.throws(()=>submit(calls[0].grant,'x'),/委派/)
          assert.throws(()=>submit(grant,'另一份材料'),/编号/)
        })
      }
    }
  }
}
test('拒绝递归、无能力、歧义和未授权的直接调用',()=>{
  const {grant,submit,catalog,endpoint,calls}=fixture()
  assert.throws(()=>submit({...grant,depth:1},'x'))
  assert.throws(()=>submit({...grant,layer:'tool',display:'direct'},'x'))
  assert.throws(()=>submit({...grant,display:'visible'},'x'))
  catalog.push(endpoint)
  assert.throws(()=>submit(grant,'x'),/歧义/)
  assert.equal(calls.length,0)
})
test('同步和异步权限检查都必须明确允许',async()=>{
  for(const check of [()=>false,async()=>false,()=>({})]){
    const {submit,grant,endpoint,calls}=fixture()
    endpoint.canEnforce=check
    const task=submit(grant,'x')
    await assert.rejects(task.result,/未发送/)
    assert.equal(task.status(),'not-sent')
    assert.equal(calls.length,0)
  }
})
test('入队回执与错工程不能算完成',async()=>{
  for (const reply of [{accepted:true},{status:'completed',id:'1',project:'other',host:'dsh',text:'ok'}]){
    const {submit,grant,endpoint}=fixture()
    endpoint.run=async()=>reply
    const task=submit(grant,'x')
    await assert.rejects(task.result,/回执/)
    assert.equal(task.status(),'unknown')
  }
})
test('取消后丢弃迟到结果，不宣称执行端已停止',async()=>{
  const {submit,grant}=fixture()
  const task=submit(grant,'x')
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(task.status(),'running')
  task.cancel()
  await assert.rejects(task.result)
  assert.equal(task.status(),'unknown')
})
test('读取 Skill 时复核来源、适用性与模型调用权限',async()=>{
  const spec={name:'example',provider:'local',source:'runtime'}
  const row={...spec,invocation:{modelInvocable:true},content:'示例'}
  const skills={list:async()=>[row],get:async()=>row}
  const read=()=>loadDshSkill(skills,{},spec,()=>true)
  assert.equal(await read(),'示例')
  for(const patch of [{provider:'other'},{source:'other'},{invocation:{modelInvocable:false}}]){
    skills.get=async()=>({...row,...patch})
    await assert.rejects(read())
  }
})
