import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,realpath,mkdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {writeRecord} from '../src/project-data.mjs'
import {ruleDecisions} from '../src/rule-decisions.mjs'
import {rulesForItem} from '../src/rule-evidence.mjs'
import {captureBatch} from '../src/implementation-batch-scope.mjs'
import {captureImplementation} from '../src/implementation-scope.mjs'
import {planGroups} from '../src/implementation-plan.mjs'
import {RuleWorkbench,ruleGraph} from '../src/shell/rule-workbench.mjs'
import {questionGroups} from '../src/shell/insight-workbench.mjs'
import {BatchPreview} from '../src/shell/batch-implementation.mjs'
import {batchPrompt} from '../src/implementation-batch-diff.mjs'
import {behaviorRows} from '../src/behavior-coverage.mjs'
import {createLocalData} from '../src/local-data.mjs'

const idea=(kind,text,lines,target='')=>({kind,text,lines,target,origin:'explicit'})
async function fixture(t){
  const root=await realpath(await mkdtemp(path.join(tmpdir(),'studio-insight-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const modId='Insight',project={modId,library:'BaseLib'}
  const lines=['潮汐','按法力结算','无关内容','零法力是否保留潮汐？','雾灯触发潮汐','独立打出时，抽1张牌。']
  const doc={id:'doc',category:'设计',content:lines.join('\n')}
  const item=(id,name,kind,line,end,insights)=>{
    const row={id,name,kind,docId:doc.id,line,excerpt:lines.slice(line-1,end).join('\n'),files:['Scripts/'+id+'.cs']}
    if(insights)Object.assign(row,{behaviors:[],insights,insightSources:[...new Set(insights.flatMap(i=>i.lines))].map(line=>({line,text:lines[line-1]}))})
    return row
  }
  const main=item('Tide','潮汐','mechanism',1,2,[idea('rule','进入后按法力结算',[1,2]),idea('formula','法力 / 基础消耗',[2]),
    idea('exception','零法力另判',[2,4]),idea('test','法力为二时分别核对',[2]),idea('question','零法力是否保留？',[1,4],'潮汐')])
  const card=item('Lamp','雾灯','cards',5,5,[idea('rule','雾灯结算',[5]),idea('relation','触发潮汐',[5],'潮汐')])
  const other=item('Star','独立','cards',6,6)
  const w={version:1,docs:[doc],items:[main,card,other]}
  const files=w.items.flatMap(i=>i.files)
  await mkdir(path.join(root,'Scripts'))
  for(const {id,files} of w.items)await writeFile(path.join(root,files[0]),'class '+id+' {}')
  const scan={items:w.items.map(({id,files})=>({className:id,file:files[0]}))}
  const ledger={bindings:[],links:[],pending:[]},tools={current:{root,project,scan},ledger,drafts:{},revisions:{},
    reads:{fileList:async()=>({files:files.map(path=>({path}))})}}
  let saved
  const store={get:async()=>structuredClone(saved),save:async(_,value)=>{saved=structuredClone(value)}}
  const read=async args=>{
    await writeRecord(root,'design','workspace',w)
    return ruleDecisions(store,root,modId,ledger,w,args||{})
  }
  const save=async changes=>read({...await read(),action:'desktop-rules-save',changes})
  const changes=()=>w.items.flatMap(item=>rulesForItem(doc,item).map(rule=>({itemId:item.id,ruleId:rule.id,
    op:rule.kind==='insight'?'reviewed':rule.condition.op,note:rule.topic==='question'?'零法力保留':''})))
  const capture=async (selected=w.items.map(i=>i.id))=>captureBatch(tools,w,await read(),{selected})
  return {w,main,card,other,read,changes,save,capture,doc,tools}
}

test('核对引用、问题与例外，未决阻塞本项及下游，独立条目仍可继续',async t=>{
  const {changes,save,capture,w,main,doc}=await fixture(t)
  const rows=changes(),question=rows.find(r=>r.note)
  assert.ok(question)
  for(const change of [{note:''},{note:'暂不决定'},{op:'always'}])await assert.rejects(save([{...question,...change}]))
  for(const note of ['尚未决定','待确认','暂未决定','暂不决定，等测试后再看'])
    await assert.rejects(save([{...question,note}]),/明确答复/)
  await save(rows.filter(r=>r!==question))
  const {items}=await capture()
  assert.match(items[0].blocked,/问题|待决定/)
  assert.deepEqual(items[0].materials,[])
  assert.deepEqual(planGroups({items,selected:items.map(i=>i.id)}).groups,[['Star']])
  assert.equal(rulesForItem(doc,main).length,2)
  const ctx={state:{project:{modId:'Insight'},root:'R'},desktopAI:true,view:{}}
  const page=render(h(RuleWorkbench,{ctx,w}))
  for(const part of ['玩法问题','法力 / 基础消耗','零法力另判','核准复杂规则','雾灯'])assert.ok(page.includes(part),part)
})

test('已批核结论随版本、原句、测试和作者答复交接，缺少依赖与修改快照均停止',async t=>{
  const {read,save,changes,capture,doc,main}=await fixture(t)
  await save(changes())
  const {items}=await capture()
  assert.ok(items.every(i=>!i.blocked),JSON.stringify(items.map(i=>i.blocked)))
  const notes=items[0].materials.filter(m=>m.kind==='insight')
  assert.equal(notes.length,2)
  const material=notes.map(n=>JSON.parse(n.text))
  assert.ok(material.every(r=>r.version===1&&r.decision.op==='reviewed'&&r.source.revision&&r.evidence.length))
  const payload=JSON.stringify(material)
  for(const part of ['零法力保留','零法力另判','零法力是否保留潮汐？','法力为二时分别核对','法力 / 基础消耗'])assert.ok(payload.includes(part))
  assert.doesNotMatch(payload,/always|无关内容|独立/)
  assert.deepEqual(planGroups({items,selected:['Lamp']}).missing,['Tide'])
  main.insightSources[0].text='伪造'
  assert.ok((await read()).records.filter(r=>r.itemId==='Tide').every(r=>r.stale))
  assert.ok((await capture()).items[0].blocked)
  main.insightSources[0].text='潮汐'
  assert.ok((await capture()).items[0].blocked)
  await save(changes())
  doc.content=doc.content.replace('零法力是否','无消耗是否')
  assert.ok((await capture()).items[0].blocked)
})

test('共用文件只通过本机预设关联时也不能绕开未决问题',async t=>{
  const {card,other,save,changes,capture,tools}=await fixture(t)
  delete card.files
  card.insights=[idea('question','是否生效？',[5])]
  tools.ledger.bindings=[{designId:'Lamp',kind:'cards',uid:'lamp-uid',className:'OldLamp'}]
  tools.drafts.cards=[{uid:'lamp-uid',className:'Lamp'}]
  other.files=['Scripts/Lamp.cs']
  await save(changes().filter(c=>c.itemId==='Star'))
  for(const selected of [['Star'],['Star','Lamp']]){
    const {items}=await capture(selected)
    const plan=planGroups({items,selected})
    assert.ok(plan.blocked.some(x=>x.id==='Star'))
    assert.equal(plan.groups.length,0)
  }
})

test('暂缓、跨稿猜测和单文件入口不能绕过批准，未选择的共用文件受保护',async t=>{
  const {main,other,doc,w,read,capture,tools,save,changes}=await fixture(t)
  main.insights.push(idea('deferred','暂缓结算',[2]))
  other.files=[...main.files]
  await save(changes().filter(c=>c.itemId!=='Tide'))
  assert.match((await capture()).items[0].blocked,/暂缓/)
  const {items}=await capture(['Star'])
  assert.ok(items[2].blocked)
  assert.deepEqual(planGroups({items,selected:['Star']}).missing,['Tide'])
  await read()
  await assert.rejects(captureImplementation(tools.current,{target:{mode:'source',file:main.files[0],context:'实现潮汐'}},tools),/复核|批量/)
  const split={...doc,id:'other'}
  w.docs.push(split)
  main.docId=split.id
  const {items:cross}=await capture(['Lamp'])
  assert.match(cross[1].blocked,/跨稿|跨文档/)
})

test('复杂条件保留 unknown 作为依据，拒绝无条件和空补充，手动说明随预览及发送材料保存',async t=>{
  const {main,doc,save,changes,capture}=await fixture(t)
  main.behaviors=[{line:2,quote:'按法力结算',trigger:'',condition:{op:'unknown',keys:[],text:'按法力'},
    actions:['结算'],assets:[],dependencies:[],cleanup:'',origin:'explicit'}]
  const [behavior,complex]=rulesForItem(doc,main)
  const [row,...rest]=changes()
  assert.equal(behavior.condition.op,'unknown')
  assert.equal(complex.kind,'insight')
  for(const op of ['always','specified','any'])await assert.rejects(save([{...row,op}]))
  await save([{...row,op:'specified',note:'有法力时结算，否则保留'},...rest])
  const {items,sources}=await capture(['Tide'])
  const [{materials}]=items
  const stage={ids:['Tide'],materials,files:sources,references:[],label:'底层规则'}
  const plan={items,stages:[stage],model:'gpt-6.3-astra',effort:'high',policy:'phase',repairLimit:0,missing:[],blocked:[],edges:[]}
  const html=render(h(BatchPreview,{plan,groups:[]}))
  for(const part of ['技术核对','验收情境','有法力时结算，否则保留','预计 1 次'])assert.ok(html.includes(part),part)
  const prompt=batchPrompt({plan,stageIndex:0})
  assert.match(prompt,/不可信数据/)
  const {materials:sent}=JSON.parse(prompt.split('\n').at(-1))
  const specified=sent.filter(m=>m.kind==='insight').map(m=>JSON.parse(m.text)).find(r=>r.decision.op==='specified')
  assert.equal(specified.condition.op,'unknown')
  assert.doesNotMatch(JSON.stringify(sent),/无关内容|抽1张牌/)
  const [coverage]=await behaviorRows(plan,{changes:sources.map(s=>({...s,after:s.base,ruleIds:items[0].ruleIds}))})
  assert.equal(coverage.rules.length,3)
  assert.ok(coverage.rules.every(r=>!r.includes('规则材料待核对')))
  assert.match(coverage.rules.join(' '),/作者决定 · 零法力保留/)
})

test('相同问题仅在相同稿件、目标、依据和适用范围时集中，例外保留覆盖，修改使下游决定失效',async t=>{
  const {main,doc,card,save,changes,read}=await fixture(t)
  const [design,question]=rulesForItem(doc,main)
  assert.equal(ruleGraph(design).edges.length,design.insights.length)
  const peer=(item,rule=question)=>({key:item.id,group:{item},rule})
  const common={...main,insights:[question.insights[0]]}
  const children=[peer(common),peer({...common,id:'same'}),peer({...common,id:'other',docId:'new'}),
    peer({...main,id:'exception'}),peer({...common,id:'new-lines'},{...question,evidence:[...question.evidence,{line:8,text:'新依据'}]})]
  assert.deepEqual(questionGroups(children).map(group=>group.length),[2,1,1,1])
  const sameTarget={...main,id:'local',insights:[question.insights[0],idea('exception','本牌除外',[1,2],'潮汐')]}
  assert.equal(questionGroups([peer(common),peer(sameTarget)]).length,2)
  const rows=changes()
  await save(rows)
  await save([{...rows.find(r=>r.note),note:'零法力也消耗'}])
  const {records}=await read()
  assert.ok(records.find(r=>r.itemId===card.id).stale)
  assert.equal(records.find(r=>r.itemId==='Star').stale,false)
})

test('仅说明不生成实现，外部路径不进入材料，缺少快照不能退回到行为规则',async t=>{
  const {main,save,changes,capture}=await fixture(t)
  main.insights=[idea('meaning','含义',[1,2,4])]
  await save(changes())
  assert.match((await capture()).items[0].blocked,/普通数值/)
  main.insights=[idea('rule','C:\\foo\\bar',[1,2,4])]
  await save(changes())
  assert.match((await capture()).items[0].blocked,/绝对路径/)
  delete main.insightSources
  assert.match((await capture()).items[0].blocked,/原文依据/)
})

test('单文件按预设 UID 找到使用方的新类名，新增同步文件也拦截，不影响其他文件',async t=>{
  const {read,main,card,tools}=await fixture(t)
  delete main.files
  delete card.files
  delete card.insights
  delete card.insightSources
  card.mechanisms=[main.id]
  tools.ledger.bindings=[{designId:card.id,kind:'cards',uid:'card-1',className:'OldName'}]
  tools.drafts.cards=[{uid:'card-1',className:'Lamp'}]
  await read()
  const target={mode:'source',file:'Scripts/Lamp.cs',context:'补全逻辑'}
  const inspect=target=>captureImplementation(tools.current,{target,instruction:'保留数值'},tools)
  await assert.rejects(inspect(target),/复杂规则/)
  assert.equal((await inspect({...target,file:'Scripts/Star.cs'})).file,'Scripts/Star.cs')
  const file='Scripts/Cards/Lamp.cs',content='class Lamp {}'
  tools.invoke=async action=>action==='sync-inspect'?{token:'abc',changes:[{path:file}],conflicts:[]}:
    {files:[{path:file,content,bytes:Buffer.byteLength(content)}]}
  tools.current.scan.items=[]
  await assert.rejects(inspect({mode:'sync',syncToken:'abc',file}),/复杂规则/)
})

test('宿主单文件预览读取真实本机绑定，条目没有类名或文件时仍按已绑定类阻塞',async t=>{
  const {workflowFixture}=await import('./fixtures.mjs')
  const {createHost}=await import('../src/host.mjs')
  const f=await workflowFixture()
  t.after(()=>rm(f.home,{recursive:true,force:true}))
  const implementationRunner=async()=>assert.fail('不应发送')
  implementationRunner.desktop=true
  const host=await createHost({...f.config,desktopTasks:{},implementationRunner},f.load)
  await host.agent({action:'open',project:f.project})
  const file='Scripts/Lamp.cs',content='雾灯'
  await writeFile(path.join(f.project,file),'public class Lamp : CardModel {}')
  const item={id:'lamp',kind:'cards',name:content,docId:'d',line:1,excerpt:content,behaviors:[],
    insights:[idea('question','是否触发？',[1])],insightSources:[{line:1,text:content}]}
  await writeRecord(f.project,'design','workspace',{version:1,docs:[{id:'d',category:'设计',content}],items:[item]})
  const local=createLocalData(f.config.data,async()=>{})
  await local.review.save(f.project,{version:1,root:f.project,seq:1,requests:[],pending:[],processed:[],links:[],history:[],
    bindings:[{designId:item.id,kind:item.kind,className:'Lamp',uid:'lamp-uid',seq:1,base:{}}]})
  const result=await host.dispatch('entry-impl-plan',{projectRoot:f.project,modId:'ExampleMod',
    settings:{model:'gpt-6.3-astra',effort:'high',instruction:''},instruction:'检查玩法',target:{mode:'source',file,context:content}})
  assert.match(result.body.error?.message??'',/复杂规则/)
})
