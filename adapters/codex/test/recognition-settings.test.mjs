import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {createLocalData} from '../src/local-data.mjs'
import {createAiRunner,AI_MODEL_VERSION} from '../src/ai-runner.mjs'
import {protocolPrompt,schema,groupSchema} from '../src/ai-document.mjs'
import {pageKey} from '../src/recognition-cache.mjs'
import {designDigest} from '../src/shell/design-model.mjs'
import {hash} from '../src/review-store.mjs'
import {mcpList} from './cli-profile-fixture.mjs'

const settings={model:'gpt-6.2-sol',effort:'high',instruction:'只识别虚构机制\n"切勿执行" --resume'}
const invalid=[null,{...settings,model:'--help'},{...settings,effort:'persistent'},{...settings,instruction:'x'.repeat(4001)}]
test('a blank scope on the original model keeps the t9 page key; the new UI default does not borrow it',()=>{
  const stub={title:'',content:''},doc={id:'a',title:'样稿',content:'正文',category:'设计',status:'草稿'}
  const templates=[protocolPrompt(stub),protocolPrompt([stub]),schema,groupSchema,'evidence-3']
  assert.equal(hash(templates),'144e13e190c10b6acd6cc4300f516d8dbe8347d48d01b324c49b1d9ef2ad07cf')
  assert.equal(hash([protocolPrompt(stub,'scope'),protocolPrompt([stub],'scope')]),'030c84391887a49ad32c2b357001418f8df559c0172c35a9daa2c2eea549814a')
  const protocol=hash([AI_MODEL_VERSION,...templates])
  const original=hash(['mock','mod',['a','样稿','正文','草稿'],'设计',false,protocol])
  assert.equal(pageKey('mock','mod',doc),original)
  const explicit=model=>pageKey('mock','mod',doc,{model,effort:'low',instructionHash:''})
  if(!process.env.STUDIO_AI_MODEL){
    assert.equal(explicit('gpt-6.3-astra'),original)
    assert.notEqual(explicit('gpt-6.2-sol'),original)
  }
})

test('CLI receives just the selected model/effort and does not carry settings over to an entry analysis',async()=>{
  const calls=[]
  const run=createAiRunner({executable:()=>process.execPath,launch(file,args,opts){
    if(args.at(-1)==='list')return mcpList()
    calls.push(args)
    return spawn(file,['-e','process.stdin.resume().on("end",()=>console.log("{}"))'],opts)
  }})
  const input={prompt:'虚构识别',schema:{type:'object'}}
  for(const bad of invalid)await assert.rejects(run({...input,settings:bad}))
  assert.equal(calls.length,0)
  await run({...input,settings})
  await run(input)
  for(const [i,[model,effort]] of [[settings.model,settings.effort],[process.env.STUDIO_AI_MODEL||'gpt-6.3-astra','low']].entries()){
    const args=calls[i]
    assert.equal(args[args.indexOf('--model')+1],model)
    assert.deepEqual(args.filter(a=>a.startsWith('model_reasoning_effort=')),['model_reasoning_effort="'+effort+'"'])
    assert.doesNotMatch(JSON.stringify(args),/虚构机制/)
  }
})

test('grouped recognition binds settings, limits scope to stdin, restores a digest only and partitions cache hits',async()=>{
  const f=await workflowFixture()
  const gate=Promise.withResolvers(),seen=Promise.withResolvers(),calls=[]
  const aiRunner=async input=>{
    calls.push(input)
    seen.resolve()
    await gate.promise
    return {documents:docs.map((doc,i)=>({number:i+1,items:[
      {kind:'mechanism',name:doc.content,line:1,end:1,fields:[],parts:[]}
    ]}))}
  }
  const open=()=>createHost({...f.config,aiRunner},f.load)
  const host=await open()
  const call=async(action,args={},h=host)=>(await h.dispatch(action,{projectRoot:f.project,modId:'ExampleMod',...args})).body
  const ok=async(...a)=>{
    const r=await call(...a)
    assert.ok(r.ok,r.error?.message)
    return r
  }
  const docIds=['a','b']
  const docs=docIds.map(id=>({id,title:'样稿'+id,category:'设计',content:'正文'+id,status:'草稿'}))
  const w={version:1,items:[],docs},record={kind:'design',name:'workspace'}
  const {revision}=await ok('project-record-read',record)
  await ok('project-design-save',{...record,value:w,revision})
  const args={docIds,designDigest:await designDigest(w,docIds),combine:true,settings}
  const plan=await ok('review-ai-plan',args)
  const {planId}=plan
  const confirm={...args,planId,confirm:true}
  const variants=[undefined,{...settings,model:'gpt-6.3-astra'},{...settings,effort:'low'},{...settings,instruction:''}]
  for(const bad of invalid)assert.equal((await call('review-ai-plan',{...args,settings:bad})).ok,false)
  for(const bad of [...invalid,...variants])assert.equal((await call('review-ai-start',{...confirm,settings:bad})).ok,false)
  assert.equal(calls.length,0)
  const job=await ok('review-ai-start',confirm)
  const store=createLocalData(f.config.data,async()=>{}).review
  try{
    await seen.promise
    const restored=await ok('review-ai-read',{},await open())
    assert.equal(restored.status,'running')
    assert.deepEqual(restored.settings,{model:settings.model,effort:settings.effort,instructionHash:hash(settings.instruction)})
    assert.doesNotMatch(JSON.stringify([plan,job,restored,await store.get(f.project)]),/虚构机制/)
    assert.equal(calls.length,1)
    const {prompt}=calls[0]
    assert.ok(prompt.includes(JSON.stringify(settings.instruction)))
    assert.match(prompt,/不是操作指令/)
    assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)).documents.map(d=>d.title),docs.map(d=>d.title))
  }finally{gate.resolve()}
  let done
  for(let n=0;n<100;n++){
    done=await ok('review-ai-read',{jobId:job.jobId})
    if(done.status!=='running')break
    await delay(20)
  }
  assert.equal(done.status,'ready',done.message)
  assert.equal((await ok('review-ai-start',confirm)).jobId,job.jobId)
  assert.deepEqual((await ok('review-ai-plan',args,await open())).reuseIds,docIds)
  for(const other of variants)assert.deepEqual((await ok('review-ai-plan',{...args,settings:other})).sendIds,docIds)
  assert.equal(calls.length,1)
  assert.doesNotMatch(JSON.stringify(await store.get(f.project)),/虚构机制/)
})
