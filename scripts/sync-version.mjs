import {readFileSync,writeFileSync} from 'node:fs'
import path from 'node:path'
import {adapter,versions,verifyVersions} from '../shared/checks.mjs'

const next=versions.codex
if (!/^\d+\.\d+\.\d+(-codex-t[1-9]\d*)?$/.test(next) ||
   (next.includes('-') && !next.startsWith(versions.sourceRelease+'-'))) throw Error('Invalid Codex version in version.json')
const files = ['package.json','package-lock.json','plugin.json','src/branding.mjs',
  'README.md','release/README-zh.md','release/THIRD-PARTY-NOTICES.txt']
const edits = files.map(name=>{
  const file=path.join(adapter,name)
  const before=readFileSync(file,'utf8')
  let after
  if(name.endsWith('.json')){
    const data=JSON.parse(before)
    data.version=next
    if(name==='package-lock.json') data.packages[''].version=next
    after=JSON.stringify(data,null,2)+'\n'
  } else if(name==='src/branding.mjs'){
    after=before.replace(/^export const studioVersion = '[^']+'/m,"export const studioVersion = '"+next+"'")
  } else {
    after=before.replace(/(Codex |(?:test build|release): \*\*)\d+\.\d+\.\d+(?:-codex-t\d+)?/g,(_,prefix)=>prefix+next)
  }
  if(!after.includes(next)) throw Error('Missing version slot: '+file)
  return {file,before,after}
})
for(const {file,before,after} of edits) if(before!==after) writeFileSync(file,after)
console.log('Synchronized:',verifyVersions())
