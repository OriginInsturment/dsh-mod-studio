import test from 'node:test'
import assert from 'node:assert/strict'
import {plainCards} from '../src/shell/plain-card.mjs'
import {liveOutline} from '../src/shell/live-outline.mjs'
import {instantItems} from '../src/shell/instant-items.mjs'
import {reviewRows,resolveRow} from '../src/shell/review-model.mjs'
import {sourceRange} from '../src/shell/design-model.mjs'
const doc=content=>({id:'mixed',category:'设计',title:'随手记',format:'docx',content})
const names=text=>plainCards(text).map(c=>c.name)
function review(content){
  const docs=[doc(content)]
  const batch={id:'batch',seq:1,source:'local',docIds:['mixed'],...instantItems(docs)}
  const rows=reviewRows({workspace:{docs,items:[]},batch})
  for(const r of rows)assert.equal(r.status,r.kind==='mechanism'?'design':'pending',r.name+': '+r.reason)
  for(const row of liveOutline(docs[0])){
    assert.deepEqual(sourceRange(docs[0],row),{start:row.start,end:row.end})
    assert.equal(content.replaceAll('\r\n','\n').slice(row.start,row.end),row.excerpt)
  }
  return rows
}

test('an unheaded cost and type suffice; color headings inherit rarity and an explicit card overrides it',()=>{
  const text=['微光','1费 技能','获得5点格挡','','初始卡：','防御x3','1费 技能','获得5格挡','打击x5','1费 攻击','造成6点伤害',
   '白卡：','流云','0费 技能','抽1张牌','','蓝卡：','潮汐','X费 能力','获得X点格挡','金卡：','追逐，再追逐','2费 攻击（+:2->1）','造成8点伤害',
   '旧雨','普通，技能，风','1费','获得保留','薄雾','1费 技能','抽牌'].join('\r\n')
  const rows=review(text)
  assert.deepEqual(rows.map(r=>{const v=resolveRow(r).values;return [r.name,v.rarity,v.cost,v.type]}),[
   ['微光','',1,'Skill'],['防御','Basic',1,'Skill'],['打击','Basic',1,'Attack'],['流云','Common',0,'Skill'],
   ['潮汐','Uncommon','X','Power'],['追逐，再追逐','Rare',2,'Attack'],['旧雨','Common',1,'Skill'],['薄雾','Rare',1,'Skill']])
  assert.equal(rows[1].item.facts.quantity,3)
  assert.equal(rows[2].item.facts.quantity,5)
  assert.equal(rows[6].item.excerpt,'旧雨\n普通，技能，风\n1费\n获得保留')
})

test('rare header before price, fp-only, missing type, tag after attack and special characters',()=>{
  const text=['雪灯','稀有 无法升级','1费 能力','固有','','散落','稀有 能力','1费','抽牌','','先古：','盛夏（升级＝＞丰收）','先古，技能，通用','1费，0FP','抽1张牌','',
    '辉光','普通，攻击，法术','蓄力（在敌人回合结束时，造成效果）','打击','1费1FP','造成9点伤害','','隐匿','普通，技能，通用','1FP','保留','',
    '星纹','初始，魔法：星光','1费 2FP','造成6点伤害','','残影：追加','2费2FP','追加效果','','普通','闪耀','1费','效果描述'].join('\n')
  const rows=review(text)
  assert.deepEqual(rows.map(r=>r.name),['雪灯','散落','盛夏','辉光','蓄力','隐匿','星纹','残影：追加','闪耀'])
  assert.equal(resolveRow(rows[2]).values.rarity,'Ancient')
  assert.equal(rows[2].item.facts.fpCost,0)
  assert.equal(resolveRow(rows[3]).values.type,'Attack')
  assert.deepEqual(rows[3].item.mechanisms,[rows[4].id])
  assert.equal(resolveRow(rows[5]).values.cost,'')
  assert.equal(rows[5].item.facts.fpCost,1)
  for(const n of [6,7,8])assert.equal(resolveRow(rows[n]).values.type,'')
})

test('context does not leak across documents, code, sections, examples or options',()=>{
  const text=['金卡：','月火','1费 技能','抽牌','','状态：','晨光：回合结束时抽牌','','流风','1费 技能','获得格挡',
    '~~~','假卡','1费 能力','~~~','','//注释','1费 攻击','','说明','1费 技能','','获得5格挡','1费 攻击',
    '','','## 示例','不会导入','2费 攻击','造成伤害','## 正文','新叶','０费　技能','抽1张牌'].join('\n')
  const cards=plainCards(text)
  assert.deepEqual(names(text),['月火','流风','新叶'])
  assert.equal(cards[0].fields.rarity,'稀有')
  assert.equal(cards[1].fields.rarity,undefined)
  assert.equal(cards[2].fields.cost,'0')
  assert.equal(plainCards('离歌\n1费 技能')[0].fields.rarity,undefined)
  assert.deepEqual(names('费用：1\n攻击\n造成3点伤害\n\n例子\n1费或2费 攻击\n\n普通，技能\n1费 技能'),[])
  assert.deepEqual(names('夏日\n普通，技能，攻击\n1费\n抽牌'),[])
})

test('old explicit markers remain intact and categories, nearby metadata and effects do not become names',()=>{
  const text='## 卡牌\n### 荧石\n费用：1\n类型：技能\n类名：Gem\n\n## 遗物\n### 宝石\n类名：Pearl\n稀有度：普通'
  assert.deepEqual(instantItems([doc(text)]).items.map(i=>i.name),['荧石','宝石'])
  assert.deepEqual(names('光点\n1费 技能\n获得格挡\n初始遗物：银铃\n战斗开始获得格挡'),['光点'])
  assert.equal(plainCards('光点\n1费 技能\n获得格挡\n初始遗物：银铃\n战斗开始获得格挡')[0].excerpt,'光点\n1费 技能\n获得格挡')
})

test('an explicit definition with extra text can precede a compact card cost',()=>{
  const [card,mechanism]=review('印记：\n雷鸣\n普通，攻击，祷告：云\n蓄力（在敌人回合结束时，造成效果）：造成6点伤害，并附带效果\n打击\n1费1FP\n对敌人造成9点伤害')
  assert.equal(card?.name,'雷鸣')
  assert.equal(mechanism?.name,'蓄力')
  assert.equal(resolveRow(card).values.type,'Attack')
  assert.equal(card.item.facts.fpCost,1)
})

test('role sections are independent of blank lines and cards retain exact source anchors',()=>{
  const text=['旅者','初始血量：70','初始金币：0','能量上限：3','初始遗物：星盘','战斗开始时获得1点力量。','',
    '状态：','燎原：每回合获得一点格挡。','初光：受到伤害。','','词条：','照明：消耗1层。','','附魔：','细雨：增加效果。','',
    '初始卡：','小雨x３','1费 技能','获得5格挡','普通遗物：','玉环','受到伤害后抽牌。'].join('\n')
  const rows=review(text)
  assert.deepEqual(rows.map(r=>[r.kind,r.name]),[['character','旅者'],['relics','星盘'],['powers','燎原'],['powers','初光'],
    ['mechanism','照明'],['enchantments','细雨'],['cards','小雨'],['relics','玉环']])
  assert.equal(rows[4].item.subtype,'词条')
  assert.equal(resolveRow(rows[1]).values.rarity,'Starter')
  assert.equal(resolveRow(rows[0]).values.startingGold,0)
  assert.equal(rows[0].item.notes[0],'能量上限 3')
  assert.equal(rows[6].item.facts.quantity,3)
})

test('numbered options stay in the event, not the following card or notes',()=>{
  const rows=review('特殊事件：\n\n二层-遗失的灯\n选项1-拿走：获得火光\n选项2-拒绝：离开\n其他玩家：\n选项3-旁观：获得金币\n\n光芒\n稀有 无法升级\n1费 能力\n固有\n\n普通事件\n旅店：\n选项1-休息：回复生命\n选项2-离开：退出')
  assert.deepEqual(rows.map(r=>[r.kind,r.name]),[['events','遗失的灯'],['cards','光芒'],['events','旅店']])
  assert.equal(rows[0].item.eventParts[0].choices.length,3)
  assert.doesNotMatch(rows[0].item.excerpt,/光芒/)
  assert.equal(rows[2].item.eventParts[0].choices[0].text,'休息')
})

test('joined sections and header-only curses are not effects of their neighbours',()=>{
  const content=['事件：小屋','分支：A.前进','B.回头','状态：','暗色：持续到下回合。','初始遗物：古玉','抽牌。','',
    '诅咒-黑雾：','不能被打出','虚无','抽到时失去1点生命','','加护-轻羽','无法被打出','当抽到时恢复1点生命',
    '','诅咒：','浅伤','无法被打出','留在手中。','',
    '风羽','0费 技能','获得格挡','第一体系机制：云雨&流星','词条：','飞翔：消耗风。'].join('\n')
  const rows=review(content)
  assert.deepEqual(rows.map(r=>r.name),['小屋','暗色','古玉','诅咒-黑雾','加护-轻羽','浅伤','风羽','云雨&流星','飞翔'])
  assert.equal(resolveRow(rows[3]).values.type,'Curse')
  assert.equal(resolveRow(rows[3]).values.cost,'')
  assert.equal(resolveRow(rows[4]).values.type,'')
  assert.doesNotMatch(rows[0].item.excerpt,/状态|古玉/)
  assert.doesNotMatch(rows[6].item.excerpt,/体系/)
  assert.deepEqual(names('空白\n不能被打出\n\n说明：测试\n无法被打出'),[])
})

test('typed and structured documents stop at a new declared relic',()=>{
  const more='初始遗物：旧钟\n开始时获得1金币。'
  for(const start of ['## 卡牌\n### 暮色\n类型：攻击\n费用：1','卡牌：霜华\n类型：攻击\n费用：1','遗物：风铃\n描述：抽牌。']){
    const items=instantItems([doc(start+'\n'+more)]).items
    assert.equal(items.at(-1)?.name,'旧钟')
    assert.equal(items.at(-1)?.excerpt,more)
    for(const item of items.slice(0,-1))assert.doesNotMatch(item.excerpt,/旧钟/)
  }
})

test('a hero with no separating blank line cannot be absorbed into the previous card',()=>{
  const [card,hero,relic]=review('青灯\n1费 技能\n获得2点格挡\n旅者\n初始生命80\n初始金币99\n初始遗物：夜色')
  assert.equal(card.item.excerpt,'青灯\n1费 技能\n获得2点格挡')
  assert.equal(resolveRow(card).values.block,2)
  assert.equal(resolveRow(hero).values.maxHp,80)
  assert.equal(relic.name,'夜色')
})

test('numbered explicit event and Word example boundaries are honored by both projections',()=>{
  const content='样例：\n测试卡\n1费 攻击\n造成3点伤害\n\n事件：相遇\n选项1-前进：失去1点生命\n选项2-离开：无'
  assert.deepEqual(liveOutline(doc(content)).map(r=>r.name),['相遇'])
  const rows=review(content)
  assert.deepEqual(rows.map(r=>r.name),['相遇'])
  assert.equal(rows[0].item.eventParts[0].choices.length,2)
  const sample='示例：\n角色：示范者\n初始生命70\n初始金币80\n\n明灯\n2费 技能\n抽牌'
  assert.deepEqual(review(sample).map(r=>r.name),['明灯'])
})

test('an inline starting relic does not end its character, and metadata is not an equipment name',()=>{
  const rows=review('旅人\n初始血量：80\n初始金币：99\n初始遗物：星环\n战斗开始时抽1张牌。\n异常机制：\n燃烧：造成伤害\n异常值：30\n\n器具池：\n青灯：每回合充能。\n攻击力：1\n夜灯：获得1点格挡。')
  assert.deepEqual(rows.map(r=>r.name),['旅人','星环','异常机制','燃烧','青灯','夜灯'])
  assert.equal(rows[1].item.excerpt,'初始遗物：星环\n战斗开始时抽1张牌。')
})

test('an intervening hero clears the rarity, and a choice price is never a card',()=>{
  const text='蓝卡：\n流云\n1费 技能\n抽1张牌\n\n旅者\n初始生命80\n初始金币99\n\n亮光\n1费 攻击\n造成3点伤害'
  assert.equal(plainCards(text).at(-1).fields.rarity,undefined)
  const branch='白卡：\n流光\n1费 技能\n选择：\n  获得护体\n  2费\n  获得5点格挡'
  const [card]=review(branch)
  assert.equal(card.name,'流光')
  assert.equal(resolveRow(card).values.cost,1)
  assert.match(resolveRow(card).values.description,/2费\n  获得5点格挡/)
  assert.equal(resolveRow(card).values.block,'')
})

test('compact cards can follow a block label, fullwidth price or FP price without a blank',()=>{
  for(const first of ['1费 攻击\n效果：\n造成6点伤害','普通，攻击\n１费\n造成6点伤害','普通，攻击\n1FP\n造成6点伤害']){
    const content='白卡：\n甲牌\n'+first+'\n乙牌\n1费 技能\n获得5格挡'
    const rows=review(content)
    assert.deepEqual(rows.map(r=>r.name),['甲牌','乙牌'])
    assert.equal(rows[0].item.excerpt,'甲牌\n'+first)
  }
  for(const starts of ['初始 血量：80','初始费用：3\n初始血量：80','初始 费用：3\n初始 血量：80']){
    const text='蓝卡：\n微云\n1费 技能\n抽1张牌\n旅者\n'+starts+'\n初始金币99'
    assert.deepEqual(review(text).map(r=>r.name),['微云','旅者'])
  }
})

test('rank field overrides the group, tag lines never replace a name and an explicit basic name can stand alone',()=>{
  const rows=review('初始卡组：\n凝神\n初始，技能\n保留\n1费\n抽1张牌\n打击\n1费 攻击\n造成6点伤害\n防御\n1费 技能\n获得5点格挡\n白卡：\n飞花\n1费 技能\n稀有度：稀有\n获得2点格挡')
  assert.deepEqual(rows.map(r=>r.name),['凝神','打击','防御','飞花'])
  assert.equal(resolveRow(rows[3]).values.rarity,'Rare')
  assert.equal(resolveRow(rows[3]).values.description,'获得2点格挡')
  const [card,event]=review('明灯\n1费 技能\n抽1张牌\n远山\n选项1-前进：获得好处\n选项2-离开：无')
  assert.equal(card.item.excerpt,'明灯\n1费 技能\n抽1张牌')
  assert.equal(event.name,'远山')
  const item='鸣笛\n普通，技能，通用\n1费\n可使用玉瓶补充次数（使用后放回牌堆）'
  assert.deepEqual(liveOutline(doc(item)).map(r=>r.name),['鸣笛'])
})
