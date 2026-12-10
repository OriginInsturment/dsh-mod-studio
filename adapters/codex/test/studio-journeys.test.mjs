import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,readFile,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {verifyFiles,verifyEmptyData} from './installed-readback.mjs'

test('codeWithoutDocs: code is browsable without generating a design record',async()=>{
 const {host,project}=await workflowFixture()
 await writeFile(path.join(project,'Scripts','Untitled.cs'),'public class Untitled : CustomOrbModel {}')
 const call=async(action,payload={})=>(await host.dispatch(action,{projectRoot:project,...payload})).body
 const before=await call('project-record-read',{kind:'design',name:'workspace'})
 assert.equal(before.value,null)
 const file=(await call('project-file-list')).files.find(x=>x.path==='Scripts/Untitled.cs')
 assert.equal(file.kind,'orb')
 assert.match((await call('project-file-read',{path:file.path})).text,/CustomOrbModel/)
 assert.deepEqual(await call('project-record-read',{kind:'design',name:'workspace'}),before)
})
test('preserveUnrelatedBuffer: reopen after a confirmed write and reject stale project changes',async()=>{
 const {host,project,config,load}=await workflowFixture()
 const record={id:JSON.stringify(['cards','other']),kind:'cards',title:'unfinished',rev:1,value:{uid:'other',title:'unfinished'}}
 const payload={projectRoot:project,record}
 assert.equal((await host.dispatch('edit-buffer-put',payload)).body.ok,true)
 await host.agent({action:'import',text:'## 卡牌\n### Light\n- 类名：Light\n- 类型：攻击\n- 费用：1\n- 效果：造成 3 点伤害。',write:true})
 const manual=path.join(project,'Scripts','Keep.cs')
 await writeFile(manual,'// manual')
 const before=await readFile(manual)
 const result=await host.agent({action:'sync',write:true})
 assert.ok(result.data.report.written.some(f=>f.endsWith('Light.cs')),JSON.stringify(result.data.report))
 assert.deepEqual(await readFile(manual),before)
 const reopened=await createHost(config,load)
 assert.deepEqual((await reopened.dispatch('edit-buffer-read',{projectRoot:project})).body.records,[record])
 assert.equal((await reopened.dispatch('edit-buffer-remove',{projectRoot:project+'-stale',id:record.id,rev:1})).status,409)
})
test('installationBoundary: mismatch, missing and extra assets or a reused profile stop validation',async()=>{
 const home=await mkdtemp(path.join(tmpdir(),'studio-install-check-'))
 const a=path.join(home,'a'),b=path.join(home,'b')
 for(const dir of [a,b])await mkdir(dir)
 const real=path.join(home,'studio-data')
 await verifyEmptyData(path.join(home,'fresh'),[real])
 await assert.rejects(verifyEmptyData(real,[real]),/profile/)
 await assert.rejects(verifyEmptyData(path.join(real,'nested'),[real]),/profile/)
 await mkdir(real)
 await assert.rejects(verifyEmptyData(real,[real]),/profile/)
 await assert.rejects(verifyEmptyData(home))
 await writeFile(path.join(a,'mcp.json'),'x')
 await assert.rejects(verifyFiles(a,b))
 await writeFile(path.join(b,'mcp.json'),'y')
 await assert.rejects(verifyFiles(a,b))
 await writeFile(path.join(b,'mcp.json'),'x')
 assert.equal(await verifyFiles(a,b),1)
 await writeFile(path.join(b,'other'),'y')
 await assert.rejects(verifyFiles(a,b))
})
