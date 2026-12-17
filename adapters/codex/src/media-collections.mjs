import {randomUUID} from 'node:crypto'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {readableProjectPart} from '../../../design.js'
import {readRecord,writeRecord} from './project-data.mjs'
import {revision,stale} from './review-store.mjs'
import {validFile,keyFor} from './shell/import-model.mjs'

const nameOK=s=>typeof s==='string'&&!!s&&s===s.trim()&&s.length<=60&&!/[\x00-\x1f\x7f\\/:*?"<>|]/.test(s)
const partOK=s=>nameOK(s)&&validFile(s)&&readableProjectPart(s)&&!s.includes('.')
const bases=new Set(['images','audio','scenes','resources','animations','shaders'])
export function folderOK(modId,path){
 if(typeof path!=='string'||path.length>240||!validFile(modId)||!readableProjectPart(modId))return false
 const [mod,base,...parts]=path.split('/')
 return mod===modId&&bases.has(base)&&parts.length<=10&&parts.join('/').length<=140&&parts.every(partOK)
}
export async function readCollections(root,modId){
 const state=await readRecord(root,'design','media-collections',{version:1,modId,groups:[]})
 if(state?.version!==1||state.modId!==modId||!Array.isArray(state.groups)||state.groups.length>256||
   state.groups.some(g=>!nameOK(g?.name)||typeof g.id!=='string'||!Array.isArray(g.paths)||
    g.paths.some(p=>typeof p!=='string'||!p.split('/').every(readableProjectPart)))||
   new Set(state.groups.map(g=>g.id)).size!==state.groups.length)
    throw Error('素材分组记录格式异常，未覆盖。请检查 .modstudio/design/media-collections.json。')
 return state
}
export async function organize({root,modId,guard,args,reads},state){
 const {op,id,name,paths,parent}=args
 if(args.confirm!==true||state.pending||state.blocked)stale('请先完成或恢复正在进行的资源操作。')
 if(op==='folder'){
   if(!folderOK(modId,parent)||!partOK(name)||!folderOK(modId,parent+'/'+name))throw Error('请在 Mod 素材目录下新建单层子目录，名称限 60 字，子路径限 140 字，不含点号、路径或保留字。')
   const folder=parent+'/'+name
   if(state.dirs.some(d=>keyFor(d)===keyFor(folder)))throw Error('已存在同名目录。')
   const parts=folder.split('/')
   for(let n=0;n<parts.length;n++){
     const rel=parts.slice(0,n+1).join('/')
     await guard()
     const dest=n?await reads.resolve(parts.slice(0,n).join('/'),true):root
     const alias=state.dirs.find(d=>keyFor(d)===keyFor(rel)&&d!==rel)
     if(alias)throw Error('目录大小写或写法与已有路径冲突 · '+alias)
     try{await mkdir(join(dest,parts[n]))}
     catch(e){if(e.code!=='EEXIST'||n===parts.length-1)throw Error('无法创建目录，请检查同名文件和权限 · '+rel)}
     await reads.resolve(rel,true)
   }
   return {folder}
 }
 if(state.collectionsError)throw Error(state.collectionsError)
 const current=state.collections,groups=current.groups.slice()
 const index=groups.findIndex(g=>g.id===id),group=groups[index]
 if(op!=='create'&&!group)stale('分组已变化，请重新扫描。')
 if(['create','rename'].includes(op)){
   if(!nameOK(name)||groups.some(g=>keyFor(g.name)===keyFor(name)&&(op==='create'||g.id!==id)))throw Error('请输入唯一的分组名称，限 60 字。')
   if(op==='create'){
     if(groups.length>=256)throw Error('当前工程已经有 256 个素材分组。')
     groups.push({id:randomUUID(),name,paths:[]})
   }else groups[index]={...group,name}
 }else if(op==='delete')groups.splice(index,1)
 else if(op==='add'||op==='remove'){
   if(!Array.isArray(paths)||!paths.length||paths.length>500||paths.some(p=>typeof p!=='string'||
     (op==='add'?!state.paths.get(p)?.digest:!group.paths.includes(p))))stale('一次可整理 1–500 项，请重新核对素材。')
   const chosen=new Set(paths)
   groups[index]={...group,paths:op==='add'?[...new Set([...group.paths,...paths])]:group.paths.filter(p=>!chosen.has(p))}
 }else throw Error('未知的分组操作。')
 const next={...current,groups}
 if(Buffer.byteLength(JSON.stringify(next))>2*1024*1024)throw Error('分组数据过大，请减少成员。')
 await guard()
 if(revision(root,await readCollections(root,modId))!==revision(root,current))stale()
 await writeRecord(root,'design','media-collections',next)
 return {groupId:op==='create'?groups.at(-1).id:op==='delete'?'':id}
}
