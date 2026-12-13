import test from 'node:test'
import assert from 'node:assert/strict'
import {liveOutline} from '../src/shell/live-outline.mjs'
import {instantItems} from '../src/shell/instant-items.mjs'
import {reviewRows,resolveRow} from '../src/shell/review-model.mjs'
import {sourceRange} from '../src/shell/design-model.mjs'
import {acceptInspection,reviewSession,reviewSummary} from '../src/shell/extraction-review.mjs'

function inspect(content,category='设计'){
  const doc={id:'study',content,category,title:'随笔'}
  const batch={source:'local',id:'preview',seq:1,docIds:[doc.id],...instantItems([doc])}
  const outline=liveOutline(doc)
  for(const row of outline.flatMap(x=>[x,...x.parts||[]]))
    assert.deepEqual(sourceRange(doc,row),{start:row.start,end:row.end})
  const rows=reviewRows({workspace:{docs:[doc],items:[]},batch})
  return {outline,rows,items:batch.items,values:rows.map(r=>resolveRow(r).values)}
}

test('a literal standalone label may fill only a missing type, never override one',()=>{
  for(const [label,value] of [['打击','Attack'],['防御','Skill']]){
    const {rows,values}=inspect('微光\n普通，法术\n'+label+'\n0费1FP\n抽1张牌')
    assert.equal(rows[0].status,'pending')
    assert.equal(values[0].type,value)
    assert.ok(rows[0].inferences.some(t=>t.includes(label+' → ')))
    assert.equal(values[0].cost,0)
  }
  for(const [metadata,label,expected] of [['普通，技能','打击','Skill'],['普通，攻击','防御','Attack'],['稀有，能力','打击','Power'],['初始，法术','打击\n类型：技能','Skill']]){
    const {values,rows}=inspect('微光\n'+metadata+'\n'+label+'\n1费\n抽1张牌')
    assert.equal(values[0]?.type,expected)
    assert.ok(!rows[0].inferences?.some(t=>t.includes('打击')||t.includes('防御')))
  }
})

test('titles, tags, comments and choices do not infer a type. Two opposed tags remain ambiguous.',()=>{
  for(const content of ['白卡：\n山色\n1费\n描述：打击','微光\n普通，法术\n1费\n选择：\n打击','微光\n普通，防御\n1费\n获得5格挡','微光\n普通，法术\n打击\n防御\n1费\n抽牌']){
    const {values}=inspect(content)
    assert.ok(!values[0]?.type,content)
  }
})

test('the same evidence holds across width, ordering and common metadata separators',()=>{
  for(const header of ['技能 1费','１费技能','1费，技能','1费 技能','技能，１费','１費 技能','技能牌　1费','费用：1  类型：技能','技能 / 1费']){
    const {values,rows}=inspect('蓝卡：\r\n月光\r\n'+header+'\r\n抽1张牌')
    assert.equal(rows[0]?.name,'月光',header)
    assert.deepEqual([values[0]?.cost,values[0]?.type,values[0]?.rarity],[1,'Skill','Uncommon'],header)
    assert.ok(rows[0].inferences.some(t=>t.includes('蓝卡 → 罕见')))
  }
  for(const header of ['1费技能或2费攻击','获得1费 技能','技能牌造成1费伤害','1费-2费 技能','敌人1费 攻击','消耗1费技能']){
    assert.equal(inspect('小雨\n'+header+'\n抽1张牌').items.length,0,header)
  }
})

test('card headers survive a Word spacer without turning examples or headings into candidates',()=>{
  const {rows,values}=inspect('白卡：\n\n星尘\n\n1费 技能\n获得5点格挡\n\n月尘\n\n稀有，攻击\n\n2费\n造成9点伤害')
  assert.deepEqual(rows.map(r=>r.name),['星尘','月尘'])
  assert.deepEqual(values.map(v=>[v.type,v.rarity]),[['Skill','Common'],['Attack','Rare']])
  assert.equal(rows[0].item.excerpt,'星尘\n\n1费 技能\n获得5点格挡')
  assert.ok(!rows[1].inferences?.length)
})

test('sample and disabled subtrees are consistently excluded from both outline and import',()=>{
  const body='假卡\n1费 技能\n造成3点伤害'
  for(const ignored of ['/*\n'+body+'\n*/','<!--\n'+body+'\n-->','// 示例\n'+body,'## 示例\n### 卡牌\n#### 假卡\n费用：1\n类名：Demo\n类型：技能','## 废案\n### 卡牌\n#### 假卡\n费用：1\n类型：技能','~~~\n'+body+'\n~~~']){
    const {outline,rows}=inspect(ignored+'\n\n## 正文\n白卡：\n真卡\n1费 技能\n抽1张牌')
    for(const list of [outline,rows])assert.deepEqual(list.map(i=>i.name),['真卡'],ignored)
  }
  for(const category of ['参考','废案'])assert.equal(inspect(body,category).items.length,0)
})

test('equipment interleaved with its own skill stays in its section, but not through a hard boundary',()=>{
  const {rows}=inspect('器具池：\n明珠：维持3，获得火花。\n火花\n0费 攻击\n造成6点伤害\n\n玉环：维持4，获得星光。\n\n普通遗物：玉铃\n获得一枚硬币。')
  assert.deepEqual(rows.map(r=>[r.name,r.item.subtype]),[['明珠','器具'],['火花',undefined],['玉环','器具'],['玉铃',undefined]])
  assert.equal(rows[2].status,'design')
  assert.doesNotMatch(rows[1].item.excerpt,/玉环/)
})

test('source-backed lines are visible without silently turning mixed or conditional text into preset numbers',()=>{
  const mixed='月光\n1费 攻击\n加速\n给予3-烧伤\n造成4点伤害2次'
  const {rows,values}=inspect(mixed)
  assert.equal(values[0].damage,'')
  assert.equal(values[0].hits,'')
  assert.ok(rows[0].checks.some(s=>s.includes('4 点')&&s.includes('2 次')))
  assert.equal(values[0].description,'加速\n给予3-烧伤\n造成4点伤害2次')
  for(const effect of ['如果目标已中毒，造成9点伤害','选择：\n造成9点伤害\n获得2点格挡','造成9点伤害或抽2张牌','每回合造成9点伤害','对敌人造成9+属性点伤害']){
    const {rows,values}=inspect('凝聚\n1费 攻击\n'+effect)
    assert.equal(values[0].damage,'')
    assert.equal(values[0].draw,'')
    assert.ok(rows[0].checks?.length)
    assert.doesNotMatch(rows[0].checks.join(''),/9 点|2 张/)
  }
})

test('literal single enemy target is not changed to self when a skill has damage',()=>{
  const {values}=inspect('凝光\n蓝卡，技能\n1费\n对一名敌人造成7点伤害')
  assert.equal(values[0]?.type,'Skill')
  assert.equal(values[0].damage,7)
  assert.equal(values[0].target,'AnyEnemy')
  for(const sep of ['。','．','.']){
    const [{damage,target}]=inspect('微光\n1费 技能\n获得2点格挡'+sep+'对一名敌人造成2点伤害。').values
    assert.deepEqual([damage,target],[2,'AnyEnemy'])
  }
  const uncertain=inspect('守望\n1费 技能\n造成4点伤害')
  assert.equal(uncertain.values[0].damage,'')
  assert.ok(uncertain.rows[0].checks.some(s=>s.includes('目标')))
})

test('line breaks in metadata and card-like phrases inside nested examples remain isolated',()=>{
  const {items}=inspect('## 参考\n### 角色\n#### 一人\n最大生命：18\n初始金币：9\n### 卡牌\n#### 例卡\n类型：技能\n## 正文\n红日\nX费 技能\n抽X张牌')
  assert.deepEqual(items.map(i=>i.name),['红日'])
  const {values}=inspect('夜火\n金卡，攻击\n1费\n造成9点伤害\n\n甘露\n白卡，技能\n0费\n获得6格挡')
  assert.deepEqual(values.map(v=>v.rarity),['Rare','Common'])
})

test('reviewing uncertain effects never changes the set selected by the author',()=>{
  const {rows,items,values}=inspect('星河\n0费 攻击\n造成4点伤害2次\n\n潮汐\n1费 攻击\n加速\n造成2点伤害3次\n\n流光\n1费 技能\n若打出技能，抽1张牌\n\n晚潮\n1费 攻击\n加速\n给予3-烧伤\n造成2点伤害3次')
  // A recognized tag on its own no longer hides an otherwise complete
  // unconditional action. An additional status still requires review.
  assert.deepEqual([values[1].damage,values[1].hits],[2,3])
  const slot=acceptInspection(reviewSession({},'check'),{rows,batch:{id:'b',source:'local',seq:1,items,docIds:['study']},token:'trial'})
  const all=reviewSummary(slot)
  slot.filter='checkEffects'
  const selected=reviewSummary(slot)
  assert.deepEqual(selected.visible.map(r=>r.name),['流光','晚潮'])
  assert.deepEqual(selected.decisions,all.decisions)
  assert.equal(selected.outside,2)
  assert.deepEqual(selected.visible.map(r=>r.result.values.damage),['',''])
})

test('an explicit color overrides the heading, and an isolated label can precede the fee without a tag row',()=>{
  const {rows,values}=inspect('蓝卡：\n月光\n1费 技能\n稀有度：金卡\n抽1张牌\n\n薄雾\n打击\n1费\n造成5点伤害\n\n云气\n防御\n1费 能力\n获得3格挡')
  assert.deepEqual(values.map(v=>[v.rarity,v.type]),[['Rare','Skill'],['Uncommon','Attack'],['Uncommon','Power']])
  assert.ok(!rows[0].inferences?.length)
  assert.ok(rows[1].inferences.some(x=>x.startsWith('打击')))
  assert.ok(rows[2].inferences.every(x=>!x.includes('防御')))
})

test('an alternative must not be cut off and leave a falsely unconditional value',()=>{
  for(const tail of ['或：\n获得7格挡','- 或获得7格挡','或者：\n抽1张牌','- 否则抽牌']){
    const {rows,values}=inspect('红光\n2费 技能\n抽2张牌\n'+tail)
    assert.equal(rows.length,1)
    assert.ok(rows[0].item.excerpt.endsWith(tail))
    assert.equal(values[0].draw,'')
  }
  for(const marker of ['## 例子','// 例子：','举例：','范例：','例如：','## 备注'])
    assert.equal(inspect(marker+'\n测试卡\n1费 攻击\n造成3点伤害').items.length,0,marker)
})

test('subtype text in color metadata is not a count, keyword or custom cost',()=>{
  const {items:[card]}=inspect('微云\n蓝卡，技能，法术： 固有，1FP，类型 x3\n1费\n抽1张牌')
  assert.equal(card.facts.quantity,undefined)
  assert.equal(card.facts.fpCost,undefined)
  assert.equal(card.facts.keywords,undefined)
})

test('neighboring cards and events have independent sources, labels and rarity scopes',()=>{
  for(const choices of ['分支一：A.接纳\nB.离开','选项１－接纳：船票\n选项２－离开：无']){
    const first='老松\n1费 攻击\n造成6点伤害'
    const {rows,values}=inspect('蓝卡：\n'+first+'\n渡口\n'+choices+'\n\n远行\n1费 攻击\n抽1张牌')
    assert.deepEqual(rows.map(r=>r.name),['老松','渡口','远行'])
    assert.equal(rows[0].item.excerpt,first)
    assert.equal(values[2].rarity,'')
  }
  const [event,card]=inspect('事件：渡口\nA.接纳\nB.离开\n\n白卡：\n月光\n1费 技能\n抽1张牌').rows
  assert.doesNotMatch(event.item.excerpt,/白卡/)
  assert.equal(card.name,'月光')
  assert.equal(inspect('角色：旅人\n\n初始生命：80\n初始金币：20').values[0]?.maxHp,80)
})

test('a keyword before a second named basic card belongs to the first card, not its title',()=>{
  for(const [name,type] of [['打击','攻击'],['防御','技能']]){
    for(const tag of ['保留','固有','消耗']){
      const first='星火\n1费 技能\n'+tag
      const text='白卡：\n'+first+'\n'+name+'\n1费 '+type+'\n抽1张牌'
      const {rows}=inspect(text)
      assert.deepEqual(rows.map(r=>r.name),['星火',name])
      assert.equal(rows[0].item.excerpt,first)
      assert.deepEqual(rows[0].item.facts.keywords,[tag])
    }
  }
})
