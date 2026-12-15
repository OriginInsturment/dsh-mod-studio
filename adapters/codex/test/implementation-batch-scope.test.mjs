import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,realpath,mkdir,rm,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {generateMechanismSkeleton} from '../../../design.js'
import {writeRecord} from '../src/project-data.mjs'
import {ruleDecisions} from '../src/rule-decisions.mjs'
import {rulesForItem} from '../src/rule-evidence.mjs'
import {hash} from '../src/review-store.mjs'
import {captureBatch} from '../src/implementation-batch-scope.mjs'

async function fixture(t){
  const root=await realpath(await mkdtemp(path.join(tmpdir(),'studio-batch-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const modId='Batch',project={modId,namespace:'Sample',library:'BaseLib'}
  const files=['Scripts/Lamp.cs','Scripts/LampHooks.cs','Scripts/Other.cs']
  const content=['\uFEFFclass Lamp {}\r\n','class LampHooks {}','class Other {}']
  await mkdir(path.join(root,'Scripts'))
  for(const [i,file] of files.entries())await writeFile(path.join(root,file),content[i])
  const scan={items:files.map(file=>({file,className:path.basename(file,'.cs')}))}
  const ledger={bindings:[],links:[],pending:[]}
  const tools={current:{root,project,scan},ledger,drafts:{cards:[]},revisions:{},
    reads:{fileList:async()=>({files:files.map(path=>({path}))})},
    invoke:async(action,{mechanism,directory,className,namespace})=>{
      assert.equal(action,'mechanism-plan')
      return {...generateMechanismSkeleton(mechanism,{className,namespace}),path:directory+'/'+className+'.cs',exists:false}
    }}
  const w={version:1,items:[],docs:[]}
  function add(id,kind,name,text,paths){
    const doc={id,category:'设计',content:name+'\n'+text}
    w.docs.push(doc)
    w.items.push({id,kind,name,docId:id,line:1,excerpt:doc.content,files:paths})
  }
  add('m','mechanism','潮汐','结合时，两张素材都带有消耗，继承消耗。',[])
  add('c','cards','雾灯','打出时，获得【潮汐】。\n回合结束时，抽1张牌。',files.slice(0,2))
  add('x','powers','不相关','战斗开始时，获得2层格挡。',[files[2]])
  const store={get:async()=>null,save:async()=>{}}
  const approve=async()=>{
    await writeRecord(root,'design','workspace',w)
    const read=args=>ruleDecisions(store,root,modId,ledger,w,args)
    const snapshot=await read({})
    const changes=w.items.flatMap((item,i)=>rulesForItem(w.docs[i],item).map(rule=>({
      itemId:item.id,ruleId:rule.id,op:item.id==='m'?'any':rule.condition.op,note:'作者决定 '+item.id
    })))
    return read({...snapshot,action:'desktop-rules-save',changes})
  }
  const decisions=await approve()
  const capture=(selected=['c'],options={})=>captureBatch(tools,w,decisions,{selected,...options})
  return {root,w,files,content,tools,ledger,decisions,approve,capture}
}

test('只收集所选多文件条目的已核准材料，原样保留源码，未选引用仅进入依赖图',async t=>{
  const {capture,files,content,root}=await fixture(t)
  const options={instruction:'保留基础数值',files:[files[2]]}
  const result=await capture(['c'],options)
  assert.deepEqual(result.sources.map(s=>[s.file,s.before,s.base]),files.slice(0,2).map((f,i)=>[f,content[i],content[i]]))
  const [m,c,x]=result.items
  assert.deepEqual(c.dependencies,['潮汐'])
  assert.deepEqual(c.files,files.slice(0,2))
  assert.deepEqual([m.materials,x.materials],[[],[]])
  assert.equal(c.ruleIds.length,2)
  const text=c.materials.map(m=>m.text).join('\n')
  for(const part of ['打出时','回合结束时','作者决定 c','保留基础数值','BaseLib',...c.ruleIds])assert.ok(text.includes(part))
  assert.doesNotMatch(text,/class Lamp|不相关|作者决定 x/)
  assert.equal((await capture(['c'],options)).stamp,result.stamp)
  assert.notEqual((await capture()).stamp,result.stamp)
  await writeFile(path.join(root,files[1]),'class LampHooks { int field; }')
  assert.notEqual((await capture(['c'],options)).stamp,result.stamp)
})

test('机制仅复用本地骨架且不落盘，采用作者核准的条件',async t=>{
  const {root,capture}=await fixture(t)
  const result=await capture(['m'],{classes:{m:'Tide'}})
  const [source]=result.sources
  assert.equal(source.file,'Scripts/Mechanisms/Tide.cs')
  assert.equal(source.before,null)
  assert.match(source.base,/class Tide/)
  assert.match(JSON.stringify(result.items[0].materials),/any/)
  await assert.rejects(readFile(path.join(root,source.file)),{code:'ENOENT'})
  for(const classes of [{},{m:'../Other'},{m:'Lamp'}]){
    const denied=await capture(['m'],{classes})
    assert.ok(denied.items[0].blocked)
    assert.deepEqual(denied.sources,[])
  }
})

test('规则未核准、分支未决、失效、待补全与未关联引用只阻塞所属项',async t=>{
  const {capture,decisions,ledger,w}=await fixture(t)
  const record=decisions.records.find(r=>r.itemId==='c')
  for(const change of [()=>record.stale=true,()=>record.op='bothOnly',()=>record.op='unknown',
    ()=>record.sourceRule.trigger='伪造',()=>ledger.pending.push({designId:'c'}),
    ()=>ledger.links.push({from:'c'}),()=>decisions.records.splice(decisions.records.indexOf(record),1)]){
    const copy=structuredClone(record)
    change()
    const {items,sources}=await capture(['c','x'])
    assert.ok(items[1].blocked)
    assert.deepEqual(items[1].materials,[])
    assert.deepEqual(sources.map(s=>s.file),w.items[2].files)
    Object.assign(record,copy)
    ledger.pending.length=ledger.links.length=0
  }
  w.docs[1].content+='变化'
  await assert.rejects(capture(),{status:409})
})

test('按绑定 UID 记录唯一预设的版本，缺失或同名时不发材料',async t=>{
  const {capture,tools,ledger}=await fixture(t)
  const card={uid:'card-1',className:'Lamp',cost:0,portrait:'Lamp.png',description:'本地预设说明'}
  ledger.bindings.push({kind:'cards',uid:'card-1',designId:'c',docId:'c',className:'Lamp'})
  assert.ok((await capture()).items[1].blocked)
  tools.drafts.cards.push(card)
  const first=await capture()
  assert.deepEqual(first.presetRevisions,{'card-1':hash(card)})
  assert.deepEqual(first.items[1].fields.map(f=>f.value),['0','本地预设说明','Lamp.png'])
  assert.doesNotMatch(JSON.stringify(first.items[1].materials),/本地预设说明|Lamp.png/)
  card.cost=2
  const next=await capture()
  assert.notEqual(first.stamp,next.stamp)
  assert.notDeepEqual(first.presetRevisions,next.presetRevisions)
  tools.drafts.cards.push({...card,uid:'card-2'})
  assert.deepEqual((await capture()).sources,[])
})

test('不采集未核实路径，第二个文件不合规时整项停止，普通数值留在本地',async t=>{
  const {capture,tools,w,approve,decisions}=await fixture(t)
  for(const files of [[],['Scripts/Lamp.cs','Scripts/Unknown.cs'],['Scripts/../Other.cs'],['Scripts/Pools/X.cs']]){
    w.items[1].files=files
    Object.assign(decisions,await approve())
    assert.deepEqual((await capture()).sources,[])
  }
  w.items[1].files=['Scripts/Lamp.cs']
  w.items[1].excerpt=w.docs[1].content='雾灯\n费用 1'
  Object.assign(decisions,await approve())
  assert.match((await capture()).items[1].blocked,/本地/)
  tools.reads.fileList=async()=>({files:[]})
  assert.deepEqual((await capture(['x'])).sources,[])
})

test('共用文件只取一份，整批只读取一次工程文件索引，单项重复目标和注册表禁止发送',async t=>{
  const {root,files,tools,w,decisions,approve,capture}=await fixture(t)
  const registry='Scripts/MyRegistry.cs'
  await writeFile(path.join(root,registry),'class MyRegistry {}')
  let count=0
  tools.reads.fileList=async()=>{
    count++
    return {files:[...files,registry].map(path=>({path}))}
  }
  w.items[2].files=[files[1]]
  Object.assign(decisions,await approve())
  const both=await capture(['c','x'])
  assert.deepEqual(both.sources.map(s=>s.file),files.slice(0,2))
  assert.ok(both.items[2].materials.length)
  assert.equal(count,1)
  for(const targets of [[files[1],files[1]],[registry]]){
    w.items[2].files=targets
    Object.assign(decisions,await approve())
    assert.deepEqual((await capture(['x'])).sources,[])
  }
})

test('同批拟建的机制不能争用同一类名，已关联源码的条目不受影响',async t=>{
  const {files,w,decisions,approve,capture}=await fixture(t)
  Object.assign(w.items[2],{kind:'mechanism',files:[]})
  Object.assign(decisions,await approve())
  const result=await capture(['m','x','c'],{classes:{m:'Tide',x:'tide'}})
  assert.ok(result.items[0].blocked&&result.items[2].blocked)
  assert.deepEqual(result.sources.map(s=>s.file),files.slice(0,2))
})

test('不得把另一种预设当作绑定目标，作者决定也要经过材料核对',async t=>{
  const {tools,ledger,capture,decisions}=await fixture(t)
  ledger.bindings.push({kind:'cards',uid:'card-1',designId:'c',docId:'c',className:'Lamp'})
  tools.drafts.powers=[{uid:'card-1',className:'Lamp'}]
  assert.deepEqual((await capture()).sources,[])
  tools.drafts.cards=tools.drafts.powers.splice(0)
  decisions.records.find(r=>r.itemId==='c').note='C:\\example\\path.cs'
  const denied=await capture()
  assert.deepEqual(denied.sources,[])
  assert.deepEqual(denied.items[1].materials,[])
})

test('批量使用显式命名空间与工程子目录，拒绝受保护类型和关键字',async t=>{
  const {capture,tools}=await fixture(t)
  tools.reads.fileList=async()=>({files:[{path:'Scripts/UI/Panel.cs'}]})
  const target={className:'Tide',namespace:'Sample.UI',directory:'Scripts/UI'}
  const run=override=>capture(['m'],{classes:{m:{...target,...override}}})
  const [f]=(await run({})).sources
  assert.equal(f.file,'Scripts/UI/Tide.cs')
  assert.match(f.base,/namespace Sample.UI;/)
  for(const bad of [{directory:'Scripts/Pools'},{namespace:'Sample.class'},{className:'while'},{className:'lamp'}])
    assert.equal((await run(bad)).sources.length,0)
})

test('历史大小写及反斜杠绑定在分析、单项和批量均只解析到磁盘唯一形式',async t=>{
  const {capture,tools,w,decisions,approve}=await fixture(t)
  const {captureImplementation}=await import('../src/implementation-scope.mjs')
  const {implementation}=await import('../src/entry-identity.mjs')
  const item=w.items[0],file='Scripts/Lamp.cs'
  w.items[1].files=['Scripts/LampHooks.cs']
  for(const saved of ['Scripts\\Lamp.cs','scripts/lamp.cs']){
    item.files=[saved]
    Object.assign(decisions,await approve())
    const binding={kind:'mechanism',designId:item.id,docId:item.docId,excerpt:item.excerpt}
    const inspect=()=>captureImplementation(tools.current,{target:{mode:'source',file:saved,binding,context:item.excerpt}},tools)
    const analyze=()=>implementation(tools.current,{...binding,file:saved},tools.reads,{analysis:true})
    const original=tools.reads.fileList
    assert.equal((await inspect()).file,file)
    assert.equal((await analyze()).file,file)
    assert.equal((await capture(['m'])).sources[0].file,file)
    assert.deepEqual(item.files,[saved])
    tools.reads.fileList=async()=>({files:[{path:file},{path:'Scripts/lamp.cs'}]})
    await assert.rejects(inspect())
    await assert.rejects(analyze())
    assert.deepEqual((await capture(['m'])).sources,[])
    tools.reads.fileList=original
  }
})
