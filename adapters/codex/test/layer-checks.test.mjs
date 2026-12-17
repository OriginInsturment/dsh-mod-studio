import {scores} from '../src/shell/group-progress.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises'
import {studioOperations} from '../src/studio-operations.mjs'
import {observeBuild} from '../src/test-artifacts.mjs'
import {writeRecord} from '../src/project-data.mjs'
import {randomUUID} from 'node:crypto'

// Only synthetic file headers. Tests never invoke a compiler, loader or exporter.
function dll(byte=1){
  const data=Buffer.alloc(1024)
  data.write('MZ')
  data.writeUInt32LE(128,60)
  data.write('PE\0\0',128)
  data.writeUInt16LE(240,148)
  data.writeUInt16LE(0x2000,150)
  data.writeUInt16LE(0x20b,152)
  data.writeUInt32LE(16,260)
  data.writeUInt32LE(8192,376)
  data.writeUInt32LE(72,380)
  data[900]=byte
  return data
}

test('verification layers require current DLL and matching manual load evidence; reruns retire later layers',async()=>{
 const root=await mkdtemp(join(tmpdir(),'b2-layers-')),modId='Glow'
 const current={root,project:{modId,version:'1.0.0',csproj:'Glow.csproj',modJsonFile:'Glow.json'}}
 await writeFile(join(root,'Glow.csproj'),'<Project><TargetFramework>net9.0</TargetFramework></Project>')
 await writeFile(join(root,'Glow.json'),JSON.stringify({id:modId,version:'1.0.0',has_dll:true,has_pck:false}))
 await writeFile(join(root,'Rules.cs'),'public class Rules { public void Apply() {} }')
 const file={path:'Rules.cs',fingerprint:'hash1',declarations:[{members:[{kind:'方法',line:1,name:'Apply'}]}]}
 const rule={id:'r',name:'规则',text:'生效',test:'执行',file:file.path,method:'Apply',state:'已实现'}
 const item={id:'i',name:'测试',kind:'规则',values:{},rules:[rule],sources:[],primaryGroupId:null,sharedGroupIds:[],groupIds:[]}
 await writeRecord(root,'design','mechanism-library',{version:2,modId,library:{groups:[],types:[],items:[item],edges:[],ignored:[]}})
 let compile=null
 const call=args=>studioOperations({root,current,modId,args,guard:async()=>{},reads:{fileList:async()=>({files:[file]})},local:{compile:{get:async()=>compile}}})
 const list=()=>call({action:'b2-round-list'})
 const write=async(layer,note,loading,outcome='通过',operationId=randomUUID())=>call({action:'b2-round-write',token:(await list()).token,operationId,layer,outcome,itemId:'i',ruleId:'r',note,loading})
 await assert.rejects(write(2,'错误顺序'),/前置/)
 await write(1,'设计通过')
 await write(2,'源码通过')
 await assert.rejects(write(3,'缺少编译'),/编译/)
 const beforeBuild=await observeBuild(current)
 await mkdir(join(root,'obj/Debug'),{recursive:true})
 await writeFile(join(root,'obj/Debug/Glow.dll'),dll())
 const afterBuild=await observeBuild(current)
 compile={compileId:'fixture',projectRoot:root,passed:true,exitCode:0,beforeBuild,afterBuild}
 const data=await list()
 assert.equal(data.compile.passed,true,data.compile.reason)
 await write(3,'核对编译')
 await assert.rejects(write(4,'只有说明'),/日志/)
 const proof={game:'0.1',dll:data.compile.dll,log:'Glow 1.0.0 not loaded',confirm:true}
 await assert.rejects(write(4,'失败的加载',proof),/日志/)
 proof.log='Glow 1.0.01 loaded'
 await assert.rejects(write(4,'错误版本',proof),/日志/)
 proof.log='Glow 1.0.0 loaded'
 const operationId=randomUUID()
 await write(4,'日志验证',proof,'通过',operationId)
 await write(4,'日志验证',proof,'通过',operationId)
 assert.equal((await list()).history.length,4)
 await write(5,'行为验证')
 const scenarios=[{id:'even',name:'偶数',input:'4',steps:'铸器',expected:'2'},{id:'odd',name:'奇数',input:'5',steps:'铸器',expected:'2'}]
 rule.cases=scenarios
 const change=()=>writeRecord(root,'design','mechanism-library',{version:2,modId,library:{groups:[],types:[],items:[item],edges:[],ignored:[]}})
 const play=async(caseId,note,operationId=randomUUID(),outcome='通过',review)=>call({action:'b2-round-write',review,token:(await list()).token,operationId,layer:5,outcome,itemId:'i',ruleId:'r',note,caseId})
 const tally=async()=>{const s=await list();return scores(s.items,s.history).details[0]}
 await change()
 assert.equal((await tally()).casePass,0)
 await assert.rejects(write(5,'缺少用例'),/玩法用例/)
 const replay=randomUUID()
 await play('even','偶数观察',replay)
 await play('even','偶数观察',replay)
 await assert.rejects(play('odd','偶数观察',replay))
 assert.equal((await tally()).casePass,1)
 assert.equal((await tally()).verified,false)
 await play('odd','奇数观察')
 assert.equal((await tally()).verified,true)
 scenarios[1].input='7'
 await change()
 assert.equal((await tally()).casePass,1)
 assert.equal((await tally()).verified,false)
 scenarios[1].excluded=true
 await change()
 await assert.rejects(list(),/排除用例/)
 Object.assign(scenarios[1],{reason:'暂时不适用',author:'测试'})
 await change()
 assert.equal((await tally()).verified,true)
 await assert.rejects(play('odd','排除后尝试'),/玩法用例/)
 scenarios[1].excluded=false
 await change()
 await play('odd','复测奇数')
 assert.equal((await tally()).verified,true)
 await play('odd','中途取消',randomUUID(),'取消')
 await play('odd','同一条件下出现相反结果',randomUUID(),'失败')
 assert.equal((await tally()).conflict,true)
 await assert.rejects(play('odd','未经核对的新结论'),/复核/)
 const conflict=(await list()).history[0]
 await play('odd','重新实测后确认',randomUUID(),'通过',{operationId:conflict.operationId,reason:'对照日志确认输入顺序有误'})
 assert.equal((await tally()).conflict,false)
 assert.equal((await tally()).verified,true)
 compile={...compile,compileId:'failed',passed:false}
 assert.ok((await list()).history.filter(e=>e.layer>=3).every(e=>e.stale))
 await assert.rejects(play('even','旧编译不可用'),/编译/)
 await write(1,'规则变动',undefined,'失败')
 assert.ok((await list()).history.filter(e=>e.layer>1).every(e=>e.stale))
 await assert.rejects(write(2,'前置失败'),/前置/)
 compile={...compile,compileId:'fixture',passed:true}
 await writeFile(join(root,'Rules.cs'),'// changed')
 assert.equal((await list()).compile.passed,false)
})
