import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {app} from '../src/client-bridge.mjs'
import {readCliUsage} from '../src/shell/compact-controls.mjs'
import {dispatchRecognition,missedDispatch,recognitionProgress} from '../src/shell/auto-recognition.mjs'
import {assertCurrent,designDigest} from '../src/shell/design-model.mjs'
import {availableModels,catalogIssue,cliRecognitionCatalog,modelChoices} from '../src/shell/model-catalog.mjs'
import {Recognition,outlineRows,TaskPanel,readRecognition,currentReady,selectionRows,selectDocs,selectionKey,
  recognitionOptions,confirmedPlan,changeRecognitionPause,liveStatus} from '../src/shell/recognition.mjs'

const doc={category:'设计',id:'a',title:'火焰',content:'## 卡牌\n### 星火\n造成 3 点伤害\n### 玉环\n第一阶段\n第二阶段'}
const w={docs:[doc,{category:'设计',id:'b',title:'不发送的标题',content:'未勾选的文字'},{category:'参考',id:'c',content:'参考底稿'}]}
const parts=[
  {id:'start',docId:'a',name:'第一阶段',excerpt:'第一阶段',line:5},
  {id:'end',docId:'a',name:'第二阶段',excerpt:'第二阶段',line:6},
  {id:'invalid',docId:'a',name:'第三阶段',excerpt:'第三阶段',line:7},
  {id:'wrong',docId:'b',name:'第一阶段',excerpt:'第一阶段',line:5}
]
const items=[
  {kind:'cards',id:'spark',name:'星火',excerpt:'### 星火\n造成 3 点伤害',line:2,docId:'a'},
  {kind:'events',id:'jade',name:'玉环',excerpt:'### 玉环',line:4,docId:'a',parts},
  {kind:'cards',id:'other',name:'其他文档卡牌',excerpt:'其他文档卡牌',line:1,docId:'b'},
  {kind:'cards',id:'fake',name:'臆造内容',excerpt:'### 星火',line:2,docId:'a'}
]
const batch={id:'b1',source:'model',scope:'selected',requestId:'bound',designDigest:await designDigest(w,['a']),docIds:['a'],items}
const task=spec=>render(h(TaskPanel,{ai:{task:spec}}))

test('lost start acknowledgement uses only reads, rejects old and unrelated jobs, and preserves scope offline',async()=>{
  const attempt={planId:'A',previousId:'old',docIds:batch.docIds,designDigest:batch.designDigest,message:'未收到回执'}
  const job={status:'running',jobId:'new',planId:'A',docIds:batch.docIds,designDigest:batch.designDigest}
  const calls=[]
  let result
  const api=async(action,args)=>{
    calls.push([action,args])
    if(!result)throw Error('无法读取进度')
    return result
  }
  const offline=await readRecognition(api,undefined,attempt)
  assert.equal(offline.status,'offline')
  assert.equal(offline.attempt,attempt)
  assert.match(task(offline),/核对进度/)
  assert.doesNotMatch(task(offline),/重试|确认发送/)
  for(result of [{status:'idle'},{...job,docIds:['b']},{...job,designDigest:'wrong'},{...job,status:'ready',jobId:'old'}]){
    const response=await readRecognition(api,undefined,offline.attempt)
    assert.equal(response.status,'unconfirmed')
    assert.match(task(response),/核对进度/)
    assert.doesNotMatch(task(response),/重试|确认发送|查看复核/)
  }
  result=job
  assert.deepEqual(await readRecognition(api,undefined,offline.attempt),job)
  assert.deepEqual(calls,Array(6).fill(['review-ai-read',{planId:'A'}]))
})

test('lost A receipt cannot adopt, cancel or auto-review B even with identical input and a newer job ID',async()=>{
  const scope={docIds:batch.docIds,designDigest:batch.designDigest}
  const attempt={...scope,planId:'A',previousId:'old',message:'未收到回执'}
  for(const planId of ['B',undefined])for(const status of ['running','ready']){
    const job={...scope,status,jobId:'new',planId,batchId:batch.id}
    const result=await readRecognition(async()=>job,undefined,attempt)
    assert.equal(result.status,'unconfirmed')
    assert.equal(result.jobId,undefined)
    assert.equal(result.batchId,undefined)
    assert.equal(await currentReady(w,result),false)
    assert.doesNotMatch(task(result),/取消识别|查看复核/)
  }
  const restored=await readRecognition(async()=>({...scope,status:'ready',jobId:'new',planId:'A',batchId:batch.id}),undefined,attempt)
  assert.equal(await currentReady(w,restored),true)
})

test('recovered ready task requires an extant, matching selection before offering review',async()=>{
  const job={status:'ready',jobId:'new',batchId:'b1',docIds:['a'],designDigest:batch.designDigest}
  assert.equal(await currentReady(w,job),true)
  assert.equal(await currentReady({docs:[doc]},job),true)
  for(const changed of [{content:doc.content+' '},{title:'改名'},{category:'参考'},{referenceOnly:true}]){
    assert.equal(await currentReady({docs:[{...doc,...changed}]},job),false)
  }
  assert.equal(await currentReady({docs:[]},job),false)
  assert.equal(await currentReady(w,{...job,docIds:['b']}),false)
  assert.equal(await currentReady(w,{...job,batchId:''}),false)
})

test('idle outline ignores typed headings and unverified workspace items',()=>{
  const html=render(h(Recognition,{doc,w:{...w,items}}))
  assert.match(html,/AI 识别/)
  assert.doesNotMatch(html,/确认发送|星火|玉环|费用|dd-ai-group|其他文档卡牌/)
})
test('manual selection follows project, valid IDs and visible order, never appends new documents',()=>{
  const extra={...doc,id:'d'}
  const docs=[doc,{...doc,id:'empty',content:' '},w.docs[2],{...doc,id:'ref',referenceOnly:true},w.docs[1],extra]
  const rows=selectionRows({docs},new Map([['a','ready'],['b','failed'],['d','running']]))
  assert.deepEqual(rows.map(r=>r.id),['a','b','d'])
  assert.deepEqual(selectDocs(rows,[],{action:'all'}),['a','b','d'])
  assert.deepEqual(selectDocs(rows,['a'],{action:'invert'}),['b','d'])
  assert.deepEqual(selectDocs(rows,['a'],{action:'clear'}),[])
  assert.deepEqual(selectDocs(rows,['a'],{action:'pending'}),['b'])
  assert.deepEqual(selectDocs(rows,['a'],{action:'pending',task:{status:'running',sendIds:['a','b'],failedIds:['a']}}),['a'])
  assert.deepEqual(selectDocs(rows,['a'],{action:'current',id:'ref'}),['a'])
  assert.deepEqual(selectDocs(rows,[],{action:'current',id:'b'}),['b'])
  assert.deepEqual(selectDocs(rows,[],{id:'b',anchor:'a',checked:true}),['a','b'])
  assert.deepEqual(selectDocs(rows,['a','b','d'],{id:'a',anchor:'b',checked:false}),['d'])
  assert.deepEqual(selectDocs(rows.toReversed(),['a','ref','b']),['b','a'])
  assert.notEqual(selectionKey('first','Mod'),selectionKey('second','Mod'))
  assert.notEqual(selectionKey('first','Mod'),selectionKey('first','Other'))
})
test('pending follows the confirmed snapshot during processing, not pre-start cache labels',()=>{
  const rows=selectionRows(w,new Map([['a','changed'],['b','changed']]))
  const task={status:'running',sendIds:['a','b'],completedIds:['a'],confirmedInputs:new Map(w.docs.map(d=>[d.id,d]))}
  const choose=(items,job=task)=>selectDocs(items,[],{action:'pending',task:job})
  assert.deepEqual(choose(rows),[])
  for(const edit of [{title:'改名'},{content:'改写'},{status:'定稿'}]){
    const updated=selectionRows({docs:[{...doc,...edit},w.docs[1]]})
    assert.deepEqual(choose(updated),['a'])
    assert.deepEqual(choose(updated,{...task,sendIds:['b'],reuseIds:['a'],completedIds:[]}),['a'])
  }
  assert.deepEqual(choose(rows,{...task,confirmedInputs:new Map([['b',w.docs[1]]])}),['a'])
})
test('zero sends open existing results, invalid plan scope is rejected, partial failure retries by document',()=>{
  const docs=w.docs.slice(0,2),options={docIds:['a','b'],force:false,combine:false}
  const plan={planId:'p',sendIds:[],reuseIds:['a','b'],sendChars:0,force:false,combine:false,groupCount:0}
  const html=task(confirmedPlan(docs,options,plan))
  assert.match(html,/本次发送 0 份.*查看已有结果/s)
  assert.doesNotMatch(html,/确认发送/)
  for(const sendIds of [['a'],['c'],['a','a']])assert.throws(()=>confirmedPlan(docs,options,{...plan,sendIds}))
  assert.throws(()=>confirmedPlan(docs,{...options,docIds:['a','c']},plan))
  const failure=task({status:'error',failedIds:['b'],batchId:'partial',failures:[{docId:'b',message:'验证失败'}]})
  assert.match(failure,/验证失败.*重试此篇/s)
  assert.match(failure,/查看成功结果/)
})
test('confirmation lists only selected titles and host Unicode length, without the body',()=>{
  const docs=[doc,{title:'光芒',id:'d',content:'月🌙'}]
  const options={docIds:['a','d'],force:false,combine:false}
  const html=task(confirmedPlan(docs,options,{planId:'x',sendIds:['a','d'],reuseIds:[],sendChars:doc.content.length+6,groupCount:2,force:false,combine:false}))
  assert.match(html,/已选 2 份.*火焰.*光芒/s)
  assert.ok(html.includes((doc.content.length+6)+' 字'))
  assert.match(html,/逐篇发送.*消耗账户额度.*一次简短回合.*工程专用 Codex 聊天.*被占用时新建并复用替代聊天.*确认发送.*取消/s)
  assert.doesNotMatch(html,/不发送的标题|未勾选的文字|星火|参考底稿|requestId|docId/)
})
test('desktop confirmation shows the chosen model and reasoning effort',()=>{
  const docs=[doc],options={docIds:['a'],force:false,combine:false,
    desktop:true,settings:{model:'gpt-6.2-astra',effort:'ultra',instruction:''}}
  const html=task({...confirmedPlan(docs,options,{planId:'x',sendIds:['a'],reuseIds:[],sendChars:17,groupCount:1,force:false,combine:false}),desktop:true})
  assert.match(html,/GPT-6\.2 Astra.*Ultra/)
})
test('empty and partial rows stay pending and require manual retry; a valid completion opens review',()=>{
  const rows=selectionRows(w,new Map([['a','empty'],['b','partial']]))
  assert.deepEqual(selectDocs(rows,[],{action:'pending'}),['a','b'])
  const html=task({status:'error',failedIds:['a'],failures:[{docId:'a',empty:true}]})
  assert.match(html,/未识别到条目 · 0 项.*重试此篇/s)
  assert.doesNotMatch(html,/查看复核结果|确认发送|已识别/)
  const ready=task({status:'ready',batchId:'result',count:2})
  assert.match(ready,/识别完成 · 2 项.*查看复核结果/s)
  assert.doesNotMatch(ready,/确认发送|确认写入/)
})
test('only selected AI results with matching sources and validated phases make the outline',async()=>{
  await assertCurrent(w,batch)
  const rows=outlineRows(doc,batch)
  assert.deepEqual(rows.map(r=>r.name),['星火','玉环'])
  assert.deepEqual(rows[1].parts.map(p=>p.id),['start','end'])
  for(const source of ['local','ai','rules',undefined])assert.deepEqual(outlineRows(doc,{...batch,source}),[])
  for(const modified of [{scope:'all'},{docIds:['b']}])assert.deepEqual(outlineRows(doc,{...batch,...modified}),[])
  for(const modified of [{category:'参考'},{referenceOnly:true}])assert.deepEqual(outlineRows({...doc,...modified},batch),[])
  await assert.rejects(assertCurrent({...w,docs:[{...doc,title:'更名'}]},batch))
})
test('job progress, retry and ready actions stay separate from confirmation and import',()=>{
  const running=render(h(Recognition,{doc,w,ai:{settings:{model:'gpt-6.2-sol',effort:'low',instruction:'只识别卡牌'},task:{status:'running',done:1,total:3}}}))
  assert.match(running,/识别中….*取消/s)
  assert.doesNotMatch(running,/后台识别中|已完成 1|开始识别/)
  assert.equal(running.match(/<select [^>]*disabled=/g)?.length,2)
  for(const status of ['offline','error'])assert.match(task({status,message:'连接超时'}),/连接超时.*重试/s)
  assert.doesNotMatch(task({status:'ready'}),/查看复核/)
  for(const status of ['running','cancelled','ready','error','offline','starting','preparing']){
    assert.doesNotMatch(task({status,done:1,total:2}),/确认发送|确认写入内容页|通过聊天/)
  }
})
test('restoration locks all options; failed and unconfirmed tasks can be left without sending',()=>{
  const renderState=ai=>render(h(Recognition,{doc,w,ai:{hasDocs:true,locked:true,...ai}}))
  const initial=renderState({restoring:true})
  assert.equal(initial.match(/<select [^>]*disabled=/g)?.length,2)
  assert.match(initial,/<textarea [^>]*disabled=/)
  const uncertain=renderState({task:{status:'unconfirmed',attempt:{planId:'expired'}}})
  assert.match(uncertain,/核对进度.*退出核对/s)
  assert.doesNotMatch(uncertain,/确认发送/)
  const partial=renderState({task:{status:'error',failedIds:['b']}})
  assert.match(partial,/重试此篇.*重新选择/s)
})
test('desktop confirmation asks for manual verification and keeps selectors editable after a preference error',()=>{
  const settings={model:'gpt-6.2-astra',effort:'ultra',instruction:''}
  const options={settings,docIds:['a'],force:false,combine:false,desktop:true,mode:'deep'}
  const task=confirmedPlan([doc],options,{...options,stages:['understand','extract','audit'],planId:'x',sendIds:['a'],reuseIds:[],sendChars:17,groupCount:1,force:false,combine:false})
  const ai={ctx:{desktopAI:true},catalog:{desktop:true,models:[{id:settings.model,label:'Astra',efforts:['ultra']}]},settings,task,hasDocs:true,locked:true,settingsError:'无法记住偏好'}
  const html=render(h(Recognition,{doc,w,ai}))
  assert.match(html,/深度识别.*1 个任务聊天.*3 个阶段.*理解.*提取.*核验/s)
  assert.doesNotMatch(html,/深度识别（未启用）/)
  assert.match(html,/手动模式.*留在创作台.*一个新聊天.*手动选择模型和推理强度.*发送一次.*核对.*放行材料/s)
  assert.doesNotMatch(html,/调度聊天|调度草稿/)
  assert.match(html,/识别模式.*快速识别.*深度识别.*并行识别/s)
  assert.doesNotMatch(html,/多 AI 分工|并行方式/)
  assert.match(html,/无法记住偏好/)
  assert.doesNotMatch(html,/<select [^>]*disabled=/)
})
test('desktop plans reject stale mode and model echoes',()=>{
  const settings={model:'gpt-6.2-astra',effort:'high',instruction:''}
  const o={desktop:true,mode:'quick',settings,docIds:['a'],force:false,combine:false}
  const p={...o,stages:['extract'],planId:'p',sendIds:['a'],reuseIds:[],sendChars:1,groupCount:1}
  assert.ok(confirmedPlan([doc],o,p))
  for(const patch of [{mode:'deep'},{stages:['audit']},{settings:null},{settings:{...settings,effort:'low'}}])
    assert.throws(()=>confirmedPlan([doc],o,{...p,...patch}))
})

const teamSettings={model:'gpt-6.2-astra',effort:'high',instruction:''}
const teamOptions={desktop:true,mode:'team',settings:teamSettings,docIds:['a'],force:false,combine:false}
const teamRoles=['mechanics','cards','other','audit']
const teamPlan={...teamOptions,stages:teamRoles,planId:'p',sendIds:['a'],reuseIds:[],sendChars:17,groupCount:1}
const teamJob={...teamPlan,jobId:'parent',designDigest:batch.designDigest,transport:'chat',status:'running',paused:false,recoverable:false,
  tasks:teamRoles.map(role=>({role,jobId:'child-'+role,status:role==='audit'?'pending':'running'}))}
const teamUI=task=>render(h(Recognition,{doc,w,ai:{ctx:{desktopAI:true,state:{root:'P',project:{modId:'M'}}},
  mode:'team',catalog:{desktop:true,models:[{id:teamSettings.model,label:'Astra',efforts:['high']}]},settings:teamSettings,task,locked:true}}))

const cliCtx={desktopAI:true,cliRecognition:true,state:{root:'P',project:{modId:'M'}}}
const cliOptions=recognitionOptions(cliCtx,'team',teamSettings,['a'],batch.designDigest)
const cliPlan={...cliOptions,cli:true,stages:teamRoles,settings:{model:teamSettings.model,effort:'high',instructionHash:''},
  sendIds:['a'],reuseIds:[],sendChars:17,groupCount:1,planId:'cli-plan'}
const cliJob={...cliPlan,jobId:'cli-job',status:'running',paused:false,recoverable:false,progress:{label:'统一复核',completedSteps:3}}
const cliUI=task=>render(h(Recognition,{doc,w,ai:{ctx:cliCtx,mode:task.mode||task.options?.mode,
  catalog:{desktop:true,...cliRecognitionCatalog([{id:teamSettings.model,efforts:['high']}])},settings:teamSettings,task}}))

test('dual-channel desktop limits new chats to manual release, without changing legacy desktop plans',async()=>{
  for(const [mode,stages] of [['quick',['extract']],['deep',['understand','extract','audit']],['team',teamRoles]]){
    const options=recognitionOptions(cliCtx,mode,teamSettings,['a'],batch.designDigest,false,false,'chat')
    assert.deepEqual(options,{modId:'M',docIds:['a'],designDigest:batch.designDigest,settings:teamSettings,mode,
      transport:'chat',desktop:true,replaceBusy:true,textReceipt:true,force:false,combine:false})
    const plan={...teamPlan,...options,stages,panelOnly:true,automaticAvailable:false}
    for(const patch of [{panelOnly:false},{automaticAvailable:true},{transport:'cli'}])
      assert.throws(()=>confirmedPlan([doc],options,{...plan,...patch},true,true))
    const task=confirmedPlan([doc],options,plan,true,true)
    assert.equal(task.automatic,false)
    const view=task=>render(h(Recognition,{doc,w,ai:{ctx:cliCtx,transport:'chat',task,usage:{loading:true}}}))
    const html=view(task)
    assert.match(html,/data-transport="chat" aria-pressed="true"/)
    assert.match(html,/手动模式.*手动选择模型.*放行材料|手动模式.*手动选择模型.*放行标题/s)
    assert.match(html,mode==='team'?/4 个任务聊天/:/1 个任务聊天/)
    assert.doesNotMatch(html,/自动调度|CLI 额度|dd-cli-usage/)
    assert.equal(html.includes('TXT'),mode==='deep')
    const job={...plan,jobId:'manual',status:'running',receipt:{status:'error',message:'TXT',files:[{docId:'a',path:'private-path'}]}}
    assert.doesNotMatch(view(job),/TXT|private-path/)
    assert.equal((await readRecognition(async()=>job,job.jobId,job)).status,'running')
    for(const patch of [{desktop:false},{transport:'cli'},{automatic:true},{panelOnly:false}])
      assert.equal((await readRecognition(async()=>({...job,...patch}),job.jobId,job)).status,'unconfirmed')
  }
  assert.doesNotMatch(teamUI(teamJob),/dd-recognition-transport|dd-cli-usage/)
})

test('CLI usage stays local to CLI and only a confirmed exhausted budget blocks sends, not cache or channel selection',async()=>{
  const used={available:true,exhausted:true,windows:[{minutes:300,usedPercent:100,resetsAt:Date.UTC(2026,11,15,8)/1000}]}
  const calls=[]
  const usage=await readCliUsage({api:async(...args)=>{calls.push(args);return {ok:true,usage:used}}})
  assert.deepEqual(calls,[['recognition-usage',{}]])
  assert.deepEqual(usage,used)
  const catalog={desktop:true,...cliRecognitionCatalog([{id:teamSettings.model,efforts:['high']}])}
  const view=(task,quota=usage)=>render(h(Recognition,{doc,w,ai:{ctx:cliCtx,transport:'cli',usage:quota,
    task,catalog,hasDocs:true,settings:teamSettings}}))
  const initial=view()
  assert.match(initial,/CLI 已达上限 12\/15 16:00 重置/)
  assert.match(initial,/上海时间.*刷新 CLI 额度.*核对缓存/s)
  assert.doesNotMatch(initial,/disabled="">核对缓存/)
  const sending=confirmedPlan([doc],cliOptions,cliPlan)
  assert.match(view(sending),/disabled="">确认发送/)
  assert.match(view(sending,{loading:true}),/disabled="">确认发送/)
  const cached=confirmedPlan([doc],cliOptions,{...cliPlan,reuseIds:['a'],sendIds:[],sendChars:0,groupCount:0})
  assert.match(view(cached),/查看已有结果/)
  assert.doesNotMatch(view(cached),/确认发送|disabled="">查看已有结果/)
  const stopped={...cliJob,status:'error',resumable:true}
  assert.match(view(stopped),/disabled="">从断点继续/)
  assert.doesNotMatch(view(stopped),/disabled="">聊天识别/)
  for(const job of [cliJob,{...cliJob,paused:true},{...stopped,transition:'resume'}])
    assert.match(view(job),/disabled="">聊天识别/)
  assert.match(view({...cliJob,paused:true}),/disabled="">继续识别/)
  assert.doesNotMatch(view(cliJob),/disabled="">暂停|disabled="">取消/)
  const remaining=view(sending,{available:true,exhausted:false,windows:[{minutes:300,usedPercent:35},{minutes:10080,usedPercent:23}]})
  assert.match(remaining,/CLI 剩余 5小时 65% · 周 77%/)
  assert.match(view(sending,{...usage,windows:[{minutes:300,usedPercent:105,resetsAt:used.windows[0].resetsAt}]}),/已达上限.*重置/s)
  assert.doesNotMatch(remaining,/disabled="">确认发送/)
  for(const api of [()=>{throw Error('private error')},()=>new Promise(()=>{}),
    ()=>({ok:false,usage:used}),()=>({ok:true,usage:{...used,available:false}})]){
    const html=view(sending,await readCliUsage({api},5))
    assert.match(html,/CLI 额度暂不可用/)
    assert.doesNotMatch(html,/已达上限|private error|disabled="">确认发送/)
  }
})

test('CLI uses all visible models and valid efforts independently of the desktop chat and receipt catalogs',()=>{
  const settings={model:'gpt-5.4',effort:'high',instruction:' 本次要求 '}
  const rows=[null,{id:'invalid id',efforts:['low']},{id:'gpt-invalid',efforts:['persistent']},
    {id:settings.model,label:'GPT-5.4 (CLI)',efforts:['high','persistent','high','ultra']},
    {id:teamSettings.model,efforts:['medium','high']}]
  const catalog=cliRecognitionCatalog(rows)
  assert.deepEqual(catalog.models,[{id:settings.model,label:'GPT-5.4 (CLI)',efforts:['high','ultra']},
    {id:teamSettings.model,label:'GPT-6.2 Astra',efforts:['medium','high']}])
  assert.equal(catalogIssue(catalog,settings),'')
  assert.deepEqual(availableModels(rows,true),[])
  const options=recognitionOptions(cliCtx,'team',settings,['a'],batch.designDigest)
  assert.deepEqual(options.settings,{...settings,instruction:'本次要求'})
  assert.throws(()=>recognitionOptions({...cliCtx,cliRecognition:false},'team',settings,['a'],batch.designDigest))
  const task=confirmedPlan([doc],options,{...cliPlan,settings:{model:settings.model,effort:'high',instructionHash:'known'}})
  assert.match(render(h(TaskPanel,{ai:{task,catalog}})),/GPT-5.4 \(CLI\) · High/)
  for(const rows of [null,[],{}]){
    const manual=cliRecognitionCatalog(rows)
    assert.match(manual.notice,/手动选择/)
    assert.equal(catalogIssue(manual,settings),'')
    assert.equal(modelChoices(manual,settings).models[0].disabled,false)
    assert.deepEqual(cliRecognitionCatalog(rows,catalog.models).models,catalog.models)
  }
})

test('an unavailable saved CLI model stays selected and does not prevent reuse of cached pages',()=>{
  const catalog={desktop:true,...cliRecognitionCatalog([{id:'gpt-5.4',efforts:['high']}]),refresh(){}}
  const ai={ctx:cliCtx,catalog,settings:teamSettings,hasDocs:true}
  const html=render(h(Recognition,{doc,w,ai}))
  assert.match(html,/value="gpt-6\.2-astra" disabled="" selected=""[^>]*>GPT-6\.2 Astra（不可用）/)
  assert.match(html,/刷新模型/)
  assert.match(html,/核对缓存/)
  assert.doesNotMatch(html,/<button[^>]*disabled=""[^>]*>核对缓存/)
  const send=confirmedPlan([doc],cliOptions,cliPlan)
  assert.match(render(h(TaskPanel,{ai:{...ai,task:send}})),/不可用.*disabled="">确认发送/s)
  const cache=confirmedPlan([doc],cliOptions,{...cliPlan,sendIds:[],reuseIds:['a'],sendChars:0,groupCount:0})
  const cached=render(h(TaskPanel,{ai:{...ai,task:cache}}))
  assert.match(cached,/查看已有结果/)
  assert.doesNotMatch(cached,/不可用|disabled="">查看已有结果/)
})

test('unsupported CLI settings preserve the failed scope for explicit reconfirmation after a manual change',()=>{
  const catalog={desktop:true,...cliRecognitionCatalog([{id:teamSettings.model,efforts:['high','medium']},{id:'gpt-5.4',efforts:['medium']}]),refresh(){}}
  for(const reason of ['modelNotFound','unsupportedEffort']){
    const task={...cliJob,status:'error',docIds:['a','b'],batchId:'partial',completedIds:['b'],failedIds:['a'],failures:[{docId:'a',reason}]}
    const view=settings=>render(h(Recognition,{doc,w,ai:{task,ctx:cliCtx,catalog,settings,canRetry:id=>id==='a'}}))
    const initial=view(teamSettings)
    assert.match(initial,reason==='modelNotFound'?/请在下方切换模型/:/请调整下方推理强度/)
    assert.match(initial,/disabled="">重新核对 1 份/)
    assert.match(initial,/查看成功结果/)
    assert.doesNotMatch(initial,/从断点继续|确认发送|<select [^>]*disabled=/)
    const updated=view({...teamSettings,effort:'medium',model:reason==='modelNotFound'?'gpt-5.4':teamSettings.model})
    assert.match(updated,/重新核对 1 份/)
    assert.doesNotMatch(updated,/disabled="">重新核对 1 份|确认发送/)
  }
})

test('only the CLI-enabled desktop requests a chat-free plan for all three modes',()=>{
  for(const [mode,stages,label] of [['quick',['extract'],'快速识别'],['deep',['understand','extract','audit'],'深度识别'],['team',teamRoles,'多 AI 分工']]){
    const options=recognitionOptions(cliCtx,mode,teamSettings,['a'],batch.designDigest,false,true)
    assert.deepEqual(options,{modId:'M',mode,transport:'cli',docIds:['a'],designDigest:batch.designDigest,settings:teamSettings,
      force:false,combine:false})
    const plan=confirmedPlan([doc],options,{...cliPlan,mode,stages,automaticAvailable:true},true)
    assert.equal(plan.automatic,false)
    const html=cliUI(plan)
    assert.ok(html.includes(label+' · GPT-6.2 Astra · High'))
    assert.match(html,/已选 1 份.*火焰.*后台 CLI.*确认发送.*取消/s)
    assert.doesNotMatch(html.replace('>聊天识别</button>',''),/TXT|聊天|调度|放行|合并短稿|星火|不发送的标题/)
  }
  for(const patch of [{desktopAI:false},{cliRecognition:undefined},{cliRecognition:'true'}]){
    const options=recognitionOptions({...cliCtx,...patch},'deep',teamSettings,['a'],batch.designDigest)
    assert.equal(options.transport,'chat')
    assert.equal(options.replaceBusy,true)
    assert.equal(options.textReceipt,true)
  }
  const old=cliUI(teamJob)
  assert.match(old,/停止等待.*核对放行/s)
})

test('CLI rejects stale plans and presents all cache hits without asking for a model call',()=>{
  for(const patch of [{cli:false},{transport:'chat'},{mode:'quick'},{stages:[]},{settings:null},
    {settings:{...cliPlan.settings,effort:'low'}},{settings:{...cliPlan.settings,instructionHash:'stale'}}])
    assert.throws(()=>confirmedPlan([doc],cliOptions,{...cliPlan,...patch}))
  const cached=cliUI(confirmedPlan([doc],cliOptions,{...cliPlan,reuseIds:['a'],sendIds:[],sendChars:0,groupCount:0}))
  assert.match(cached,/复用 1 份.*不调用模型.*查看已有结果/s)
  assert.doesNotMatch(cached.replace('>聊天识别</button>',''),/确认发送|聊天|调度|放行|消耗账户额度/)
})

test('CLI reports actual steps, pause and recovery without any desktop handoff',async()=>{
  const paused={...cliJob,paused:true},recovered={...cliJob,recoverable:true}
  const failed={...cliJob,status:'error',resumable:true,progress:{...cliJob.progress,draftCount:2}}
  assert.match(cliUI(cliJob),/统一复核.*已完成 3 步.*暂停.*取消/s)
  assert.match(cliUI(paused),/已暂停.*继续识别.*取消/s)
  assert.match(cliUI(recovered),/待接续.*从断点继续.*取消/s)
  assert.match(cliUI(failed),/识别中断 · 统一复核.*已保留 3 步.*已提取 2 项.*从断点继续.*重新选择/s)
  const ready={...cliJob,status:'ready',batchId:batch.id}
  assert.match(cliUI(ready),/识别完成.*查看复核结果/s)
  for(const job of [cliJob,paused,recovered,failed,ready])assert.doesNotMatch(cliUI(job).replace('>聊天识别</button>',''),/TXT|下载|本地路径|聊天|放行|调度|停止等待|打开桌面|重试此篇/)
  const calls=[]
  for(const job of [cliJob,paused,recovered,failed]){
    const next=job===cliJob?paused:cliJob
    assert.equal(await changeRecognitionPause(async(...args)=>{calls.push(args);return next},job),next)
  }
  const args={jobId:cliJob.jobId,planId:cliJob.planId,confirm:true}
  assert.deepEqual(calls,[['review-ai-pause',args],...Array(3).fill(['review-ai-resume',args])])
  await assert.rejects(changeRecognitionPause(async()=>cliJob,{...failed,resumable:false}))
  for(const patch of [{transport:'chat'},{cli:false},{stages:[]},{settings:{...cliPlan.settings,instructionHash:'old'}}]){
    const wrong={...cliJob,...patch}
    await assert.rejects(changeRecognitionPause(async()=>wrong,failed))
    assert.equal((await readRecognition(async()=>wrong,cliJob.jobId,cliJob)).status,'unconfirmed')
  }
})


test('interrupted CLI marks only the unfinished, unchanged manuscript as resumable in both document panes',()=>{
  const task={...cliJob,status:'error',resumable:true,sendIds:['a','b'],completedIds:['b'],
    confirmedInputs:new Map(w.docs.map(d=>[d.id,d]))}
  const rows=selectionRows(w,new Map([['a','failed'],['b','failed']]))
  assert.deepEqual(rows.map(r=>liveStatus(r,task)),['resumable','ready'])
  assert.equal(liveStatus({...rows[0],doc:{...doc,title:'已改'}},task),'changed')
  const session={recognitionInputs:task.confirmedInputs,recognitionStates:[{docId:'a',status:'failed'}]}
  const html=render(h(Recognition,{doc,w,session,ai:{ctx:cliCtx,task}}))
  assert.match(html,/本篇识别已中断，可从断点继续/)
  assert.doesNotMatch(html,/本篇识别失败|重试此篇/)
})

test('team confirmation states the scope of each independent chat, extra audit inputs and final delivery',()=>{
  const html=teamUI(confirmedPlan([doc],teamOptions,teamPlan))
  assert.match(html,/<option value="team" selected="">多 AI 分工/)
  assert.match(html,/4 个任务聊天.*三组.*复核.*各开一个新聊天.*逐组完成/s)
  assert.doesNotMatch(html,/调度/)
  assert.match(html,/机制与状态.*卡牌与遗物.*事件与其他.*统一复核/s)
  assert.match(html,/全文.*要求.*三组结果.*核对.*放行.*每篇.*TXT.*复核聊天.*链接/s)
  assert.doesNotMatch(html,/未启用|星火|不发送的标题|1 个任务聊天|打开桌面新聊天/)
  const cached=teamUI(confirmedPlan([doc],teamOptions,{...teamPlan,sendIds:[],reuseIds:['a'],sendChars:0,groupCount:0}))
  assert.match(cached,/查看已有结果/)
  assert.doesNotMatch(cached,/4 个任务聊天|确认发送|放行/)
  for(const patch of [{stages:['extract']},{stages:teamRoles.toReversed()},{mode:'deep'},{desktop:false}])
    assert.throws(()=>confirmedPlan([doc],teamOptions,{...teamPlan,...patch}))
})

test('team navigation shows one live handoff, advances to audit, and never falls back to the parent job',()=>{
  const html=teamUI(teamJob)
  assert.match(html,/暂停.*停止等待/s)
  assert.equal(html.match(/正在核对桌面任务/g)?.length,1)
  assert.match(html,/dd-team-current" data-role="mechanics"/)
  const audit=teamUI({...teamJob,tasks:teamJob.tasks.map(t=>({...t,status:t.role==='audit'?'running':'complete'}))})
  assert.equal(audit.match(/已交回/g)?.length,3)
  assert.match(audit,/dd-team-current" data-role="audit"/)
  assert.doesNotMatch(teamUI({...teamJob,tasks:undefined}),/正在核对桌面任务/)
  for(const tasks of [[{...teamJob.tasks[0],jobId:'parent'}],[teamJob.tasks[0],teamJob.tasks[0]],[{...teamJob.tasks[0],role:'quick'}]])
    assert.doesNotMatch(teamUI({...teamJob,tasks}),/正在核对桌面任务/)
})

const automaticPlan=confirmedPlan([doc],{...teamOptions,designDigest:batch.designDigest},
  {...teamPlan,automaticAvailable:true},true)
const automaticJob={...teamJob,automatic:true,dispatchPrompt:'private dispatch text'}

test('the document badge, outline and controls follow the handoff phase, not the background running flag',()=>{
  const states=[
    ['waiting','待绑定','等待聊天绑定'],
    ['bound','待请求','等待材料请求'],
    ['requested','待放行','等待放行材料'],
    ['released','待交回','等待识别结果'],
    ['complete','生成中','正在生成结果']
  ]
  for(const automatic of [false,true])for(const mode of ['quick','deep','team'])for(const [phase,badge,label] of states){
    const job={...teamJob,mode,automatic,phase}
    const html=teamUI(job)
    assert.equal(recognitionProgress(job).badge,badge)
    assert.ok(html.includes('role="status">'+label+'</span>'))
    assert.doesNotMatch(html,/处理中|正在识别|识别中|未发送|未放行/)
    assert.match(html,/停止等待/)
    if(phase==='complete')assert.doesNotMatch(html,/正在核对桌面任务|核对放行|等待分组进度更新/)
    if(phase==='waiting'&&automatic)assert.match(html,/切换.*只读.*拒绝.*打开聊天.*识别/s)
    else assert.doesNotMatch(html,/打开聊天.*识别/s)
  }
  assert.equal(recognitionProgress(teamJob),null)
  assert.match(teamUI(teamJob),/识别中…/)
  assert.equal(recognitionProgress({...teamJob,status:'ready',phase:'waiting'}),null)
})

test('stale dispatcher notices disappear once a chat responds, including when a team has released only some materials',()=>{
  const notice='未确认桌面是否发送了调度请求。'
  const view=job=>render(h(Recognition,{doc,w,ai:{ctx:{desktopAI:true},task:{...automaticJob,mode:'deep',tasks:[],...job},dispatchNotice:notice}}))
  assert.ok(view({phase:'waiting'}).includes(notice))
  for(const phase of ['bound','requested','released','complete'])assert.ok(!view({phase}).includes(notice))
  const mixed=view({mode:'team',phase:'waiting',tasks:teamJob.tasks.map((t,i)=>({...t,phase:i?'waiting':'released'}))})
  assert.match(mixed,/材料已放行/)
  assert.ok(!mixed.includes(notice))
  assert.doesNotMatch(mixed,/未发送|未放行|打开聊天.*识别/)
  const paused=view({phase:'waiting',paused:true,message:'未收到任务聊天的材料请求，已暂停等待。请检查聊天是否已启动。'})
  assert.match(paused,/继续识别.*停止等待.*已暂停等待/s)
  assert.doesNotMatch(paused,/等待聊天绑定|已暂停后续派发|识别中|正在识别/)
  assert.ok(!paused.includes(notice))
})

test('automatic dispatch is experimental, default off, and requires explicit opt-in on a bound plan',()=>{
  const initial=confirmedPlan([doc],teamOptions,{...teamPlan,automaticAvailable:true})
  assert.equal(initial.automatic,false)
  assert.match(teamUI(initial),/实验/)
  assert.doesNotMatch(teamUI(initial),/checked=""/)
  const html=teamUI(automaticPlan)
  assert.match(html,/checked="".*自动调度并放行材料/s)
  assert.match(html,/仅本次.*新聊天.*调度和任务聊天回报.*识别区.*模型.*强度.*标题.*全文.*识别要求.*三组结果.*TXT/s)
  assert.doesNotMatch(html,/逐组调度|放行材料后|星火|private dispatch text/)
  const manual=teamUI({...automaticPlan,automatic:false})
  assert.match(manual,/各开一个新聊天.*分别核对.*放行/s)
  assert.doesNotMatch(manual,/checked=""|自动放行待发稿|调度聊天|逐组调度/)
  for(const automaticAvailable of [undefined,false,'true']){
    const fallback=teamUI(confirmedPlan([doc],teamOptions,{...teamPlan,automaticAvailable}))
    assert.doesNotMatch(fallback,/自动调度并放行材料/)
    assert.match(fallback,/各开一个新聊天/)
  }
  const cached=teamUI(confirmedPlan([doc],teamOptions,
    {...teamPlan,automaticAvailable:true,sendIds:[],reuseIds:['a'],sendChars:0,groupCount:0}))
  assert.doesNotMatch(cached,/调度|放行|确认发送/)
  assert.match(cached,/查看已有结果/)
})

test('manual opt-out survives a fully cached replan but ends with the confirmation',()=>{
  const replan=(force,choice)=>confirmedPlan([doc],{...teamOptions,force},{
    ...teamPlan,force,automaticAvailable:true,
    ...(force?{}:{sendIds:[],reuseIds:['a'],sendChars:0,groupCount:0})
  },choice)
  const cached=replan(false)
  assert.equal(cached.automatic,false)
  const forced=replan(true,cached.automaticChoice)
  assert.equal(forced.automatic,false)
  assert.equal(replan(true,true).automatic,true)
  const manual={...forced,automatic:false,automaticChoice:false}
  const reused=replan(false,manual.automaticChoice)
  assert.doesNotMatch(teamUI(reused),/自动调度并放行材料|确认发送/)
  const again=replan(true,reused.automaticChoice)
  assert.equal(again.automaticAvailable,true)
  assert.equal(again.automatic,false)
  assert.match(teamUI(again),/各开一个新聊天/)
  assert.equal(replan(true).automatic,false)
})

test('automatic progress is read-only for all modes, with no legacy handoff or prompt',()=>{
  const phases=['bound','requested','released','waiting']
  const tasks=teamJob.tasks.map((t,i)=>({...t,phase:phases[i]}))
  const html=teamUI({...automaticJob,tasks})
  assert.match(html,/暂停.*停止等待.*已绑定聊天.*已请求材料.*材料已放行.*等待三组交回/s)
  assert.doesNotMatch(html,/dd-team-current|核对放行|正在核对桌面任务|private dispatch text/)
  for(const mode of ['quick','deep']){
    const running={...automaticJob,mode,tasks:[{role:mode,status:'running',phase:'released'}]}
    assert.match(teamUI(running),/材料已放行/)
    assert.match(teamUI({...running,recoverable:true}),/确认接续/)
    for(const paused of [true,false])assert.doesNotMatch(teamUI({...running,paused}),
      /正在核对桌面任务|打开桌面新聊天|private dispatch text|分组进度/)
  }
})

test('a verified automatic start sends one new-chat message and exposes only a fixed receipt',async t=>{
  let reply={}
  const send=t.mock.method(app,'sendMessage',async()=>{if(reply instanceof Error)throw reply;return reply})
  assert.equal(await dispatchRecognition(automaticPlan,automaticJob),'已请求调度。')
  assert.equal(send.mock.callCount(),1)
  assert.deepEqual(send.mock.calls[0].arguments,[{role:'user',content:[{type:'text',text:automaticJob.dispatchPrompt}],
    _meta:{'openai/message':{target:'new',send:true}}}])
  for(const [result,pattern] of [[{isError:true},/拒绝/],[{draft:true},/草稿/],
    [{sent:false},/未确认/],[undefined,/未确认/],[new Error(automaticJob.dispatchPrompt),/未确认/]]){
    reply=result
    const calls=send.mock.callCount()
    const notice=await dispatchRecognition(automaticPlan,automaticJob)
    assert.equal(send.mock.callCount(),calls+1)
    assert.match(notice,pattern)
    assert.doesNotMatch(notice,/private dispatch text/)
    const html=render(h(TaskPanel,{ai:{task:automaticJob,ctx:{desktopAI:true},dispatchNotice:notice}}))
    assert.ok(html.includes(notice))
    assert.doesNotMatch(html,/正在核对桌面任务|private dispatch text/)
  }
})

test('a stale start, lost acknowledgement, progress read or resume cannot send a dispatch prompt',async t=>{
  const send=t.mock.method(app,'sendMessage',async()=>({}))
  for(const patch of [{automatic:false},{automaticAvailable:false},{sendIds:[]}]){
    assert.equal(await dispatchRecognition({...automaticPlan,...patch},automaticJob),missedDispatch)
  }
  for(const patch of [{jobId:''},{automatic:false},{status:'ready'},{paused:true},{recoverable:true},
    {planId:'stale'},{mode:'quick'},{docIds:['b']},{designDigest:'old'},{sendIds:[]},{reuseIds:['b']},
    {settings:null},{settings:{...teamSettings,effort:'low'}},{settings:{...teamSettings,instructionHash:'changed'}},
    {stages:teamRoles.toReversed()},{transport:'other'},{desktop:false},{dispatchPrompt:' '},{dispatchPrompt:{}}]){
    assert.equal(await dispatchRecognition(automaticPlan,{...automaticJob,...patch}),missedDispatch)
  }
  const api=async()=>automaticJob
  assert.equal((await readRecognition(api,undefined,automaticJob)).status,'running')
  assert.equal((await changeRecognitionPause(api,{...automaticJob,paused:true})).status,'running')
  assert.equal((await readRecognition(async()=>teamJob,undefined,automaticJob)).status,'unconfirmed')
  assert.equal(send.mock.callCount(),0)
})

test('an offline poll preserves the dispatch warning and can stop known automatic or phase-aware jobs',async()=>{
  const attempt={planId:'p',docIds:['a'],designDigest:batch.designDigest,automatic:true,mode:'team'}
  const offline=await readRecognition(async()=>{throw Error('中断')},'parent',attempt)
  const view=task=>render(h(TaskPanel,{ai:{task,dispatchNotice:'调度被拒绝'}}))
  assert.match(view(offline),/中断.*调度被拒绝.*核对进度.*停止等待/s)
  assert.doesNotMatch(view({...offline,jobId:undefined}),/停止等待/)
  assert.doesNotMatch(view({...offline,attempt:{...attempt,automatic:false}}),/停止等待/)
  assert.match(view({...offline,attempt:{...attempt,automatic:false,phase:'bound'}}),/停止等待/)
  assert.doesNotMatch(view({...offline,attempt:{...attempt,automatic:false,phase:'bound',planId:undefined}}),/停止等待/)
  assert.doesNotMatch(view({...offline,status:'unconfirmed'}),/停止等待/)
})

test('paused and recoverable jobs hide handoffs and allow explicit resumption or cancellation',()=>{
  assert.match(teamUI({...teamJob,recoverable:true,settings:{...teamSettings,instructionHash:'known'}}),/沿用原任务的识别要求/)
  for(const mode of ['quick','deep','team'])for(const recoverable of [true,false]){
    const html=teamUI({...teamJob,mode,paused:!recoverable,recoverable})
    assert.match(html,recoverable?/确认接续/:/继续识别/)
    assert.match(html,/停止等待.*原.*聊天.*30 分钟/s)
    assert.doesNotMatch(html,/识别中…|正在识别本篇|正在核对桌面任务|打开桌面新聊天|确认发送/)
  }
})

test('pause and recovery bind the parent job, never launch another task or retry a failed command',async()=>{
  const calls=[]
  let result
  const api=async(...args)=>{calls.push(args);return result}
  const args={jobId:'parent',planId:'p',confirm:true}
  result={...teamJob,paused:true}
  assert.equal(await changeRecognitionPause(api,teamJob),result)
  const paused=result
  result=teamJob
  assert.equal(await changeRecognitionPause(api,paused),teamJob)
  assert.equal(await changeRecognitionPause(api,{...teamJob,recoverable:true}),teamJob)
  assert.deepEqual(calls,[['review-ai-pause',args],['review-ai-resume',args],['review-ai-resume',args]])
  for(const patch of [{jobId:'child-cards'},{planId:'old'},{docIds:['b']},{mode:'deep'},{designDigest:'old'},{recoverable:true},{paused:true}]){
    result={...teamJob,...patch}
    calls.length=0
    await assert.rejects(changeRecognitionPause(api,paused))
    assert.deepEqual(calls,[['review-ai-resume',args]])
  }
  result={...teamJob,mode:'deep'}
  const stale=await readRecognition(api,teamJob.jobId,teamJob)
  assert.equal(stale.status,'unconfirmed')
  for(const transition of ['pause','resume']){
    const html=teamUI({...teamJob,transition})
    assert.match(html,/停止等待/)
    assert.doesNotMatch(html,/正在核对桌面任务|打开桌面新聊天/)
  }
})

test('识别并行开关独立于模式和推理，单篇禁用文档选项，计划回执必须精确匹配',()=>{
  const settings={model:'gpt-6.2-astra',effort:'ultra',instruction:'只看卡牌'}
  const catalog={desktop:true,models:[{id:settings.model,label:'Astra',efforts:['ultra']}]}
  const view=(docCount,parallel,task)=>render(h(Recognition,{doc,w,ai:{ctx:cliCtx,catalog,settings,
    docCount,parallel,mode:'quick',task,hasDocs:true,onParallel:()=>{}}}))
  assert.doesNotMatch(view(1,'off'),/并行方式|>按类别<|>按文档<|多 AI 分工/)
  const one=view(1,'category')
  assert.match(one,/并行识别.*并行方式.*按类别.*value="document" disabled="">按文档.*两篇/s)
  assert.match(one,/value="quick" selected/)
  assert.match(one,/value="ultra" selected/)
  const opts=recognitionOptions(cliCtx,'quick',settings,['a','b'],'digest',false,false,'cli','document')
  assert.equal(opts.parallel,'document')
  const plan={...opts,settings:{...settings,instructionHash:'abc'},cli:true,planId:'p',sendIds:['a'],reuseIds:['b'],sendChars:16,
    groupCount:1,requestCount:1,concurrency:1,stages:['extract']}
  const confirm=x=>confirmedPlan(w.docs.slice(0,2),opts,{...plan,...x})
  const markup=view(2,'document',confirm({}))
  assert.match(markup,/按文档.*仅剩 1 篇.*预计 1 次模型请求.*并发上限 1/s)
  assert.match(markup,/只看卡牌.*玉环/s)
  assert.doesNotMatch(markup,/未勾选的文字/)
  for(const patch of [{parallel:'off'},{requestCount:3},{concurrency:2},{stages:['audit']}]){
    assert.throws(()=>confirm(patch))
  }
})

test('按文档失败重试优先重做完整计划，只能对选定的失败篇请求模型',async()=>{
  const {retryRecognitionPlan}=await import('../src/shell/recognition.mjs')
  const scope=w.docs.slice(0,2)
  const drafts=[]
  const propose=async(docs,parallel)=>{
    drafts.push([docs.map(d=>d.id),parallel])
    return {sendIds:['b'],reuseIds:['a']}
  }
  const plan=await retryRecognitionPlan(scope,['b'],'document',propose)
  assert.deepEqual(drafts,[[['a','b'],'document']])
  assert.deepEqual(plan.sendIds,['b'])
  const changed=await retryRecognitionPlan(scope,['b'],'document',async(docs,parallel)=>{
    drafts.push([docs.map(d=>d.id),parallel])
    return {sendIds:docs.map(d=>d.id)}
  })
  assert.deepEqual(drafts.slice(-2),[[['a','b'],'document'],[['b'],'off']])
  assert.deepEqual(changed.sendIds,['b'])
})

test('DSH 预览显示实际供应方、模型和推理强度，缺少标识说明不可复用',()=>{
  const ctx={dshRecognition:true,state:{root:'P',project:{modId:'M'}}}
  const settings={model:'dsh-native',effort:'medium',instruction:''}
  const options=recognitionOptions(ctx,'quick',settings,['a'],'digest',false,false,'dsh','off')
  const catalog={native:true,desktop:true,models:[{id:'dsh-native',label:'DSH 默认模型',efforts:['medium']}]}
  function preview(nativeSelection){
    const task=confirmedPlan([doc],options,{...options,settings:{...settings,instructionHash:'',nativeSelection},
      cli:true,planId:'p',sendIds:['a'],reuseIds:[],sendChars:16,groupCount:1,requestCount:1,concurrency:1,stages:['extract']})
    return render(h(TaskPanel,{ai:{ctx,task,catalog,settings}}))
  }
  assert.match(preview({provider:'sample',model:'model-v4',reasoningEffort:'high'}),/sample \/ model-v4 · 推理强度 high/)
  assert.match(preview(null),/无法核对 DSH.*不复用缓存.*重新预览/)
})
