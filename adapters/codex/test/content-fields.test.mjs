import test from 'node:test'
import assert from 'node:assert/strict'
import {invalidTargets} from '../src/shell/content-event.mjs'
import {capabilities} from '../src/shell/content-fields.mjs'
import {beginForm,preparePreset} from '../src/shell/content-form.mjs'
test('删除目标保留失效引用',()=>{
  const stages=[{id:'INITIAL',options:[{id:'GO',target:'NEXT'}]},{id:'END',terminal:true}]
  assert.deepEqual(invalidTargets(stages),[{stage:'INITIAL',option:'GO',target:'NEXT'}])
  assert.ok(capabilities('events',{stages},{}).issue)
})
test('附魔关闭数值、遗物多时机及胜利保留证据',()=>{
  const ctx={tab:'enchantments',drafts:{},state:{project:{}},contentTools:{newRelic:()=>({}),uid:()=> 'new',uniqueClassName:x=>x}}
  const value={uid:'a',className:'Glow',title:'光',showAmount:false,extraText:'附文'}
  assert.deepEqual(preparePreset(ctx,value).preset,value)
  for(const timing of ['combat-victory','combat-end','multiple']){
    const timings=timing==='multiple'?['combat-end','pickup']:[timing]
    const x=beginForm({...ctx,tab:'relics'},{item:{...value,timing,timings}},'import').value
    assert.deepEqual(x.timings,timings);assert.equal(x.timing,timing==='combat-victory'?timing:'')
  }
})
