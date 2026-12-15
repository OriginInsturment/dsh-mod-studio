import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {checkAnswers} from '../src/ai-document.mjs'
import {reviewRows,resolveRow} from '../src/shell/review-model.mjs'
import {sourceRange} from '../src/shell/design-model.mjs'
import {reviewSession,acceptInspection,reviewSummary,chooseReview,ExtractionReview} from '../src/shell/extraction-review.mjs'

const entry=(kind,name,line,end=line,fields=[])=>({kind,name,line,end,parts:[],fields})
const card=(name,line,end,fields)=>entry('cards',name,line,end,fields)
const cost=line=>({key:'cost',value:'1',line})
function fixture(content,entries){
  const doc={id:'a',category:'设计',title:'草稿',content}
  const [{parsed,message}]=checkAnswers([doc],{items:entries},false,true)
  assert.equal(parsed?.items.length,entries.length,message)
  const batch={id:'batch',seq:2,source:'model',docIds:['a'],items:parsed.items}
  return {workspace:{docs:[doc]},batch}
}
const definition=card('打击',4,5,[cost(5)])
const deck='初始卡组\n打击×4\n初始卡牌\n打击\n1费 攻击'

test('前置升级约束和生成对象的跨句、被动与括号声明',()=>{
  for(const text of ['生成一张碎片。碎片不入池。','生成一张碎片（此卡不入池）。','获得一张碎片并加入手牌。','碎片由本卡生成。']){
    const [owner,target]=reviewRows(shards(text))
    assert.equal(owner.status,'pending',text)
    assert.equal(target.status,'design',text)
    assert.equal(!!target.poolCandidate,!text.includes('不入池'),text)
  }
  const ctx=fixture('升级途径：商店\n初始遗物：铜环\n初始升级遗物：金环',[entry('relics','铜环',2),entry('relics','金环',3)])
  assert.ok(reviewRows(ctx).every(row=>!row.upgradeKey&&!row.relations.upgradeEvent))
})
test('遗物后的独立机制不影响途径判定，否定说明仍阻断',()=>{
  for(const [line,expected] of [['特殊UI',true],['非第二幕先古升级',false]]){
    const ctx=fixture('初始遗物：铜环\n初始升级遗物：金环\n'+line+'\n强化：升级后倍率提高',[entry('relics','铜环',1),entry('relics','金环',2),entry('mechanism',line,3,4)])
    assert.equal(!!reviewRows(ctx)[0].upgradeKey,expected)
  }
})
test('数量行与完整定义合并，采用定义行的标识、费用和两处依据，不代选角色',()=>{
  const ctx=fixture(deck,[card('打击',2),definition])
  const rows=reviewRows(ctx)
  assert.equal(rows.length,1)
  const [row]=rows
  assert.equal(row.id,ctx.batch.items[1].id)
  assert.deepEqual(row.mergedIds,[ctx.batch.items[0].id])
  assert.equal(row.relations.starterLine,2)
  const {values,preset}=resolveRow(row)
  assert.equal(values.starterCount,4)
  assert.equal(values.cost,1)
  assert.equal(values.rarity,'Basic')
  assert.equal(values.damage,'')
  assert.equal(preset.starter,false)
})
test('跨角色、重名定义与冲突份数保留来源选择，不合计',()=>{
  for(const [text,list] of [
    [deck.replace('初始卡牌','角色：骑士'),[card('打击',2),definition]],
    [deck+'\n打击\n1费',[card('打击',2),definition,card('打击',6,7,[cost(7)])]],
    [deck.replace('打击×4','打击×4，打击×3'),[card('打击',2),definition]]
  ]){
    const rows=reviewRows(fixture(text,list))
    assert.equal(rows.length,list.length)
    assert.ok(rows.every(r=>r.status==='blocked'&&!r.mergedIds))
  }
})
function pair(suffix=''){
  return fixture('初始遗物：铜环\n初始升级遗物：金环'+suffix,[
    entry('relics','铜环',1),entry('relics','金环',2)])
}
test('先古升级途径不默认，原文否定、替代、疑问排除建议，明示保留出处',()=>{
  for(const line of ['不是通过第二幕先古事件升级','第二幕先古事件不会升级','升级途径：商店','第二幕先古事件升级？','不在第2幕先古事件中升级']){
    const rows=reviewRows(pair('\n'+line))
    assert.ok(rows.every(r=>!r.relations?.upgradeEvent&&!r.relations?.upgradeCandidate),line)
  }
  const [plain]=reviewRows(pair())
  assert.equal(plain.relations.upgradeEvent,undefined)
  assert.equal(plain.relations.upgradeCandidate,true)
  assert.equal(resolveRow(plain,{ancient:true}).relations.upgradeEvent.basis,'convention')
  const [explicit]=reviewRows(pair('\n升级途径：第二幕先古事件'))
  assert.equal(explicit.relations.upgradeEvent.basis,'explicit')
  assert.equal(explicit.relations.upgradeEvent.line,3)
})
test('生成对象不继承稀有度，来源牌仍保留分组，例外不误填',()=>{
  for(const text of ['将一张【碎片】加入手牌。','生成一张碎片。','变化为「碎片」。','事件奖励：碎片']){
    const ctx=fixture('普通卡牌\n折光\n'+text+'\n碎片\n1费 技能',[card('折光',2,3),card('碎片',4,5,[cost(5)])])
    const [source,target]=reviewRows(ctx)
    assert.equal(resolveRow(source).values.rarity,'Common')
    assert.equal(target.relations?.originLine,3,text)
    assert.equal(target.fields.some(f=>f.key==='rarity'&&f.provided),false)
    assert.equal(resolveRow(target).action,'design')
  }
})
test('中文结论可定位多段来源，公式不识别时保留原文且不执行',async()=>{
  const {InsightReview,insightSource}=await import('../src/shell/insight-review.mjs')
  const doc={id:'a',content:'条件行\n\n效果行'}
  const item={docId:'a',insights:[
    {kind:'rule',text:'合并说明',lines:[1,3],origin:'inferred',target:'角色'},
    {kind:'formula',text:'window.alert(1)',lines:[3],origin:'explicit',target:''}
  ]}
  const markup=renderToStaticMarkup(createElement(InsightReview,{doc,item,onSource:()=>{}}))
  assert.match(markup,/合并说明/)
  assert.match(markup,/AI 推断/)
  assert.match(markup,/第 1 行/)
  assert.match(markup,/第 3 行/)
  assert.match(markup,/未试算/)
  assert.match(markup,/window\.alert\(1\)/)
  assert.deepEqual(sourceRange(doc,insightSource(doc,3)),{start:5,end:8})
})

const open=ctx=>{
  const session=reviewSession({},'fixture')
  session.w=ctx.workspace
  const rows=reviewRows(ctx)
  const slot=acceptInspection(session,{batch:ctx.batch,rows,token:'one'})
  const panel=()=>renderToStaticMarkup(createElement(ExtractionReview,{session,ctx:{state:{root:'fixture'}},onSource:()=>{}}))
  return {session,rows,slot,panel}
}
test('勾选本组升级只需一次，刷新保留选择，依据变化则失效',()=>{
  const ctx=pair()
  const {session,rows,slot,panel}=open(ctx)
  assert.match(panel(),/确认本组遗物通过第二幕先古事件升级/)
  assert.equal(reviewSummary(slot).decisions.length,2)
  chooseReview(slot,rows[0].id,{ancient:true})
  chooseReview(slot,rows[1].id,{mode:'new'})
  acceptInspection(session,{batch:ctx.batch,rows:reviewRows(ctx),token:'two'})
  assert.ok(reviewSummary(slot).decisions.every(d=>d.ancient===true))
  chooseReview(slot,rows[1].id,{ancient:false})
  assert.ok(reviewSummary(slot).decisions.every(d=>!d.ancient))
  chooseReview(slot,rows[0].id,{ancient:true})
  const changed=pair('\n不通过第二幕先古事件升级')
  session.w=changed.workspace
  acceptInspection(session,{batch:changed.batch,rows:reviewRows(changed),token:'three'})
  assert.equal(slot.choices.size,0)
  assert.doesNotMatch(panel(),/确认本组遗物/)
  assert.equal(resolveRow(slot.rows[0],{ancient:true}).action,'skip')
})
test('已确认约定限本对，缺失或变化的依据不能复用',()=>{
  const ctx=pair()
  const [row]=reviewRows(ctx)
  ctx.workspace.items=[{...row.item,id:row.designId,recognitionRelations:resolveRow(row,{ancient:true}).relations}]
  assert.ok(reviewRows(ctx).every(r=>r.relations.upgradeEvent?.basis==='convention'))
  for(const project of [{root:'same',project:{modId:'Other'}},{root:'elsewhere'}])
    assert.ok(reviewRows({...ctx,...project}).every(r=>!r.relations.upgradeEvent))
  ctx.workspace.docs[0].content+='\n升级途径：商店'
  assert.ok(reviewRows(ctx).every(r=>!r.relations.upgradeEvent&&!r.relations.upgradeCandidate))
})
test('同名状态转换、卡牌自身描述及其他同名前缀不作为生成牌依据',()=>{
  for(const [text,entries] of [
    ['普通卡牌\n暮色\n将敌人的余光转变为暮色\n暮色',[card('暮色',2,3),entry('powers','暮色',4)]],
    ['普通卡牌\n暮色\n把目标的旧状态变为暮色',[card('暮色',2,3)]],
    ['普通卡牌\n暮色\n朝霞\n变为暮色\n暮色',[card('暮色',2),card('朝霞',3,4),entry('powers','暮色',5)]],
    ['普通卡牌\n暮色\n朝霞\n生成一张暮色之光',[card('暮色',2),card('朝霞',3,4)]]
  ]){
    const [review]=reviewRows(fixture(text,entries))
    assert.equal(review.relations?.originLine,undefined,text)
    assert.equal(resolveRow(review).values.rarity,'Common',text)
  }
})
test('生成来源默认仅设计，勾选后只转待补全，原文明示不入池时不能越过确认',()=>{
  for(const suffix of ['','\n不会加入奖励卡池','\n不入池']){
    const ctx=fixture('普通卡牌\n星辰\n生成一张碎片。\n碎片\n1费 技能'+suffix,[
      card('星辰',2,3),card('碎片',4,suffix?6:5,[cost(5)])])
    const {rows,slot,panel}=open(ctx)
    const [normal,row]=rows
    slot.focus=row.id
    assert.equal(resolveRow(row).action,'design')
    assert.equal(resolveRow(normal,{poolConfirmed:true}).action,'skip')
    if(suffix){
      assert.doesNotMatch(panel(),/确认可入池/)
      assert.equal(resolveRow(row,{poolConfirmed:true}).action,'skip')
      continue
    }
    assert.match(panel(),/确认可入池/)
    chooseReview(slot,row.id,{poolConfirmed:true})
    const {result}=reviewSummary(slot).rows[1]
    assert.equal(result.action,'pending')
    assert.equal(result.values.cost,1)
    assert.equal(result.values.rarity,'')
    assert.equal(result.preset.pool,'')
    chooseReview(slot,row.id,{poolConfirmed:false})
    assert.equal(reviewSummary(slot).rows[1].result.action,'design')
  }
})
test('原文只写不入池时，分组也不能补稀有度',()=>{
  const ctx=fixture('普通卡牌\n云朵\n不进卡池',[card('云朵',2,3)])
  const [row]=reviewRows(ctx)
  assert.equal(row.item.modelEvidence.fields.length,0)
  assert.equal(resolveRow(row).action,'design')
  assert.equal(resolveRow(row,{poolConfirmed:true}).action,'skip')
})
test('复核页面显示并搜索经校验的玩法问题，切换筛选保留已选项',()=>{
  const ctx=fixture('岩石\n破冰\n固定值 12\n若未结冰则跳过',[
    card('岩石',1),
    {...card('破冰',2,3),insights:[
      {kind:'question',text:'消耗结冰层数吗？',lines:[2,4],origin:'inferred',target:''},
      {kind:'formula',text:'12 + 2 × 数量',lines:[3],origin:'explicit',target:''}
    ]}
  ])
  const {rows,slot,panel}=open(ctx)
  assert.equal(slot.focus,rows[1].id)
  assert.match(panel(),/玩法说明.*消耗结冰层数吗？.*第 4 行.*算术试算/s)
  chooseReview(slot,rows[0].id,{checked:false})
  slot.query='结冰层数'
  assert.deepEqual(reviewSummary(slot).visible.map(r=>r.name),['破冰'])
  slot.query=''
  assert.deepEqual(reviewSummary(slot).decisions.map(r=>r.id),[rows[1].id])
})
test('复提时原稿不再含数量，保留待补全手改 7 份',()=>{
  const start=fixture(deck,[card('打击',2),definition])
  const [row]=reviewRows(start)
  const {values,preset,relations}=resolveRow(row)
  const next=fixture('初始卡牌\n打击\n1费 攻击',[card('打击',2,3,[cost(3)])])
  const {kind,name,docId}=row.item
  next.workspace.items=[{...row.item,id:row.designId,recognitionRelations:relations}]
  next.ledger={
    pending:[{id:'temp',kind,name,designId:row.designId,item:row.item,values:{...values,starterCount:7},
      preset:{...preset,starterCount:7,uid:'temp'}}],
    bindings:[{kind,name,docId,designId:row.designId,uid:'temp',className:preset.className,base:values,seq:1}]
  }
  const [fresh]=reviewRows(next)
  assert.equal(fresh.status,'evidence')
  assert.equal(resolveRow(fresh).values.starterCount,7)
})

const shards=text=>fixture('普通卡牌\n星辰\n'+text+'\n碎片\n1费 技能',[
  card('星辰',2,3),card('碎片',4,5,[cost(5)])])
test('来源牌的生成句只限制目标入池，手牌带有所有者时仍可定位',()=>{
  for(const text of ['生成一张碎片（不入池）。','将一张碎片加入你的手牌','生成一张【碎片】（不加入卡池）']){
    const [source,target]=reviewRows(shards(text))
    assert.equal(resolveRow(source).values.rarity,'Common',text)
    assert.equal(target.relations?.originLine,3,text)
    assert.equal(resolveRow(target,{poolConfirmed:true}).action,text.includes('不')?'skip':'pending')
  }
})
test('稿件总则及拆成机制的否定语句同样阻止先古约定',()=>{
  const ban='本模组不使用第二幕先古事件升级'
  const first='初始遗物：铜环',second='初始升级遗物：金环'
  const one=n=>entry('relics','铜环',n),two=n=>entry('relics','金环',n)
  for(const [text,items] of [
    [[ban,first,second],[one(2),two(3)]],
    [[first,'升级规则','不使用第二幕先古事件升级',second],[one(1),entry('mechanism','升级规则',2,3),two(4)]]
  ]){
    const rows=reviewRows(fixture(text.join('\n'),items)).filter(r=>r.kind==='relics')
    assert.ok(rows.every(row=>!row.upgradeKey&&!row.relations.upgradeEvent))
    assert.ok(rows.every(row=>resolveRow(row,{ancient:true}).action==='skip'))
  }
})
test('编号角色和带括号角色隔离卡组及遗物',()=>{
  for(const role of ['角色二：乙','角色A','【角色B】','## 角色 2：乙']){
    const ctx=fixture('角色一：甲\n初始卡组\n打击×4\n'+role+'\n打击\n1费 攻击',
      [card('打击',3),card('打击',5,6,[cost(6)])])
    assert.equal(reviewRows(ctx).length,2,role)
    const relic=fixture('初始遗物：铜环\n'+role+'\n初始升级遗物：金环',
      [entry('relics','铜环',1),entry('relics','金环',3)])
    assert.ok(reviewRows(relic).every(r=>!r.relations?.upgradeFrom&&!r.relations?.upgradeTo),role)
  }
})
function repeat(ctx,row,decision,patch={}){
  const {values,preset,relations}=resolveRow(row,decision)
  const {kind,name,designId,item:{docId}}=row
  const uid=preset?'temp':null
  ctx.workspace.items=[{...row.item,id:designId,recognitionRelations:relations}]
  ctx.ledger={
    pending:!preset?[]:[{id:uid,kind,name,designId,item:row.item,values:{...values,...patch},preset:{...preset,...patch,uid}}],
    bindings:[{kind,name,docId,designId,uid,className:preset?.className||'',base:values,seq:1,choices:decision}]
  }
  return reviewRows(ctx).find(r=>r.id===row.id)
}
test('只存设计后可重提确认，转待补全后复用同稿绑定、确认和手填费用',()=>{
  const ctx=shards('生成一张碎片')
  const [,first]=reviewRows(ctx)
  const second=repeat(ctx,first,{})
  assert.equal(resolveRow(second,{poolConfirmed:true}).action,'pending')
  const third=repeat(ctx,second,{poolConfirmed:true},{cost:7})
  assert.equal(third.targetUid,'temp')
  assert.equal(third.status,'same')
  assert.equal(resolveRow(third).values.cost,7)
  assert.equal(resolveRow(third,{mode:'new'}).values.cost,1)
  assert.equal(resolveRow(third,{mode:'new'}).relations.poolConfirmation,third.poolKey)
  assert.equal(resolveRow(third,{poolConfirmed:true}).action,'skip')
  assert.equal(reviewRows({...ctx,root:'changed'})[1].status,'blocked')
  ctx.workspace.docs[0].content+='\n新段落'
  assert.equal(reviewRows(ctx)[1].status,'blocked')
})
test('先古确认和保留、采用新版可组合，显式取舍不会被仅更新依据覆盖',()=>{
  const ctx=pair(),[first]=reviewRows(ctx)
  const next=repeat(ctx,first,{},{rarity:'Rare'})
  assert.equal(next.status,'same')
  const retain=resolveRow(next,{ancient:true,mode:'old'})
  assert.equal(retain.action,'evidence')
  assert.equal(retain.relations.upgradeEvent.basis,'convention')
  const adopt=resolveRow(next,{ancient:true,mode:'new'})
  assert.equal(adopt.action,'pending')
  assert.equal(adopt.values.rarity,'Starter')
  assert.equal(adopt.relations.upgradeEvent.basis,'convention')
})
