import test from 'node:test'
import assert from 'node:assert/strict'
import {renderFlowClass} from '../src/flow-class.mjs'
import {flowReplacement} from '../src/flow-write.mjs'
import {flowCatalog} from '../src/flow-catalog.mjs'
import {parseClass} from '../src/entry-csharp.mjs'
import {fingerprint} from '../src/entry-transaction.mjs'
import {freshFlow,step,methods} from '../src/shell/flow-model.mjs'

const fixture=(name,indices,options)=>({namespace:'Demo.Effects',name,flows:indices.map(i=>freshFlow(i)),options})
const card=fixture('FrostCard',[0],{cost:0,cardType:'Attack',rarity:'Uncommon'})
const relic=fixture('GlobeRelic',[1,2,8],{rarity:'Rare'})
const power=fixture('FrostPower',[3,4,10],{powerType:'Buff'})
const render=(model,override={})=>renderFlowClass({library:'base',...model,...override})

test('full classes keep each callback addressable for later Roslyn flow edits on both frameworks',async()=>{
 for(const library of ['base','ritsu']){
  for(const model of [card,relic,power]){
   const source=render(model,{library})
   assert.match(source,/namespace Demo\.Effects;/)
   assert.match(source,library==='base'?/: Custom\w+Model\b/:/: Mod\w+Template\b/)
   assert.doesNotMatch(source,/res:\/\/|TODO/)
   for(const flow of model.flows){
    const result=await flowReplacement(source,flow)
    assert.equal(result.className,model.name)
    assert.equal(result.method,methods[flow.trigger])
    assert.equal(result.after,source)
   }
   if(model===power){
    const [info]=await parseClass('',{kind:'structureBatch'},[source])
    const files=[{path:'Scripts/FrostPower.cs',fingerprint:fingerprint(source),...info}]
    const catalog=await flowCatalog({files},{text:async()=>({text:source})})
    assert.equal(catalog[0]?.type,'Demo.Effects.FrostPower')
    assert.equal(catalog[0]?.powerType,'Buff')
   }
  }
 }
})

test('registration, block indicator and targeting use the active framework and actual step requirements',()=>{
 for(const library of ['base','ritsu']){
  const enemy=render(card,{library})
  assert.match(enemy,/CardPools\.ColorlessCardPool/)
  assert.match(enemy,/base\(0, CardType.Attack, CardRarity.Uncommon, TargetType.AnyEnemy, true\)/)
  assert.match(enemy,/GainsBlock => true;/)
  assert.match(enemy,/MaxUpgradeLevel => 0;/)
  assert.match(enemy,library==='base'?/\[Pool\(/:/\[RegisterCard\(/)
  const read=render(card,{library,flows:[freshFlow(9)]})
  assert.match(read,/TargetType.AnyEnemy/)
  const self=render(card,{library,flows:[{version:1,trigger:'play',steps:[step('energy',1)]}],options:{cost:9,cardType:'Skill',rarity:'Common'}})
  assert.match(self,/base\(9, CardType.Skill, CardRarity.Common, TargetType.Self, true\)/)
  assert.doesNotMatch(self,/GainsBlock/)
  assert.match(render(relic,{library}),/RelicPools\.SharedRelicPool/)
  assert.match(render(relic,{library}),library==='base'?/\[Pool\(/:/\[RegisterRelic\(/)
  const debuff=render(power,{library,options:{powerType:'Debuff'}})
  assert.match(debuff,/PowerType.Debuff;/)
  assert.match(debuff,/PowerStackType.Counter;/)
  assert.equal(debuff.includes('[RegisterPower]'),library==='ritsu')
 }
})

test('reject mixed models, duplicate hooks, self-references, extra options and forged generated code',()=>{
 for(const flows of [[],[...card.flows,...power.flows],[freshFlow(1),freshFlow(1)],Array(1),[{}]])
  assert.throws(()=>render(relic,{flows}))
 const self=step('applyPower',1,{recipient:'self',power:'Demo.Effects.FrostPower'})
 assert.throws(()=>render(power,{flows:[{version:1,trigger:'powerTurn',steps:[self]}]}),/依赖/)
 for(const namespace of ['System.Demo','Demo; using Bad','A..B','@class','Demo.class','Demo.\nName',null,'a'.repeat(180)])
  assert.throws(()=>render(card,{namespace}))
 for(const name of ['9name','Hit;','A.B','class','OnPlay','CustomCardModel','A\n#error','../Abc',undefined])
  assert.throws(()=>render(card,{name}))
 for(const options of [null,{},'abc',{...card.options,extra:1},{...card.options,cardType:'Attack;Bad()'},{...card.options,rarity:'Unique'}])
  assert.throws(()=>render(card,{options}))
 for(const cost of [NaN,Infinity,-1,1.5,10,'1',true])
  assert.throws(()=>render(card,{options:{...card.options,cost}}))
 assert.throws(()=>render(relic,{library:'unknown'}))
 assert.throws(()=>render(relic,{options:card.options}))
 assert.throws(()=>render(power,{options:{powerType:'None'}}))
})
