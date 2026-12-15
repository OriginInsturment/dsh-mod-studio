import {readableProjectPart,sourceOrigin} from '../../../design.js'
import {aiReceipt} from './implementation-files.mjs'
import {fingerprint,optionalText,ownership} from './entry-transaction.mjs'
import {parseClass} from './entry-csharp.mjs'
import {readdir} from 'node:fs/promises'

const knownDeclarations=new Map()
const supported=/\.(?:cs|gd|json|csproj|godot|tscn|tres|gdshader|sln|props|targets|md|txt|toml|yaml|yml|csv|xml)$/i
const bases = new Map([
  ['CustomAncientModel','ancient'],['AncientEventModel','ancient'],
  ['CustomMonsterModel','monster'],['MonsterModel','monster'],
  ['ModOrbTemplate','orb'],['CustomOrbModel','orb'],['OrbModel','orb']
])
function classify(path,source){
  if(!/\.cs$/i.test(path))return {path}
  // Only a single concrete declaration with a known direct base identifies this file.
  const code=source.replace(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"{3,}[\s\S]*?"{3,}|@"(?:""|[^"])*"|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,' ')
  const matches=[...code.matchAll(/\bclass\s+(\w+)\s*(?:\([^{};]*?\)\s*)?:\s*(?:global::)?(?:\w+\.)*(\w+)\b/g)]
    .filter(m=>bases.has(m[2])&&!/\babstract\s+(?:partial\s+)?$/.test(code.slice(0,m.index)))
  if(matches.length!==1)return {path}
  const [,className,base]=matches[0]
  return {path,kind:bases.get(base),className}
}

export async function projectFileList(root,resolve,text){
  const files=[],sources=[]
  const manifest=await ownership(root).catch(()=>null)
  async function visit(dir,prefix){
    const children=await readdir(dir,{withFileTypes:true})
    for(const child of children){
      if(child.isSymbolicLink()||!readableProjectPart(child.name))continue
      const path=prefix+child.name
      if(child.isDirectory()){
        const safe=await resolve(path,true).catch(()=>null)
        // One unreadable subtree (ACL, OneDrive placeholder, removed folder) must
        // not fail the whole listing; the rest of the project stays browsable.
        if(safe)await visit(safe,path+'/').catch(()=>{})
      }else if(child.isFile()&&supported.test(child.name)){
        const data=await text(path).catch(()=>null)
        if(data&&!data.text.includes('\0')&&!data.text.includes('\uFFFD')){
          const file=classify(path,data.text)
          files.push(file)
          if(/\.cs$/i.test(path)){
            const hash=fingerprint(data.text)
            const origin=aiReceipt(path,hash)
            const receipt=await optionalText(root,origin).catch(()=>null)
            const ai=receipt===JSON.stringify({version:1,source:'ai-confirmed',path,hash})
            file.origin=ai?'AI 确认':sourceOrigin(path,data.text,manifest,hash)
            if(knownDeclarations.has(hash))Object.assign(file,knownDeclarations.get(hash))
            else sources.push({file,source:data.text,hash})
          }
        }
      }
    }
  }
  await visit(root,'')
  for(let i=0;i<sources.length;){
    let bytes=0
    const batch=[]
    do{
      batch.push(sources[i])
      bytes+=sources[i++].source.length
    }while(i<sources.length&&batch.length<96&&bytes<2**20)
    const results=await parseClass('',{kind:'structureBatch'},batch.map(x=>x.source))
    for(const [j,{file,hash}] of batch.entries()){
      const info=results[j]
      if(!info||info.parseFailed){file.parseFailed=true;continue}
      file.declarations=info.declarations
      if(info.declarations.length===1)file.namespace=info.declarations[0].namespace
      knownDeclarations.set(hash,{declarations:file.declarations,...(file.namespace!==undefined?{namespace:file.namespace}:{})})
      if(knownDeclarations.size>3000)knownDeclarations.delete(knownDeclarations.keys().next().value)
    }
  }
  return {files:files.sort((a,b)=>a.path.localeCompare(b.path,'en'))}
}
