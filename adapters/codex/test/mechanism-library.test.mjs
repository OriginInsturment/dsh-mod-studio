import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {sourceDecision} from '../src/shell/source-review.mjs'
import {readRecord,writeRecord} from '../src/project-data.mjs'
import {layoutDefaults} from '../src/project-layout.mjs'
import {createHost} from '../src/host.mjs'

test('mechanism data stays scoped, detects cycles, competing saves, source and code changes',async()=>{
 const {project,host,config,load}=await workflowFixture('base',true)
 const file='Scripts/Pool.cs',text='namespace ExampleMod; public class Pool { public int Balance; public void Restore(int n) {} }'
 await writeFile(join(project,file),text)
 const w={version:1,docs:[{id:'d',title:'一',category:'设计',content:'回收规则：返回一半'}],items:[{docId:'d',id:'r',kind:'mechanism',name:'回收规则',line:1,excerpt:'回收规则：返回一半',files:[file]}]}
 await writeRecord(project,'design','workspace',w)
 const act=async(action,data={},h=host)=>(await h.dispatch('mechanism-library-'+action,{projectRoot:project,...data})).body
 const first=await act('read')
 assert.equal(first.candidates.length,1,JSON.stringify(first))
 const library=first.library
 library.groups.push({name:'法力',id:'g',parentId:'g'})
 const save=revision=>act('save',{library,revision})
 assert.equal((await save(first.revision)).ok,false)
 library.groups[0].parentId=null
 library.items.push({id:'i',kind:'规则',name:'回收',text:'回收',groupIds:['g'],sources:[{docId:'d',designId:'r',text:w.docs[0].content}],rules:[{id:'m',name:'规则',text:'abc',test:'check',state:'已实现',result:'未验证',file,method:'Restore'}]})
 library.items[0].rules[0].method='Balance'
 const field=await save(first.revision)
 assert.equal(field.library.items[0].rules[0].invalidBinding,true)
 library.items[0].rules[0].method='Restore'
 const second=await save(field.revision)
 assert.ok(second.ok,JSON.stringify(second.error))
 assert.equal((await save(first.revision)).ok,false)
 const rule=library.items[0].rules[0]
 Object.assign(rule,{result:'静态检查通过',note:'检查原文'})
 const passed=await act('save',{revision:second.revision,verification:{itemId:'i',ruleId:'m',operationId:'check',evidenceKey:second.library.items[0].rules[0].evidenceKey,note:rule.note,result:rule.result}})
 assert.ok(passed.ok,JSON.stringify(passed.error))
 assert.equal(passed.library.items[0].rules[0].result,rule.result)

 w.docs[0].content='新版'
 await writeRecord(project,'design','workspace',w)
 const next=await act('read',{},await createHost(config,load))
 assert.equal(next.library.items[0].sources[0].stale,true)
 assert.equal(next.library.items[0].rules[0].result,'待重验')
 assert.equal(next.library.items[0].rules[0].invalidBinding,false)
 await writeFile(join(project,file),text.replace('Restore','Reset'))
 assert.equal((await act('read')).library.items[0].rules[0].invalidBinding,true)
 assert.equal((await save(passed.revision)).ok,false)
 assert.equal((await host.dispatch('mechanism-library-read',{projectRoot:project+'-other'})).status,409)
})
test('existing project layout opt-in retains old files and rejects obsolete updates',async()=>{
 const {host,project}=await workflowFixture()
 const read=()=>host.dispatch('layout-read',{projectRoot:project})
 const {body}=await read()
 assert.equal(body.layout,null)
 const layout=layoutDefaults('classified')
 const args={projectRoot:project,revision:body.revision,layout}
 const save=()=>host.dispatch('layout-save',args)
 const result=await save()
 assert.ok(result.body.ok,JSON.stringify(result.body.error))
 assert.equal(JSON.parse(await readFile(join(project,'.modstudio/layout.json'))).type,'classified')
 assert.equal((await save()).status,409)
 assert.equal((await read()).body.layout.type,'classified')
})


async function mechanismFixture(){
 const {host,project}=await workflowFixture('base',true)
 const file='Scripts/Pool.cs'
 const code=n=>writeFile(join(project,file),'namespace ExampleMod; public class Pool { public int Restore() => '+n+'; }')
 await code(18)
 const text='回收规则：返回一半'
 const doc=id=>({id,title:'设计'+id,category:'设计',content:text})
 const row=(docId,id)=>({docId,id,kind:'mechanism',name:'回收规则',line:1,excerpt:text,files:[file]})
 const w={version:1,docs:[doc('A'),doc('B')],items:[row('A','r-018'),row('B','b')]}
 const publish=()=>writeRecord(project,'design','workspace',w)
 await publish()
 const act=async(action,args={})=>(await host.dispatch('mechanism-library-'+action,{projectRoot:project,...args})).body
 const read=()=>act('read')
 const save=(state,extra={})=>act('save',{revision:state.revision,library:state.library,...extra})
 const first=await read()
 const source=c=>({docId:c.docId,designId:c.designId,candidateId:c.id,contentKind:c.contentKind,text:c.text,name:c.docName})
 first.library.groups=['A','B','C'].map(id=>({id,name:id}))
 first.library.items.push({id:'i',kind:'规则',name:'回收规则',text,groupIds:['A','B','C'],sources:[source(first.candidates[0])],rules:[{id:'m',name:'规则',text:'abc',test:'check',state:'已实现',result:'未验证',file,method:'Restore'}]})
 const initial=await save(first)
 assert.ok(initial.ok,JSON.stringify(initial.error))
 const verify=(state,note,operationId)=>save(state,{verification:{itemId:'i',ruleId:'m',operationId,evidenceKey:state.library.items[0].rules[0].evidenceKey,result:'静态检查通过',note}})
 return {read,save,code,verify,project,w,publish,row,source,initial}
}
test('01-B: verification event accepts first fresh evidence, rejects stale/reused evidence, retries once',async()=>{
 const {read,verify,code,initial,project}=await mechanismFixture()
 const old=await verify(initial,'十八','op18')
 assert.equal(old.library.items[0].rules[0].result,'静态检查通过')
 await code(19)
 const changed=await read()
 assert.equal(changed.library.items[0].rules[0].result,'待重验')
 assert.equal((await verify(changed,'十八','op19')).ok,false)
 const saved=await verify(changed,'十九','op19')
 assert.ok(saved.ok,JSON.stringify(saved.error))
 assert.deepEqual((await verify(changed,'十九','op19')).event,saved.event)
 const fresh=await read(),rule=fresh.library.items[0].rules[0]
 assert.equal(rule.result,'静态检查通过')
 assert.equal(rule.note,'十九')
 assert.equal(rule.checkedAt,saved.event.at)
 assert.equal(rule.history[0].note,'十八')
 assert.equal((await readRecord(project,'design','mechanism-library')).events.length,2)
 await code(20)
 assert.equal((await verify(fresh,'旧版本','op20')).ok,false)
})
test('01-A: same-document anchors reconnect without revalidating unchanged content',async()=>{
 const {read,save,verify,w,publish,row,initial}=await mechanismFixture()
 initial.library.ignored=[initial.candidates[0].legacyId]
 const checked=await verify(await save(initial),'原始验证','confirm')
 w.items=[row('A','r-214'),row('A','r-216'),row('B','b')]
 await publish()
 const pending=await read(),item=pending.library.items[0],s=item.sources[0]
 assert.equal(s.status,'待续接')
 assert.equal(pending.candidates.filter(c=>!c.ignored&&!c.bound).length,3)
 assert.throws(()=>sourceDecision(pending.library,item.id,s.sourceId,'续接',pending.candidates[2]))
 const library=sourceDecision(pending.library,item.id,s.sourceId,'续接',pending.candidates[0])
 const result=await save({...pending,library})
 assert.ok(result.ok,JSON.stringify(result.error))
 const after=await read(),x=after.library.items[0]
 assert.equal(after.candidates.filter(c=>c.bound).length,1)
 assert.equal(x.sources[0].anchors[0].designId,'r-018')
 assert.equal(x.sources[0].designId,'r-214')
 assert.equal(x.rules[0].result,'静态检查通过')
 assert.equal(x.rules[0].verifiedKey,checked.library.items[0].rules[0].verifiedKey)
 assert.deepEqual(x.sharedGroupIds,['B','C'])
})
test('01-C: explicit legacy migration preserves snapshot and never promotes a shared group',async()=>{
 const {project,read,save}=await mechanismFixture()
 const old=await readRecord(project,'design','mechanism-library')
 old.version=1
 delete old.library.items[0].primaryGroupId
 delete old.library.items[0].sharedGroupIds
 await writeRecord(project,'design','mechanism-library',old)
 const preview=await read()
 assert.ok(preview.migration)
 assert.equal((await save(preview)).ok,false)
 assert.deepEqual(await readRecord(project,'design','mechanism-library'),old)
 preview.library.groups.shift()
 preview.library.items[0].primaryGroupId=null
 const migrated=await save(preview,{migrate:true})
 assert.ok(migrated.ok,JSON.stringify(migrated.error))
 const record=await readRecord(project,'design','mechanism-library')
 assert.equal(record.version,2)
 assert.deepEqual(await readRecord(project,'design',record.migration.backup),old)
 const state=await read(),item=state.library.items[0]
 assert.equal(item.primaryGroupId,null)
 assert.deepEqual(item.sharedGroupIds,['B','C'])
 item.primaryGroupId='B'
 item.sharedGroupIds=['C']
 assert.equal((await save(state)).ok,true)
 assert.deepEqual((await read()).library.items[0].sharedGroupIds,['C'])
})
test('06: partial results do not mark deletions, archives isolate documents and restore scoped exceptions',async()=>{
 const {initial,save,source,w,publish,read}=await mechanismFixture()
 const x=initial.library.items[0]
 x.sources.push({...source(initial.candidates[1]),sourceId:'second'})
 x.rules.push({id:'exception',name:'特例',scope:'长剑',sourceId:'second',state:'待复核',text:'仅长剑',test:'检查'})
 assert.equal((await save(initial)).ok,true)
 w.docs[1].content='修订后'
 w.docs[1].partial=true
 await publish()
 assert.equal((await read()).library.items[0].sources[1].status,'待核对')
 w.docs[1].partial=false
 w.docs[1].recognitionComplete=true
 await publish()
 let state=await read()
 assert.equal(state.library.items[0].sources[1].status,'删段')
 const apply=async(id,action)=>{
  state=await save({...state,library:sourceDecision(state.library,'i',id,action)})
  assert.ok(state.ok,JSON.stringify(state.error))
  return state.library.items[0]
 }
 const a=await apply('second','归档')
 assert.equal(a.sources[0].docId,'A')
 assert.equal(a.needsSourceReview,false)
 assert.equal(a.rules.length,1)
 const empty=await apply(a.sources[0].sourceId,'归档')
 assert.equal(empty.needsSourceReview,true)
 assert.equal(empty.sources.length,0)
 const restored=await apply('second','恢复')
 assert.equal(restored.rules[1].scope,'长剑')
 assert.equal(restored.rules[1].state,'待复核')
 assert.equal((await read()).library.items[0].sourceDecisions.length,3)
})

test('06: unchanged text with a shifted line keeps evidence and a revision chain',async()=>{
 const {initial,verify,w,publish,read,save}=await mechanismFixture()
 const checked=await verify(initial,'旧记录','one')
 w.docs[0].content='标题\n'+w.docs[0].content
 w.items[0].line=2
 await publish()
 const next=await read(),item=next.library.items[0],s=item.sources[0]
 assert.equal(s.line,2)
 assert.equal(s.status,'有效')
 assert.equal(s.anchors[0].revision,checked.library.items[0].sources[0].revision)
 assert.equal(item.rules[0].result,'静态检查通过')
 assert.equal((await save(next)).ok,true)
 const again=await read()
 assert.equal(again.library.items[0].sources[0].anchors.length,1)
 again.library.items[0].sources=[]
 assert.equal((await save(again)).ok,false)
})
test('01-B: item writes cannot fabricate a pass or remove history',async()=>{
 const {initial,read,save,verify}=await mechanismFixture()
 const item=initial.library.items[0]
 Object.assign(item.rules[0],{result:'游戏验证通过',note:'伪造',history:[{note:'伪造'}]})
 const after=await save(initial)
 assert.equal(after.library.items[0].rules[0].result,'未验证')
 assert.deepEqual(after.library.items[0].rules[0].history,[])
 const checked=await verify(await read(),'首次核对','op')
 checked.library.items[0].values={field:0}
 const changed=await save(checked)
 assert.equal(changed.library.items[0].rules[0].result,'待重验')
 assert.equal(changed.library.items[0].rules[0].history[0].note,'首次核对')
})

test('01-B: lifecycle dependencies follow actors and rules across groups, excluding unrelated edits',async()=>{
 const {initial,save,verify}=await mechanismFixture()
 const other={id:'remote',name:'跨组机制',lifecycle:{steps:[],transitions:[]}}
 initial.library.groups.push(other)
 let state=await verify(await save(initial),'建立基线','base')
 const edit=async life=>{
  state.library.groups.at(-1).lifecycle=life
  state=await save(state)
  assert.ok(state.ok,JSON.stringify(state.error))
  return state.library.items[0].rules[0].result
 }
 assert.equal(await edit({steps:[{actor:'unrelated'}]}),'静态检查通过')
 for(const [index,entry] of [{steps:[{actor:'i'}]},{steps:[{ruleId:'m'}]},{transitions:[{ruleId:'m'}]}].entries()){
  assert.equal(await edit(entry),'待重验')
  state=await verify(state,'验证跨组引用 '+index,'linked'+index)
  const key=Object.keys(entry)[0]
  assert.equal(await edit({[key]:[{...entry[key][0],condition:'新条件'}]}),'待重验')
  state=await verify(state,'重新验证 '+index,'recheck'+index)
  await edit({steps:[],transitions:[]})
  state=await verify(state,'重置跨组引用 '+index,'clear'+index)
 }
})
