import {resolvedValue,inherits} from './shell/mechanism-values.mjs'
import {hash} from './review-store.mjs'
import {currentDesign} from './shell/design-model.mjs'

// Source versions belong to the mechanism record and commit under its lock.
// Capture approved design rows and their actual object bindings, never AI drafts.
export function sourceVersions(workspace,library){
 const {docs,items}=currentDesign(workspace)
 const groups=new Map(library.groups.map(g=>[g.id,g.name]))
 return docs.map(doc=>{
  const related=library.items.filter(x=>x.sources.some(s=>s.docId===doc.id&&!s.stale))
  const objects=related.map(x=>{
   const type=library.types.find(t=>t.id===x.kind)
   return {id:x.id,name:x.name,kind:x.kind,text:x.text,
    fields:[...new Set([...Object.keys(x.values||{}),...(type?.fields||[]).map(f=>f.id)])].map(id=>{
     const f=type?.fields.find(f=>f.id===id)
     return {id,name:f?.name||id,value:f?resolvedValue(f,x):x.values[id],inherited:f&&inherits(f,x),
       mapping:x.mappingOverrides?.[id]||f?.mapping,outputName:f?.outputName}
    }),
    primary:x.primaryGroupId||null,shared:[...x.sharedGroupIds||[]].sort(),
    groups:x.groupIds.map(id=>[id,groups.get(id)]),
    rules:x.rules.map(r=>({id:r.id,name:r.name,text:r.text,scope:r.scope,test:r.test,cases:r.cases,
      bindings:[r,...r.extraBindings||[]].filter(b=>b.file).map(b=>[b.file,b.method])})),
    sources:x.sources.filter(s=>s.docId===doc.id&&!s.stale).map(s=>s.designId).sort()}
  })
  const rows=items.filter(i=>i.docId===doc.id).map(i=>({id:i.id,kind:i.kind,name:i.name,text:i.excerpt,line:i.line,
   fields:i.candidate?.preset,rules:i.rules,mechanisms:i.mechanisms,files:i.files}))
  const ids=new Set(objects.map(o=>o.id))
  const snapshot={docId:doc.id,title:doc.title||'设计文档',revision:hash(doc.content),complete:doc.recognitionComplete===true&&!doc.partial,
   rows,objects,edges:library.edges.filter(e=>ids.has(e.from)||ids.has(e.to))}
  return {...snapshot,id:hash(snapshot)}
 })
}

export function retainSourceVersions(previous=[],current,at=new Date().toISOString()){
 const latest=new Map()
 for(const v of previous)if(!latest.has(v.docId))latest.set(v.docId,v)
 const changes=current.filter(v=>v.id!==latest.get(v.docId)?.id)
 const seen=new Set(),versions=[]
 let bytes=0,omitted=0
 for(const v of [...changes.map(v=>({...v,at})),...previous]){
  if(seen.has(v.id))continue
  seen.add(v.id)
  const size=Buffer.byteLength(JSON.stringify(v))
  if(versions.length>=50||size+bytes>2*1024*1024){omitted++;continue}
  bytes+=size
  versions.push(v)
 }
 return {versions,omitted}
}
