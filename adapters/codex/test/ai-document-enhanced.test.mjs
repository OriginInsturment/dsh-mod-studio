import test from 'node:test'
import assert from 'node:assert/strict'
import {checkAnswers,modelSource} from '../src/ai-document.mjs'
import {reviewRows,resolveRow} from '../src/shell/review-model.mjs'

const document=content=>({id:'proof',title:'测试',category:'设计',content})
const field=(key,value,line)=>({key,value,line})
const entry=(kind,name,line,end,fields=[],parts=[])=>({kind,name,line,end,fields,parts})
const check=(doc,...items)=>checkAnswers([doc],{items},true,true)[0]
const read=(doc,item)=>modelSource(doc,item,new Map(),[item])

test('局部字段冲突隔离同键和依赖，保留其他证据及英文建议，已有预设不可自动合并',()=>{
  const doc=document('普通卡牌\n春潮\n费用1，升级后0\n造成12点伤害，升级后16点，重复2次')
  const raw=entry('cards','春潮',2,4,[
    field('englishName','Spring Tide',2),field('cost','1',3),field('costUpgrade','0',3),
    field('damage','12',4),field('damage','2',4),field('damage','未经核实的值',4),
    field('upgradeDamage','16',4),field('hits','2',4)
  ])
  const before=structuredClone(raw)
  const result=check(doc,raw)
  const [item]=result.parsed.items
  assert.deepEqual(raw,before)
  assert.equal(item.englishName,'Spring Tide')
  assert.deepEqual(item.modelEvidence.omittedFields,['damage'])
  assert.deepEqual(item.modelEvidence.fields.map(f=>f.key),['cost','costUpgrade','rarity'])
  assert.doesNotMatch(JSON.stringify(result),/未经核实的值/)
  const {source}=read(doc,JSON.parse(JSON.stringify(item)))
  assert.deepEqual(source.modelValues,{cost:1,costUpgrade:0,rarity:'Common'})
  assert.deepEqual(source.checks,['field'])
  const preset={uid:'old',className:'Tide',title:'春潮',type:'Skill',cost:3}
  const [row]=reviewRows({workspace:{docs:[doc],items:[]},batch:{source:'model',id:'review',seq:1,docIds:[doc.id],items:[item]},
    drafts:{cards:[preset]},ledger:{bindings:[{kind:'cards',docId:doc.id,name:'春潮',uid:'old',className:'Tide',base:preset,seq:0,designId:'bound'}]}})
  assert.equal(row.status,'blocked')
  assert.equal(resolveRow(row,{mode:'new'}).action,'skip')
  // The old protocol remains strict, including the English hint extension.
  assert.equal(checkAnswers([doc],{items:[raw]},true)[0].parsed,undefined)
  assert.equal(checkAnswers([doc],{items:[{...raw,fields:raw.fields.slice(1)}]},true)[0].parsed,undefined)
})

test('冲突的基础费用与遗物触发时机不留下升级值或效果数值，回读拒绝篡改',()=>{
  const doc=document('细雨\n费用1 或 2，升级后0\n抽3张牌')
  const first=entry('cards','细雨',1,3,[field('cost','1',2),field('cost','2',2),field('costUpgrade','0',2),field('draw','3',3)])
  const [item]=check(doc,first).parsed.items
  assert.deepEqual(item.modelEvidence.omittedFields,['cost'])
  assert.deepEqual(read(doc,item).source.modelValues,{draw:3})
  for(const invalid of [[],['cost','cost'],['未知值'],['__proto__'],['timing'],['draw'],['englishName'],'cost',null]){
    const bad=structuredClone(item)
    bad.modelEvidence.omittedFields=invalid
    assert.ok(read(doc,bad).error)
  }
  for(const f of [first.fields[0],first.fields[2],field('block','81',3)]){
    const bad=structuredClone(item)
    bad.modelEvidence.fields.push(f)
    assert.ok(read(doc,bad).error)
  }
  const other=document('石桥\n拾取时获得3点格挡')
  const relic=entry('relics','石桥',1,2,[field('timing','战斗胜利',2),field('effect','格挡',2),
    field('value','3',2),field('description','拾取时获得3点格挡',2)])
  const [checked]=check(other,relic).parsed.items
  assert.deepEqual(checked.modelEvidence.omittedFields,['timing'])
  assert.deepEqual(read(other,checked).source.modelValues,{description:'拾取时获得3点格挡'})
})

test('越界、借用相邻或同一行属性、同名身份冲突和契约外字段均无法局部放行',()=>{
  const doc=document('朝霞\n1费\n云海\n2费')
  const card=entry('cards','朝霞',1,2,[field('cost','1',2)])
  const second=entry('cards','云海',3,4)
  for(const bad of [{...card,end:4},{...card,end:5},{...card,name:'未命名'},
    {...card,fields:[field('cost','2',4)]},{...card,fields:[field('cost','3',0)]},
    {...card,fields:[field('timing','1费',2)]}]){
    assert.deepEqual(check(doc,bad,second).parsed.items.map(i=>i.name),['云海'])
  }
  assert.equal(check(doc,card,card).parsed,undefined)
  assert.equal(check(doc,card,{...card,line:3,end:4}).parsed,undefined)
  assert.equal(check(doc,{...card,fields:[field('className','Fake',1)]}).parsed,undefined)
  const same=document('朝霞 1费，云海 2费')
  assert.equal(check(same,entry('cards','朝霞',1,1,[field('cost','2',1)]),entry('cards','云海',1,1)).parsed,undefined)
})

test('阶段名下方的明确前置条件可连接三段事件，只保留各自选项和局部原句',()=>{
  const doc=document('启程\n事件选项\n选项一：走小路\n雨伞\n获得格挡\n会面\n仅当在启程事件选择小路时出现\n事件选项\n选项一：握手\n彩带\n回家\n仅当在会面选择握手时出现\n事件选项\n选项一：休息')
  const fields=[3,7,9,12,14].map(n=>field([7,12].includes(n)?'stageText':'option',doc.content.split('\n')[n-1],n))
  const event={...entry('events','启程',1,14,fields,[{line:6,name:'会面'},{line:11,name:'回家'}]),behaviors:[]}
  const reward=entry('cards','雨伞',4,5)
  const parsed=check(doc,event,reward,entry('cards','彩带',10,10)).parsed
  const [item]=parsed.items
  assert.equal(item.modelEvidence.linkedEvent,true)
  assert.deepEqual(item.eventParts.map(p=>[p.name,p.description,p.choices.map(o=>o.text)]),[
    ['启程','',['选项一：走小路']],['会面',fields[1].value,['选项一：握手']],['回家',fields[3].value,['选项一：休息']]
  ])
  assert.deepEqual(item.behaviorSegments.map(s=>s.line),[1,2,3,6,7,8,9,11,12,13,14])
  assert.doesNotMatch(JSON.stringify(item),/雨伞|获得格挡|彩带/)
  assert.ok(read(doc,item).source)
  const borrow=field('stageText','获得格挡',5)
  assert.deepEqual(check(doc,{...event,fields:[...fields,borrow]},reward).parsed.items.map(i=>i.name),['雨伞'])
  const forged=structuredClone(item)
  forged.modelEvidence.fields.push(borrow)
  assert.ok(read(doc,forged).error)
  for(const previous of ['偶遇','再会面','启程']){
    const bad=document(doc.content.replace('在会面选择','在'+previous+'选择'))
    const changed=fields.map(f=>({...f,value:bad.content.split('\n')[f.line-1]}))
    assert.equal(check(bad,{...event,fields:changed}).parsed,undefined)
    assert.ok(read(bad,item).error)
  }
  assert.equal(check(doc,{...event,fields:fields.filter(f=>f.line!==7)}).parsed,undefined)
  assert.equal(checkAnswers([doc],{items:[event,reward]},true)[0].parsed.items.length,1)
})
