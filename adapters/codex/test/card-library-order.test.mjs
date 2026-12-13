import test from 'node:test'
import assert from 'node:assert/strict'
import {catalog} from '../src/shell/content-catalog.mjs'

const ranks=['Basic','Common','Uncommon','Rare','Ancient']
function context(rarities){
  const cards=rarities.map((rarity,i)=>({className:'C'+i,file:'Scripts/C'+i+'.cs',title:'同名',type:'Attack',rarity}))
  return {tab:'cards',drafts:{cards:[{uid:'copy',className:'Draft',rarity:'Common',title:'同名',type:'Attack'}]},
    state:{project:{cards}},contentTools:{CARD_RARITIES:[...ranks,'Token','Curse','Status','Quest','Event'],RARITY_LABEL:{},TYPE_LABEL:{}}}
}
test('card filter contains only project rarities; ascending by default, stable ties, unknown last',()=>{
  const ctx=context(['Rare','Basic','Ancient','Uncommon','Common',null])
  const order=filters=>catalog(ctx,filters).visible.map(r=>r.item.className)
  assert.deepEqual(order(),['C1','Draft','C4','C3','C0','C2','C5'])
  assert.deepEqual(order({descending:true}),['C2','C0','C3','Draft','C4','C1','C5'])
  assert.deepEqual(catalog(ctx).rarities,ranks)
  assert.deepEqual(order({descending:true,source:'code',rarity:'Common'}),['C4'])
  assert.deepEqual(order({rarity:'Curse'}),order(),'stale filters do not hide the library')
  assert.equal(ctx.state.project.cards[0].className,'C0')
  assert.equal(catalog(ctx).counts.total,7)
})
test('actual custom ranks can be filtered; a new or missing category never fabricates ten options',()=>{
  const ctx=context(['Special','Special'])
  assert.deepEqual(catalog(ctx).rarities,['Common','Special'])
  assert.equal(catalog(ctx,{rarity:'Special'}).visible.length,2)
  assert.deepEqual(catalog(context([])).rarities,['Common'])
})
