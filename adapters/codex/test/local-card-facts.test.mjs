import test from 'node:test'
import assert from 'node:assert/strict'
import {plainCards} from '../src/shell/plain-card.mjs'
import {localCardFacts} from '../src/shell/local-card-facts.mjs'

function facts(text){
  const cards=plainCards(text)
  assert.equal(cards.length,1,text)
  const [card]=cards
  Object.freeze(card.fields)
  return localCardFacts(Object.freeze(card))
}

test('卡名数量、FP 只从卡头和独立费用行取，不改卡牌的基础字段',()=>{
  for(const suffix of [' x3','× 3','*3','X3']){
    assert.deepEqual(facts('  春晓'+suffix+'  \n初始，魔法：光\n打击\n0费，2FP，\n类名：Dawn'),
      {quantity:3,fpCost:2,mechanisms:[]})
  }
  assert.deepEqual(facts('秋叶\n稀有，技能，风\nX费0fp'),{fpCost:0,mechanisms:[]})
  assert.deepEqual(facts('秋叶\n稀有，技能，风\n1费\n1费 2FP\n1费 3FP'),{mechanisms:[]})
})

test('只取明确关键词，效果正文中的 x3、FP、消耗不当成卡头字段',()=>{
  const body='消耗 1 FP，获得 2 FP。\n把一张“秋叶 x3”放入手牌。'
  assert.deepEqual(facts('静默\n初始，技能，防护，固有\n保留\n0费\n类名：Still\n保留\n'+body),
    {mechanisms:[],keywords:['固有','保留'],effect:body})
  assert.deepEqual(facts('雨滴\n初始，水\n防御\n1费\nClass Name: Drop\n//升级：获得保留'),
    {mechanisms:[],upgrade:'获得保留'})
})

test('保留多行说明、列表与明确的升级原文，含尾注和多条升级',()=>{
  const body='效果：\n- 选择第一项\n- 选择第二项'
  assert.deepEqual(facts('夜潮\n初始，技能，水\n1费\n'+body+'\n//升级：再选一次\n// 升级: 0费 => 1费'),
    {mechanisms:[],effect:body,upgrade:'再选一次\n0费 => 1费'})
  assert.deepEqual(facts('回流\n普通，技能，水\n0费\n转移一半格挡。 //升级 转移所有格挡。'),
    {mechanisms:[],effect:'转移一半格挡。',upgrade:'转移所有格挡。'})
})

test('独立的触发机制保留绝对行和原文，不将定义里的 FP 或效果算到卡上',()=>{
  const first='  衔接（打出任何牌时，抽 1 张牌。）  '
  const second='回旋（每回合只生效一次）'
  const third='澎湃(获得2FP后减1费)'
  const doc=['基础：','','回流','初始，技能，水',first,second,'X费',third,'转移所有格挡。']
  assert.deepEqual(facts(doc.join('\r\n')),{
    mechanisms:[
      {name:'衔接',line:5,excerpt:first},
      {name:'回旋',line:6,excerpt:second},
      {name:'澎湃',line:8,excerpt:third}
    ],effect:'转移所有格挡。'
  })
})

test('选项、动作、数值、注释和提及的卡名不当作机制',()=>{
  const body=['秋叶（打出时，抽1张牌）','这里提到秋叶（每回合触发）','选项一（打出任意牌时，抽1张牌）',
    '造成伤害（每回合一次）','霜降（3）','伤害（7点）','（机制说明：回合开始时触发）','选项：',
    '抽牌（每回合一次）','升腾（每次打出时，抽牌）','- 防御（获得5格挡）'].join('\n')
  const mechanism='衔接（打出任何牌时，获得1FP）'
  assert.deepEqual(facts('秋叶\n普通，技能，风\n1费\n'+mechanism+'\n'+body),
    {mechanisms:[{name:'衔接',line:4,excerpt:mechanism}],effect:body})
})

const withBody=body=>facts('青空\n初始，技能，风\n1费\n'+body)

// Physical line numbers are supplied by the compact paragraph recognizer.
function compact(excerpt,headerLines=[1],fields={type:'技能',cost:'1'}){
  return localCardFacts(Object.freeze({
    name:'晴朗',kind:'cards',line:6,start:20,end:20+excerpt.length,excerpt,
    headerLines:Object.freeze(headerLines),fields:Object.freeze({name:'晴朗',...fields})
  }))
}

test('紧凑牌头按物理行读取数量、关键词与 FP，不丢第一行效果，也不读正文里的费用',()=>{
  assert.deepEqual(compact('晴朗\n１费２ＦＰ 技能 固有 ×３\n获得７点格挡'),{
    mechanisms:[],quantity:3,fpCost:2,keywords:['固有'],effect:'获得７点格挡',numeric:{block:7}
  })
  assert.deepEqual(compact('晴朗 x２\n稀有 无法升级\n\n1费 技能\n获得２点格挡\n1费2FP',[1,3]),{
    mechanisms:[],quantity:2,effect:'获得２点格挡\n1费2FP'
  })
  assert.deepEqual(compact('晴朗\n普通，技能，水\n1FP\n抽1张牌',[1,2],{type:'技能',rarity:'普通'}),{
    mechanisms:[],fpCost:1,effect:'抽1张牌',numeric:{draw:1}
  })
  assert.deepEqual(compact('晴朗\n1费1FP\n抽1张牌',[1],{cost:'1'}),{
    mechanisms:[],fpCost:1,effect:'抽1张牌',numeric:{draw:1}
  })
})

test('攻击的打击标签不成为效果，蓄力单独保留原文和绝对锚点',()=>{
  const rule='  蓄力（在敌人回合结束时，造成效果）'
  const excerpt='晴朗\n普通，攻击，祷告：星光\n'+rule+'\n打击\n1费1FP\n造成3点伤害'
  const expected={mechanisms:[{name:'蓄力',line:8,excerpt:rule}],fpCost:1,effect:'造成3点伤害',numeric:{damage:3}}
  assert.deepEqual(compact(excerpt,[1,3,4],{type:'攻击',cost:'1'}),expected)
  assert.deepEqual(localCardFacts({name:'晴朗',line:6,excerpt,fields:{type:'攻击',cost:'1'}}),expected)
})

test('独立蓄力机制连同冒号后的说明一起锚定，不串入主效果数值',()=>{
  const line='蓄力（在敌人回合结束时，造成效果）：造成6点伤害，并附带效果'
  const excerpt='晴朗\n普通，攻击，祷告：星光\n'+line+'\n打击\n1费1FP\n抽1张牌'
  assert.deepEqual(compact(excerpt,[1,3,4],{type:'攻击',cost:'1'}),{
    mechanisms:[{name:'蓄力',line:8,excerpt:line}],fpCost:1,effect:'抽1张牌',numeric:{draw:1}
  })
})

test('旧式独立 FP 只记作 FP，技能的防御标签不当成描述',()=>{
  assert.deepEqual(facts('隐匿\n普通，技能，通用\n1FP\n获得保留'),{
    mechanisms:[],fpCost:1,effect:'获得保留'
  })
  assert.deepEqual(facts('隐匿\n普通，技能，通用\n防御\n０费\n获得２点格挡'),{
    mechanisms:[],effect:'获得２点格挡',numeric:{block:2}
  })
  assert.deepEqual(facts('隐匿\n普通，技能，通用\n１费\n选项：\n  1FP'),{
    mechanisms:[],effect:'选项：\n  1FP'
  })
})

test('旧标签中的数字和关键词不当成独立费用、数量或卡牌关键词',()=>{
  assert.deepEqual(facts('晴朗\n普通，技能，祷告： 1FP，法术： 固有，种类 x3\n1费\n抽1张牌'),{
    mechanisms:[],effect:'抽1张牌',numeric:{draw:1}
  })
})

test('括号升级按所属行区分费用与效果，提取绝对终值，保留原有数字和箭头写法',()=>{
  assert.deepEqual(compact('晴朗\n1费 技能\n获得7点格挡(+:7->9)'),{
    mechanisms:[],effect:'获得7点格挡',upgrade:'7->9',numeric:{block:7,upgradeBlock:9}
  })
  assert.deepEqual(compact('晴朗\n１费 技能（＋：１－＞０）\n抽１张牌。'),{
    mechanisms:[],effect:'抽１张牌。',upgrade:'１－＞０',numeric:{draw:1,costUpgrade:0}
  })
  assert.deepEqual(compact('晴朗\n1费 技能（+:1->0）'),{
    mechanisms:[],upgrade:'1->0',numeric:{costUpgrade:0}
  })
  assert.deepEqual(compact('晴朗\n1费 技能\n抽１张牌（＋：１＝＞２）。'),{
    mechanisms:[],effect:'抽１张牌。',upgrade:'１＝＞２',numeric:{draw:1,upgradeDraw:2}
  })
})

test('只在升级后获得的关键词与改名是说明，不改基础名称或基础关键词',()=>{
  assert.deepEqual(compact('晴朗（升级＝＞晴空）\n1费 技能\n(+:固有)\n抽1张牌'),{
    mechanisms:[],effect:'抽1张牌',upgrade:'升级＝＞晴空\n固有',numeric:{draw:1}
  })
  assert.deepEqual(withBody('获得7点格挡(+:7->9)'),{
    mechanisms:[],effect:'获得7点格挡',upgrade:'7->9',numeric:{block:7,upgradeBlock:9}
  })
  assert.deepEqual(compact('晴朗\n1费 技能\n获得7点格挡(+:固有)'),{
    mechanisms:[],effect:'获得7点格挡',upgrade:'固有',numeric:{block:7}
  })
})

test('费用与 FP、数量或效果数值可能混淆时，升级仅供复核，不作任何字段的终值',()=>{
  for(const header of ['1费1FP 技能(+:1->0)','1费 技能 ×1(+:1->0)','1费 技能(+:2->0)','1费 技能(+:1->2147483648)']){
    const result=compact('晴朗\n'+header+'\n抽1张牌')
    assert.deepEqual(result.numeric,{draw:1},header)
    assert.ok(result.upgrade,header)
  }
  assert.deepEqual(compact('晴朗\n1FP(+:1->0)\n抽1张牌',[1],{type:'技能'}),{
    mechanisms:[],fpCost:1,upgrade:'1->0',effect:'抽1张牌',numeric:{draw:1}
  })
})

test('括号升级前值错误、条件、选择、多段及未知升级保留原句，不将局部数值当成可写效果',()=>{
  for(const body of ['获得7点格挡(+:8->10)','造成7点伤害(+:7->10)两次','造成7点伤害两次(+:7->10)',
    '若有格挡，造成7点伤害(+:7->10)','造成7点伤害(+:7->10)\n造成7点伤害',
    '造成3点伤害，获得7点格挡(+:3->5)',
    '选择：\n  获得7点格挡(+:7->9)\n  1费 技能\n  固有','获得7点格挡(+:7->9 或 11)']){
    const result=compact('晴朗\n1费 技能\n'+body)
    assert.equal(result.effect,body,body)
    assert.equal(result.numeric,undefined,body)
  }
})

test('无法升级标注优先保留冲突原文，机制内升级不影响数值相同的主效果',()=>{
  assert.deepEqual(compact('晴朗\n稀有 无法升级\n1费 技能（+:1->0）\n抽1张牌',[1,2]),{
    mechanisms:[],effect:'抽1张牌',upgrade:'1->0',numeric:{draw:1}
  })
  const body='抽1张牌(+:1->2)'
  assert.deepEqual(compact('晴朗\n稀有 不能升级\n1费 技能\n'+body,[1,2]),{
    mechanisms:[],effect:body
  })
  assert.deepEqual(facts('晴朗\n稀有，技能，无法升级\n1费\n'+body),{
    mechanisms:[],effect:body
  })
  const line='蓄力（在敌人回合结束时，造成效果）：造成6点伤害 //升级 6=>9'
  assert.deepEqual(compact('晴朗\n1费 技能\n'+line+'\n抽6张牌'),{
    mechanisms:[{name:'蓄力',line:8,excerpt:line}],effect:'抽6张牌',numeric:{draw:6}
  })
})

test('超出复核页整数范围的数字只保留在来源里',()=>{
  const text='秋叶 x2147483648\n初始，技能，风\n1费 2147483648FP\n抽2147483648张牌'
  assert.deepEqual(facts(text),{mechanisms:[],effect:'抽2147483648张牌'})
  assert.deepEqual(withBody('获得2格挡\n//升级 2 => 2147483648').numeric,{block:2})
  assert.deepEqual(withBody('获得2147483647格挡').numeric,{block:2147483647})
})

test('完整的简单动作取基础数值，唯一匹配的升级取终值而非差值',()=>{
  for(const [effect,upgrade,numeric] of [
    ['造成3点伤害','3=>5',{damage:3,upgradeDamage:5}],
    ['获得 4 格挡','4 => 6',{block:4,upgradeBlock:6}],
    ['抽 1 张牌。','1 => 2',{draw:1,upgradeDraw:2}],
    ['造成 7 点伤害，获得 4 点格挡。\n抽1张牌','7 => 10',{damage:7,block:4,draw:1,upgradeDamage:10}]
  ]){
    assert.deepEqual(withBody(effect+'\n//升级：'+upgrade),{effect,upgrade,numeric,mechanisms:[]})
  }
})

test('升级前值不吻合、命中多个动作或包含额外信息时不猜升级目标',()=>{
  for(const note of ['3 => 10','7点 => 10点','7 => 10 或 12','7 => 10\n//升级 7 => 11','7\n//升级 =>10','7 => 99999999999999999']){
    assert.deepEqual(withBody('造成7点伤害\n//升级 '+note).numeric,{damage:7},note)
  }
  assert.deepEqual(withBody('造成7点伤害，获得7格挡\n//升级 7 => 10').numeric,{damage:7,block:7})
})

test('选项内同名类型、关键词与费用都是说明，缩进按原文保留',()=>{
  const body='选项：\n  技能\n  保留\n  1费 6FP'
  assert.deepEqual(withBody(body),{mechanisms:[],effect:body})
})

test('独立触发词支持短句，卡牌动作及名称的补充说明不是机制',()=>{
  const line='回响（打出时，抽 1 张牌）'
  const body='打击（每回合限一次）\n防御（每回合限一次）\n提及回响（打出时，抽 1 张牌）'
  assert.deepEqual(withBody(line+'\n'+body),{mechanisms:[{name:'回响',line:4,excerpt:line}],effect:body})
})

test('条件、否定、多目标、选择、重复或不支持的动作保持原文，不提取局部数值',()=>{
  for(const body of [
    '若目标有易伤，造成7点伤害','造成7点伤害。\n若击杀，抽1张牌。','不造成7点伤害','不会获得 7 格挡',
    '对所有敌人造成7点伤害','造成7点伤害两次','造成7点伤害（随机敌人）','每回合开始时，抽 1 张牌',
    '选项：\n造成7点伤害\n获得4格挡','造成7点伤害或抽 1 张牌','获得7格挡；获得7格挡',
    '造成 7.5 点伤害','造成 99999999999999999 点伤害','造成7点伤害，失去1点生命','伤害提高7点'
  ]){
    assert.deepEqual(withBody(body+'\n//升级 7 => 10'),{effect:body,upgrade:'7 => 10',mechanisms:[]},body)
  }
})

test('明确的单目标和多击分别记录单次伤害与次数，不把乘积当成伤害',()=>{
  for(const [effect,numeric] of [
    ['对敌人造成9点伤害',{damage:9}],
    ['对一名敌人 造成 １１ ｘ ３ 点伤害。',{damage:11,hits:3}],
    ['造成11 x 3点伤害',{damage:11,hits:3}],
    ['造成0×2点伤害',{damage:0,hits:2}],
    ['造成4点伤害2次',{damage:4,hits:2}],
    ['对敌人造成 ４ 点伤害 １ 次',{damage:4,hits:1}],
    ['造成2点伤害2147483647次',{damage:2,hits:2147483647}]
  ])assert.deepEqual(withBody(effect),{effect,numeric,mechanisms:[]},effect)
})

test('只取明确的本人格挡、抽牌和能量，保留全角、零、缩进和标点',()=>{
  const effect='获得5点-格挡，抽2张牌。\n  获得０点能量。'
  assert.deepEqual(withBody(effect),{effect,numeric:{block:5,draw:2,energy:0},mechanisms:[]})
  assert.deepEqual(withBody('获得０ 点 － 格挡；抽０张牌').numeric,{block:0,draw:0})
  assert.deepEqual(withBody('获得2点能量(+:2->3)').numeric,{energy:2,upgradeEnergy:3})
})

test('逐句核实括号升级，前值相同也只绑定本句，升级文本保持书写顺序',()=>{
  const body='对敌人造成５ × ３点伤害（＋：５－＞７）。\n  获得5点-格挡(+:5->0)，抽2张牌(+:2→3)。'
  assert.deepEqual(withBody(body),{
    mechanisms:[],effect:'对敌人造成５ × ３点伤害。\n  获得5点-格挡，抽2张牌。',
    upgrade:'５－＞７\n5->0\n2→3',numeric:{damage:5,hits:3,upgradeDamage:7,block:5,upgradeBlock:0,draw:2,upgradeDraw:3}
  })
  assert.deepEqual(withBody('造成4点伤害2次(+:4->6)\n抽1张牌').numeric,{damage:4,hits:2,upgradeDamage:6,draw:1})
})

test('升级尾注绑定所在行，普通注释只保留原文，注释内的效果与升级不入字段',()=>{
  const body='造成4点伤害 //升级 4=>6\n获得4点格挡（＋：4→5）\n抽2张牌 ／／ 升级：２→０'
  assert.deepEqual(withBody(body),{
    mechanisms:[],effect:'造成4点伤害\n获得4点格挡\n抽2张牌',upgrade:'4=>6\n4→5\n２→０',
    numeric:{damage:4,upgradeDamage:6,block:4,upgradeBlock:5,draw:2,upgradeDraw:0}
  })
  const effect='造成7点伤害。 // 备注：旧版抽1张牌\n// 示例：获得5格挡 //升级 7->10'
  // The document scanner may end the excerpt at a sample heading. Even
  // given the whole excerpt, its sample must never contribute an upgrade.
  assert.deepEqual(compact('晴朗\n1费 技能\n'+effect),{mechanisms:[],effect,numeric:{damage:7}})
  const note=effect.replace('示例','注释')
  assert.deepEqual(withBody(note),{mechanisms:[],effect:note,numeric:{damage:7}})
})

test('错误行、次数变更或多个升级相互冲突时只保留基础值与说明',()=>{
  for(const [body,numeric] of [
    ['造成7点伤害\n获得2格挡 //升级 7=>10',{damage:7,block:2}],
    ['造成7点伤害\n(+:7->8)\n//升级 7->10',{damage:7}],
    ['造成7点伤害 //升级 7->8\n//升级 7->10',{damage:7}],
    ['造成4点伤害2次\n//升级 2->3',{damage:4,hits:2}],
    ['造成2 x 2点伤害\n//升级 2->3',{damage:2,hits:2}]
  ]){
    const result=withBody(body)
    assert.deepEqual(result.numeric,numeric,body)
    assert.ok(result.upgrade,body)
  }
})

test('公式、未知次数、范围、跨句冲突、条件、重复及异主体绝不截取数字',()=>{
  for(const effect of [
    '造成11 x X点伤害','造成11 × N点伤害','造成11+3点伤害','造成2×3×4点伤害','造成2×3点伤害2次',
    '造成2.5×3点伤害','造成2 x 0点伤害','造成2点伤害０次','造成2点伤害2147483648次',
    '造成2点伤害N次','造成2点伤害2到3次','造成4点伤害2次(+:2->3)','造成2 × 2点伤害(+:2->3)',
    '对所有敌人造成9点伤害','对随机敌人造成9点伤害','对自己造成9点伤害','对敌人造成9点伤害或获得3格挡',
    '若目标有易伤，对敌人造成9点伤害','对敌人造成9点伤害。\n若击杀，抽2张牌','造成2×3点伤害，造成1点伤害',
    '获得5-7点格挡','获得5-格挡','获得-5点格挡','他人获得5点-格挡','对方抽2张牌','自己失去2点能量',
    '获得2费','获得2FP','获得X点能量','获得2点能量\n获得2点能量','每回合获得2点能量',
    '抽1张牌(+:1->2)\n获得3点格挡(+:1->4)','获得5点格挡(+:5->6)\n抽2张牌或抽3张牌'
  ])assert.deepEqual(withBody(effect),{effect,mechanisms:[]},effect)
})

test('费用行紧邻类型时仍提取 FP，按物理行跨过空段，明确类型和费用前的基础标签不是效果',()=>{
  for(const header of ['１费０ＦＰ技能','技能 1费0FP','1费 0FP 技能','１費０ＦＰ／技能','技能/1费0FP']){
    assert.deepEqual(compact('晴朗\n\n'+header+'\n\n抽2张牌',[2]),{
      mechanisms:[],fpCost:0,effect:'抽2张牌',numeric:{draw:2}
    },header)
  }
  assert.deepEqual(compact('晴朗\n\n稀有 技能\n\n１费１ＦＰ技能\n抽2张牌',[2,4]),{
    mechanisms:[],fpCost:1,effect:'抽2张牌',numeric:{draw:2}
  })
  for(const label of ['打击','防御']){
    assert.deepEqual(compact('晴朗\n\n普通，技能，风\n类型：技能\n'+label+'\n１费２ＦＰ\n抽2张牌',[2]),{
      mechanisms:[],fpCost:2,effect:'抽2张牌',numeric:{draw:2}
    },label)
  }
  assert.deepEqual(compact('晴朗\n费用：1 类型：技能（＋：１→０）\n抽1张牌'),{
    mechanisms:[],upgrade:'１→０',effect:'抽1张牌',numeric:{draw:1,costUpgrade:0}
  })
  const effect='打击\n1费2FP\n抽2张牌'
  assert.deepEqual(compact('晴朗\n1费技能\n'+effect),{mechanisms:[],effect})
  assert.deepEqual(compact('晴朗\n1费 技能 // 备注 2FP (+:1->0)\n抽1张牌'),{
    mechanisms:[],effect:'抽1张牌',numeric:{draw:1}
  })
})

test('无所属行的括号不冒充效果升级，句号在括号前、普通注释中的空格均保留',()=>{
  assert.deepEqual(withBody('(+:1->0)\n抽1张牌'),{
    mechanisms:[],upgrade:'1->0',effect:'抽1张牌',numeric:{draw:1}
  })
  for(const [body,effect] of [['造成7点伤害。(+:7->9)','造成7点伤害。'],
    ['造成7点伤害(+:7->9) // 备注','造成7点伤害 // 备注']]){
    assert.deepEqual(withBody(body),{mechanisms:[],upgrade:'7->9',effect,numeric:{damage:7,upgradeDamage:9}})
  }
})

test('明确的效果与描述标题不遮挡数值，但不把条件或备选当作注释忽略',()=>{
  for(const effect of ['效果：\n对敌人造成9点伤害','描述：对敌人造成9点伤害']){
    assert.deepEqual(withBody(effect),{mechanisms:[],effect,numeric:{damage:9}})
  }
  for(const effect of ['造成7点伤害//或抽一张牌','造成7点伤害 // 若条件成立','获得2点格挡 // 每回合触发']){
    assert.deepEqual(withBody(effect),{mechanisms:[],effect})
  }
})
