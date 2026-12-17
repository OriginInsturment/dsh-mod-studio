import {useEffect,useRef,useState} from 'react'
import {AssignmentEditor,strategies,how,other,ordered,setStrategy} from './assignment-editor.mjs'
import {BatchModels,RoutePreview,tasksFor,buildRouting} from './model-assignment.mjs'
import {createPortal} from 'react-dom'
import {studioElement as h} from '../client-bridge.mjs'
import {btn} from './content-ui.mjs'

export const hostNames={dsh:'DSH',codex:'Codex'}
export const engines={direct:'后台模型',subagent:'原生子代理',workflow:'原生 Workflow'}
export const purposes={recognize:'识别',design:'设计与预设',implement:'实现',review:'审查',suggest:'建议分工'}
const toggle=(list,id)=>list.includes(id)?list.filter(x=>x!==id):[...list,id]
const field=(label,value,choices,update)=>h('label',null,label,h('select',{value,onChange:e=>update(e.target.value)},
  ...Object.entries(choices).map(([v,text])=>h('option',{key:v,value:v},text))))
const check=(id,label,checked,change)=>h('label',{key:id},h('input',{type:'checkbox',checked,onChange:change}),label)
export const row=(...children)=>h('div',{className:'collab-row'},...children)
export const warning=message=>message&&h('p',{role:'alert'},message)
export function portal(dialog){
  const root=typeof document!=='undefined'&&document.getElementById('studio')
  return root?createPortal(dialog,root):dialog
}

// A textarea normalises CRLF to LF. Keep native offsets, including surrogate pairs.
export function selectionRange(doc,area){
  const {value:content,selectionStart:start,selectionEnd:end}=area||{}
  const boundary=i=>Number.isInteger(i)&&i>=0&&i<=content.length&&!/[\uDC00-\uDFFF]/.test(content[i]||'')
  if(!doc?.id||typeof content!=='string'||doc.content.replace(/\r\n?/g,'\n')!==content||
    !boundary(start)||!boundary(end)||end<=start||!content.slice(start,end).trim())
    throw Error('请重新选中要协作的正文。不会自动发送全文。')
  const line=i=>content.slice(0,i).split('\n').length
  return {docId:doc.id,content,start,end,text:content.slice(start,end),startLine:line(start),endLine:line(end-1)}
}
export function suggestedWork({cards,assignments}){
  const invalid=()=>{throw Error('分工建议与已批准卡牌不一致，请返回卡牌页手动分配。')}
  if(!cards?.length||!Array.isArray(assignments)||assignments.length!==cards.length)invalid()
  const ids=new Set(cards.map(c=>c.id))
  return {cards:cards.map(({id,name})=>{
    const a=assignments.find(item=>item?.id===id)
    if(!a||!Object.hasOwn(hostNames,a.to)||!Array.isArray(a.dependsOn)||a.dependsOn.some(d=>!ids.has(d)||d===id))invalid()
    return {id,name,to:a.to,dependsOn:a.dependsOn,reason:typeof a.reason==='string'?a.reason:''}
  })}
}
export function planArgs(source,options,hosts){
  const {to,purpose,display,reviewer,instruction,references=[],assign={},depends={},waitFor={},compare}=options
  const payload={to,purpose,display,instruction:instruction?.trim(),references,reviewer:reviewer||undefined}
  const targets=new Set()
  if(compare===true){
    if(source.cards||source.brief||purpose!=='recognize'||display!=='background'||reviewer)
      throw Error('独立对照仅支持文档或选区识别，使用两个后台，不追加复核。')
    payload.compare=true
    targets.add('codex')
    targets.add('dsh')
  }
  if(source.documents){
    const rows=ordered(source.documents,options.order)
    if(!rows.length||new Set(rows.map(x=>x.id)).size!==rows.length)throw Error('请勾选不同的设计文档。')
    payload.kind='documents'
    payload.documents=rows.map(({id,title,content})=>{
      const host=Object.hasOwn(assign,id)&&assign[id]||to
      targets.add(host)
      return {id,title,content,to:host}
    })
  }else if(source.brief){
    const {category,title,text}=source.brief
    targets.add(to)
    Object.assign(payload,{kind:'brief',brief:{category,title,text},purpose:'review',display:'background'})
  }else if(source.cards){
    if(!source.cards.length||new Set(source.cards.map(c=>c.id)).size!==source.cards.length)throw Error('卡牌身份不唯一，请重新选择。')
    payload.kind='cards'
    payload.cards=ordered(source.cards,options.order).map(({id,name})=>{
      const target=purpose==='suggest'?to:assign[id]||to
      targets.add(target)
      const pending=purpose!=='suggest'&&Object.hasOwn(waitFor,id)&&waitFor[id].trim()
      return {id,name,to:target,dependsOn:purpose==='suggest'?[]:depends[id]||[],...(pending?{waitFor:pending}:{})}
    })
  }else{
    const {docId,content,start,end}=source
    Object.assign(payload,{kind:'selection',docId,content,start,end})
    targets.add(to)
  }
  if(reviewer)targets.add(reviewer)
  if(options.engine&&options.engine!=='direct'){
    if(!targets.has('dsh')||display!=='background'||!Object.hasOwn(engines,options.engine)||
       !hosts?.dsh?.engines?.includes(options.engine))throw Error('请检查 DSH 原生能力，或明确改选后台模型。')
    payload.engine=options.engine
  }
  for(const key of targets){
    const host=hosts?.[key]
    if(!host?.available||(display==='visible'?host.visible!==true:host.background===false))
      throw Error(hostNames[key]+' 暂不支持所选执行方式。请检查连接或更改执行方。')
  }
  return payload
}
export function hasLocalEdits(ctx,cards){
  if(ctx.dirty||ctx.busy||ctx.edits?.loaded===false||['saving','error','dirty'].includes(ctx.saveState)||
     ['saving','error'].includes(ctx.scopedSave))return true
  const ids=new Set(cards?.flatMap(c=>[c.id,c.className]).filter(Boolean))
  const touches=value=>!ids.size||ids.has(value.uid)||ids.has(value.className)
  if(ctx.edits?.list?.().some(r=>r.kind==='cards'&&touches(r.value||{})))return true
  return [...(ctx.scopedDirty||[]),...(ctx.reviewWarnings||[])].some(key=>{
    if(!ids.size||typeof key!=='string'||!key.startsWith('['))return true
    try{return JSON.parse(key).some(id=>ids.has(id))}catch{return true}
  })
}
export function signalBridge(ctx){
  if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('studio-collaboration-refresh',
    {detail:{root:ctx.state.root,modId:ctx.state.project.modId}}))
}
export async function collabRequest(ctx,action,args={},cards){
  const projectRoot=ctx.state.root,modId=ctx.state.project?.modId
  const current=()=>projectRoot&&modId&&ctx.isCurrentProject?.()!==false
  if(!current())throw Error('工程已切换，请重新核对。')
  const dirty=hasLocalEdits(ctx,cards)
  if(dirty&&['plan','submit','apply','undo','retry'].includes(action))throw Error('本端有未保存修改，请先保存并重新核对。')
  const result=await ctx.api('collab-'+action,{...args,projectRoot,modId,dirty})
  if(!current())throw Error('工程已切换，请重新核对。')
  if(!result?.ok)throw Error(result?.error?.message||'AI Bridge 没有返回有效回执。请刷新检查。')
  if(!['status','list','plan','review'].includes(action))signalBridge(ctx)
  return result
}

export function useBridge(ctx){
  const [status,set]=useState(null),[busy,lock]=useState(false),[error,report]=useState('')
  const active=useRef(false)
  async function run(action){
    if(active.current)return
    active.current=true;lock(true);report('')
    try{await action()}catch(e){report(e.message)}finally{active.current=false;lock(false)}
  }
  const refresh=()=>run(async()=>{set(null);set(await collabRequest(ctx,'status'));signalBridge(ctx)})
  useEffect(()=>{refresh()},[ctx.state.root,ctx.state.project.modId])
  async function saveModels(settings){
    if(active.current)throw Error('请等待上次操作完成。')
    active.current=true;lock(true)
    try{
      const updated=await collabRequest(ctx,'model-save',{settings,confirm:true})
      if(!updated.settings?.revision)throw Error('未收到保存回执，请刷新连接。')
      set(prev=>({...prev,settings:updated.settings}))
    }finally{active.current=false;lock(false)}
  }
  return {status,busy,error,run,refresh,saveModels,bind:()=>run(async()=>{
    await collabRequest(ctx,'bind',{confirm:true})
    set(await collabRequest(ctx,'status'))
  })}
}
export function BridgeStatus({ctx,bridge}){
  const {status,busy,refresh,bind,error}=bridge
  const info=Object.entries(hostNames).map(([key,name])=>{
    const host=status?.hosts?.[key]
    const models=Array.isArray(host?.models)?host.models.map(m=>typeof m==='string'?m:m?.label||m?.id).filter(Boolean):[]
    return h('span',{key,className:'collab-endpoint','data-online':!!host?.available},name+' · '+(host?.available?'在线':'离线'),host?.available?(key==='codex'?' · '+(host.modelOptions?.length||models.length)+' 个候选':models.length?' · '+models[0]:' · 当前模型'):'')
  })
  return h('section',null,
    row(h('strong',null,'AI Bridge'),status?.online?info:busy?'正在连接…':'未连接，请检查本机服务。本端功能仍可使用。',
      btn('刷新连接',refresh,'tiny',{disabled:busy})),
    status?.online&&!status.bound&&h('div',{className:'collab-bind'},
      h('p',null,'绑定后，两端创作台可复核并确认此工程的协作结果。绑定不会派发任务。'),
      row(h('code',null,ctx.state.project.modId+' · '+ctx.state.root),btn('确认绑定当前工程',bind,'accent',{disabled:busy}))),
    !busy&&!status?.online&&h('details',{className:'ca-diagnostics'},h('summary',null,'如何启动协作服务'),
       h('p',null,'运行 AI Bridge 安装目录中的 start.cmd，保持服务运行，再打开普通版 DeepSeek Harness，确认已启用 AI Bridge 插件。'),
       h('p',null,'刷新连接后核对工程路径。若之前有任务，请先检查回执，避免重复发送。')),
    status?.online&&!status.hosts?.dsh?.available&&h('p',{className:'ca-diagnostics'},'请打开普通版 DeepSeek Harness，确认 AI Bridge 插件已启用且已选默认模型，再刷新连接。'),
    warning(error||status?.message))
}
export function CardAssignment({cards,options,patch}){
  const {assign,depends,to,waitFor}=options
  return h('div',{className:'collab-cards'},...cards.map(card=>{
    const {id,name,reason}=card
    const selected=depends[id]||[]
    const others=cards.filter(c=>c.id!==id)
    return h('section',{key:id},
      row(h('b',null,name),h('code',null,id),
        options.purpose!=='suggest'&&field('执行方',assign[id]||to,hostNames,v=>patch({assign:{...assign,[id]:v}})),
        options.purpose!=='suggest'&&others.length>0&&h('details',null,h('summary',null,selected.length?'等待 '+selected.length+' 项':'无依赖'),
          ...others.map(c=>check(c.id,c.name+' · '+c.id,selected.includes(c.id),()=>patch({depends:{...depends,[id]:toggle(selected,c.id)}}))))),
      options.purpose!=='suggest'&&h('label',null,'待定机制',h('input',{type:'text',value:waitFor[id]||'',
        placeholder:'选填，填写后需确认机制接口才会派发',onChange:e=>patch({waitFor:{...waitFor,[id]:e.target.value}})})),
      reason&&h('small',null,reason))
  }))
}

export function DispatchDialog({ctx,source,docs=[],close,save,onSent}){
  const {cards,documents,brief}=source
  const entries=documents?.map(d=>({...d,name:d.title}))||cards||[]
  const preferred=source.to||(ctx.dshRecognition?'codex':'dsh')
  const bridge=useBridge(ctx),{busy,status,run}=bridge
  const [options,set]=useState(()=>({
    to:preferred,purpose:brief?'review':cards?source.purpose||'design':'recognize',display:'background',instruction:'',reviewer:'',references:[],
    waitFor:{},compare:false,engine:'direct',assign:Object.fromEntries((cards||[]).map(c=>[c.id,c.to])),depends:Object.fromEntries((cards||[]).map(c=>[c.id,c.dependsOn||[]])),
    order:entries.map(e=>e.id),...(documents?setStrategy(entries,preferred,source.dual?(entries.length>1?'smart':'audit'):'manual'):{})
  }))
  const [plan,preview]=useState(null)
  const [sent,record]=useState(null)
  const dirty=hasLocalEdits(ctx,cards)
  const [needsCheck,requireCheck]=useState(dirty)
  useEffect(()=>{if(dirty){preview(null);requireCheck(true)}},[dirty])
  const canChat=Object.values(status?.hosts||{}).some(host=>host?.available&&host.visible===true)
  const units=ordered(entries,options.order)
  const routes=tasksFor(source,options,units)
  const usesDsh=routes.some(t=>t.to==='dsh')
  const supported=status?.hosts?.dsh?.engines||[]
  const engineChoices=Object.fromEntries(Object.entries(engines).filter(([id])=>id==='direct'||supported.includes(id)||id===options.engine))
  const patch=values=>set({...options,...values})
  const strategy=options.strategy
  const strategyChoices=Object.fromEntries(Object.entries(strategies).filter(([key])=>
    (units.length>1||!['parallel','smart'].includes(key))&&(options.purpose==='recognize'||!['compare','audit'].includes(key))))
  const unified=to=>documents?patch(setStrategy(units,to,strategy==='audit'?'audit':'manual')):patch({to,assign:{}})
  const audit=strategy==='audit'
  const estimate=routes.length
  useEffect(()=>{if(status&&!canChat&&options.display==='visible'){
    set(o=>({...o,display:'background'}))
    preview(null)
  }},[status,canChat,options.display])
  const references=brief?[]:docs.filter(d=>d.id&&!documents?.some(x=>x.id===d.id)&&d.id!==source.docId&&d.content?.trim()&&!d.referenceOnly)
  const choices=brief?{review:'只读审查'}:cards?{design:purposes.design,implement:purposes.implement,review:purposes.review,...(cards.length>1?{suggest:purposes.suggest}:{})}:
    {recognize:purposes.recognize,review:purposes.review}
  const planWork=()=>run(async()=>{
    const routing=buildRouting(status,options,routes)
    const planOptions={...options,engine:'direct',reviewer:routing.routing?.perReview?'':options.reviewer}
    const args={...planArgs(source,planOptions,status.hosts),...routing}
    if(usesDsh&&options.engine!=='direct'){
      if(!supported.includes(options.engine)||options.display!=='background')throw Error('请重新核对 DSH 的执行方式。')
      args.engine=options.engine
    }
    const result=await collabRequest(ctx,'plan',args,cards)
    if(!result.planId||!result.summary||!result.materials||!result.requests)throw Error('分工、材料或预算不完整，无法派发。')
    preview(result)
  })
  const send=()=>run(async()=>{
    preview(null)
    const result=await collabRequest(ctx,'submit',{planId:plan.planId,confirm:true},cards)
    if(!result.batchId)throw Error('没有批次回执，请到 AI 协作核实。')
    record(result)
    onSent?.()
  })
  const dismiss=()=>{if(!busy)close()}
  const waiting=dirty||needsCheck
  const blocked=!!ctx.edits?.list?.().some(r=>r.kind==='cards'&&(!cards||cards.some(c=>c.id===r.value?.uid||c.className===r.value?.className)))||!!ctx.scopedDirty?.length||!!ctx.reviewWarnings?.size
  return portal(h(ctx.Modal,{title:'AI 协作 · '+ctx.state.project.modId,onClose:dismiss,wide:true},
    h('div',{className:'collab'},
      sent?row(h('strong',{role:'status'},'已提交批次 '+sent.batchId),warning(sent.warning),btn('返回',close),btn('查看进度',()=>{close();ctx.navigate('collaboration',{batchId:sent.batchId})},'accent')):
      waiting?h('section',null,warning(dirty?'本端有未保存修改。'+(blocked?'请返回原编辑区保存对应修改，再重新选择。':''):'已保存，请重新核对范围。'),
        row(btn('仅在本端处理',dismiss),btn('保存后重新核对',()=>run(async()=>{
          if(dirty)await (save||ctx.flushDrafts)()
          requireCheck(false)
        }),'accent',{disabled:busy||!!(dirty&&(blocked||!save&&!ctx.flushDrafts))})),warning(bridge.error)):
      h('div',null,
        h(BridgeStatus,{ctx,bridge}),
        status?.online&&status.bound&&
        (plan?h('section',null,h('h3',null,'核对派发 · 最多 '+plan.requests+' 次请求'),
          h(RoutePreview,{routes:plan.routes}),h('pre',null,plan.summary),h('h4',null,'实际发送材料'),h('pre',null,plan.materials),
          row(btn('返回修改',()=>preview(null),'',{disabled:busy}),btn('确认派发',send,'accent',{disabled:busy}))):
        h('fieldset',{disabled:busy},
          row(field('任务',options.purpose,choices,purpose=>patch({purpose,reviewer:'',compare:false,perReview:false,...(documents?setStrategy(units,options.to,'manual'):{})})),
            documents&&field('协作方式',strategy,strategyChoices,key=>patch({...setStrategy(units,options.to,key),perReview:false})),
            !options.compare&&field(audit?'主执行方':units.length>1&&options.purpose!=='suggest'?'统一分配':'执行方',options.to,hostNames,unified),
            !documents&&!brief&&!options.compare&&(canChat?field('方式',options.display,{background:'后台',visible:'独立聊天'},display=>patch({display})):h('small',null,'后台执行')),
            audit&&h('strong',null,'复核方 · '+hostNames[other(options.to)]),
            !audit&&!options.compare&&!['review','suggest'].includes(options.purpose)&&field(options.perReview?'默认复核方':'复核方',options.reviewer,{'':'不追加',...hostNames},reviewer=>patch({reviewer})),
            !documents&&!cards&&options.purpose==='recognize'&&check('compare','独立对照 · 同一选区分别发给 DSH 和 Codex 后台',options.compare,
              ()=>patch({compare:!options.compare,display:'background',reviewer:''}))),
          documents&&h('p',{className:'ca-how'},how[strategy]),
          usesDsh&&row(
            field('DSH 执行方式',options.engine,engineChoices,engine=>patch({engine})),
            h('small',null,options.engine==='workflow'?'同批就绪任务每组最多两项，逐项回传。':
              options.engine==='subagent'?'每项使用独立子代理，不继承聊天或工具。':
              supported.length?'本次选择不修改 DSH 默认模型。':'本端未报告原生协作能力。')),
          brief?h('section',null,h('h4',null,brief.title+' · 仅返回建议，不写入工程'),h('pre',null,brief.text)):
          documents?h('div',null,
            row(h('strong',null,'全文 · '+units.length+' 篇'),h('small',null,'按显示顺序排队 · 每篇最多 200 条 · 复核后导入设计清单')),
            audit||options.compare?h('ol',null,...units.map(d=>h('li',{key:d.id},d.title+' · '+d.content.length+' 字'))):
              h(AssignmentEditor,{items:units,options,patch,hosts:status.hosts})):
          cards?h('div',null,
            cards.length>1&&options.purpose!=='suggest'&&h('details',null,h('summary',null,'拖动分配与排队顺序'),
              h(AssignmentEditor,{items:units,options,patch,hosts:status.hosts})),
            h(CardAssignment,{cards:units,options,patch})):h('section',null,
            h('h4',null,source.title+' · 第 '+source.startLine+'–'+source.endLine+' 行 · 仅选区'),h('pre',null,source.text)),
          h(BatchModels,{ctx,bridge,source,units,tasks:routes,options,patch}),
          references.length>0&&h('details',null,
            h('summary',null,'附带参考 · 已选 '+options.references.length+' 份 · 仅供理解'),
            ...references.map(d=>check(d.id,d.title+' · 全文',options.references.includes(d.id),()=>patch({references:toggle(options.references,d.id)})))),
          h('textarea',{'aria-label':'协作要求',placeholder:'协作要求（选填）',rows:2,value:options.instruction,onChange:e=>patch({instruction:e.target.value})}),
          row(h('small',null,'预计 '+estimate+' 次请求 · 核对后仍需确认才会发送，可能计费。'),
            estimate>48?warning('每批上限 48 次，请减少任务数量。'):btn('核对派发',planWork,'accent')))))) ))
}
