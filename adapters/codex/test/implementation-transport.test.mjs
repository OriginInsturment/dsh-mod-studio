import assert from 'node:assert/strict'
import test from 'node:test'
import path from 'node:path'
import {readConfig} from '../src/config.mjs'
import {verifyDedicatedSession,runImplementationChat} from '../src/recognition-thread.mjs'

const workspace=path.resolve('Studio')
const area={folder:path.join(workspace,'实现区'),projectId:'code-area'}
const expected={threadId:'one',model:'gpt-6.2-sol',effort:'medium',area,strict:true}
const checked={
  thread:{id:'one',projectId:area.projectId,ephemeral:false},
  approvalPolicy:'never',sandbox:{type:'readOnly',networkAccess:false},
  model:expected.model,reasoningEffort:expected.effort,modelProvider:'openai',
  cwd:area.folder,runtimeWorkspaceRoots:[]
}

test('recognition and implementation pins are independent and optional',async()=>{
  const pin=path.join(workspace,'识别区')
  const config=env=>readConfig({env,argv:['--workspace',workspace]})
  const both=await config({STUDIO_RECOGNITION_AREA:pin,STUDIO_IMPLEMENTATION_AREA:area.folder})
  assert.equal(both.implementationArea,area.folder)
  assert.equal(both.recognitionArea,pin)
  assert.equal((await config({STUDIO_RECOGNITION_AREA:pin})).implementationArea,undefined)
  assert.equal((await config({STUDIO_IMPLEMENTATION_AREA:area.folder})).recognitionArea,undefined)
})

test('code proposals require the confirmed model, effort, read-only policy, and empty roots',()=>{
  assert.equal(verifyDedicatedSession(checked,expected),'one')
  for(const changes of [
    {approvalPolicy:'on-request'},{sandbox:{type:'readOnly',networkAccess:true}},
    {sandbox:{type:'workspaceWrite'}},{model:'another-model'},{modelProvider:'other'},
    {reasoningEffort:'high'},{reasoningEffort:null},{reasoningEffort:undefined},
    {cwd:path.join(workspace,'识别区')},{runtimeWorkspaceRoots:[workspace]},
    {runtimeWorkspaceRoots:undefined}
  ])assert.throws(()=>verifyDedicatedSession({...checked,...changes},expected),/未发送/)
  assert.equal(verifyDedicatedSession({...checked,reasoningEffort:null},{...expected,strict:false}),'one')
})

test('an implementation thread cannot silently switch project, reuse a replaced ID, or accept ephemeral results',()=>{
  for(const changes of [{id:'new'},{ephemeral:true},{projectId:null},{projectId:'recognition'}]){
    const session={...checked,thread:{...checked.thread,...changes}}
    assert.throws(()=>verifyDedicatedSession(session,expected),/未发送/)
  }
  const replacement={...expected,replacing:true}
  assert.throws(()=>verifyDedicatedSession(checked,replacement),/未发送/)
  assert.equal(verifyDedicatedSession({...checked,thread:{...checked.thread,id:'new'}},replacement),'new')
  assert.throws(()=>verifyDedicatedSession(checked,{...expected,area:null}),/实现区/)
})

test('cancelled implementation work stops before any process is launched',async()=>{
  await assert.rejects(runImplementationChat({signal:AbortSignal.abort()}),/已停止/)
})
