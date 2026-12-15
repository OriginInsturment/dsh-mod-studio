import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {DebugScenario,scenarioCommand,scenarioFeedback,scenarioKey,moveStep,copyStep} from '../src/shell/debug-scenario.mjs'
import {feedbackRequest} from '../src/shell/test-workflow.mjs'

const ctx={state:{root:'sample',project:{modId:'Demo'}},view:{}}
const data={version:'1.0',revision:'rev1',files:['Demo.cs'],
  debug:{targetVersion:'0.112',library:'BaseLib',referenceVersion:'0.111.1',automatic:false,reason:'未验证该版本'},
  entries:[{id:'design1',name:'折光',files:['Demo.cs'],ruleIds:['rule1']}]}
const steps=[
  {kind:'fight',id:'DEMO_FIGHT'},
  {kind:'relic',id:'DEMO-GLASS'},
  {kind:'card',id:'DEMO_CARD'},
  {kind:'power',id:'GLASS',amount:'2',target:'0'}
]

test('仅生成四类单条命令，按用户重排后的顺序生成手动草稿',()=>{
  assert.deepEqual(steps.map(scenarioCommand),['fight DEMO_FIGHT','relic add DEMO-GLASS','card DEMO_CARD Hand','power GLASS 2 0'])
  const ordered=moveStep(steps,2,-1)
  assert.equal(steps[2].kind,'card')
  assert.deepEqual(moveStep(ordered,0,-1),ordered)
  assert.deepEqual(moveStep(ordered,3,1),ordered)
  const result=scenarioFeedback(data,{steps:ordered,designId:'design1'})
  assert.match(result.steps,/fight DEMO_FIGHT[\s\S]*card DEMO_CARD Hand[\s\S]*relic add DEMO-GLASS[\s\S]*power GLASS 2 0/)
  assert.match(result.related,/折光/)
  assert.equal(result.designId,'design1')
  assert.equal(result.file,'Demo.cs')
  assert.deepEqual(result.attachments,[])
  assert.ok(result.expected)
  for(const key of ['actual','log','runId'])assert.ok(!(key in result))
  assert.equal(scenarioFeedback({...data,files:[]},{steps,designId:'design1'}).file,undefined)
  assert.equal(scenarioFeedback(data,{steps}).designId,undefined)
  assert.throws(()=>feedbackRequest(data,result),/实际表现/)
  const body=feedbackRequest(data,{...result,actual:'测试样例'})
  assert.equal(body.issue.steps,result.steps)
  assert.equal(body.issue.file,'Demo.cs')
  const entry={...data.entries[0],name:'卡'.repeat(112)+'🌊'.repeat(80)}
  const long=scenarioFeedback({...data,entries:[entry]},{steps,designId:'design1'})
  assert.ok(long.title.length<=120&&long.related.length<=200&&long.title.isWellFormed()&&long.related.isWellFormed())
})

test('模拟剪贴板只收到当前一条，参数无效时不复制，拒绝访问时提示手动复制',async()=>{
  const writes=[]
  const clipboard={writeText:async text=>writes.push(text)}
  assert.equal(await copyStep(steps[2],clipboard),'已复制')
  assert.match(await copyStep({...steps[2],id:'A\nB'},clipboard),/核对/)
  assert.match(await copyStep(steps[0],{writeText(){throw Error('denied')}}),/手动复制/)
  assert.match(await copyStep(steps[0],undefined),/手动复制/)
  assert.deepEqual(writes,['card DEMO_CARD Hand'])
})

test('拒绝空白、额外参数、换行、特殊字符、越界数字及失效关联，不发送部分草稿',()=>{
  for(const id of ['',' ','A B','A\r','A\n','A\tB','A;help','/help','CARD.ENTRY','<img>','A'.repeat(129)])
    assert.equal(scenarioCommand({kind:'card',id}),null,id)
  for(const patch of [{kind:'constructor'},{kind:'unknown'},{target:'-1'},{target:'1e3'},{amount:'1.2'},
    {amount:'2147483648'},{target:'2147483648'},{target:'0\n'},{amount:'1 help'},{amount:''}]){
    const invalid={...steps.at(-1),...patch}
    assert.equal(scenarioCommand(invalid),null)
    assert.equal(scenarioFeedback(data,{steps:[steps[0],invalid]}),null)
  }
  assert.equal(scenarioFeedback(data,{steps:[]}),null)
  assert.equal(scenarioFeedback(data,{steps,designId:'missing'}),null)
  assert.equal(scenarioFeedback(data,{steps:Array(100).fill({kind:'card',id:'X'.repeat(90)})}),null)
})

test('显示版本、前置条件及手动模式；按工程、Mod、修订隔离本次会话，设计 ID 不写入命令',()=>{
  const key=scenarioKey(ctx,data)
  ctx.view.debugScenarios=new Map([[key,{designId:'design1',steps:steps.map((s,i)=>({...s,key:i}))}]])
  const html=render(h(DebugScenario,{ctx,data}))
  for(const text of ['未验证该版本','BaseLib','0.112','0.111.1','单人','help','Tab','正常','边界','第4步 目标索引','生成反馈草稿','card DEMO_CARD Hand'])
    assert.ok(html.includes(text),text)
  assert.doesNotMatch(html,/card design1|自动执行命令|已实测/)
  assert.match(html,/目标版本 0.112 · 最低版本 待核对/)
  const blocked=render(h(DebugScenario,{ctx,data:{...data,debug:{...data.debug,targetVersion:'',minimumVersion:'0.110'}},blocked:true}))
  assert.match(blocked,/目标版本 待核对 · 最低版本 0.110/)
  assert.match(blocked,/移至当前修订/)
  assert.match(blocked,/<button[^>]* disabled=""[^>]*>生成反馈草稿/)
  for(const [state,snapshot] of [[{...ctx.state,root:'other'},data],[{...ctx.state,project:{modId:'Other'}},data],[ctx.state,{...data,revision:'rev2'}]]){
    const empty=render(h(DebugScenario,{ctx:{...ctx,state},data:snapshot}))
    assert.doesNotMatch(empty,/DEMO_CARD|复制命令/)
    assert.match(empty,/disabled=""/)
  }
})
