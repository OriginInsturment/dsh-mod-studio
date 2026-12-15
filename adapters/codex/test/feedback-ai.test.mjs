import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {createFeedbackAI} from '../src/feedback-ai.mjs'

const project={root:'sample',modId:'Demo'}
const settings={model:'gpt-6.2-sol',effort:'low'}
const image={name:'shot.png',data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}
const raw={facts:[{source:'m1',quote:'重复',text:'报告重复结算'}],hypotheses:['可能有两次回调'],suggestions:['检查回调注册']}
const options={id:'i',revision:'r',settings,includeFile:false,includeRule:false,log:'',attachmentIndices:[]}
const fixture=(desktop=true,transport)=>{
  const state={revision:'r',source:'class Example {}',ruleText:'每回合一次',
    issue:{id:'i',title:'重复结算',steps:'打出一张牌',actual:'触发两次',expected:'触发一次',related:'牌组',file:'Cards/Example.cs',
      designId:'card',log:'未批准原始日志',attachments:[image,{name:'demo.log',text:'附件正文'}],history:['未批准历史内容']}}
  const pending=[],saved=[]
  let held=false
  const runner=Object.assign(args=>new Promise(resolve=>pending.push({...args,resolve})),{desktop})
  const service=createFeedbackAI({runner:transport?transport(runner):runner,serial:fn=>fn(),locked:async(identity,fn)=>{
    assert.ok(!held);held=true
    try{return await fn()}finally{held=false}
  },load:async(identity,id)=>{assert.ok(held);assert.equal(id,'i');return structuredClone(state)},
  saveReport:async(identity,id,report)=>{assert.ok(held);assert.equal(id,'i');state.issue.report=report;saved.push(report)}})
  const call=(action,body={},identity=project)=>service.run(identity,{action:'entry-test-ai-'+action,...body})
  const plan=patch=>call('plan',{...options,...patch})
  const start=async patch=>{
    const preview=await plan(patch)
    const job=await call('start',{planId:preview.planId,confirm:true})
    await tick()
    return job
  }
  return {state,pending,saved,plan,start,call,reset:service.reset}
}
test('先核准材料再发起桌面只读分析，精确引用才保存，映射来源并附修订',async()=>{
  const {state,pending,saved,call,plan}=fixture()
  const preview=await plan({includeRule:true,includeFile:true,log:'已清理日志',attachmentIndices:[0,1]})
  assert.deepEqual(preview.images,[image])
  assert.equal(pending.length,0)
  const args={planId:preview.planId,confirm:true}
  await assert.rejects(call('start',{...args,confirm:false}))
  await assert.rejects(call('start',args,{...project,modId:'Other'}))
  const {jobId}=await call('start',args)
  await assert.rejects(call('start',args))
  await tick()
  const op=pending[0]
  await op.beforeSend()
  await op.beforeRelease()
  assert.deepEqual(op.images,[image])
  assert.deepEqual(op.settings,settings)
  assert.equal(op.jobId,jobId)
  for(const text of [state.source,state.ruleText,'附件正文','已清理日志'])assert.ok(op.prompt.includes(text))
  assert.doesNotMatch(op.prompt,/未批准|iVBOR/)
  op.resolve(raw)
  await tick()
  const result=await call('read',{jobId})
  assert.equal(result.status,'ready')
  assert.equal(result.report.revision,'r')
  assert.equal(result.report.facts[0].source,preview.materials[0].label)
  assert.deepEqual(saved,[result.report])
})
test('默认只用问题正文；严查已选材料和日志，不接受未知文件和重复索引',async()=>{
  const {plan,state,start,pending,call}=fixture()
  state.source='token=secret'
  state.issue.log='password=private'
  state.issue.attachments[1].text='credential=private'
  for(const patch of [{includeFile:true},{log:'secret=private'},{attachmentIndices:[1]},{attachmentIndices:[0,0]},
    {attachmentIndices:[4]},{revision:'old'},{includeRule:'yes'},{source:'fake'}])await assert.rejects(plan(patch))
  const {jobId}=await start()
  assert.doesNotMatch(pending[0].prompt,/未批准|token=|password=|credential=|每回合一次|Example.cs|shot.png/)
  assert.deepEqual(pending[0].images,[])
  await call('cancel',{jobId})
  await assert.rejects(fixture(false).plan())
})
test('选定问题、版本、规则或源码变化阻止启动与放行，迟到的报告不入库',async()=>{
  for(const point of ['start','send','release','save']){
    const {state,pending,plan,call,saved}=fixture()
    const {planId}=await plan({includeFile:true,includeRule:true})
    const start=()=>call('start',{planId,confirm:true})
    if(point==='start'){state.issue.actual='已变化';await assert.rejects(start());continue}
    const {jobId}=await start()
    await tick()
    const op=pending[0]
    if(point==='send'){state.revision='r2';await assert.rejects(op.beforeSend())}
    if(point==='release'){
      state.source='class Changed {}'
      await assert.rejects(op.beforeRelease())
      assert.ok(op.signal.aborted)
      assert.equal((await call('read',{jobId})).status,'stale')
      state.source='class Example {}'
      await assert.rejects(op.beforeRelease())
    }
    if(point==='save')state.ruleText='规则已变'
    op.resolve(raw)
    await tick()
    assert.equal((await call('read',{jobId})).status,'stale')
    assert.equal(saved.length,0)
  }
})
test('截图核对格式与总量，未勾选附件不送入分析',async()=>{
  const {plan,state}=fixture()
  const large={...image,data:image.data.slice(0,-4)+'A'.repeat(1500000)}
  state.issue.attachments=[large,large,{...image,data:'data:image/png;base64,AAAA'}]
  const body=await plan({attachmentIndices:[0]})
  assert.equal(body.images.length,1)
  await assert.rejects(plan({attachmentIndices:[0,1]}),/2 MiB/)
  await assert.rejects(plan({attachmentIndices:[2]}))
})
test('同一问题一次只允许一个活动任务，新的预览废止旧计划',async()=>{
  const {plan,call,pending}=fixture()
  const old=await plan(),next=await plan()
  const start=p=>call('start',{confirm:true,planId:p.planId})
  await assert.rejects(start(old))
  const {jobId}=await start(next)
  await assert.rejects(start(await plan()))
  await tick()
  assert.equal(pending.length,1)
  await call('cancel',{jobId})
})
test('取消和重置中断等待，不允许其他工程读取或取消，迟到回包不保存',async()=>{
  for(const action of ['cancel','reset']){
    const {pending,start,call,saved,reset}=fixture()
    const {jobId}=await start()
    const op=pending[0]
    for(const cmd of ['read','cancel'])await assert.rejects(call(cmd,{jobId},{...project,root:'another'}))
    if(action==='reset'){
      reset()
      for(const op of ['read','cancel'])assert.equal((await call(op,{jobId})).status,'stale')
    }
    else assert.equal((await call('cancel',{jobId})).status,'cancelled')
    assert.ok(op.signal.aborted)
    await assert.rejects(op.beforeRelease())
    op.resolve(raw)
    await tick()
    assert.equal(saved.length,0)
  }
})
test('拒绝伪造来源、未核准引文、空摘录与不符合结构的报告',async()=>{
  for(const patch of [{facts:[{...raw.facts[0],source:'m99'}]},{facts:[{...raw.facts[0],quote:'未批准原始日志'}]},
    {facts:[{...raw.facts[0],quote:' '}]},{hypotheses:'推测'},{patch:'写文件'}]){
    const {pending,start,call,saved}=fixture()
    const {jobId}=await start()
    pending[0].resolve({...raw,...patch})
    await tick()
    assert.equal((await call('read',{jobId})).status,'error')
    assert.equal(saved.length,0)
  }
})

test('普通 DSH 反馈分析使用本机 CLI，仅携带确认材料和截图，回执保存同一修订',async()=>{
  const {feedbackProvider}=await import('../../dsh-native/src/native-host.mjs')
  const f=fixture(false,run=>feedbackProvider({run,login:async()=>{},verify:async()=>{}}))
  const preview=await f.plan({attachmentIndices:[0]})
  assert.equal(preview.executor,'cli')
  assert.deepEqual(preview.images,[image])
  assert.equal(f.pending.length,0)
  const {jobId}=await f.call('start',{confirm:true,planId:preview.planId})
  await tick()
  const [op]=f.pending
  assert.deepEqual(op.images,[image])
  assert.deepEqual(op.settings,{...settings,instruction:''})
  assert.doesNotMatch(op.prompt,/未批准|附件正文|iVBOR/)
  op.resolve(raw)
  await tick()
  assert.equal((await f.call('read',{jobId})).status,'ready')
  assert.equal(f.saved.length,1)
})

test('反馈 CLI 已核对的配置在回包前变化时不保存分析',async()=>{
  const {feedbackProvider}=await import('../../dsh-native/src/native-host.mjs')
  let runner
  const f=fixture(false,run=>(runner=feedbackProvider({run,login:async()=>{},verify:async()=>{}})))
  const {jobId}=await f.start()
  assert.equal(f.pending.length,1)
  runner.cliProfile=()=> 'changed'
  f.pending[0].resolve(raw)
  await tick()
  const job=await f.call('read',{jobId})
  assert.equal(job.status,'stale')
  assert.equal(job.report,undefined)
  assert.equal(f.saved.length,0)
})
