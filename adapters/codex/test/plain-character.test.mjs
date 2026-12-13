import test from 'node:test'
import assert from 'node:assert/strict'
import {characterSections} from '../src/shell/plain-character.mjs'

const hero=['旅人','初始血量70','初始金币 99','初始能量4/4','初始FP 3/3']
const outline=lines=>characterSections(lines).map(({kind,name,from,to})=>[kind,name,from,to])

test('compact character, mechanisms, thresholds and enchantments keep separate physical ranges',()=>{
  const lines=['前言。','',...hero,
    '装备机制','  装备获取：','  主手 可以替换','','  副手 不可替换','奖励 获得金币','',
    '属性机制与补正','力量 增加 3 点伤害','',
    '异常机制','韧性 韧性条打空时，眩晕','',
    '  毒 对怪物造成 8 + 6/8','  异常值100/125/150','  受感应影响',
    '睡眠 使怪物进入睡眠状态','异常值100','',
    '附魔','火焰 增加X点火焰伤害','雷电 增加X点雷电伤害。','']
  assert.deepEqual(outline(lines),[
    ['character','旅人',2,6],['mechanism','装备机制',7,12],['mechanism','属性机制与补正',14,15],
    ['mechanism','异常机制',17,18],['powers','毒',20,22],['powers','睡眠',23,24],
    ['enchantments','火焰',27,27],['enchantments','雷电',28,28]
  ])
  const [person,,,,poison,sleep,fire]=characterSections(lines)
  assert.deepEqual(person.fields,{name:'旅人',maxHp:'70',startingGold:'99'})
  assert.deepEqual(person.notes,['能量 4/4','FP 3/3'])
  assert.deepEqual(poison.fields,{name:'毒',description:'对怪物造成 8 + 6/8\n  异常值100/125/150\n  受感应影响'})
  assert.equal(sleep.fields.description,'使怪物进入睡眠状态\n异常值100')
  assert.deepEqual(fire.fields,{name:'火焰',description:'增加X点火焰伤害'})
})

test('require both original numbers under one actual name, without inventing fields',()=>{
  const lines=['','  星·羽  ','',' 初始金币：0','  初始生命值: 75','',' 初始 FP: 2 / 3']
  assert.deepEqual(characterSections(lines),[{
    kind:'character',name:'星·羽',from:1,to:6,
    fields:{name:'星·羽',startingGold:'0',maxHp:'75'},notes:['FP 2 / 3']
  }])
  for(const invalid of [
    hero.slice(1),hero.slice(0,2),['林','初始血量80',null,'初始金币99'],
    ['林','初始血量80','初始血量50','初始金币99'],['林','初始血量70点或80','初始金币99'],
    ['装备机制','附魔','霜 冰冻对方'],...['备注','// 林','35','示例','奖励','## 林','主手','角色'].map(name=>[name,...hero.slice(1)])
  ])assert.deepEqual(characterSections(invalid),[])
})

test('null, Markdown, events and adjacent cards close a section without resuming it',()=>{
  for(const boundary of [[null],['## 另一章'],['- 卡牌：轻风'],['【事件】古井'],['事件链：远游'],['天光','普通，攻击','1费'],['雨','稀有,技能']]){
    const lines=[...hero,'翻面机制','  打出后翻面。','',...boundary,'异常机制','腐化 不能抽牌','异常值10','附魔','霜 附带冰冻']
    assert.deepEqual(outline(lines),[['character','旅人',0,4],['mechanism','翻面机制',5,6]])
  }
  assert.deepEqual(outline([...hero,'异常机制','雾 看不清敌人',null,'异常值 5']),[
    ['character','旅人',0,4],['mechanism','异常机制',5,6]
  ])
})

test('plain prose, slot labels, numbers and comments are not new items',()=>{
  const lines=[...hero,'异常机制','// 毒 仅供参考','异常值120','眩晕 无法行动','异常值待定',
    '霜 冻结一回合','异常值：50 / 100','附魔：','// 这里只列候选','主手 增加 1 点伤害',
    '副手 触发效果','奖励 增加 10 金币','属性 受敏捷影响','123 增加 2 点伤害','备注 以后再改',
    '获得 3 点格挡','灵光：每回合抽 1 张牌。','微风\t下一回合生效。','灯 x2','初始，技能','1费']
  assert.deepEqual(characterSections(lines).map(r=>r.name),['旅人','异常机制','霜','灵光','微风'])
})

test('literal threshold additions and decay survive in status descriptions',()=>{
  const extras=['  异常值100/125/150 + （5%），每回合减少2层积累',
    '异常值100/125/150 + （5%）每回合减少2积累','异常值100 每回合减少2层积累']
  const rows=characterSections([...hero,'异常机制','烟雾 模糊视野',extras[0],
    '冻伤 无法行动',extras[1],'沙尘 降低命中',extras[2]])
  assert.deepEqual(rows.filter(r=>r.kind==='powers').map(r=>r.fields.description),[
    '模糊视野\n'+extras[0],'无法行动\n'+extras[1],'降低命中\n'+extras[2]
  ])
})

test('a new character starts a separate scope, even after a masked section',()=>{
  for(const gap of [[],[null],['## 下一章','事件链：离开']]){
    const lines=[...hero,'采集机制','  进入房间时采集。',...gap,'青岚','初始血量66','初始金币50','附魔','花雨 增加 2 点格挡']
    const start=7+gap.length
    assert.deepEqual(outline(lines),[
      ['character','旅人',0,4],['mechanism','采集机制',5,6],
      ['character','青岚',start,start+2],['enchantments','花雨',start+4,start+4]
    ])
  }
  for(const title of ['角色示例','示例角色','角色设计','备注说明','// 角色名','示例：青岚']){
    assert.deepEqual(characterSections([title,...hero.slice(1)]),[])
  }
})
