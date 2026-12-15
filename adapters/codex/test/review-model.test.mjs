import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDesignText } from '../../../design.js'
import { fromRules } from '../src/shell/design-model.mjs'
import { reviewRows, resolveRow, pendingFields, resolvePending } from '../src/shell/review-model.mjs'

function sample(content, extras={}) {
  const doc={id:'d',title:'稿',category:'设计',content}
  const {candidates}=parseDesignText(content)
  const items=fromRules(doc,candidates)
  return {workspace:{docs:[doc],items:[]},batch:{id:'batch',seq:2,items,docIds:['d']},...extras}
}
const dawn=(cost='2',extra='效果：造成 10 点伤害。')=>
  '## 卡牌\n### 晨光一击\n类名：Dawn\n类型：攻击\n费用：'+cost+'\n'+extra
const old={className:'Dawn',uid:'uid',title:'晨光一击',type:'Attack',cost:1,damage:8,hasAttack:true,upgradeDamage:4,starter:true,pool:'Private',enabled:false}
const binding={kind:'cards',className:'Dawn',name:'晨光一击',uid:'uid',docId:'d',designId:'stable',seq:1,base:{cost:1,damage:6}}
const state=(draft=old,bind=binding)=>({drafts:{cards:[draft]},ledger:{bindings:[bind]}})
const inspect=(text,extras)=>reviewRows(sample(text,extras))[0]
const tuple=({preset:x})=>[x.cost,x.damage,x.damage+x.upgradeDamage]

test('曾保留本地值后仅磁盘再次变化，其他字段更新不能吞掉新的差异',()=>{
  const file='Dawn.cs'
  const observations={damage:{value:8,doc:6,code:8,file}}
  const row=inspect(dawn('2','效果：造成 6 点伤害。'),{...state(old,{...binding,observations}),
    codeByUid:new Map([['uid',{file,values:{damage:12,cost:1}}]])})
  assert.deepEqual(resolveRow(row).conflicts,['伤害'])
  assert.equal(resolveRow(row,{choices:{damage:'old'}}).preset.damage,8)
})
test('重识别只采纳已核实的磁盘数值，未提及的升级终值不变',()=>{
  const compare=(disk,doc=dawn(),draft={...old,damage:6})=>inspect(doc,{...state(draft),
    codeByUid:new Map([['uid',disk]])})
  const row=compare({file:'Dawn.cs',values:{damage:12,cost:1}})
  assert.equal(row.status,'conflict')
  assert.deepEqual(resolveRow(row).conflicts,['伤害'])
  for(const [choice,damage] of [['old',6],['new',10],['code',12]]){
    const result=resolveRow(row,{choices:{damage:choice}})
    assert.deepEqual(tuple(result),[2,damage,10])
  }
  const unknown=compare({reason:'无法核实声明',values:{}})
  assert.deepEqual(resolveRow(unknown).conflicts,['费用','伤害'])
  assert.equal(resolveRow(unknown,{choices:{damage:'code'}}).action,'skip')
  assert.equal(resolveRow(unknown,{mode:'old'}).action,'keep')
  const omitted=compare({file:'Dawn.cs',values:{damage:12,cost:1}},dawn('2',''))
  assert.deepEqual(tuple(resolveRow(omitted)),[2,6,10])
  assert.equal(resolveRow(omitted,{choices:{damage:'code'}}).action,'skip')
  const same=compare({file:'Dawn.cs',values:{damage:10,cost:1}})
  assert.deepEqual(tuple(resolveRow(same)),[2,10,10])
  const diverged=compare({file:'Dawn.cs',values:{damage:12,cost:1}},dawn('1'),{...old,damage:10})
  assert.equal(diverged.status,'conflict')
  assert.equal(resolveRow(diverged,{choices:{damage:'old'}}).action,'keep')
})

const light='初光 x3\n初始，魔法：光\n打击\n1费 1FP\n造成3点伤害\n//升级3=>5'
const silent='静默\n初始，技能，防护\n保留\n0费1FP\n抽牌'
const plainText='基础：\n'+light+'\n\n'+silent+'\n'
function aiCard(name,line,excerpt,fields){
  return {id:name,docId:'d',kind:'cards',name,line,excerpt,status:'待确认',
    candidate:{kind:'cards',name,ready:false,fields:{name,...fields},preset:{}}}
}
function aiCards(content,items,extras={}){
  const seed=sample(content,extras)
  Object.assign(seed.batch,{source:'ai',items})
  return reviewRows(seed)
}

test('纯文本卡按实录名称和行号复核，保留 0 费，不将数量、FP、打击或升级注释转成导入字段',()=>{
  const first=aiCard('初光',2,light+'\n\n',{cost:1,fpCost:1,type:'攻击',className:'Guessed',effect:'造成3点伤害',upgrade:'伤害+2'})
  const second=aiCard('静默',9,silent,{type:'技能',cost:'0',fpCost:1})
  for(const content of [plainText,plainText.replaceAll('\n','\r\n')]){
    const rows=aiCards(content,[first,second])
    assert.deepEqual(rows.map(r=>r.status),['pending','pending'])
    const [a,b]=rows.map(r=>resolveRow(r,{mode:'new'}))
    assert.deepEqual([a.action,b.action],['pending','pending'])
    assert.deepEqual([a.values.cost,b.values.cost],[1,0])
    assert.deepEqual([a.values.type,b.values.type],['','Skill'])
    for(const r of [a,b]){
      assert.ok(r.missing.includes('类名'))
      assert.equal(r.values.className,'')
      assert.equal(r.values.damage,'')
      assert.equal(r.values.upgradeDamage,'')
      assert.equal(r.preset.fpCost,undefined)
      assert.equal(r.preset.starter,false)
    }
  }
})

test('纯文本卡不接受跨段、缺行、同名冒认、正文提及和与 Markdown 归属冲突的来源',()=>{
  const item=aiCard('初光',2,light,{cost:1})
  for(const [content,patch] of [
    [plainText,{line:9}],[plainText,{excerpt:light+'\n\n静默'}],
    [plainText,{excerpt:'初光 x3\n初始，魔法：光\n打击'}],
    [plainText,{name:'晨光',aliases:['初光'],candidate:null}],
    [plainText,{kind:'relics',candidate:null}],
    [plainText+'\n'+light.replace('1费','2费'),{}],
    [light+'\n'+light,{line:1}],
    [light+'\n'+light,{line:7}],
    ['基础：\n说明：参考'+light,{}],
    [dawn()+'\n'+light,{line:7}],
    [dawn().replace('晨光一击','初光')+'\n'+light,{line:7}],
    ['基础：\n'+light+'\n最大生命：80',{excerpt:light+'\n最大生命：80'}],
    [plainText,{candidate:{...item.candidate,fields:{name:'静默',cost:1}}}],
  ]){
    const [row]=aiCards(content,[{...item,...patch}])
    assert.equal(row.status,'blocked',content)
    assert.equal(resolveRow(row,{mode:'new'}).action,'skip')
  }
})

test('相邻纯文本卡各取各的费用；有类名也不直接创建消耗特殊资源的正式预设',()=>{
  const a='薄雾×3\n普通，攻击，水\n2费，\n造成5点伤害'
  const b='静默\n初始，技能，防护\n0费1FP\n类名：StillShield\n抽牌'
  const input=[aiCard('薄雾',1,a,{cost:2,type:'攻击'}),aiCard('静默',5,b,{cost:0,type:'技能',className:'StillShield'})]
  const rows=aiCards(a+'\n'+b,input)
  assert.deepEqual(rows.map(row=>row.status),['pending','pending'])
  const results=rows.map(row=>resolveRow(row,{mode:'new'}))
  assert.deepEqual(results.map(r=>[r.action,r.values.cost,r.values.className]),[['pending',2,''],['pending',0,'StillShield']])
  const [mismatch]=aiCards(a,[aiCard('薄雾',1,a,{cost:3,type:'攻击'})])
  assert.equal(resolveRow(mismatch).values.cost,'')
})

test('纯文本卡必须提供一致的候选名称，fields 内可省略重复名称但不能矛盾',()=>{
  const item=aiCard('静默',1,silent,{cost:'0',type:'技能'})
  const inspect=candidate=>aiCards(silent,[{...item,candidate}])[0]
  const {name,...unnamed}=item.candidate
  for(const candidate of [unnamed,{...unnamed,name:''},{...unnamed,name:'春晓'}])
    assert.equal(inspect(candidate).status,'blocked')
  const fields={type:'技能',cost:'0'}
  assert.equal(inspect({...item.candidate,fields}).status,'pending')
  for(const name of ['春晓','',null])
    assert.equal(inspect({...item.candidate,fields:{...fields,name}}).status,'blocked')
})

test('纯文本类名必须由 AI 字段与原文共同核实，原文单方声明不能补进候选或绑定',()=>{
  const text=silent+'\n类名：StillShield'
  const make=fields=>aiCard('静默',1,text,{cost:0,type:'技能',...fields})
  for(const claim of [{},{className:'Other'},{className:['StillShield']}]){
    const item=make(claim)
    item.candidate.preset.className='StillShield'
    const [row]=aiCards(text,[item])
    assert.equal(row.status,'pending')
    assert.equal(row.className,'')
    assert.equal(row.fields.find(f=>f.key==='className').provided,false)
    const saved=resolveRow(row,{mode:'new'})
    assert.equal(saved.values.className,'')
    assert.equal(saved.preset.className,undefined)
    assert.ok(saved.missing.includes('类名'))
  }
  assert.equal(aiCards(text,[{...make({}),className:'StillShield'}])[0].status,'blocked')
  assert.equal(aiCards(text,[make({})],{project:{cards:[{className:'StillShield'}]}})[0].status,'blocked')
  const checked=resolveRow(aiCards(text,[make({className:'StillShield'})])[0])
  assert.equal(checked.values.className,'StillShield')
  assert.equal(checked.action,'pending')
})

test('纯文本摘录不得借用下一条卡牌名声明的类名，即使 AI 提供了该类名',()=>{
  const own='静默\n初始，技能\n0费1FP'
  const text=own+'\n卡牌名：春晓\n类名：Spring'
  const card=excerpt=>aiCard('静默',1,excerpt,{type:'技能',cost:'0',className:'Spring'})
  assert.equal(aiCards(text,[card(text)])[0].status,'blocked')
  const saved=resolveRow(aiCards(text,[card(own)])[0])
  assert.deepEqual([saved.action,saved.values.className],['pending',''])
})

test('纯文本卡允许卡名前的缩进，但不覆盖文档中明确的其他类别，空证据不生成待补全记录',()=>{
  const item=aiCard('静默',2,silent,{cost:'0',fpCost:'1',type:'技能'})
  assert.equal(aiCards('## 卡牌\n  '+silent,[item])[0].status,'pending')
  for(const heading of ['## 遗物','## 状态','## Potions']){
    assert.equal(aiCards(heading+'\n'+silent,[item])[0].status,'blocked',heading)
  }
  const unverified=aiCard('静默',1,silent,{cost:'1',fpCost:'1',type:'攻击'})
  assert.equal(aiCards(silent,[unverified])[0].status,'blocked')
})

test('前条名称声明和 Markdown 不能从相邻纯文本卡借用类名，保留 Markdown 自身明确字段',()=>{
  const other='静默\n初始，技能，防护\n0费1FP\n类名：StillShield'
  const mixed='名称：初光\n类型：攻击\n费用：1\n'+other
  const claim=aiCard('初光',1,mixed,{type:'攻击',cost:'1',className:'StillShield'})
  assert.equal(aiCards(mixed,[claim])[0].status,'blocked')
  const [row]=reviewRows(sample(dawn('2','效果：造成 10 点伤害。')+'\n'+other))
  const result=resolveRow(row)
  assert.equal(result.action,'create')
  assert.equal(result.preset.className,'Dawn')
  assert.equal(result.preset.cost,2)
})

test('纯文本不能覆盖同名或已绑定的正式卡；缺类名的待补全卡可凭完整绑定原位复核',()=>{
  const item=aiCard('静默',1,silent,{cost:0,type:'技能'})
  const base={...binding,name:'静默',base:{cost:1,type:'Skill'}}
  const draft={...old,title:'静默',type:'Skill',fpCost:3}
  const inspect=extras=>aiCards(silent,[item],extras)[0]
  for(const data of [{drafts:{cards:[draft]},targets:{静默:'uid'}},state(draft,base)]){
    const row=inspect(data)
    assert.equal(row.status,'blocked')
    assert.equal(resolveRow(row,{mode:'new'}).action,'skip')
  }
  const bind={...base,className:undefined}
  const entry={id:'uid',kind:'cards',designId:'stable',name:'静默',item,values:{type:'Skill',cost:1,className:''},
    preset:{title:'静默',uid:'uid',type:'Skill',cost:1}}
  const recheck=(pending,ref=bind)=>inspect({ledger:{pending:[pending],bindings:[ref]}})
  const result=resolveRow(recheck(entry))
  assert.deepEqual([result.action,result.preset?.uid,result.values.cost],['pending','uid',0])
  assert.equal(recheck({...entry,values:{...entry.values,cost:3}}).status,'conflict')
  assert.equal(recheck({...entry,designId:'other'}).status,'blocked')
  assert.equal(recheck({...entry,item:{...item,docId:'other'}}).status,'blocked')
  assert.equal(recheck(entry,base).status,'blocked')
  assert.equal(recheck(entry,{...bind,seq:3}).status,'blocked')
})

test('三方取舍按升级终值比较；不覆盖 UID、资源池、启用状态和起始项',()=>{
  const row=inspect(dawn(),state())
  assert.equal(row.status,'conflict')
  assert.equal(row.designId,'stable')
  assert.equal(resolveRow(row).action,'skip')
  const chosen=resolveRow(row,{choices:{damage:'old'}})
  assert.equal(chosen.action,'update')
  assert.deepEqual(tuple(chosen),[2,8,12])
  const all=resolveRow(row,{mode:'new'})
  assert.deepEqual(tuple(all),[2,10,12])
  for(const k of ['uid','starter','pool','enabled'])assert.equal(all.preset[k],old[k])
  assert.deepEqual(tuple({preset:old}),[1,8,12])
  assert.equal(resolveRow(row,{mode:'old'}).action,'keep')
  assert.equal(resolveRow(row,{preset:{cost:8}}).action,'skip')
  assert.equal(resolveRow(row,{mode:'new',targetUid:'other'}).action,'skip')
})

test('空白费用不以解析器默认值填充，0 与 X 明确可用',()=>{
  for(const cost of ['', '   ', '0', 'X','x','-1','1.5','未决定']){
    const result=resolveRow(inspect(dawn(cost)))
    if(/^(0|x)$/i.test(cost)){
      assert.equal(result.action,'create')
      assert.equal(result.preset.costX,cost!=='0')
      assert.equal(result.values.cost,cost==='0'?0:'X')
    }else{
      assert.equal(result.action,'pending')
      assert.ok(result.missing.includes('费用'))
      assert.equal(result.values.cost,'')
      assert.equal(result.preset.cost,null)
    }
  }
})

test('保留后基线为被拒绝的本次提取值；取消勾选不等于保留',()=>{
  const x={...old,damage:6}
  const row=inspect(dawn('1'),state(x))
  assert.equal(row.status,'change')
  assert.equal(resolveRow(row,{choices:{damage:'old'}}).action,'keep')
  const after=inspect(dawn('1'),state(x,{...binding,base:{cost:1,damage:10}}))
  assert.equal(after.status,'same')
  assert.equal(resolveRow(after).action,'skip')
  assert.equal(resolveRow(after).values.damage,6)
  assert.equal(inspect(dawn('1'),state(x,{...binding,base:{}})).status,'conflict')
})

test('缺项不清空；仅凭 AI fields、effects 或 preset 不能补证据',()=>{
  const seed=sample(dawn('',''))
  const item=seed.batch.items[0]
  item.candidate.fields.cost=5
  item.candidate.effects=[{action:'damage',amount:100}]
  Object.assign(item.candidate.preset,{damage:100,cost:5,pool:'Hijack',starter:true})
  const result=resolveRow(reviewRows(seed)[0])
  assert.equal(result.action,'pending')
  assert.equal(result.values.damage,'')
  assert.notEqual(result.preset.pool,'Hijack')
  assert.equal(result.values.cost,'')
  const retained=resolveRow(inspect(dawn('',''),state()),{mode:'new'})
  assert.deepEqual(tuple(retained),[1,8,12])
})

test('首次关联须显式选择；删除、改名、占用及过期批次阻断',()=>{
  const seed=sample(dawn(),{drafts:{cards:[old]}})
  const [row]=reviewRows(seed)
  assert.equal(row.status,'blocked')
  assert.deepEqual(row.targets.map(x=>x.uid),['uid'])
  assert.equal(reviewRows({...seed,targets:{[row.id]:'uid'}})[0].status,'conflict')
  for(const extras of [
    {ledger:{bindings:[binding]}},state({...old,className:'Renamed'}),
    state(old,{...binding,seq:3}),{project:{cards:[{className:'dawn'}]}},
    {scan:{items:[{className:'dawn'}]}},{buffers:[{kind:'cards',value:old}]},
    {...state(),buffers:[{kind:'cards',value:{...old,className:'Other'}}]}
  ])assert.equal(inspect(dawn(),extras).status,'blocked')
  seed.workspace.docs[0].content='正文已修改'
  assert.equal(reviewRows(seed)[0].status,'blocked')
})

test('同名不同类分开，重复组不能静默选第一件；已处理可重开',()=>{
  const seed=sample(dawn()+'\n## 状态\n### 晨光一击\n类名：Morning\n描述：发光')
  const rows=reviewRows(seed)
  assert.deepEqual(rows.map(x=>x.status),['new','new'])
  assert.notEqual(rows[0].designId,rows[1].designId)
  assert.equal(reviewRows({...seed,ledger:{processed:[{id:rows[0].id,batchId:'batch',action:'create'}]}})[0].status,'finished')
  const repeated=sample(dawn()+'\n'+dawn())
  repeated.batch.duplicateDocs=['d']
  assert.equal(reviewRows(repeated)[0].status,'blocked')
  const doc={...seed.workspace.docs[0],id:'e',content:dawn().replace('Dawn','dAWN')}
  seed.workspace.docs.push(doc)
  seed.batch.docIds.push('e')
  seed.batch.items.push(...fromRules(doc,parseDesignText(doc.content).candidates))
  assert.ok(reviewRows(seed).filter(x=>x.kind==='cards').every(x=>x.status==='blocked'))
})

test('另一宿主只留下设计索引时，规则或 AI 不得清除生成牌或人工标记',()=>{
  for(const mark of [{generated:true},{status:'人工实现'}]){
    const seed=sample(dawn())
    seed.workspace.items.push({id:'shared',name:'晨光一击',kind:'cards',docId:'d',...mark})
    const row=reviewRows(seed)[0]
    assert.equal(row.status,'blocked')
    assert.match(row.reason,/仅设计/)
    assert.equal(resolveRow(row,{mode:'new'}).action,'skip')
  }
})

test('AI 提取只阻断原文中实际重复的两行，不影响同类型其他候选',()=>{
  const seed=sample(dawn()+'\n'+dawn().replace('Dawn','dAWN').replace('晨光一击','再击')+'\n'+dawn().replace('Dawn','Lunar').replace('晨光一击','月光'))
  seed.batch.source='ai'
  seed.batch.items.splice(1,0,{id:'again',docId:'d',kind:'cards',name:'再击',line:8,excerpt:'### 再击\n类名：dAWN'})
  const rows=reviewRows(seed)
  assert.deepEqual(rows.map(r=>r.status),['blocked','blocked','new'])
  for(const r of rows.slice(0,2))assert.match(r.reason,/第 8 行/)
})

test('待补全原位更新，补齐仍须内容页另行保存；补填严格校验',()=>{
  const row=inspect(dawn(''))
  const {values,preset,missing}=resolveRow(row)
  const entry={id:'p',name:row.name,item:row.item,kind:'cards',designId:row.designId,values,preset:{...preset,uid:'p'},missing}
  assert.ok(pendingFields(entry).some(f=>f.key==='cost'&&f.type==='cost'&&f.required))
  assert.deepEqual(resolvePending(entry,{cost:'0'}).missing,[])
  assert.equal(resolvePending(entry,{cost:'X'}).preset.costX,true)
  assert.ok(resolvePending(entry,{cost:' '}).missing.includes('费用'))
  for(const patch of [{cost:-1},{type:'bad'},{uid:'other'},{starter:true},{cost:false},{cost:'1.2'}])
    assert.throws(()=>resolvePending(entry,patch))
  const bind={...binding,uid:'p',designId:row.designId,base:{damage:10}}
  const filled=resolveRow(inspect(dawn(),{ledger:{bindings:[bind],pending:[entry]}}))
  assert.equal(filled.action,'pending')
  assert.equal(filled.preset.uid,'p')
  assert.deepEqual(filled.missing,[])
  const done=inspect(dawn(),{ledger:{bindings:[bind],pending:[entry],processed:[
    {batchId:'batch',id:row.id,designId:row.designId,action:'pending'}]}})
  assert.equal(done.status,'finished')
  assert.equal(done.pendingId,'p')
  assert.equal(resolveRow(done).action,'skip')
})

test('仅设计与正式预设的关联不能混用，新条目不能伪造保留决定',()=>{
  const seed=sample(dawn(),state())
  seed.batch.items[0].generated=true
  assert.equal(reviewRows(seed)[0].status,'blocked')
  assert.equal(resolveRow(inspect(dawn()),{choices:{cost:'old'}}).action,'skip')
})

test('七类真实解析均可分发；新角色不替换激活角色；仅设计不创建预设',()=>{
  const texts=[
    dawn(),'## 角色\n### 游侠\n类名：Hero\n最大生命：77\n初始金币：0',
    '## 遗物\n### 玉环\n类名：Jade\n稀有度：普通\n效果：每回合开始抽 1 张牌',
    '## 药水\n### 露水\n类名：Dew\n稀有度：普通\n效果：回复 5 点生命',
    '## 状态\n### 霜\n类名：Frost\n描述：每回合触发',
    '## 事件\n### 石碑\n类名：Stone\n描述：一块石碑\n选项：阅读：获得 3 金币',
    '## 附魔\n### 星\n类名：Star\n描述：发光\n显示数值：否']
  const active={title:'旧角色',className:'OldHero',uid:'hero'}
  const drafts={character:active,characters:[active]}
  const rows=reviewRows(sample(texts.join('\n'),{drafts}))
  assert.equal(rows.length,7)
  for(const row of rows)assert.equal(resolveRow(row).action,'create',row.kind)
  assert.equal(drafts.character,active)
  assert.equal(drafts.characters.length,1)
  assert.equal(resolveRow(rows[1]).preset.startingGold,0)
  assert.equal(resolveRow(rows[2]).preset.value,1)
  assert.equal(resolveRow(rows[3]).preset.heal,5)
  assert.equal(resolveRow(rows[6]).preset.showAmount,false)
  for(const kind of ['mechanism','monsterRule','monster','ancient','orb','cards']){
    const seed=sample(dawn())
    seed.batch.items[0]={...seed.batch.items[0],kind,candidate:undefined,generated:kind==='cards'}
    assert.equal(resolveRow(reviewRows(seed)[0]).action,'design')
  }
})

test('激活角色同 UID 副本不允许覆盖；非激活预设保留原池',()=>{
  const text='## 角色\n### 游侠\n类名：Hero\n最大生命：88\n初始金币：0'
  const hero={title:'游侠',uid:'h',className:'Hero',maxHp:77,startingGold:0,cardPool:'SpecialPool'}
  const bind={...binding,uid:'h',name:'游侠',className:'Hero',kind:'character',base:{maxHp:77}}
  const args={drafts:{character:hero,characters:[hero]},ledger:{bindings:[bind]}}
  assert.equal(inspect(text,args).status,'blocked')
  args.drafts.character=null
  const result=resolveRow(inspect(text,args))
  assert.equal(result.action,'update')
  assert.deepEqual(result.preset,{...hero,maxHp:88})
})

test('文档表格明确 0 和 X；仅摘录同数字的伤害不能充当费用',()=>{
  const table='## 卡牌\n|名称|类型|费用|类名|\n|---|---|---|---|\n|甲|攻击|0|Zero|\n|乙|技能|X|Special|'
  assert.deepEqual(reviewRows(sample(table)).map(r=>resolveRow(r).values.cost),[0,'X'])
  const seed=sample('## 卡牌\n### 晨光一击\n类名：Dawn\n类型：攻击\n效果：造成 2 点伤害。\n费用：2')
  seed.batch.items[0].excerpt=seed.batch.items[0].excerpt.split('\n费用')[0]
  assert.equal(resolveRow(reviewRows(seed)[0]).values.cost,'')
})

test('事件分支作为完整组，不用解析器临时 UID 判定内容变化',()=>{
  const text='## 事件\n### 石碑\n类名：Stone\n描述：一块石碑\n选项：阅读：获得 3 金币'
  const row=inspect(text)
  const first=resolveRow(row)
  const preset={...first.preset,uid:'event'}
  const base=Object.fromEntries(row.fields.filter(f=>f.provided).map(f=>[f.key,f.incoming]))
  const bind={...binding,kind:'events',uid:'event',name:'石碑',className:'Stone',base}
  const extras={drafts:{events:[preset]},ledger:{bindings:[bind]}}
  assert.equal(inspect(text,extras).status,'same')
  assert.equal(inspect(text.replace('3 金币','4 金币'),extras).status,'change')
  const entry={id:'test',kind:'events',name:'石碑',values:first.values}
  const stages=structuredClone(first.values.stages)
  stages[0].options[0].target='MISSING'
  assert.throws(()=>resolvePending(entry,{stages}),/页面与选项/)
})

test('升级增量、明确终值、X 费联动和非法合并',()=>{
  for(const [upgrade,expected] of [['伤害 +3，费用 -1',[13,1]],['造成 12 点伤害，费用降至 0',[12,0]]]){
    const r=resolveRow(inspect(dawn()+'\n升级：'+upgrade))
    assert.deepEqual([r.values.upgradeDamage,r.values.costUpgrade],expected)
    assert.equal(r.preset.upgradeDamage,expected[0]-10)
  }
  const free=resolveRow(inspect(dawn('X'),state({...old,costUpgrade:-1})),{mode:'new'})
  assert.equal(free.preset.costX,true)
  assert.equal(free.preset.costUpgrade,0)
  const invalid=resolveRow(inspect(dawn('2','效果：造成 13 点伤害。'),state()),{mode:'new'})
  assert.equal(invalid.action,'skip')
  assert.match(invalid.reason,/升级/)
})

test('摘录从字段中途开始时不能把正文中提到的其他物品冒充为原条目',()=>{
  const seed=sample('## 卡牌\n### 火花\n类名：Spark\n类型：攻击\n费用：1\n描述：参考晨光一击')
  const [item]=seed.batch.items
  item.excerpt=item.excerpt.split('\n').slice(1).join('\n')
  item.line=3
  item.name=item.candidate.name='晨光一击'
  assert.equal(reviewRows(seed)[0].status,'blocked')
  item.name=item.candidate.name='火花'
  item.alias='晨光一击'
  item.kind=item.candidate.kind='powers'
  assert.equal(reviewRows(seed)[0].status,'blocked')
})

test('事件摘录截在选项后面，只更新选项，不经分支替换旧正文',()=>{
  const text='## 事件\n### 石碑\n类名：Stone\n选项：阅读：获得 3 金币\n描述：旧正文'
  const first=inspect(text)
  const preset={...resolveRow(first).preset,uid:'event'}
  const base=Object.fromEntries(first.fields.filter(f=>f.provided).map(f=>[f.key,f.incoming]))
  const bind={...binding,kind:'events',uid:'event',name:'石碑',className:'Stone',base}
  const seed=sample(text.replace('3 金币','4 金币').replace('旧正文','未摘录新正文'),
    {drafts:{events:[preset]},ledger:{bindings:[bind]}})
  const [item]=seed.batch.items
  item.excerpt=item.excerpt.split('\n描述：')[0]
  const [row]=reviewRows(seed),updated=resolveRow(row,{mode:'new'})
  assert.equal(updated.action,'update')
  assert.equal(updated.preset.description,'旧正文')
  assert.equal(updated.preset.stages[0].description,'旧正文')
  assert.equal(updated.preset.stages[0].options[0].description,'获得 4 金币')
  assert.doesNotMatch(JSON.stringify(row.fields),/未摘录新正文/)
})

test('否定、条件或不确定句型不可转换成确定伤害',()=>{
  for(const text of ['不会造成 10 点伤害','可能造成 10 点伤害','造成 10 点伤害或抽 1 张牌','如果满足条件，造成 10 点伤害','造成 10 点伤害（待定）']){
    const row=inspect(dawn('2','效果：'+text))
    assert.ok(!row.fields.find(f=>f.key==='damage')?.provided,text)
  }
})
test('每个状态数量必须由该动作自身明确给出，不能靠 1 或其他动作的数值',()=>{
  const relic=resolveRow(inspect('## 遗物\n### 玉环\n类名：Jade\n稀有度：普通\n效果：每回合开始施加虚弱'))
  assert.notEqual(relic.action,'create')
  assert.ok(!relic.values.value)
  const row=inspect(dawn('2','效果：获得 1 点格挡，施加虚弱'))
  assert.equal(resolveRow(row).action,'skip')
  assert.equal(row.fields.find(f=>f.key==='block').incoming,1)
  assert.equal(row.fields.find(f=>f.key==='powers').provided,false)
  const clear=resolveRow(inspect(dawn('2','效果：获得 1 点格挡，施加 2 层虚弱')))
  assert.equal(clear.values.powers[0].amount,2)
  const shield=resolveRow(inspect('## 遗物\n### 玉环\n类名：Jade\n稀有度：普通\n时机：回合开始\n效果：获得 2 点格挡'))
  assert.equal(shield.preset.value,2)
})
test('升级备选不能取首项，明确的群体目标不能退回单体',()=>{
  const amb=resolveRow(inspect(dawn()+'\n升级：伤害 +3 或 +5'))
  assert.ok(!amb.values.upgradeDamage)
  const group=resolveRow(inspect(dawn('2','效果：对所有敌人造成 10 点伤害。')))
  assert.equal(group.preset.target,'AllEnemies')
  assert.equal(group.preset.damage,10)
  const clash=resolveRow(inspect(dawn('2','目标：任意敌人\n效果：对所有敌人造成 10 点伤害。')))
  assert.notEqual(clash.action,'create')
})

test('药水同值不叠加，冲突量不能自动生成',()=>{
  const potion='## 药水\n### 露水\n类名：Dew\n稀有度：普通\n回复：5\n效果：回复 5 点生命'
  const r=resolveRow(inspect(potion))
  assert.equal(r.action,'create')
  assert.equal(r.preset.heal,5)
  const conflict=resolveRow(inspect(potion.replace('回复：5','回复：7')))
  assert.notEqual(conflict.action,'create')
  assert.ok(!conflict.values.heal)
})

test('非结构化来源只接受明确标题或名称字段，不按描述中的提及认领',()=>{
  const body='类名：Spark\n类型：攻击\n费用：2\n描述：和晨光一击配合。\n效果：造成 7 点伤害。'
  function fallback(prefix,excerpt=prefix+body){
    const seed=sample('## 卡牌\n### 晨光一击\n'+body)
    seed.workspace.docs[0].content=prefix+body
    Object.assign(seed.batch.items[0],{line:excerpt===body?2:1,excerpt})
    return reviewRows(seed)[0]
  }
  assert.equal(fallback('## 火花的资料\n').status,'blocked')
  assert.equal(fallback('## 火花的资料\n',body).status,'blocked')
  assert.equal(fallback('').status,'blocked')
  assert.equal(fallback('## 晨光一击\n').status,'new')
  assert.equal(fallback('名称：晨光一击\n').status,'new')
})

test('明确 0 次不可回退成一次；明确 1 次是证据，省略次数不覆盖现值',()=>{
  const row=times=>inspect(dawn('2','效果：造成 10 点伤害 '+times+' 次'))
  assert.equal(row(0).status,'blocked')
  assert.equal(row('零').status,'blocked')
  for(const [input,value] of [[1,1],['一',1],[3,3]]){
    const r=row(input)
    assert.equal(r.fields.find(f=>f.key==='hits').provided,true)
    assert.equal(resolveRow(r).preset.hits,value)
  }
  const unchanged=inspect(dawn(),state({...old,hits:3}))
  assert.equal(unchanged.fields.find(f=>f.key==='hits').provided,false)
  assert.equal(resolveRow(unchanged,{mode:'new'}).preset.hits,3)
})

test('遗物主效果只能对自身施加状态，不能把敌方目标交给自身效果',()=>{
  const relic=effect=>inspect('## 遗物\n### 玉环\n类名：Jade\n稀有度：普通\n效果：每回合开始'+effect)
  for(const who of ['所有敌人','一名敌人','任意玩家']){
    const row=relic('对'+who+'施加 2 层虚弱')
    assert.equal(row.status,'blocked')
    assert.equal(resolveRow(row,{mode:'new'}).action,'skip')
  }
  assert.equal(resolveRow(relic('对自身施加 2 层力量')).preset.effect,'power')
})

test('升级句可以重述已有的 1 或多次攻击，不能臆测或改变攻击次数',()=>{
  const row=(before,after)=>inspect(dawn('2','效果：造成 10 点伤害'+before+'\n升级：造成 12 点伤害'+after))
  for(const [before,after,hits] of [[' 1 次',' 1 次',1],[' 两 次',' 2 次',2],[' 3 次','',3]]){
    const result=resolveRow(row(before,after))
    assert.equal(result.action,'create')
    assert.equal(result.preset.hits,hits)
    assert.equal(result.preset.upgradeDamage,2)
  }
  assert.equal(row('',' 1 次').status,'blocked')
  assert.equal(row(' 1 次',' 2 次').status,'blocked')
})

test('下一条名称声明后的类别不与当前摘录冲突',()=>{
  const body='类名：Spark\n类型：攻击\n费用：2\n描述：流光。'
  const seed=sample('## 卡牌\n### 火花\n'+body)
  const excerpt='名称：火花\n'+body
  Object.assign(seed.batch.items[0],{line:1,excerpt})
  seed.workspace.docs[0].content=excerpt+'\n名称：余烬\n类名：Ember\n类型：增益\n描述：余烬'
  assert.equal(reviewRows(seed)[0].status,'new')
})

test('兜底标题下明确的类别字段不能被 AI 改作另一类别，即使 AI 省略了该字段',()=>{
  const seed=sample('## 状态\n### 晨光一击\n类名：Dawn\n描述：获得力量')
  const [item]=seed.batch.items
  for(const marker of ['类型：攻击','类型：Attack','费用：0','最大生命：80','使用方式：随时','显示数值：否','选项：离开：无']){
    const content='## 晨光一击\n类名：Dawn\n描述：获得力量\n'+marker
    seed.workspace.docs[0].content=content
    Object.assign(item,{line:1,excerpt:content})
    assert.equal(reviewRows(seed)[0].status,'blocked',marker)
    item.excerpt=content.split('\n').slice(0,-1).join('\n')
    assert.equal(reviewRows(seed)[0].status,'blocked','摘录外：'+marker)
  }
  const content='## 晨光一击\n类名：Dawn\n描述：获得力量\n类型：增益'
  seed.workspace.docs[0].content=item.excerpt=content
  assert.equal(reviewRows(seed)[0].status,'new')
})
