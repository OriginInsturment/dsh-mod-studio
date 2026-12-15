import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {link,mkdir,mkdtemp,readFile,readdir,realpath,rm,symlink,writeFile} from 'node:fs/promises'
import {writeFileSync} from 'node:fs'
import {channel} from 'node:diagnostics_channel'
import {buildPolicy,prepareProposal,proposalDigest,classifyCompilation} from '../src/proposal-workspace.mjs'

const windows={skip:process.platform!=='win32'}
async function fixture(t){
  const root=await realpath(await mkdtemp(path.join(tmpdir(),'studio-group-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const a='Scripts/Card.cs',b='Scripts/Rules/Condition.cs'
  const scope={root,modId:'Sample',revision:'v1',groupId:'linked',approvedFiles:[a,b],
    presetRevisions:{card:'p1'},model:'example',effort:'high'}
  const changes=[
    {file:a,before:'\uFEFFclass Card { public int Value => 0; }\r\n',
      after:'class Card { public int Value => Condition.Value; }',ruleIds:['card']},
    {file:b,before:null,after:'class Condition { public static int Value => 1; }',ruleIds:['condition']}
  ]
  await mkdir(path.join(root,'Scripts'))
  await writeFile(path.join(root,a),changes[0].before)
  return {scope,changes,root,a,b}
}

test('复制成功不等于能隔离构建',()=>{
  assert.equal(buildPolicy({isolated:false,outputConfined:true}),'skip')
  assert.equal(buildPolicy({isolated:true,outputConfined:false}),'skip')
  assert.equal(buildPolicy({isolated:true,outputConfined:'true'}),'skip')
  assert.equal(buildPolicy({isolated:true,outputConfined:true}),'compile')
})

test('同组静态编译通过，原件、未纳入文件和构建脚本不参与编译',windows,async t=>{
  const {scope,changes,root,a}=await fixture(t)
  scope.approvedFiles.push('Scripts/Other.cs')
  await writeFile(path.join(root,'Scripts/Other.cs'),'not csharp')
  await writeFile(path.join(root,'Directory.Build.targets'),'<Project><Target Name="Reject" BeforeTargets="Build"><Error Text="Unexpected build"/></Target></Project>')
  const request=structuredClone({scope,changes})
  const pending=prepareProposal(request.scope,request.changes)
  request.scope.presetRevisions.card='changed'
  request.changes[1].after='ignored'
  const p=await pending
  assert.equal(p.compileStatus,'passed',p.diagnostics.join('\n'))
  assert.match(p.diagnostics.join('\n'),/静态编译.*完整工程/)
  assert.deepEqual(p.changes,changes)
  assert.deepEqual(p.scope,scope)
  assert.deepEqual(p.presetRevisions,scope.presetRevisions)
  assert.equal(p.groupId,scope.groupId)
  assert.equal(proposalDigest(p),p.digest)
  for(const patch of [{presetRevisions:{card:'p2'}},{changes:[changes[0]]},{scope:{...scope,revision:'new'}}])
    assert.notEqual(proposalDigest({...p,...patch}),p.digest)
  assert.equal(await readFile(path.join(root,a),'utf8'),changes[0].before)
  assert.deepEqual((await readdir(path.join(root,'Scripts'))).sort(),['Card.cs','Other.cs'])
  assert.deepEqual((await readdir(root)).sort(),['Directory.Build.targets','Scripts'])
})

test('临时目录位于工程内部时保留差异并跳过编译',async t=>{
  const {scope,changes,root}=await fixture(t)
  const variable=process.platform==='win32'?'TEMP':'TMPDIR'
  const previous=process.env[variable]
  try{
    process.env[variable]=root
    const p=await prepareProposal(scope,changes)
    assert.equal(p.compileStatus,'skipped')
    assert.match(p.diagnostics.join('\n'),/隔离/)
    assert.deepEqual(p.changes,changes)
    assert.deepEqual(await readdir(root),['Scripts'])
  }finally{
    if(previous===undefined)delete process.env[variable]
    else process.env[variable]=previous
  }
})

test('跨文件类型不符返回原始相对文件名，外部依赖缺失单列',windows,async t=>{
  const {scope,changes}=await fixture(t)
  changes[1].after='class Condition { public static string Value => "x"; }'
  const p=await prepareProposal(scope,changes)
  assert.equal(p.compileStatus,'failed',p.diagnostics.join('\n'))
  assert.match(p.diagnostics.join('\n'),/Scripts\/Card\.cs.*CS0029/)
  changes[1].after='class Condition : MissingGameType { public static int Value => 1; }'
  const q=await prepareProposal(scope,changes)
  assert.equal(q.compileStatus,'skipped',q.diagnostics.join('\n'))
  assert.match(q.diagnostics.join('\n'),/CS0246/)
  changes[1].after='class Condition : MissingGameType { public static int Value => 1; public override bool OnPlay()=>Owner.IsAlive; }'
  const mixed=await prepareProposal(scope,changes)
  assert.equal(mixed.compileStatus,'skipped')
  assert.match(mixed.diagnostics.join('\n'),/CS0246/)
})

test('缺少基类与继承成员同时报错时保留两份诊断，不建议盲修',()=>{
  const lines=['Scripts/A.cs(1,9): error CS0246: MissingGameType','Scripts/A.cs(1,50): error CS0103: Owner']
  const result=classifyCompilation(true,lines)
  assert.equal(result.compileStatus,'skipped')
  assert.deepEqual(result.diagnostics.slice(-2),lines)
})

test('审批范围、路径、重复、新建冲突和链接检查在编译之前生效',async t=>{
  const {scope,changes,root,a,b}=await fixture(t)
  const [first,next]=changes
  await assert.rejects(prepareProposal({...scope,approvedFiles:[a]},changes),/核准/)
  await assert.rejects(prepareProposal(scope,[first,first]),/重复/)
  for(const presetRevisions of [{card:''},{'':'v1'},new Map([['x','v1']])])
    await assert.rejects(prepareProposal({...scope,presetRevisions},changes),/版本/)
  for(const file of ['Scripts/../Other.cs','Scripts/Pools/New.cs','Scripts/Registry.cs','Scripts/A.cs:other','Scripts\\A.cs']){
    await assert.rejects(prepareProposal({...scope,approvedFiles:[file]},[{...next,file}]))
  }
  await assert.rejects(prepareProposal(scope,[{...first,before:null}]),/变化/)
  await mkdir(path.join(root,'other'))
  await symlink(path.join(root,'other'),path.join(root,'Scripts/Rules'),'junction')
  await assert.rejects(prepareProposal(scope,[next]))
  await link(path.join(root,a),path.join(root,'other','Linked.cs'))
  await assert.rejects(prepareProposal(scope,[first]))
  await assert.rejects(prepareProposal({...scope,approvedFiles:[a,b,b]},changes),/重复/)
})

test('取消后不接收提案',async t=>{
  const {scope,changes}=await fixture(t)
  await assert.rejects(prepareProposal(scope,changes,AbortSignal.abort()),{name:'AbortError'})
})

// Synchronize with the real compiler so the race cannot pass merely because
// the source was already stale at the initial read.
for(const cancel of [false,true])test(cancel?'编译中取消':'编译中外部手改使提案失效',windows,async t=>{
  const {scope,changes,root,a}=await fixture(t)
  const controller=new AbortController()
  const events=channel('child_process')
  let started=false
  const observe=({process:child})=>child.once('spawn',()=>{
    if(!child.spawnargs.some(arg=>/[/\\]csc\.dll$/i.test(arg)))return
    started=true
    if(cancel)controller.abort()
    else writeFileSync(path.join(root,a),'manual')
  })
  events.subscribe(observe)
  try{
    await assert.rejects(prepareProposal(scope,changes,controller.signal),cancel?{name:'AbortError'}:/变化/)
    assert.equal(started,true)
    assert.equal(await readFile(path.join(root,a),'utf8'),cancel?changes[0].before:'manual')
  }finally{events.unsubscribe(observe)}
})
