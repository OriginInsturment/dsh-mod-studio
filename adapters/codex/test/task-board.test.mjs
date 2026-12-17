import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {TaskBoard,taskLane,Assignment,Dependencies} from '../src/shell/task-board.mjs'
import {ReviewBody,comparisonPeer} from '../src/shell/collaboration-page.mjs'

const tasks=[
  {id:'a',title:'接口',to:'codex',status:'running',batchId:'one'},
  {id:'b',title:'雾灯',to:'dsh',status:'waiting',batchId:'one',dependsOn:['a'],waitFor:'机制签名'},
  {id:'c',title:'提案',to:'dsh',status:'review',batchId:'one'},
  {id:'d',title:'中断',to:'dsh',status:'unknown',batchId:'two',operation:'apply'},
  {id:'e',title:'已保存',to:'codex',status:'applied',batchId:'one'}
]
const draw=props=>render(h(TaskBoard,{tasks,connected:true,...props}))

test('按执行方、复核或异常分列，清除后只留历史',()=>{
  assert.deepEqual(tasks.map(taskLane),['codex','dsh','review','issue','history'])
  assert.equal(taskLane({status:'blocked',awaitingDependency:true}),'review')
  assert.equal(taskLane({status:'blocked'}),'issue')
  assert.equal(taskLane({status:'review',purged:true}),'history')
  assert.equal(taskLane({status:'cancelled'}),'history')
  assert.equal(taskLane({status:'unrecognized'}),'issue')
  const html=draw({})
  for(const label of ['任务看板','任务分配','依赖关系图','结果复核','历史记录','核对写入状态','依赖 接口','查看结果'])
    assert.ok(html.includes(label),label)
  assert.equal((html.match(/data-task-id=/g)||[]).length,4)
  assert.doesNotMatch(html,/\d+%|重试|结束记录/)
})
test('从批次回执定位时包括已应用任务，其他批次不混入结果',()=>{
  const html=draw({batchId:'one'})
  assert.equal(html.match(/data-highlight="true"/g).length,4)
  assert.match(html,/查看记录/)
  assert.doesNotMatch(html,/中断/)
  assert.match(draw({batchId:'missing'}),/未找到这个批次/)
})
test('离线时隐藏上次任务，读取异常时禁止按旧列表操作',()=>{
  const offline=draw({connected:false})
  assert.match(offline,/连接并绑定/)
  assert.doesNotMatch(offline,/雾灯|查看结果/)
  const stale=draw({issue:'请求中断'})
  assert.match(stale,/状态可能已过期/)
  assert.match(stale,/disabled="">取消任务/)
  assert.match(draw({tasks:[]}),/还没有协作任务/)
})
test('依赖节点按真实前置关系连线，缺失节点和机制分别显示',()=>{
  const html=render(h(Dependencies,{tasks:[...tasks,{id:'f',dependsOn:['lost'],title:'待定',status:'blocked'}]}))
  assert.match(html,/接口[\s\S]*待定机制 · 机制签名[\s\S]*→[\s\S]*雾灯/)
  assert.match(html,/未找到前置任务 · lost/)
  assert.doesNotMatch(html,/中断|已保存/)
  assert.match(render(h(Dependencies,{tasks:[]})),/没有前置任务/)
})
test('任务分配页只导航至来源页',()=>{
  const visits=[]
  const page=Assignment({navigate:key=>visits.push(key)})
  assert.deepEqual(visits,[])
  assert.match(render(page),/核对材料并确认后才会派发/)
  for(const button of page.props.children[1].props.children)button.props.onClick()
  assert.deepEqual(visits,['design','cards','mechanisms','code','media','verify','analysis','relics'])
})
test('多文档对照仅匹配同批同文档另一端的唯一待复核识别任务',()=>{
  const task={id:'t',kind:'selection',purpose:'recognize',to:'codex',targetKey:'doc:one',batchId:'b',status:'review'}
  const peer={...task,id:'p',to:'dsh'}
  const review={docId:'one',choices:[]}
  const other={...peer,id:'r',targetKey:'doc:two'}
  assert.equal(comparisonPeer([task,other,peer],task,review),peer)
  for(const patch of [{targetKey:'doc:two'},{batchId:'other'},{purged:true},{status:'applied'},{to:'codex'},{purpose:'review'}])
    assert.equal(comparisonPeer([{...peer,...patch}],task,review),undefined)
  assert.equal(comparisonPeer([peer],task,{...review,docId:'two'}),undefined)
  assert.equal(comparisonPeer([peer,{...peer,id:'p2'}],task,review),undefined)
})
test('选区、跨端审查与只读任务无法直接写入，卡牌审查仍能批准待定依赖',()=>{
  const review={preview:'核对意见',canApply:true,revision:1}
  for(const kind of ['selection','brief','audit','cards']){
    const html=render(h(ReviewBody,{task:{kind,purpose:'review',status:'review'},review}))
    assert.match(html,/审查意见 · 只读/)
    assert.doesNotMatch(html,/确认应用|确认撤销/)
  }
  const task={status:'blocked',awaitingDependency:true,purpose:'review',kind:'cards'}
  assert.match(render(h(ReviewBody,{task,review})),/批准依赖并派发/)
})
test('只读材料和批次建议失败时须回来源页重新核对',()=>{
  for(const kind of ['brief','audit','suggest']){
    const html=draw({tasks:[{id:kind,kind,status:'failed'}]})
    assert.match(html,/请从来源页重新核对/)
    assert.doesNotMatch(html,/重试/)
  }
  assert.match(draw({tasks:[{id:'card',kind:'cards',status:'failed'}]}),/重试/)
})
