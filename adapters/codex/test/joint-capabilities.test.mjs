import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {EntryActions} from '../src/shell/entry-actions.mjs'
import {EntryReport} from '../src/shell/entry-report.mjs'
import {ContentDetail} from '../src/shell/content-detail.mjs'
import {VerifyPage} from '../src/shell/verify.mjs'
import {Analysis} from '../src/shell/design-analysis.mjs'
import {ImplementationDialog} from '../src/shell/implementation.mjs'
import {BatchDialog} from '../src/shell/batch-implementation.mjs'
import {FeedbackAI} from '../src/shell/feedback-ai.mjs'

const ctx={lastAttempt:{current:null},state:{root:'R',project:{modId:'Demo'}},drafts:{},tab:'cards',
  ruleReview:true,fieldSync:true,testWorkflow:true,classSuggestions:true,implementationEnabled:true,cliRecognition:true,
  Modal:({title,children})=>h('dialog',null,title,children),api:()=>assert.fail('打开页面不得请求 AI'),
  contentTools:{GameCard:()=>null,TYPE_LABEL:{},RARITY_LABEL:{}},readConsoleLogs:()=>[]}
const dsh={...ctx,dshRecognition:true,desktopAI:false},codex={...ctx,dshRecognition:false,desktopAI:true}
const libraries=['cards','powers','relics','potions','events','enchantments']
const kinds=['character',...libraries,'ancient','monster','monsterRule','orb','keywords','tips','variables','mechanism']
const source='Scripts/Example.cs'
const buttons=html=>[...html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/gs)].map(([,attrs,name])=>[name.replace(/<[^>]*>/g,'').replace(/^↗/,''),attrs.includes('disabled=')])
test('双端 15 类条目 × 4 种来源，按钮顺序、写入资格、打开及解析状态一致',()=>{
  for(const kind of kinds)for(const file of [source,undefined,'Scripts/Pools/Example.cs','Scripts/Example.gd']){
    const entry={kind,name:'示例',file,docId:'d',designId:'i'}
    const view=ctx=>buttons(render(h(EntryActions,{ctx,entry,excerpt:'示例'})))
    const list=view(dsh)
    assert.deepEqual(list,view(codex))
    for(const title of ['打开','AI 解析'])assert.deepEqual(list.find(([name])=>name===title),[title,!file])
    const write=list.find(([name])=>name==='AI 写入')
    if(file===source||!file&&kind==='mechanism')assert.deepEqual(write,['AI 写入',false])
    else if(file?.includes('Pools'))assert.deepEqual(write,['AI 写入',true])
    else assert.equal(write,undefined)
  }
})
test('关联失效与只读条目不能新建或改写；多个源文件须选择主实现',()=>{
  for(const ctx of [codex,dsh]){
    const entry={kind:'mechanism',name:'灯',docId:'d',designId:'i'}
    const missing=render(h(EntryActions,{ctx,entry:{...entry,file:source,missing:true},excerpt:'灯'}))
    assert.doesNotMatch(missing,/>AI 写入</)
    assert.match(missing,/disabled=""[^>]*>AI 解析</)
    assert.doesNotMatch(render(h(EntryActions,{ctx,entry:{...entry,disableCreation:true},excerpt:'灯'})),/>AI 写入<|原有关联已失效/)
    const terms=render(h(EntryActions,{ctx,readOnly:'仅引用',entry:{kind:'keywords',name:'灯',file:source}}))
    assert.doesNotMatch(terms,/>AI 写入</)
    const multi=render(h(EntryActions,{ctx,entry:{...entry,files:[source,'Scripts/B.cs']}}))
    assert.match(multi,/请选择主实现/)
  }
})
test('六库同一预设和已确认原文均开放字段同步、关联规则和联动预览，无原文时不开放规则',()=>{
  for(const tab of libraries){
    const item={uid:'u',className:'Example',title:'示例',file:source}
    const row={item,draft:item,code:item,file:source}
    const designWorkspace={docs:[{id:'d',title:'稿件',content:'示例',category:'设计'}],
      items:[{id:'i',docId:'d',kind:tab,name:'示例',excerpt:'示例',line:1,files:[source]}]}
    const view=(ctx,designWorkspace)=>render(h(ContentDetail,{ctx:{...ctx,tab,designWorkspace},row,keywordIndex:new Map()}))
    const html=view(dsh,designWorkspace)
    assert.deepEqual(buttons(html),buttons(view(codex,designWorkspace)))
    for(const label of ['AI 解析','AI 写入','字段同步','核对关联规则','联动预览'])assert.ok(html.includes('>'+label+'</button>'),tab+' '+label)
    assert.doesNotMatch(view(dsh),/核对关联规则|联动预览/)
  }
})
test('验证、问题分析、反馈、条目分析均有适用入口，渠道清晰',()=>{
  for(const ctx of [dsh,codex]){
    const verify=render(h(VerifyPage,ctx))
    for(const label of ['游戏测试与反馈','检查规则与影响范围','联动预览与写入历史','编译'])assert.ok(verify.includes(label))
    assert.match(render(h(Analysis,{ctx,w:{docs:[],items:[]}})),/转为测试反馈/)
    const feedback=render(h(FeedbackAI,{ctx,issue:{id:'i'},revision:'r'}))
    assert.match(feedback,/AI 只读分析.*核对分析材料/)
    const report=render(h(EntryReport,{ctx,entry:{kind:'cards',name:'灯',file:source}}))
    assert.match(report,/AI 解析 · 灯/)
    assert.match(report,ctx.desktopAI?/执行方 · Codex 桌面聊天/:/执行方 · 本机 Codex CLI/)
  }
})
test('普通 DSH 默认原生，手选本机 CLI；桌面实现区没有换端选择',()=>{
  for(const ctx of [dsh,codex]){
    const single=render(h(ImplementationDialog,{ctx,target:{mode:'source',file:source}}))
    const batch=render(h(BatchDialog,{ctx,groups:[],jobs:new Map(),chosenIds:[]}))
    for(const html of [single,batch]){
      if(ctx.desktopAI)assert.doesNotMatch(html,/普通 DSH 原生会话/)
      else{
        assert.match(html,/value="dsh" selected="">普通 DSH 原生会话.*value="cli">本机 Codex CLI/)
        assert.match(html,/跟随普通 DSH 当前模型/)
        assert.match(html,/不自动改用/)
      }
      assert.doesNotMatch(html,/AI 辅助写入|确认发送<\/button>/)
    }
  }
})
