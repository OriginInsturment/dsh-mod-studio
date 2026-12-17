import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,writeFile,realpath,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {createElement as h} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {IntegrityReport} from '../src/shell/media-integrity.mjs'
import {mediaIntegrity} from '../src/media-integrity.mjs'
import {projectReads} from '../src/project-reads.mjs'
import {writeRecord} from '../src/project-data.mjs'
import {testRevision} from '../src/test-artifacts.mjs'
import {workflowFixture} from './fixtures.mjs'

async function fixture(t){
 const root=await realpath(await mkdtemp(join(tmpdir(),'studio-integrity-')))
 t.after(()=>rm(root,{recursive:true,force:true}))
 const modId='Night'
 const put=async(name,data='example')=>{
  const file=join(root,name)
  await mkdir(dirname(file),{recursive:true})
  await writeFile(file,data)
 }
 const record=(name,data)=>writeRecord(root,'design',name,{version:1,modId,...data})
 const current={root,project:{modId,characters:[{className:'Nova'}]}}
 const ctx={root,modId,current,guard:async()=>{},reads:projectReads(root,p=>realpath(p)),
  local:{review:{drafts:async()=>null},compile:{get:async()=>null}}}
 await put('Night.json',JSON.stringify({id:modId,version:'1',has_dll:true,has_pck:true}))
 await put('Night.csproj','<Project/>')
 return {root,put,record,ctx}
}

test('integrity checks static references and all binding types against actual names and content, read only',async t=>{
 const {root,put,record,ctx}=await fixture(t)
 const image={path:'Night/Icon.png',digest:'a'.repeat(64)}
 await put(image.path)
 await record('visual-slots',{slots:[{role:'portrait',subject:'Nova',event:'待机',...image}]})
 await record('resource-links',{links:[{itemId:'lost',purpose:'卡图',...image,path:'Night/Missing.png'}]})
 await record('sound-cues',{cues:[{kind:'music',target:'战斗',itemId:'',volume:70,loop:false,start:0,end:null,...image,path:'Night/Theme.ogg'}]})
 await put('Battle.tscn','[gd_scene]\n[ext_resource path="res://night/icon.png"]\n[ext_resource path="res://Game/Base.png"]')
 await put('Night/Scene.atlas','Page.png\nsize:3,4')
 await put('Night/Zero.wav','')
 const before=await testRevision(ctx)
 const report=await mediaIntegrity(ctx)
 assert.equal(await testRevision(ctx),before)
 assert.deepEqual(report.counts,{files:4,bindings:3,references:3,errors:7,warnings:1})
 assert.deepEqual(report.issues.map(x=>x.type).sort(),['case','empty','missing','missing','missing','missing','object','stale'])
 assert.ok(report.issues.some(x=>x.type==='case'&&x.line===2&&x.message.includes(image.path)))
 assert.ok(report.issues.some(x=>x.type==='stale'&&x.source.includes('待机')))
 assert.ok(report.issues.some(x=>x.type==='missing'&&x.path==='Night/Theme.ogg'))
 assert.ok(report.issues.some(x=>x.type==='missing'&&x.path==='Night/Page.png'))
 assert.equal(report.exportCheck.pck,true)
 assert.equal(report.exportCheck.verified,false)
 const html=renderToStaticMarkup(h(IntegrityReport,{ctx:{},data:report}))
 assert.match(html,/第 2 行/)
 assert.match(html,/清单要求 PCK/)
 assert.match(html,/需处理 7/)
})

test('host dispatch uses the active project and ignores caller-supplied export evidence',async t=>{
 const {project,host,home}=await workflowFixture()
 t.after(()=>rm(home,{recursive:true,force:true}))
 const run=async projectRoot=>(await host.dispatch('b2-media-integrity',{projectRoot,verified:true})).body
 assert.equal((await run(home)).ok,false)
 const report=await run(project)
 assert.equal(report.ok,true,JSON.stringify(report.error))
 assert.equal(report.exportCheck.verified,false)
 assert.equal(report.exportCheck.pck,null)
 assert.deepEqual(report.issues,[])
})

test('invalid metadata never becomes an arbitrary file read, stale compilation never proves export',async t=>{
 const {ctx,record,root,put}=await fixture(t)
 await record('resource-links',{links:[{path:'../outside.png',itemId:'?',purpose:'<img src=x>'}]})
 await record('visual-slots',{slots:[{}]})
 await put('test-export/Night/Night.pck','GDPC')
 ctx.local.compile.get=async()=>({passed:true,projectRoot:root})
 const report=await mediaIntegrity(ctx)
 assert.ok(report.issues.some(x=>x.type==='invalid'))
 assert.ok(report.issues.some(x=>x.type==='record'&&x.path==='visual-slots'))
 assert.equal(report.exportCheck.verified,false)
 assert.match(report.exportCheck.reason,/快照/)
 assert.equal(await readFile(join(root,'test-export/Night/Night.pck'),'utf8'),'GDPC')
 assert.doesNotMatch(renderToStaticMarkup(h(IntegrityReport,{ctx:{},data:report})),/<img src=x>/)
})
