import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {workflowFixture} from './fixtures.mjs'
import {writeRecord,readRecord} from '../src/project-data.mjs'
import {sourceVersions,retainSourceVersions} from '../src/source-versions.mjs'
import {compareSourceVersions,SourceVersions} from '../src/shell/source-versions.mjs'
import {sourceBatch} from '../src/shell/source-review.mjs'

const design=(value='一半')=>{
 const content='长剑返还'+value
 return {version:1,docs:[{id:'d',title:'夜暗',category:'设计',content}],items:[{id:'s',docId:'d',name:'长剑',kind:'mechanism',excerpt:content}]}
}
const empty={items:[],groups:[],types:[],edges:[]}
const html=data=>renderToStaticMarkup(createElement(SourceVersions,{data}))
test('B3-03 versions survive save and re-open, changing design remains read-only',async()=>{
 const {host,project}=await workflowFixture('base',true)
 const saveDoc=value=>writeRecord(project,'design','workspace',value)
 const call=async(op,args)=>(await host.dispatch('mechanism-library-'+op,{projectRoot:project,...args})).body
 await saveDoc(design())
 const first=await call('read')
 assert.ok(first.ok,JSON.stringify(first.error))
 assert.match(html(first),/暂无第二份版本/)
 assert.equal(await readRecord(project,'design','mechanism-library'),null)
 const library=sourceBatch(first.library,first.candidates,[first.candidates[0].id])
 const save=data=>call('save',{revision:data.revision,library:data.library})
 const saved=await save({...first,library})
 assert.ok(saved.ok,JSON.stringify(saved.error))
 assert.equal(saved.sourceHistory.versions.length,1)
 assert.equal((await save(saved)).sourceHistory.versions.length,1)
 await saveDoc(design('全额'))
 const before=await readRecord(project,'design','mechanism-library')
 const updated=await call('read')
 const page=html(updated)
 assert.match(page,/长剑返还一半/)
 assert.match(page,/长剑返还全额/)
 assert.match(page,/待核对/)
 assert.deepEqual(await readRecord(project,'design','mechanism-library'),before)
 assert.equal((await save(saved)).ok,false)
 assert.equal((await save(updated)).sourceHistory.versions.length,2)
 assert.equal((await call('read')).sourceHistory.versions.length,2)
})
test('B3-03 cross document versions compare shared objects by ID, no inferred removals',()=>{
 const x={id:'i',name:'长剑',kind:'器具',rules:[],groupIds:['g'],primaryGroupId:'g',sources:[{docId:'d',designId:'s'}]}
 const lib={...empty,items:[x]}
 const [left]=sourceVersions(design(),lib)
 const right=structuredClone(left)
 right.docId='b'
 right.rows=[]
 right.objects[0].id='other'
 assert.deepEqual(compareSourceVersions(left,right),[])
 right.objects[0].id='i'
 right.objects[0].primary='new'
 left.edges=[{from:'i',to:'unrelated',kind:'引用'}]
 assert.deepEqual(compareSourceVersions(left,right).map(r=>r.kind),['共同对象'])
 assert.equal(compareSourceVersions(left,right)[0].details[0].label,'主归属')
 assert.equal(compareSourceVersions(left,right)[0].details.at(-1).a,'长剑返还一半')
 left.edges=[]
 right.docId='d'
 right.rows=structuredClone(left.rows)
 right.rows[0].text='长剑\n返还一半'
 right.objects[0].primary='g'
 assert.deepEqual(compareSourceVersions(left,right),[])
 right.rows.push(right.rows[0])
 assert.equal(compareSourceVersions(left,right)[0].kind,'歧义')
})
test('B3-03 history retention is bounded, repeated reads and saves do not multiply versions',()=>{
 const [v]=sourceVersions(design(),empty)
 const rows=Array.from({length:53},(_,i)=>({...v,docId:String(i),id:String(i)}))
 const report=retainSourceVersions([],rows)
 assert.equal(report.versions.length,50)
 assert.equal(report.omitted,3)
 const large={...v,title:'x'.repeat(2*1024*1024)}
 assert.equal(retainSourceVersions(report.versions,[large]).omitted,1)
 assert.equal(retainSourceVersions([v],[v]).versions.length,1)
 assert.match(html({}),/暂无第二份版本/)
})

test('versions capture inherited values and mapping changes',()=>{
 const f={id:'a',name:'上限',defaultValue:3,mapping:{member:'Cost'}}
 const lib={...empty,types:[{id:'t',fields:[f]}],items:[{name:'长剑',id:'i',kind:'t',groupIds:[],rules:[],sources:[{docId:'d',designId:'s'}]}]}
 const [a]=sourceVersions(design(),lib)
 f.defaultValue=4
 f.mapping={member:'NewCost'}
 const [b]=sourceVersions(design(),lib)
 const diff=compareSourceVersions(a,b)[0].details[0]
 assert.equal(diff.a.value,3)
 assert.equal(diff.b.value,4)
 assert.equal(diff.b.mapping.member,'NewCost')
})
