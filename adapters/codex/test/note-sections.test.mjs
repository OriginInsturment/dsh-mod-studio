import test from 'node:test'
import assert from 'node:assert/strict'
import {noteHeading,noteSections} from '../src/shell/note-sections.mjs'

const ranges=lines=>noteSections(lines).map(({kind,name,from,to})=>[kind,name,from,to])

test('named relics need no inferred fields and stop at the next declaration',()=>{
  const lines=Object.freeze(['基础遗物： 旧印','每回合开始，抽一张牌。','初始遗物: 星环',
    '初始遗物升级：辰环','拾取时获得金币。','类名：NotEvidence','描述：不属于上一条'])
  assert.deepEqual(noteSections(lines),[
    {kind:'relics',name:'旧印',from:0,to:1,fields:{name:'旧印',description:lines[1]}},
    {kind:'relics',name:'星环',from:2,to:2,fields:{name:'星环',rarity:'初始'}},
    {kind:'relics',name:'辰环',from:3,to:4,fields:{name:'辰环',description:lines[4]}}
  ])
})

test('grouped relics require a name and body; only explicit ranks are preserved',()=>{
  const lines=['升级遗物：','',' 青灯 ','回合开始时，','  获得 1 点格挡。','','','白灯','抽一张牌。',
    '普通遗物：','风铃','战斗开始时生效。','罕见遗物:','云铃','抽牌','稀有遗物：','','金铃','加一层。','','未定']
  assert.deepEqual(ranges(lines),[
    ['relics','青灯',2,4],['relics','白灯',7,8],['relics','风铃',10,11],['relics','云铃',13,14],['relics','金铃',17,18]
  ])
  const rows=noteSections(lines)
  assert.deepEqual(rows[0].fields,{name:'青灯',description:'回合开始时，\n  获得 1 点格挡。'})
  assert.deepEqual(rows.map(r=>r.fields.rarity),[undefined,undefined,'普通','罕见','稀有'])
})

test('scoped definitions retain hyphens, nested punctuation and repeated physical occurrences',()=>{
  const lines=['孤名：不在标题下','状态：','  星-火： 回合结束时：清空。','','星-火: 再次出现。',
    '附魔：','霜-1：增加伤害。','词条：','流光：按顺序。','通用词条:','破晓-暮色：遵循限制。',
    '第一体系机制：星光组合','不归属：此段只是正文。']
  assert.deepEqual(noteSections(lines),[
    {kind:'powers',name:'星-火',from:2,to:2,fields:{name:'星-火',description:'回合结束时：清空。'}},
    {kind:'powers',name:'星-火',from:4,to:4,fields:{name:'星-火',description:'再次出现。'}},
    {kind:'enchantments',name:'霜-1',from:6,to:6,fields:{name:'霜-1',description:'增加伤害。'}},
    {kind:'mechanism',subtype:'词条',name:'流光',from:8,to:8},
    {kind:'mechanism',subtype:'词条',name:'破晓-暮色',from:10,to:10},
    {kind:'mechanism',name:'星光组合',from:11,to:11}
  ])
})

test('null is a hard boundary in headings, incomplete pairs, descriptions and definition lists',()=>{
  const lines=['升级遗物：',null,'灯','抽牌','普通遗物：','钟',null,'回复生命。',
    '初始遗物：雪','保留。',null,'不得带入。','词条：','暮色：入夜。',null,'烈日：日出。',
    '附魔：',null,'迷雾：不触发。','状态：','夜：月升。']
  assert.deepEqual(ranges(lines),[['relics','雪',8,9],['mechanism','暮色',13,13],['powers','夜',20,20]])
})

test('only explicit section starts split a surrounding free-form section',()=>{
  for(const s of ['  状态：  ','附魔:','通用词条：','第一体系机制：星辰','器具池：','初始遗物升级：夜明','普通遗物：']){
    assert.equal(noteHeading(s),true,s)
  }
  for(const s of [null,undefined,'','附魔','状态：光辉','旧稿提到初始遗物：星辰','// 词条：','星辰：闪烁。']){
    assert.equal(noteHeading(s),false,s)
  }
})

test('unrelated categories, source fields and card signatures terminate the current group',()=>{
  for(const end of [
    ...['普通卡','白卡','蓝卡','金卡','先古','诅咒','初始卡','初始卡组','技能','诅咒牌','道具','下一篇'].flatMap(s=>[[s],[s+'：']]),
    ['雨滴','普通，技能','1费'],['夜雨','稀有,攻击'],['## 另一章'],['- 事件：风雨'],['【药水】露水'],
    ['类名：Spark'],['作者：百川'],['版本：测试'],['选项：回去'],['示例：不要识别'],['备注：下次再说'],
    ['这里提到另一个名字。'],['说明：别的内容'],['效果：抽两张牌'],['| 名称 | 费用 |']
  ]){
    assert.deepEqual(ranges(['普通遗物：','铜环','抽一张牌。',...end,'迟来的名字','不应进入。']),
      [['relics','铜环',1,2]],end.join('/'))
    assert.deepEqual(ranges(['词条：','闪耀：发光。',...end,'误入：不应进入。']),
      [['mechanism','闪耀',1,1]],end.join('/'))
  }
})

test('plain examples, instructions, comments and ambiguous text are not objects',()=>{
  for(const lines of [
    ['状态：','// 闪耀：只是说明','获得3点格挡：触发。'],
    ['示例：','附魔：','光辉：追加效果。'],['例如：初始遗物：青灯'],
    ['初始遗物：待定'],['初始遗物：获得一件随机遗物'],['基础遗物：备注'],
    ['普通遗物：','每回合开始时','获得一点格挡。'],['升级遗物：','// 备注','抽牌'],
    ['状态：','出血：'],['词条：','- 例子：不识别'],['附魔：','额外文本：提示'],
    ['通用词条：','123：数量'],['第一体系机制：'],['第一体系机制：例如以下内容']
  ])assert.deepEqual(noteSections(lines),[],lines.join('/'))
})

test('equipment and concept subsections remain design-only across adjacent and separated definitions',()=>{
  const groups={
    器具:['器具池','普通器具','进阶器具','特殊魔器','特殊神器','魔剑','神剑','理剑'],
    词条:['术式类型','基础咒印','器具基础类型']
  }
  for(const [subtype,labels] of Object.entries(groups)){
    for(const label of labels){
      const lines=[label+'：','新月：每回合充能。','暗夜-月：照亮夜空。','','金辉：下回合增加一点能量。']
      assert.deepEqual(noteSections(lines),[1,2,4].map(i=>({
        kind:'mechanism',subtype,name:lines[i].split('：')[0],from:i,to:i
      })),label)
    }
  }
  assert.deepEqual(noteSections(['器具池：','普通器具：','晨星：拾取时发光。','进阶器具：',
    '曙光：保留星辉。','术式类型：','回响：再次触发。']).map(r=>[r.name,r.subtype]),
    [['晨星','器具'],['曙光','器具'],['回响','词条']])
})

test('metadata, attributes and configuration lines are not equipment',()=>{
  for(const line of ['攻击：值','费用：一','攻击力：很强','防御：无','属性：体力','初始：默认',
    'name: SomeName','enabled: true','color: blue','maxCount: 3','foo: { bar: 4 }','version: alpha',
    '耐久：100','第一体系：不要当作器具','ClassName: Something','说明：可以升级','样例：假名','示范：假名',
    '火光：true','霜寒：null','配置：{名称: 星辰}','文字：[默认项]','全局：// 说明']){
    assert.deepEqual(noteSections(['器具池：',line]),[],line)
  }
})

test('an unfinished adjacent card or hero is not a relic description, but drawing cards is',()=>{
  for(const meta of ['白卡，技能','先古，攻击','普通卡，攻击','1费','X费 2FP','3FP','技能牌','初始血量70']){
    assert.deepEqual(noteSections(['普通遗物：','幻光',meta]),[],meta)
    const lines=['普通遗物：','宝珠','每回合获得1张卡','幻光',meta]
    assert.deepEqual(ranges(lines),[['relics','宝珠',1,2]],meta)
  }
})

test('trailing notes do not change the evidence or introduce new names',()=>{
  const lines=['基础遗物：铜镜 // 旧稿','照亮洞窟。 // 不用提取','  触发月升。','状态： // 有待补充',
    '星光：闪烁。 // 样例：光明','// 未知：明天再加','黑雾：无法行动。']
  const rows=noteSections(lines)
  assert.deepEqual(ranges(lines),[['relics','铜镜',0,2],['powers','星光',4,4],['powers','黑雾',6,6]])
  assert.equal(rows[0].fields.description,'照亮洞窟。\n  触发月升。')
  assert.equal(rows[1].fields.description,'闪烁。')
})

test('sentences ending in a field-like suffix do not close a multi-paragraph relic group',()=>{
  const lines=['升级遗物：','晨光','战斗开始时，当前法力类型设置为星光','每个回合开始后可切换一次当前法力类型',
    '回合开始时获得7点当前类型的法力','','雾海','首个回合开始时无消耗构造一枚星光',
    '若回合开始后没有持有任何星光，获得额外效果','提高法力上限','记录本次星光数量','']
  const rows=noteSections(lines)
  assert.deepEqual(ranges(lines),[['relics','晨光',1,4],['relics','雾海',6,10]])
  assert.equal(rows[0].fields.description,lines.slice(2,5).join('\n'))
  assert.equal(rows[1].fields.description,lines.slice(7,11).join('\n'))
})

test('a category word with a definition can name a glossary entry; only an empty label starts a group',()=>{
  const lines=['词条：','魔剑：一种物品','理剑：某种说明','零星：下回合发光。','神剑：','朝阳：闪烁。']
  assert.deepEqual(noteSections(lines).map(row=>[row.subtype,row.name]),[
    ['词条','魔剑'],['词条','理剑'],['词条','零星'],['器具','朝阳']
  ])
  assert.equal(noteHeading('魔剑：一种物品'),false)
  assert.equal(noteHeading('魔剑：'),true)
  assert.deepEqual(noteSections(['状态：','器具池：准备。']),[])
})
