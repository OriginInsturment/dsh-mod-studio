import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFile,symlink,mkdir} from 'node:fs/promises'
import path from 'node:path'
import {workflowFixture} from './fixtures.mjs'

test('list unclassified files within current project only',async()=>{
  const {project,home,host}=await workflowFixture()
  const put=(name,data)=>writeFile(path.join(project,name),data)
  await mkdir(path.join(project,'.modstudio/design'),{recursive:true})
  await put('.modstudio/design/workspace.json','{}')
  await put('Scripts/Extra.cs','// class Foo : MonsterModel {}')
  await put('Scripts/Orb.cs','string fake = "class Fake : CustomOrbModel {}";')
  await put('Scripts/Other.cs','public class A : CustomOrbModel {}')
  for(const file of ['.env','.private.json','credentials.json','secret.key','client_secret_demo.json','image.png','auth.json'])await put('Scripts/'+file,'private')
  await put('Scripts/Big.cs','x'.repeat(524289))
  await put('Scripts/Bad.bin',Buffer.from([0,255]))
  await symlink(home,path.join(project,'linked'),'junction')
  const {body}=await host.dispatch('project-file-list',{projectRoot:project})
  assert.equal(body.ok,true)
  assert.deepEqual(body.files.filter(f=>f.path.startsWith('Scripts/')),[
    {path:'Scripts/Extra.cs'},{path:'Scripts/Orb.cs'},{path:'Scripts/Other.cs',kind:'orb',className:'A'}])
  assert.ok(!body.files.some(f=>f.path.startsWith('linked/')||f.path.startsWith('.modstudio/')))
  assert.equal((await host.dispatch('project-file-list',{projectRoot:home})).body.ok,false)
})
