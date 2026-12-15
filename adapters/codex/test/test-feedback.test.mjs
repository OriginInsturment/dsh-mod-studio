import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile,rm} from 'node:fs/promises'
import path from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {rulesForItem} from '../src/rule-evidence.mjs'
import {setTimeout as delay} from 'node:timers/promises'
import {issueStatus} from '../src/test-feedback.mjs'

test('旧实测、未核对、缺少修复版本不能关闭新修复',()=>{
  const input={fixedRev:'v2',playedRev:'v2',authorConfirmed:true}
  assert.equal(issueStatus(input),'已关闭')
  for(const patch of [{playedRev:'v1'},{playedRev:null},{authorConfirmed:false},{fixedRev:'',playedRev:''}])
    assert.equal(issueStatus({...input,...patch}),'待复测')
})
async function demo(t){
  const f=await workflowFixture()
  t.after(()=>rm(f.home,{recursive:true,force:true,maxRetries:3}))
  const file='Scripts/Star.cs',source=path.join(f.project,file)
  await writeFile(source,'public class Star {}')
  const send=async(action,body={})=>(await f.host.dispatch('entry-test-'+action,{projectRoot:f.project,modId:'ExampleMod',...body})).body
  const ok=async(...args)=>{const row=await send(...args);assert.ok(row.ok,row.error?.message);return row}
  const issue={title:'星火',steps:'测试星火',expected:'一次',actual:'两次',file,log:'原始记录',attachments:[{name:'sample.txt',text:'text'}]}
  return {...f,source,send,ok,issue}
}
const proof=({revision,issuesRevision})=>({revision,issuesRevision})
const action=data=>({...proof(data),id:data.issues[0].id,confirm:true})
test('规则决定纳入分析，原文未动但作者改变条件后报告和复测均失效',async t=>{
  const f=await demo(t)
  const requests=[]
  const runner=Object.assign(async input=>{
    await input.beforeSend()
    await input.beforeRelease()
    requests.push(input.prompt)
    return {facts:[{text:'有依据',source:'m1',quote:'星火'}],hypotheses:[],suggestions:['只属于旧规则的建议']}
  },{desktop:true})
  const host=await createHost({...f.config,aiRunner:runner,desktopTasks:{}},f.load)
  const call=async(action,args={})=>{
    const result=await host.dispatch(action,{projectRoot:f.project,modId:'ExampleMod',...args})
    assert.ok(result.body.ok,result.body.error?.message)
    return result.body
  }
  const doc={id:'d',category:'设计',title:'星火',content:'星火\n结合时，两张素材都带有消耗，继承消耗。'}
  const item={id:'m',name:'星火',docId:'d',kind:'mechanism',files:[f.issue.file],excerpt:doc.content,line:1}
  await call('project-design-save',{name:'workspace',kind:'design',value:{version:1,docs:[doc],items:[item]}})
  const decide=async op=>{
    const {workspaceRevision,revision}=await call('desktop-rules-read')
    await call('desktop-rules-save',{workspaceRevision,revision,
      changes:[{itemId:'m',ruleId:rulesForItem(doc,item)[0].id,op,note:'作者选择 '+op}]})
  }
  await decide('any')
  const saved=await call('entry-test-save',{...proof(await call('entry-test-read')),issue:{...f.issue,designId:'m'}})
  const id=saved.issues[0].id
  const scope={id,revision:saved.revision,settings:{model:'gpt-6.2-astra',effort:'high'},includeRule:true}
  const {planId,materials}=await call('entry-test-ai-plan',scope)
  assert.match(JSON.stringify(materials),/作者选择 any/)
  assert.doesNotMatch(JSON.stringify(materials),/原始记录|sample.txt|class Star/)
  const {jobId}=await call('entry-test-ai-start',{planId,confirm:true})
  let job
  for(let i=0;i<80;i++){
    job=await call('entry-test-ai-read',{jobId})
    if(job.status!=='running')break
    await delay(30)
  }
  assert.equal(job.status,'ready',job.message)
  const latest=await call('entry-test-read')
  assert.equal(latest.issues[0].report.stale,false)
  const fixed=await call('entry-test-fixed',action(latest))
  const again=await call('entry-test-ai-plan',scope)
  await decide('all')
  const fresh=await call('entry-test-read')
  assert.equal(fresh.revision,fixed.revision)
  assert.equal(fresh.issues[0].report.stale,true)
  assert.equal(fresh.issues[0].staleFix,true)
  await assert.rejects(call('entry-test-ai-start',{planId:again.planId,confirm:true}))
  await assert.rejects(call('entry-test-close',{...action(fresh),normal:'通过',boundary:'通过'}))
  const repair=await call('entry-test-repair',{id,designId:'m'})
  assert.doesNotMatch(repair.instruction,/只属于旧规则/)
  assert.equal(requests.length,1)
})
test('手动反馈按项目保存，强制两项实测，源码变化后即使版本号相同也不能关闭',async t=>{
  const {ok,send,source,issue}=await demo(t)
  const first=await ok('read')
  const saved=await ok('save',{...proof(first),issue})
  assert.equal(saved.issues[0].status,'待修复')
  assert.equal((await send('save',{...proof(first),issue})).ok,false)
  const fixed=await ok('fixed',action(saved))
  assert.equal(fixed.issues[0].status,'待复测')
  const normal='结算一次',boundary='目标缺失不结算'
  assert.equal((await send('close',{...action(fixed),normal})).ok,false)
  await writeFile(source,'public class Star {public int Value=>1;}')
  assert.equal((await send('close',{...action(fixed),normal,boundary})).ok,false)
  const changed=await ok('read')
  assert.notEqual(changed.revision,fixed.revision)
  assert.equal((await send('close',{...action(changed),normal,boundary})).ok,false)
  const ready=await ok('fixed',action(changed))
  const closed=await ok('close',{...action(ready),normal,boundary})
  assert.equal(closed.issues[0].status,'已关闭')
  const reopened=await ok('reopen',action(closed))
  assert.equal(reopened.issues[0].status,'待修复')
  assert.equal(reopened.issues[0].history.at(-2).normal,normal)
  assert.equal(await readFile(source,'utf8'),'public class Star {public int Value=>1;}')
})
test('拒绝旧回执、跨工程、伪造路径与附件，未编译的工程仍可手动记录',async t=>{
  const {ok,send,issue}=await demo(t)
  const data=await ok('read')
  assert.equal((await ok('preview')).state,'manual')
  for(const patch of [{modId:'Another'},{runId:'unknown'},{issue:{...issue,file:'../Star.cs'}},
    {issue:{...issue,attachments:[{name:'fake.png',data:'data:image/png;base64,YWJj'}]}},
    {issue:{...issue,attachments:[{name:'a.log',text:'x'.repeat(32001)}]}}])
    assert.equal((await send('save',{...proof(data),issue,...patch})).ok,false)
  assert.equal((await ok('read')).issues.length,0)
})
