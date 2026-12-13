import test from 'node:test'
import assert from 'node:assert/strict'
import {renderToStaticMarkup as html} from 'react-dom/server'
import {FullFormTips,reconcileLevels} from '../src/shell/full-form-tips.mjs'

const keyword={className:'Steps',fieldName:'Rank',label:'蓄势',levelVariableUid:'level'}
const level={uid:'level',className:'RankVar',key:'Rank'}
const ctx={tab:'cards',contentTools:{HOVER_TIP_OPTIONS:[['energy','能量'],['static:Block','格挡']]},
  drafts:{keywords:[keyword],variables:[level],tips:[{key:'Known'}],powers:[{className:'Foo',title:'专注'}]},
  state:{project:{keywordLibrary:{keywords:[{code:'Exhaust',label:'消耗',source:'game'}]}}}}
function controls(root){
  return [root,...[root?.props?.children].flat(2).filter(c=>c?.type).flatMap(controls)]
}
for(const tab of ['cards','relics'])test(tab+' · 可添加引用、移除失效项，不重复原生提示',()=>{
  let draft={uid:'saved',hoverTips:['energy','static:Block','custom:Known','custom:Missing','static:Missing','power:Old','keyword:Exhaust']}
  const form=()=>FullFormTips({ctx:{...ctx,tab},draft,setDraft:x=>{draft=x}})
  const render=()=>html(form())
  const control=label=>controls(form()).find(c=>c.props['aria-label']===label)
  const add=ref=>control('添加悬浮提示').props.onChange({target:{value:ref}})
  const remove=ref=>control('移除悬浮提示 '+ref).props.onClick()
  assert.doesNotMatch(render(),/energy|static:Block|custom:Known/)
  assert.match(render(),/power:Foo.*专注/s)
  assert.match(render(),/keyword:Steps.Rank.*仅保存/s)
  add('power:Foo')
  add('keyword:Steps.Rank')
  assert.match(render(),/不生成/)
  for(const ref of ['power:Old','custom:Missing','static:Missing','keyword:Exhaust','keyword:Steps.Rank'])remove(ref)
  assert.deepEqual(draft,{uid:'saved',hoverTips:['energy','static:Block','custom:Known','power:Foo']})
  assert.doesNotMatch(render(),/custom:Missing|static:Missing|power:Old|不生成/)
  add('keyword:Exhaust')
  remove('power:Foo')
  assert.deepEqual(draft.hoverTips,['energy','static:Block','custom:Known','keyword:Exhaust'])
})
const ref='Steps.Rank'
const other={className:'Other',key:'Other'}
const draft={keywords:[ref],upgradeKeywordsRemoved:[ref],dynamicVars:[{...level,value:2,upgrade:1},other]}
test('移除基础关键词仅移除对应等级及其升级移除标记',()=>{
  const next={...draft,keywords:[]}
  assert.deepEqual(reconcileLevels(ctx,draft,next),{...next,upgradeKeywordsRemoved:[],dynamicVars:[other]})
  assert.equal(draft.dynamicVars.length,2)
  assert.deepEqual(next.upgradeKeywordsRemoved,[ref])
})
test('改其他字段、切换升级组、共享绑定或同名不同键不误删',()=>{
  const normal={...draft,title:'新标题'}
  assert.equal(reconcileLevels(ctx,draft,normal),normal)
  const moved={...draft,keywords:[],upgradeKeywordsAdded:[ref],upgradeKeywordsRemoved:[]}
  assert.deepEqual(reconcileLevels(ctx,draft,moved),moved)
  const shared={...ctx,drafts:{...ctx.drafts,keywords:[keyword,{...keyword,fieldName:'Other'}]}}
  const left={...draft,keywords:['Steps.Other'],upgradeKeywordsRemoved:[]}
  assert.deepEqual(reconcileLevels(shared,{...draft,keywords:[ref,'Steps.Other']},left),left)
  const manual={...draft,dynamicVars:[{className:'RankVar',key:'Manual'}]}
  const next={...manual,keywords:[],upgradeKeywordsRemoved:[]}
  assert.deepEqual(reconcileLevels(ctx,manual,next),next)
  assert.equal(reconcileLevels({...ctx,tab:'relics'},draft,next),next)
})
