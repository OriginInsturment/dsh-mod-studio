import {test} from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import {createHash} from 'node:crypto'
import {mkdtemp,mkdir,readdir,writeFile,readFile,rm,rename,symlink,link,open} from 'node:fs/promises'
import {deploymentState,createDeployment} from '../src/test-deployment.mjs'

test('编译失败、产物过期或未确认不得部署',()=>{
  const x={passed:true,artifactCurrent:true,targetKnown:true,confirmed:true}
  for(const k of ['passed','artifactCurrent','targetKnown']){
    assert.equal(deploymentState({...x,[k]:false}),'manual')
    assert.equal(deploymentState({...x,[k]:'true'}),'manual')
  }
  assert.equal(deploymentState({...x,confirmed:false}),'preview')
  assert.equal(deploymentState(x),'ready')
})

const manifest=version=>JSON.stringify({id:'Reef',version,has_pck:true,has_dll:true})
const before={'Reef.json':manifest('1'),'Reef.dll':'previous'}
const built={'Reef.json':manifest('2'),'Reef.dll':Buffer.from([255,0,2]),'Reef.pck':'packed'}
const digest=b=>createHash('sha256').update(b).digest('hex')
async function fixture(t,old=before){
  const dir=await mkdtemp(path.join(os.tmpdir(),'studio-deploy-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const root=path.join(dir,'project'),gameRoot=path.join(dir,'game'),dataRoot=path.join(dir,'data')
  const target=path.join(gameRoot,'mods','Reef'),identity={root,modId:'Reef'}
  for(const d of [root,gameRoot,dataRoot])await mkdir(d)
  if(old){
    await mkdir(target,{recursive:true})
    for(const [name,contents] of Object.entries(old))await writeFile(path.join(target,name),contents)
  }
  const files=[]
  for(const [name,contents] of Object.entries(built)){
    const file=path.join(root,name)
    await writeFile(file,contents)
    files.push({name,path:file,hash:digest(contents)})
  }
  const inputs={passed:true,artifactCurrent:true,gameRoot,version:'2',revision:'input',files}
  const calls=[]
  let data
  const options={dataRoot,verify:async got=>assert.deepEqual(got,identity),artifacts:async()=>inputs,
    store:{get:()=>structuredClone(data),save:(_,value)=>{data=structuredClone(value)}},
    launch:async args=>{calls.push(args);return {log:'only-this-run'}}}
  const mount=extra=>createDeployment({...options,...extra})
  const apply=async(api,preview=undefined)=>api.apply(identity,{confirm:true,token:(preview??await api.preview(identity)).token})
  const restore=(api,run)=>api.restore(identity,{confirm:true,runId:run.runId})
  const matches=async (contents,folder=target)=>{
    assert.deepEqual((await readdir(folder)).sort(),Object.keys(contents).sort())
    for(const [name,value] of Object.entries(contents))assert.deepEqual(await readFile(path.join(folder,name)),Buffer.from(value))
  }
  return {root,gameRoot,dataRoot,target,identity,inputs,calls,mount,apply,restore,matches,options}
}

test('纯预览，一次确认，备份原字节，按运行编号跨会话恢复',async t=>{
  const f=await fixture(t),api=f.mount(),id=f.identity
  const p=await api.preview(id)
  assert.equal(p.state,'preview')
  assert.equal(p.target,f.target)
  assert.deepEqual(await readdir(f.dataRoot),[])
  assert.equal(p.files.find(x=>x.name==='Reef.pck').action,'create')
  assert.equal(p.files.find(x=>x.name==='Reef.dll').action,'replace')
  await f.matches(before)
  await assert.rejects(api.apply(id,{token:p.token}))
  const {run}=await f.apply(api)
  assert.equal(run.status,'running')
  assert.equal(run.gameRoot,f.gameRoot)
  assert.equal(run.log,'only-this-run')
  assert.deepEqual(f.calls,[{...id,gameRoot:f.gameRoot,runId:run.runId}])
  await f.matches(before,run.backup)
  await f.matches(built)
  await assert.rejects(f.apply(api,p))
  const restarted=f.mount()
  assert.deepEqual((await restarted.read(id)).run,run)
  assert.equal((await restarted.preview(id)).state,'manual')
  await assert.rejects(restarted.restore(id,{runId:run.runId}))
  await assert.rejects(restarted.restore(id,{runId:'another',confirm:true}))
  f.inputs.gameRoot=null
  assert.equal((await f.restore(restarted,run)).run.status,'restored')
  await f.matches(before)
})

test('缺少 Mods 目录时确认后新建，回退只移除本次文件',async t=>{
  const f=await fixture(t,null),api=f.mount()
  const {run}=await f.apply(api)
  await f.matches(built)
  await mkdir(path.join(f.gameRoot,'mods','Other'))
  assert.equal((await f.restore(api,run)).run.status,'restored')
  assert.deepEqual(await readdir(path.join(f.gameRoot,'mods')),['Other'])
})

test('缺失环境、错误清单、混入其他文件、链接和跨目录产物保留手动入口',async t=>{
  const f=await fixture(t),api=f.mount()
  const manual=async()=>assert.equal((await api.preview(f.identity)).state,'manual')
  for(const changes of [{passed:false},{artifactCurrent:false},{gameRoot:null},{files:[]},{files:f.inputs.files.slice(0,2)}]){
    const other=f.mount({artifacts:()=>({...f.inputs,...changes})})
    assert.equal((await other.preview(f.identity)).state,'manual')
  }
  const other=path.join(f.target,'Other.dll')
  await writeFile(other,'other')
  await manual()
  await rm(other)
  await writeFile(path.join(f.target,'Reef.json'),'{"id":"Other"}')
  await manual()
  await writeFile(path.join(f.target,'Reef.json'),before['Reef.json'])
  const moved=f.target+'-moved'
  await rename(f.target,moved)
  await symlink(moved,f.target,'junction')
  await manual()
  await rm(f.target)
  await rename(moved,f.target)
  await link(path.join(f.target,'Reef.dll'),path.join(f.gameRoot,'linked'))
  await manual()
  await rm(path.join(f.gameRoot,'linked'))
  f.inputs.files[0].path=path.join(f.target,'Reef.json')
  await manual()
  assert.deepEqual(f.calls,[])
  await f.matches(before)
})

test('过期审批不可复用，提交时重新核对工程、产物与目标',async t=>{
  const f=await fixture(t),api=f.mount()
  let p=await api.preview(f.identity)
  api.reset()
  await assert.rejects(f.apply(api,p))
  p=await api.preview(f.identity)
  f.inputs.revision='changed'
  await assert.rejects(f.apply(api,p))
  p=await api.preview(f.identity)
  const file=path.join(f.target,'Reef.dll')
  await writeFile(file,'external')
  await assert.rejects(f.apply(api,p))
  await writeFile(file,before['Reef.dll'])
  await assert.rejects(f.apply(api,p))
  p=await api.preview(f.identity)
  await writeFile(f.inputs.files[1].path,'tampered')
  await assert.rejects(f.apply(api,p))
  assert.deepEqual(f.calls,[])
  await f.matches(before)
})

test('部署中断或启动器拒绝后自动回退',async t=>{
  for(const fault of [{checkpoint(i,name,phase){if(phase==='apply')throw Error('interrupted')}},{launch(){throw Error('launch failed')}}]){
    const f=await fixture(t)
    const {run}=await f.apply(f.mount(fault))
    assert.equal(run.status,'rolled-back')
    await f.matches(before)
    await f.matches(before,run.backup)
  }
})

test('恢复前校验整组备份及目标，外部同内容替换也不可覆盖',async t=>{
  const f=await fixture(t),api=f.mount(),{run}=await f.apply(api)
  const backup=path.join(run.backup,'Reef.dll')
  await writeFile(backup,'bad')
  const blocked=await f.restore(api,run)
  assert.equal(blocked.run.status,'recovery-required')
  assert.ok(blocked.run.blocked.includes('Reef.dll'))
  await f.matches(built)
  await writeFile(backup,before['Reef.dll'])
  const file=path.join(f.target,'Reef.json')
  await rename(file,file+'-external')
  await writeFile(file,built['Reef.json'])
  await rename(file+'-external',path.join(f.gameRoot,'outside'))
  const next=await f.restore(f.mount(),run)
  assert.equal(next.run.status,'recovery-required')
  assert.ok(next.run.blocked.includes('Reef.json'))
  await f.matches(built)
})

test('启动前外部修改保留原样，重开后仍能看到受阻文件',async t=>{
  const f=await fixture(t)
  const file=path.join(f.target,'Reef.dll')
  const api=f.mount({async checkpoint(i,name){if(name==='Reef.dll')await writeFile(file,'manual')}})
  const {run}=await f.apply(api)
  assert.equal(run.status,'recovery-required')
  assert.deepEqual(f.calls,[])
  assert.ok((await f.mount().read(f.identity)).run.blocked.includes('Reef.dll'))
  assert.equal(await readFile(file,'utf8'),'manual')
  assert.ok(!(await readdir(f.target)).includes('Reef.pck'))
})

test('不要求 PCK 的 DLL 工程支持带末尾分隔符的游戏目录',async t=>{
  const f=await fixture(t)
  f.inputs.files.pop()
  const manifest=JSON.stringify({id:'Reef',version:'2',has_dll:true,has_pck:false})
  await writeFile(f.inputs.files[0].path,manifest)
  f.inputs.files[0].hash=digest(manifest)
  f.inputs.gameRoot+=path.sep
  const api=f.mount(),{run}=await f.apply(api)
  assert.equal(run.status,'running')
  await f.matches({'Reef.json':manifest,'Reef.dll':built['Reef.dll']})
  assert.equal((await f.restore(api,run)).run.status,'restored')
  await f.matches(before)
})

test('写入过程中失去记录存储，重开凭上一个暂存记录恢复',async t=>{
  const f=await fixture(t)
  const {store}=f.options
  let closed=false
  const api=f.mount({store:{...store,save(root,run){
    if(run.files[0].published)closed=true
    if(closed)throw Error('interrupted')
    return store.save(root,run)
  }}})
  await assert.rejects(f.apply(api),/interrupted/)
  const restarted=f.mount(),{run}=await restarted.read(f.identity)
  assert.equal(run.status,'recovery-required')
  assert.deepEqual(f.calls,[])
  assert.equal((await f.restore(restarted,run)).run.status,'restored')
  await f.matches(before)
})

test('恢复本身被打断，重试不会把已经恢复的文件当成外部修改',async t=>{
  const f=await fixture(t),api=f.mount({checkpoint(i,name,phase){
    if(phase==='restore'&&i===1)throw Error('interrupted')
  }})
  const {run}=await f.apply(api)
  assert.equal((await f.restore(api,run)).run.status,'recovery-required')
  assert.equal((await f.restore(f.mount(),run)).run.status,'restored')
  await f.matches(before)
})

test('目标已有新版本时不重写相同文件，部署后来源变化停止启动',async t=>{
  const f=await fixture(t,{...before,'Reef.dll':built['Reef.dll']})
  const api=f.mount({async checkpoint(i,name,phase){
    if(phase==='apply')f.inputs.artifactCurrent=false
  }})
  const p=await api.preview(f.identity)
  assert.equal(p.files.find(x=>x.name==='Reef.dll').action,'keep')
  assert.equal((await f.apply(api,p)).run.status,'rolled-back')
  assert.deepEqual(f.calls,[])
  await f.matches({...before,'Reef.dll':built['Reef.dll']})
})

test('即使同一批文件被移入同名的新目录，旧确认也失效',async t=>{
  const f=await fixture(t),api=f.mount(),p=await api.preview(f.identity)
  const moved=f.target+'-old'
  await rename(f.target,moved)
  await mkdir(f.target)
  for(const name of Object.keys(before))await rename(path.join(moved,name),path.join(f.target,name))
  await assert.rejects(f.apply(api,p))
  await f.matches(before)
  assert.deepEqual(f.calls,[])
})

test('恢复过程中下一文件被外部编辑，停止且保留手改文件',async t=>{
  const f=await fixture(t),dll=path.join(f.target,'Reef.dll')
  const api=f.mount({async checkpoint(i,name,phase){
    if(phase==='restore'&&i===0)await writeFile(dll,'edit')
  }})
  const {run}=await f.apply(api)
  const blocked=await f.restore(api,run)
  assert.equal(blocked.run.status,'recovery-required')
  assert.ok(blocked.run.blocked.includes('Reef.dll'))
  await f.matches({'Reef.dll':'edit','Reef.json':built['Reef.json']})
  await writeFile(dll,built['Reef.dll'])
  assert.equal((await f.restore(f.mount(),run)).run.status,'restored')
  await f.matches(before)
})

test('清空新建目录后记录写入失败也能重开恢复',async t=>{
  const f=await fixture(t,null),{store}=f.options
  const api=f.mount({store:{...store,save(root,run){
    if(run.removingFolder&&!run.createdFolder)throw Error('interrupted')
    return store.save(root,run)
  }}})
  const {run}=await f.apply(api)
  await assert.rejects(f.restore(api,run),/interrupted/)
  assert.equal((await f.restore(f.mount(),run)).run.status,'restored')
  assert.deepEqual(await readdir(f.gameRoot),[])
})

test('成功启动后记录保存失败，不在游戏可能运行时自动回退',async t=>{
  const f=await fixture(t),{store}=f.options
  const api=f.mount({store:{...store,save(root,run){
    if(run.status==='running')throw Error('interrupted')
    return store.save(root,run)
  }}})
  await assert.rejects(f.apply(api),/interrupted/)
  await f.matches(built)
  const other=f.mount(),{run}=await other.read(f.identity)
  assert.equal(run.status,'recovery-required')
  assert.equal((await f.restore(other,run)).run.status,'restored')
  await f.matches(before)
})

test('失败提示只显示出错阶段和已知原因，不回显命令行或路径',async t=>{
  const f=await fixture(t)
  const api=f.mount({launch(){throw Object.assign(Error('private-command --private-path'),{code:'ENOENT'})}})
  const {run,message}=await f.apply(api)
  assert.match(run.reason,/启动失败.*找不到/)
  assert.match(message,/回退/)
  assert.doesNotMatch(JSON.stringify(await api.read(f.identity))+message,/private-command|private-path/)
  await f.matches(before)
})

test('恢复拒绝重定向的目标、备份和跨工程的运行记录',async t=>{
  const f=await fixture(t),api=f.mount(),{run}=await f.apply(api)
  for(const dir of [run.backup,run.target]){
    const moved=dir+'-moved'
    await rename(dir,moved)
    await symlink(moved,dir,'junction')
    assert.equal((await f.restore(api,run)).run.status,'recovery-required')
    await f.matches(built)
    await rm(dir)
    await rename(moved,dir)
  }
  const wrong=f.mount({verify:()=>{}})
  await assert.rejects(wrong.restore({...f.identity,modId:'Other'},{runId:run.runId,confirm:true}))
  assert.equal((await f.restore(api,run)).run.status,'restored')
  await f.matches(before)
})

test('写入第一项后未发布的新增和替换目标发生变化，停止整组恢复并定位文件',async t=>{
  for(const name of ['Reef.dll','Reef.pck']){
    const f=await fixture(t),file=path.join(f.target,name)
    const api=f.mount({async checkpoint(i,_,phase){
      if(i===0&&phase==='apply')await writeFile(file,'edited')
    }})
    const {run}=await f.apply(api)
    assert.equal(run.status,'recovery-required')
    assert.deepEqual(run.blocked,[name])
    assert.deepEqual(f.calls,[])
    await f.matches({...before,'Reef.json':built['Reef.json'],[name]:'edited'})
    if(before[name])await writeFile(file,before[name])
    else await rm(file)
    assert.equal((await f.restore(f.mount(),run)).run.status,'restored')
    await f.matches(before)
  }
})

test('预览和启动均核对启动程序身份',async t=>{
  const f=await fixture(t)
  f.inputs.launchKey='exe-v1'
  const api=f.mount({checkpoint(i,_,phase){if(phase==='apply')f.inputs.launchKey='exe-v3'}})
  const p=await api.preview(f.identity)
  f.inputs.launchKey='exe-v2'
  await assert.rejects(f.apply(api,p))
  assert.equal((await f.apply(api)).run.status,'rolled-back')
  assert.deepEqual(f.calls,[])
  await f.matches(before)
  assert.equal((await f.apply(f.mount())).run.status,'running')
  assert.equal(f.calls[0].launchKey,'exe-v3')
})

test('复制来源变化导致临时文件摘要不符，自动清理本次暂存并回退',async t=>{
  const f=await fixture(t)
  const api=f.mount({async checkpoint(i,_,phase){
    if(i===0&&phase==='apply')await writeFile(f.inputs.files[1].path,'different')
  }})
  assert.equal((await f.apply(api)).run.status,'rolled-back')
  await f.matches(before)
})

test('中断在复制之后和摘要登记之前，重开仅清理本次独占创建的暂存文件',async t=>{
  const f=await fixture(t),{store}=f.options
  let crashed=false
  const api=f.mount({verify(){if(crashed)throw Error('crash')},store:{...store,save(root,run){
    if(run.files[0].stage?.hash)crashed=true
    if(crashed)throw Error('crash')
    return store.save(root,run)
  }}})
  await assert.rejects(f.apply(api),/crash/)
  const saved=store.get()
  assert.ok(saved.files[0].stage?.key)
  assert.equal(saved.files[0].stage.hash,null)
  const staged='Reef.json.'+saved.runId+'.tmp'
  const file=path.join(f.target,staged)
  assert.equal(await readFile(file,'utf8'),built['Reef.json'])
  const original=path.join(f.gameRoot,'kept')
  await rename(file,original)
  await writeFile(file,'external replacement')
  assert.deepEqual((await f.restore(f.mount(),saved)).run.blocked,[staged])
  assert.equal(await readFile(file,'utf8'),'external replacement')
  await rm(file)
  await rename(original,file)
  await writeFile(file,'partial')
  assert.equal((await f.restore(f.mount(),saved)).run.status,'restored')
  await f.matches(before)
})

test('不明暂存文件保留并显示需人工处理的准确文件名',async t=>{
  const f=await fixture(t),{store}=f.options
  let temp
  const api=f.mount({async checkpoint(i,_,phase){
    if(i===0&&phase==='apply'){
      temp='Reef.dll.'+store.get().runId+'.tmp'
      await writeFile(path.join(f.target,temp),'foreign')
    }
  }})
  const {run,message}=await f.apply(api)
  assert.equal(run.status,'recovery-required')
  assert.ok(run.blocked.includes(temp))
  assert.match(message,/移出/)
  assert.equal(await readFile(path.join(f.target,temp),'utf8'),'foreign')
  await rm(path.join(f.target,temp))
  assert.equal((await f.restore(f.mount(),run)).run.status,'restored')
  await f.matches(before)
})

async function sharedTarget(t){
  const f=await fixture(t,built)
  const alt=path.join(path.dirname(f.root),'other-project')
  await mkdir(alt)
  for(const [name,value] of Object.entries(built))await writeFile(path.join(alt,name),value)
  const records=new Map()
  const store={get:root=>structuredClone(records.get(root)),save:(root,data)=>records.set(root,structuredClone(data))}
  const options={store,verify:()=>{},artifacts:({root})=>({...f.inputs,
    files:f.inputs.files.map(file=>({...file,path:path.join(root,file.name)}))})}
  return {...f,records,options,other:{root:alt,modId:'Reef'},api:f.mount(options),peer:f.mount(options),
    claims:path.join(f.dataRoot,'codex','test-targets')}
}

test('同一配置下多工程不可并发占用相同目标，恢复后方可申请',async t=>{
  const f=await sharedTarget(t)
  const preview=await f.peer.preview(f.other)
  const {run}=await f.apply(f.api)
  assert.equal((await f.peer.preview(f.other)).state,'manual')
  await assert.rejects(f.peer.apply(f.other,{token:preview.token,confirm:true}))
  assert.equal(f.calls.length,1)
  assert.equal((await f.restore(f.api,run)).run.status,'restored')
  const p=await f.peer.preview(f.other)
  assert.equal(p.state,'preview')
  assert.equal((await f.peer.apply(f.other,{token:p.token,confirm:true})).run.status,'running')
  assert.equal((await f.api.preview(f.identity)).state,'manual')
})

async function failClaim(t,f){
  const sample=await open(f.inputs.files[0].path,'r')
  const proto=Object.getPrototypeOf(sample),write=proto.writeFile
  await sample.close()
  const mock=t.mock.method(proto,'writeFile',async function(bytes,...args){
    if(typeof bytes==='string'&&bytes.includes('"runId"')){
      await write.call(this,bytes.slice(0,8))
      throw Object.assign(Error('disk full'),{code:'ENOSPC'})
    }
    return write.call(this,bytes,...args)
  })
  await assert.rejects(f.apply(f.api),{code:'ENOSPC'})
  mock.mock.restore()
  assert.deepEqual((await readdir(f.claims)).filter(n=>n.endsWith('.json')||n.endsWith('.tmp')),[])
  assert.deepEqual(f.calls,[])
}

test('认领写盘失败时未发布半份占用记录，可重新恢复',async t=>{
  const f=await sharedTarget(t)
  await failClaim(t,f)
  assert.equal((await f.restore(f.api,f.records.get(f.root))).run.status,'restored')
  assert.equal((await f.peer.preview(f.other)).state,'preview')
})

test('A 未认领，B 已更换 DLL 或已恢复，A 结案不抢占 B 的目标',async t=>{
  for(const restored of [true,false]){
    const f=await sharedTarget(t)
    await writeFile(path.join(f.target,'Reef.dll'),'original dll')
    await failClaim(t,f)
    const a=f.records.get(f.root)
    const p=await f.peer.preview(f.other)
    const {run:b}=await f.peer.apply(f.other,{token:p.token,confirm:true})
    const restoreB=()=>f.peer.restore(f.other,{confirm:true,runId:b.runId})
    if(restored)await restoreB()
    const files=await readdir(f.claims)
    assert.equal((await f.restore(f.api,a)).run.status,'restored')
    assert.deepEqual(await readdir(f.claims),files)
    if(!restored)assert.equal((await restoreB()).run.status,'restored')
    assert.equal((await f.peer.preview(f.other)).state,'preview')
    assert.equal(await readFile(path.join(f.target,'Reef.dll'),'utf8'),'original dll')
  }
})

test('已发布本次占用但 claimed 保存失败，恢复时释放本次占用',async t=>{
  const f=await sharedTarget(t),{store}=f.options
  const api=f.mount({...f.options,store:{...store,save(root,record){
    if(record.claimed)throw Error('crash')
    return store.save(root,record)
  }}})
  await assert.rejects(f.apply(api),/crash/)
  assert.equal((await f.peer.preview(f.other)).state,'manual')
  assert.equal((await f.restore(f.api,f.records.get(f.root))).run.status,'restored')
  assert.deepEqual((await readdir(f.claims)).filter(n=>n.endsWith('.json')),[])
  assert.equal((await f.peer.preview(f.other)).state,'preview')
})

test('发布占用前有其他工程抢先写入，不替换或清理对方的条目',async t=>{
  const f=await sharedTarget(t)
  const sample=await open(f.inputs.files[0].path,'r')
  const proto=Object.getPrototypeOf(sample),sync=proto.sync
  await sample.close()
  const file=path.join(f.claims,digest(JSON.stringify(process.platform==='win32'?f.target.toLowerCase():f.target))+'.json')
  const mock=t.mock.method(proto,'sync',async function(){
    await sync.call(this)
    await writeFile(file,'peer',{flag:'wx'})
  })
  await assert.rejects(f.apply(f.api),{code:'EEXIST'})
  mock.mock.restore()
  assert.equal(await readFile(file,'utf8'),'peer')
  assert.deepEqual((await readdir(f.claims)).filter(n=>n.endsWith('.tmp')),[])
  assert.deepEqual(f.calls,[])
})

test('原子认领发布后未及清理暂存链接，重开核对同一文件后完成恢复',async t=>{
  const f=await sharedTarget(t),{run}=await f.apply(f.api)
  const file=path.join(f.claims,(await readdir(f.claims)).find(n=>n.endsWith('.json')))
  const tmp=file+'.'+f.records.get(f.root).claimNonce+'.tmp'
  await link(file,tmp)
  assert.equal((await f.peer.preview(f.other)).state,'manual')
  assert.equal((await f.restore(f.api,run)).run.status,'restored')
  await assert.rejects(readFile(tmp),{code:'ENOENT'})
  await assert.rejects(readFile(file),{code:'ENOENT'})
})

test('跨工程争用只有一次启动，损坏或丢失所有者记录不会自动夺取目标',async t=>{
  const f=await sharedTarget(t)
  const pairs=[[f.api,f.identity],[f.peer,f.other]]
  const previews=await Promise.all(pairs.map(([api,id])=>api.preview(id)))
  const results=await Promise.allSettled(pairs.map(([api,id],i)=>api.apply(id,{token:previews[i].token,confirm:true})))
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(f.calls.length,1)
  const winner=results.findIndex(r=>r.status==='fulfilled')
  const [,id]=pairs[winner],[other,identity]=pairs[1-winner]
  const record=f.records.get(id.root)
  f.records.delete(id.root)
  assert.equal((await other.preview(identity)).state,'manual')
  f.records.set(id.root,{...record,status:'restored'})
  assert.equal((await other.preview(identity)).state,'manual')
})

test('仅可信已恢复记录可释放旧占用，旧工程不可误删后续占用',async t=>{
  const f=await sharedTarget(t)
  const {run}=await f.apply(f.api)
  const name=(await readdir(f.claims)).find(n=>n.endsWith('.json'))
  const file=path.join(f.claims,name),claim=await readFile(file)
  const old=f.records.get(f.root)
  await f.restore(f.api,run)
  await writeFile(file,claim,{flag:'wx'})
  const p=await f.peer.preview(f.other)
  assert.equal(p.state,'preview')
  await f.peer.apply(f.other,{confirm:true,token:p.token})
  const current=await readFile(file)
  f.records.set(f.root,old)
  await assert.rejects(f.restore(f.api,run))
  assert.deepEqual(await readFile(file),current)
})

test('新建目录后记录中断，空目录保留并解除占用，已有文件则停止',async t=>{
  for(const flag of ['createdFolder','createdMods']){
    const f=await fixture(t,null),{store}=f.options
    let crashed=false
    const api=f.mount({verify(){if(crashed)throw Error('crash')},store:{...store,save(root,run){
      if(run[flag])crashed=true
      if(crashed)throw Error('crash')
      return store.save(root,run)
    }}})
    await assert.rejects(f.apply(api),/crash/)
    const saved=store.get(),dir=flag==='createdFolder'?f.target:path.dirname(f.target)
    const file=path.join(dir,'unknown')
    await writeFile(file,'external')
    assert.equal((await f.restore(f.mount(),saved)).run.status,'recovery-required')
    assert.equal(await readFile(file,'utf8'),'external')
    await rm(file)
    const result=await f.restore(f.mount(),saved)
    assert.equal(result.run.status,'restored')
    assert.match(result.message,/保留/)
    assert.deepEqual(await readdir(dir),[])
    assert.equal((await f.mount().preview(f.identity)).state,'preview')
  }
})
