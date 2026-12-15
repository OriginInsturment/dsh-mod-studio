import {spawn,spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'

// With no argument, build in the temp directory. Otherwise verify the actual
// handoff archives without replacing them or installing either host plugin.
const tmp=await mkdtemp(join(tmpdir(),'bridge-package-'))
const out=process.argv[2]?resolve(process.argv[2]):join(tmp,'dist')
const packs=join(tmp,'unpacked')
const env={...process.env,HOME:tmp,USERPROFILE:tmp,CODEX_HOME:join(tmp,'.codex'),
  AI_BRIDGE_CODEX_BIN:join(tmp,'no-codex.exe'),AI_BRIDGE_DEPTH:'',CODEX_THREAD_ID:'test-session'}
const options={timeout:20000,windowsHide:true,env,encoding:'utf8',cwd:tmp}
function run(program,args){
  const r=spawnSync(program,args,options)
  assert.equal(r.status,0,r.error?.message||r.stderr||r.stdout)
}
try {
  const build=resolve(import.meta.dirname,'../build.py')
  if(!process.argv[2])run('python',[build,out])
  run('python',[build,out,'--verify-into',packs])
  const daemon=spawn(process.execPath,[join(packs,'service','daemon.mjs')],{
    cwd:tmp,windowsHide:true,env,stdio:['ignore','ignore','pipe'],timeout:30000
  })
  let error=''
  daemon.stderr.on('data',data=>error+=data)
  const done=once(daemon,'close')
  try{
    const endpoint=join(tmp,'.ai-bridge','endpoint.json')
    for(let i=0;i<200&&daemon.exitCode===null;i++){
      if(await readFile(endpoint,'utf8').catch(()=>''))break
      await sleep(25)
    }
    assert.ok(await readFile(endpoint,'utf8').catch(()=>''),error||'Service did not start')
    run(process.execPath,[join(import.meta.dirname,'host.fixture.mjs'),packs,tmp])
    assert.equal(daemon.exitCode,null)
  }finally{
    daemon.kill()
    await done
  }
  console.log('Verified three archives, service startup, isolated DSH registration, MCP, cancellation and disconnect')
}finally{await rm(tmp,{recursive:true,force:true,maxRetries:3})}
