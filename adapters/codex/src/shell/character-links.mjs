import {fileKey} from './model.mjs'
import {currentDesign} from './design-model.mjs'

export function characterLanguages(hero,project,languages=[]){
 const snake=String(hero.className??'').replace(/([a-z0-9])([A-Z])/g,'$1_$2').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'').toUpperCase()
 if(!snake&&!hero.localizationKey)return []
 const mod=String(project.modId??'MOD').toUpperCase().replace(/[^A-Z0-9_]/g,'_')
 const ns=String(project.namespace??'').split('.')[0].toUpperCase().replace(/[^A-Z0-9_]/g,'')||mod
 // The scanner always supplies the BaseLib spelling, even for other writers.
 const base=ns+'-'+snake
 const written=project.library==='none'?snake:project.library==='base'?base:mod+'_CHARACTER_'+snake
 const valid=languages.filter(l=>Array.isArray(l.keys))
 const declared=new Set(valid.flatMap(l=>l.declared||l.keys))
 const explicit=hero.localizationKey
 const candidates=explicit&&explicit!==base?[explicit]:[written,explicit,base,mod+'-'+snake,mod+'_CHARACTER_'+snake,mod+'_'+snake,snake]
 const prefixes=candidates.filter(Boolean).map(k=>'characters.json#'+k+'.')
 const prefix=prefixes.find(k=>declared.has(k+'title')||declared.has(k+'description'))||prefixes[0]
 return valid.map(({code,keys})=>({code,title:keys.includes(prefix+'title'),description:keys.includes(prefix+'description')}))
}

export function characterDesign(hero,workspace){
 const {docs,items}=currentDesign(workspace)
 const docOf=item=>docs.find(d=>d.id===item.docId)
 const matches=items.filter(i=>i.kind==='character'&&
  (!i.className||i.className===hero.className)&&
  (!i.candidate?.preset?.className||i.candidate.preset.className===hero.className))
 const byFile=matches.filter(i=>hero.file&&i.files?.some(f=>fileKey(f)===fileKey(hero.file)))
 const candidates=byFile.length?byFile:matches.filter(i=>hero.className&&(i.candidate?.preset?.className||i.className)===hero.className)
 if(candidates.length!==1)return null
 const item=candidates[0],doc=docOf(item)
 const mechanisms=[]
 for(const id of new Set(item.mechanisms||[])){
  const m=items.find(i=>i.id===id&&i.kind==='mechanism')
  if(!m)continue
  mechanisms.push({id,name:m.name,label:m.status==='人工实现'?'手写':m.status||'待确认'})
 }
 return {id:item.id,docId:doc.id,title:doc.title||doc.sourcePath||'未命名',excerpt:item.excerpt,mechanisms}
}

export function characterFiles(hero,items=[]){
 const paths=new Set()
 if(hero.file)paths.add(fileKey(hero.file))
 for(const [kind,id] of [['pool',hero.cardPool],['relicPool',hero.relicPool],['potionPool',hero.potionPool]]){
  if(!id)continue
  const found=new Set(items.filter(i=>i.kind===kind&&i.className===id&&i.file).map(i=>fileKey(i.file)))
  if(found.size===1)paths.add([...found][0])
 }
 return [...paths]
}
