import test from 'node:test'
import assert from 'node:assert/strict'
import {prepare} from '../src/collaboration.mjs'
import {workflowFixture} from './fixtures.mjs'
import {writeRecord} from '../src/project-data.mjs'
import {peerEvidence} from '../src/shell/collaboration-page.mjs'
import {planArgs} from '../src/shell/collaboration.mjs'
import {ordered,setStrategy} from '../src/shell/assignment-editor.mjs'
const documents=['夜暗','雷横','Nova'].map((title,i)=>({title,id:'d'+i,category:'设计',content:'## 卡牌\n### '+title+'\n效果：抽一张牌。'}))
const hosts={dsh:{available:true},codex:{available:true}}
const opts={purpose:'recognize',to:'dsh',display:'background'}
async function fixture(){
 const {project:root}=await workflowFixture()
 const save=docs=>writeRecord(root,'design','workspace',{version:1,items:[],docs})
 await save(documents)
 return {state:{root,project:{modId:'ExampleMod'}},save}
}
test('五种文档分配仅包含选中的全文、复核依赖及正确数量',async()=>{
 const {state,save}=await fixture()
 const rows=documents.slice(0,2)
 for(const [mode,n] of Object.entries({smart:2,manual:2,parallel:2,compare:4,audit:3})){
  const args=planArgs({documents:rows},{...opts,...setStrategy(rows,'dsh',mode)},hosts)
  const result=await prepare(state,args)
  assert.equal(result.children.length,n)
  assert.doesNotMatch(result.materials,/Nova/)
  assert.equal(result.digest,(await prepare(state,args)).digest)
  if(mode==='audit')assert.deepEqual(result.children[2].dependsOn,result.children.slice(0,2).map(x=>x.id))
  if(mode==='compare')assert.deepEqual(result.children.map(x=>x.to),['dsh','codex','dsh','codex'])
  if(['smart','parallel'].includes(mode))assert.equal(new Set(result.children.map(x=>x.to)).size,2)
 }
 assert.throws(()=>ordered(rows,['d0','d0']))
 const args=planArgs({documents:rows},{...opts,order:['d1','d0']},hosts)
 assert.equal(args.documents[0].id,'d1')
 await assert.rejects(prepare(state,{...args,documents:[...args.documents,args.documents[0]]}))
 await save(documents.map(x=>({...x,content:'变更'+x.content})))
 await assert.rejects(prepare(state,args))
})
test('敏感材料不进入识别、只读审查和附带参考',async()=>{
 const {state,save}=await fixture()
 const brief={title:'源码',text:'class Demo {}',category:'code'}
 for(const instruction of ['密钥：示例值','?sig=example','data:image/png;base64,AAAA']){
  await assert.rejects(prepare(state,{...opts,kind:'brief',purpose:'review',brief,instruction}),/凭据/)
  const rows=[{...documents[0],content:instruction},documents[1]]
  await save(rows)
  await assert.rejects(prepare(state,planArgs({documents:rows},opts,hosts)),/凭据/)
  await assert.rejects(prepare(state,planArgs({documents:rows.slice(1)},{...opts,references:['d0']},hosts)),/凭据/)
 }
})
test('多条同名先核对行与原文，避免只比较第一项',()=>{
 const c={kind:'cards',name:'星火',line:4,excerpt:'星火'}
 const a={...c,line:1},b={...c,line:2}
 assert.match(peerEvidence(c,[a,c],'DSH'),/相同依据/)
 assert.match(peerEvidence(c,[a,b],'DSH'),/同名候选/)
})
