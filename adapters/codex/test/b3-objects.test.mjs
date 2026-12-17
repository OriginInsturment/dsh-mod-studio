import test from 'node:test'
import assert from 'node:assert/strict'
import {sourceBatch,sourceRows} from '../src/shell/source-review.mjs'
import {assertWritable,valueProblem,enumLabel,percentTarget,visibleField,schemaIssue,objectIssue} from '../src/shell/mechanism-values.mjs'
test('B3-03 candidate classes do not infer identities from names or revive archived evidence',()=>{
 const library={items:[{id:'i',name:'长剑',text:'返还',sources:[{sourceId:'v1',docId:'a',designId:'s',text:'返还',stale:true,status:'删段'}],sourceHistory:[{sourceId:'h',docId:'a',text:'旧版'}]}],types:[]}
 const part={kind:'器具',name:'长剑',docId:'a',designId:'s',text:'返还'}
 const candidates=[part,{...part,text:'全额'},{...part,docId:'b'},{...part,docId:'b',name:'长刀'},{...part,text:'旧版'}].map((c,i)=>({...c,id:'k'+i}))
 assert.deepEqual(sourceRows(library,candidates).map(r=>r.type),['删段','已废弃','歧义','歧义','歧义','新增','已废弃'])
 assert.equal(sourceRows(library,[candidates[1]]).at(-1).type,'改动')
 assert.throws(()=>sourceBatch(library,candidates,['k3','k2']))
 const next=sourceBatch(library,candidates,['k3'])
 assert.equal(next.items[1].primaryGroupId,null)
 assert.equal(next.items[1].sources[0].candidateId,'k3')
 assert.equal(library.items.length,1)
})
test('B3-04 exact percentages, precision, stable labels, ordered lists',()=>{
 const f={kind:'百分比',scale:'1',precision:'2',step:'0.01'}
 assert.equal(percentTarget(f,'25'),'0.25')
 assert.equal(percentTarget(f,'0.01'),'0.0001')
 assert.equal(percentTarget(f,'100'),'1')
 assert.ok(valueProblem(f,'1.001'))
 assert.ok(valueProblem(f,'101'))
 assert.ok(valueProblem({...f,step:'0.3'},'0.8'))
 assert.equal(valueProblem({...f,step:'0.3'},'0.9'),'')
 const list={kind:'多选枚举',options:'a,b',labels:[{key:'a',name:'重命名'}]}
 assert.equal(valueProblem(list,['a','b']),'')
 assert.ok(valueProblem(list,['a','a']))
 assert.equal(enumLabel(list,'a'),'重命名')
 assert.ok(valueProblem({kind:'对象列表'},['x'],[]))
 assert.equal(valueProblem({kind:'效果列表'},[{id:'e',target:'全体',action:'伤害'}]),'')
})
test('B3-04 conditional/required values and design-only types fail closed during writes',()=>{
 const f={id:'p',name:'耗费',kind:'整数',conditionId:'v',conditionValue:'是',required:true}
 const g={id:'v',name:'启用',kind:'是非'}
 const t={id:'t',fields:[f,g]}
 const i={id:'i',kind:'t',values:{p:0,v:false}}
 const library={items:[i],types:[t]}
 assert.equal(visibleField(f,i,t.fields),false)
 assert.throws(()=>assertWritable(library,i,f))
 assert.equal(i.values.p,0)
 i.values.v=true
 assertWritable(library,i,f)
 t.generation={mode:'仅设计'}
 assert.throws(()=>assertWritable(library,i,f))
 i.values.p=''
 assert.ok(objectIssue(t,i,[i],true))
 assert.ok(schemaIssue({fields:[f,{...g,conditionId:'p',conditionValue:'0'}]}))
})
