import test from 'node:test'
import assert from 'node:assert/strict'
import {SHELL_NAV_GROUPS as nav, overviewCounts, pendingItems, libraryImpact} from '../src/shell/model.mjs'
test('navigation keeps tuples and drops more',()=>{
  assert.ok(nav.flatMap(x=>x.items).every(x=>x.length===2 && x[0]!=='more'))
  assert.deepEqual(nav[0].items.map(x=>x[0]),['overview','design','code','verify','analysis'])
  assert.equal(nav.at(-1).label,'nav.project')
})
test('overview counts code and presets independently',()=>{
  const counts=overviewCounts({project:{cards:[1,2,3]}},{cards:[1,2]})
  assert.equal(counts.length,10)
  assert.deepEqual(counts.slice(0,2),[{kind:'character',code:0,preset:0,total:0},{kind:'cards',code:3,preset:2,total:5}])
})
test('pending items omit zero counts and order languages',()=>{
  assert.deepEqual(pendingItems(null),[])
  assert.deepEqual(pendingItems({conflicts:['a'],unwritten:0,missingLocalization:{jpn:0,en:5}}),
    [{tone:'bad',key:'conflict',count:1},{tone:'warn',key:'localization',lang:'en',count:5}])
})
test('migration counts unique C# files by ownership',()=>{
  const state={manifest:{files:['Cards/A.cs','loc/zhs/cards.json']},scan:{items:['Cards\\A.cs','Hooks/B.cs','Hooks/B.cs'].map(file=>({file}))}}
  assert.deepEqual(libraryImpact(state),{generated:1,handwritten:1})
})
