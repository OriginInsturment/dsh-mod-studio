import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {neighborhood,RelationGraph,StateGraph,StepGraph} from '../src/shell/mechanism-graph.mjs'
import {validateLife} from '../src/shell/mechanism-details.mjs'

const render=(component,props)=>renderToStaticMarkup(createElement(component,props))
const name='<script>throw 1</script>'
const items=['a','b','c','d'].map(id=>({id,kind:'器具',name:id,text:name,sources:[],rules:[{id:'rule-'+id,name:'规则'+id}]}))
const edges=[{kind:'依赖',from:'a',to:'b'},{kind:'触发',from:'b',to:'a'},{kind:'关联',from:'c',to:'a'},{kind:'获得',from:'b',to:'d'}]
const lib={items,edges}
test('relation graph treats symmetric links independently and never follows an indirect link automatically',()=>{
 const graph=neighborhood(edges,'a')
 assert.deepEqual(Object.values(graph).map(links=>links.map(x=>x.other)),[['b'],['b'],['c']])
 assert.equal(neighborhood(edges,'c').related[0].other,'a')
 const view=render(RelationGraph,{lib,trail:['a'],members:[items[0]],kindName:k=>k})
 assert.match(view,/范围外/)
 assert.doesNotMatch(view,/获得|<script>/)
 assert.match(view,/&lt;script&gt;/)
 assert.match(render(RelationGraph,{lib,trail:[],members:[]}),/暂无条目/)
})
test('state loops are legal, execution cycles are reported and drafts with no endpoints are readable',()=>{
 const life={states:[{id:'p',name:'已装备'}],transitions:[{name:'持续',id:'t',from:'p',to:'p',ruleId:'rule-b'}],steps:[]}
 assert.equal(validateLife(life),'')
 const states=render(StateGraph,{life,lib})
 assert.match(states,/↻/)
 assert.match(states,/b \/ 规则b/)
 life.transitions.push({id:'new'})
 assert.match(render(StateGraph,{life,lib}),/待指定/)
 life.transitions.pop()
 assert.match(render(StepGraph,{life,lib}),/添加步骤/)
 life.steps=[{id:'x',name:'触发',order:'并行',actor:'a',before:'y',priority:name,exception:'失效',repeat:true,stop:'三次',ruleId:'rule-c'},{id:'y',name:'终止',before:'x'}]
 assert.match(validateLife(life),/顺序冲突/)
 const view=render(StepGraph,{life,lib})
 for(const value of ['并行','失效','终止条件 · 三次','c / 规则c','&lt;script&gt;'])assert.ok(view.includes(value))
 assert.doesNotMatch(view,/<script>/)
})
