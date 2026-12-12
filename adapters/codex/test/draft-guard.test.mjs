import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {App} from '../../dsh-native/src/shim.mjs'

const template=readFileSync(new URL('../../dsh-native/src/client-template.js',import.meta.url),'utf8')
  .replace('/*HTML*/',"''")
const workspaces=[{workspaceId:'A',sessionIds:['a']},{workspaceId:'B',sessionIds:['b']}]

// Execute the actual client factory with inert services; never load a user profile.
function mount(t,{items=workspaces,active=['b'],draft='',attachments=[],status,
  binding={sessionId:'blank'},navigate=cb=>cb('blank')}={}){
  const state={draft,attachments,opens:[],requests:[],legacy:[]}
  const byId=Object.fromEntries(active.map(id=>[id,{retainedBy:{mainView:1}}]))
  const services={
    theme:{getTheme:()=>({active:{colorScheme:'dark'}})},
    workspaces:{list:{getSnapshot:()=>({items})}},
    sessions:{list:{getSnapshot:()=>({byId})},binding:id=>id==='blank'?binding:undefined},
    uiWorkspace:{
      async startSession(id,options){state.legacy.push({id,...options})},
      async openWorkspace(id,cb){state.opens.push(id);await navigate(cb)}
    },
    conversation:{input:{requestDraftInitialization(target,options){
      assert.equal(target,binding)
      state.requests.push({...options})
      if(status)return status
      if(options.whenDraftExists==='keep'&&(state.draft||state.attachments.length))return 'preserved'
      state.draft+=options.prompt
      return 'applied'
    }}}
  }
  let client,panel
  const frame={document:{getElementById:()=>null},__studioContext:'old context'}
  runInNewContext(template,{window:{__ModuleLoader__:{load:c=>{client=c}}},document:{documentElement:{lang:'zh'}}})
  client.factory(()=>({createElement:(tag,props,child)=>({props,child})})).apply({
    get:key=>services[key],effect:fn=>fn(),locale:{bind:()=>()=>'',register(){}},on(){},
    slots:{inject:(_,fn)=>fn(),register:(spec,fn)=>{if(spec.name==='main')panel=fn}}
  })
  panel().child.props.onLoad({currentTarget:{contentWindow:frame}})
  const old=globalThis.window
  globalThis.window=frame
  t.after(()=>{if(old===undefined)delete globalThis.window;else globalThis.window=old})
  return {app:new App(),frame,state,services}
}

test('extraction uses the current workspace, a retained binding and a keep-only draft',async t=>{
  const {app,state,frame}=mount(t)
  assert.deepEqual(await app.sendExtraction('selected'),{accepted:true,draft:true,isError:false})
  assert.deepEqual(state.opens,['B'])
  assert.deepEqual(state.requests,[{prompt:'selected',whenDraftExists:'keep'}])
  assert.equal(state.draft,'selected')
  assert.equal(frame.__studioContext,'old context')
  assert.deepEqual(state.legacy,[])
})
test('a sole workspace needs no active view; legacy send still uses startSession',async t=>{
  const {app,state}=mount(t,{items:[workspaces[0]],active:[]})
  await app.sendExtraction('selected')
  assert.deepEqual(state.opens,['A'])
  await app.sendMessage({content:[{type:'text',text:'legacy'}]})
  assert.deepEqual(state.legacy,[{id:undefined,prompt:'old context\n\nlegacy',whenDraftExists:'append'}])
})
for(const [name,options,reason] of [
  ['text',{draft:'private'},/草稿|文字/],
  ['attachments',{attachments:['file']},/附件/],
  ['blocked',{status:'blocked'},/草稿/],
  ['unknown result',{status:'unknown'},/草稿/],
  ['host rejection',{navigate:()=>{throw Error('DSH 会话不可用')}},/会话不可用/],
  ['interrupted navigation',{navigate:()=>{}},/中断|取消|切换/],
  ['missing binding',{binding:null},/会话/],
  ['mismatched binding',{binding:{sessionId:'other'}},/会话/],
  ['missing workspace',{items:[]},/工作区/],
  ['no active workspace',{active:[]},/工作区/],
  ['ambiguous workspace',{active:['a','b']},/工作区/]
])test('extraction fails closed: '+name,async t=>{
  const {app,state}=mount(t,options)
  await assert.rejects(app.sendExtraction('selected'),reason)
  assert.equal(state.draft,options.draft??'')
  assert.deepEqual(state.attachments,options.attachments??[])
  assert.deepEqual(state.legacy,[])
  if(/workspace/.test(name))assert.deepEqual(state.opens,[])
})
test('missing host capability and unconfirmed bridge responses never fall back to append',async t=>{
  const {app,frame,state,services}=mount(t)
  services.conversation.input.requestDraftInitialization=()=>{}
  await assert.rejects(app.sendExtraction('selected'),/未确认草稿/)
  delete services.uiWorkspace.openWorkspace
  await assert.rejects(app.sendExtraction('selected'),/草稿|会话/)
  delete frame.__studioAI.sendExtraction
  await assert.rejects(app.sendExtraction('selected'),/草稿|会话/)
  for(const reply of [undefined,false,{}, {accepted:true},{draft:true},{accepted:false,draft:true},{accepted:true,draft:true,isError:true}]){
    frame.__studioAI.sendExtraction=async()=>reply
    await assert.rejects(app.sendExtraction('selected'),/草稿/)
  }
  assert.deepEqual(state.legacy,[])
})
