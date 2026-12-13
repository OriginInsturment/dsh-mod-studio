import {cp, mkdir, writeFile} from 'node:fs/promises'
import {readdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import path from 'node:path'
import {adapter, root, fingerprint, lockPath, verifyVersions, verifyDependencies, versions} from '../shared/checks.mjs'
import {exportSource, inputs, updatePlan, verifySource} from './snapshot.mjs'
import {outputFolder, zip, verifyArchive} from './archive.mjs'

const print = result => console.log(JSON.stringify(result,null,2))
const write = (file,value) => writeFile(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'})
const stamp = () => fingerprint(inputs(root,{strict:true}))

async function codex(outDir,shared) {
  const {buildCodex} = await import('../adapters/codex/build.mjs')
  const {verifyCodex} = await import('../adapters/codex/verify-portable.mjs')
  const outputRoot=path.join(outDir,'marketplace')
  await buildCodex({outputRoot,shared})
  for (const file of ['configure.mjs','README-zh.md','THIRD-PARTY-NOTICES.txt'])
    await cp(path.join(adapter,'release',file),path.join(outputRoot,file))
  const archive=path.join(outDir,'dsh-mod-studio-codex-'+versions.codex+'.zip')
  zip(outputRoot,archive)
  return verifyArchive(archive,outputRoot,verifyCodex)
}

async function dsh(outRoot,shared) {
  const {buildNative} = await import('../adapters/dsh-native/build-native.mjs')
  const {verifyNative} = await import('../adapters/dsh-native/verify.mjs')
  const {out,archive} = await buildNative({outRoot,shared,version:versions.dsh})
  return verifyArchive(archive,out,verifyNative)
}

async function build(targets,sourceId = stamp()) {
  const dir=await outputFolder(targets.join('-'))
  const {withShared}=await import('../shared/build.mjs')
  const {packages,dependencies}=await withShared(async shared=>{
    const results=await Promise.allSettled(targets.map(async target=>{
      const dest=path.join(dir,target)
      await mkdir(dest)
      return [target, await ({dsh,codex})[target](dest,shared)]
    }))
    for(const result of results) if(result.status==='rejected') throw result.reason
    return {packages:Object.fromEntries(results.map(r=>r.value)),dependencies:shared.dependencies}
  })
  if(stamp()!==sourceId)throw Error('Sources changed during the run; discard these outputs and rebuild.')
  if(verifyDependencies().resolved!==dependencies.resolved) throw Error('Dependencies changed during the build')
  const report={sourceId,versions,node:process.version,platform:process.platform,arch:process.arch,dependencies,packages,
    validation:'Archive roundtrip and isolated host probes only; not installed or published.'}
  await write(path.join(dir,'report.json'),report)
  print({dir,...report})
}

async function source() {
  const dir=await outputFolder('source')
  const stage=path.join(dir,'studio')
  const lock=await exportSource(stage)
  // The reviewed engine tag can precede the common product release.
  const release=versions.codex===versions.dsh ? versions.codex : 'codex-'+versions.codex
  const archive=path.join(dir,'creation-studio-'+release+'-'+lock.id.slice(0,12)+'-source.zip')
  zip(stage,archive)
  const report=await verifyArchive(archive,stage,folder=>({sourceId:verifySource(folder).id}))
  if(stamp()!==lock.id) throw Error('Source changed during export')
  await write(path.join(dir,lockPath),lock)
  print({dir,...report})
}

function test(targets=['codex','dsh']) {
  verifyDependencies()
  const node=(args,cwd=root)=>execFileSync(process.execPath,args,{cwd,windowsHide:true,stdio:'inherit',timeout:600000})
  const cases=folder=>readdirSync(folder).filter(f=>f.endsWith('.test.mjs')).sort().map(f=>path.join(folder,f))
  node(['--test','--test-concurrency=5',...cases(path.join(root,'scripts'))])
  const common=cases(path.join(adapter,'test')).filter(f=>targets.includes('codex') ||
    !['package.test.mjs','protocol.test.mjs'].includes(path.basename(f)))
  node(['--test','--test-concurrency=5',...common],adapter)
  for (const name of ['character-delete','logic-network','logic-parser']) node(['tools/mod-studio.'+name+'.test.mjs'])
}

async function main([mode,arg,...more]) {
  if (more.length) throw Error('Unexpected extra arguments')
  if (mode==='plan') {
    const result=updatePlan(arg)
    print(result)
    if(result.blocked)process.exitCode=2
    return
  }
  if (mode==='build' && ['codex','dsh','all'].includes(arg)) return build(arg==='all'?['dsh','codex']:[arg])
  if(arg) throw Error('Only plan accepts an incoming directory; build requires codex, dsh or all.')
  if(mode==='verify'){
    const lock=verifySource()
    return print({verified:true,sourceId:lock.id,files:Object.keys(lock.files).length,commit:lock.commit})
  }
  if(mode==='source')return source()
  if(mode==='test')return test()
  if(mode==='adapt'){
    const plan=updatePlan()
    print(plan)
    if(plan.blocked)throw Error('Unresolved conflicts')
    if(!plan.targets.length)return
    verifyVersions()
    if(['L3','L4'].includes(plan.level))test(plan.targets)
    if(stamp()!==plan.current)throw Error('Source changed during tests')
    return build(plan.targets,plan.current)
  }
  throw Error('Usage: node scripts/studio.mjs plan [incomingDir] | source | verify | test | adapt | build codex|dsh|all')
}
main(process.argv.slice(2)).catch(error=>{console.error(error.stack||error);process.exitCode=1})
