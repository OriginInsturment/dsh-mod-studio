import {fieldProblem,isNumberField,schemaIssue} from './shell/mechanism-values.mjs'
import {layoutDefaults,validateLayout} from './project-layout.mjs'

const label=v=>{
 if(typeof v!=='string'||!v.trim()||v.length>140||/[\\/:<>\x00-\x1f]/.test(v))throw Error('请核对结构名称，不能包含路径或控制字符。')
 return v.trim()
}
function names(rows){
 if(!Array.isArray(rows)||rows.length>500||new Set(rows.map(x=>x.id)).size!==rows.length||rows.some(x=>typeof x.id!=='string'||!x.id))throw Error('结构项过多或 ID 无效。')
}
function projectFields(fields,id){
 names(fields)
 const ids=new Map(fields.map((f,i)=>[f.id,id(i)]))
 const list=fields.map(f=>{
  const out={id:ids.get(f.id),name:label(f.name),kind:f.kind,required:!!f.required,unique:!!f.unique}
  if(f.conditionId){
   if(!ids.has(f.conditionId))throw Error('显示条件缺少依赖字段。')
   const parent=fields.find(x=>x.id===f.conditionId)
   if(!isNumberField(parent)&&!['是非','枚举'].includes(parent.kind))throw Error('请先解除依赖具体对象或文本的显示条件。')
   out.conditionId=ids.get(f.conditionId);out.conditionValue=label(String(f.conditionValue??''))
  }
  if(isNumberField(f)){
   for(const k of ['min','max','step','precision','defaultValue'])if(f[k]!=null&&f[k]!=='')out[k]=String(f[k])
   out.integer=!!f.integer
   if(f.unit)out.unit=label(f.unit)
   if(f.scale==='1'||f.scale==='100')out.scale=f.scale
  }
  if(f.kind==='是非'&&[true,false,'是','否'].includes(f.defaultValue))out.defaultValue=f.defaultValue
  if(['枚举','多选枚举'].includes(f.kind)){
   out.options=label(f.options.split(/[，,\n]/).map(x=>label(x)).join(','))
   if(f.labels)out.labels=f.labels.map(l=>({key:label(l.key),name:label(l.name)}))
  }
  const issue=fieldProblem(out)
  if(issue)throw Error(out.name+' · '+issue)
  return out
 })
 const issue=schemaIssue({fields:list})
 if(issue||new Set(list.map(f=>f.name)).size!==list.length)throw Error(issue||'字段重名。')
 return list
}
function projectGroups(groups,id,resolveNs){
 names(groups)
 const ids=new Map(groups.map((g,i)=>[g.id,id(i)]))
 const byId=new Map(groups.map(g=>[g.id,g]))
 return groups.map(g=>{
  const path=new Set()
  for(let n=g;n;n=byId.get(n.parentId)){
   if(path.has(n.id)||n.parentId&&!byId.has(n.parentId))throw Error('分类循环或父级缺失。')
   path.add(n.id)
  }
  const out={id:ids.get(g.id),name:label(g.name),parentId:ids.get(g.parentId)||null}
  if(g.directory){
   const data=layoutDefaults()
   data.modules.mechanisms.dir=g.directory
   validateLayout(data)
   out.directory=g.directory
  }
  if(g.namespace)out.namespace=resolveNs(g.namespace)
  return out
 })
}
export function structureTemplate(lib,prefix,scope){
 const types=scope.types?lib.types.filter(x=>!x.disabled):[]
 names(types)
 return {version:1,groups:projectGroups(scope.groups?lib.groups:[],i=>'g'+i,ns=>{
  if(ns!==prefix&&!ns.startsWith(prefix+'.')||!/^[\w.]+$/.test(ns))throw Error('请核对分类的根命名空间。')
  return '{RootNamespace}'+ns.slice(prefix.length)
 }),types:types.map((t,i)=>({id:'t'+i,name:label(t.name),fields:projectFields(t.fields,j=>'f'+j)}))}
}
export function mergeStructure(lib,template,prefix){
 if(template?.version!==1)throw Error('只能导入版本 1 的附加结构。')
 const next=structuredClone(lib),uuid=()=>crypto.randomUUID()
 const groups=projectGroups(template.groups,uuid,ns=>{
  if(!/^\{RootNamespace\}(\.[a-z_]\w*)*$/i.test(ns))throw Error('分类命名空间必须使用根变量。')
  const expanded=ns.replace('{RootNamespace}',()=>prefix)
  if(!/^[a-z_]\w*(\.[a-z_]\w*)*$/i.test(expanded)||expanded.length>150)throw Error('分类命名空间无效。')
  return expanded
 })
 names(template.types)
 for(const g of groups){
  if(next.groups.some(x=>(x.parentId||null)===g.parentId&&x.name.trim()===g.name))throw Error('同级机制已存在，请先改名或移除对应结构 · '+g.name)
  next.groups.push(g)
 }
 for(const t of template.types){
  const name=label(t.name)
  if(next.types.some(x=>x.name.trim()===name))throw Error('对象类型已存在，请先改名或移除对应结构 · '+name)
  next.types.push({id:uuid(),name,fields:projectFields(t.fields,uuid)})
 }
 return next
}

export function inspectStructure(files,library){
 const types=new Map(),hashes=new Map(),rows=[],linked=new Set(),paths=new Set(files.map(f=>f.path))
 for(const item of library.items)for(const r of item.rules)for(const b of [r,...r.extraBindings||[]]){
  if(!b.file)continue
  linked.add(b.file)
  if(!paths.has(b.file)||r.invalidBinding)rows.push(['失效关联',item.name+' / '+r.name,b.file])
 }
 const add=(map,k,file)=>{if(k)map.set(k,[...map.get(k)||[],file])}
 for(const f of files){
  if(!f.path.endsWith('.cs'))continue
  if(!linked.has(f.path))rows.push(['未绑定细则',f.path,'无需绑定的文件可保留原样'])
  add(hashes,f.fingerprint,f.path)
  for(const d of f.declarations||[])add(types,[d.namespace,d.className].filter(Boolean).join('.'),f.path)
 }
 for(const [name,values] of types)if(values.length>1)rows.push(['多处声明',name+' · 请核对分部类及重载',values.join('、')])
 for(const [,values] of hashes)if(values.length>1)rows.push(['相同内容',values.length+' 份 · 请先核对用途',values.join('、')])
 return rows
}
