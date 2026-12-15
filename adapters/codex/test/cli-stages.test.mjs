import test from 'node:test'
import assert from 'node:assert/strict'
import {cliDraft,recognizeCliDoc} from '../src/cli-stages.mjs'
import {checkAnswers,deepSchema} from '../src/ai-document.mjs'
import {docs,answer} from './public-rule-fixture.mjs'

const settings={model:'gpt-6.2-sol',effort:'low',instruction:'核实全部术语'}
const index={terms:[],categories:[],dependencies:[]}
const unchanged={remove:[],replace:[],add:[]}
const row=(line,name,extras={})=>({line,name,end:line,kind:'mechanism',fields:[],parts:[],behaviors:[],...extras})
function strict(shape){
  if(shape.type==='object'){
    assert.deepEqual(shape.required,Object.keys(shape.properties))
    assert.equal(shape.additionalProperties,false)
    Object.values(shape.properties).forEach(strict)
  }else if(shape.type==='array')strict(shape.items)
  else assert.ok(['string','integer'].includes(shape.type))
}

function fixture(mode,doc=docs[0]){
  const steps={},calls=[],controller=new AbortController()
  const recognize=reply=>recognizeCliDoc({mode,doc,settings,signal:controller.signal,
    async step(key,label,produce){
      assert.match(key,/^[a-z]+(?:-\d+)?$/)
      assert.match(label,/\p{Script=Han}/u)
      if(!Object.hasOwn(steps,key))steps[key]=structuredClone(await produce())
      return structuredClone(steps[key])
    },
    async run(req){
      strict(req.schema)
      assert.equal(req.signal,controller.signal)
      assert.equal(req.settings,settings)
      assert.ok(req.prompt.includes(settings.instruction))
      assert.doesNotMatch(req.prompt,/creation_studio_ai_task|MCP|完整修正版/)
      calls.push(req)
      return reply(req,calls.length)
    }})
  return {steps,calls,controller,recognize}
}

test('quick 一篇一次，保持旧格式并复用已完成的提取',async()=>{
  const f=fixture('quick')
  const {behaviors,...base}=answer.documents[0].items[0]
  const reply={items:[base]}
  assert.deepEqual(await f.recognize(()=>reply),reply)
  assert.deepEqual(await f.recognize(assert.fail),reply)
  assert.deepEqual(cliDraft(f.steps),reply)
  assert.equal(f.calls.length,1)
  assert.equal(checkAnswers([docs[0]],reply)[0].parsed.items.length,1)
})

test('deep 保留原稿空行、上下文与跨批定义，查漏按稳定序号增删改',async()=>{
  const lines=Array(130).fill('')
  for(const [line,name] of [[2,'甲'],[64,'乙'],[65,'丙'],[100,'丁'],[129,'戊'],[130,'己']])lines[line-1]=name
  const doc={id:'split',title:'甲\n乙',content:lines.join('\r\n')}
  const f=fixture('deep',doc)
  const delta={remove:[1],replace:[{id:4,item:row(129,'戊')}],add:[row(100,'丁')]}
  const replies=[index,{items:[row(2,'甲'),row(64,'乙'),row(65,'丙')]},
    {items:[row(64,'乙',{end:66})]},{items:[row(130,'己')]},delta]
  const result=await f.recognize(()=>replies.shift())
  assert.deepEqual(Object.keys(f.steps),['understand','extract-1','extract-2','extract-3','audit'])
  assert.deepEqual(result.items.map(r=>r.name),['乙','丙','丁','戊'])
  assert.equal(checkAnswers([doc],result,true)[0].parsed.items.length,4)
  const source=i=>JSON.parse(f.calls[i].prompt.split('\n').at(-1)).lines
  assert.deepEqual(source(0),source(4))
  assert.deepEqual(source(1).at(-1),[76,''])
  assert.deepEqual(source(2)[0],[53,''])
  assert.deepEqual(source(3).at(-1),[130,'己'])
  assert.deepEqual(cliDraft(f.steps).items,[row(2,'甲'),row(64,'乙'),row(65,'丙'),row(130,'己')])
  assert.deepEqual(Object.keys(f.calls.at(-1).schema.properties),['remove','replace','add'])
  assert.match(f.calls.at(-1).prompt,/"id":4,"item":\{"line":130/)
  assert.deepEqual(await f.recognize(assert.fail),result)
  assert.equal(deepSchema.properties.items.items.required.includes('behaviors'),false)
  f.steps['extract-1'].items.shift()
  await assert.rejects(f.recognize(assert.fail),/审查编号/)
})

test('deep 拒绝片段外行号，保留前批草稿，恢复后只跑未完成阶段',async()=>{
  const f=fixture('deep',{...docs[0],content:'甲\n'.repeat(70)})
  const replies=[index,{items:[row(1,'甲')]},{items:[row(1,'甲')]}]
  await assert.rejects(f.recognize(()=>replies.shift()),/行号/)
  assert.deepEqual(cliDraft(f.steps),{items:[row(1,'甲')]})
  assert.equal(cliDraft({understand:index}),null)
  assert.equal(cliDraft(),null)
  const rest=[{items:[row(70,'甲')]},unchanged]
  const result=await f.recognize(()=>rest.shift())
  assert.equal(f.calls.length,5)
  assert.deepEqual(result.items.map(r=>r.line),[1,70])
  assert.deepEqual(cliDraft({...f.steps,'extract-2':{items:[null]}}),{items:[row(1,'甲')]})
})

test('deep 按字数分批，单条长行仍完整，不能以错误索引跳过原稿',async()=>{
  const content=['甲'.repeat(4000),'乙','丙'.repeat(3499)].join('\n')
  const f=fixture('deep',{...docs[0],content})
  await assert.rejects(f.recognize(()=>({...index,categories:[{number:2,line:1,end:3,kind:'cards'}]})),/行号/)
  assert.deepEqual(f.steps,{})
  const replies=[index,{items:[]},{items:[]},{items:[]},unchanged]
  assert.deepEqual(await f.recognize(()=>replies.shift()),{items:[]})
  assert.deepEqual(Object.values(f.steps).filter(s=>s.from).map(s=>[s.from,s.to]),[[1,1],[2,2],[3,3]])
  assert.equal(JSON.parse(f.calls[2].prompt.split('\n').at(-1)).lines[0][1].length,4000)
})

test('team 三组并发独立，失败后保留迟到的有效分组，补齐后才审查',async()=>{
  const f=fixture('team',docs[1])
  const cards={items:answer.documents[1].items}
  const pending=[]
  const attempt=f.recognize(()=>new Promise((resolve,reject)=>pending.push({resolve,reject})))
  assert.equal(pending.length,3)
  pending[0].reject(Error('组失败'))
  pending[2].resolve({items:[]})
  await new Promise(resolve=>setImmediate(resolve))
  pending[1].resolve(cards)
  await assert.rejects(attempt,/组失败/)
  assert.deepEqual(cliDraft(f.steps),cards)
  const kinds=f.calls.flatMap(req=>req.schema.properties.items.items.properties.kind.enum)
  assert.deepEqual(kinds.sort(),[...deepSchema.properties.items.items.properties.kind.enum].sort())
  for(const req of f.calls)assert.doesNotMatch(req.prompt,/待审草稿|全文索引/)
  const result=await f.recognize(req=>req.schema.properties.remove?unchanged:{items:[]})
  assert.equal(f.calls.length,5)
  assert.deepEqual(result,cards)
  assert.equal(checkAnswers([docs[1]],result,true)[0].parsed.items.length,2)
})

test('team 拒绝越组、缺字段及错误缓存，阻断审查',async()=>{
  const f=fixture('team')
  const {behaviors,...legacy}=row(2,'双印共鸣')
  await assert.rejects(f.recognize((_,n)=>({items:n===1?[legacy]:[row(2,'双印共鸣')]})),/格式/)
  assert.deepEqual(f.steps,{})
  f.steps.cards={items:[row(2,'双印共鸣')]}
  await assert.rejects(f.recognize(()=>({items:[]})),/格式/)
  assert.ok(!f.steps.audit)
  assert.deepEqual(cliDraft(f.steps),{items:[]})
})

test('审查拒绝完整重写、编号越界与重复修改，不保存失败差异',async()=>{
  const f=fixture('deep')
  const draft={items:answer.documents[0].items}
  for(const invalid of [draft,{...unchanged,remove:[0]},{...unchanged,remove:[2]},
    {...unchanged,remove:[1,1]},{...unchanged,remove:[1],replace:[{id:1,item:draft.items[0]}]}]){
    await assert.rejects(f.recognize((_,n)=>n===1?index:n===2?draft:invalid),/审查编号/)
    assert.deepEqual(cliDraft(f.steps),draft)
    assert.ok(!f.steps.audit)
  }
  assert.deepEqual(await f.recognize(()=>unchanged),draft)
})

test('取消后不写回迟到结果、不启动新阶段',async()=>{
  const f=fixture('deep')
  await assert.rejects(f.recognize(()=>{f.controller.abort();return index}),{name:'AbortError'})
  await assert.rejects(f.recognize(assert.fail),{name:'AbortError'})
  assert.equal(f.calls.length,1)
  assert.deepEqual(f.steps,{})
})
