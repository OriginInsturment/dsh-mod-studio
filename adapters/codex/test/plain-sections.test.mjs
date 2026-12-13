import test from 'node:test'
import assert from 'node:assert/strict'
import {instantItems} from '../src/shell/instant-items.mjs'
import {liveOutline} from '../src/shell/live-outline.mjs'
import {reviewRows,resolveRow,resolvePending} from '../src/shell/review-model.mjs'
import {sourceRange,designDigest} from '../src/shell/design-model.mjs'
import {routeEvent} from '../src/shell/review-pending.mjs'
import {workflowFixture} from './fixtures.mjs'

const event=['清风事件链：','第一层 ？','访客：','一封信到了。','分支一： A.读信','B.离开','A继续：','对话：一阵风吹来。','','第二层：？','邀请：','分支一： A.加入','B.拒绝','火堆','闲谈：','获得遗物：墨水','第三层： ？','盟约','分支一： A.签字','B.略过','奖励：印章','','82','路边小屋','第二次 ？','分支1： A.询问','B.绕路','分支2： A=） a.追问','b.放弃'].join('\r\n')
const hero='旅人\n初始血量70\n初始金币 99\n初始能量4/4\n初始FP 3/3\n装备机制\n装备获取：\n探险时获得物品。\n属性机制与补正\n每个属性上限为十。\n异常机制\n血痕 对怪物造成伤害\n异常值100\n附魔\n日蚀 增加X点伤害'
const doc=(content,id='one')=>({id,content,title:'随手记',category:'设计'})
const docs=[doc(event),doc(hero,'two')]
function review(docs){
  const workspace={version:1,docs,items:[]}
  const batch={...instantItems(docs),source:'local',seq:1,docIds:docs.map(d=>d.id)}
  return {workspace,batch,rows:reviewRows({workspace,batch})}
}

test('chain anchor, nested jumps and independent event preserve exact physical ranges in CRLF',()=>{
  const [chain,other]=liveOutline(docs[0])
  assert.equal(chain?.name,'清风事件链')
  assert.deepEqual(chain.parts.map(p=>p.name),['访客','邀请','闲谈','盟约'])
  assert.equal(other.name,'路边小屋')
  const text=event.replaceAll('\r\n','\n')
  for(const row of [chain,...chain.parts,other]){
    assert.equal(text.slice(row.start,row.end),row.excerpt)
    assert.deepEqual(sourceRange(docs[0],row),{start:row.start,end:row.end})
  }
  assert.doesNotMatch(chain.parts[0].excerpt,/第二层|邀请/)
  assert.doesNotMatch(chain.excerpt,/82|小屋/)
  assert.equal(chain.parts[1].line,11)
})

test('two events total, character fields and design-only mechanisms; no inferred class or transition',()=>{
  const {rows}=review(docs)
  assert.deepEqual(rows.map(r=>[r.name,r.status]),[['清风事件链','pending'],['路边小屋','pending'],['旅人','pending'],
    ['装备机制','design'],['属性机制与补正','design'],['异常机制','design'],['血痕','pending'],['日蚀','pending']])
  const role=resolveRow(rows[2]).values
  assert.deepEqual([role.maxHp,role.startingGold,role.className],[70,99,''])
  assert.deepEqual(rows[2].item.notes,['能量 4/4','FP 3/3'])
  const chain=resolveRow(rows[0])
  assert.deepEqual(chain.values.stages.map(s=>s.title),['访客','邀请','闲谈','盟约'])
  assert.equal(chain.values.stages[0].options[0].target,'')
  assert.match(chain.values.stages[0].options[0].description,/一阵风/)
  assert.ok(chain.missing.includes('阶段去向'))
  assert.equal(chain.values.description,'一封信到了。')
})

test('skip examples and non-design content, keep neighboring Markdown and repeated stage jumps separate',()=>{
  const content=['~~~',hero,'~~~','## 卡牌','### 碎光','类型：技能','类名：Spark','费用：1','## 备注','',event].join('\n')
  const draft=doc(content)
  const {rows}=review([draft,{...docs[1],category:'废案'},{...docs[0],id:'r',referenceOnly:true}])
  assert.deepEqual(rows.map(r=>r.name),['碎光','清风事件链','路边小屋'])
  const repeated=liveOutline(doc(event.replace('邀请：','访客：')))[0]
  assert.notEqual(repeated.parts[0].id,repeated.parts[1].id)
  assert.notEqual(repeated.parts[0].start,repeated.parts[1].start)
})

test('event source, including branch contents, must be verified again before review',()=>{
  const {workspace,batch}=review([docs[0]])
  batch.items[0].eventParts[0].choices[0].text='替换文本'
  assert.equal(reviewRows({workspace,batch})[0].status,'blocked')
})

test('a continuation cannot consume a character or an unrelated footer in the same document',()=>{
  const scene='星河事件链：\n第一层 ？\n相遇：\n分支一： A.留宿\nB.退出\nA继续：归还'
  const person='旅人\n初始血量70\n初始金币99\n装备机制\n获得物品。\n附魔\n雷电 增伤'
  for(const body of [[person,scene],[scene,person]]){
    const {rows}=review([doc(body.join('\n\n')+'\n\n下一篇\n作者 张三\n版本 草稿')])
    assert.deepEqual(rows.map(r=>r.name).sort(),['星河事件链','旅人','装备机制','雷电'].sort())
    assert.doesNotMatch(rows.find(r=>r.kind==='events').item.excerpt,/初始血量/)
  }
  assert.deepEqual(review([doc('## 示例\n'+person)]).rows,[])
})

test('explicit declarations and option aliases reach review rather than just the outline',()=>{
  for(const start of ['事件：小屋\n分支：','小屋\n第二次？\n选项：','## 事件\n### 小屋\n分支一：']){
    const {rows}=review([doc(start+'A.看\nB.停')])
    assert.equal(rows.length,1)
    assert.equal(resolveRow(rows[0]).values.stages[0].options.length,2)
  }
  for(const title of ['角色：行者','姓名：行者','## 角色\n### 行者']){
    const {rows}=review([doc(title+'\n初始血量70\n初始金币99')])
    assert.equal(rows.length,1)
    assert.equal(resolveRow(rows[0]).values.maxHp,70)
  }
})

test('confirmed event draft keeps all stages and refuses completion until destinations are supplied',async()=>{
  const fixture=await workflowFixture()
  const run=(action,payload={})=>fixture.host.dispatch(action,{projectRoot:fixture.project,...payload})
  const ok=async(...args)=>{
    const {body}=await run(...args)
    assert.equal(body.ok,true,body.error?.message)
    return body
  }
  const {workspace}=review(docs)
  await ok('project-design-save',{kind:'design',name:'workspace',value:workspace})
  const ask={local:true,docIds:['one'],designDigest:await designDigest(workspace,['one'])}
  const {token,rows}=await ok('review-inspect',ask)
  assert.equal(rows.length,2)
  assert.deepEqual((await ok('review-state')).pending,[])
  const request={token,decisions:[{id:rows[0].id}]}
  assert.equal((await run('review-apply',request)).body.ok,false)
  const {pending:[entry]}=await ok('review-apply',{...request,confirm:true})
  assert.equal(entry.preset.stages.length,4)
  assert.equal(entry.preset.stages[0].description,'一封信到了。')
  const patch={className:'BreezeStory'}
  const start={patch,pendingId:entry.id,revision:entry.revision,confirm:true}
  assert.equal((await run('review-complete',start)).body.ok,false)
  const progressReply=await ok('review-progress',start)
  start.revision=progressReply.entry.revision
  const again=await ok('review-inspect',ask)
  assert.equal(again.rows[0].targetUid,entry.id)
  assert.equal(again.rows[0].status,'same',again.rows[0].reason)
  const first=entry.values.stages
  let stages=routeEvent(first,0,0,'STEP_2')
  assert.equal(first[0].options[0].target,'')
  assert.equal(stages[0].options[0].target,'STEP_2')
  const progress=resolvePending(entry,{stages})
  assert.ok(progress.missing.includes('阶段去向'))
  const bad=structuredClone(stages)
  bad[0].options[0].target='UNKNOWN'
  assert.throws(()=>resolvePending(entry,{stages:bad}),/页面与选项/)
  for(const [i,j,target] of [[0,1,'END'],[1,0,'STEP_3'],[1,1,'END'],[2,0,'STEP_4'],[3,0,'END'],[3,1,'END']])
    stages=routeEvent(stages,i,j,target)
  assert.deepEqual(resolvePending(entry,{...patch,stages}).missing,[])
  const saved=await ok('review-complete',{...start,patch:{...patch,stages}})
  const event=saved.drafts.events.find(e=>e.className==='BreezeStory')
  assert.deepEqual(event.stages.slice(0,4).map(s=>s.title),['访客','邀请','闲谈','盟约'])
  assert.equal(event.stages.at(-1).terminal,true)
})

test('unfinished or unreachable stages cannot become a formal event, loops with an exit can',()=>{
  const {rows:[row]}=review([docs[0]])
  const values=resolveRow(row).values
  const entry={item:row.item,kind:'events',name:row.name,values}
  const check=stages=>resolvePending(entry,{stages,className:'TestStory'}).missing
  let stages=values.stages.slice(0,2)
  for(const [i,j,target] of [[0,0,'STEP_2'],[0,1,'STEP_2'],[1,0,'INITIAL'],[1,1,'INITIAL']])
    stages=routeEvent(stages,i,j,target)
  assert.ok(check(stages).includes('阶段出口'))
  stages=routeEvent(stages,1,1,'END')
  assert.deepEqual(check(stages),[])
  stages=routeEvent(routeEvent(stages,0,0,'END'),0,1,'END')
  assert.ok(check(stages).includes('未连接的阶段'))
})

test('typed templates retain all explicit class, gender, description and option fields',()=>{
  const {rows:[well,hero]}=review([
    doc('## 事件\n### 古井\n选项：花费三枚金币；掉头就走\n类名：Well\n描述：看到井了'),
    doc('## 角色\n### 旅人\n初始金币：99\n初始血量：70\n类名：Traveller\n性别：男','r')
  ])
  const event=resolveRow(well).values,person=resolveRow(hero).values
  assert.equal(event.className,'Well')
  assert.equal(event.description,'看到井了')
  assert.equal(event.stages[0].options.length,2)
  assert.equal(event.stages[0].options[0].target,'')
  assert.equal(well.status,'pending')
  const normal=review([doc('## 事件\n### 古井\n选项：阅读：获得 3 金币；离开：无\n类名：Well\n描述：看到井了')])
  assert.equal(normal.rows[0].status,'new')
  assert.deepEqual(resolveRow(normal.rows[0]).values.stages[0].options.map(o=>o.title),['阅读','离开'])
  assert.equal(person.className,'Traveller')
  assert.equal(person.gender,'Masculine')
})
