import assert from 'node:assert/strict'
import test from 'node:test'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {preferredTransport,recognitionOptions,TaskPanel,selectionKey} from './recognition.mjs'
import {CompactControls,RecognitionTransport} from './compact-controls.mjs'
import {defaultOptions} from './recognition-options.mjs'

const ctx={dshRecognition:true,desktopAI:false,cliRecognition:true,state:{project:{modId:'Demo'}}}
const settings={model:'dsh-native',effort:'medium',instruction:'只提取卡牌'}
const catalog={native:true,desktop:true,models:[{id:settings.model,label:'DSH 默认模型',efforts:['medium']}]}

test('DSH defaults to native per project and keeps Codex desktop preference independent',()=>{
  const session={recognitionTransport:{key:selectionKey('A','Demo'),value:'cli'}}
  assert.equal(preferredTransport(selectionKey('B','Demo'),session,true),'dsh')
  assert.equal(preferredTransport(selectionKey('A','Other'),session,true),'dsh')
  assert.equal(preferredTransport(selectionKey('A','Demo'),session,true),'cli')
  assert.equal(preferredTransport(null,{},false),'cli')
  const menu=render(h(RecognitionTransport,{dsh:true,transport:'dsh'}))
  assert.match(menu,/DSH 会话/)
  assert.match(menu,/Codex CLI/)
  assert.doesNotMatch(menu,/聊天识别/)
  const pane=render(h(CompactControls,{settings,catalog}))
  assert.match(pane,/跟随 DSH 默认设置/)
  assert.match(pane,/识别模式/)
  assert.doesNotMatch(pane,/dsh-native|Medium|CLI|aria-label="模型"/)
})

test('native and CLI bind separate choices, never fall back to each other',()=>{
  const options=(value,channel)=>recognitionOptions(ctx,'deep',value,['doc'],'digest',false,false,channel)
  assert.throws(()=>options(defaultOptions,'dsh'))
  assert.throws(()=>options(settings,'cli'))
  assert.equal(options(defaultOptions,'cli').settings.model,defaultOptions.model)
  const native=options(settings,'dsh')
  assert.deepEqual(native.settings,settings)
  assert.equal(native.transport,'cli')
  const task={options:native,status:'confirm',sendIds:['doc'],reuseIds:[],sendChars:2,docs:[{id:'doc',title:'样例',content:'测试'}]}
  const html=render(h(TaskPanel,{ai:{task,ctx,catalog}}))
  assert.match(html,/确认发送/)
  assert.match(html,/自动创建 DSH 会话/)
  assert.doesNotMatch(html,/后台 CLI|Medium|放行|手动|dsh-native/)
  const cliTask={...task,options:options(defaultOptions,'cli')}
  const cliCatalog={models:[{id:defaultOptions.model,efforts:[defaultOptions.effort]}]}
  for(const host of [ctx,{desktopAI:true,cliRecognition:true}]){
    const cli=render(h(TaskPanel,{ai:{task:cliTask,ctx:host,catalog:cliCatalog}}))
    assert.match(cli,/发送给本机 Codex CLI 配置的模型服务/)
    assert.doesNotMatch(cli,/自动创建 DSH 会话/)
  }
})
