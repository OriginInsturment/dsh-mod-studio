import test from 'node:test'
import assert from 'node:assert/strict'
import {cropRect,cardSize,copyName,mediaRelations} from '../src/shell/card-studio.mjs'
test('ordinary and ancient canvases match Studio game art windows, crop stays inside the image',()=>{
 assert.deepEqual(cardSize('Common'),[500,380])
 assert.deepEqual(cardSize('Ancient'),[600,844])
 for(const [w,h] of [[1,1],[480,320],[100,1900],[2900,110]]){
  for(const rarity of ['Common','Ancient'])for(const zoom of [1,2.5,4])for(const x of [0,.25,1]){
   const [a,b]=cardSize(rarity)
   const r=cropRect(w,h,a,b,zoom,x,1-x)
   assert.ok(r.x>=0&&r.y>=0&&r.x+r.w<=w+1e-6&&r.y+r.h<=h+1e-6)
   assert.ok(Math.abs(r.w/r.h-a/b)<1e-6)
  }
 }
 assert.equal(copyName('Demo/images/a.webp'),'a-card.png')
})
test('usage traces actual content paths, distinguishes shared presets, sources and same-name collisions',()=>{
 const cards=[{uid:'a',title:'A',className:'A',portrait:'res://Demo/images/art.png'},{uid:'b',title:'B',className:'B',portrait:'other/art.png'}]
 const refs=mediaRelations({cards},{cards:[{className:'C',title:'C',file:'Scripts/C.cs',image:'Demo/images/art.png'}]},'Demo/images/art.png')
 assert.deepEqual(refs.map(x=>x.id),['a','code:Scripts/C.cs'])
 assert.equal(mediaRelations({cards},{},'other/art.png')[0].id,'b')
})

test('derived art copies refuse existing names and changed originals',async()=>{
 const {workflowFixture}=await import('./fixtures.mjs')
 const {join}=await import('node:path')
 const {mkdir,writeFile,readFile}=await import('node:fs/promises')
 const {project,host}=await workflowFixture()
 const content='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
 const path='ExampleMod/images/cards/a.png'
 await mkdir(join(project,'ExampleMod/images/cards'),{recursive:true})
 await writeFile(join(project,path),Buffer.from(content,'base64'))
 const call=async(op,args={})=>(await host.dispatch('b2-resource-'+op,{projectRoot:project,...args})).body
 const {revision,files}=await call('list')
 const source=files.find(f=>f.path===path)
 const request={revision,copyOnly:true,source,files:[{category:'cards',filename:'a.png',content}]}
 assert.match((await call('preview',request)).error.message,/已占用/)
 request.files[0].filename='b.png'
 const preview=await call('preview',request)
 assert.ok(preview.ok,JSON.stringify(preview.error))
 await writeFile(join(project,path),'changed')
 assert.equal((await call('import',{...request,stamp:preview.stamp,confirm:true})).ok,false)
 await assert.rejects(readFile(join(project,'ExampleMod/images/cards/b.png')),{code:'ENOENT'})
})

test('usage traces a scanned character by image and source file',()=>{
 const project={characters:[{className:'Gear',image:'Demo/images/hero.png',file:'Scripts/Hero.cs'}]}
 const [hero]=mediaRelations({},project,'res://Demo/images/hero.png')
 assert.equal(hero.tab,'character')
 assert.equal(hero.file,'Scripts/Hero.cs')
})
