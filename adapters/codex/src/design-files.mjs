import {readdir} from 'node:fs/promises'

const supported=/\.(?:cs|gd|json|csproj|godot|tscn|tres|gdshader|sln|props|targets|md|txt|toml|yaml|yml|csv|xml)$/i
const internal=/^(?:bin|obj|node_modules|build|dist|packages|artifacts|cache|vendor)$/i
const sensitive=/(?:^|[._-])(?:client[_-]?secret|secrets?|credentials?|auth|tokens?|api[_-]?keys?|private[_-]?keys?|passwords?|keystore)(?:[._-]|$)/i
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
  const files=[]
  async function visit(dir,prefix){
    const children=await readdir(dir,{withFileTypes:true})
    for(const child of children){
      if(child.isSymbolicLink()||child.name.startsWith('.')||internal.test(child.name)||sensitive.test(child.name))continue
      const path=prefix+child.name
      if(child.isDirectory()){
        const safe=await resolve(path,true).catch(()=>null)
        // One unreadable subtree (ACL, OneDrive placeholder, removed folder) must
        // not fail the whole listing; the rest of the project stays browsable.
        if(safe)await visit(safe,path+'/').catch(()=>{})
      }else if(child.isFile()&&supported.test(child.name)){
        const data=await text(path).catch(()=>null)
        if(data&&!data.text.includes('\0')&&!data.text.includes('\uFFFD'))files.push(classify(path,data.text))
      }
    }
  }
  await visit(root,'')
  return {files:files.sort((a,b)=>a.path.localeCompare(b.path,'en'))}
}
