import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {
  TestWorkflow, TestDeployment, FeedbackForm, FeedbackSummary, Retest, deploymentRequest,
  feedbackRequest, issueRequest, issueLinks, mergeScenario, bindFeedback, staleFeedback, moveFeedback
} from '../src/shell/test-workflow.mjs'

const ctx={state:{root:'sample',project:{modId:'Demo'}}}
const data={revision:'rev',version:'1.0',issuesRevision:'i1',issues:[],entries:[{id:'c1',name:'折光',docId:'d1',ruleIds:['r1'],files:['Demo.cs']}],files:['Demo.cs']}
const preview={state:'preview',revision:'rev',version:'1.0',token:'token-1',target:'sample/mods/Demo',backup:'sample/backup',
  files:[{name:'Demo.dll',hash:'a'.repeat(64),action:'replace'}]}
const run={...preview,runId:'run-1',status:'running'}
const issue={title:'重复触发',actual:'触发两次',expected:'只触发一次',steps:'使用折光',related:'折光',file:'Demo.cs',designId:'c1',
  log:'日志行 <iframe>',attachments:[{name:'附图.png',data:'data:image/png;base64,AAAA'},{name:'现场.log',text:'事件序号'}]}

const generated={title:'手动复现',related:'GLASS',steps:'按顺序执行\n1. power GLASS 2 10',expected:'按设计结算',attachments:[]}
test('重生成只替换完整的旧块，保留前后手写内容、关联、实测和附件',()=>{
  const first=mergeScenario(data,issue,generated)
  const shortened={...generated,steps:'按顺序执行\n1. power GLASS 2 1'}
  const second=mergeScenario(data,{...first,steps:first.steps+'\n结束回合'},shortened)
  assert.equal(second.steps,issue.steps+'\n'+shortened.steps+'\n结束回合')
  assert.equal(second.expected,issue.expected+'\n'+generated.expected)
  assert.deepEqual(mergeScenario(data,second,shortened),second)
  const extra={...shortened,steps:shortened.steps+'\n2. card TEST Hand',expected:'按设计结算。卡牌入手。'}
  const third=mergeScenario(data,second,extra)
  assert.equal(third.steps,issue.steps+'\n'+extra.steps+'\n结束回合')
  assert.deepEqual(mergeScenario(data,third,shortened),second)
  for(const key of ['title','related','designId','file','actual','log','attachments'])assert.deepEqual(second[key],issue[key])
  assert.deepEqual(feedbackRequest(data,second).issue,{...issue,steps:second.steps,expected:second.expected})
})

test('生成块被修改、重复或合并超长时明确中止，不能覆盖手写内容',()=>{
  const draft=mergeScenario(data,issue,generated)
  for(const steps of [draft.steps+'0',draft.steps+'\n'+generated.steps,issue.steps])
    assert.throws(()=>mergeScenario(data,{...draft,steps},generated),/上次生成的复现步骤/)
  assert.throws(()=>mergeScenario(data,{...draft,expected:draft.expected+'改写'},generated),/上次生成的预期表现/)
  assert.throws(()=>mergeScenario(data,{steps:'长'.repeat(4000)},generated),/4000/)
  assert.throws(()=>mergeScenario(data,draft,{...generated,designId:'other'}),/其他设计/)
  assert.equal(mergeScenario(data,{...draft,steps:''},generated).steps,generated.steps)
})

test('重读新修订后手写和生成反馈都绑定原修订，显式迁移才解锁并解除旧运行',()=>{
  const current={...data,run}
  for(const draft of [bindFeedback(data,issue),mergeScenario(current,{...issue,runId:run.runId},generated)]){
    assert.equal(staleFeedback({...current,issuesRevision:'i2'},draft),false)
    for(const next of [{...data,revision:'changed'},{...data,version:'2.0'}]){
      assert.equal(staleFeedback(next,draft),true)
      assert.throws(()=>feedbackRequest(next,draft),/其他修订/)
      assert.throws(()=>mergeScenario(next,draft,generated),/其他修订/)
      const moved=moveFeedback(next,draft)
      assert.ok(!moved.runId)
      assert.equal(staleFeedback(next,moved),false)
      assert.equal(staleFeedback(current,moved),true)
      for(const key of ['steps','actual','log','attachments'])assert.deepEqual(moved[key],draft[key])
      const request=feedbackRequest(next,moved)
      assert.equal(request.revision,next.revision)
      assert.equal(request.runId,undefined)
      assert.doesNotThrow(()=>mergeScenario(next,moved,generated))
    }
  }
  assert.deepEqual(bindFeedback(data,{title:'',attachments:[]}),{attachments:[]})
})

test('入口按工程启用，编译中禁止打开，手动反馈无需部署或日志自动读取',()=>{
  assert.match(render(h(TestWorkflow,{ctx})),/游戏测试与反馈/)
  assert.match(render(h(TestWorkflow,{ctx:{...ctx,compiling:true}})),/disabled=/)
  assert.match(render(h(TestWorkflow,{ctx,seed:issue})),/转为测试反馈/)
  const html=render(h(FeedbackForm,{data,draft:issue,edit:()=>{}}))
  for(const name of ['问题标题','复现步骤','实际表现','预期表现','截图','移除','附图.png','事件序号','日志行'])assert.ok(html.includes(name),name)
  assert.doesNotMatch(html,/读取本次日志|<iframe>/)
  assert.match(render(h(FeedbackForm,{data:{...data,run},draft:issue})),/读取本次日志/)
})

test('手动降级、无效或过期预览没有部署确认，额外导出需明确核准',()=>{
  const manual={state:'manual',reason:'未找到游戏目录'}
  const html=render(h(TestDeployment,{data,preview:manual}))
  assert.match(html,/未找到游戏目录/)
  assert.doesNotMatch(html,/确认部署/)
  for(const bad of [manual,{...preview,revision:'old'},{...preview,token:''},{...preview,backup:''},{...preview,files:[]},
    {...preview,files:[{name:'Demo.dll'}]},{...preview,exportNotice:'核对来源'}])
    assert.throws(()=>deploymentRequest(data,bad,false))
  assert.throws(()=>deploymentRequest({...data,run},preview,true))
  assert.deepEqual(deploymentRequest(data,preview,false),{token:'token-1',confirm:true})
  const extra={...preview,exportNotice:'来源需核对'}
  assert.deepEqual(deploymentRequest(data,extra,true),{token:'token-1',confirm:true,confirmExport:true})
  const view=render(h(TestDeployment,{data,preview:extra}))
  for(const name of ['sample/mods/Demo','sample/backup','Demo.dll','来源需核对','确认这批导出文件来自当前工程','恢复'])assert.ok(view.includes(name),name)
  assert.doesNotMatch(view,/checked=/)
  const pending=render(h(TestDeployment,{data:{...data,run:{...run,status:'recovery-required',blocked:['Demo.dll']}}}))
  assert.match(pending,/Demo.dll/)
  assert.doesNotMatch(pending,/预览部署/)
})

test('保存只带已预览字段与选定附件，显式关联同版运行，不能关联旧版',()=>{
  const state={...data,run}
  const body=feedbackRequest(state,{...issue,secret:'omit'})
  assert.deepEqual(body,{revision:'rev',issuesRevision:'i1',issue})
  assert.equal(feedbackRequest(state,{...issue,runId:run.runId}).runId,run.runId)
  for(const patch of [{runId:'other'},{title:' '},{actual:''},{file:'Other.cs'},{designId:'missing'},
    {attachments:Array(5).fill(issue.attachments[0])},{attachments:[{name:'x.svg',data:'data:image/svg+xml;base64,AAAA'}]}])
    assert.throws(()=>feedbackRequest(state,{...issue,...patch}))
  assert.throws(()=>feedbackRequest({...state,revision:'new'},{...issue,runId:run.runId}))
  const html=render(h(FeedbackSummary,{data,issue:body.issue}))
  for(const name of ['使用折光','触发两次','只触发一次','附图.png','现场.log','事件序号','Demo.cs','r1','&lt;iframe&gt;'])assert.ok(html.includes(name),name)
})

test('手动记录允许无关联，材料与日志超限先提示，正文可修订后重试',()=>{
  const basic={title:'回合叠加',actual:'多次',expected:'一次',steps:'进入下一回合'}
  const request=patch=>feedbackRequest(data,{...basic,...patch})
  assert.deepEqual(request({}).issue,{...basic,related:'',log:'',attachments:[]})
  for(const [key,max] of Object.entries({title:120,steps:4000,expected:4000,actual:4000,related:200,log:32000})){
    const value='字'.repeat(max)
    assert.equal(request({[key]:value}).issue[key],value)
    assert.throws(()=>request({[key]:value+'字'}))
  }
  const jpg={name:'合并.jpg',data:'data:image/jpeg;base64,'+'A'.repeat(2*1024*1024)}
  assert.doesNotThrow(()=>request({attachments:[jpg,jpg]}))
  assert.throws(()=>request({attachments:[jpg,jpg,jpg]}))
  assert.throws(()=>request({attachments:[{name:'大图.jpg',data:jpg.data+'A'.repeat(1024*1024)}]}))
  assert.throws(()=>request({attachments:[{name:'文本.log',text:'A'.repeat(32001)}]}))
  assert.doesNotThrow(()=>request({attachments:[{name:'文本.log',text:'已删改'}]}))
})

test('关联规则、原文、实现分别跳转，待复测要求同版且两种情境均填写，复发可重开',()=>{
  const item={...issue,id:'one',docId:'d1',status:'待复测',fixedRev:'rev',normal:'旧记录',boundary:'旧边界'}
  assert.deepEqual(issueLinks(item).map(({page,args})=>[page,args]),[
    ['code',{section:'rules',ruleItem:'c1'}],['design',{id:'d1',section:'c1'}],['code',{file:'Demo.cs'}]])
  const answers={normal:'正常触发一次',boundary:'空目标未触发'}
  const close=(i,fields)=>issueRequest(data,i,'close',fields)
  for(const fields of [{},{normal:' '},{...answers,boundary:' '}])assert.throws(()=>close(item,fields))
  assert.throws(()=>close({...item,fixedRev:'old'},answers))
  assert.throws(()=>close({...item,status:'已关闭'},answers))
  assert.deepEqual(close(item,answers),{revision:'rev',issuesRevision:'i1',id:'one',confirm:true,...answers})
  assert.deepEqual(issueRequest(data,{...item,status:'已关闭'},'reopen'),{revision:'rev',issuesRevision:'i1',id:'one',confirm:true})
  const html=render(h(Retest,{data,issue:item,answers:{}}))
  for(const text of ['正常情境','边界情境','确认'])assert.ok(html.includes(text),text)
  assert.doesNotMatch(html,/旧记录|旧边界/)
  assert.doesNotMatch(render(h(Retest,{data,issue:{...item,fixedRev:'old'},answers:{}})),/确认.*关闭问题/)
})
import {retestKey} from '../src/shell/test-workflow.mjs'
test('刷新分析保留同一次复测草稿，重新确认修复后清空',()=>{
  const issue={id:'i',fixedRev:'A',fixedStamp:'s',history:[{status:'待复测',at:'a'}]}
  const initial=retestKey({revision:'A'},issue)
  issue.history.push({status:'已分析',at:'b'})
  assert.equal(retestKey({revision:'A'},issue),initial)
  issue.history.push({status:'待复测',at:'c'})
  assert.notEqual(retestKey({revision:'A'},issue),initial)
})
