import {randomUUID} from 'node:crypto'
import {realpath,stat} from 'node:fs/promises'
import {isAbsolute} from 'node:path'
import {openStore} from './store.mjs'
import {planBatch,digest} from './scheduler.mjs'
import {preferences,savePreferences,catalog,routeChoice,assertRoute,receiptInfo} from './model-routing.mjs'

const hostIds=['codex','dsh']
const brief=({snapshot,request,undo,claim,profile,result,executionId,extra,interfaceText,...rest})=>({...rest,purpose:snapshot?.purpose})
const change=(db,t,status,patch)=>db.transition(t.id,t.revision,t.status,status,patch)
// A write receipt changes revision but not the proposal consumed by a child.
const dependencyStamp=deps=>digest(deps.map(d=>[d.id,d.digest,d.title,d.result,d.extra]))
const approved=(t,deps)=>t.dependencyApproval===digest([dependencyStamp(deps),t.extra])
async function identity({root,modId,from}){
  if(!hostIds.includes(from)||!modId||typeof modId!=='string'||modId.length>200||!isAbsolute(root))throw Error('请打开已保存的工程')
  const path=await realpath(root)
  const info=await stat(path,{bigint:true})
  if(!info.isDirectory()||!info.ino)throw Error('工程目录无效')
  return digest([process.platform==='win32'?path.toLowerCase():path,modId,String(info.dev),String(info.ino)])
}
const hostInfo=({codex,dsh})=>({
  codex:{...codex,modelOptions:catalog(codex),visible:false,background:!!codex?.available},
  // Until the model on a new native session can be pinned, only the
  // explicit model call can enforce a Studio batch approval.
  dsh:{...dsh,modelOptions:catalog(dsh).filter(m=>dsh?.modelOptions?.some(o=>o.id===m.id)),defaultModel:dsh?.models?.[0],available:!!(dsh?.background&&dsh?.models?.[0])&&dsh.online!==false,visible:false}
})
function capability(t,hosts){
  const host=hosts[t.to]
  return host.available&&host[t.display]===true&&(!t.engine||t.engine==='direct'||
    t.to==='dsh'&&t.display==='background'&&['subagent','workflow'].includes(t.engine)&&host.engines?.includes(t.engine))
}
function selection(t,hosts){
  if(!capability(t,hosts)||t.engine!==undefined&&!['subagent','workflow','direct'].includes(t.engine))
    throw Error(t.to+' 暂不支持所选方式，未发送')
  return routeChoice(t,hosts)
}
export function createPlatform({root,adapters,queue,store}){
  const db=store??openStore(root)
  // v3 storage is deliberately separate. The legacy v1 database remains
  // available to the old package and is never opened or migrated here.
  db.reconcile()
  db.purge()
  const plans=new Map(),active=new Map()
  let closed=false,pumping=false,again=false
  const enabled=()=>queue.enabled?.()!==false
  const list=project=>db.rows(project).map(brief)
  function settle(project,id,status,patch={}){
    if(closed)return
    const t=db.get(project,id)
    if(t.startedAt)patch.durationMs=Math.max(0,Date.now()-t.startedAt)
    if(t.status==='cancelling')return change(db,t,'unknown',{error:'已丢弃后续回复，需核实执行端是否停止。'})
    if(t.status!=='running')return
    change(db,t,status,patch)
  }
  async function launch(t,request){
    const ctrl=new AbortController()
    active.set(t.id,{ctrl,to:t.to})
    const signal=AbortSignal.any([ctrl.signal,AbortSignal.timeout(t.timeoutMs)])
    let admitted=false
    try{
      const reply=await adapters.execute({...t,request,mode:'text',layer:'chat',target:'default'},signal,session=>{
        if(closed||signal.aborted)return
        const latest=db.get(t.project,t.id)
        if(latest.status==='running')change(db,latest,'running',{session})
      },()=>{
        if(closed||!enabled()||signal.aborted)throw Error('桥接已停止')
        admitted=true
      })
      signal.throwIfAborted()
      if(typeof reply.text!=='string'||!reply.text.trim()||Buffer.byteLength(reply.text)>900000)
        throw Error('回复为空或超出复核大小限制')
      const measured=receiptInfo(reply,t)
      if(t.explicitModel&&measured.reportedModel&&measured.reportedModel!==t.model){
        settle(t.project,t.id,'stale',{...measured,error:'回报模型与指定模型不符。已隔离结果，请重新核对，未自动重试。'})
        return
      }
      settle(t.project,t.id,'review',{result:reply.text,error:null,...measured})
    }catch(e){
      if(e?.constructor?.name==='DshSelectionError'){
        settle(t.project,t.id,'stale',{error:'DSH 模型或推理强度已变化，请重新核对。'})
        return
      }
      const uncertain=admitted||!adapters.tracksAdmission
      if(!closed&&!uncertain&&db.get(t.project,t.id).status==='cancelling')
        change(db,db.get(t.project,t.id),'cancelled')
      else settle(t.project,t.id,uncertain?'unknown':'failed',{error:uncertain?'执行结果未确认，未自动重发。':'执行前检查失败，请核对后重试。'})
    }finally{
      active.delete(t.id)
      wake()
    }
  }
  async function pump(){
    if(closed||!enabled())return
    const all=db.rows()
    if(!all.some(t=>['queued','waiting'].includes(t.status)))return
    const hosts=hostInfo(await adapters.inspect())
    if(closed||!enabled())return
    const rows=db.rows(),byId=new Map(rows.map(r=>[r.id,r]))
    for(const job of rows){
      if(!['queued','waiting'].includes(job.status))continue
      const deps=job.dependsOn.map(id=>byId.get(id))
      if(deps.some(d=>!d||d.purged||['cancelled','closed','undone','stale'].includes(d.status)||
          d.status==='blocked'&&!d.awaitingDependency)){
        change(db,job,'blocked',{error:'依赖已失效，请重新核对并分派。'})
        continue
      }
      if(deps.some(d=>!['review','applied'].includes(d.status)))continue
      if(job.kind!=='audit' && (deps.length||job.waitFor) && !job.dependencyApproval){
        change(db,job,'blocked',{awaitingDependency:true,error:'请核对依赖成果并批准本次附带材料。'})
        continue
      }
      if(job.dependencyApproval&&!approved(job,deps)){
        change(db,job,'blocked',{awaitingDependency:true,error:'依赖已变化，请重新核对。'});continue
      }
      if(!capability(job,hosts))continue
      if([...active.values()].filter(v=>v.to===job.to).length>=2)continue
      try{
        assertRoute(job,hosts)
      }catch{
        change(db,job,'stale',{error:'模型配置已变化，请重新核对。'})
        continue
      }
      let prompt=job.request
      if(job.extra)prompt+='\n作者核准的接口与前置结果，仅作参考：\n'+job.extra
      if(job.kind==='audit')prompt+='\n'+JSON.stringify(deps.map(d=>({title:d.title,source:d.request,result:d.result})))
      if(Buffer.byteLength(prompt)>900000){
        change(db,job,'blocked',{error:'复核材料超限，请拆分任务。'});continue
      }
      const task=change(db,job,'running',{executionId:randomUUID(),startedAt:Date.now(),usage:null,reportedModel:null,durationMs:null,attempt:(job.attempt||0)+1})
      void launch(task,prompt)
    }
  }
  function wake(){
    if(closed)return
    if(pumping){again=true;return}
    pumping=true
    pump().catch(()=>console.warn('协作调度暂不可用，请核对服务状态。')).finally(()=>{
      pumping=false
      if(again){again=false;wake()}
    })
  }
  const ticker=setInterval(()=>{
    for(const [id,p] of plans)if(p.expires<Date.now())plans.delete(id)
    if(!enabled())for(const {ctrl} of active.values())ctrl.abort()
    wake()
  },1500)
  const sweep=setInterval(()=>db.purge(),3600000)
  ticker.unref();sweep.unref()
  wake()
  async function rpc(args){
    if(closed)throw Error('服务已关闭')
    const {action,from,id,modId}=args
    const project=await identity(args)
    const bound=db.bound(project,from)
    if(action==='status')return {online:enabled(),bound,hosts:hostInfo(await adapters.inspect()),studioRevision:3,
      modelRouting:1,...(bound?{settings:preferences(db,project)}:{})}
    if(action==='bind'&&args.confirm===true){
      db.bind(project,from)
      return {bound:true}
    }
    if(!bound)throw Error('请先绑定本端工程')
    if(action==='model-save'&&args.confirm===true)return {settings:savePreferences(db,project,args)}
    if(action==='list')return {tasks:list(project)}
    if(action==='get'){
      const task=db.get(project,id)
      const {claim,...publicTask}=task
      return {task:publicTask}
    }
    if(!enabled()&&!['cancel','finish','reconcile','purge'].includes(action))throw Error('桥接已关闭')
    if(action==='plan'){
      if(plans.size>=100)throw Error('待确认计划过多')
      const hosts=hostInfo(await adapters.inspect())
      const settingsRevision=args.settingsRevision
      if(settingsRevision!==undefined&&settingsRevision!==preferences(db,project).revision)throw Error('默认配置已更新，请刷新连接后重新核对。')
      const children=args.children?.map(c=>({...c,...selection(c,hosts)}))
      const plan=planBatch(project,children,args.limits)
      const planId=randomUUID()
      plans.set(planId,{...plan,from,settingsRevision,expires:Date.now()+600000})
      return {planId,digest:plan.digest,engine:children.find(c=>c.engine)?.engine,requests:children.length,timeoutMs:plan.timeoutMs,
        modelRouting:1,routes:children.map(c=>({title:c.title,to:c.to,model:c.model,effort:c.effort||c.defaultEffort,
          explicitModel:c.explicitModel,role:c.kind==='audit'||c.snapshot.purpose==='review'?'review':'execute',characters:c.request.length})),
        providers:[...new Set(children.map(c=>c.model||(c.to==='codex'?'Codex CLI（本机配置）':'DSH 默认模型')))]}
    }
    if(action==='submit'&&args.confirm===true){
      const hosts=hostInfo(await adapters.inspect())
      const plan=plans.get(args.planId)
      if(!plan||plan.from!==from||plan.project!==project||Date.now()>=plan.expires||!enabled())throw Error('请重新核对分工计划')
      if(plan.settingsRevision!==undefined&&plan.settingsRevision!==preferences(db,project).revision)throw Error('默认配置已更新，请刷新连接后重新核对。')
      for(const c of plan.children){
        assertRoute(c,hosts)
        selection(c,hosts)
      }
      const batchId=randomUUID()
      const tasks=db.transaction(()=>plan.children.map(c=>{
        const {id,kind,title,to,request,display,snapshot,dependsOn,targetKey,model,profile,waitFor,engine,choice,effort,explicitModel,defaultEffort}=c
        return brief(db.create({project,modId,id,batchId,from,kind,title,to,request,display,snapshot,dependsOn,targetKey,model,profile,waitFor,engine,choice,effort,explicitModel,defaultEffort,
          digest:plan.digest,timeoutMs:plan.timeoutMs,status:dependsOn.length||waitFor?'waiting':'queued'}))
      }))
      plans.delete(args.planId)
      wake()
      return {batchId,tasks}
    }
    const t=db.get(project,id)
    if(action==='cancel'&&args.confirm===true){
      if(['queued','waiting','running','blocked'].includes(t.status)){
        change(db,t,t.status==='running'?'cancelling':'cancelled',{cancelRequested:true})
        active.get(t.id)?.ctrl.abort()
        wake()
      }
      return {tasks:list(project)}
    }
    if(action==='retry'&&args.confirm===true&&t.status==='failed'){
      change(db,t,'queued',{error:null})
      wake()
      return {tasks:list(project)}
    }
    if(action==='purge'&&args.confirm===true){
      db.purge(Date.now(),id)
      if(!db.get(project,id).purged)throw Error('尚有依赖或执行未结束，不能清除。')
      return {tasks:list(project)}
    }
    if(action==='resolve'&&args.confirm===true&&t.status==='unknown'&&!t.operation){
      change(db,t,'closed',{error:'已由作者核对并结束跟踪，不再接收结果。'})
      wake()
      return {tasks:list(project)}
    }
    const recheck=t.status==='review'&&t.kind==='cards'&&!!t.dependencyApproval
    if(action==='dependency'&&(t.status==='blocked'&&t.awaitingDependency||recheck)){
      const deps=t.dependsOn.map(key=>db.get(project,key))
      if(deps.some(d=>!d.result||!['applied','review'].includes(d.status)))throw Error('依赖已更改，请重新分工。')
      const stamp=dependencyStamp(deps)
      const extra=deps.map(d=>d.title+'\n'+d.result).join('\n')
      if(!args.confirm)return {stamp,extra,previous:t.extra,approved:approved(t,deps),recheck}
      if(args.stamp!==stamp||args.revision!==t.revision||t.waitFor&&!args.interfaceText?.trim())throw Error('请核对最新的依赖和接口说明。')
      const material=extra+'\n'+(args.interfaceText??t.interfaceText??'')
      if(Buffer.byteLength(material)>900000)throw Error('依赖材料超限，请拆分任务。')
      change(db,t,recheck?'review':'queued',{awaitingDependency:false,error:null,dependencyApproval:digest([stamp,material]),
        extra:material,interfaceText:args.interfaceText??t.interfaceText})
      wake()
      return {tasks:list(project)}
    }
    if(action==='claim'){
      const {operation,revision,undo}=args
      if(t.revision!==revision||!undo||!['apply','undo'].includes(operation)||
        t.status!==(operation==='apply'?'review':'applied'))throw Error('提案已处理或版本已变更')
      if(operation==='apply'&&(t.dependsOn.length||t.waitFor)){
        const deps=t.dependsOn.map(key=>db.get(project,key))
        if(deps.some(d=>!['review','applied'].includes(d.status))||
          !approved(t,deps))throw Error('前置任务已变化，请重新核对。')
      }
      if(db.rows(project).some(r=>r.id!==id&&r.operation&&['applying','unknown'].includes(r.status)))
        throw Error('工程存在未确认的写入，请先核对')
      if(operation==='undo'&&db.rows(project).some(r=>r.dependsOn.includes(id)&&r.status==='applied'))throw Error('已有依赖项生效')
      const claim=randomUUID()
      change(db,t,'applying',{claim,claimHost:from,operation,undo,claimAt:Date.now()})
      return {claim}
    }
    if(action==='finish'&&t.status==='applying'&&args.claim===t.claim&&t.claimHost===from){
      if(args.failed)change(db,t,'unknown',{error:'待核对写入结果'})
      else change(db,t,t.operation==='apply'?'applied':'undone',{summary:args.summary,claim:null,operation:null})
      return {tasks:list(project)}
    }
    if(action==='reconcile'&&t.operation&&args.revision===t.revision){
      // Studio holds the same workspace lock for recovery and publication.
      if(t.status==='applying'&&Date.now()-t.claimAt<60000)throw Error('正在等待写入回执，请一分钟后刷新核对。')
      if(!['unknown','applying'].includes(t.status))throw Error('写入状态已更改。')
      if(!['before','after'].includes(args.observed))throw Error('磁盘与已知版本不一致，无法恢复')
      const after=args.observed==='after'
      change(db,t,after?'applied':t.operation==='undo'?'undone':'review',{
        claim:null,operation:null,error:null,undo:after?t.undo:null})
      return {tasks:list(project)}
    }
    throw Error('当前状态无法执行此操作')
  }
  function receipt({id,project,executionId,digest:stamp,text,session,usage}){
    if(closed||!executionId||typeof text!=='string'||!text.trim()||Buffer.byteLength(text)>900000)return false
    const t=db.get(project,id)
    if(t.to!=='dsh'||t.cancelRequested||t.operation||t.executionId!==executionId||t.digest!==stamp)return false
    if(t.status==='running')return null
    if(t.status!=='unknown')return false
    change(db,t,'review',{result:text,error:null,session:session||t.session,...receiptInfo({usage},t)})
    wake()
    return true
  }
  return {rpc,receipt,summary:()=>db.rows().map(brief),async close(){
    closed=true
    clearInterval(ticker);clearInterval(sweep)
    for(const {ctrl} of active.values())ctrl.abort()
    db.close()
  }}
}
