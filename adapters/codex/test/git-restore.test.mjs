import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {join,dirname} from 'node:path'
import {readFile,writeFile,rm,mkdir} from 'node:fs/promises'
import {workflowFixture} from './fixtures.mjs'
import {createLocalData} from '../src/local-data.mjs'

async function setup(t,parent=false){
  const {host,project,home,config}=await workflowFixture('base',true)
  t.after(()=>rm(home,{recursive:true,force:true}))
  const parentRoot=parent?dirname(project):undefined
  const git=(...args)=>execFileSync('git',args,{cwd:parentRoot||project,windowsHide:true,encoding:'utf8'}).trim()
  const file='Scripts/夜暗.cs',path=join(project,file)
  const call=async(action,args={})=>(await host.dispatch(action,{projectRoot:project,parentRoot,...args})).body
  const restore=args=>call('studio-git-restore',args)
  const state=()=>call('studio-git-status')
  const source=(op,args)=>call('source-ops-'+op,{path:file,...args})
  git('init','--quiet','--template=','.')
  git('config','user.name','Fixture')
  git('config','user.email','test@example.invalid')
  git('config','core.autocrlf','false')
  await writeFile(join(project,'ExampleMod.json'),JSON.stringify({id:'ExampleMod',version:'0.1.0',name:'Example'}))
  const old='class Night { int a = 1; }\n',latest='\uFEFFclass Night { int a = 2; }\r\n'
  await writeFile(path,old)
  if(parent){
    await mkdir(join(parentRoot,'Scripts'))
    await writeFile(join(parentRoot,'Scripts/Other.cs'),'class Other {}')
    git('add','Scripts/Other.cs')
  }
  const tracked=(parent?'ExampleMod/':'')+file
  git('add',tracked)
  git('commit','-qm','first')
  const oid=git('rev-parse','HEAD')
  await writeFile(path,latest)
  git('add',tracked)
  git('commit','-qm','second')
  if(!parent)await createLocalData(config.data,async()=>{}).compile.save(project,
    {projectRoot:project,modVersion:'0.1.0',library:'base',passed:true,at:'2026-12-16T00:00:00Z'})
  const info=await state()
  assert.equal(info.ok,true,JSON.stringify(info.error))
  if(!parent)assert.match(info.verification,/编译通过/)
  return {git,file,path,restore,state,source,old,latest,args:{oid,file,revision:info.revision}}
}

test('11: explicit Git preview, restore and undo preserve BOM, CRLF, HEAD and index',async t=>{
  const {args,git,restore,source,path,old,latest}=await setup(t)
  const head=git('rev-parse','HEAD'),index=git('ls-files','--stage')
  const preview=await restore(args)
  assert.equal(preview.ok,true,JSON.stringify(preview.error))
  assert.equal(preview.before,latest)
  assert.equal(preview.after,'\uFEFF'+old.replace('\n','\r\n'))
  assert.equal(preview.normalized,true)
  assert.equal((await restore({...args,confirm:true,stamp:'wrong'})).ok,false)
  assert.equal(await readFile(path,'utf8'),latest)
  const result=await restore({...args,confirm:true,stamp:preview.stamp,text:'ignored'})
  assert.equal(result.ok,true,JSON.stringify(result.error))
  assert.equal(await readFile(path,'utf8'),preview.after)
  assert.equal(git('rev-parse','HEAD'),head)
  assert.equal(git('ls-files','--stage'),index)
  const {revision,stamp}=await source('read')
  assert.equal((await source('undo',{revision,stamp,confirm:true})).ok,true)
  assert.equal(await readFile(path,'utf8'),latest)
})

test('11: parent repo scopes history, rejects stale, invalid selection and existing drafts',async t=>{
  const {args,file,path,restore,source,latest,state}=await setup(t,true)
  const list=await restore({...args,file:undefined})
  assert.deepEqual(list.files,[file],JSON.stringify(list.error))
  assert.equal((await restore({...args,oid:'HEAD'})).ok,false)
  assert.equal((await restore({...args,file:'Scripts/Other.cs'})).ok,false)
  const preview=await restore(args)
  assert.equal(preview.ok,true,JSON.stringify(preview.error))
  const newer=latest+'//new'
  await writeFile(path,newer)
  assert.equal((await restore({...args,confirm:true,stamp:preview.stamp})).ok,false)
  args.revision=(await state()).revision
  const next=await restore(args)
  assert.equal(next.ok,true,JSON.stringify(next.error))
  const {revision}=await source('read')
  assert.equal((await source('draft',{revision,base:newer,text:'draft'})).ok,true)
  const blocked=await restore({...args,stamp:next.stamp,confirm:true})
  assert.equal(blocked.ok,false)
  assert.equal((await source('read')).draft.text,'draft')
  assert.equal(await readFile(path,'utf8'),newer)
})
