import test from 'node:test'
import assert from 'node:assert/strict'
import {workflowFixture} from './fixtures.mjs'
import {writeRecord} from '../src/project-data.mjs'
import {prepare} from '../src/collaboration.mjs'
import {planArgs} from '../src/shell/collaboration.mjs'
import {tasksFor,buildRouting,resolveChoice} from '../src/shell/model-assignment.mjs'
const pair=(model,effort='')=>({model,effort})
const hosts={codex:{available:true,modelOptions:[{id:'a',efforts:['high']},{id:'b',efforts:['low']}]},dsh:{available:true,modelOptions:[{id:'d/f',efforts:['off']}]}}
const settings={revision:'r',global:{codex:pair('b','low'),dsh:pair('d/f')},project:{codex:pair('a','high')}}
const status={hosts,modelRouting:1,settings}
const documents=['灯','雨'].map((title,i)=>({id:'doc'+i,title,category:'设计',content:'## 卡牌\n### '+title+'\n费用：1'}))
const options={assign:{doc1:'dsh'},to:'codex',purpose:'recognize',display:'background',perReview:true,reviewers:{doc0:'codex',doc1:'codex'},batch:{codexReview:pair('b','low')}}
test('工程覆盖全局，逐项覆盖批次，显式跟随宿主，重排保持文档身份',async()=>{
 const rows=tasksFor({documents},options,documents)
 const overrides={[rows[1].key]:pair('a','high'),[rows[2].key]:pair('')}
 const chosen={...options,overrides}
 const routes=buildRouting(status,chosen,rows)
 assert.deepEqual(routes.routing.choices.map(c=>c.choice),[pair('a','high'),pair('a','high'),pair(''),pair('b','low')])
 const reversed=tasksFor({documents},chosen,[...documents].reverse())
 assert.deepEqual(resolveChoice(settings,chosen,reversed[0]),pair(''))
 const {project:root}=await workflowFixture()
 await writeRecord(root,'design','workspace',{version:1,items:[],docs:documents})
 const args={...planArgs({documents},chosen,hosts),...routes}
 const {children,materials}=await prepare({root,project:{modId:'ExampleMod'}},args)
 assert.deepEqual(children.map(c=>c.choice),routes.routing.choices.map(c=>c.choice))
 assert.deepEqual(children[1].dependsOn,[children[0].id])
 assert.deepEqual(children[3].dependsOn,[children[2].id])
 assert.match(materials,/仅附带本项/)
 const bad=structuredClone(args)
 bad.routing.choices[0].to='dsh'
 await assert.rejects(prepare({root,project:{modId:'ExampleMod'}},bad))
})
test('独立对照、复核、旧服务拒绝、失效模型不降级',()=>{
 const compare={...options,compare:true,perReview:false}
 const tasks=tasksFor({documents},compare,documents)
 assert.deepEqual(tasks.map(x=>x.to),['codex','dsh','dsh','codex'])
 assert.throws(()=>buildRouting({...status,modelRouting:undefined},compare,tasks))
 assert.throws(()=>buildRouting(status,{...compare,batch:{dsh:pair('missing')}},tasks))
 assert.throws(()=>buildRouting(status,{...compare,batch:{codex:pair('a','max')}},tasks))
 assert.equal(tasksFor({brief:{title:'示例'}},{to:'dsh',purpose:'review'},[])[0].role,'review')
})
