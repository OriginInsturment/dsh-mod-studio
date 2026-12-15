export const roles=Object.freeze(['mechanics','cards','other'])
export function recognitionStages(mode,parallel){
  if(parallel==='category'){
    if(mode==='quick')return [...roles]
    if(mode==='deep')return ['understand',...roles,'audit']
  }
  switch(mode){
    case 'quick':return ['extract']
    case 'deep':return ['understand','extract','audit']
    case 'team':return [...roles,'audit']
    default:throw Error('未知的识别模式，请重新选择。')
  }
}
export const partitioned=parallel=>parallel==='category'||parallel==='document'
export function workload({mode,parallel,transport},count){
  const category=parallel==='category',desktop=transport==='chat'
  const size=desktop&&!partitioned(parallel)?Math.min(count,1):count
  const stages=recognitionStages(mode,parallel)
  return {requestCount:size*stages.length,concurrency:count?(category?3:parallel==='document'?Math.min(count,2):1):0,
    ...(desktop?{chatCount:size*(category?stages.length:1)}:{})}
}

export function recognitionEstimate({options,sendIds,reuseIds}){
  if(!options?.mode||!sendIds.length)return ''
  const cli=options.transport==='cli',multi=sendIds.length>1,quick=options.mode==='quick'
  const result=[]
  if(options.parallel){
    const {requestCount,concurrency,chatCount}=workload(options,sendIds.length)
    const split=partitioned(options.parallel)
    result.push(options.parallel==='category'?'按类别并行':options.parallel==='document'?'按文档并行':'关闭并行')
    if(options.parallel==='document'&&!multi)result.push('扣除缓存仅剩 1 篇，按文档执行')
    result.push(cli?'预计 '+requestCount+' 次模型请求':chatCount+' 个任务聊天，'+requestCount+' 个阶段','并发上限 '+concurrency)
    if(options.parallel==='category')result.push('逐篇发送全文给机制与状态、卡牌与遗物、事件与其他三组')
    if(quick)result.push('快速模式不做独立终审')
    else if(options.parallel==='category')result.push('先通读，共享本篇索引，收齐三组后统一复核')
    if(multi)result.push(cli||split?'跨稿引用仅在本地核对':'多篇在同一聊天处理')
    if(reuseIds.length)result.push('缓存稿件不发送')
    return result.join(' · ')
  }
  if(cli){
    const count=sendIds.length*(quick?1:options.mode==='deep'?3:4)
    result.push('预计 '+count+' 次模型请求')
  }
  if(quick)result.push('快速模式不做独立终审')
  if(multi)result.push(cli||quick?'跨稿引用仅在本地核对':'本次发送的稿件将共同终审')
  if(reuseIds.length)result.push('缓存稿件不发送')
  return result.join(' · ')
}

export async function scheduledDocuments(entries,parallel,signal,processEntry){
  // A worker owns one document and all its stages. Wait for the other worker
  // to finish its checkpoints before exposing an error or releasing the lease.
  const errors=[]
  let cursor=0
  const worker=async()=>{
    while(cursor<entries.length){
      signal.throwIfAborted()
      const i=cursor++
      try{await processEntry(entries[i])}
      catch(error){
        if(parallel!=='document'||signal.aborted)throw error
        errors[i]=error
        if(['modelNotFound','unsupportedEffort'].includes(error?.reason))break
      }
    }
  }
  if(parallel!=='document')return worker()
  const result=await Promise.allSettled([worker(),worker()])
  signal.throwIfAborted()
  const failure=result.find(item=>item.status==='rejected')
  if(failure)throw failure.reason
  if(errors.length)throw errors.find(Boolean)
}

