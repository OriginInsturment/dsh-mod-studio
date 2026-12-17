import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {ModelPicker,ModelSettings,updateModelTemplates} from '../src/shell/model-picker.mjs'

const hosts={
  codex:{available:true,defaultModel:'astra',defaultEffort:'medium',modelOptions:[
    {id:'astra',label:'Astra',efforts:['low','medium','high']},{id:'sol',label:'Sol',efforts:['low']}]},
  dsh:{available:true,modelOptions:[{id:'deep',label:'Deep',efforts:['thinking']}]}
}
const high={model:'astra',effort:'high'}
const follow={model:'',effort:''}
const base={hosts,host:'codex',role:'execute',label:'本批 Codex 执行'}
const markup=props=>render(h(ModelPicker,{...base,...props}))

test('继承模型与强度成对显示，明确跟随宿主不沿用上级选择',()=>{
  const inherited=markup({inherited:high})
  assert.match(inherited,/value="@inherit" selected="">继承 · Astra/)
  assert.match(inherited,/aria-label="本批 Codex 执行 推理强度" disabled=/)
  assert.match(inherited,/value="high" selected="">High/)
  const host=markup({inherited:high,value:follow})
  assert.match(host,/value="" selected="">跟随宿主 · Astra/)
  assert.match(host,/value="" selected="">Medium/)
  assert.doesNotMatch(host,/value="high" selected/)
})

test('选择继承清除整对覆盖，跟随宿主保留显式空值，切换模型不擅自改强度',()=>{
  const changes=[]
  const picker=ModelPicker({...base,value:high,onChange:v=>changes.push(v)})
  const [model,effort]=picker.props.children.find(c=>c?.props.className==='ca-model-controls').props.children
  for(const value of ['@inherit','','sol'])model.props.onChange({target:{value}})
  effort.props.onChange({target:{value:'low'}})
  assert.deepEqual(changes,[undefined,follow,{model:'sol',effort:'high'},{model:'astra',effort:'low'}])
})

test('只展示当前端提供的选项，允许宿主特有的强度，禁用时仍保留可见值',()=>{
  const html=markup({host:'dsh',role:'review',label:'卡牌 DSH 复核',value:{model:'deep',effort:'thinking'},disabled:true})
  assert.match(html,/value="deep" selected="">Deep/)
  assert.match(html,/value="thinking" selected="">thinking/)
  assert.equal(html.match(/<select [^>]*disabled=/g).length,2)
  assert.doesNotMatch(html,/Astra|Low|role="alert"/)
})

test('刷新丢失模型、强度或继承选项时保留选择并警告，离线时标为未核实',()=>{
  const removed={model:'retired',effort:'ultra'}
  const stale=markup({value:removed})
  assert.match(stale,/value="retired" disabled="" selected="">retired（不可用）/)
  assert.match(stale,/value="ultra" disabled="" selected="">Ultra（不可用）/)
  assert.match(stale,/role="alert">模型 retired 不可用/)
  const changed=markup({value:{model:'sol',effort:'high'}})
  assert.match(changed,/value="high" disabled="" selected="">High（不可用）/)
  assert.match(changed,/role="alert">推理强度 High 不可用/)
  assert.match(markup({inherited:removed}),/value="@inherit" selected="">继承 · retired/)
  assert.match(markup({hosts:{},value:removed}),/role="alert">模型 retired 未核实/)
})

test('默认面板可收起，四个执行及复核字段独立且渲染不写入设置',()=>{
  const settings={global:{codex:high,dshReview:{model:'deep',effort:'thinking'}},project:{codexReview:follow},templates:[]}
  const html=render(h(ModelSettings,{settings,hosts,save:()=>assert.fail()}))
  assert.match(html,/<details class="ca-model-settings"><summary>模型默认值与分工模板/)
  for(const host of ['Codex','DSH'])for(const role of ['执行','复核']){
    for(const field of ['模型','推理强度'])assert.ok(html.includes('aria-label="工程默认 '+host+' '+role+' '+field+'"'))
  }
  assert.match(html,/工程默认 Codex 执行 模型" title="继承 · Astra"/)
  assert.match(html,/工程默认 Codex 复核 模型" title="跟随宿主 · Astra"/)
  assert.match(html,/工程默认 DSH 复核 模型" title="继承 · Deep"/)
  assert.doesNotMatch(html,/套用到本批/)
})

test('模板显式更新，同名冲突拒绝，改名另存，限制名称和数量且不修改原记录',()=>{
  const old=[{name:'文档识别',profile:{codex:high}}]
  const draft={name:'  文档识别 ',profile:{dshReview:follow}}
  assert.throws(()=>updateModelTemplates(old,undefined,draft),/同名/)
  assert.deepEqual(updateModelTemplates(old,'文档识别',draft),[{...draft,name:'文档识别'}])
  const copy=updateModelTemplates(old,'文档识别',{...draft,name:'机制开发'})
  assert.equal(copy.length,2)
  assert.deepEqual(copy[0],{name:'文档识别',profile:{codex:high}})
  assert.equal(old.length,1)
  for(const name of ['  ','字'.repeat(41)])assert.throws(()=>updateModelTemplates(old,undefined,{...draft,name}),/名称/)
  const full=Array.from({length:24},(_,i)=>({name:'模板'+i,profile:{}}))
  assert.throws(()=>updateModelTemplates(full,undefined,draft),/24/)
  assert.equal(updateModelTemplates(full,'模板0',{...draft,name:'模板0'}).length,24)
})
