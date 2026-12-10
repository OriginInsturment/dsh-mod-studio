import test from 'node:test'
import assert from 'node:assert/strict'
import {beginForm,preparePreset,commitPreset,upgradeValue} from '../src/shell/content-form.mjs'
import {patchEffect,effectRows} from '../src/shell/content-model.mjs'
import {normalizeDrafts} from '../../../index.js'
const base={className:'Demo',uid:'a',title:'A',cost:2,damage:6,hasAttack:true,dynamicVars:[{className:'X',key:'X',value:3}]}
const ctx={tab:'cards',state:{project:{}},drafts:{cards:[base]},contentTools:{normalizeCard:x=>x,newCard:()=>({}),uniqueClassName:v=>v+'2',uid:()=> 'new'}}
test('appearance survives draft normalization and reopening without altering starter flags or pool',async()=>{
  for(const appearance of ['pool','starter','generated']){
    let drafts=ctx.drafts
    const card={...base,appearance,starter:appearance!=='starter',starterFor:'Hero',starterCount:3,pool:'HeroPool'}
    assert.ok(await commitPreset({...ctx,updateDrafts:f=>{drafts=f(drafts)},flushDrafts:async()=>{}},card))
    const stored=normalizeDrafts(JSON.parse(JSON.stringify(normalizeDrafts(drafts))))
    const reopened=beginForm({...ctx,drafts:stored},stored.cards[0],'edit').value
    for(const key of ['appearance','starter','starterFor','starterCount','pool'])assert.equal(reopened[key],card[key],key)
  }
})
test('import summary follows structured effects, not scanner placeholder zeroes',()=>{
  const value={title:'预览',className:'Imported',description:'造成 6 点伤害。',damage:0,block:5,cards:1,upgradeBlock:2,upgradeCards:1}
  const form=beginForm(ctx,value,'import')
  assert.deepEqual(form.recognized,['名称','描述','获得格挡','抽牌'])
  assert.deepEqual(effectRows(form.value).map(r=>[r.field,r.value,r.after]),[['block',5,7],['draw',1,2]])
})
test('绝对值仅转换一次，复制清除来源并隔离嵌套对象',()=>{
  const card=patchEffect(base,effectRows(base)[0],{after:9})
  const {preset:p}=preparePreset(ctx,{...card,costUpgrade:upgradeValue(2,1),dynamicVars:[{...card.dynamicVars[0],upgrade:upgradeValue(3,5)}]})
  const reopened=beginForm(ctx,{item:p},'edit').value
  assert.deepEqual([reopened.upgradeDamage,reopened.costUpgrade,reopened.dynamicVars[0].upgrade],[3,-1,2])
  const copy=beginForm(ctx,{item:{...p,file:'x.cs'}},'copy').value
  assert.equal(copy.file,undefined);assert.notEqual(copy.uid,p.uid);assert.notEqual(copy.dynamicVars,p.dynamicVars)
  assert.ok(preparePreset(ctx,{...base,uid:'b'}).issue)
  assert.ok(preparePreset(ctx,{...base,upgradeDamage:-1}).issue)
})
test('锁拒绝和保存失败保留旧预设及其他变更',async()=>{
  let drafts=ctx.drafts
  const updateDrafts=fn=>{drafts=fn(drafts)}
  const flushDrafts=async()=>{drafts={...drafts,other:true};throw Error('fail')}
  assert.equal(await commitPreset({...ctx,updateDrafts:()=>{},flushDrafts},base),false)
  assert.equal(await commitPreset({...ctx,updateDrafts,flushDrafts},{...base,title:'changed'}),false)
  assert.equal(drafts.cards[0],base);assert.equal(drafts.other,true)
})
test('切换工程、同名异类或保存中另一次更新，不得跨记录回滚',async()=>{
  const other={...ctx,drafts:{...ctx.drafts,relics:[{className:'Other',uid:'r'}]}}
  assert.ok(preparePreset(other,{...base,uid:'n',className:'Other'}).issue)
  let active=true,drafts=ctx.drafts
  const updateDrafts=fn=>{drafts=fn(drafts)}
  const newer={...base,title:'新版本'}
  const flushDrafts=async()=>{drafts={cards:[newer]};throw Error('fail')}
  assert.equal(await commitPreset({...ctx,updateDrafts,flushDrafts},base),false)
  assert.equal(drafts.cards[0],newer)
  assert.equal(await commitPreset({...ctx,isCurrentProject:()=>active,updateDrafts,flushDrafts:async()=>{active=false}},base),false)
})
test('只读导入的事件缺少可玩初始页时不会把结束页当作初始页',()=>{
  const fresh={stages:[{id:'INITIAL',title:'初始页',options:[{id:'GO',target:'END'}]},{id:'END',terminal:true,title:'结束页'}]}
  const event=beginForm({...ctx,tab:'events',contentTools:{...ctx.contentTools,newSimple:()=>structuredClone(fresh)}},{item:{className:'Event',stages:[fresh.stages[1]]}},'import')
  assert.equal(event.value.stages[0].id,'INITIAL')
  assert.ok(event.manual.length)
})

test('草稿恢复按开始编辑时的正式值校验，移池、起始归属或删除均不覆盖',async()=>{
  for(const updated of [[{...base,pool:'Other'}],[{...base,starter:true}],[]]){
    const prev={cards:updated}
    let changed
    const c={...ctx,updateDrafts:f=>{changed=f(prev)},flushDrafts:async()=>{}}
    assert.equal(await commitPreset(c,{...base,title:'未保存'},JSON.stringify(base)),false)
    assert.equal(changed,prev)
  }
})

test('unknown imported cost never inherits a template cost or silently saves as zero',()=>{
  const imported=beginForm({...ctx,contentTools:{...ctx.contentTools,newCard:()=>({cost:1})}},{className:'Code',title:'代码牌'},'import').value
  assert.equal(imported.cost,null)
  for(const cost of [null,'',undefined,' '])assert.match(preparePreset(ctx,{...imported,cost}).issue,/费用未识别/)
  for(const card of [{cost:0},{cost:null,costX:true}])assert.equal(preparePreset(ctx,{...imported,...card}).issue,'')
})
