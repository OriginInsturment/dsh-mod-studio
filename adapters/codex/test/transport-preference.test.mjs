import test from 'node:test'
import assert from 'node:assert/strict'
import {act,createElement} from 'react'
import {createRoot} from 'react-dom/client'
import {selectionKey,useRecognition} from '../src/shell/recognition.mjs'

// The hook needs React effects but renders no DOM. All reads are local fixtures.
function panel(t){
  const saved=new Map(),writes=[]
  const document={nodeType:9,addEventListener(){}}
  const previous=globalThis.window,environment=globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.IS_REACT_ACT_ENVIRONMENT=true
  globalThis.window=document.defaultView={document,HTMLIFrameElement:class {},localStorage:{
    getItem:key=>saved.get(key)??null,
    setItem(key,value){writes.push([key,value]);saved.set(key,value)}
  }}
  let view,ai
  async function close(){
    if(view)await act(async()=>view.unmount())
  }
  t.after(async()=>{
    await close()
    if(previous===undefined)delete globalThis.window
    else globalThis.window=previous
    if(environment===undefined)delete globalThis.IS_REACT_ACT_ENVIRONMENT
    else globalThis.IS_REACT_ACT_ENVIRONMENT=environment
  })
  async function open({root='P',modId='M',session={},job={status:'idle'},dual=true}={}){
    await close()
    view=createRoot({ownerDocument:document,nodeType:1,tagName:'DIV',addEventListener(){}})
    const ctx={desktopAI:true,cliRecognition:dual,state:{root,project:{modId}},api:async()=>({})}
    session.w={docs:[{id:'1',content:'private body'}]}
    function Panel(){
      ai=useRecognition({ctx,session,w:session.w,docs:[],refreshAI(){},api:async action=>{
        assert.equal(action,'review-ai-read')
        return job
      }})
      return null
    }
    await act(async()=>view.render(createElement(Panel)))
    return ai.transport
  }
  return {saved,writes,open,get ai(){return ai},choose:next=>act(async()=>ai.onTransport(next))}
}

test('explicit choices survive a fresh session and stay separate from document selection and other Mods',async t=>{
  const p=panel(t),session={recognitionChatOptions:{instruction:'private text'}}
  p.saved.set(selectionKey('P','M'),'["1"]')
  assert.equal(await p.open({session}),'cli')
  await p.choose('invalid')
  assert.equal(p.writes.length,0)
  await p.choose('chat')
  assert.equal(await p.open(),'chat')
  assert.equal(await p.open({root:'Q',session}),'cli')
  assert.equal(await p.open({modId:'N',session}),'cli')
  assert.equal(await p.open(),'chat')
  await p.choose('cli')
  assert.equal(await p.open(),'cli')
  assert.equal(await p.open({dual:false}),'chat')
  assert.deepEqual(p.writes.map(([,value])=>value),['chat','cli'])
  assert.equal(p.saved.get(selectionKey('P','M')),'["1"]')
  assert.equal(p.saved.size,2)
  p.saved.set(p.writes[0][0],'unrecognized')
  assert.equal(await p.open(),'cli')
})

test('running and resumable CLI jobs own their view without silently changing the preferred channel',async t=>{
  const p=panel(t),session={}
  const job={jobId:'job',planId:'plan',status:'running',transport:'cli',cli:true}
  await p.open()
  await p.choose('chat')
  assert.equal(await p.open({session,job}),'cli')
  await p.choose('chat')
  assert.equal(p.ai.transport,'cli')
  assert.equal(await p.open({session}),'chat')
  const interrupted={...job,status:'error',resumable:true}
  assert.equal(await p.open({session,job:interrupted}),'cli')
  assert.equal(p.ai.task.resumable,true)
  assert.equal(p.writes.length,1)
  await p.choose('chat')
  assert.equal(await p.open({session,job:interrupted}),'chat')
  await p.choose('cli')
  assert.equal(p.ai.task.planId,'plan')
  assert.equal(p.ai.task.resumable,true)
  assert.equal(await p.open(),'cli')
  await p.choose('chat')
  assert.equal(await p.open({job:interrupted}),'cli')
  // A deliberate click on the already visible channel should also be remembered.
  await p.choose('cli')
  assert.equal(p.ai.task.planId,'plan')
  assert.equal(await p.open(),'cli')
})

test('blocked localStorage keeps an isolated panel preference and no durable data',async t=>{
  const p=panel(t),session={}
  Object.defineProperty(window,'localStorage',{get(){throw Error('blocked')}})
  await p.open({session})
  await p.choose('chat')
  assert.equal(await p.open({session}),'chat')
  assert.equal(await p.open({session,modId:'N'}),'cli')
  assert.equal(await p.open(),'cli')
  assert.equal(p.saved.size,0)
})
