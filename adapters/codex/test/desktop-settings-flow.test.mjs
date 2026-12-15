import test from 'node:test'
import assert from 'node:assert/strict'
import {desktopModels} from '../src/shell/recognition-options.mjs'
import {catalogIssue} from '../src/shell/model-catalog.mjs'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {CompactControls} from '../src/shell/compact-controls.mjs'
import {EntryReport} from '../src/shell/entry-report.mjs'
import {DesktopHandoffView,openDesktopTask,releaseDesktopTask} from '../src/shell/desktop-ai.mjs'
import {app} from '../src/client-bridge.mjs'

test('catalog exposes original models but removes unsupported persistent effort from selectable values',()=>{
  assert.deepEqual(desktopModels().map(x=>x.id),['gpt-6.2-sol','gpt-6.3-astra','gpt-6.2-astra','gpt-6.1-terra','gpt-6-luna'])
  assert.ok(desktopModels().every(m=>!m.efforts.includes('persistent')))
  assert.ok(desktopModels().find(m=>m.id==='gpt-6.3-astra').efforts.includes('max'))
})

test('desktop selectors allow reselection during confirmation and reject outdated combinations',()=>{
  const catalog={models:desktopModels(),desktop:true}
  const settings={model:'gpt-6-luna',effort:'low',instruction:''}
  assert.ok(catalogIssue(catalog,{...settings,effort:'ultra'}))
  const html=render(h(CompactControls,{catalog,settings,disabled:true,confirming:true}))
  assert.doesNotMatch(html,/<select [^>]*disabled=/)
  assert.match(html,/识别模式/)
  assert.doesNotMatch(html,/将按此处/)
})

test('reopening unresolved entry analysis displays its locked settings even before preferences load',()=>{
  const entry={kind:'cards',name:'样例',file:'Scripts/Test.cs'}
  const state={root:'area',project:{modId:'Demo'}}
  const key=JSON.stringify([state.root,state.project.modId,entry])
  const plan={model:'gpt-6.2-astra',effort:'ultra',materials:[]}
  for(const unknown of [true,false]){
    const entryJobs=new Map([[key,{jobId:'job',plan,unknown}]])
    const ctx={desktopAI:true,state,view:{entryJobs},Modal:({children})=>children}
    const html=render(h(EntryReport,{ctx,entry}))
    assert.match(html,/value="gpt-6\.2-astra" selected/)
    assert.match(html,/value="ultra" selected/)
    assert.equal(html.match(/<select [^>]*disabled=/g)?.length,2)
    assert.doesNotMatch(html,/确认分析/)
  }
})

const scope={projectRoot:'P',modId:'M',jobId:'job'}
const dispatch={id:'t',launchMode:'dispatch',area:'P/识别区',url:'codex://threads/new?path=P/识别区&prompt=草稿',
  settings:{model:'gpt-6.2-astra',effort:'high'},requested:true,released:false}
const desktop=api=>({desktopAI:true,state:{root:'P',project:{modId:'M'}},api})
test('single-chat recognition uses one draft and verifies the first-line number before release',async t=>{
  const handoff={...dispatch,kind:'recognition',singleChat:true,requested:false,id:'abcd1234-5678',
    url:'codex://threads/new?path=P/识别区&prompt=任务%20abcd1234%0A处理草稿'}
  const ui=(change={},fallback)=>render(h(DesktopHandoffView,{handoff:{...handoff,...change},fallback}))
  const initial=ui()
  assert.match(initial,/识别区.*GPT-6\.2 Astra.*High.*abcd1234/s)
  assert.match(initial,/手动选择模型和推理强度.*首行编号.*发送一次.*打开桌面新聊天.*手动打开新聊天/s)
  assert.doesNotMatch(initial,/调度|备用任务|核对无误，放行材料|处理草稿/)
  const open=t.mock.method(app,'openLink',async()=>({}))
  const send=t.mock.method(app,'sendMessage',async()=>({}))
  const ctx=desktop(async action=>action==='desktop-ai-next'?{handoff}:{ok:true})
  await openDesktopTask(ctx,'job',{again:true})
  await openDesktopTask(ctx,'job',{again:true})
  assert.equal(open.mock.callCount(),1)
  assert.equal(open.mock.calls[0].arguments[0].url,handoff.url)
  assert.equal(send.mock.callCount(),0)
  assert.match(ui({opened:true}),/勿重复发送/)
  const draft=await openDesktopTask(ctx,'job',{manual:true})
  assert.equal(draft.prompt,new URL(handoff.url).searchParams.get('prompt'))
  const manual=ui({opened:true},draft)
  assert.match(manual,/新聊天任务文本.*处理草稿/s)
  assert.doesNotMatch(manual,/调度|备用任务|核对无误，放行材料/)
  const pending=ui({requested:true},draft)
  assert.match(pending,/首行编号.*识别区.*GPT-6\.2 Astra.*High.*abcd1234.*核对无误，放行材料/s)
  assert.doesNotMatch(pending,/标题末尾|调度|打开.*新聊天|新聊天任务文本|处理草稿/)
  assert.doesNotMatch(ui({requested:true,released:true},draft),/核对无误，放行材料|新聊天任务文本|打开桌面新聊天/)
  assert.match(ui({singleChat:false,id:'old'}),/调度草稿/)
})
test('single-chat recognition blocks incomplete settings and only offers manual fallback after an earlier open attempt',async t=>{
  const open=t.mock.method(app,'openLink',async()=>({}))
  const handoff={...dispatch,kind:'recognition',singleChat:true,requested:false,opened:true,id:'restored'}
  const ctx=desktop(async action=>action==='desktop-ai-next'?{handoff}:{ok:true})
  const ui=()=>render(h(DesktopHandoffView,{handoff}))
  assert.match(ui(),/尚未绑定.*正文未放行.*勿重复发送.*停止等待/)
  assert.doesNotMatch(ui(),/打开桌面新聊天/)
  assert.match(ui(),/手动打开新聊天/)
  await openDesktopTask(ctx,'job',{again:true})
  handoff.opened=false
  handoff.settings=undefined
  assert.match(ui(),/任务设置不完整/)
  assert.doesNotMatch(ui(),/打开.*新聊天/)
  await assert.rejects(openDesktopTask(ctx,'job',{manual:true}),/设置不完整/)
  assert.equal(open.mock.callCount(),0)
})
test('leaving a recognition task during a delayed desktop acknowledgement cannot pop open the stale draft',async t=>{
  const open=t.mock.method(app,'openLink',async()=>({}))
  let active=true
  const ctx=desktop(async action=>{
    if(action==='desktop-ai-next')return {handoff:{...dispatch,kind:'recognition',requested:false}}
    assert.equal(action,'desktop-ai-opened')
    active=false
    return {ok:true}
  })
  await openDesktopTask(ctx,'job',{again:true,isLive:()=>active})
  assert.equal(open.mock.callCount(),0)
})
test('only a pending dispatch request shows release, with the selected settings and area',()=>{
  const ui=handoff=>render(h(DesktopHandoffView,{handoff}))
  const requested=ui(dispatch)
  assert.match(requested,/识别区.*GPT-6\.2 Astra.*High.*核对无误，放行材料/s)
  assert.doesNotMatch(requested,/打开桌面新聊天/)
  for(const change of [{requested:false},{released:true},{launchMode:'manual'},{settings:{}},{settings:{model:'gpt-6-luna',effort:'ultra'}}])
    assert.doesNotMatch(ui({...dispatch,...change}),/核对无误，放行材料/)
})
test('dispatch draft compatibility and no duplicate open after request',async()=>{
  const ctx=desktop(async()=>({handoff:{...dispatch,requested:false}}))
  const draft=await openDesktopTask(ctx,'job',{manual:true})
  assert.equal(draft.prompt,'草稿')
  ctx.api=async()=>({handoff:dispatch})
  assert.equal(await openDesktopTask(ctx,'job',{again:true,manual:true}),undefined)
  assert.equal(await openDesktopTask(ctx,'job',{again:true}),undefined)
})
test('release binds project, job, handoff and exact settings and rejects stale responses',async()=>{
  const calls=[]
  const ctx=desktop(async(action,data)=>{calls.push({action,data});return {ok:true,released:true}})
  await releaseDesktopTask(ctx,scope,dispatch)
  assert.deepEqual(calls,[{action:'desktop-ai-release',data:{...scope,id:'t',settings:dispatch.settings,confirm:true}}])
  await assert.rejects(releaseDesktopTask(ctx,scope,{...dispatch,requested:false}))
  await assert.rejects(releaseDesktopTask(ctx,{...scope,projectRoot:'wrong'},dispatch))
  assert.equal(calls.length,1)
  const projectId=crypto.randomUUID()
  const threadId=crypto.randomUUID()
  await releaseDesktopTask(ctx,scope,{...dispatch,projectId,threadId})
  assert.equal(calls[1].data.projectId,projectId)
  assert.equal(calls[1].data.threadId,threadId)
  const bound={...dispatch,projectId,threadId,requested:false}
  const boundHtml=render(h(DesktopHandoffView,{handoff:bound}))
  assert.doesNotMatch(boundHtml,/放行材料|打开桌面新聊天/)
  assert.match(boundHtml,/等待材料请求/)
  ctx.api=async()=>{ctx.state.root='Q';return {ok:true,released:true}}
  await assert.rejects(releaseDesktopTask(ctx,scope,dispatch),/工程/)
})
test('manual task instructions are not exposed until explicitly expanded and vanish after binding',()=>{
  const handoff={...dispatch,requested:false,manualTarget:{title:'标题',prompt:'测试文本'}}
  const ui=(handoff,fallback)=>render(h(DesktopHandoffView,{handoff,fallback}))
  assert.match(ui(handoff),/已有空白任务聊天/)
  assert.doesNotMatch(ui(handoff),/测试文本/)
  assert.match(ui(handoff,{id:'t',target:true}),/标题.*测试文本/s)
  assert.doesNotMatch(ui({...handoff,threadId:'busy'},{id:'t',target:true}),/测试文本|已有空白任务聊天/)
})

test('t3 dispatch does not ask for a new chat',async()=>{
  const handoff={...dispatch,requested:false,legacyDispatch:true,url:undefined}
  assert.equal(await openDesktopTask(desktop(async()=>({handoff})),'job'),undefined)
  const html=render(h(DesktopHandoffView,{handoff}))
  assert.match(html,/旧版任务/)
  assert.doesNotMatch(html,/打开桌面新聊天|手动打开新聊天/)
})

test('legacy manual drafts need no gate even when already released',async()=>{
  const handoff={...dispatch,launchMode:'manual',requested:false,released:true}
  const ctx=desktop(async()=>({handoff}))
  const draft=await openDesktopTask(ctx,'job',{manual:true})
  assert.equal(draft?.prompt,'草稿')
  const html=render(h(DesktopHandoffView,{handoff,fallback:draft}))
  assert.match(html,/手动打开新聊天.*新聊天任务文本/s)
  assert.doesNotMatch(html,/放行材料|材料已放行/)
})
