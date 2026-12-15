import test from 'node:test'
import assert from 'node:assert/strict'
import {checkAnswers,modelSource} from '../src/ai-document.mjs'
import {rulesForItem} from '../src/rule-evidence.mjs'
import {reviewRows,resolveRow} from '../src/shell/review-model.mjs'
import {buildRuleIndex} from '../src/shell/rule-workbench.mjs'
import {scenarios} from '../src/shell/mechanism-rules.mjs'

import {docs,answer} from './public-rule-fixture.mjs'
const rowsFor=(doc,items)=>reviewRows({workspace:{docs:[doc],items:[]},batch:{source:'model',id:'batch',seq:1,docIds:[doc.id],items}})

test('英文键名不能替代原文条件，只有明确成对消耗时补正单个属性键',()=>{
  const item=answer.documents[0].items[0]
  const first=item.behaviors[0]
  for(const quote of ['结合时，除非两张素材都带有消耗，否则继承消耗。','结合时，两张素材都带有消耗且能量大于2，继承消耗。',
      '若生命低于50%，结合时，两张素材都带有消耗，继承消耗。','结合时，两张素材都带有消耗，继承消耗，仅限首次。']){
    const d={...docs[0],content:docs[0].content.replace(first.quote,quote)}
    const bad={...item,fields:[],behaviors:[{...first,quote}]}
    assert.equal(checkAnswers([d],{items:[bad]},true)[0].parsed?.items.length||0,0,quote)
  }
  for(const keys of [['敌方'],['a','b'],['消耗','消耗']]){
    const wrong={...item,behaviors:[{...first,condition:{...first.condition,keys}}]}
    assert.equal(checkAnswers([docs[0]],{items:[wrong]},true)[0].parsed?.items.length||0,0)
  }
  const raw=structuredClone(answer)
  const [a]=checkAnswers(docs,raw,true)
  assert.equal(a.parsed?.items.length,1)
  const [m]=a.parsed.items
  assert.ok(modelSource(docs[0],m,new Map(),[m]).source)
  const rules=rulesForItem(docs[0],m)
  assert.deepEqual(rules[0].condition.keys,['素材1','素材2'])
  assert.deepEqual(scenarios(rules[0]).map(s=>s.value),[null,null,null,true])
  assert.deepEqual(rules[1].actions,[])
  assert.equal(rules[1].cleanup,'清空共鸣计数')
  assert.deepEqual(raw,answer)
})

test('多时机遗物保留各自数值和行号，禁止把多个效果合并成一个预设',()=>{
  const replies=checkAnswers(docs,answer,true)
  const b=replies[1]
  assert.deepEqual(b.parsed.items.map(x=>x.name),['潮声','晨钟'])
  const relic=b.parsed.items[1]
  const source=modelSource(docs[1],relic,new Map(),b.parsed.items).source
  assert.ok(source.checks.includes('effect'))
  assert.equal(source.timingReview,true)
  assert.deepEqual(relic.modelEvidence.fields,answer.documents[1].items[1].fields)
  const row=rowsFor(docs[1],b.parsed.items)[1]
  const {values}=resolveRow(row)
  assert.deepEqual([values.timing,values.effect,values.value],['','',''])
  const index=buildRuleIndex({docs,items:replies.flatMap(r=>r.parsed.items)})
  assert.deepEqual(index.groups.map(g=>g.rules.length),[2,1,2])
  assert.deepEqual(index.edges,[[index.groups[0].item.id,index.groups[1].item.id]])
})

test('two confirmed triggers cannot be flattened when fields contain just one timing',()=>{
  const relic=answer.documents[1].items[1]
  for(const key of ['all','timing','none']){
    const fields=relic.fields.filter(f=>f.line===8||f.line===10&&(key==='all'||f.key===key))
    const entry={...relic,fields}
    const items=checkAnswers([docs[1]],{items:[entry]},true)[0].parsed.items
    assert.equal(items.length,1)
    const source=modelSource(docs[1],items[0],new Map(),items).source
    assert.ok(source.timingReview)
    assert.ok(source.checks.includes('effect'))
    const {values}=resolveRow(rowsFor(docs[1],items)[0])
    assert.deepEqual([values.timing,values.effect,values.value],['','',''])
    assert.match(values.description,/战斗开始时.*回合开始时/s)
  }
})

test('多时机以外的单独限制行也保留，重复引述同一行为只出现一次',()=>{
  const limit='以上效果每场战斗仅生效一次。'
  const doc={...docs[1],content:docs[1].content+'\n'+limit}
  const relic=structuredClone(answer.documents[1].items[1])
  relic.end=11
  const lines=doc.content.split('\n')
  for(const line of [11,9,10])relic.fields.push({key:'description',line,value:lines[line-1]})
  const {parsed}=checkAnswers([doc],{items:[relic]},true)[0]
  const {values}=resolveRow(rowsFor(doc,parsed.items)[0])
  assert.equal(values.description,lines.slice(8).join('\n'))
})

test('同一时机数值冲突或跨行错配仍被拒绝',()=>{
  const old=answer.documents[1].items[1]
  const invalid={...old,fields:old.fields.filter(f=>f.line!==10||f.key==='value')}
  assert.equal(checkAnswers([docs[1]],{items:[invalid]},true)[0].parsed?.items.length||0,0)
})
