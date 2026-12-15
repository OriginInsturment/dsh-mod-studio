import {createHash} from 'node:crypto'
export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
export function planBatch(project,children,limits={}){
  const maxRequests=limits.maxRequests??children?.length
  const timeoutMs=limits.timeoutMs??900000
  if(!Array.isArray(children)||!children.length||children.length>48||!Number.isInteger(maxRequests)||
    maxRequests<children.length||maxRequests>48||!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>900000)
    throw Error('请核对分工数量与请求预算（最多 48 次）')
  if(Buffer.byteLength(JSON.stringify(children))>1500000)throw Error('材料过大，请分批派发')
  const map=new Map()
  for(const c of children){
    if(!/^[\w-]{8,80}$/.test(c.id)||map.has(c.id)||!Array.isArray(c.dependsOn)||
      typeof c.title!=='string'||!c.title.trim()||!['codex','dsh'].includes(c.to)||
      !['background','visible'].includes(c.display)||c.mode&&c.mode!=='text'||
      c.to==='codex'&&c.display==='visible'||typeof c.request!=='string'||!c.request.trim()||
      c.request.length>100000||typeof c.targetKey!=='string'||!c.targetKey||
      !c.snapshot||typeof c.snapshot!=='object')throw Error('任务内容不完整、重复或展示方式不可用')
    map.set(c.id,c)
  }
  const pending=new Set(),done=new Set()
  function visit(id){
    if(done.has(id))return
    if(!map.has(id)||pending.has(id))throw Error('存在循环或缺失的任务依赖')
    pending.add(id)
    for(const dep of map.get(id).dependsOn)visit(dep)
    pending.delete(id);done.add(id)
  }
  children.forEach(c=>visit(c.id))
  const spec={project,children,maxRequests,timeoutMs}
  return {...spec,digest:digest(spec)}
}
