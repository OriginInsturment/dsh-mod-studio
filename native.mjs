import {randomUUID} from 'node:crypto'
import {mkdtemp,rmdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {runDsh,dshSelection} from './dsh.mjs'

// Use DSH's managed external-provider seam, not spawn/fork. The only
// permission a child receives is a one-use reference to a confirmed job.
// No project path, transcript, model output or user script enters the program.
const program='return await parallel(args.map(key => () => agent(key, {label:"Studio"})))'
const service=(ctx,key)=>typeof ctx.get==='function'?ctx.get(key):ctx[key]
const unavailable=()=>{throw Error('DSH 原生协作能力或模型已变化，未改用其他执行方式。')}
const providerName='ai-bridge-studio'
const capabilities={agentOptions:false,agentPreset:false,outputSchema:false,depthLimit:false}
export function createNative(ctx){
  const active=new Map(),lifetime=new AbortController()
  let registered,unregister
  const provider={name:providerName,capabilities,inheritsParentContext:false,
    async start({parent,prompt,signal}){
      const tickets=active.get(parent)
      const [part]=prompt||[]
      const entry=tickets?.get(part?.text)
      if(!entry||prompt.length!==1||part.type!=='text'||entry.used)unavailable()
      entry.used=true
      const stop=new AbortController()
      const combined=AbortSignal.any([stop.signal,signal,entry.signal,lifetime.signal])
      const id=randomUUID()
      const result=Promise.resolve().then(async()=>{
        combined.throwIfAborted()
        const text=await runDsh(ctx,{prompt:entry.prompt,signal:combined,mode:'text',
          display:'background',expectedModel:entry.model,effort:entry.effort,explicitModel:entry.explicitModel,
          onUsage:entry.onUsage})
        combined.throwIfAborted()
        entry.text=text
        return {stopReason:'completed',output:[{type:'text',text}]}
      }).catch(()=>({stopReason:combined.aborted?'aborted':'error',output:[]}))
      return {id,result,async dispose(){stop.abort();await result}}
    }}
  function available(){
    if(lifetime.signal.aborted)return []
    try{
      const sub=service(ctx,'subagents'),agents=service(ctx,'agents')
      if(!sub?.startActivation||!sub.getProvider||!sub.registerProvider||!agents?.get||!agents.create)return []
      // Cordis can provide a new access proxy on each lookup. The registered
      // provider, not the proxy object, identifies the existing binding.
      if(sub.getProvider(providerName)!==provider){
        unregister?.()
        registered=undefined
        unregister=undefined
        if(sub.getProvider(providerName))return []
        unregister=sub.registerProvider(provider)
      }
      if(sub.getProvider(providerName)!==provider)return []
      registered=sub
      return service(ctx,'workflowEngine')?.start?['subagent','workflow']:['subagent']
    }catch{return []}
  }
  async function run(jobs){
    const {engine,model,effort,explicitModel}=jobs[0]||{}
    if(!available().includes(engine)||!jobs.length||jobs.length>(engine==='workflow'?2:1)||
      !model||jobs.some(j=>j.engine!==engine||j.model!==model||j.effort!==effort||
        j.explicitModel!==explicitModel||!j.prompt?.trim()||!j.signal))unavailable()
    const stop=new AbortController()
    const ended=()=>{if(jobs.every(j=>j.signal.aborted))stop.abort()}
    for(const j of jobs)j.signal.addEventListener('abort',ended)
    ended()
    const signal=AbortSignal.any([lifetime.signal,stop.signal])
    const entries=jobs.map(j=>({...j,key:randomUUID()}))
    let handle,run,dir
    let cleanup
    const dispose=()=>cleanup??=Promise.resolve().then(()=>run?.dispose())
    const abort=()=>{void dispose().catch(()=>{})}
    try{
      signal.throwIfAborted()
      const selected=await dshSelection(ctx,{expectedModel:model,effort,explicitModel},signal)
      signal.throwIfAborted()
      dir=await mkdtemp(join(tmpdir(),'studio-parent-'))
      const agents=service(ctx,'agents')
      const sessionId=randomUUID()
      handle=await agents.create({sessionId,meta:{cwd:dir},signal,
        agentOptions:selected,
        setup(scope){
          scope.tools.restrict({allow:[]})
          scope.tools.guard(()=>'协作父代理不执行工具。')
        }})
      const parent=handle.agent
      if(!parent||agents.get(sessionId)!==parent||parent.id!==sessionId||!available().includes(engine))unavailable()
      active.set(parent,new Map(entries.map(e=>[e.key,e])))
      signal.throwIfAborted()
      if(engine==='subagent'){
        run=await registered.startActivation({parent,provider:providerName,delivery:'caller',signal,cwd:dir,
          label:'Studio',prompt:[{type:'text',text:entries[0].key}]})
      }else{
        run=service(ctx,'workflowEngine').start({parent,signal,subagentProvider:providerName,
          maxTotalAgents:entries.length,meta:{name:'Studio',description:'仅处理已批准的协作任务'},
          args:entries.map(e=>e.key),script:program})
      }
      signal.addEventListener('abort',abort,{once:true})
      signal.throwIfAborted()
      const id=engine==='workflow'?run.id:run.childId
      const result=await run.result
      signal.throwIfAborted()
      if(result.stopReason!=='completed'||typeof id!=='string'||!id)unavailable()
      const values=engine==='workflow'?result.value:[result.output?.[0]?.text]
      if(!Array.isArray(values)||values.length!==entries.length||
         engine==='workflow'&&result.agentsStarted!==entries.length)unavailable()
      return entries.map((entry,i)=>!entry.signal.aborted&&entry.text&&values[i]===entry.text
        ?{text:entry.text,session:engine+'-'+id}:null)
    }finally{
      if(handle)active.delete(handle.agent)
      for(const j of jobs)j.signal.removeEventListener('abort',ended)
      signal.removeEventListener('abort',abort)
      try{await dispose()}finally{
        try{await handle?.dispose()}finally{
          if(dir)await rmdir(dir).catch(()=>{})
        }
      }
    }
  }
  return {available,run,close(){
    lifetime.abort()
    active.clear()
    unregister?.()
    unregister=undefined
  }}
}
