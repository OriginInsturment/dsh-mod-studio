import {useEffect,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {ProtoPage} from './prototype.mjs'
import {btn} from './content-ui.mjs'
import {engines} from './collaboration.mjs'
import {BridgeStatus,DispatchDialog,collabRequest,hasLocalEdits,hostNames,portal,purposes,row,suggestedWork,useBridge,warning} from './collaboration.mjs'

const labels={waiting:'等待依赖',queued:'排队中',running:'执行中',review:'待复核',applied:'已应用',
  cancelling:'取消中',cancelled:'已取消',failed:'失败',unknown:'待核实',stale:'版本已变化',blocked:'依赖变更，需重新授权',
  undone:'已撤销',closed:'已结束',applying:'写入中'}
const active=['waiting','queued','running','blocked']
const changed=['stale','blocked']
const terminal=['applied','undone','cancelled','failed','stale','review','closed']
const dependency=t=>t.status==='blocked'&&t.awaitingDependency===true
const prompts={
  retry:['确认重试','按原批准范围重试此失败任务，可能再次计费。','已请求重试。'],
  cancel:['确认取消任务','请求停止此任务。收到停止回执后才会标记为已取消。','已请求取消，请查看最新状态。'],
  resolve:['确认结束','请先核实执行方已经停止。结束记录不会停止仍在运行的任务，也不会重试。','已结束任务记录。'],
  purge:['确认清除','永久清除此任务的材料、结果和撤销信息，仅保留任务记录。清除不可撤销，已写入工程的内容会保留。','已请求清除，请核对最新记录。']
}
export function TaskList({tasks,open,busy,batchId}){
  const names=new Map(tasks.map(t=>[t.id,t.title]))
  return h('div',{className:'collab-list'},...tasks.map(task=>{
    const {id,status,title,dependsOn,kind,to,session,error}=task
    const pending=dependency(task)
    const recovery=['unknown','applying'].includes(status)&&!!task.operation
    const review=recovery||['review','applied',...changed].includes(status)||status!=='unknown'&&task.result
    const label=pending?'核对依赖':recovery?'核对写入状态':status==='applied'?'查看记录':changed.includes(status)?'重新核对':'查看结果'
    return h('article',{key:id,'data-highlight':!!batchId&&batchId===task.batchId},
      h('div',null,
        row(h('strong',null,title||id),h('span',{'data-status':status},pending?'依赖待批准':labels[status]||status)),
        h('small',null,[hostNames[to],engines[task.engine],purposes[task.purpose||kind],task.batchId&&'批次 '+task.batchId,'任务 '+id,
          typeof session==='string'&&session&&'会话 '+session].filter(Boolean).join(' · ')),
        dependsOn?.length>0&&h('p',null,'依赖 '+dependsOn.map(ref=>names.get(ref)||ref).join('、')),
        task.waitFor&&h('p',null,'待定机制 · '+task.waitFor),
        warning(error?.message||typeof error==='string'&&error)),
      task.purged?h('small',null,'正文已清除'):row(active.includes(status)&&btn('取消任务',()=>open(task,'cancel'),'tiny',{disabled:busy}),
        status==='failed'&&(!['audit','suggest'].includes(kind)?btn('重试',()=>open(task,'retry'),'tiny',{disabled:busy}):h('small',null,'请重新核对批次')),
        status==='unknown'&&!task.operation&&btn('结束记录',()=>open(task,'resolve'),'tiny',{disabled:busy}),
        review&&btn(label,()=>open(task,'review'),'tiny',{disabled:busy}),
        terminal.includes(status)&&btn('清除正文',()=>open(task,'purge'),'tiny',{disabled:busy})))
  }))
}

export function ReviewBody({task,review,dirty,confirm,edit,busy,select}){
  const [text,setText]=useState(review.interfaceText||'')
  const pending=dependency(task)||review.recheck
  const undo=task.status==='applied'
  const isSuggestion=task.kind==='suggest'||task.purpose==='suggest'
  const allowed=undo?review.canUndo:review.canApply
  const action=undo?'undo':'apply'
  const valid=review.revision!=null&&!!review.preview
  return h('section',null,
    h('h3',null,review.recheck?'重新核对依赖 · 不会重发':pending?'核对依赖与派发材料':undo?'撤销预览':isSuggestion?'分工建议':'结果复核'),
    review.choices&&h('div',{className:'collab-options'},
      h('h4',null,'本次导入 · '+review.choices.filter(c=>c.selected).length+' 项'),
      ...review.choices.map(c=>h('section',{key:c.id},
        h('label',null,h('input',{type:'checkbox',disabled:busy||dirty||!!c.blocked,checked:!!c.selected,
          onChange:()=>select(review.choices.filter(x=>x.id===c.id?!x.selected:x.selected&&x.group!==c.group).map(x=>x.id))}),
          c.name+' · 第 '+c.line+' 行'+(c.duplicate?' · 已有相同依据':c.blocked?' · 同名冲突，保留原条目':c.ambiguous?' · 同名候选，限选一项':'')),
        h('div',{className:'collab-evidence'},c.existing&&h('pre',null,'已保存\n'+c.existing),
          h('pre',null,'本次\n'+c.excerpt),
          c.peer&&h('pre',null,c.peer))))),
    review.peerId&&btn('切换至另一份提案',()=>edit('peer'),'',{disabled:busy}),
    h('pre',null,review.preview||review.result||'尚无可用结果。'),
    warning(review.warning||review.message),
    review.reviewId&&btn('进入提取复核',()=>edit('extract'),'',{disabled:busy||dirty}),
    review.docId&&btn('查看原文',()=>edit('source'),'',{disabled:busy}),
    dirty&&warning('本端有未保存修改。请先保存，再重新核对。'),
    pending&&!dirty&&allowed===true&&valid&&h('div',null,
      h('label',null,'附加给执行方的机制接口'+(task.waitFor?'（必填）':'（选填）'),
        h('textarea',{rows:3,required:!!task.waitFor,disabled:busy,value:text,onChange:e=>setText(e.target.value)})),
      btn(review.recheck?'确认沿用原提案':'批准依赖并派发',()=>confirm('apply',text.trim()),'accent',{disabled:busy||!!task.waitFor&&!text.trim()})),
    !pending&&changed.includes(task.status)&&row(h('p',null,'请按新版重新选择范围和依赖，再确认派发。'),
      btn('返回'+(review.cards?.length?'卡牌':'设计文档'),()=>edit('source'),'',{disabled:busy})),
    !dirty&&isSuggestion&&task.status==='review'&&btn('修改分工',()=>edit('suggest'),'accent',{disabled:busy}),
    !dirty&&!pending&&!isSuggestion&&allowed===true&&valid&&['review','applied'].includes(task.status)&&
      btn(undo?'确认撤销':review.actionLabel||'确认应用',()=>confirm(action),'accent',{disabled:busy}))
}
export function CollaborationPage({ctx}){
  const bridge=useBridge(ctx),{busy,run,status}=bridge
  const [tasks,list]=useState(null),[issue,report]=useState(''),[dialog,show]=useState(null)
  const [draft,edit]=useState(null),[message,notice]=useState(''),[epoch,refresh]=useState(0)
  const connected=status?.online&&status.bound
  useEffect(()=>{
    if(!connected||dialog||draft)return
    let live=true,timer
    async function update(){
      try{
        const result=await collabRequest(ctx,'list')
        if(!live)return
        list(result.tasks)
        report('')
        timer=setTimeout(update,5000)
      }catch(e){if(live)report(e.message)}
    }
    update()
    return ()=>{live=false;clearTimeout(timer)}
  },[status,epoch,dialog,draft,ctx.renderedEpoch])
  const open=(task,action,selectedIds)=>run(async()=>{
    notice('')
    const review=action==='review'?await collabRequest(ctx,'review',{id:task.id,selectedIds}):null
    if(review?.choices&&task.kind==='selection'){
      const peer=tasks.find(x=>x.kind==='selection'&&x.batchId===task.batchId&&x.id!==task.id&&!x.purged&&x.status==='review')
      if(peer){
        const other=await collabRequest(ctx,'review',{id:peer.id})
        if(other.choices){
          review.peerId=peer.id
          for(const c of review.choices){
            const match=other.choices.find(x=>x.name===c.name&&x.kind===c.kind)
            const label=hostNames[peer.to]
            c.peer=!match?label+' 未提取':match.line===c.line&&match.excerpt===c.excerpt?label+' · 相同依据':label+' · 第 '+match.line+' 行\n'+match.excerpt
          }
        }
      }
    }
    show({task,action,review})
  })
  const close=()=>{if(!busy)show(null)}
  const {task,action,review}=dialog||{}
  const dirty=hasLocalEdits(ctx,review?.cards)
  const confirm=(operation,interfaceText)=>run(async()=>{
    const payload={id:task.id,confirm:true}
    if(review)payload.revision=review.revision
    if(review?.choices)payload.selectedIds=review.choices.filter(c=>c.selected).map(c=>c.id)
    if((dependency(task)||review?.recheck)&&operation==='apply'){
      if(task.waitFor&&!interfaceText)throw Error('请填写待定机制的接口。')
      payload.interfaceText=interfaceText
    }
    try{
      const result=await collabRequest(ctx,operation,payload,review?.cards)
      notice(result.message||prompts[operation]?.[2]||(operation==='undo'?'已撤销本次改动。':'已应用本次确认。'))
      if(review&&!dependency(task))await ctx.loadState()
    }finally{show(null);refresh(n=>n+1)}
  })
  const revise=mode=>{
    if(mode==='peer')return open(tasks.find(x=>x.id===review.peerId),'review')
    if(mode==='extract'){
      show(null)
      ctx.navigate('design',{reviewId:review.reviewId})
      return
    }
    if(mode==='source'){
      show(null)
      ctx.navigate(review.docId?'design':review.cards?.length?'cards':'design',{id:review.docId})
      return
    }
    run(async()=>{
      edit(suggestedWork(review))
      show(null)
    })
  }
  return h(ProtoPage,{page:'collaboration',className:'collab'},
    h('section',{className:'hero studio-heading'},h('h2',null,'AI 协作'),
      h('p',null,ctx.state.project.modId+' · 从设计文档选择正文，或从卡牌页分配任务。')),
    h(BridgeStatus,{ctx,bridge}),
    message&&h('p',{role:'status'},message),
    connected&&h('section',null,
      row(h('h3',null,'工程任务'),btn('刷新进度',()=>refresh(n=>n+1),'tiny',{disabled:busy})),
      warning(issue),!issue&&!tasks?.length&&h('p',null,tasks?'还没有协作任务。':'正在读取任务…'),
      tasks&&h(TaskList,{tasks,open,busy:busy||!!issue,batchId:ctx.focus?.batchId})),
    draft&&h(DispatchDialog,{ctx,source:draft,docs:ctx.designDocs,close:()=>edit(null)}),
    dialog&&portal(h(ctx.Modal,{title:task.title||task.id,onClose:close,wide:!!review},
      h('div',{className:'collab'},
        row(h('b',null,hostNames[task.to]),h('code',null,task.id),labels[task.status]),
        warning(bridge.error),
        review?h(ReviewBody,{key:task.id,task,review,busy,dirty,confirm,edit:revise,select:ids=>open(task,'review',ids)}):
        h('section',null,h('p',null,prompts[action][1]),
          dirty&&action==='retry'&&warning('本端有未保存修改，请保存后重新核对。'),
          row(btn('返回',close),btn(prompts[action][0],()=>confirm(action),'accent',{disabled:busy||dirty&&action==='retry'})))))))
}
