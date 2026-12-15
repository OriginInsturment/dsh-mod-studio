import {createHash,randomUUID} from 'node:crypto'
import {existsSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import {createBridge} from './core.mjs'
import {cliProfile,checkProfile} from './cli-profile.mjs'
import {validName} from './routes.mjs'

const defaults={enabled:true,allowAgent:false,allowTools:false,allowSkills:true}
const active=t=>['pending','running','cancelling','preview'].includes(t.status)
function allowed(t,s){
  return s.enabled && (t.layer==='tool'||t.mode!=='agent'||s.allowAgent) && (t.layer!=='tool'||s.allowTools)
    && (t.layer!=='skill'||s.allowSkills)
}
function view(t){
  const {owner,hash,locks,revision,scope,preview,request,...info}=t
  return info
}
export function broker(routes, file, store){
  const tasks=new Map(), jobs=new Map(), proposals=new Map(),targets=new Map()
  let settings={...defaults}, closed=false,cleanup
  if(store){
    try{
      const data=store.restore(file,defaults)
      settings=data.settings
      for(const task of data.tasks){
        tasks.set(task.id,task)
        if(task.blocked)for(const key of task.locks)targets.set(key,task.id)
      }
      store.purge(tasks)
      cleanup=setInterval(()=>{
        try{store.purge(tasks)}catch{console.error('[AI Bridge] 清理到期聊天任务失败，请检查本机数据目录。')}
      },60000).unref()
    }catch(error){store.close();throw error}
  }else if(file && existsSync(file)){
    const data=JSON.parse(readFileSync(file,'utf8'))
    settings=data.settings
    for(const task of data.tasks){
      tasks.set(task.id,task)
      if(active(task)||task.status==='applying') task.status=['pending','preview'].includes(task.status)?'cancelled':'unknown'
    }
  }
  function save(task){
    if(closed)return
    if(store)return store.save(settings,task)
    if(!file)return
    const rows=Array.from(tasks.values(),({id,from,to,layer,mode,display,target,project,status,session,applied,createdAt,owner,hash})=>
      ({id,from,to,layer,mode,display,target,project,status,session,applied,createdAt,owner,hash}))
    const temp=file+'.'+randomUUID()
    writeFileSync(temp,JSON.stringify({settings,tasks:rows}),{mode:0o600,flag:'wx'})
    renameSync(temp,file)
  }
  function get(id,owner){
    const t=tasks.get(id)
    if(!t||owner!==t.owner) throw Error('任务不存在或不属于当前调用方')
    return t
  }
  function claim(t,status){
    const locks=(routes.targets?.(t)??[]).map(key=>createHash('sha256').update(key).digest('hex'))
    if(locks.some(key=>targets.has(key)))throw Error('目标与执行中或待核实的任务冲突。')
    const next={...t,status,locks,revision:randomUUID(),waiting:status==='running'&&!!routes.tracksAdmission}
    save(next)
    Object.assign(t,next)
    for(const key of locks)targets.set(key,t.id)
  }
  function release(t){
    for(const key of t.locks??[])if(targets.get(key)===t.id)targets.delete(key)
  }
  function cancel(t){
    if(t.legacy)throw Error('历史记录仅供查看')
    if(t.status==='running'){
      t.status='cancelling'
      jobs.get(t.id)?.cancel()
    }else if(t.status==='pending'||t.status==='preview'){
      proposals.delete(t.id)
      t.status='cancelled'
    }
    save(t)
  }
  function submit(from,owner,args){
    if(closed || !settings.enabled)throw Error('桥接已关闭')
    const {id,layer='chat',mode=layer==='tool'?'agent':'text',display=layer==='tool'?'direct':'background',
      target='default',request,project='default'}=args
    if(!validName(project)||!validName(target)||!['text','agent'].includes(mode)||
       !['chat','tool','skill'].includes(layer)||typeof request!=='string'||!request.trim()||
       request.length>100000||!(layer==='tool'?display==='direct'&&mode==='agent':['background','visible'].includes(display)))
      throw Error('请核对任务参数和正文长度')
    const to=from==='codex'?'dsh':'codex'
    const spec={id,from,to,layer,mode,display,target,project,request}
    const hash=createHash('sha256').update(JSON.stringify(spec)).digest('hex')
    if(tasks.has(id)){
      const prev=get(id,owner)
      if(hash!==prev.hash) throw Error('编号已绑定其他任务')
      return view(prev)
    }
    if([...tasks.values()].filter(active).length>=32) throw Error('请先处理已有任务')
    const scope=routes.scope(spec)
    const profile=to==='codex'&&layer!=='tool'?cliProfile():undefined
    const model=to==='dsh'&&layer!=='tool'?routes.dshModel?.():undefined
    const t={...spec,scope,owner,hash,profile,model,revision:randomUUID(),status:'pending',createdAt:new Date().toISOString()}
    tasks.set(id,t)
    try{save(t)}catch(e){tasks.delete(id);throw e}
    return view(t)
  }
  function start(t){
    if(t.status!=='pending'||!allowed(t,settings)||closed)throw Error('当前不能执行该任务')
    const {id,from,to,layer,target,mode,display,project}=t
    if(routes.scope(t)!==t.scope)throw Error('执行配置已变化，请重新核对。')
    if(t.profile)checkProfile(t.profile)
    const endpoint={
      route:[layer,target,mode,display],
      canEnforce:()=>!closed&&allowed(t,settings)&&t.status==='running',
      async run({signal}){
        const stop=AbortSignal.any([signal,AbortSignal.timeout(900000)])
        const reply=await routes.execute(t,stop,s=>{if(!stop.aborted){t.session=s;save(t)}},()=>{
          stop.throwIfAborted()
          if(closed||!allowed(t,settings)||t.status!=='running')throw Error('任务已停止')
          save({...t,waiting:false})
          t.waiting=false
        })
        stop.throwIfAborted()
        if(reply.apply){
          proposals.set(id,reply.apply)
          t.preview=reply.preview
        }
        return {id,project,host:to,status:'completed',text:reply.text}
      }
    }
    claim(t,'running')
    const handle=createBridge({[to]:{catalog:[endpoint]}}).submit({id,from,layer,target,mode,display,project,depth:0},t.request)
    jobs.set(id,handle)
    handle.result.then(text=>{
      if(t.status!=='running'){t.status='unknown';proposals.delete(id);return}
      t.result=text
      t.status=proposals.has(id)?'preview':'completed'
      t.revision=randomUUID()
    },err=>{
      proposals.delete(id)
      const unsent=t.waiting||handle.status()==='not-sent'
      t.status=unsent?(t.status==='cancelling'?'cancelled':'failed'):'unknown'
      if(t.status!=='cancelled')t.error=err.message||'执行未确认'
    }).finally(()=>{
      jobs.delete(id)
      t.waiting=false
      t.revision=randomUUID()
      if(t.status==='unknown'&&t.layer==='tool'&&t.locks.length)t.blocked=true
      else release(t)
      if(!closed)save(t)
    }).catch(()=>{t.status='unknown';t.error='未能持久化任务状态，请核对接收端。'})
  }
  async function rpc(from,args,source='local'){
    if(!['codex','dsh'].includes(from)||closed)throw Error('无效来源')
    store?.purge(tasks)
    const owner=JSON.stringify([from,source])
    if(args.action==='status')return {settings,hosts:routes.hosts,...await routes.inspect()}
    if(typeof args.id!=='string'|| !/^[a-zA-Z0-9_-]{8,80}$/.test(args.id))throw Error('任务编号须为 8–80 位字母数字、下划线或连字符')
    if(args.action==='submit')return submit(from,owner,args)
    const t=get(args.id,owner)
    if(t.project!==(args.project??'default'))throw Error('工程不匹配')
    if(args.action==='cancel')cancel(t)
    else if(args.action==='wait'){
      const until=Date.now()+14500
      while(['running','cancelling'].includes(t.status)&&Date.now()<until) await sleep(150)
    }else if(args.action!=='get')throw Error('未知操作')
    return view(t)
  }
  async function action({id,action,settings:next,revision}){
    if(closed)throw Error('桥接已关闭')
    store?.purge(tasks)
    if(action==='settings'){
      if(!next||Object.keys(defaults).some(k=>typeof next[k]!=='boolean')) throw Error('无效设置')
      settings=Object.fromEntries(Object.keys(defaults).map(k=>[k,next[k]]))
      for(const t of tasks.values())if(t.status==='running'&&!allowed(t,settings))cancel(t)
      save()
    }else{
      const t=tasks.get(id)
      if(!t||t.legacy||!revision||t.revision!==revision)throw Error('任务已变化，请刷新')
      if(action==='approve')start(t)
      else if(action==='purge'&&store)store.purge(tasks,t)
      else if(action==='release'&&t.status==='unknown'&&t.blocked){
        const next={...t,blocked:false,revision:randomUUID()}
        save(next)
        Object.assign(t,next)
        release(t)
      }
      else if(action==='reject'&&['pending','preview'].includes(t.status)){
        proposals.delete(id)
        t.status='rejected'
        save(t)
      }else if(action==='cancel')cancel(t)
      else if(action==='apply'&&t.status==='preview'&&allowed(t,settings)&&proposals.has(id)){
        const apply=proposals.get(id)
        claim(t,'applying')
        proposals.delete(id)
        try{await apply();t.status='completed';t.applied=true}
        catch(error){t.status='failed'; t.error=error.message}
        t.revision=randomUUID()
        try{save(t);release(t)}
        catch(error){t.status='unknown';t.blocked=!!t.locks.length;throw error}
      }else throw Error('操作不适用于当前任务')
    }
    return {ok:true}
  }
  return {rpc,action,enabled:()=>!closed&&settings.enabled,async state(){
    const info=await routes.inspect()
    if(closed)throw Error('桥接已关闭')
    store?.purge(tasks)
    return {...info,hosts:routes.hosts,settings,tasks:[...tasks.values()].reverse().map(({owner,hash,locks,...t})=>t)}
  },close(){
    if(closed)return
    closed=true
    clearInterval(cleanup)
    for(const handle of jobs.values())handle.cancel()
    proposals.clear()
    store?.close()
  }}
}
