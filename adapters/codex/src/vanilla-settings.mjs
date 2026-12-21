import {readRecord,writeRecord} from './project-data.mjs'
import {revision,withWorkspaceLock,stale} from './review-store.mjs'
import {validateVanilla} from './shell/vanilla-prefs.mjs'

export async function vanillaSettings(root,modId,args,guard){
 if(!root||!modId||args.modId!==modId)stale('工程身份已变化。')
 const current=async()=>{
  await guard()
  const value=await readRecord(root,'design','vanilla-settings')
  if(value!==null&&(value.version!==1||value.modId!==modId))stale('设置版本或工程身份不匹配，请核对工程。')
  return {value:value?validateVanilla(value.prefs):null,revision:revision(root,value)}
 }
 if(args.action==='b2-vanilla-read')return current()
 if(args.action!=='b2-vanilla-save'||args.confirm!==true)throw Error('请先确认保存自定义设置。')
 const prefs=validateVanilla(args.value)
 return withWorkspaceLock(root,async()=>{
  const prev=await current()
  if(prev.revision!==args.revision)stale('设置已被其他窗口更改，请重新加载后再核对。')
  await guard()
  await writeRecord(root,'design','vanilla-settings',{version:1,modId,prefs})
  return current()
 })
}
