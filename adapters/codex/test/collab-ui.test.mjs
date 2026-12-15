import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {ProtoNav} from '../src/shell/prototype.mjs'
import {renderShellPage} from '../src/shell/pages.mjs'

const ctx={state:{root:'X',project:{modId:'M'}},tab:'collaboration',isCurrentProject:()=>true}
test('AI 协作有独立导航和同工程任务页',()=>{
  assert.match(render(h(ProtoNav,{ctx,count:()=>0})),/aria-label="AI 协作"[^>]*aria-current="page"/)
  assert.match(render(renderShellPage('collaboration',ctx)),/AI 协作/)
})
const ui=()=>import('../src/shell/collaboration.mjs')
test('正文保留原有识别栏，增加 AI 协作入口',async()=>{
  const {Editor}=await import('../src/shell/design.mjs')
  const {workspace}=await import('../src/shell/design-model.mjs')
  const w=workspace(null,[{uid:'main',content:'灯'}])
  const html=render(h(Editor,{w,ctx:{...ctx,tab:'design'}}))
  assert.match(html,/AI 协作/)
  assert.match(html,/本次识别要求/)
})
test('卡牌库提供批量模式，未选中时不显示批量操作，单卡可发起分工',async()=>{
  const {ContentPage}=await import('../src/shell/content.mjs')
  const project={modId:'M',library:'ritsu',characters:[]}
  const contentTools={GameCard:()=>null,keywordLibraryIndex:()=>new Map(),generateCardDescription:()=>'',CARD_TYPES:['Attack'],CARD_RARITIES:['Common'],TYPE_LABEL:{},RARITY_LABEL:{}}
  const drafts={characters:[],keywords:[],cards:[{uid:'a',className:'Lamp',title:'雾灯',type:'Attack',powers:[],keywords:[],hoverTips:[],dynamicVars:[]}]}
  const html=render(h(ContentPage,{...ctx,state:{root:'X',project},tab:'cards',contentTools,drafts,Icon:()=>null,t:x=>x,legacy:()=>h('div',{characters:[],project})}))
  assert.match(html,/批量协作/)
  assert.match(html,/AI 协作/)
  assert.doesNotMatch(html,/交给 DSH/)
})
test('AI 建议须完整匹配已批准卡牌，不能追加卡牌或偷偷更换依赖',async()=>{
  const {suggestedWork}=await ui()
  const cards=[{id:'m',name:'魔力'},{id:'l',name:'灯'}]
  const assignments=[{id:'m',to:'codex',dependsOn:[]},{id:'l',to:'dsh',dependsOn:['m']}]
  assert.equal(suggestedWork({cards,assignments}).cards[1].to,'dsh')
  assert.throws(()=>suggestedWork({cards,assignments:[...assignments,{id:'x',to:'dsh'}]}))
  assert.throws(()=>suggestedWork({cards,assignments:[assignments[0],{...assignments[1],dependsOn:['x']}]}))
})
test('textarea 行号按可见换行和 UTF-16 位置计算，失效或空选区不扩大为全文',async()=>{
  const {selectionRange}=await ui()
  const doc={id:'doc',content:'一\r\n灯💡\r\n石\r\n尾'}
  const area={value:'一\n灯💡\n石\n尾',selectionStart:2,selectionEnd:8}
  const r=selectionRange(doc,area)
  assert.equal(r.start,2)
  assert.equal(r.end,8)
  assert.equal(r.text,'灯💡\n石\n')
  assert.equal(r.startLine,2)
  assert.equal(r.endLine,3)
  for(const patch of [{selectionStart:8},{value:'已改'},{selectionEnd:4},{selectionStart:-1}]){
    assert.throws(()=>selectionRange(doc,{...area,...patch}))
  }
})
test('分工模板只携带勾选卡牌、明确依赖和参考 ID，不携带草稿，离线目标不可发送',async()=>{
  const {planArgs}=await ui()
  const cards=[{id:'a',name:'雾灯',raw:'草稿'},{id:'b',name:'回流'}]
  const options={to:'dsh',purpose:'design',display:'background',assign:{b:'codex'},depends:{b:['a']},references:['m']}
  const hosts={dsh:{available:true,background:true},codex:{available:true}}
  const args=planArgs({cards},options,hosts)
  assert.deepEqual(args.cards,[{id:'a',name:'雾灯',to:'dsh',dependsOn:[]},{id:'b',name:'回流',to:'codex',dependsOn:['a']}])
  assert.deepEqual(args.references,['m'])
  assert.throws(()=>planArgs({cards},options,{dsh:hosts.dsh}),/Codex/)
  assert.throws(()=>planArgs({cards},{...options,display:'visible'},hosts))
})
test('DSH 原生执行策略只在能力在线时可选，不能悄悄降级',async()=>{
  const {planArgs}=await ui()
  const source={cards:[{id:'a',name:'雾灯'}]}
  const options={to:'dsh',display:'background',purpose:'design',engine:'workflow'}
  const hosts={dsh:{available:true,background:true,engines:['workflow']},codex:{available:true}}
  assert.equal(planArgs(source,options,hosts).engine,'workflow')
  assert.throws(()=>planArgs(source,{...options,engine:'subagent'},hosts))
  assert.throws(()=>planArgs(source,{...options,to:'codex'},hosts))
  assert.throws(()=>planArgs(source,options,{dsh:{available:true}}))
})
test('阻止未保存的写入和过期工程，允许只读核对，确认仅携带计划 ID',async()=>{
  const {collabRequest}=await ui()
  const calls=[]
  const env={...ctx,api:async(action,body)=>{calls.push([action,body]);return {ok:true}}}
  await assert.rejects(collabRequest({...env,dirty:true},'submit',{confirm:true,planId:'p'}))
  await assert.rejects(collabRequest({...env,scopedDirty:['design']},'apply',{confirm:true,id:'t',revision:1}))
  await assert.rejects(collabRequest({...env,isCurrentProject:()=>false},'list'))
  await collabRequest({...env,dirty:true},'review',{id:'t'})
  await collabRequest(env,'submit',{confirm:true,planId:'p'})
  assert.deepEqual(calls,[['collab-review',{projectRoot:'X',modId:'M',id:'t',dirty:true}],
                          ['collab-submit',{projectRoot:'X',modId:'M',confirm:true,planId:'p',dirty:false}]])
})
test('待核实任务不允许重试，依赖显示任务名称，未保存状态下复核不开放应用',async()=>{
  const {TaskList,ReviewBody}=await import('../src/shell/collaboration-page.mjs')
  const tasks=[{id:'m',title:'机制接口',status:'unknown',to:'dsh'},
    {id:'t',title:'灯',status:'waiting',to:'codex',dependsOn:['m']}]
  const list=render(h(TaskList,{tasks}))
  assert.match(list,/待核实/)
  assert.match(list,/依赖[^<]*机制接口/)
  assert.doesNotMatch(list,/重试/)
  const review={preview:'<原文差异>',revision:1,canApply:true,actionLabel:'确认导入'}
  const html=render(h(ReviewBody,{review,task:{status:'review'},dirty:true}))
  assert.match(html,/&lt;原文差异&gt;/)
  assert.match(html,/未保存/)
  assert.doesNotMatch(html,/>确认导入</)
})
test('选区独立对照要求双后台在线，不能用于卡牌、审查或附加复核',async()=>{
  const {planArgs}=await ui()
  const source={docId:'d',content:'甲乙丙',start:1,end:2}
  const options={to:'dsh',purpose:'recognize',display:'background',compare:true}
  const hosts={dsh:{available:true},codex:{available:true}}
  const result=planArgs(source,options,hosts)
  assert.equal(result.compare,true)
  assert.equal(result.content.slice(result.start,result.end),'乙')
  assert.throws(()=>planArgs(source,options,{dsh:hosts.dsh}),/Codex/)
  for(const patch of [{display:'visible'},{reviewer:'dsh'},{purpose:'review'}])
    assert.throws(()=>planArgs(source,{...options,...patch},hosts),/独立对照/)
  assert.throws(()=>planArgs({cards:[{id:'a'}]},options,hosts),/独立对照/)
})
test('待定机制只附于指定卡牌，建议分工不会派发机制',async()=>{
  const {planArgs,CardAssignment}=await ui()
  const cards=[{id:'a',name:'雾灯'},{id:'b',name:'火'}]
  const options={to:'dsh',display:'background',purpose:'design',waitFor:{a:'  灯火  '},assign:{},depends:{}}
  const hosts={dsh:{available:true}}
  assert.equal((render(h(CardAssignment,{cards,options})).match(/待定机制/g)||[]).length,2)
  assert.deepEqual(planArgs({cards},options,hosts).cards.map(x=>x.waitFor),['灯火',undefined])
  assert.ok(planArgs({cards},{...options,purpose:'suggest'},hosts).cards.every(c=>!c.waitFor))
})
test('依赖待批准时仅在预览及版本有效且已保存时开放派发，待定机制必填',async()=>{
  const {ReviewBody}=await import('../src/shell/collaboration-page.mjs')
  const task={status:'blocked',awaitingDependency:true}
  const review={preview:'已批准材料',canApply:true,revision:'rev'}
  const draw=props=>render(h(ReviewBody,{task,review,...props}))
  assert.match(draw(),/批准依赖并派发/)
  assert.match(draw({task:{...task,waitFor:'灯火'}}),/required=""[\s\S]+disabled="">批准依赖并派发/)
  for(const patch of [{dirty:true},{review:{...review,revision:null}},{review:{...review,preview:''}},{task:{...task,awaitingDependency:false}}])
    assert.doesNotMatch(draw(patch),/批准依赖并派发/)
})
test('中断写入与结束跟踪互斥，阻塞可取消，清除后不再提供操作',async()=>{
  const {TaskList}=await import('../src/shell/collaboration-page.mjs')
  const draw=(status,props={})=>render(h(TaskList,{tasks:[{status,id:'t',...props}]}))
  assert.match(draw('unknown',{operation:'undo'}),/核对写入状态/)
  assert.doesNotMatch(draw('unknown',{operation:'apply'}),/结束记录|清除正文/)
  assert.match(draw('unknown'),/结束记录/)
  assert.match(draw('blocked',{awaitingDependency:true}),/取消任务[\s\S]*核对依赖/)
  assert.match(draw('closed'),/已结束[\s\S]*清除正文/)
  assert.doesNotMatch(draw('applied',{purged:true}),/<button/)
  assert.match(draw('review',{purged:true}),/正文已清除/)
})
test('同名冲突保留原文，未冲突项可勾选，依赖重新授权不可直接写入',async()=>{
  const {ReviewBody}=await import('../src/shell/collaboration-page.mjs')
  const task={status:'review',kind:'selection'}
  const review={preview:'文档',revision:'x',canApply:true,choices:[
    {id:'a',name:'原卡',blocked:true,existing:'保留原文',excerpt:'另一处原文'},
    {id:'b',name:'新卡',selected:true,excerpt:'卡牌效果'}]}
  const html=render(h(ReviewBody,{task,review}))
  assert.match(html,/同名冲突/)
  assert.match(html,/保留原文/)
  assert.match(html,/另一处原文/)
  assert.match(html,/新卡/)
  assert.match(html,/checked=""/)
  const recheck=render(h(ReviewBody,{task,review:{...review,recheck:true}}))
  assert.match(recheck,/确认沿用原提案/)
  assert.doesNotMatch(recheck,/确认应用/)
})
test('提取复核页提供 AI 协作入口',async()=>{
  const {ExtractionReview,reviewSession}=await import('../src/shell/extraction-review.mjs')
  assert.match(render(h(ExtractionReview,{ctx,session:reviewSession({},'X')})),/AI 协作/)
})
