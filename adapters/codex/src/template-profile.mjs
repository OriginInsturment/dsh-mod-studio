import {layoutDefaults,validateLayout} from './project-layout.mjs'
const variable='{RootNamespace}'
export function portable(layout,prefix){
 const base=validateLayout(layout)
 if(!base)throw Error('请选择有效模板')
 for(const item of Object.values(base.modules)){
  if(!item.ns)continue
  if(item.ns===prefix||item.ns.startsWith(prefix+'.'))item.ns=variable+item.ns.slice(prefix.length)
  else throw Error('导出前请将自定义命名空间调整为本工程根命名空间下的声明。')
 }
 return {version:1,layout:base}
}
export function instantiate(profile,prefix){
 if(profile?.version!==1)throw Error('需要版本 1 的结构模板。')
 const value=structuredClone(profile.layout)
 if(!value?.modules)throw Error('缺少目录清单。')
 for(const item of Object.values(value.modules)){
  if(item.ns&&item.ns!==variable&&!item.ns.startsWith(variable+'.'))throw Error('模板命名空间应使用 '+variable)
  item.ns=item.ns?.replace(variable,()=>prefix)
 }
 return validateLayout(value)
}
export function inferLayout(files,prefix){
 const value=layoutDefaults(),notes=[],matches=new Map()
 for(const f of files||[]){
  if(!f.path.startsWith('Scripts/')||!f.path.endsWith('.cs'))continue
  const dirs=f.path.split('/').slice(0,-1)
  const keyFor=d=>Object.keys(value.modules).find(k=>k.toLowerCase()===d.toLowerCase())
  const kind=keyFor(dirs.findLast(keyFor)||'')
  if(!kind||!value.modules[kind].dir.startsWith('Scripts/'))continue
  const index=dirs.findLastIndex(d=>d.toLowerCase()===kind.toLowerCase())
  if(kind==='cards'&&['Common','Uncommon','Rare','Basic','Special'].includes(dirs[index+1]))value.type='classified'
  const group=matches.get(kind)||{dirs:new Set(),names:new Set(),counts:new Map()}
  group.dirs.add(dirs.slice(0,index+1).join('/'))
  const declarations=new Set((f.declarations||[]).map(d=>d.namespace||''))
  if(!declarations.size)declarations.add('')
  for(const ns of declarations){
   group.names.add(ns)
   group.counts.set(ns,(group.counts.get(ns)||0)+1)
  }
  matches.set(kind,group)
 }
 for(const [key,{dirs,names,counts}] of matches){
  const [dir]=dirs,[ns]=names
  if(dirs.size===1)value.modules[key].dir=dir
  if(names.size===1&&ns&&(ns===prefix||ns.startsWith(prefix+'.'))&&['cards','characters','powers','relics','potions','events','enchantments','mechanisms'].includes(key))value.modules[key].ns=ns
  if(dirs.size!==1||names.size!==1||!ns||(!value.modules[key].ns&&ns!==prefix))notes.push({key,dirs:[...dirs],names:[...names],counts:Object.fromEntries(counts)})
 }
 return {value,notes,found:[...matches.keys()]}
}
