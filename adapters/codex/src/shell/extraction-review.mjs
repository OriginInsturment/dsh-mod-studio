import {Fragment,useReducer,useRef,useLayoutEffect,useEffect,useState} from 'react'
import {labels as contentLabels} from './content-catalog.mjs'
import {resolveRow,pendingFields} from './review-model.mjs'
import {names,displayGroup,groupName,sourceStatus} from './design-model.mjs'
import {h,box,btn,space,hint,source,stamp} from './design-ui.mjs'
import {relicEvidence} from './relic-evidence.mjs'
import {RuleEvidence} from './rule-workbench.mjs'
import {InsightReview} from './insight-review.mjs'

const labels={all:'全部',new:'新增',change:'有更新',evidence:'依据更新',pending:'待补全',conflict:'有冲突',same:'无变化',finished:'已导入',design:'仅设计',blocked:'需核对',keep:'待确认保留'}
const actions={create:'新增',update:'更新',evidence:'仅更新设计依据',pending:'待补全',design:'仅设计',keep:'保留现值',skip:'跳过',failed:'失败',undo:'已撤回',reopen:'已重新开放复核'}
const writable=new Set(['create','update','pending','design','evidence'])
const readOnly=new Set(['blocked','finished'])
const value=(x,blank='—')=>x==null||x===''?blank:typeof x==='object'?JSON.stringify(x):String(x)

// ctx.view is panel-local and partitioned by project and page. Decisions are never serialized.
export function reviewSession(view,root){
  if(view?.review&&view.review.root===root)return view.review
  const session={root,tab:'docs',slots:new Map(),batches:[],pageBatches:[],outlines:[],pending:[],history:[]}
  if(view)view.review=session
  return session
}

export function sourceSelection(slot,row,id){
  const group=new Set(row.sources.map(source=>source.id))
  const sources=slot.sources.filter(existing=>!group.has(existing))
  if(id)sources.push(id)
  return {batchId:slot.batch.id,targets:slot.targets,sources,sourceFocus:id||row.id}
}

export function acceptInspection(session,{batch,rows,token,history},targets={},sourceFocus){
  const slot=session.slots.get(batch.id)||{query:'',filter:'all',kind:'',folded:new Set(),rightTops:new Map(),leftTop:0,choices:new Map(),unchecked:new Set()}
  // Reissued tokens are normal. A changed source, baseline, target or value invalidates
  // that item's choices only; never turn an old confirmation into a fresh default.
  const old=new Map(slot.rows?.map(row=>[row.id,row]))
  const versionChanged=slot.batch&&(slot.batch.designDigest!==batch.designDigest||slot.batch.seq!==batch.seq)
  for(const row of rows){
    const previous=old.get(row.id)
    if(versionChanged||slot.batch&&(!previous||JSON.stringify(previous)!==JSON.stringify(row))){
      slot.choices.delete(row.id)
      slot.unchecked.add(row.id)
    }
    old.delete(row.id)
  }
  for(const id of old.keys()){slot.choices.delete(id);slot.unchecked.delete(id)}
  Object.assign(slot,{batch,rows,token,targets})
  slot.sources=[...new Set(rows.map(row=>row.sourceId).filter(Boolean))]
  if(!rows.some(x=>x.id===slot.focus))slot.focus=rows.find(x=>x.insights?.some(i=>i.kind==='question'))?.id||
    rows.find(x=>x.status==='conflict')?.id||rows[0]?.id
  if(history)session.history=history
  slot.destinations=new Map()
  for(const report of session.history){
    for(const item of report.results){
      const original=batch.origins?.[item.id]?.batchId||batch.id
      if((item.origin?.batchId||report.batchId)===original&&!slot.destinations.has(item.id)&&!['skip','failed'].includes(item.action))
        slot.destinations.set(item.id,{...item,importBatch:report.batchId})
    }
  }
  slot.pending=session.pending
  const selected=sourceFocus&&rows.find(r=>r.id===sourceFocus)
  if(selected){
    slot.focus=sourceFocus
    slot.folded.delete(displayGroup(selected.item))
    if(!reviewSummary(slot).visible.some(r=>r.id===sourceFocus)){
      slot.filter='all'
      if(!reviewSummary(slot).visible.some(r=>r.id===sourceFocus))Object.assign(slot,{query:'',kind:''})
    }
    slot.reveal=sourceFocus
  }
  session.slots.set(batch.id,slot)
  if(batch.source==='model'||batch.source==='local'){
    // Publish selector, count and rows together. A delayed history read must
    // never leave the previous batch label on an actionable new preview.
    const {id,seq,createdAt,source,docIds}=batch
    const summary={id,seq,createdAt,source,docIds,...(batch.historyOnly?{historyOnly:true}:{}),count:rows.length,remaining:rows.filter(r=>r.status!=='finished').length}
    const list=batch.pageOnly?'pageBatches':'batches'
    session[list]=[summary,...(session[list]||[]).filter(b=>b.id!==id)].sort((a,b)=>b.seq-a.seq)
  }
  session.active=batch.id
  return slot
}

// Publish the destination index with the report. A subsequent refresh can be
// delayed or fail, and must never be needed to open a freshly imported item.
export function acceptReport(session,{pending,history,report}){
  Object.assign(session,{pending,history,report,log:false,recovery:false})
  const slot=session.slots.get(report?.batchId)
  if(slot)for(const result of report.results){
    slot.choices.delete(result.id)
    slot.unchecked.add(result.id)
  }
}

export function clearReview(slot){
  slot.choices.clear()
  slot.unchecked=new Set(slot.rows.map(row=>row.id))
}
export function chooseReview(slot,id,{mode,field,choice,checked,ancient,poolConfirmed}){
  if(checked===false){
    slot.unchecked.add(id)
    return
  }
  slot.unchecked.delete(id)
  if(poolConfirmed!==undefined&&slot.rows.some(r=>r.id===id&&r.poolCandidate)){
    const next={...slot.choices.get(id)}
    if(poolConfirmed)next.poolConfirmed=true
    else delete next.poolConfirmed
    slot.choices.set(id,next)
  }
  if(ancient!==undefined){
    const key=slot.rows.find(r=>r.id===id)?.upgradeKey
    if(key)for(const row of slot.rows)if(row.upgradeKey===key&&!readOnly.has(row.status)){
      const next={...slot.choices.get(row.id)}
      if(ancient)next.ancient=true
      else delete next.ancient
      slot.choices.set(row.id,next)
    }
  }
  const upgrade=slot.choices.get(id)?.ancient?{ancient:true}:{}
  if(mode)slot.choices.set(id,{mode,...upgrade})
  if(field){
    const last=slot.choices.get(id)
    const choices=last?.mode&&last.mode!=='auto'
      ?Object.fromEntries(slot.rows.find(r=>r.id===id).fields.filter(f=>f.provided).map(f=>[f.key,last.mode]))
      :last?.choices
    slot.choices.set(id,{mode:'auto',choices:{...choices,[field]:choice},...upgrade})
  }
}

function outcome(row,slot){
  const {id}=row
  const targetUid=Object.hasOwn(slot.targets,id)?slot.targets[id]:undefined
  const decision={id,...(targetUid?{targetUid}:{}),...slot.choices.get(id)}
  const result=resolveRow(row,decision)
  let status=row.status
  if(!readOnly.has(status)){
    if(result.conflicts.length)status='conflict'
    else if(result.action==='keep')status='keep'
    else if(result.action==='pending')status='pending'
    else if(result.action==='evidence')status='evidence'
    else if(result.action==='create')status='new'
    else if(result.action==='update')status='change'
    else if(result.action==='skip'&&status!=='same')status='blocked'
  }
  const eligible=!readOnly.has(row.status)&&!result.conflicts.length
  const enabled=eligible&&writable.has(result.action)
  const selected=!slot.unchecked.has(id)&&(enabled||eligible&&status==='keep')
  const pendingId=slot.pending.find(p=>p.id===row.targetUid||p.designId===row.designId)?.id
  const target=slot.destinations.get(id)
  return {...row,originalStatus:row.status,status,result,decision,enabled,selected,pendingId,
    destinationUid:(row.status==='finished'&&(target?.uid||target?.pendingId))||row.targetUid}
}
const matchesFilter=(row,key)=>key==='all'||row.status===key||key==='pending'&&row.pendingId&&row.result.action!=='create'||
  key==='checkEffects'&&row.checks?.length
export function reviewSummary(slot){
  const rows=slot.rows.map(row=>outcome(row,slot))
  const query=slot.query.trim().toLowerCase()
  const matches=rows.filter(r=>(!slot.kind||displayGroup(r.item)===slot.kind)&&
    (!query||[r.name,names[r.kind],r.item.excerpt,r.item.subtype,r.item.candidate?.preset?.description,
      ...r.insights?.flatMap(i=>[i.text,i.target])||[]].join(' ').toLowerCase().includes(query)))
  const visible=matches.filter(r=>matchesFilter(r,slot.filter))
  const chosen=rows.filter(r=>r.selected)
  const keep=chosen.filter(r=>r.status==='keep').length
  const shown=new Set(visible.map(r=>r.id))
  const outside=chosen.filter(r=>!shown.has(r.id)).length
  return {rows,matches,visible,keep,outside,count:chosen.length-keep,decisions:chosen.map(r=>r.decision),
    pending:chosen.filter(r=>r.status==='pending').length}
}

export function reviewDestination({kind,uid,pendingId,designId,action},pending){
  if(['failed','skip','undo','reopen'].includes(action))return null
  if(action==='evidence'&&designId)return ['code',{section:'rules',ruleItem:designId}]
  if(pendingId){
    if(!pending||pending.some(p=>p.id===pendingId))return [kind,{pendingId,section:'pending'}]
    return [kind,{id:uid||pendingId}]
  }
  if(uid&&action!=='design')return [kind,{id:uid}]
  if(!designId)return null
  const tab={monster:'monsters',monsterRule:'monsters',orb:'orbs',ancient:'ancients',mechanism:'code'}[kind]
  return tab?[tab,{id:designId}]:['design',{section:designId}]
}

function jump(ctx,session,entry,onSource,label='打开条目'){
  // History records the original destination, but a pending entry may since
  // have become a formal preset under exactly the same UID.
  const target=reviewDestination(entry,session.pending)
  if(!target)return null
  return btn(label,()=>{
    if(target[0]==='design'){
      const item=session.w.items.find(x=>x.id===entry.designId)
      return onSource(item)
    }
    ctx.navigate(...target)
  })
}

function reportView(ctx,session,onSource,refresh,withdraw){
  const reports=session.report?[session.report]:session.history
  const latest=new Map()
  const entryKey=(r,i)=>JSON.stringify([r.batchId,i.id])
  for(const report of session.history)for(const item of report.results){
    const key=entryKey(report,item)
    if(!latest.has(key)&&!['skip','failed'].includes(item.action))latest.set(key,item)
  }
  const active=(r,i)=>{
    const last=latest.get(entryKey(r,i))
    return !['skip','failed','undo','reopen'].includes(i.action)&&(!last||last===i||i.undoId&&last.undoId===i.undoId&&last.action===i.action)
  }
  const undone=session.report?.results.every(i=>['undo','reopen'].includes(i.action))
  return box('er-report',box('er-row',h('h3',null,session.report?(undone?'撤回结果':'导入结果'):'导入记录'),space(),
    session.report&&btn('导入记录',()=>{session.report=null;session.log=true;refresh()}),
    btn('继续复核',()=>{session.report=null;session.log=false;refresh()},true)),
    !reports.length&&hint('还没有导入记录。'),
    ...reports.map((report,n)=>h('section',{key:n},
      box('er-row',h('h4',null,stamp(report.createdAt),' · 共 '+report.results.length+' 项'),space(),
        withdraw&&report.results.some(i=>active(report,i))&&withdraw.buttons(report.batchId)),
      ...Object.entries(actions).map(([key,label])=>{
        const group=report.results.filter(x=>x.action===key)
        return group.length?h('div',{key,className:'er-group'},h('b',null,label+' '+group.length+' 项'),
          ...group.map(item=>h('div',{key:item.id,className:'er-row'},h('span',null,(names[item.kind]||'条目')+' · '+item.name),
            hint(item.reason||label),space(),active(report,item)&&jump(ctx,session,item,onSource),
            withdraw&&active(report,item)&&btn('撤回此项',()=>withdraw.open(report.batchId,[item.id]),false,withdraw.busy)))):null
      }))))
}

function picker(label,selected,options,onChange,busy=false){
  return h('select',{'aria-label':label,disabled:busy,value:selected||'',onChange:e=>onChange(e.target.value)},
    ...options.map(([key,text])=>h('option',{key,value:key},text)))
}
function batchOptions(session){
  // A document in a multi-document batch is a focused view, not a new extraction.
  const page=session.pageBatches?.find(b=>b.id===session.active)
  const visible=page?[page,...session.batches]:session.batches
  const titles=new Map(session.w?.docs?.map(d=>[d.id,d.title]))
  return visible.map(b=>{
    const kind=b===page?'单篇复核':b.historyOnly?'历史只读':b.source==='bridge'?'AI 协作':b.source==='model'?'AI 识别':b.source==='local'?'本地识别':b.source==='ai'?'历史 AI':'历史解析'
    const ids=b.docIds||[]
    const title=ids.length?'《'+(titles.get(ids[0])||'未命名文档')+'》'+(ids.length>1?'等 '+ids.length+' 篇':''):''
    return [b.id,['第 '+b.seq+' 批',kind,title,b.count+' 项',stamp(b.createdAt)].filter(Boolean).join(' · ')]
  })
}
const badge=(status,text=labels[status])=>h('span',{className:'er-tag er-'+status},text)
function groupCheck(label,list,set){
  const eligible=list.filter(row=>row.enabled)
  const count=eligible.filter(row=>row.selected).length
  return h('input',{type:'checkbox','aria-label':label,checked:!!count&&count===eligible.length,disabled:!eligible.length,
    ref:el=>{if(el)el.indeterminate=count>0&&count<eligible.length},onChange:e=>set(eligible,e.target.checked)})
}

function RowList({slot,summary,refresh}){
  const ref=useRef(null)
  useLayoutEffect(()=>{ref.current.scrollTop=slot.leftTop},[slot])
  useLayoutEffect(()=>{
    if(!slot.reveal)return
    const list=ref.current
    const current=list.querySelector('.er-current')
    if(current){
      const delta=current.getBoundingClientRect().top-list.getBoundingClientRect().top
      if(delta<0||delta+current.offsetHeight>list.clientHeight)list.scrollTop+=delta-list.clientHeight/2
    }
    slot.reveal=null
  },[slot,slot.reveal])
  const {visible}=summary
  const set=(list,checked)=>{for(const {id} of list)chooseReview(slot,id,{checked});refresh()}
  const groups=new Map()
  for(const row of visible){
    const group=displayGroup(row.item)
    if(!groups.has(group))groups.set(group,[])
    groups.get(group).push(row)
  }
  return box('er-panel er-list',box('er-row er-head',
    groupCheck('选择当前筛选中的可导入物品',visible,set),h('b',null,'识别物品'),space(),
    btn('全选可导入',()=>set(visible.filter(r=>r.enabled),true),false,!visible.some(r=>r.enabled)),
    btn('清空',()=>{clearReview(slot);refresh()})),
    h('div',{className:'er-scroll',ref,onScroll:e=>{slot.leftTop=e.currentTarget.scrollTop}},
      !visible.length&&hint('没有匹配的物品。'),
      ...Array.from(groups,([kind,rows])=>{
        const open=!slot.folded.has(kind)
        return h(Fragment,{key:kind},box('er-row er-fold',groupCheck('勾选整组'+groupName(kind),rows,set),
          h('button',{type:'button','aria-expanded':open,onClick:()=>{open?slot.folded.add(kind):slot.folded.delete(kind);refresh()}},
            (open?'▾ ':'▸ ')+groupName(kind),space(),rows.length)),
          open&&rows.map(row=>h('div',{className:'er-row er-item'+(row.id===slot.focus?' er-current':''),key:row.id},
            h('input',{type:'checkbox','aria-label':'勾选'+row.name,disabled:!row.enabled,checked:row.enabled&&row.selected,onChange:e=>set([row],e.target.checked)}),
            h('button',{type:'button','aria-label':'查看'+row.name,'aria-pressed':slot.focus===row.id,onClick:()=>{slot.focus=row.id;refresh()}},
              box('er-title',h('b',null,row.name),h('small',null,row.insights?.find(i=>i.kind==='question')?.text||row.item.subtype||row.reason||row.item.excerpt)),
              badge(row.status),h('span',{'aria-hidden':true},'›')))))
      })))
}

const selectable=f=>f.provided&&(JSON.stringify(f.current)!==JSON.stringify(f.incoming)||
  f.code!==undefined&&f.code!==f.current)

function Fields({row,choose,editable,ctx,relic}){
  const {decision,result,fields}=row
  if(!fields.length)return null
  const selectKeys=new Set(pendingFields(row).filter(f=>f.type==='select').map(f=>f.key))
  const options={...contentLabels,...ctx.contentTools?.TYPE_LABEL,...ctx.contentTools?.RARITY_LABEL,
    Masculine:'男',Feminine:'女',Neutral:'中性',draw:'抽牌',energy:'能量',block:'格挡',heal:'回复生命',
    maxhp:'增加生命上限',gold:'获得金币',power:'施加状态',none:'无效果'}
  // Keep a resolved field in place so that a click never moves the next choice.
  const priority=f=>f.conflict?0:result.missing.includes(f.label)?1:
    f.provided&&JSON.stringify(f.current)!==JSON.stringify(f.incoming)?2:f.provided?3:4
  const sorted=[...fields].sort((a,b)=>priority(a)-priority(b))
  return h('table',{className:'er-fields'},
    h('thead',null,h('tr',null,...['属性','已确认基线','内容页现值','本次提取',...(row.codeSource?['磁盘代码']:[]),'导入结果'].map(x=>h('th',{key:x},x)))),
    h('tbody',null,...sorted.map(f=>{
      const display=(v,blank)=>f.key==='stages'&&Array.isArray(v)&&row.item.eventParts?
        v.map(s=>[s.title,s.description,...s.options.map(o=>[o.title,o.description,'→ '+(v.find(t=>t.id===o.target)?.title||'待定')].filter(Boolean).join(' '))].filter(Boolean).join('\n')).join('\n'):
        selectKeys.has(f.key)&&Object.hasOwn(options,v)?options[v]:value(v,blank)
      const picked=decision.choices?.[f.key]||(decision.mode==='auto'?null:decision.mode)||f.defaultChoice
      const conflict=result.conflicts.includes(f.label)
      const changed=editable&&selectable(f)
      function cell(choice,v){
        if(!changed)return display(v)
        const on=picked===choice
        const label={old:'保留当前',new:'采用新版',code:'采用磁盘代码'}[choice]
        return h('button',{type:'button','aria-pressed':on,'aria-label':f.label+'，'+label+' '+display(v),
          onClick:()=>choose({field:f.key,choice})},on?'✓ ':'',display(v,'空白'))
      }
      return h('tr',{key:f.key,className:conflict?'er-risk':''},
        h('th',{scope:'row'},f.label,f.conflict&&editable&&h('small',null,conflict?'需选择':'已选择')),
        h('td',null,display(f.base,'无基线')),h('td',null,cell('old',f.current)),
        h('td',null,f.provided?cell('new',f.incoming):relic?.hints[f.key]?
          h(Fragment,null,relic.hints[f.key],h('small',null,'需复核')):'未提及'),
        row.codeSource&&h('td',null,f.uncertain?'未核实':f.code===undefined?'—':cell('code',f.code)),
        h('td',null,conflict?badge('conflict','待选择'):display(result.values?.[f.key],result.missing.includes(f.label)?'待补全':'—')))
    })))
}

function LocalNotes({facts}){
  if(!facts)return null
  const labels=[
    facts.quantity!=null&&'数量 ×'+facts.quantity,
    facts.fpCost!=null&&'消耗 '+facts.fpCost+' FP',
    ...facts.keywords||[],...facts.mechanisms.map(m=>'机制 · '+m.name),
    facts.upgrade&&'升级 · '+facts.upgrade
  ].filter(Boolean)
  if(!labels.length)return null
  return box('er-row er-local-notes',hint('原文标记'),...labels.map((label,i)=>h('span',{key:i},label)))
}

function RelicParts({parts}){
  return box('er-event-parts',
    box('er-row',h('b',null,'遗物触发与效果'),hint('原文对照 · 不自动填入预设')),
    h('ol',null,parts.map(({timing,effect},i)=>h('li',{key:i},
      box('er-row',h('span',{className:'er-step'},i+1),h('strong',null,timing)),
      effect&&h('p',null,effect)))),
    parts.length>1&&hint('预设只能选择一个触发时机。请分别核对各段效果，其他时机需单独实现。'))
}

function EventParts({parts}){
  const count=parts.reduce((n,p)=>n+p.choices.length,0)
  return box('er-event-parts',
    box('er-row',h('b',null,'事件阶段'),hint(parts.length+' 个阶段 · '+count+' 个选项'),space(),
      hint('未注明的去向可在事件页补全')),
    h('ol',null,parts.map(({name,scene,choices,description},i)=>
      h('li',{key:i},
        box('er-row',h('span',{className:'er-step'},i+1),h('strong',null,name),scene&&hint(scene)),
        description&&h('p',null,description),
        ...choices.map(({key,text,detail},n)=>h('div',{className:'er-choice',key:n},
          h('b',null,key),h('div',null,text,detail&&h('small',null,detail))))))))
}

function Detail({row,session,slot,onRefresh,onSource,ctx,refresh,withdraw}){
  const ref=useRef(null)
  useLayoutEffect(()=>{if(ref.current)ref.current.scrollTop=slot.rightTops.get(row?.id)||0},[slot,row?.id])
  if(!row)return box('er-panel er-blank',hint('选中左侧条目，查看导入内容。'))
  const {result,item,status,id}=row
  const checked=sourceStatus(session.w,item)
  const relic=checked==='已核对'?relicEvidence(item):undefined
  const editable=!!row.targetUid&&!['blocked','finished','design','evidence'].includes(row.originalStatus)
    &&row.fields.some(selectable)
  const choose=options=>{chooseReview(slot,id,options);refresh()}
  const cancel=()=>{slot.choices.delete(id);choose({checked:false})}
  const pending=session.pending.find(p=>p.id===row.targetUid||p.designId===row.designId)
  const entry={kind:row.kind,uid:row.destinationUid,pendingId:pending?.id,designId:row.designId}
  const targets=row.targets||[]
  const oldTarget=Object.hasOwn(slot.targets,id)?slot.targets[id]:''
  return h('div',{className:'er-panel er-detail er-scroll',ref,onScroll:e=>{slot.rightTops.set(id,e.currentTarget.scrollTop)}},
    box('er-row',h('h3',null,row.name),badge(status),space(),
      (entry.uid||entry.pendingId||status==='finished')&&jump(ctx,session,entry,onSource,pending?'去补全':'查看当前条目'),
      withdraw&&status==='finished'&&btn('撤回此项',()=>withdraw.open(slot.destinations.get(id)?.importBatch||slot.batch.id,[id]))),
    hint([names[row.kind],item.subtype,row.decision.poolConfirmed?'去向：卡牌':row.destination&&'去向：'+row.destination].filter(Boolean).join(' · ')),
    checked==='已核对'&&row.insights?.length>0&&h(InsightReview,{key:row.id,doc:session.w.docs.find(d=>d.id===item.docId),item,onSource}),
    checked==='已核对'&&row.upgradeKey&&!readOnly.has(row.originalStatus)&&
      h('label',{className:'dd-check'},h('input',{type:'checkbox',checked:!!row.decision.ancient,
        onChange:e=>choose({ancient:e.target.checked})}),'确认本组遗物通过第二幕先古事件升级 · 仅本工程当前稿件'),
    checked==='已核对'&&row.poolCandidate&&row.originalStatus==='design'&&
      h('label',{className:'dd-check'},h('input',{type:'checkbox',checked:!!row.decision.poolConfirmed,
        onChange:e=>choose({poolConfirmed:e.target.checked})}),'确认可入池，转到卡牌页 · 不自动加入卡池'),
    slot.batch.source==='local'&&checked==='已核对'&&h(LocalNotes,{facts:item.facts}),
    checked==='已核对'&&row.inferences?.length>0&&
      box('er-row er-local-notes er-inferred',hint('取值依据'),...row.inferences.map(label=>h('span',{key:label},label))),
    (slot.batch.source==='local'||slot.batch.source==='model')&&checked==='已核对'&&row.checks?.length>0&&
      box('er-checks',h('strong',null,'效果核对'),...row.checks.map(label=>h('span',{key:label},label))),
    slot.batch.source==='local'&&checked==='已核对'&&row.evidence?.length>0&&
      box('er-evidence',
        box('er-row',h('b',null,'逐句核对'),hint(row.checks?.length?'只对照原文，不填固定数值':'点原句定位 · 特殊标签保留原文')),
        ...row.evidence.map(part=>h('button',{key:part.line,type:'button',
          onClick:()=>onSource({...part,docId:item.docId,name:part.excerpt.trim()}),
          'aria-label':'定位第 '+part.line+' 行'},h('small',null,part.line),h('span',null,part.excerpt),h('b',null,part.summary)))),
    slot.batch.source==='local'&&checked==='已核对'&&item.notes?.length>0&&
      box('er-row er-local-notes',hint('原文标记'),...item.notes.map(note=>h('span',{key:note},note))),
    (slot.batch.source==='model'||slot.batch.source==='local')&&checked==='已核对'&&Array.isArray(item.eventParts)&&status!=='blocked'&&
      h(EventParts,{parts:item.eventParts}),
    !!row.sources?.length&&box('er-row er-sources','选择来源',
      picker('选择来源',row.sourceId,[['','请选择使用哪一条'],...row.sources.map(x=>[x.id,x.label])],
        id=>onRefresh(sourceSelection(slot,row,id)),session.loading)),
    relic&&h(RelicParts,{parts:relic.parts}),
    checked==='已核对'&&status!=='blocked'&&h(RuleEvidence,{doc:session.w.docs.find(d=>d.id===item.docId),item,onSource}),
    checked==='已核对'&&row.related?.length>0&&h('details',{className:'rw-evidence',open:/状态$/.test(row.name)},
      h('summary',null,'跨段原文 · '+row.related.length+' 处'),
      ...row.related.map(({line,text})=>h('div',{key:line},
        btn('第 '+line+' 行',()=>onSource({docId:item.docId,name:text,line,excerpt:text})),h('span',null,text)))),
    row.behaviorChange&&hint('行为依据 · '+row.behaviorChange.before+' → '+row.behaviorChange.after+' 条，仅更新设计记录。'),
    box('er-source',box('er-row',hint('来源 · '+source(session.w,item)),space(),
      session.w.docs.filter(d=>d.id===item.docId).length===1&&btn('查看原文',()=>onSource(item))),
      checked!=='已核对'?hint(checked):item.eventParts||relic?
        h('details',null,h('summary',null,'展开原文'),h('q',null,item.excerpt)):h('q',null,item.excerpt)),
    (targets.length>0||oldTarget)&&box('er-row','关联现有条目',
      picker('明确选择关联目标',oldTarget,[['','请选择目标'],...targets.map(x=>[x.uid,x.name+' · '+(x.className||x.uid)]),
        ...(oldTarget&&!targets.some(x=>x.uid===oldTarget)?[[oldTarget,row.name]]:[])],uid=>{
        const targets={...slot.targets,[id]:uid}
        if(!uid)delete targets[id]
        onRefresh({batchId:slot.batch.id,targets})
      },session.loading)),
    box('er-row er-tools',h('h4',null,row.targetUid?'属性对比':'提取内容'),space(),
      editable&&btn('全部保留旧版',()=>choose({mode:'old'}),row.decision.mode==='old'),
      editable&&btn('全部采用新版',()=>choose({mode:'new'}),row.decision.mode==='new')),
    row.codeSource&&hint(['磁盘代码',row.codeSource.file,row.codeSource.reason].filter(Boolean).join(' · ')),
    row.codeSource&&hint('点选各列数值合并到内容页，保留现值可稍后手动编辑。未核实的数值请在字段同步中核对。导入不会修改代码。'),
    checked==='已核对'&&h(Fields,{row,choose,editable,ctx,relic}),
    item.generated&&hint('生成牌，仅保存设计，不进卡池。'),
    checked==='已核对'&&!row.fields.length&&item.details&&h('details',null,h('summary',null,'设计详情'),h('pre',null,value(item.details))),
    result.conflicts.length>0&&hint('请先选择：'+result.conflicts.join('、')),
    status==='pending'&&hint(result.missing.length?'待补全：'+result.missing.join('、')+'。补全前不参与生成。':result.reason),
    status==='keep'?hint('只记录本次决定和提取值，不改内容页。'):status==='pending'?null:
      (result.reason||status===row.originalStatus&&row.reason)&&hint(result.reason||row.reason),
    box('er-row er-result',row.enabled?h('label',null,h('input',{type:'checkbox',checked:row.selected,onChange:e=>choose({checked:e.target.checked})}),' 加入本次导入'):
      status==='keep'?btn('撤销保留',cancel):hint(labels[status]),space(),hint(actions[result.action])))
}

function Footer({summary,slot,onApply,disabled,clearFilters}){
  const {count,keep,pending,outside,decisions}=summary
  const saved=summary.rows.filter(r=>r.selected&&['create','update'].includes(r.result.action)).length
  const title=keep&&!count?'确认保留 '+keep+' 项':'确认写入内容页'
  return box('er-row er-footer',
    h('b',null,'已选 '+count+' 项'),saved>0&&hint('直接保存 '+saved+' 项'),hint('待补全 '+pending+' 项'),
    keep>0&&h('span',null,(count?'同时记录保留 ':'待确认保留 ')+keep+' 项'),
    outside>0&&btn('筛选外 '+outside+' 项 · 查看全部',clearFilters),space(),
    hint(decisions.length?'关闭或重载面板后，未确认的选择不会保留。':'只更新内容页，不生成代码。'),
    btn(title,()=>onApply('review-apply',{token:slot.token,decisions,confirm:true}),true,disabled||!slot.token||!decisions.length))
}

export function ExtractionReview({ctx,session,onSource,onApply,onRefresh}){
  const [,refresh]=useReducer(n=>n+1,0)
  const [undo,setUndo]=useState(null)
  const ticket=useRef(0)
  useEffect(()=>()=>{ticket.current++},[])
  const slot=session.slots.get(session.active)
  useEffect(()=>{
    if(!ctx.reviewWarnings)return
    const key=JSON.stringify(['review',session.root])
    const unsaved=Array.from(session.slots.values()).some(s=>s.choices.size||reviewSummary(s).decisions.length)
    if(unsaved)ctx.reviewWarnings.add(key)
    else ctx.reviewWarnings.delete(key)
  })
  const busy=!!(ctx.busy||session.loading||session.saving||session.refreshingReport)
  const lock=e=>{
    if(busy){e.preventDefault();e.stopPropagation()}
  }
  const panel=(...children)=>h('fieldset',{className:'er',disabled:busy,'aria-busy':busy,
    onClickCapture:lock,onChangeCapture:lock},...children)
  const recover=session.recovery&&box('er-row er-recovery',hint('上次导入未完成。请先恢复，避免重复导入。'),
    btn('恢复上次导入',()=>onApply('review-recover',{confirm:true}),true,busy))
  const close=()=>{ticket.current++;setUndo(null)}
  async function open(batchId,ids,select=false){
    if(busy||session.recovery||!batchId)return
    const n=++ticket.current
    setUndo({loading:true,batchId})
    try{
      await ctx.beforeChange?.()
      if(n!==ticket.current||ctx.isCurrentProject?.()===false)return
      const plan=await ctx.api('review-undo-plan',{projectRoot:session.root,modId:ctx.state.project.modId,batchId,...(ids?{ids}:{})})
      if(n!==ticket.current||ctx.isCurrentProject?.()===false)return
      if(plan.batchId!==batchId||!plan.token||!Array.isArray(plan.rows))throw Error('未能核实撤回范围，请重试。')
      const rows=plan.rows.map(r=>r.uid&&ctx.reviewWarnings?.has(JSON.stringify(['pending',session.root,r.kind,r.uid]))?
        {...r,eligible:false,reason:'还有未保存的补填内容，请先保存进度。'}:r)
      const blocked=rows.some(r=>!r.eligible)
      setUndo({...plan,rows,select:select||blocked,checked:new Set(select?[]:rows.filter(r=>r.eligible).map(r=>r.id))})
    }catch(e){if(n===ticket.current)setUndo({batchId,error:e.message})}
  }
  // Both hosts dispatch review-undo through the shared review ledger.
  const withdraw={open,busy:busy||!!session.recovery,buttons:batchId=>h(Fragment,null,
    btn('批量撤回',()=>open(batchId,undefined,true),false,busy||session.recovery),
    btn('全部撤回',()=>open(batchId),false,busy||session.recovery))}
  if(undo){
    const {rows=[],checked=new Set(),batchId,select,token}=undo
    const eligible=rows.filter(r=>r.eligible)
    const change=checked=>setUndo({...undo,checked})
    const batch=[...session.batches,...session.pageBatches].find(b=>b.id===batchId)
    const submit=async()=>{
      if(!token||!checked.size||busy)return
      if(select)return open(batchId,[...checked])
      if(rows.some(r=>!r.eligible||!checked.has(r.id)))return
      close()
      await onApply('review-undo-apply',{token,confirm:true,modId:ctx.state.project.modId})
    }
    return panel(recover,box('er-row er-top',h('h3',null,select?'选择撤回条目':'撤回预览'),
      hint(batch?'第 '+batch.seq+' 批 · '+stamp(batch.createdAt):'仅限所选导入批次'),space(),btn('返回',close)),
      hint(rows.length&&rows.every(r=>r.reopen)?'旧记录仅重新开放复核。现有预设、原文和代码文件保留。':'只处理当前批次。请逐项核对以下变更，设计原文和代码文件保留。'),
      undo.loading?hint('正在核对当前内容…'):undo.error?h('p',{role:'alert'},undo.error):
      !rows.length?hint('这批已没有待撤回的条目。'):h(Fragment,null,
        select&&box('er-row',btn('全选可撤回项',()=>change(new Set(eligible.map(r=>r.id)))),btn('清空',()=>change(new Set()))),
        box('er-panel er-scroll er-undo',...rows.map(r=>h('label',{key:r.id,className:'er-row'},
          select&&h('input',{type:'checkbox','aria-label':'撤回'+r.name,checked:checked.has(r.id),disabled:!r.eligible,onChange:e=>{
            const next=new Set(checked);e.target.checked?next.add(r.id):next.delete(r.id);change(next)
          }}),h('strong',null,r.name),hint(names[r.kind]||r.kind),space(),h('span',{className:r.eligible?'':'er-blocked'},r.reason)))),
        box('er-row er-footer',h('b',null,'已选 '+checked.size+' 项'),eligible.length<rows.length&&hint((rows.length-eligible.length)+' 项受保护'),space(),
          btn('取消',close),btn(select?'预览撤回':rows.every(r=>r.reopen)?'确认重新复核':'确认撤回',submit,true,!checked.size||busy||session.recovery))))
  }
  if(session.log||session.report)return panel(recover,reportView(ctx,session,onSource,refresh,withdraw))
  const options=batchOptions(session)
  const controls=box('er-row er-top',h('h3',null,'物品预览'),
    options.length>0&&picker('提取批次',session.active||options[0][0],options,batchId=>onRefresh({batchId}),busy),
    slot&&hint('来自 '+slot.batch.docIds.length+' 份文档'),space(),
    withdraw&&slot?.rows.some(r=>r.status==='finished'&&slot.destinations.get(r.id)?.importBatch===slot.batch.id)&&withdraw.buttons(slot.batch.id),
    btn('AI 协作',()=>ctx.navigate('collaboration'),false,busy),
    btn('导入记录',()=>{session.log=true;refresh()}))
  if(!slot)return panel(controls,recover,box('er-blank er-panel',hint(session.loading?'正在核对提取结果…':'还没有可复核的结果。'),
    btn('去写文档',()=>onSource()),btn('刷新批次',()=>onRefresh(),true,busy)))
  const summary=reviewSummary(slot)
  const {visible,matches,rows}=summary
  const focused=visible.find(r=>r.id===slot.focus)||visible[0]
  const set=patch=>{Object.assign(slot,patch);refresh()}
  const clearFilters=()=>set({query:'',filter:'all',kind:'',folded:new Set()})
  const filters=box('er-row er-filters',
    ...Object.entries({...labels,checkEffects:'效果核对'}).map(([key,label])=>{
      const count=matches.filter(r=>matchesFilter(r,key)).length
      if(!count&&slot.filter!==key&&['finished','design','blocked','keep','checkEffects','evidence'].includes(key))return null
      return h('button',{type:'button',key,'aria-pressed':slot.filter===key,onClick:()=>set({filter:key})},key!=='all'&&h('i',{className:'er-'+key}),label,' ',count)
    }),space(),
    picker('按类别筛选',slot.kind,[['','所有类别'],...Array.from(new Set(rows.map(r=>displayGroup(r.item))),k=>[k,groupName(k)])],kind=>set({kind})),
    h('input',{type:'search','aria-label':'搜索物品',placeholder:'搜索名称或描述',value:slot.query,onChange:e=>set({query:e.target.value})}),
    (slot.query||slot.kind||slot.filter!=='all')&&btn('查看全部',clearFilters))
  return panel(controls,recover,
    slot.batch.historyOnly&&hint('此批次只保留历史记录，不能用于当前写入。请在文档中重新核对识别范围。'),
    !!slot.batch.warnings?.length&&h('details',{className:'er-notes'},h('summary',null,'解析提示 · '+slot.batch.warnings.length),...slot.batch.warnings.map((text,i)=>h('p',{key:i},text))),
    filters,box('er-split',h(RowList,{slot,summary,refresh}),
      h(Detail,{row:focused,session,slot,onRefresh,onSource,ctx,refresh,withdraw})),
    h(Footer,{slot,summary,onApply,disabled:busy||session.recovery||session.stale,clearFilters}))
}
