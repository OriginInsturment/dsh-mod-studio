import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement as h} from 'react'
import {renderToStaticMarkup as render} from 'react-dom/server'
import {trialLabel,buildRuleIndex,ruleGraph,changedScenarios,RuleWorkbench,RuleEvidence} from '../src/shell/rule-workbench.mjs'
import {simulate} from '../src/shell/mechanism-rules.mjs'

const entry=(id,name,kind,body,extra={})=>({id,name,kind,docId:id,line:1,excerpt:name+'\n'+body,...extra})
const items=[entry('m','界域结合','mechanism','结合时，两张素材都有消耗，继承消耗。'),
  entry('card','星火','cards','打出时，触发【界域结合】。'),entry('other','独立','powers','回合开始时抽1张牌')]
const w={version:1,items,docs:items.map(({id,excerpt:content})=>({id,title:id,content,category:'设计'}))}

test('a specified item without rules does not silently fall through to another item',()=>{
  const ctx={state:{project:{modId:'Example'},root:'R'},desktopAI:true,view:{},focus:{ruleItem:'missing'}}
  const page=render(h(RuleWorkbench,{ctx,w}))
  assert.match(page,/指定条目暂无可核对的规则/)
  assert.doesNotMatch(page,/保存决定/)
})

test('mechanism index shares the original evidence and limits impact to related items',()=>{
  const {groups,edges}=buildRuleIndex(w)
  assert.deepEqual(edges,[['m','card']])
  const rule=groups[0].rules[0]
  assert.equal(rule.source.line,2)
  assert.equal(rule.condition.op,'bothOnly')
  assert.equal(simulate(rule,{'素材1':false,'素材2':false}).value,null)
  const strict={...rule,condition:{...rule.condition,op:'all'}}
  const either={...rule,condition:{...rule.condition,op:'any'}}
  assert.equal(changedScenarios(strict,either).length,2)
  assert.equal(changedScenarios(rule,strict).length,3)
  const flow=ruleGraph(either)
  assert.ok(flow.nodes.some(n=>n.label==='继承消耗'))
  assert.ok(flow.edges.some(e=>e.label==='成立'))
  assert.ok(flow.edges.some(e=>e.label==='未成立'))
  assert.ok(!flow.nodes.some(n=>n.label.includes('素材牌被销毁')))
  assert.equal(groups[0].rules[0].condition.op,'bothOnly')
})
test('duplicate sources and removed excerpts do not become editable rules',()=>{
  const dup={...w,docs:[...w.docs,w.docs[0]]}
  assert.ok(!buildRuleIndex(dup).groups.some(g=>g.item.id==='m'))
  const removed={...w,docs:w.docs.slice(1)}
  assert.ok(!buildRuleIndex(removed).groups.some(g=>g.item.id==='m'))
})
test('review evidence shows original lines and a pending decision instead of claiming implementation',()=>{
  const html=render(h(RuleEvidence,{doc:w.docs[0],item:items[0]}))
  assert.match(html,/第 2 行/)
  assert.match(html,/推断/)
  assert.match(html,/继承消耗/)
  const ctx={state:{project:{modId:'Example'},root:'R'},desktopAI:true,view:{}}
  const page=render(h(RuleWorkbench,{ctx,w}))
  for(const name of ['规则清单','逻辑流程图','情境试算','界域结合','星火','保存决定'])assert.ok(page.includes(name),name)
  assert.doesNotMatch(page,/已实现/)
})

test('trial labels require positive source evidence for shared exhaust',()=>{
  assert.equal(trialLabel('素材1',{text:'两张素材都有消耗'}),'素材1 带消耗')
  assert.equal(trialLabel('素材1',{text:'两张素材都没有消耗'}),'素材1')
  assert.equal(trialLabel('素材2',{text:'两张素材都有保留'}),'素材2')
  assert.equal(trialLabel('领域牌',{text:'领域牌与结界牌都在手牌中'}),'领域牌')
})
