import test from 'node:test'
import assert from 'node:assert/strict'
import {catalog,itemLanguages,designSource,importSource} from '../src/shell/content-catalog.mjs'
test('a file link alone cannot attach a different design excerpt',()=>{
 const row={code:{file:'Scout.cs',className:'Scout'}}
 const item={name:'前哨',kind:'cards',docId:'d',excerpt:'行商',files:['Scout.cs']}
 const w={docs:[{id:'d',content:'行商\n前哨',category:'设计'}],items:[item]}
 assert.equal(designSource('cards',row,w),undefined)
 item.excerpt='前哨'
 assert.equal(designSource('cards',row,w),item)
 assert.equal(designSource('cards',row,{...w,items:[{...item,className:'Other'}]}),undefined)
 w.items.push({...item,id:'duplicate'})
 assert.equal(designSource('cards',row,w),undefined)
})
const card={uid:'a',className:'Card',title:'相同',pool:'HeroCardPool'}
const project={modId:'Demo',cards:[{...card,file:'Card.cs'}],cardPools:[{className:'HeroCardPool',kind:'character'}]}
const ctx={tab:'cards',drafts:{cards:[card]},state:{project},contentTools:{TYPE_LABEL:{},RARITY_LABEL:{}}}
test('归并计数、分类和同名不同类',()=>{
  const {rows,counts}=catalog(ctx,{})
  assert.equal(rows.length,1);assert.equal(counts.code,1);assert.equal(counts.draft,1)
  const other={...ctx,drafts:{cards:[card,{uid:'b',className:'Other',title:'相同',pool:'ColorlessCardPool'}]}}
  const result=catalog(other,{group:'character',query:'相同'})
  assert.equal(result.visible.length,1);assert.equal(result.groups.find(x=>x.id==='colorless').count,1)
  assert.equal(designSource('cards',rows[0],{docs:[{id:'d',category:'设计',content:'相同'}],items:[{docId:'d',name:'相同',kind:'cards'}]}),undefined)
})
test('同一条目按主语言键核对',()=>{
  const keys=['cards.json#DEMO-CARD.title','cards.json#DEMO-CARD.description','cards.json#DEMO-CARD_2.description']
  const data=itemLanguages('cards',{item:card},project,[{code:'zhs',keys},{code:'en',keys:[keys[0],keys[2]]},{code:'fra',keys:[]}])
  assert.deepEqual(data[1],{code:'en',total:2,covered:1})
  assert.equal(data[2].covered,0)
  assert.equal(itemLanguages('cards',{item:card},project,[{code:'en',keys}])[0].total,null)
})
test('按实际生成器的默认池统计并识别角色派生池',()=>{
  const ctx2={...ctx,drafts:{cards:[{uid:'new',className:'NewCard'}]},state:{project:{library:'ritsu',cardPool:'ScannedPool'}}}
  assert.equal(catalog(ctx2,{group:'colorless'}).visible.length,1)
  assert.equal(catalog({...ctx2,drafts:{...ctx2.drafts,character:{className:'Hero'}}},{group:'character'}).visible.length,1)
})
test('已手写类被生成器按类名跳过时标记冲突，不误标相似前缀',()=>{
  const data=catalog({...ctx,pending:{conflicts:['Card']},drafts:{cards:[card,{uid:'2',className:'Card2'}]}})
  assert.deepEqual(data.rows.map(r=>r.conflict),[true,false])
})
test('卡牌按多个代码池筛选、搜索；合并预设后仍能定位，同一张牌只计算一次',()=>{
  const cards=[
    {className:'Card',file:'Card.cs',pool:'HeroCardPool',pools:['HeroCardPool','HiddenPool','HiddenPool']},
    {className:'Other',file:'Other.cs',pools:['HiddenPool','SecondPool']},
    {className:'Unknown',file:'Unknown.cs'}
  ]
  const data={...ctx,state:{project:{...project,cards}}}
  assert.deepEqual(catalog(data,{pool:'HiddenPool'}).visible.map(x=>x.id),['a','code:Other.cs'])
  assert.equal(catalog(data,{query:'secondpool'}).visible[0]?.code,cards[1])
  assert.deepEqual(catalog(data,{pool:'HeroCardPool'}).visible.map(x=>x.id),['a'])
  assert.equal(catalog(data).counts.total,3)
  assert.equal(card.pool,'HeroCardPool')
})
test('导入代码卡仅保留可写主池，不将额外列表复制进预设',()=>{
  const code={className:'Echo',pool:'HeroPool',pools:['HeroPool','Signal.Group'],excludedPools:['CutPool']}
  const data={...ctx,state:{project:{...project,extraCardPools:[{className:'Signal.Group',readOnly:true}]}}}
  assert.deepEqual(importSource(data,code),{className:'Echo',pool:'HeroPool'})
  assert.deepEqual(importSource(data,{...code,pool:'Signal.Group'}),{className:'Echo'})
  assert.equal(code.pools.length,2)
})
test('特殊池显示标签可搜索，筛选用稳定 ID，代码记录不受污染',()=>{
  const cards=[{className:'Echo',file:'Echo.cs',pools:['Signal.Group']}]
  const extraCardPools=[{className:'Signal.Group',label:'信号 · 回声',kind:'other',readOnly:true}]
  const data={...ctx,drafts:{},state:{project:{...project,cards,extraCardPools}}}
  const filters={pool:'Signal.Group',query:'信号',group:'special'}
  assert.equal(catalog(data,filters).visible.length,1)
  assert.equal(catalog(data,{pool:'信号 · 回声'}).visible.length,0)
  assert.equal(cards[0].pool,undefined)
})
test('跨类型多池卡按选中池分类，未筛时每种归属只计一次',()=>{
  const cards=[{className:'Echo',file:'Echo.cs',pool:'HeroCardPool',pools:['HeroCardPool','ColorlessCardPool','NeutralPool']}]
  const data={...ctx,drafts:{},state:{project:{...project,cards}}}
  const groups=filters=>Object.fromEntries(catalog(data,filters).groups.map(x=>[x.id,x.count]))
  assert.deepEqual(groups({}),{all:1,character:1,colorless:1,derived:0})
  assert.deepEqual(groups({pool:'ColorlessCardPool'}),{all:1,character:0,colorless:1,derived:0})
  assert.equal(catalog(data,{pool:'ColorlessCardPool',group:'colorless'}).visible.length,1)
  cards[0].rarity='Token'
  assert.deepEqual(groups({}),{all:1,character:0,colorless:0,derived:1})
})

test('two card classes in one file retain independent selectable identities',()=>{
 const cards=['First','Second'].map(className=>({className,file:'Cards/Both.cs',pool:'MainPool'}))
 const data={...ctx,drafts:{},state:{project:{...project,cards}}}
 const list=catalog(data,{pool:'MainPool'}).visible
 assert.equal(new Set(list.map(x=>x.id)).size,2)
})
