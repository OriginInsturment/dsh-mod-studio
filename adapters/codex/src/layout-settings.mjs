import {rename,unlink,writeFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import path from 'node:path'
import {optionalText,ownership} from './entry-transaction.mjs'
import {layoutDefaults,validateLayout,layoutKinds} from './project-layout.mjs'
import {revision,stale,withWorkspaceLock} from './review-store.mjs'
import {recordFile} from './project-data.mjs'

export async function layoutSettings(root,modId,args,guard){
 const read=async()=>{
   const raw=await optionalText(root,'.modstudio/layout.json')
   const layout=raw==null?null:validateLayout(JSON.parse(raw.replace(/^\uFEFF/,'')))
   return {layout,revision:revision(root,[modId,raw,(await ownership(root)).files])}
 }
 await guard()
 if(args.action==='layout-read')return read()
 return withWorkspaceLock(root,async()=>{
   await guard()
   const prev=await read()
   if(prev.revision!==args.revision)stale('工程结构已修改，请重新打开。')
   const layout=validateLayout(args.layout)
   if(!layout)throw Error('缺少模板')
   const existing=prev.layout||layoutDefaults()
   const paths=Object.keys((await ownership(root)).files)
   for(const [key,old] of Object.entries(existing.modules)){
     const next=layout.modules[key]
     if(!paths.some(p=>p.toLowerCase().startsWith(old.dir.toLowerCase()+'/')))continue
     if(old.dir!==next.dir||old.ns!==next.ns||next.mode==='off'||(key==='cards'&&(existing.type==='classified')!==(layout.type==='classified')))
       throw Error(layoutKinds[key]+'已有生成记录，请保留现有映射，避免生成重复文件。')
   }
   const file=path.join(root,'.modstudio','layout.json')
   await recordFile(root,'design','workspace')
   const temp=file+'.'+randomUUID()+'.tmp'
   await writeFile(temp,JSON.stringify(layout,null,2)+'\n',{flag:'wx'})
   try{
     await guard()
     if((await read()).revision!==prev.revision)stale()
     await rename(temp,file)
   } finally {await unlink(temp).catch(()=>{})}
   return read()
 })
}
