import test from 'node:test'
import assert from 'node:assert/strict'
import * as parser from '../src/shell/plain-card.mjs'

const {plainCards}=parser

test('complete card headers accept reordered cost, type, rarity and joint FP without changing source offsets',()=>{
  const entries=[
    ['远行','1费，攻击，普通',{cost:'1',type:'攻击',rarity:'普通'}],
    ['云阶','技能 1费 1FP',{cost:'1',type:'技能'}],
    ['余响','普通·攻击·1费',{cost:'1',type:'攻击',rarity:'普通'}],
    ['影落','1费1FP 攻击',{cost:'1',type:'攻击'}],
    ['合照','普通，技能，０費２ＦＰ',{cost:'0',type:'技能',rarity:'普通'}],
    ['夜行','能力牌 ／ 金卡 / ｘ费',{cost:'X',type:'能力牌',rarity:'稀有'}],
    ['清涟','０费 ０FP、罕见、状态牌',{cost:'0',type:'状态牌',rarity:'罕见'}],
    ['晚风','攻击牌·1费·普通（＋：１→０）',{cost:'1',type:'攻击牌',rarity:'普通'}]
  ]
  const spans=entries.map(([name,meta])=>'  '+name+'  \n  '+meta+'\n  抽1张牌')
  const text='🌌\n'+spans.join('\n')
  const cards=plainCards(text.replaceAll('\n','\r\n'))
  assert.deepEqual(cards.map(row=>row.name),entries.map(([name])=>name))
  for(const [i,[name,,fields]] of entries.entries()){
    const excerpt=spans[i],start=text.indexOf(excerpt)
    assert.deepEqual(cards[i],{name,kind:'cards',line:3*i+2,start,end:start+excerpt.length,
      excerpt,fields:{name,...fields},headerLines:[1]})
  }
})

test('the fee reader gives literal FP to facts only and rejects partial and contradictory metadata',()=>{
  for(const [header,expected] of [
    ['普通，攻击，1费0FP',{cost:'1',fp:'0',type:'攻击',rarity:'普通'}],
    ['技能 1 费 1 FP',{cost:'1',fp:'1',type:'技能'}],
    ['１費２ＦＰ技能',{cost:'1',fp:'2',type:'技能'}],
    ['费用：1 类型：技能（＋：１→０）',{cost:'1',type:'技能'}],
    ['X费',{cost:'X'}]
  ])assert.deepEqual(parser.parseCardPrice(header),expected,header)
  for(const header of [
    '1费，2费，攻击','技能 1费 攻击','普通·攻击·1费·稀有','1费，技能，1FP，2FP','攻击 1FP',
    '普通，技能，1FP，类型 x3','1费或2费，攻击','花费1费，技能','1费-2费 技能','2.5费·攻击',
    '1费//技能','1费，攻击 // 2FP','// 1费，攻击，普通','1费·技能·获得1点能量','技能 1费\n抽1张牌'
  ])assert.equal(parser.parseCardPrice(header),undefined,header)
})

test('only a current group may supply rarity, never over an explicit grade or across a section',()=>{
  const first='仲夏\n1费，技能，普通\n抽1张牌'
  const second='仲冬\n攻击·2费\n类名：Winter'
  const third='秋分\n1费 技能\n稀有度：金卡'
  const last='薄暮\n0费 技能\n抽1张牌'
  for(const separator of ['变化：','变化：换一套数值','变化: 旧记录','## 正文','普通遗物：残片']){
    const text=['蓝卡：',first,second,third,separator,last].join('\n')
    const cards=plainCards(text)
    assert.deepEqual(cards.map(c=>c.excerpt),[first,second,third,last],separator)
    assert.deepEqual(cards.map(c=>c.fields.rarity),['普通','罕见','稀有',undefined],separator)
    assert.deepEqual(cards.map(c=>c.inherited),[undefined,{label:'蓝卡',line:1,rarity:'罕见'},undefined,undefined])
    assert.equal(cards[1].fields.className,'Winter')
  }
})

test('preserve legacy and spacer layouts; complete compact prices cannot be replaced with another line',()=>{
  const [legacy,spaced,split]=plainCards('晨光\n普通，攻击，风\n1费\n\n盛夏\n\n技能，1费，蓝卡\n\n秋霜\n稀有 技能\n１费０ＦＰ')
  assert.equal(Object.hasOwn(legacy,'headerLines'),false)
  assert.deepEqual(spaced?.headerLines,[2])
  assert.deepEqual(split?.headerLines,[1,2])
  assert.deepEqual(spaced?.fields,{name:'盛夏',type:'技能',cost:'1',rarity:'罕见'})
  for(const bad of ['普通，攻击，1费\n2费','1费，技能，罕见\n类型：攻击','普通 攻击\n2费 技能','普通 技能\n1费 稀有',
    '普通，攻击，1费\n2费 攻击','1费，攻击，普通\n费用：2','1费，攻击，普通\n稀有度：稀有'])
    assert.deepEqual(plainCards('晨光\n'+bad),[],bad)
})

test('a partial or blocked next entry never lends class, grade or type to its predecessor',()=>{
  const first='惊蛰\n1费 攻击\n造成4点伤害'
  for(const next of ['雨水\n技能','雨水\n普通 技能','雨水\n类型：技能','雨水\n类型：技能\n费用：1','雨水\n普通，技能','雨水\n1费，攻击，技能',
    '【遗物】杂记','// 示例：','变化：草稿']){
    const cards=plainCards(first+'\n'+next+'\n类名：Rain\n稀有度：金卡')
    assert.deepEqual(cards.map(c=>[c.excerpt,c.fields.className,c.fields.rarity]),[[first,undefined,undefined]],next)
  }
})

test('a missing first price cannot hide an independent priced card; labels never take the title',()=>{
  const last='禾苗\n1费，技能，普通\n类名：Seed'
  for(const unfinished of ['未定\n普通，技能','未定\n普通，技能\n类名：Draft','未定\n普通，攻击\n2费 技能']){
    const cards=plainCards(unfinished+'\n'+last)
    assert.deepEqual(cards.map(c=>[c.excerpt,c.fields.className]),[[last,'Seed']],unfinished)
  }
  for(const tags of ['加速','穿刺','加速\n穿刺','固有','防御','打击']){
    const first='仲春\n1费 技能\n'+tags
    const cards=plainCards('蓝卡：\n'+first+'\n'+last)
    assert.deepEqual(cards.map(c=>c.excerpt),[first,last])
  }
})

test('a standalone concrete type followed by a price stays with its owner, not the previous card',()=>{
  for(const type of ['攻击','能力牌','技能','状态牌']){
    const first='小满\n1费 技能\n获得1点格挡'
    const second='芒种\n'+type+'\n1费0FP\n类名：Rain'
    const cards=plainCards(first+'\n'+second)
    assert.deepEqual(cards.map(c=>c.excerpt),[first,second],type)
    assert.equal(cards[0].fields.className,undefined)
    assert.deepEqual(cards[1].headerLines,[1,2])
    assert.deepEqual(cards[1].fields,{name:'芒种',type,cost:'1',className:'Rain'})
  }
})

test('a rank heading cannot bleed through an intervening heading or named note',()=>{
  for(const intervening of ['### 溪流','备注：\n类名：Nope\n\n溪流','变化：角色修订\n溪流']){
    const first='星光\n0费 技能'
    const cards=plainCards('蓝卡：\n'+first+'\n'+intervening+'\n1费，攻击')
    assert.deepEqual(cards.map(c=>[c.name,c.fields.className,c.fields.rarity]),[
      ['星光',undefined,'罕见'],['溪流',undefined,undefined]
    ],intervening)
  }
})

test('branches do not start a new card; a following unindented card still has independent evidence',()=>{
  const next='夏至\n1费，能力，罕见\n类名：Summer'
  for(const option of ['选项一','或获得护体','选择一个效果','  分支甲','  甲']){
    for(const meta of ['  1费，攻击，普通','  普通，攻击\n  1费','  普通\n  1费 攻击']){
      const first='立春\n1费 技能\n选择：\n'+option+'\n'+meta+'\n  类名：Option'
      const cards=plainCards(first+'\n'+next)
      assert.deepEqual(cards.map(c=>[c.excerpt,c.fields.className]),[[first,undefined],[next,'Summer']],option+' '+meta)
    }
  }
  const first='星辰\n1费 技能\n选择：\n  另一种效果\n  稀有\n  1费 攻击'
  const cards=plainCards('蓝卡：\n'+first+'\n晴朗\n1费 攻击')
  assert.deepEqual(cards.map(c=>c.fields.rarity),['罕见','罕见'])
})

test('metadata, comments, instructions and examples cannot themselves be titles',()=>{
  for(const name of ['类名：Cloud','Class Name: Cloud','稀有度：普通','类型：技能','选项二','// 旧稿','备注：旧稿','注释：原型','如果有能量','对敌人造成3点伤害','X费 技能','攻击牌 1费']){
    assert.deepEqual(plainCards(name+'\n1费，攻击，普通'),[],name)
  }
  for(const marker of ['// 示例：','例子：','## 备注','~~~','<!--','/*']){
    assert.deepEqual(plainCards(marker+'\n新芽\n1费，攻击，普通'),[],marker)
  }
})

test('an embedded price in a custom tag is not a header price, and a short name is not a condition',()=>{
  const [card]=plainCards('若水\n普通，技能，祷告：1费\n0费\n抽1张牌')
  assert.deepEqual(card?.fields,{name:'若水',type:'技能',rarity:'普通',cost:'0'})
})

test('explicit upgrade comments never replace the header price or its original source',()=>{
  for(const tail of [' //升级 1=>2',' ／／ 升级：改为2费','// 升级：1=>2',' // 备注：1费1FP 攻击']){
    const text='穿云\n1费 攻击（+:1->0）'+tail+'\n加速\n造成2点伤害'
    const [card]=plainCards(text)
    assert.deepEqual(card?.fields,{name:'穿云',type:'攻击',cost:'1'},tail)
    assert.equal(card.excerpt,text)
    assert.deepEqual(card.headerLines,[1])
  }
  for(const tail of [' //或2费 攻击',' ／／ 如果有卡牌则2费',' // 0FP',' //升级 1=>2\n费用：0']){
    assert.equal(parser.parseCardPrice('1费 攻击'+tail),undefined,tail)
  }
})
