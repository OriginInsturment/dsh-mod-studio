import test from 'node:test'
import assert from 'node:assert/strict'
import {invalidTargets} from '../src/shell/content-event.mjs'
import {capabilities} from '../src/shell/content-fields.mjs'
import {beginForm,preparePreset} from '../src/shell/content-form.mjs'
import {CompleteSelect} from '../src/shell/content-editor.mjs'
import {readFile} from 'node:fs/promises'
import {transformClient} from '../src/transform-client.mjs'
import {renderToStaticMarkup} from 'react-dom/server'
test('the complete card effect selector retains a renamed or unavailable status',async()=>{
  const code=transformClient(await readFile(new URL('../../../client.js',import.meta.url),'utf8'))
  assert.match(code,/h\(studio\?\.select \|\| SelectInput, \{ 'aria-label': t\('card.powerName'\), value: power.name/)
  const html=renderToStaticMarkup(CompleteSelect({value:'FormerPower',options:['Artifact'],onChange(){}}))
  assert.match(html,/<option value="FormerPower" selected="">FormerPower<\/option>/)
})
test('删除目标保留失效引用',()=>{
  const stages=[{id:'INITIAL',options:[{id:'GO',target:'NEXT'}]},{id:'END',terminal:true}]
  assert.deepEqual(invalidTargets(stages),[{stage:'INITIAL',option:'GO',target:'NEXT'}])
  assert.ok(capabilities('events',{stages},{}).issue)
})
test('full event forms reject blank, reserved and duplicate normalized identifiers',()=>{
  const page=(id,target='END')=>({id,title:'路口',options:[{id:'GO',title:'前进',target}]})
  const stages=[page('INITIAL','AA'),page('AA'),{id:'END',title:'终页',terminal:true,options:[]}]
  const issue=stages=>capabilities('events',{stages}).issue
  assert.equal(issue(stages),'')
  for(const id of ['','  ','AA','aa','Start','INITIAL','end','A-A']){
    assert.ok(issue([...stages,page(id)]),id)
  }
  for(const id of ['','go','GO','bad key']){
    const copy=structuredClone(stages)
    copy[0].options.push({id,title:'另一个',target:'END'})
    assert.ok(issue(copy),id)
  }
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
