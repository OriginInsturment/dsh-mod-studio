import {randomUUID} from 'node:crypto'
const chunk=384*1024
const ceiling=12*1024*1024
// Keep uploads in this host only. Until confirmation the project tree is untouched.
export function createMediaTransfers(){
 const transfers=new Map()
 const remove=id=>{clearTimeout(transfers.get(id)?.timer);transfers.delete(id)}
 function touch(id,t){
  clearTimeout(t.timer)
  t.timer=setTimeout(()=>remove(id),10*60*1000)
  t.timer.unref?.()
 }
 const find=(ctx,id)=>{
  const t=transfers.get(id)
  if(!t||t.root!==ctx.root||t.modId!==ctx.modId)throw Error('文件传输已过期或工程已切换，请重新选择文件。')
  return t
 }
 return function transfer(ctx){
  const {root,modId,args}=ctx
  const {offset,content,size,token,action}=args
  if(action==='b2-resource-transfer'){
   if(!Number.isSafeInteger(size)||size<1||size>ceiling||typeof content!=='string'||!content||content.length>chunk/3*4)
    throw Error('素材大小或分段无效。')
   const id=token??randomUUID()
   const t=token==null?{root,modId,size,parts:[],received:0}:find(ctx,id)
   if(t.size!==size||offset!==t.received||offset>=size)throw Error('传输顺序已变化，请重新选择文件。')
   const bytes=Buffer.from(content,'base64')
   if(bytes.length!==Math.min(size-offset,chunk)||bytes.toString('base64')!==content)throw Error('传输数据不完整，请重新选择文件。')
   if(token==null&&(transfers.size>=48||[...transfers.values()].reduce((n,r)=>n+r.size,size)>ceiling*2))
    throw Error('临时预览已满，请先取消其他导入或稍后重试。')
   t.received+=bytes.length;t.parts.push(content)
   transfers.set(id,t);touch(id,t)
   return {token:id,next:t.received}
  }
  if(action==='b2-resource-discard'){
   if(transfers.has(token)){find(ctx,token);remove(token)}
   return {discarded:true}
  }
  if(!['b2-resource-preview','b2-resource-import'].includes(action)||!Array.isArray(args.files))return
  let total=0
  if(args.files.length>16)throw Error('每批最多选择 16 个文件。')
  args.files=args.files.map(item=>{
    if(!item?.token)return item
    const t=find(ctx,item.token)
    if(item.content!==undefined||t.received!==t.size||(total+=t.size)>ceiling)throw Error('传输未完成或素材批次超限，请重新选择。')
    touch(item.token,t)
    return {...item,content:t.parts.join('')}
  })
 }
}
