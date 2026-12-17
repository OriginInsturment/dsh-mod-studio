import {randomUUID} from 'node:crypto'
import {mkdirSync,writeFileSync,renameSync} from 'node:fs'
import {readFile,readdir,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {endpoint,home,post} from './client.mjs'
import {dshStatus,runDsh,DshSelectionError} from './dsh.mjs'
import {loadDshSkill} from './core.mjs'
import {createNative} from './native.mjs'

const keep=7*86400000
const receiptName=/^(\d{13})-([0-9a-f-]{36})\.(json|tmp)$/
const receiptDir=root=>join(root,'dsh-receipts')
function allowsModel(state,model,studio){
  const explicit=studio?.explicitModel===true,effort=studio?.effort||studio?.defaultEffort
  if(!explicit&&model&&model!==state.models[0])return false
  if(!explicit&&!effort)return true
  const option=state.modelOptions?.find(row=>row.id===model)
  const defaultEffort=model===state.models[0]?state.defaultEffort:option?.defaultEffort
  if(studio?.defaultEffort&&defaultEffort!==studio.defaultEffort)return false
  return !!(option&&state.models.includes(model)&&(!effort||option.efforts.includes(effort)))
}

function modelStatus(info){
  const models=[...new Set(info.models.filter(id=>typeof id==='string'&&id))]
  const options=Array.isArray(info.modelOptions)?info.modelOptions:[]
  const modelOptions=options.filter(row=>models.includes(row?.id)&&Array.isArray(row.efforts))
    .map(({id,label,efforts,defaultEffort})=>({id,label:typeof label==='string'?label:id,
      efforts:efforts.filter(e=>typeof e==='string'&&e),
      ...(typeof defaultEffort==='string'&&efforts.includes(defaultEffort)?{defaultEffort}:{})}))
  const result={models,modelOptions}
  if(modelOptions.find(row=>row.id===models[0])?.efforts.includes(info.defaultEffort))
    result.defaultEffort=info.defaultEffort
  return result
}
function saveReceipt(root,receipt){
  const directory=receiptDir(root)
  mkdirSync(directory,{recursive:true,mode:0o700})
  const path=join(directory,receipt.createdAt+'-'+randomUUID())
  writeFileSync(path+'.tmp',JSON.stringify(receipt),{mode:0o600,flag:'wx',flush:true})
  renameSync(path+'.tmp',path+'.json')
}
export async function receipts(root,now=Date.now()){
  const dir=receiptDir(root)
  const files=await readdir(dir,{withFileTypes:true}).catch(error=>{
    if(error.code==='ENOENT')return []
    throw error
  })
  const ready=[]
  for(const file of files){
    const match=file.isFile()&&receiptName.exec(file.name)
    if(!match)continue
    const path=join(dir,file.name)
    if(Number(match[1])+keep<=now)await unlink(path).catch(()=>{})
    else if(match[3]==='json')ready.push(path)
  }
  return ready
}

// Delivery IDs stay bound to one daemon. Only finished Studio receipts survive
// a disconnect, with their original project, approval digest and execution ID.
export function connectWorker(ctx,{root=home(),interval=1000,overrides={}}={}){
  const worker=randomUUID(),shutdown=new AbortController(),active=new Map()
  const native=createNative(ctx)
  const inspect=overrides.inspect??(async()=>({...await dshStatus(ctx,{cached:true}),engines:native.available()}))
  const run=overrides.run??(options=>runDsh(ctx,options))
  let current,nextSweep=0,cursor=0
  function reset(){
    for(const stop of active.values())stop.abort()
    active.clear()
    current=undefined
  }
  function send(address,action,data){
    return post(address,{worker,action,...data},AbortSignal.timeout(4000))
  }
  async function perform(address,{id,model,skill,prompt,display,cwd,studio},group){
    const stop=new AbortController()
    active.set(id,stop)
    const {signal}=stop
    let receipt,session,usage
    try{
      const state=await inspect()
      signal.throwIfAborted()
      if(!allowsModel(state,model,studio))throw new DshSelectionError()
      const options=studio?{effort:studio.effort||studio.defaultEffort,explicitModel:studio.explicitModel===true,
        onUsage:value=>{usage=value}}:{}
      const onSession=value=>{session=value;return send(address,'session',{id,session})}
      let text
      if(studio?.engine&&studio.engine!=='direct'){
        if(!group||display!=='background'||skill||!state.engines?.includes(studio.engine))throw Error('执行方式已变化')
        const outcome=await group({model,engine:studio.engine,signal,prompt,...options})
        if(!outcome)throw Error('原生子任务未确认完成')
        session=outcome.session
        text=outcome.text
      }else text=skill
        ? await loadDshSkill(typeof ctx.get==='function'?ctx.get('skills'):ctx.skills,{signal},skill,row=>row.name!=='bridge-to-codex')
        : await run({prompt,mode:'text',display,cwd,signal,onSession,expectedModel:studio?model:undefined,...options})
      receipt={text,usage}
      if(studio&&!signal.aborted&&typeof text==='string'&&text.trim()&&Buffer.byteLength(text)<=900000){
        try{saveReceipt(root,{...studio,session,...receipt,createdAt:Date.now()})}
        catch{console.error('[AI Bridge] 回执暂存失败，断开后请核对执行结果。')}
      }
    }catch(error){
      // Provider errors may contain user text. Do not relay the raw exception.
      receipt={failed:true,selectionChanged:error instanceof DshSelectionError}
    }
    try{
      if(!signal.aborted&&!shutdown.signal.aborted)await send(address,'finish',{id,...receipt})
    }catch{
      // A missing delivery is detected on the next heartbeat. Never re-run.
    }finally{active.delete(id)}
  }
  async function recover(address){
    // One receipt per heartbeat keeps normal polling and cancellation responsive.
    const files=await receipts(root)
    if(!files.length||shutdown.signal.aborted)return
    // A corrupted or unrecognised record must not block unrelated receipts.
    const path=files[cursor++%files.length]
    const receipt=JSON.parse(await readFile(path,'utf8'))
    const result=await send(address,'receipt',{receipt})
    if(result.done)await unlink(path)
  }
  async function loop(){
    while(!shutdown.signal.aborted){
      if(Date.now()>=nextSweep){
        nextSweep=Date.now()+3600000
        await receipts(root).catch(()=>{})
      }
      try{
        const address=await endpoint(root,'worker')
        if(current?.key!==address.key)reset()
        current=address
        const state=await inspect()
        if(shutdown.signal.aborted)break
        const {jobs,cancel}=await send(address,'poll',{state,active:[...active.keys()]})
        if(shutdown.signal.aborted)break
        for(const id of cancel)active.get(id)?.abort()
        const groups=new Map()
        for(const job of jobs){
          const s=job.studio
          if(!s?.engine||s.engine==='direct'){void perform(address,job);continue}
          const key=s.engine==='workflow'&&s.batchId
            ?JSON.stringify([s.project,s.batchId,s.digest,job.model,s.effort,s.defaultEffort,s.explicitModel]):job.id
          if(!groups.has(key))groups.set(key,[])
          groups.get(key).push(job)
        }
        for(const group of groups.values()){
          const pending=group.map(()=>Promise.withResolvers())
          const result=Promise.all(pending.map(p=>p.promise)).then(input=>native.run(input))
          result.catch(()=>{})
          group.forEach((job,i)=>{
            void perform(address,job,input=>{
              pending[i].resolve(input)
              return result.then(rows=>rows[i])
            }).finally(()=>pending[i].reject(Error('未通过执行前检查')))
          })
        }
        await recover(address).catch(()=>{})
      }catch{reset()}
      await sleep(interval,null,{signal:shutdown.signal,ref:false}).catch(()=>{})
    }
  }
  const running=loop()
  return {async close(){
    shutdown.abort()
    await running
    const address=current
    reset()
    native.close()
    if(address)await send(address,'disconnect',{}).catch(()=>{})
  }}
}

// The daemon owns unclaimed requests. After a poll hands out a request it
// remains attached to that worker until a receipt, cancellation or disconnect.
export function workerHub({ttl=7000,acceptReceipt}={}){
  const pending=new Map(),inflight=new Map()
  const offline={online:false,available:false,background:false,models:[],modelOptions:[]}
  let owner,state=offline,timer,closed=false
  const lost=()=>Error('DSH 连接已断开或回执缺失，请核实原任务，未重新发送。')
  function disconnect(){
    clearTimeout(timer)
    owner=undefined
    state=offline
    for(const item of inflight.values())item.reject(lost())
  }
  function enqueue(data,signal,onSession,onAdmission,onUsage){
    signal.throwIfAborted()
    if(closed)throw Error('桥接已关闭')
    const id=randomUUID()
    return new Promise((resolve,reject)=>{
      function finish(cb,value){
        pending.delete(id)
        inflight.delete(id)
        signal.removeEventListener('abort',abort)
        cb(value)
      }
      const abort=()=>finish(reject,signal.reason)
      signal.addEventListener('abort',abort,{once:true})
      pending.set(id,{job:{id,...data},onSession,onAdmission,onUsage,resolve:value=>finish(resolve,value),reject:error=>finish(reject,error)})
    })
  }
  function poll({worker,state:info,active}){
    if(typeof worker!=='string'||!worker||!Array.isArray(active)||!Array.isArray(info?.models))
      throw Error('无效执行端')
    if(owner&&owner!==worker)throw Error('已有 DSH 执行端在线')
    owner=worker
    clearTimeout(timer)
    timer=setTimeout(disconnect,ttl).unref()
    state={online:true,available:info.available===true,background:info.background===true,
      engines:['subagent','workflow'].filter(e=>Array.isArray(info.engines)&&info.engines.includes(e)),
      ...modelStatus(info)}
    const cancel=active.filter(id=>!inflight.has(id))
    for(const [id,item] of inflight)if(!active.includes(id))item.reject(lost())
    const jobs=[]
    for(const [id,item] of pending){
      if(jobs.length+active.length>=2)break
      const {job}=item
      if(job.studio?.engine&&job.studio.engine!=='direct'&&!state.engines.includes(job.studio.engine)){
        item.reject(Error('DSH 原生能力已变化，请重新核对。'))
      }else if(!allowsModel(state,job.model,job.studio)){
        item.reject(new DshSelectionError())
      }else if(!job.skill&&!(job.display==='visible'?state.available:state.background)){
        item.reject(Error('DSH 不支持所选执行方式，未发送。'))
      }else{
        try{item.onAdmission?.()}catch(error){item.reject(error);continue}
        pending.delete(id)
        inflight.set(id,item)
        jobs.push({...job,model:job.model??state.models[0]})
      }
    }
    return {jobs,cancel}
  }
  async function rpc(message){
    if(closed)throw Error('桥接已关闭')
    const {action,worker,id,session,text,failed}=message
    if(action==='poll')return poll(message)
    if(!owner||owner!==worker)throw Error('执行端已离线')
    if(action==='disconnect'){disconnect();return {ok:true}}
    if(action==='receipt'&&acceptReceipt){
      const {receipt}=message
      if(!Number.isSafeInteger(receipt?.createdAt)||receipt.createdAt+keep<=Date.now())return {done:true}
      if([...inflight.values()].some(item=>item.job.studio?.executionId===receipt.executionId))
        return {done:false}
      return {done:(await acceptReceipt(receipt))!==null}
    }
    const item=inflight.get(id)
    if(!item)throw Error('任务已结束或不属于该执行端')
    if(action==='session'&&typeof session==='string'&&session.length<=256&&session){
      await item.onSession?.(session)
    }else if(action==='finish'){
      if(failed&&message.selectionChanged===true)item.reject(new DshSelectionError())
      else if(failed||typeof text!=='string'||!text.trim())item.reject(Error('DSH 未确认完成，请核实原任务。'))
      else{
        if(message.usage&&item.job.studio)item.onUsage?.(message.usage)
        item.resolve(text)
      }
    }else throw Error('无效回执')
    return {ok:true}
  }
  return {rpc,inspect:()=>state,
    run:({prompt,display,cwd,signal,onSession,model,onAdmission,onUsage,studio})=>
      enqueue({prompt,display,cwd,model,studio},signal,onSession,onAdmission,onUsage),
    skill:(skill,signal)=>enqueue({skill},signal),
    close(){
      closed=true
      disconnect()
      for(const item of pending.values())item.reject(Error('服务已停止，未发送。'))
    }}
}
