import test from 'node:test'
import assert from 'node:assert/strict'
import {deriveRelations} from '../src/recognition-relations.mjs'

const item=(kind,name,line,extra={})=>({docId:'doc',kind,name,line,...extra})
const card=(name,line=2)=>item('cards',name,line)
const relic=(name,line)=>item('relics',name,line)
const read=(content,entry,items=[entry])=>deriveRelations({content,id:'doc'},entry,items)

test('起始数量以独占字段和名称为准，同一行可分开，角色归属不推断',()=>{
  const text='## 初始卡组：\r\n打击x4，防御 × 3\r\n- 重击 * 1'
  const items=[card('重击',3),card('打击'),card('防御')]
  for(const [index,starterCount] of [1,4,3].entries())
    assert.deepEqual(read(text,items[index],items),{starter:true,starterCount,notes:[]})
  assert.equal(read('初始卡组：打击x4，防御x4',card('防御',1)).starterCount,4)
  assert.equal(read('初始卡组\n打击x4',card('打击')).starterCount,4)
})

test('不借其他分组、其他牌、注释、效果次数、重复或冲突计数',()=>{
  for(const text of ['普通卡牌\n打击x4','初始卡组\n重打击x4','初始卡组\n打击x4，造成6点伤害',
    '初始卡组\n打击x4，打击x2','初始卡组\n打击x4\n打击x1','初始卡组\n打击x0',
    '初始卡组\n打击x4次','## 废案\n初始卡组：打击x4','初始卡组\n格挡x2'])
    assert.equal(read(text,card('打击')).starterCount,undefined,text)
  assert.equal(read('初始卡组\n普通卡牌\n打击x4',card('打击',3)).starterCount,undefined)
  assert.equal(read('初始卡组\n打击x4',relic('打击',2)).starterCount,undefined)
  assert.equal(read('初始卡组\n打击x4',card('打击',1)).starterCount,undefined)
  assert.equal(read('初始卡组\n打击x4',{...card('打击'),docId:'other'}).starterCount,undefined)
})

test('按原文的两组明确标记双向绑定，允许跨行标题、描述及逆序，不依赖相邻次序',()=>{
  const text='基础遗物：铜钟\n初始遗物：木杯\n初始升级遗物：银杯\n## 基础升级遗物：\n金钟\n回合结束获得1点格挡'
  const items=[relic('金钟',5),relic('木杯',2),relic('铜钟',1),relic('银杯',3)]
  assert.deepEqual(read(text,items[2],items),{starter:true,upgradeTo:{name:'金钟',line:5},notes:[]})
  assert.deepEqual(read(text,items[0],items),{upgradeFrom:{name:'铜钟',line:1},notes:[]})
  assert.deepEqual(read(text,items[1],items),{starter:true,upgradeTo:{name:'银杯',line:3},notes:[]})
  assert.deepEqual(read(text,items[3],items),{upgradeFrom:{name:'木杯',line:2},notes:[]})
})

test('缺原文、重名、非唯一组、错误类型、位置或文档的遗物均不关联',()=>{
  const text='初始遗物：木杯\n初始升级遗物：银杯'
  const a=relic('木杯',1),b=relic('银杯',2)
  for(const other of [[],[b,b],[{...b,line:3}],[{...b,name:'杯'}],[{...b,docId:'other'}],[card('银杯')]])
    assert.equal(read(text,a,[a,...other]).upgradeTo,undefined)
  for(const suffix of ['\n初始遗物：陶杯','\n初始升级遗物：金杯']){
    const uncertain=read(text+suffix,a,[a,b])
    assert.equal(uncertain.upgradeTo,undefined)
    assert.ok(uncertain.notes.length)
  }
  assert.equal(read('初始遗物：木杯\n基础升级遗物：银杯',a,[a,b]).upgradeTo,undefined)
  assert.equal(read('初始遗物：木杯\n初始升级遗物：木杯',a,[a,relic('木杯',2)]).upgradeTo,undefined)
  assert.equal(read('初始遗物：木杯\n升级遗物：银杯',a,[a,b]).upgradeTo,undefined)
  assert.equal(read('初始遗物：木杯\n初始升级遗物：银杯',b,[b]).upgradeFrom,undefined)
})

test('同组多个独立定义或两边跨角色时，不按顺序匹配第一项',()=>{
  const group='初始遗物：\n木杯\n陶杯\n初始升级遗物：银杯'
  const items=[relic('木杯',2),relic('陶杯',3),relic('银杯',4)]
  assert.equal(read(group,items[0],items).upgradeTo,undefined)
  assert.equal(read(group,items[2],items).upgradeFrom,undefined)
  const separate='初始遗物：木杯\n角色：守卫\n初始升级遗物：银杯'
  const others=[relic('木杯',1),item('character','守卫',2),relic('银杯',3)]
  assert.equal(read(separate,others[0],others).upgradeTo,undefined)
})

test('能量上限只取角色自身明确字段，不借初始能量、FP、条件或其他定义',()=>{
  const hero=item('character','旅人',1)
  assert.deepEqual(read('角色：旅人\n初始生命：60\n初始能量：2\n能量上限：4\n初始FP：8',hero),{energyCap:4,notes:[]})
  assert.equal(read('旅人\n能量上限3',hero).energyCap,3)
  assert.equal(read('角色：旅人，能量上限：5，初始金币：60',hero).energyCap,5)
  for(const text of ['旅人\n初始能量：3','旅人\nFP上限：3','旅人\n能量上限+1','旅人\n若升级，能量上限：5',
    '旅人\n能量上限：3\n能量上限：4','旅人\n角色：骑士\n能量上限：5','旅人\n卡牌\n能量上限：5',
    '角色：大旅人\n能量上限：4','旅人\n能量上限：3/5','旅人\n能量上限：3或4',
    '旅人，若升级，能量上限：5','角色：旅人，战斗中，能量上限：5'])
    assert.equal(read(text,hero).energyCap,undefined,text)
  assert.equal(read('旅人\n能量上限：3',{...hero,modelEvidence:{end:1}}).energyCap,undefined)
  assert.equal(read('旅人\n能量上限：3',hero,[hero,item('mechanism','能量上限',2)]).energyCap,undefined)
})
