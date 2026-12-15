import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
const tmp=await mkdtemp(join(tmpdir(),'bridge-package-'))
try {
  const args=[fileURLToPath(new URL('host.fixture.mjs',import.meta.url)),resolve(process.argv[2]||'.')]
  const r=spawnSync(process.execPath,args,{timeout:20000,windowsHide:true,env:{...process.env,HOME:tmp,USERPROFILE:tmp},encoding:'utf8'})
  assert.equal(r.status,0,r.error?.message||r.stderr)
  console.log('Isolated DSH plugin registration, submission, cancellation and disposal passed')
}finally{await rm(tmp,{recursive:true,force:true})}
