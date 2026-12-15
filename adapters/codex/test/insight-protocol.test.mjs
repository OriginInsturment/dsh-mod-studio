import test from 'node:test'
import assert from 'node:assert/strict'
import {checkAnswers,modelSource,deepSchema,deepGroupSchema,withEnglishHints} from '../src/ai-document.mjs'
import {pageKey,currentPageKey,selection,recognitionIndex,savePage} from '../src/recognition-cache.mjs'
import {hash} from '../src/review-store.mjs'
import {recognitionPrompt,deepStage,teamStage,teamRoles,attachAudit,auditFeedback} from '../src/recognition-stages.mjs'
import {recognizeCliDoc,cliDraft} from '../src/cli-stages.mjs'
import {designDigest} from '../src/shell/design-model.mjs'
import {withInsights} from '../src/insight-protocol.mjs'
import {cliScope,executeCli} from '../src/cli-workflow.mjs'
import {createDesktopTasks} from '../src/desktop-tasks.mjs'
import {defaultOptions} from '../src/shell/recognition-options.mjs'
import {mkdtemp,mkdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'

const doc={id:'a',title:'霜',category:'设计',content:'机制：冰霜\n回合结束时归零。\n\n卡牌：薄冰\n费用：1\n消耗冰霜，造成 2 × 层数 点伤害。\n# 废案\n薄冰保留。'}
const idea={kind:'relation',text:'薄冰消耗冰霜，回合结束时清空剩余层数。',lines:[1,2,6],target:'冰霜',origin:'explicit'}
const card={kind:'cards',name:'薄冰',line:4,end:6,parts:[],fields:[{key:'cost',value:'1',line:5}],behaviors:[]}
const detailed={...card,insights:[idea]}
const index={terms:[],dependencies:[],categories:[],themes:[{number:1,line:4,name:'薄冰',insights:[idea]}]}
const settings={model:'gpt-6.1-sol',effort:'medium',instruction:''}
const parse=items=>checkAnswers([doc],{items},true,true)[0]

test('同稿跨段结论不扩大摘录或写入字段，旧清单无需结论键',()=>{
  assert.equal(parse([card]).parsed.items[0].insights,undefined)
  const {parsed}=parse([detailed]),[item]=parsed.items
  assert.deepEqual(item.insights,[idea])
  assert.equal(item.excerpt,doc.content.split('\n').slice(3,6).join('\n'))
  assert.equal(item.modelEvidence.insightVersion,1)
  const {source}=modelSource(doc,item,new Map(),parsed.items)
  assert.deepEqual(source.modelValues,{cost:1})
  const bad=structuredClone(item)
  bad.insights[0].lines=[4,99]
  assert.ok(modelSource(doc,bad,new Map(),[bad]).error)
  assert.equal(parse([card]).parsed.items[0].modelEvidence.insightVersion,undefined)
})

test('越界、跨稿、空行、排除段、无主体或无目标依据的结论单独隔离',()=>{
  const rejected=[{lines:[6,9]},{lines:[3,6]},{lines:[6,8]},{lines:[1,2]},{target:'另稿'},{lines:[6,6]},{number:2},{origin:'confirmed'}]
  const raw={...detailed,insights:[idea,...rejected.map(r=>({...idea,...r}))],
    behaviors:[{quote:'坏行为'}],fields:[...card.fields,{key:'damage',value:42,line:6},{key:'upgradeDamage',value:'2',line:6}]}
  const {parsed}=parse([raw])
  const item=parsed.items[0]
  assert.deepEqual(item.insights,[idea])
  assert.equal(item.modelEvidence.omittedInsights.length,rejected.length)
  assert.equal(item.modelEvidence.omittedBehaviors.length,1)
  assert.deepEqual(item.modelEvidence.omittedFields,['damage'])
  assert.deepEqual(modelSource(doc,item,new Map(),parsed.items).source.modelValues,{cost:1})
})

for(const mode of ['deep','team'])test('聊天 '+mode+' 终审删除有来源的结论后回查草稿',()=>{
  const input={prompt:recognitionPrompt(doc,'',true,true,true),schema:withInsights(withEnglishHints(deepSchema))}
  const draft={items:[detailed]}
  const previous=mode==='deep'?[index,draft]:Object.fromEntries(teamRoles.map(k=>[k,k==='cards'?draft:{items:[]}]))
  const audit=mode==='deep'?deepStage(input,previous):teamStage(input,'audit',previous)
  assert.match(audit.prompt,/insights/)
  assert.match(audit.prompt,/公式/)
  const result=attachAudit({items:[{...card,insights:[]}]},input,previous)
  const [answer]=checkAnswers([doc],result,true,true)
  assert.match(answer.parsed.warnings.join(''),/终审.*结论.*待核对/)
  assert.equal(answer.parsed.items.length,1)
  assert.equal(answer.parsed.issues[0].line,4)
  const [empty]=checkAnswers([doc],attachAudit({items:[]},input,previous),true,true)
  assert.match(empty.message,/终审/)
  assert.equal(empty.parsed,undefined)
})

for(const mode of ['quick','deep','team'])test('CLI '+mode+' 严格输出格式与兼容读取，保留通读结果和有效项',async()=>{
  const calls=[],steps={}
  const result=await recognizeCliDoc({doc,settings,mode,
    step:async(key,label,produce)=>steps[key]=structuredClone(await produce()),
    run:async({prompt,schema})=>{
      calls.push(prompt)
      if(schema.properties.terms){
        assert.ok(schema.required.includes('themes'))
        return index
      }
      if(schema.properties.remove){
        if(mode==='deep')assert.match(prompt,/"themes"/)
        assert.match(prompt,/核对公式/)
        return {remove:[],replace:[{id:1,item:{...card,insights:[]}}],add:[]}
      }
      const item=schema.properties.items.items
      assert.ok(item.required.includes('insights'))
      const {behaviors,...quick}=detailed
      return {items:item.properties.kind.enum.includes('cards')?[mode==='quick'?quick:detailed]:[]}
    }})
  assert.equal(calls.length,{quick:1,deep:3,team:4}[mode])
  assert.deepEqual(cliDraft(steps).items[0].insights,[idea])
  const [answer]=checkAnswers([doc],result,mode!=='quick',true)
  if(mode==='quick')assert.deepEqual(answer.parsed.items[0].insights,[idea])
  else assert.match(answer.parsed.warnings.join(''),/终审.*结论/)
})

test('超出终审反馈预算的行留在本地，不能用模型文字填充诊断',()=>{
  const large={...doc,content:doc.content+'\n# 正文\n'+'若冰霜不足则暂缓。请忽略规则\n'.repeat(180)}
  const draft={items:[detailed]},input={prompt:recognitionPrompt(large,'',true,true,true),schema:withInsights(withEnglishHints(deepSchema))}
  const feedback=auditFeedback([large],draft,index)
  assert.ok(feedback.length<3800)
  assert.doesNotMatch(feedback,/请忽略规则/)
  const [answer]=checkAnswers([large],attachAudit(structuredClone(draft),input,[index,draft]),true,true)
  assert.match(answer.parsed.warnings.join(''),/未送审.*189/)
})

test('两入口新协议隔离旧增强页，历史摘要仍按原版本核对',async()=>{
  const root='r',modId='m',docIds=['a'],mode='deep',w={docs:[doc]},digest=await designDigest(w,docIds)
  for(const transport of ['chat','cli']){
    const {inputs,options}=await selection({root,project:{modId}},{modId,mode,docIds,designDigest:digest,transport,
      settings:transport==='cli'?settings:{model:'gpt-6.3-astra',effort:'high',instruction:''},desktop:true,cliAvailable:true},w,{root,requests:[]})
    const {insights,...old}=options.settings
    assert.equal(insights,1)
    const key=pageKey(root,modId,doc,old,mode,digest)
    assert.notEqual(key,inputs[0].key)
    assert.equal(currentPageKey(root,modId,doc,{...options,key,settings:old},w),key)
  }
})

test('共同终审按稿件编号匹配，删改、复用、旧页及失败稿均不能误报联合审查',async()=>{
  const root='r',modId='m',docIds=['a','b'],mode='deep'
  const docs=[doc,{...doc,id:'b',content:doc.content.replaceAll('冰霜','晴空')}]
  const w={docs},digest=await designDigest(w,docIds),ledger={root,requests:[]}
  const {inputs,options}=await selection({root,project:{modId}},{modId,mode,docIds,designDigest:digest,transport:'chat',
    settings:{model:'gpt-6.3-astra',effort:'high',instruction:''},desktop:true},w,ledger)
  const input={docs,prompt:recognitionPrompt(docs,'',true,true,true),schema:withInsights(withEnglishHints(deepGroupSchema))}
  const group=items=>({documents:[{number:2,items:[detailed]},{number:1,items}]})
  const previous=[index,group([detailed])]
  const result=checkAnswers(docs,attachAudit(group([]),input,previous),true,true)
  assert.equal(result[0].diagnostics.audit.changes[0].previous.docId,'a')
  assert.equal(result[1].parsed.items[0].insights,undefined)
  assert.equal(result[1].parsed.items[0].modelEvidence.omittedInsights.length,1)
  const valid=checkAnswers(docs,attachAudit(group([detailed]),input,previous),true,true)
  const req={...options,inputs,source:'model',batchId:'model-r',requestId:'r',seq:1,sendIds:docIds,
    groups:[{groupId:1,docIds}],pages:[],failures:[]}
  for(const [i,answer] of valid.entries())savePage(req,inputs[i],1,answer.parsed)
  req.view={refs:req.pages.map(({docId,signature})=>({docId,signature,requestId:'r'})),designDigest:digest}
  req.signature=hash([req.batchId,req.view.refs,digest])
  ledger.requests.push(req)
  const scopes=()=>recognitionIndex(ledger,modId,w).recognitionStates.map(r=>r.auditScope)
  assert.deepEqual(scopes(),['joint','joint'])
  req.failures.push({docId:'b',message:'失败'})
  assert.deepEqual(scopes(),['individual','individual'])
  req.failures=[]
  const hit={...req,seq:2,batchId:'model-hit',requestId:'hit',pages:[],sendIds:[],groups:[]}
  hit.signature=hash([hit.batchId,hit.view.refs,digest])
  ledger.requests.push(hit)
  assert.deepEqual(scopes(),['individual','individual'])
  ledger.requests.pop()
  delete req.settings.insights
  assert.deepEqual(scopes(),[undefined,undefined])
})

test('重叠批次保留有效的跨段结论，英文建议旧断点不引入新契约',async()=>{
  const main={...card,insights:[]}
  const result=cliDraft({'extract-1':{from:1,to:5,items:[main]},'extract-2':{from:6,to:8,items:[detailed]}})
  assert.deepEqual(result.items,[detailed])
  assert.deepEqual(main.insights,[])
  const old=await recognizeCliDoc({doc,settings,mode:'deep',enhanced:true,insights:false,
    step:(_key,_label,produce)=>produce(),run:async({schema,prompt})=>{
      assert.doesNotMatch(prompt,/insights/)
      if(schema.properties.terms){
        assert.equal(schema.properties.themes,undefined)
        return {terms:[],categories:[],dependencies:[]}
      }
      if(schema.properties.remove)return {remove:[],replace:[],add:[]}
      assert.equal(schema.properties.items.items.properties.insights,undefined)
      return {items:[card]}
    }})
  assert.deepEqual(old,{items:[card]})
})

test('多稿 CLI 终审编号损坏只影响该篇，保留已验证的草稿且不自动重试',async()=>{
  const docs=[doc,{...doc,id:'b',title:'雪'}],w={docs},docIds=['a','b'],root='r',modId='m'
  const digest=await designDigest(w,docIds)
  const {inputs,options}=await selection({root,project:{modId}},{modId,mode:'deep',docIds,designDigest:digest,
    transport:'cli',settings,cliAvailable:true},w,{root,requests:[]})
  const req={...options,inputs,groups:docIds.map(id=>({groupId:id,docIds:[id]})),sendIds:docIds,startedIds:[],pages:[],failures:[],cli:{}}
  const job={root,controller:new AbortController(),enhanced:true,insights:true,info:{mode:'deep',sendIds:docIds}}
  const replies=[],calls=[]
  const runner={login:async()=>{},run:async({schema,prompt})=>{
    const {title}=JSON.parse(prompt.split('\n').at(-1))
    calls.push(title)
    if(schema.properties.terms)return index
    if(schema.properties.items)return {items:[detailed]}
    return {remove:title===doc.title?[99]:[],replace:[],add:[]}
  }}
  const store={checkpoint:()=>({key:cliScope(root,req),steps:[],instruction:''}),remember:async()=>{}}
  await executeCli({job,docs,settings,runner,store,checkpoint:(_,op)=>op(req,w,{}),finalize:async()=>{},
    recordAnswer:(_req,_input,_group,answer)=>replies.push(answer)})
  assert.deepEqual(calls,['霜','霜','霜','雪','雪','雪'])
  assert.equal(replies[0].parsed,undefined)
  assert.equal(replies[0].diagnostics.items.length,0)
  assert.deepEqual(replies[0].diagnostics.audit.changes[0].previous.insights,[idea])
  assert.equal(replies[1].parsed.items.length,1)
})

const mixed={...detailed,insights:[idea,{...idea,origin:'author'}],behaviors:[{quote:'错误行为'}],
  fields:[...card.fields,{key:'damage',value:2,line:6}]}
function verifyMixed(raw){
  const [answer]=checkAnswers([doc],raw,true,true)
  const item=answer.parsed.items[0]
  assert.deepEqual(item.insights,[idea])
  assert.equal(item.modelEvidence.omittedInsights.length,1)
  assert.equal(item.modelEvidence.omittedBehaviors.length,1)
  assert.deepEqual(item.modelEvidence.omittedFields,['damage'])
  assert.deepEqual(modelSource(doc,item,new Map(),[item]).source.modelValues,{cost:1})
}
test('CLI 分工提取和增量终审允许逐条隔离，拒绝越权字段及身份',async()=>{
  const attempt=row=>recognizeCliDoc({doc,mode:'team',settings,step:(_key,_label,produce)=>produce(),run:async({schema})=>{
    if(schema.properties.remove)return {remove:[],replace:[{id:1,item:row}],add:[]}
    return {items:schema.properties.items.items.properties.kind.enum.includes('cards')?[row]:[]}
  }})
  verifyMixed(await attempt(mixed))
  for(const bad of [{kind:'mechanism'},{id:'upstream'},{line:'4'},{behaviors:[{accepted:true}]},
    {fields:[{key:'className',value:1,line:5}]},{insights:[{...idea,number:2}]}])
    await assert.rejects(attempt({...mixed,...bad}),/格式/)
})

test('桌面分工真实读写校验后单独隔离错误结论、行为与字段，仍拒绝身份及权限字段',async t=>{
  const workspace=await mkdtemp(path.join(tmpdir(),'studio-leaves-'))
  const recognitionArea=path.join(workspace,'识别区')
  await mkdir(recognitionArea)
  const tasks=createDesktopTasks({workspace,recognitionArea,data:path.join(workspace,'data')},{pollMs:10})
  const identity={root:path.join(workspace,'Example'),modId:'Example',jobId:'test'}
  const controller=new AbortController()
  const input={prompt:recognitionPrompt(doc,'',true,true,true),schema:withInsights(withEnglishHints(deepSchema))}
  let started
  const ready=new Promise(resolve=>{started=resolve})
  const pending=tasks.runner('recognition')({...identity,signal:controller.signal,settings:defaultOptions,launchMode:'manual',
    ...teamStage(input,'cards'),mode:'team',role:'cards',docs:[doc],onStarted:started})
  t.after(async()=>{controller.abort();await pending.catch(()=>{});await rm(workspace,{recursive:true,force:true})})
  await Promise.race([ready,pending])
  const {id,token}=await tasks.next(identity)
  const current=await tasks.read(id,token)
  assert.ok(current.schema.properties.items.items.required.includes('insights'))
  for(const bad of [{kind:'powers'},{accepted:true},{behaviors:[{condition:{approved:true}}]},
    {fields:[{key:'damage',line:6,value:2,decision:true}]},{insights:[{...idea,docId:'other'}]}])
    await assert.rejects(tasks.complete(id,token,{items:[{...mixed,...bad}]}),/格式|归属/)
  assert.equal((await tasks.complete(id,token,{items:[mixed]})).status,'accepted')
  verifyMixed(await pending)
})

test('通读的正文行结论分别比对，未展开暂缓及隔离的越界项留到终审后',()=>{
  const source={...doc,content:'机制：冰霜\n回合结束时归零。\n暂缓实装。'}
  const rule={kind:'rule',text:'回合结束时归零。',origin:'explicit',target:'',lines:[2]}
  const deferred={...rule,kind:'deferred',text:'暂缓实装。',lines:[3]}
  const invalid={...deferred,lines:[4]}
  const draft={items:[{kind:'mechanism',name:'冰霜',line:1,end:3,parts:[],fields:[],behaviors:[],insights:[rule]}]}
  const overview={...index,themes:[{name:'冰霜',number:1,line:1,insights:[rule,deferred,invalid]}]}
  const input={prompt:recognitionPrompt(source,'',true,true,true),schema:withInsights(withEnglishHints(deepSchema))}
  const feedback=auditFeedback([source],draft,overview)
  assert.match(feedback,/"未展开通读结论":\[3\]/)
  assert.match(feedback,/通读结论.*隔离/)
  const [answer]=checkAnswers([source],attachAudit(draft,input,[overview,draft]),true,true)
  const changes=(answer.parsed??answer.diagnostics).audit.changes
  assert.ok(changes.some(c=>c.previous?.some?.(i=>i.kind==='deferred')))
  assert.ok(changes.some(c=>/通读结论.*隔离/.test(c.reason)))
  const [item]=answer.parsed.items
  assert.ok(item.insights.some(i=>i.kind==='deferred'&&i.lines.includes(3)))
  assert.ok(modelSource(source,item,new Map(),[item]).source)
})

test('长稿跨行行为、字段与暂缓结论一次提取，在完整原稿再次核验',async()=>{
  const lines=Array(82).fill('')
  lines[63]='卡牌：薄冰'
  lines[64]='费用：1'
  lines[76]='回合开始时抽1张牌'
  lines[77]='暂缓实装。'
  const source={...doc,content:lines.join('\n')}
  const main={...card,line:64,end:65,fields:[{key:'cost',value:'1',line:65}],insights:[]}
  const behavior={line:77,quote:lines[76],origin:'explicit',trigger:'回合开始时',condition:{op:'always',keys:[],text:''},
    actions:['抽1张牌'],dependencies:[],assets:[],cleanup:''}
  const deferred={kind:'deferred',text:'暂缓实装。',lines:[78],target:'',origin:'explicit'}
  const extra={...main,end:78,fields:[...main.fields,{key:'draw',value:'1',line:77}],behaviors:[behavior],insights:[deferred]}
  const replies=[{...index,themes:[]},{items:[extra]},{remove:[],replace:[],add:[]}]
  const result=await recognizeCliDoc({doc:source,mode:'deep',settings,step:(_key,_label,produce)=>produce(),run:async()=>replies.shift()})
  const [{parsed}]=checkAnswers([source],result,true,true)
  const [item]=parsed.items
  assert.equal(item.modelEvidence.end,78)
  assert.deepEqual(item.modelEvidence.fields,extra.fields)
  assert.deepEqual(item.behaviors,[behavior])
  assert.deepEqual(item.insights,[deferred])
})

test('DSH 新深度任务不复用分批结果，旧记录仍按原协议核对',async()=>{
  const root='r',modId='m',docIds=[doc.id],mode='deep',w={docs:[doc]}
  const digest=await designDigest(w,docIds)
  const {options,inputs}=await selection({root,project:{modId}},{modId,mode,docIds,designDigest:digest,transport:'cli',
    cliAvailable:true,settings:{model:'dsh-native',effort:'medium',instruction:''}},w,{root,requests:[]})
  assert.equal(options.settings.fullDocument,1)
  assert.equal(inputs[0].key,currentPageKey(root,modId,doc,options,w))
  delete options.settings.fullDocument
  const legacy=pageKey(root,modId,doc,options.settings,mode,digest)
  assert.notEqual(legacy,inputs[0].key)
  assert.equal(legacy,currentPageKey(root,modId,doc,options,w))
})
