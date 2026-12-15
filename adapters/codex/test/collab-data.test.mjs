import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import {mkdtemp, mkdir, readFile, writeFile, rm} from 'node:fs/promises'
import {capture,review,apply,undo,reconcile} from '../src/collaboration-review.mjs'
import {readWorkspace} from '../src/review-store.mjs'
import {captureSelection,locateSelection} from '../src/selection-snapshot.mjs'
import {writeRecord} from '../src/project-data.mjs'
import {aiReceipt} from '../src/implementation-files.mjs'
import {fingerprint} from '../src/entry-transaction.mjs'

const card=name=>'### '+name+'\n费用：1\n类型：攻击'
const content='## 卡牌\n'+['左界','雾灯🌊','石壁','回流','右界'].map(card).join('\n')
const range={kind:'selection',docId:'main',content,start:content.indexOf('### 雾'),end:content.indexOf('### 右'),
  to:'dsh',purpose:'recognize',display:'background'}
const cards={kind:'cards',cards:[{id:'p1'},{id:'p2',to:'codex'},{id:'p3',dependsOn:['p1']}],to:'dsh',purpose:'design',display:'background'}
const save=(root,w)=>writeRecord(root,'design','workspace',w)
async function project(t){
  const root=await mkdtemp(path.join(os.tmpdir(),'collab-data-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const docs=[{id:'main',title:'测试',category:'设计',content:content.replaceAll('\n','\r\n')},
    {id:'ref',title:'参考',category:'参考',content:'秘密参考'}]
  await save(root,{version:1,docs,items:[{id:'keep',kind:'cards',docId:'main',name:'左界',excerpt:'左界'}]})
  const presets=['Mist','Wall','Tide'].map((className,i)=>({uid:'p'+(i+1),className,title:'卡'+i,cost:i,private:'私人记录'}))
  return {root,project:{modId:'Demo',namespace:'Demo',library:'base'},drafts:{cards:presets},scan:{items:[]},buffers:[]}
}
async function selected(ctx){
  const {children:[job]}=await capture(ctx,range)
  return {...job,status:'completed',result:JSON.stringify({items:['雾灯🌊','石壁','回流'].map((name,i)=>({
    name,kind:'cards',line:i*3+1,excerpt:card(name)}))})}
}

test('deleting one duplicate must not relocate its selection to the remaining card',()=>{
  const segment='## 卡牌\n'+card('雾灯')+'\n'
  const doc={id:'doc',title:'文稿',content:segment.repeat(2),category:'设计'}
  const snap=captureSelection(doc,{docId:doc.id,content:doc.content,start:doc.content.lastIndexOf('###'),end:doc.content.length})
  assert.throws(()=>locateSelection({docs:[{...doc,content:segment}]},snap))
})
test('only approved UTF-16 range and explicit references leave the host', async t=>{
  const ctx=await project(t), job=await selected(ctx)
  assert.doesNotMatch(JSON.stringify(job),/左界|右界|秘密参考|私人记录/)
  assert.equal(job.snapshot.startLine,5)
  assert.equal(job.snapshot.endLine,13)
  assert.equal(job.snapshot.text,content.slice(range.start,range.end))
  for(const change of [{content:'改'+content},{start:range.end},{start:content.indexOf('灯')+2},{end:content.indexOf('类型',range.start)}])
    await assert.rejects(capture(ctx,{...range,...change}))
  const attached=await capture(ctx,{...range,references:['ref']})
  assert.match(attached.materials,/秘密参考/)
  const forged={...attached.children[0],result:JSON.stringify({items:[{kind:'cards',line:1,name:'秘密参考',excerpt:'秘密参考'}]})}
  assert.equal((await review(ctx,forged)).canApply,false)
})

test('second host rechecks, previews and reverses only approved additions',async t=>{
  const ctx=await project(t), job=await selected(ctx)
  const other={...ctx,drafts:{cards:[]}}
  const first=await review(other,job)
  assert.ok(first.canApply,first.preview)
  let w=await readWorkspace(ctx.root)
  w.docs[0].content='前言\n'+w.docs[0].content
  await save(ctx.root,w)
  await assert.rejects(apply(other,job,first.revision))
  const second=await review(other,job)
  assert.ok(second.canApply,second.preview)
  assert.equal(await reconcile(ctx,job,second.undo),'before')
  let intent
  const receipt=await apply({...other,beforeWrite:async data=>{intent=data}},job,second.revision)
  assert.deepEqual(intent,receipt.undo)
  assert.deepEqual(receipt.undo,second.undo)
  assert.doesNotMatch(JSON.stringify(intent),/左界|右界/)
  assert.equal(await reconcile(ctx,job,intent),'after')
  w=await readWorkspace(ctx.root)
  assert.deepEqual(w.items.map(i=>i.name),['左界','雾灯🌊','石壁','回流'])
  assert.equal(w.items[1].line,6)
  assert.equal((await review(ctx,job)).canApply,false)
  const applied={...job,undo:intent}
  w.items.push({id:'keep2',kind:'cards',name:'保留'})
  await save(ctx.root,w)
  await undo(ctx,applied,(await review(ctx,applied)).revision)
  assert.deepEqual((await readWorkspace(ctx.root)).items.map(i=>i.name),['左界','保留'])
  assert.equal(await reconcile(ctx,job,intent),'before')
})

test('conflicting names never block independent additions and undo is scoped to the approved subset',async t=>{
  const ctx=await project(t),job=await selected(ctx), w=await readWorkspace(ctx.root)
  w.items.push({id:'old',docId:'main',kind:'cards',name:'石壁',excerpt:'既有内容'})
  await save(ctx.root,w)
  const first=await review(ctx,job)
  assert.ok(first.canApply,first.preview)
  assert.equal(first.choices.filter(x=>x.blocked).length,1)
  const [chosen,blocked]=first.choices
  assert.equal((await review(ctx,{...job,selectedIds:[blocked.id]})).canApply,false)
  const partial={...job,selectedIds:[chosen.id]}
  const preview=await review(ctx,partial)
  await assert.rejects(apply(ctx,job,preview.revision))
  const receipt=await apply(ctx,partial,preview.revision)
  assert.deepEqual((await readWorkspace(ctx.root)).items.map(i=>i.name),['左界','石壁','雾灯🌊'])
  const saved={...job,undo:receipt.undo}
  await undo(ctx,saved,(await review(ctx,saved)).revision)
  assert.deepEqual((await readWorkspace(ctx.root)).items,w.items)
})
test('重复原文去重，同名异处只选一个，独立项不受阻',async t=>{
  const ctx=await project(t),w=await readWorkspace(ctx.root)
  const content='## 卡牌\n### 同名\n### 同名\n### 独立'
  w.docs[0].content=content
  await save(ctx.root,w)
  const {children:[job]}=await capture(ctx,{...range,content,start:0,end:content.length})
  job.result=JSON.stringify({items:[2,2,3,4].map(line=>{
    const name=line===4?'独立':'同名'
    return {kind:'cards',name,line,excerpt:'### '+name}
  })})
  const v=await review(ctx,job)
  assert.ok(v.canApply,v.preview)
  assert.equal(v.choices.length,3)
  assert.deepEqual(v.choices.map(x=>x.selected),[false,false,true])
  assert.equal((await review(ctx,{...job,selectedIds:v.choices.map(x=>x.id)})).canApply,false)
  const chosen={...job,selectedIds:v.choices.slice(1).map(x=>x.id)}
  await apply(ctx,chosen,(await review(ctx,chosen)).revision)
  assert.deepEqual((await readWorkspace(ctx.root)).items.slice(1).map(i=>i.line),[3,4])
})
test('ambiguous or changed source and tampered evidence stay read only',async t=>{
  const ctx=await project(t), job=await selected(ctx)
  const w=await readWorkspace(ctx.root)
  for(const text of [content+'\n'+content,content.replace('石壁','改名')]){
    w.docs[0].content=text
    await save(ctx.root,w)
    assert.equal((await review(ctx,job)).canApply,false)
  }
})

test('card work binds saved IDs, dependencies, suggestions and private conflicts',async t=>{
  const ctx=await project(t)
  const {children:[one,two,three]}=await capture(ctx,cards)
  assert.deepEqual(three.dependsOn,[one.id])
  assert.equal(two.to,'codex')
  assert.doesNotMatch(JSON.stringify(one),/卡1|私人记录/)
  await assert.rejects(capture(ctx,{...cards,cards:[{id:'p2',dependsOn:['p4']}]}))
  const task={...one,result:JSON.stringify({description:'补充一次抽牌。'})}
  const prepared=await review(ctx,task)
  assert.ok(prepared.canApply,prepared.preview)
  ctx.buffers=[{kind:'cards',id:'["cards","p1"]',value:{uid:'p1',description:'本端输入'}}]
  await assert.rejects(capture(ctx,cards))
  const blocked=await review(ctx,task)
  assert.equal(blocked.canApply,false)
  assert.doesNotMatch(blocked.preview,/本端输入/)
  ctx.buffers=[]
  await apply(ctx,task,prepared.revision)
  assert.match(JSON.stringify(await readWorkspace(ctx.root)),/补充一次抽牌/)
  ctx.drafts.cards[0].cost++
  assert.equal((await review(ctx,{...task,undo:prepared.undo})).canApply,false)
})

async function withCode(t){
  const ctx=await project(t)
  const file='Scripts/Cards/Mist.cs', locale='Demo/localization/zhs/cards.json'
  const code='namespace Demo;\r\npublic class Mist : CustomCardModel {\r\n  public void Play() { Draw(); }\r\n}\r\n'
  for(const f of [file,locale])await mkdir(path.dirname(path.join(ctx.root,f)),{recursive:true})
  await writeFile(path.join(ctx.root,file),code)
  await writeFile(path.join(ctx.root,locale),'{"DEMO-MIST.title":"雾灯","DEMO-WALL.title":"墙"}')
  ctx.scan.items=[{kind:'card',file,className:'Mist',namespace:'Demo',base:'CustomCardModel'}]
  ctx.project.cards=[{file,className:'Mist',title:'雾灯',localizationKey:'DEMO-MIST'}]
  ctx.project.localizationFiles=[locale]
  ctx.reads={fileList:async()=>({files:[{path:file}]})}
  return {ctx,file:path.join(ctx.root,file),locale:path.join(ctx.root,locale),code}
}

test('merge and undo one card locale key while preserving independent edits',async t=>{
  const {ctx,locale}=await withCode(t)
  await assert.rejects(capture(ctx,{...cards,cards:[{id:'Mist'}]}),/预设/)
  const {children:[job]}=await capture(ctx,{...cards,cards:[{id:'p1'}]})
  assert.doesNotMatch(JSON.stringify(job),/WALL|墙/)
  const key='locale:zhs:DEMO-MIST.title'
  const task={...job,result:JSON.stringify({locale:{key,value:'雾光'}})}
  const plan=await review(ctx,task)
  assert.ok(plan.canApply,plan.preview)
  await writeFile(locale,'{"DEMO-MIST.title":"雾灯","DEMO-WALL.title":"石壁"}')
  const receipt=await apply(ctx,task,plan.revision)
  assert.equal(await readFile(locale,'utf8'),'{"DEMO-MIST.title":"雾光","DEMO-WALL.title":"石壁"}')
  const applied={...task,undo:receipt.undo}
  const reversal=await review(ctx,applied)
  assert.ok(reversal.canApply,reversal.preview)
  await writeFile(locale,'{"DEMO-MIST.title":"雾光","DEMO-WALL.title":"屏障"}')
  await undo(ctx,applied,reversal.revision)
  assert.equal(await readFile(locale,'utf8'),'{"DEMO-MIST.title":"雾灯","DEMO-WALL.title":"屏障"}')
  await writeFile(locale,'{"DEMO-MIST.title":"新名称","DEMO-WALL.title":"屏障"}')
  assert.equal((await review(ctx,task)).canApply,false)
})

test('existing C# uses minimal literal changes and rejects stale writes',async t=>{
  const {ctx,file,code}=await withCode(t)
  const {children:[job]}=await capture(ctx,{...cards,cards:[{id:'p1'}],purpose:'implement'})
  const task={...job,result:JSON.stringify({replacements:[{before:'Draw();',after:'Draw(); Gain();'}],explanation:'增加特殊效果',notes:[]})}
  const plan=await review(ctx,task)
  assert.ok(plan.canApply,plan.preview)
  await writeFile(file,code+'// changed')
  await assert.rejects(apply(ctx,task,plan.revision))
  await writeFile(file,code)
  const fresh=await review(ctx,task)
  const receipt=await apply(ctx,task,fresh.revision)
  assert.equal(await readFile(file,'utf8'),code.replace('Draw();','Draw(); Gain();'))
  const applied={...task,undo:receipt.undo}
  await undo(ctx,applied,(await review(ctx,applied)).revision)
  assert.equal(await readFile(file,'utf8'),code)
  await assert.rejects(readFile(path.join(ctx.root,aiReceipt(job.snapshot.file,fingerprint(code)))),{code:'ENOENT'})
})
