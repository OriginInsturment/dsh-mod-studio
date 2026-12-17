import {canCreateMechanism} from '../../../../design.js'
import {TargetFields,proposedTarget} from './design-mechanism.mjs'
import {Fragment,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {h,select,input} from './design-ui.mjs'
import {names} from './design-model.mjs'
import {btn,hint} from './content-ui.mjs'
import {ImplementationSettings,useImplementationSettings,implementationTitle,executorName} from './implementation-settings.mjs'
import {DesktopTaskButton,openDesktopTask} from './desktop-ai.mjs'
import {ProposalFiles,GroupConfirmation,GroupHistory,GroupReceipt,groupRequest,checkGroupHistory,checkGroupReceipt} from './proposal-review.mjs'
import {reviewStops} from '../implementation-plan.mjs'
import {insightNames} from '../insight-handoff.mjs'

const policies={item:'逐项',phase:'分阶段',final:'最终确认'}
const field=(label,control)=>h('label',{className:'impl-field'},h('span',null,label),control)
const note=text=>h('p',{className:'impl-note'},text)
const detail=(label,text,key)=>h('details',{className:'impl-material',key},h('summary',null,label),h('pre',null,text))
const mechanism=canCreateMechanism
const idsFor=(scope,groups,currentId,chosenIds)=>[...new Set(
  scope==='all'?groups.map(g=>g.item.id):scope==='checked'?chosenIds:currentId?[currentId]:[])]
const identityFor=ctx=>JSON.stringify([ctx.state.root,ctx.state.project.modId])

export function BatchImplementation({ctx,groups,currentId,chosenIds=[],disabled,autoOpen=false}){
  const [open,show]=useState(()=>autoOpen?{identity:identityFor(ctx),initialId:currentId}:null)
  const [fallback]=useState(()=>new Map())
  if(!(ctx.ruleReview??ctx.desktopAI)||ctx.implementationEnabled===false)return null
  const identity=identityFor(ctx),jobs=ctx.view?(ctx.view.batchJobs??=new Map()):fallback
  const locked=!!(disabled||ctx.busy)
  const dialog=open?.identity===identity&&h(BatchDialog,{key:identity,identity,jobs,ctx,groups,currentId,chosenIds,locked,
    initialId:open.initialId,historyFirst:open.historyFirst,close:()=>show(null)})
  const root=typeof document!=='undefined'&&document.getElementById('studio')
  return h(Fragment,null,
    btn('AI 实现计划',()=>show({identity}),'impl-open',{disabled:locked&&!jobs.has(identity),
      title:jobs.has(identity)?'查看上次任务进度':'先核对材料和实现范围'}),
    disabled&&!ctx.busy&&!jobs.has(identity)&&btn('写入历史',()=>show({identity,historyFirst:true}),'tiny'),
    dialog&&root?createPortal(dialog,root):dialog)
}

export function BatchForm({state,groups,form,edit,currentId,chosenIds,preferences,disabled}){
  const {scope,policy,selected,classes,repairLimit,instruction}=form
  const scopes={single:'单项',checked:'勾选',all:'全部'}
  if(scope==='included')scopes.included='含已加入依赖'
  const chosen=new Set(selected)
  const pending=groups.map(g=>g.item).filter(item=>chosen.has(item.id)&&mechanism(item))
  const values=item=>Object.hasOwn(classes,item.id)?classes[item.id]:{}
  const update=(item,delta)=>edit({...form,classes:{...classes,[item.id]:{...values(item),...delta}}})
  const unify=()=>edit({...form,classes:{...classes,...Object.fromEntries(pending.map(item=>[item.id,{...values(item),namespace:form.sharedNamespace}]))}})
  return h('fieldset',{disabled},
    h('div',{className:'batch-controls'},
      field('实现范围',select('实现范围',scope,Object.keys(scopes),next=>
        edit({...form,scope:next,selected:idsFor(next,groups,currentId,chosenIds)}),
      k=>scopes[k]+' · '+(k===scope?selected.length:idsFor(k,groups,currentId,chosenIds).length)+' 项')),
      field('审阅频率',select('审阅频率',policy,Object.keys(policies),policy=>edit({...form,policy}),k=>policies[k])),
      field('修复上限',select('修复上限',repairLimit,[0,1,2],v=>edit({...form,repairLimit:Number(v)}),v=>v+' 次'))),
    h(ImplementationSettings,{preferences,disabled}),
    field('实现要求 · 选填',input('实现要求',instruction,instruction=>edit({...form,instruction}),{rows:2,maxLength:4000})),
    hint('按条目核对已确认规则。普通数值请在本地编辑。整个计划共用修复上限，每次修复都需确认。审阅后另行确认整组写入。'),
    !selected.length&&note('此范围没有条目，请切换范围或返回规则页勾选。'),
    pending.length>1&&h('div',{className:'batch-controls'},
      field('统一命名空间',input('统一命名空间',form.sharedNamespace||'',sharedNamespace=>edit({...form,sharedNamespace}),{maxLength:160})),
      btn('应用到所选机制',unify,'',{disabled:!form.sharedNamespace?.trim()})),
    ...groups.filter(g=>chosen.has(g.item.id)).map(({item,rules})=>h('section',{key:item.id,className:'batch-section'},
      detail(item.name+' · '+(names[item.kind]||item.kind)+' · '+rules.length+' 条规则',item.excerpt||'无原文'),
      mechanism(item)?h(TargetFields,{state,item,changes:values(item),edit:delta=>update(item,delta),prefix:item.name+' '}):
        hint(item.files?.join('、')||'尚未关联实现文件'))))
}

// Confirm only the exact set of stages that was presented. A blocked selection
// is accounted for separately and cannot appear in a dispatch.
export function checkBatchPlan(plan,request){
  const expected=new Set(request.selected)
  const ids=plan.groups.flat()
  const listed=[...ids,...plan.blocked.map(b=>b.id)]
  const stops=reviewStops(plan.groups,plan.tiers,request.policy)
  const batches=stops.map((end,i)=>plan.groups.slice(stops[i-1]??0,end).flat())
  if(!plan.planId||plan.executor!==request.executor||plan.model!==request.settings.model||plan.effort!==request.settings.effort||
    plan.policy!==request.policy||plan.repairLimit!==request.repairLimit||
    listed.length!==expected.size||listed.some(id=>!expected.delete(id))||
    JSON.stringify(batches)!==JSON.stringify(plan.stages.map(s=>s.ids))||
    plan.stages.some(s=>!s.ids.length||!s.files.length||!s.materials.length||
      s.materials.some(m=>typeof m.label!=='string'||typeof m.text!=='string')||
      s.files.some(f=>!f.file||typeof f.base!=='string'||f.before!==null&&typeof f.before!=='string')))
    throw Error('发送范围、材料或设置与选择不符，请重新核对。')
}

function TechnicalReview({materials,files,references}){
  const entries=materials.filter(m=>m.kind==='insight')
  if(!entries.length)return null
  const rows=entries.map(({label,text})=>{
    const record=JSON.parse(text)
    const {decision,insights=[],source}=record
    const lines=insights.map(i=>insightNames[i.kind]+' · '+i.text+'（第 '+i.lines.join('、')+' 行）')
    if(decision.note)lines.push('作者决定 · '+decision.note)
    return detail(label+' · 第 '+decision.revision+' 版',lines.join('\n'),record.id+source.docId)
  })
  return h('section',{className:'impl-material'},
    h('b',null,'技术核对 · 本地整理'),
    hint('拟新建 '+files.filter(f=>f.before===null).length+' 个文件，复用已有实现 '+files.filter(f=>f.before!==null).length+
      ' 个，上游只读 '+(references?.length??0)+' 个。框架接口与测试结果尚未验证。'),
    ...rows,hint('下方列出实际发送材料。请核对适用例外、取值时机和验收情境。'))
}

export function BatchPreview({plan,groups,onInclude,disabled}){
  const index=new Map([...groups.map(g=>g.item),...plan.items].map(i=>[i.id,i.name]))
  const label=id=>index.get(id)||id
  return h(Fragment,null,
    h('div',{className:'impl-info'},h('b',null,implementationTitle(plan)),
      h('span',null,policies[plan.policy]+' · 全计划修复上限 '+plan.repairLimit+' 次')),
    hint('本地预览不调用模型。代码提案预计 '+plan.stages.length+' 次，重试和修复需另行确认。'),
    plan.missing.length>0&&h('div',{className:'impl-note'},h('p',null,'漏选依赖 · '+plan.missing.map(label).join('、')),
      onInclude&&btn('加入依赖并重新核对',onInclude,'tiny',{disabled})),
    plan.blocked.length>0&&h('section',{className:'impl-alert'},h('b',null,'以下条目暂不发送'),
      ...plan.blocked.map(({id,reason})=>h('p',{key:id},label(id)+' · '+reason))),
    plan.edges.length>0&&detail('依赖关系 · 前置项 → 使用方',plan.edges.map(e=>e.map(label).join(' → ')).join('\n')),
    ...plan.stages.map(({label:title,ids,files,materials,references},i)=>h('section',{key:i,className:'batch-section'},
      h('strong',null,(i+1)+' / '+plan.stages.length+'　'+title),
      h('p',null,ids.map(label).join('、')),
      h(TechnicalReview,{materials,files,references}),
      references?.length>0&&hint('上游只读引用 · '+references.join('、')),
      ...files.map(({file,before,base},index)=>h(Fragment,{key:file},
        before!==null&&detail('#'+(index+1)+' · 已有实现 · '+file,before),
        before!==base&&detail('#'+(index+1)+(before===null?' · 拟新建骨架':' · 待发送代码')+' · '+file,base))),
      ...materials.map(({label,text},n)=>detail(label,text,n)))),
    plan.stages.length>0&&note(plan.executor?'请展开核对文件和全部材料。每阶段使用所选执行方，不自动切换。':'请展开核对文件和全部材料。每阶段在「实现区」打开新聊天，核对任务模型和强度后再放行材料。'))
}

export function BatchReview({job,act,disabled,ask,ctx,initialId}){
  const {status,proposal,plan,repairUsed}=job
  const failed=proposal.compileStatus==='failed'
  const mayRepair=failed&&proposal.repairable===true&&repairUsed<plan.repairLimit
  const next=plan.stages[job.stageIndex+1]
  const state={passed:'隔离编译通过',failed:'隔离编译失败',skipped:'未隔离编译'}
  return h(Fragment,null,
    h('div',{className:failed?'impl-alert':'impl-note'},
      h('b',null,'仅预览 · '+state[proposal.compileStatus]+' · 全计划已用修复 '+repairUsed+' / '+plan.repairLimit+' 次'),
      ...proposal.diagnostics.map((line,i)=>h('p',{key:i},line))),
    h(ProposalFiles,{job,ctx,initialId}),
    hint('当前仅审阅提案，未写入正式工程。静态编译不能验证玩法是否按设计生效。'),
    status==='ready'&&(proposal.canApply===true?
      btn('核对整组写入',()=>ask({action:'apply',job}),'accent',{disabled}):
      note(proposal.applyReason||'当前提案不能写入，请重新核对。')),
    failed&&!mayRepair&&note(proposal.repairable?'已达到修复上限，请核对诊断后重新规划。':
      '本阶段没有可定位的错误。请核对上游文件，必要时选择「最终确认」合并审阅。'),
    mayRepair&&note('修复会发送本阶段提议修改后的代码与编译诊断。'),
    mayRepair&&btn('确认修复 · '+executorName(plan),()=>act('repair'),'accent',{disabled}),
    !failed&&status==='review'&&next?.references?.length>0&&note('继续时将发送已复核的最新提议代码，作为上游只读引用。\n'+next.references.join('\n')),
    !failed&&status==='review'&&btn('确认并继续 · '+executorName(plan),()=>act('resume'),'accent',{disabled}))
}

const launching=action=>['start','resume','repair','retry'].includes(action)
const retryable=job=>job?.status==='error'&&job.retryable===true&&!!job.retryDigest&&job.attempt===0
const expired=job=>!Number.isFinite(job.expires)||Date.now()>=job.expires
const staleJob=job=>({jobId:job.jobId,status:'stale',message:'计划已失效或过期，请重新核对。'})
const conflict=e=>e.status===409||e.code===409||/已失效|已变化|过期/.test(e.message)
const normalize=text=>text.replace(/^\uFEFF/,'').replaceAll('\r\n','\n')
function checkChanges({plan,stageIndex,proposal},approved){
  const targets=plan.stages.slice(0,stageIndex+1).flatMap(stage=>stage.files)
  const fail=()=>{throw Error('文件差异缺失或与已核对的内容不一致，已停止。')}
  if(targets.length!==proposal.changes.length||new Set(targets.map(t=>t.file)).size!==targets.length)fail()
  for(const [i,target] of targets.entries()){
    const change=proposal.changes[i]
    if(!change||change.file!==target.file||change.before!==(target.before??'')||change.creating!==(target.before===null)||
      typeof change.after!=='string'||!change.after.trim()||typeof change.summary!=='string'||
      !Array.isArray(change.notes)||change.notes.some(n=>typeof n!=='string')||
      !Array.isArray(change.diff)||!change.diff.length||
      change.diff.some(row=>!['add','remove','same'].includes(row?.kind)||typeof row.text!=='string'||/[\r\n]/.test(row.text)))fail()
    const reconstruct=kind=>change.diff.filter(row=>row.kind!==kind).map(row=>row.text).join('\n')
    if(reconstruct('add')!==normalize(change.before)||reconstruct('remove')!==normalize(change.after)||
      approved?.has(change.file)&&approved.get(change.file)!==change.after)fail()
  }
  for(const stage of plan.stages.slice(0,stageIndex))
    if(stage.files.some(f=>!approved?.has(f.file)))fail()
}
const planKey=plan=>JSON.stringify([plan.planId,plan.executor,plan.model,plan.effort,plan.policy,plan.repairLimit,plan.repairIssue,
  plan.groups,plan.items,plan.stages,plan.blocked,plan.missing,plan.edges,plan.stops,plan.tiers])
export function checkBatchJob(result,action,previous){
  const {jobId,stageIndex,attempt,plan,status,proposal,repairUsed}=result
  const next=action==='resume',fix=action==='repair',retry=action==='retry',fresh=launching(action)
  if(!['stale','cancelled'].includes(status)&&expired(result))throw Error('计划已过期，请重新核对。')
  if(!jobId||!plan?.planId||previous.plan&&planKey(previous.plan)!==planKey(plan)||
    (fresh?jobId===previous.jobId:jobId!==previous.jobId)||
    !['running','review','ready','error','stale','cancelled'].includes(status)||
    !Number.isInteger(stageIndex)||!plan.stages[stageIndex]||!Number.isInteger(attempt)||attempt<0||
    !Number.isInteger(repairUsed)||repairUsed<attempt||repairUsed>plan.repairLimit||
    previous.plan&&repairUsed!==(previous.repairUsed??0)+(fix?1:0)||
    retry&&!retryable(previous)||
    fresh&&stageIndex!==(next?previous.stageIndex+1:fix||retry?previous.stageIndex:0)||
    fresh&&attempt!==(fix?previous.attempt+1:retry?previous.attempt:0)||
    !fresh&&previous.stageIndex!==undefined&&(attempt!==previous.attempt||stageIndex!==previous.stageIndex)||
    status==='review'&&!plan.stages[stageIndex+1]||status==='ready'&&plan.stages[stageIndex+1]||
    ['review','ready'].includes(status)&&(!proposal?.digest||!Array.isArray(proposal.changes)||
      !Array.isArray(proposal.diagnostics)||!['passed','failed','skipped'].includes(proposal.compileStatus)))
    throw Error('任务、阶段或提案与当前计划不符，请核对执行进度。')
  if(status==='review'||status==='ready')checkChanges(result,previous.approved)
}

export function BatchDialog({ctx,groups,currentId,chosenIds,identity,jobs,locked,close,historyFirst,initialId}){
  const projectRoot=ctx.state.root,modId=ctx.state.project.modId
  const preferences=useImplementationSettings(ctx)
  const linked=ctx.focus?.mechanismPlan
  const [form,edit]=useState(()=>({scope:linked?'included':'single',selected:linked?.selected||idsFor('single',groups,currentId,chosenIds),
    policy:linked?'final':'phase',repairLimit:1,instruction:linked?.instruction||'',classes:{}}))
  const [preview,setPreview]=useState(null)
  const [repairLoaded,markLoaded]=useState(false)
  const [job,setJob]=useState(()=>{
    const saved=jobs.get(identity)
    return saved?{...(typeof saved==='string'?{jobId:saved}:saved),status:'restoring'}:null
  })
  const [busy,lock]=useState(false),[error,warn]=useState('')
  const [history,setHistory]=useState(historyFirst?{loading:true}:null),[target,ask]=useState(null),[receipt,finish]=useState(null)
  const changed=useRef(false)
  const reviewing=!history&&!target&&!receipt
  const panel=useRef(null),active=useRef(false),guard=useRef(false),seq=useRef(0)
  const current=()=>active.current&&identity===identityFor(ctx)&&ctx.isCurrentProject?.()!==false
  const live=ticket=>ticket===seq.current&&current()
  const call=(action,data)=>ctx.api('entry-impl-batch-'+action,{projectRoot,modId,...data})
  const status=job?.status
  const editing=!job&&!preview
  const plan=job?.plan||preview
  const waiting=status==='running'||status==='restoring'
  const reviews=status==='review'||status==='ready'
  useLayoutEffect(()=>{
    active.current=true
    const backdrop=panel.current?.closest('.ms2-modalBackdrop')
    const focus=panel.current?.ownerDocument.activeElement
    const siblings=backdrop?[...backdrop.parentElement.children].filter(n=>n!==backdrop&&!n.inert):[]
    for(const n of siblings)n.inert=true
    panel.current?.focus({preventScroll:true})
    return ()=>{
      active.current=false;seq.current++
      for(const n of siblings)n.inert=false
      if(focus?.isConnected)focus.focus({preventScroll:true})
    }
  },[])
  useLayoutEffect(()=>{
    const body=panel.current?.querySelector('.impl-content')
    if(body)body.scrollTop=0
  },[status,preview,target,history,receipt])

  async function perform(fn){
    if(!current()||guard.current)return
    const ticket=++seq.current
    guard.current=true;lock(true);warn('')
    try{await fn(ticket)}
    catch(e){if(live(ticket))warn(e.message)}
    finally{if(live(ticket)){guard.current=false;lock(false)}}
  }
  const prepare=(selected=form.selected)=>perform(async ticket=>{
    if(locked||!selected.length)return
    setPreview(null)
    const allowed=new Set(selected)
    const classes=Object.fromEntries(groups.filter(({item})=>allowed.has(item.id)&&mechanism(item))
      .map(({item})=>[item.id,proposedTarget(ctx.state,item,Object.hasOwn(form.classes,item.id)?form.classes[item.id]:{})]))
    if(linked&&(form.policy!=='final'||linked.selected.some(id=>!selected.includes(id))))throw Error('机制依赖组需要保留全部目标并使用最终确认。')
    const request={selected,classes,...(linked?{mechanismRevision:linked.revision,required:linked.selected}:{}),policy:form.policy,instruction:form.instruction.trim(),
      executor:preferences.executor,settings:preferences.settings,repairLimit:form.repairLimit,...(repairLoaded?{repair:repairLoaded}:{})}
    await ctx.beforeChange?.()
    if(!live(ticket))return
    const result=await call('plan',request)
    if(!live(ticket))return
    checkBatchPlan(result,request)
    setPreview(result)
  })
  function include(){
    const selected=[...new Set([...form.selected,...preview.missing])]
    edit({...form,scope:'included',selected})
    prepare(selected)
  }
  const act=action=>perform(async ticket=>{
    const fresh=launching(action)
    if(fresh&&locked)return
    if(fresh&&job&&expired(job)){setJob(staleJob(job));return}
    const data=action==='start'?{planId:plan.planId,confirm:true}:action==='cancel'?{jobId:job.jobId}:
      {jobId:job.jobId,confirm:true,digest:action==='retry'?job.retryDigest:job.proposal.digest}
    const approved=action==='resume'?new Map(job.proposal.changes.map(c=>[c.file,c.after])):job?.approved
    let result
    try{
      if(fresh&&plan.executor)data.executor=plan.executor
      result=await call(action,data)
      checkBatchJob(result,action,{...job,plan,approved})
    }catch(e){
      if(live(ticket)){
        setPreview(null)
        if(job)setJob(conflict(e)?staleJob(job):{...job,status:'offline'})
      }
      throw Error(e.message+' 请先检查任务进度，不会自动重发。')
    }
    // Keep the receipt attached to its original project even if it arrived
    // just after a navigation. Only the active dialog may open a new chat.
    const receipt={...result,approved}
    jobs.set(identity,receipt)
    if(!live(ticket))return
    setPreview(null);setJob(receipt)
    if(ctx.desktopAI&&fresh&&result.status==='running')
      openDesktopTask(ctx,result.jobId).catch(e=>{if(live(ticket))warn(e.message)})
  })
  useEffect(()=>{
    if(!waiting||busy||!reviewing)return
    const ticket=seq.current
    let stopped=false,timer
    async function read(){
      if(stopped||!live(ticket))return
      try{
        const value=await call('read',{jobId:job.jobId})
        if(stopped||!live(ticket))return
        checkBatchJob(value,'read',job)
        if(status==='running'&&value.status==='running')timer=setTimeout(read,1200)
        else{
          const receipt={...value,approved:job.approved}
          jobs.set(identity,receipt)
          setJob(receipt)
        }
      }catch(e){
        if(!stopped&&live(ticket)){warn(e.message);setJob(conflict(e)?staleJob(job):{...job,status:'offline'})}
      }
    }
    timer=setTimeout(read,status==='restoring'?0:500)
    return ()=>{stopped=true;clearTimeout(timer)}
  },[job,busy,reviewing])
  useEffect(()=>{
    if(!reviewing||busy||!reviews&&!retryable(job))return
    const ticket=seq.current
    const update=()=>{
      if(!live(ticket)||guard.current||document.hidden&&!expired(job))return
      seq.current++
      setJob(expired(job)?staleJob(job):{...job,status:'restoring'})
    }
    const timer=setTimeout(update,Math.max(0,job.expires-Date.now()))
    window.addEventListener('focus',update)
    document.addEventListener('visibilitychange',update)
    return ()=>{
      clearTimeout(timer)
      window.removeEventListener('focus',update)
      document.removeEventListener('visibilitychange',update)
    }
  },[job,busy,reviewing])
  const readHistory=()=>perform(async ticket=>{
    const value=await call('history',{})
    if(!live(ticket))return
    checkGroupHistory(value)
    setHistory(value)
  })
  useEffect(()=>{
    if(!historyFirst)return
    const timer=setTimeout(readHistory,0)
    return ()=>clearTimeout(timer)
  },[])
  const writeLocked=target?.action==='apply'?locked:ctx.busy||waiting
  const commit=()=>perform(async ticket=>{
    if(writeLocked||!target)return
    const request=groupRequest(target)
    await ctx.beforeChange?.()
    if(!live(ticket))return
    if(target.action==='apply'&&(job!==target.job||expired(job))){
      ask(null);setJob(staleJob(job));return
    }
    changed.current=true
    jobs.delete(identity)
    try{
      const result=await call(target.action,request)
      if(!live(ticket))return
      checkGroupReceipt(target,result)
      finish(result)
    }catch(e){
      if(live(ticket)){
        finish({status:'unknown'})
        warn(e.message+' 请核对写入历史和工程文件，不会自动重发。')
      }
    }finally{
      if(live(ticket)){ask(null);setHistory(null);setPreview(null);setJob(null)}
    }
  })
  function reset(){
    seq.current++
    jobs.delete(identity)
    setJob(null);setPreview(null);warn('')
  }
  function dismiss(){
    if(guard.current)return
    const refresh=changed.current&&current()
    close()
    if(refresh){
      ctx.refreshPending?.(n=>n+1)
      ctx.rescan?.()
    }
  }
  const finished=['ready','cancelled','error','stale'].includes(status)
  const action=(text,onClick,accent=false,disabled=false)=>btn(text,onClick,accent?'accent':'',{disabled:disabled||busy})
  return h(ctx.Modal,{title:'AI 实现计划 · '+modId,wide:true,onClose:dismiss},
    h('div',{className:'impl-panel batch-panel',ref:panel,tabIndex:-1},
      h('div',{className:'impl-content'},
        target?h(GroupConfirmation,{target}):
        history?.loading?hint(error?'无法读取写入历史。':'正在读取写入历史…'):
        history?h(GroupHistory,{history,ask,disabled:writeLocked||busy}):
        receipt?receipt.status==='unknown'?note('操作结果待核对。'):h(GroupReceipt,{result:receipt}):
        h(Fragment,null,
        editing&&ctx.focus?.repairIssue&&!repairLoaded&&h('div',{className:'impl-info'},
          hint('只载入问题、复现条件和当前修订的修复建议。请在发送前核对要求。'),
          action('载入此问题的修复要求',()=>perform(async ticket=>{
            const result=await ctx.api('entry-test-repair',{projectRoot,modId,id:ctx.focus.repairIssue,designId:currentId})
            if(!live(ticket))return
            const instruction=[form.instruction,result.instruction].filter(Boolean).join('\n')
            if(instruction.length>4000)throw Error('合并要求超过 4000 字，请在问题页核对后手动填写重点。')
            edit({...form,instruction});markLoaded({token:result.token,id:ctx.focus.repairIssue,designId:currentId})
          }),false,locked||!form.selected.includes(currentId))),
        editing&&repairLoaded&&note('已关联测试反馈。正式写入后，此问题将转为待复测，仍需进游戏确认。'),
        editing&&h(BatchForm,{state:ctx.state,groups,form,edit,currentId,chosenIds,preferences,disabled:busy||locked}),
        preview&&h(BatchPreview,{plan:preview,groups,onInclude:include,disabled:busy||locked}),
        status==='restoring'&&h('p',{role:'status'},'正在读取任务进度…'),
        job?.plan&&h(Fragment,null,
          h('div',{className:'impl-info'},h('b',null,(job.stageIndex+1)+' / '+plan.stages.length+'　'+plan.stages[job.stageIndex].label),
            h('span',null,implementationTitle(plan))),
          h('details',{className:'impl-material'},h('summary',null,'查看计划与发送材料'),
            h('div',{className:'batch-section'},h(BatchPreview,{plan,groups})))),
        status==='running'&&h(Fragment,null,h('p',{role:'status'},'正在等待'+executorName(plan)+'返回提案，关闭后可重新查看。'),
          h(DesktopTaskButton,{ctx,jobId:job.jobId,onError:warn})),
        reviews&&h(BatchReview,{key:job.jobId,job,act,ctx,ask,initialId,disabled:busy||locked}),
        retryable(job)&&note('仅重试未完成的当前阶段。已复核阶段沿用原提案，请先核对当前阶段的发送材料。'),
        job?.message&&note(job.message),
        !job?.message&&['cancelled','error','stale','offline'].includes(status)&&note(
          {cancelled:'已停止等待。',error:'任务失败，请重新核对。',stale:'计划已失效，请重新核对。',
            offline:'暂时无法核实进度。旧任务可能仍在运行，请先核对任务状态。新建计划将不再跟踪该任务。'}[status]))),
      error&&h('div',{role:'alert',className:'impl-alert'},error),
      h('div',{className:'impl-footer'},
        busy&&h('span',{role:'status'},'正在处理…'),
        action('关闭',dismiss),
        !target&&action(history?'刷新历史':'写入历史',readHistory),
        target&&action('返回核对',()=>ask(null)),
        target&&action({apply:'确认写入整组',undo:'确认撤销整组',recover:'确认恢复整组'}[target.action],commit,true,writeLocked),
        !target&&history&&action(receipt?'返回操作结果':'返回计划',()=>setHistory(null)),
        reviewing&&h(Fragment,null,
        editing&&action('核对发送范围',()=>prepare(),true,locked||preferences.loading||!!(preferences.executor&&preferences.error)||!form.selected.length),
        preview&&action('返回修改',reset),
        preview?.stages.length>0&&action('确认发送',()=>act('start'),true,locked),
        retryable(job)&&action('确认并重试本阶段 · '+executorName(plan),()=>act('retry'),true,locked),
        (status==='running'||status==='offline')&&action('停止等待',()=>act('cancel')),
        status==='offline'&&action('重试读取',()=>{warn('');setJob({...job,status:'restoring'})},true),
        (finished||status==='review'||status==='offline')&&action('新建计划',reset,false,locked)))))
}
