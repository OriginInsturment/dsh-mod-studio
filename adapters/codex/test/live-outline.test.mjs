import test from 'node:test'
import assert from 'node:assert/strict'
import {wordXmlToText} from '../../../docx.js'
import {insertTemplate} from '../src/shell/design-templates.mjs'
import {sourceRange} from '../src/shell/design-model.mjs'
import {liveOutline} from '../src/shell/live-outline.mjs'

const doc=content=>({id:'writing',category:'设计',content})
const names=content=>liveOutline(doc(content)).map(row=>[row.kind,row.name])

test('each blank template waits for a name; edits and deletion need no extraction or saved item',()=>{
  for(const [label,kind] of Object.entries({
    卡牌:'cards',角色:'character',状态:'powers',遗物:'relics',药水:'potions',事件:'events',附魔:'enchantments',
    机制:'mechanism',先古:'ancient',怪物:'monster',充能球:'orb'
  })){
    const {text,caret}=insertTemplate('',0,label)
    for(const title of ['','星','Star Fire','']){
      const input=Object.freeze(doc(text.slice(0,caret)+title+text.slice(caret)))
      const rows=liveOutline(input)
      assert.deepEqual(rows.map(row=>[row.kind,row.name]),title?[[kind,title]]:[],label)
      if(title){
        assert.equal(rows[0].excerpt,input.content.slice(text.indexOf('###')).trimEnd())
        assert.ok(!('candidate' in rows[0])&&!('preset' in rows[0]))
      }
    }
  }
})

test('adjacent identical paragraphs have distinct stable anchors and exact normalized editor ranges',()=>{
  const entry='### 星火\n费用：1\n效果：抽牌。'
  const before='序章🌅'+'长段'.repeat(24000)+'\n## 卡牌\n'
  const text=before+entry+'\n'+entry+'\n\n## 备注\n之后的想法'
  const input={...doc(text.replaceAll('\n','\r\n')),external:true,format:'md'}
  const rows=liveOutline(input)
  assert.deepEqual(rows.map(row=>row.line),[3,6])
  assert.deepEqual(rows,liveOutline({...input}))
  assert.notEqual(rows[0].id,rows[1].id)
  for(const [i,row] of rows.entries()){
    const start=before.length+i*(entry.length+1)
    assert.equal(row.docId,input.id)
    assert.equal(row.start,start)
    assert.equal(row.end,start+entry.length)
    assert.equal(row.excerpt,entry)
    assert.deepEqual(sourceRange(input,row),{start:row.start,end:row.end})
  }
})

test('typed headings, mixed depth and plain imports preserve spelling and stop at unrelated sections',()=>{
  assert.deepEqual(names([
    '# 设计稿','## 1. 卡牌设计','### **星火** ###','#### 费用：1','### Night Watch',
    '## 备注','### 别当作卡牌','## Relic - Jade Ring','## 机制 | 共鸣','## 怪物规则：夜巡',
    '【先古】晨雾','怪物：巡林狼','充能球','名称：月光','被动时机：回合结束','名称：夜露',
    '卡牌：星火','【卡牌】余辉','遗物：','**名称**：玉环','稀有度：普通'
  ].join('\n')),[
    ['cards','星火'],['cards','Night Watch'],['relics','Jade Ring'],['mechanism','共鸣'],
    ['monsterRule','夜巡'],['ancient','晨雾'],['monster','巡林狼'],['orb','月光'],['orb','夜露'],
    ['cards','星火'],['cards','余辉'],['relics','玉环']
  ])
})

test('bullets, numbered and bold names do not capture costs, effects or descriptive text',()=>{
  const text=['一、卡牌','1. **晨光一击**：攻击','- **费用**：1','- 效果：造成 6 点伤害。',
    '2、星火（1费，普通）：抽牌','3) 余晖','**暮色**','- 月光：保留','二、遗物','（一）**玉环** — 罕见'].join('\n')
  const rows=liveOutline(doc(text))
  assert.deepEqual(rows.map(row=>row.name),['晨光一击','星火','余晖','暮色','月光','玉环'])
  assert.equal(rows[0].excerpt,'1. **晨光一击**：攻击\n- **费用**：1\n- 效果：造成 6 点伤害。')
  assert.equal(rows.at(-1).kind,'relics')
})

test('locate only the selected table row, using the name column, not the first or empty cells',()=>{
  const text=['## 卡牌','| 费用 | 名称 | 效果 |','| --: | :--- | --- |','| 1 | **星火** | 抽牌 |',
    '| 2 | | 尚未命名 |','| 2 | 星火 | 叠层 |','','## 遗物','Name | Rarity','--- | ---','玉环 | Rare'].join('\n')
  const rows=liveOutline(doc(text))
  assert.deepEqual(rows.map(({kind,name,line,excerpt})=>[kind,name,line,excerpt]),[
    ['cards','星火',4,'| 1 | **星火** | 抽牌 |'],['cards','星火',6,'| 2 | 星火 | 叠层 |'],
    ['relics','玉环',11,'玉环 | Rare']
  ])
  for(const row of rows)assert.equal(text.slice(row.start,row.end),row.excerpt)
})

test('no invented titles, example code, generic headings, list labels or ordinary paragraphs',()=>{
  assert.deepEqual(names([
    '### 无分类','## 卡牌','### ','费用：1','- 类型：攻击','- **效果：** 获得护甲。','### 说明',
    '这里的卡牌：不是新条目。','### 备注','- 注意：数值尚未确认。','### 名称：','### ---','**费用**：2',
    '~~~~md','## 遗物','### 假名','~~~','遗物：仍然是代码','~~~~','\x60\x60\x60','卡牌：示例','\x60\x60\x60'
  ].join('\n')),[])
})

test('only actual design bodies are indexed, regardless of imported file path or draft status',()=>{
  const input={...doc('卡牌：星火'),external:true,sourcePath:'path.docx',status:'草稿'}
  assert.deepEqual(liveOutline(input).map(row=>row.name),['星火'])
  for(const patch of [{category:'参考'},{category:'废案'},{referenceOnly:true},{content:null},{content:' \n'}]){
    assert.deepEqual(liveOutline({...input,...patch}),[])
  }
})

test('the DOCX converter emits multi-line rows; preserve their original paragraph offsets',()=>{
  const p=value=>'<w:p><w:t>'+value+'</w:t></w:p>'
  const tr=cells=>'<w:tr>'+cells.map(c=>'<w:tc>'+p(c)+'</w:tc>').join('')+'</w:tr>'
  const content=wordXmlToText(p('卡牌')+'<w:tbl>'+tr(['费用','名称','说明'])+
    tr(['1','星火','抽牌'])+tr(['2','晨光','保留'])+'</w:tbl>'+p('机制')+p('名称：回响'))
  const input={...doc(content),format:'docx',external:true}
  const rows=liveOutline(input)
  assert.deepEqual(rows.map(row=>[row.kind,row.name]),[['cards','星火'],['cards','晨光'],['mechanism','回响']])
  assert.deepEqual(rows.map(row=>row.excerpt),['1\n | 星火\n | 抽牌\n |','2\n | 晨光\n | 保留\n |','名称：回响'])
  for(const row of rows)assert.deepEqual(sourceRange(input,row),{start:row.start,end:row.end})
})

test('adjacent name fields are independent; a repeated heading field is not another item',()=>{
  const text='卡牌\n名称：星火\n费用：1\n名称：星火\n费用：2\n### 余晖\n名称：余晖\n费用：3'
  assert.deepEqual(liveOutline(doc(text)).map(row=>row.excerpt),[
    '名称：星火\n费用：1','名称：星火\n费用：2','### 余晖\n名称：余晖\n费用：3'
  ])
})

test('a blank between heading and fields preserves the entry without swallowing the following paragraph',()=>{
  const item='### 星火\n\n- Class Name: Spark\n- 费用：1\n\n效果：\n- 造成 6 点伤害\n- 抽一张牌'
  const text='## 卡牌\n'+item+'\n\n另外一段话\n## 备注\n- 讨论：不要当卡牌'
  assert.deepEqual(liveOutline(doc(text)).map(row=>row.excerpt),[item])
})

test('typed headings supersede tables and plain categories end at unrelated sections',()=>{
  const text='## 卡牌\n| 名称 | 费用 |\n| -- | -- |\n| 星火 | 1 |\n## 机制 | 共鸣\n遗物：玉环\n## 备注\n### 讨论'
  assert.deepEqual(names(text),[['cards','星火'],['mechanism','共鸣'],['relics','玉环']])
})

test('a name repeating the heading after a blank belongs to that same selectable paragraph',()=>{
  const input=doc('## 卡牌\n### 星火\n\n名称：星火\n费用：2')
  const rows=liveOutline(input)
  assert.deepEqual(rows.map(row=>[row.kind,row.name,row.line]),[['cards','星火',2]])
  assert.equal(input.content.slice(rows[0].start,rows[0].end),'### 星火\n\n名称：星火\n费用：2')
  assert.deepEqual(sourceRange(input,rows[0]),{start:rows[0].start,end:rows[0].end})
  assert.deepEqual(names('## 卡牌\n### 星火\n费用：1\n\n名称：星火\n费用：2'),[['cards','星火'],['cards','星火']])
})

test('lists under an effect field are part of the card, not new cards',()=>{
  const input=doc('## 卡牌\n### 充能\n效果：\n- 选择一张卡牌加入手牌\n- 消耗所有能量\n- 耗尽')
  const rows=liveOutline(input)
  assert.deepEqual(rows.map(row=>[row.kind,row.name]),[['cards','充能']])
  assert.equal(rows[0].excerpt,'### 充能\n效果：\n- 选择一张卡牌加入手牌\n- 消耗所有能量\n- 耗尽')
  assert.equal(input.content.slice(rows[0].start,rows[0].end),rows[0].excerpt)
})

test('field lists do not invent a name for an unfinished template, even when the field is a bullet',()=>{
  const text='## 卡牌\n### \n- **效果：**\n\n- 耗尽\n- 充能\n### 晨光\n费用：2'
  assert.deepEqual(names(text),[['cards','晨光']])
})

test('distinguish item lists from field lists by structure, not verbs',()=>{
  const text='## 卡牌\n- 充能\n  - **效果**：\n    - 重新抽取\n    - **任意短语**：另一个分支\n- 造成回声\n- 消耗所有能量\n- 耗尽'
  assert.deepEqual(names(text),[['cards','充能'],['cards','造成回声'],['cards','消耗所有能量'],['cards','耗尽']])
  const numbered='## 卡牌\n1. 充能\n效果：\n- 第一段\n- 第二段\n2. 余晖\n描述：\n1. 选项甲\n2. 选项乙\n\n- 星火\n- 暮光'
  assert.deepEqual(names(numbered),[['cards','充能'],['cards','余晖'],['cards','星火'],['cards','暮光']])
})
