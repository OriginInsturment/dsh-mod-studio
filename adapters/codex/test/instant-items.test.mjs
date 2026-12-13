import test from 'node:test'
import assert from 'node:assert/strict'
import {instantItems} from '../src/shell/instant-items.mjs'
import {reviewRows,resolveRow} from '../src/shell/review-model.mjs'

const doc=(content,id='a')=>Object.freeze({id,title:'稿件'+id,category:'设计',content})
function inspect(...docs){
  const batch={id:'local',seq:1,docIds:docs.map(d=>d.id),...instantItems(Object.freeze(docs))}
  return {batch,rows:reviewRows({workspace:{docs,items:[]},batch})}
}

test('七类规则走真实复核；0 是明确值，空费用保留为待补全',()=>{
  const first='### 零星\n类名：Spark\n费用：0\n类型：技能\n效果：抽 1 张牌'
  const second='### 微光\n类名：Glow\n费用：\n类型：技能'
  const text=['## 卡牌',first,second,
    '## 角色\n### 行者\n类名：Walker\n最大生命：65\n初始金币：0',
    '## 遗物\n### 铜铃\n类名：Bell\n稀有度：普通\n效果：每回合开始抽 1 张牌',
    '## 状态\n### 露\n类名：Mist\n描述：回合开始触发',
    '## 药水\n### 甘泉\n类名：Spring\n稀有度：普通\n效果：回复 4 点生命',
    '## 事件\n### 洞穴\n类名：Cave\n描述：前方一片漆黑',
    '## 附魔\n### 闪光\n类名：Flash\n描述：亮起','## 备注\n不要带入附魔'].join('\n')
  const {rows}=inspect(doc(text.replaceAll('\n','\r\n')))
  assert.deepEqual(rows.map(r=>[r.kind,r.status]),[
    ['cards','new'],['cards','pending'],['character','new'],['relics','new'],
    ['powers','new'],['potions','new'],['events','new'],['enchantments','new']
  ])
  assert.deepEqual(rows.slice(0,2).map(r=>r.item.excerpt),[first,second])
  assert.equal(rows.at(-1).item.excerpt,'### 闪光\n类名：Flash\n描述：亮起')
  assert.equal(resolveRow(rows[0]).values.cost,0)
  assert.equal(resolveRow(rows[1]).values.cost,'')
  assert.ok(resolveRow(rows[1]).missing.includes('费用'))
  assert.equal(resolveRow(rows[2]).values.startingGold,0)
})

test('混合稿依原文顺序显示，仅设计标题不产生预设，勾选次序不改变条目编号',()=>{
  const a=doc('## 机制\n### 蓄力\n触发条件：回合结束\n## 卡牌\n### 余晖\n费用：1\n## 怪物：小狼\n## 怪物规则：夜行')
  const b=doc('## 先古\n### 遗民\n## 充能球\n### 露珠\n## 备注\n只提到怪物：小狼','b')
  const {rows}=inspect(a,b)
  assert.deepEqual(rows.map(r=>[r.kind,r.name,resolveRow(r).action]),[
    ['mechanism','蓄力','design'],['cards','余晖','pending'],['monster','小狼','design'],
    ['monsterRule','夜行','design'],['ancient','遗民','design'],['orb','露珠','design']
  ])
  assert.equal(rows[1].item.excerpt,'### 余晖\n费用：1')
  assert.equal(rows[0].item.excerpt,'### 蓄力\n触发条件：回合结束')
  assert.ok(rows.filter(r=>r.kind!=='cards').every(r=>!r.item.candidate))
  const ids=rows.map(r=>r.id)
  assert.equal(new Set(ids).size,6)
  assert.deepEqual(instantItems([b,a]).items.map(i=>i.id),[...ids.slice(4),...ids.slice(0,4)])
})

test('纯文本卡只取实录字段，保留整段来源，0 费、有类名也只能待补全',()=>{
  const a='初光 x3\n初始，魔法：光\n打击\n1费 1FP\n造成3点伤害\n//升级3=>5'
  const b='秋叶\n普通，技能，风\n0费1FP\n类名：Leaf'
  const {rows}=inspect(doc(['基础：',a,b,'## 遗物','### 铁环'].join('\n')))
  assert.deepEqual(rows.map(r=>[r.name,r.status]),[['初光','pending'],['秋叶','pending'],['铁环','pending']])
  assert.deepEqual(rows.slice(0,2).map(r=>r.item.excerpt),[a,b])
  const results=rows.slice(0,2).map(r=>resolveRow(r,{mode:'new'}))
  assert.deepEqual(results.map(({action,values:v})=>[action,v.cost,v.className,v.type,v.damage,v.upgradeDamage]),[
    ['pending',1,'','','',''],['pending',0,'Leaf','Skill','','']
  ])
})

test('保留解析器的重复类名警告，不把跳过的标题拼入前项；同名不同类名须选来源',()=>{
  const a='### 早春\n类名：Spring\n费用：1'
  const text=['## 卡牌',a,'### 晚春\n类名：spring','### 落雪\n类名：Snow','### 落雪\n类名：Flake'].join('\n')
  const {batch,rows}=inspect(doc(text))
  assert.match(batch.warnings.join('\n'),/稿件a.*第 5 行.*晚春.*类名重复/)
  assert.deepEqual(rows.map(r=>[r.name,r.status]),[['早春','blocked'],['落雪','blocked'],['落雪','blocked']])
  assert.equal(rows[0].item.excerpt,a)
  assert.equal(rows[1].sources.length,2)
  assert.notEqual(rows[1].id,rows[2].id)
})

test('表格行和紧凑列表各自限定摘录，不提取示例代码、占位名称或仅引用稿',()=>{
  const table='| 星火 | 0 | 技能 |'
  const bullet='- 小壶：回复 3 点生命'
  const text=['## 卡牌','| 名称 | 费用 | 类型 |','| --- | --- | --- |',table,'| | 2 | 技能 |',
    '## 药水',bullet,'## 备注','~~~md','## 遗物','### 代码示例','~~~'].join('\n')
  const {items}=instantItems([doc(text),{...doc('## 事件\n### 引用','b'),referenceOnly:true}])
  assert.deepEqual(items.map(i=>[i.name,i.excerpt]),[['星火',table],['小壶',bullet]])
  assert.deepEqual(instantItems([]),{items:[],warnings:[]})
})

test('规则允许的标点和同级标题保留，但围栏示例与说明列表不作为条目',()=>{
  const a='### 惊喜！\n类名：Surprise\n类型：技能\n费用：0'
  const b='### 晨光\n类名：Dawn\n类型：技能\n费用：1'
  const text=['### 卡牌',a,b,'## 机制','- 回合开始，检查层数','机制：回响','## 备注',
    '~~~~md','## 卡牌',a.replace('Surprise','InCode'),'~~~',b.replace('Dawn','AlsoInCode'),'~~~~'].join('\n')
  const {rows}=inspect(doc(text))
  assert.deepEqual(rows.map(r=>[r.name,r.status,r.item.excerpt]),[
    ['惊喜！','new',a],['晨光','new',b],['回响','design','机制：回响']
  ])
})

test('紧邻的纯文本卡不能把类名或效果借给上一条规则候选，归属冲突仍阻断',()=>{
  const first='### 旧雨\n费用：2\n类型：技能\n类名：Rain'
  const next='静默\n初始，技能，防护\n0费1FP\n类名：StillShield\n抽牌'
  const {rows}=inspect(doc(['## 卡牌',first,next].join('\n')))
  assert.deepEqual(rows.map(r=>[r.status,r.item.excerpt]),[['new',first],['blocked',next]])
  assert.deepEqual(rows[0].item.candidate.fields,{name:'旧雨',type:'技能',cost:'2',className:'Rain'})
  assert.equal(resolveRow(rows[0]).values.className,'Rain')
})
