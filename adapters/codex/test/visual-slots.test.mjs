import test from 'node:test'
import assert from 'node:assert/strict'
import {workflowFixture} from './fixtures.mjs'
import {categoryOf} from '../src/shell/media-model.mjs'
import {writeRecord} from '../src/project-data.mjs'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'

test('classify custom frames and combat effects',()=>{
 assert.equal(categoryOf({path:'Demo/images/card_frames/Test.png'}),'frames')
 assert.equal(categoryOf({path:'Demo/images/effects/Slashes.png'}),'effects')
})
const content='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
test('portrait states and effect bindings are independent, overwrite only after exact preview, prevent undo while used',async()=>{
 const {project,host}=await workflowFixture()
 const call=async(op,args={})=>(await host.dispatch('b2-'+op,{projectRoot:project,...args})).body
 await writeRecord(project,'design','mechanism-library',{version:2,modId:'ExampleMod',library:{items:[{id:'s',name:'长剑',kind:'器具'}]}})
 await host.dispatch('save-drafts',{projectRoot:project,drafts:{version:2,character:{uid:'demo',className:'Night',title:'夜暗'}}})
 const args={revision:(await call('resource-list')).revision,files:['portraits','effects','frames'].map(category=>({filename:'a.png',category,content}))}
 const p=await call('resource-preview',args)
 assert.ok(p.stamp,JSON.stringify(p.error))
 assert.ok((await call('resource-import',{...args,confirm:true,stamp:p.stamp})).ok)
 const {files}=await call('resource-list')
 const image=files.find(f=>f.path.includes('/portraits/'))
 async function save(slot){
  const {revision}=await call('visual-list')
  const data={slot,revision}
  const result=await call('visual-save',data)
  assert.ok(result.stamp,JSON.stringify(result.error))
  const confirm={...data,stamp:result.stamp,confirm:true}
  assert.equal((await call('visual-save',{...confirm,slot:{...slot,event:'改动'}})).ok,false)
  assert.ok((await call('visual-save',confirm)).ok)
  assert.equal((await call('visual-save',confirm)).ok,false)
 }
 const slot={role:'portrait',subject:'Night',event:'待机',path:image.path,digest:image.digest}
 await save(slot)
 await save({...slot,event:'受击'})
 const fx={...slot,role:'effect',subject:'s',event:'命中',path:image.path.replace('portraits','effects'),frames:1,columns:1,fps:12,scale:1,anchor:'目标',repeat:1}
 await save(fx)
 const state=await call('visual-list')
 assert.equal(state.slots.length,3)
 for(const patch of [{frames:4},{fps:-1},{path:'../a.png'},{subject:'absent'}])assert.equal((await call('visual-save',{slot:{...fx,...patch},revision:state.revision})).ok,false)
 const now=await call('resource-list')
 assert.equal((await call('resource-preview',{revision:now.revision,batchId:now.undo.id,undo:true})).ok,false)
 assert.equal((await readFile(join(project,image.path))).toString('base64'),content)
})
