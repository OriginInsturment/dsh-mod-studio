import {Fragment,useReducer,useRef,useLayoutEffect,useEffect} from 'react'
import {labels as contentLabels} from './content-catalog.mjs'
import {resolveRow,pendingFields} from './review-model.mjs'
import {names,displayGroup,groupName,sourceStatus} from './design-model.mjs'
import {h,box,btn,space,hint,source,stamp} from './design-ui.mjs'
import {relicEvidence} from './relic-evidence.mjs'

const labels={all:'全部',new:'新增',change:'有更新',pending:'待补全',conflict:'有冲突',same:'无变化',finished:'已导入',design:'仅设计',blocked:'需核对',keep:'待确认保留'}
const actions={create:'新增',update:'更新',pending:'待补全',design:'仅设计',keep:'保留现值',skip:'跳过',failed:'失败'}
const writable=new Set(['create','update','pending','design'])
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
  if(!rows.some(x=>x.id===slot.focus))slot.focus=rows.find(x=>x.status==='conflict')?.id||rows[0]?.id
  if(history)session.history=history
  slot.destinations=new Map()
  for(const report of session.history){
    for(const item of report.results){
      const original=batch.origins?.[item.id]?.batchId||batch.id
      if((item.origin?.batchId||report.batchId)===original&&!slot.destinations.has(item.id)&&(item.uid||item.pendingId))slot.destinations.set(item.id,item)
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
export function chooseReview(slot,id,{mode,field,choice,checked}){
  if(checked===false){
    slot.unchecked.add(id)
    return
  }
  slot.unchecked.delete(id)
  if(mode)slot.choices.set(id,{mode})
  if(field){
    const last=slot.choices.get(id)
    const choices=last?.mode&&last.mode!=='auto'
      ?Object.fromEntries(slot.rows.find(r=>r.id===id).fields.filter(f=>f.provided).map(f=>[f.key,last.mode]))
      :last?.choices
    slot.choices.set(id,{mode:'auto',choices:{...choices,[field]:choice}})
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
    else if(result.action==='update')status='change'
    else if(result.action==='skip'&&status!=='same')status='blocked'
  }
  const eligible=!readOnly.has(row.status)&&!result.conflicts.length
  const enabled=eligible&&writable.has(result.action)
  const selected=!slot.unchecked.has(id)&&(enabled||eligible&&status==='keep')
  const pendingId=slot.pending.find(p=>p.id===row.targetUid||p.designId===row.designId)?.id
  const target=slot.destinations.get(id)
  return {...row,originalStatus:row.status,status,result,decision,enabled,selected,pendingId,
    destinationUid:target?.uid||target?.pendingId||row.targetUid}
}
const matchesFilter=(row,key)=>key==='all'||row.status===key||key==='pending'&&row.pendingId||
  key==='checkEffects'&&row.checks?.length
export function reviewSummary(slot){
  const rows=slot.rows.map(row=>outcome(row,slot))
  const query=slot.query.trim().toLowerCase()
  const matches=rows.filter(r=>(!slot.kind||displayGroup(r.item)===slot.kind)&&
    (!query||[r.name,names[r.kind],r.item.excerpt,r.item.subtype,r.item.candidate?.preset?.description].join(' ').toLowerCase().includes(query)))
  const visible=matches.filter(r=>matchesFilter(r,slot.filter))
  const chosen=rows.filter(r=>r.selected)
  const keep=chosen.filter(r=>r.status==='keep').length
  const shown=new Set(visible.map(r=>r.id))
  const outside=chosen.filter(r=>!shown.has(r.id)).length
  return {rows,matches,visible,keep,outside,count:chosen.length-keep,decisions:chosen.map(r=>r.decision),
    pending:chosen.filter(r=>r.status==='pending').length}
}

export function reviewDestination({kind,uid,pendingId,designId,action},pending){
  if(['failed','skip'].includes(action))return null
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

function reportView(ctx,session,onSource,refresh){
  const reports=session.report?[session.report]:session.history
  return box('er-report',box('er-row',h('h3',null,session.report?'导入结果':'导入记录'),space(),
    session.report&&btn('导入记录',()=>{session.report=null;session.log=true;refresh()}),
    btn('继续复核',()=>{session.report=null;session.log=false;refresh()},true)),
    !reports.length&&hint('还没有导入记录。'),
    ...reports.map((report,n)=>h('section',{key:n},
      h('h4',null,stamp(report.createdAt),' · 共 '+report.results.length+' 项'),
      ...Object.entries(actions).map(([key,label])=>{
        const group=report.results.filter(x=>x.action===key)
        return group.length?h('div',{key,className:'er-group'},h('b',null,label+' '+group.length+' 项'),
          ...group.map(item=>h('div',{key:item.id,className:'er-row'},h('span',null,(names[item.kind]||'条目')+' · '+item.name),
            hint(item.reason||label),space(),jump(ctx,session,item,onSource)))):null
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
    const kind=b===page?'单篇复核':b.historyOnly?'历史只读':b.source==='model'?'AI 识别':b.source==='local'?'本地识别':b.source==='ai'?'历史 AI':'历史解析'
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
              box('er-title',h('b',null,row.name),h('small',null,row.item.subtype||row.reason||row.item.excerpt)),
              badge(row.status),h('span',{'aria-hidden':true},'›')))))
      })))
}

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
    h('thead',null,h('tr',null,...['属性','上次提取','内容页现值','本次提取','导入结果'].map(x=>h('th',{key:x},x)))),
    h('tbody',null,...sorted.map(f=>{
      const display=(v,blank)=>f.key==='stages'&&Array.isArray(v)&&row.item.eventParts?
        v.map(s=>[s.title,s.description,...s.options.map(o=>[o.title,o.description,'→ '+(v.find(t=>t.id===o.target)?.title||'待定')].filter(Boolean).join(' '))].filter(Boolean).join('\n')).join('\n'):
        selectKeys.has(f.key)&&Object.hasOwn(options,v)?options[v]:value(v,blank)
      const picked=decision.choices?.[f.key]||(decision.mode==='auto'?null:decision.mode)||f.defaultChoice
      const conflict=result.conflicts.includes(f.label)
      const changed=editable&&f.provided&&JSON.stringify(f.current)!==JSON.stringify(f.incoming)
      function cell(choice,v){
        if(!changed)return display(v)
        const on=picked===choice
        return h('button',{type:'button','aria-pressed':on,'aria-label':f.label+'，'+(choice==='old'?'保留当前':'采用新版')+' '+display(v),
          onClick:()=>choose({field:f.key,choice})},on?'✓ ':'',display(v,'空白'))
      }
      return h('tr',{key:f.key,className:conflict?'er-risk':''},
        h('th',{scope:'row'},f.label,f.conflict&&editable&&h('small',null,conflict?'需选择':'已选择')),
        h('td',null,display(f.base,'无基线')),h('td',null,cell('old',f.current)),
        h('td',null,f.provided?cell('new',f.incoming):relic?.hints[f.key]?
          h(Fragment,null,relic.hints[f.key],h('small',null,'需复核')):'未提及'),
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

function Detail({row,session,slot,onRefresh,onSource,ctx,refresh}){
  const ref=useRef(null)
  useLayoutEffect(()=>{if(ref.current)ref.current.scrollTop=slot.rightTops.get(row?.id)||0},[slot,row?.id])
  if(!row)return box('er-panel er-blank',hint('选中左侧条目，查看导入内容。'))
  const {result,item,status,id}=row
  const checked=sourceStatus(session.w,item)
  const relic=checked==='已核对'?relicEvidence(item):undefined
  const editable=!!row.targetUid&&!['blocked','finished','design'].includes(row.originalStatus)
    &&row.fields.some(f=>f.provided&&JSON.stringify(f.current)!==JSON.stringify(f.incoming))
  const choose=options=>{chooseReview(slot,id,options);refresh()}
  const cancel=()=>{slot.choices.delete(id);choose({checked:false})}
  const pending=session.pending.find(p=>p.id===row.targetUid||p.designId===row.designId)
  const entry={kind:row.kind,uid:row.destinationUid,pendingId:pending?.id,designId:row.designId}
  const targets=row.targets||[]
  const oldTarget=Object.hasOwn(slot.targets,id)?slot.targets[id]:''
  return h('div',{className:'er-panel er-detail er-scroll',ref,onScroll:e=>{slot.rightTops.set(id,e.currentTarget.scrollTop)}},
    box('er-row',h('h3',null,row.name),badge(status),space(),
      (entry.uid||entry.pendingId||status==='finished')&&jump(ctx,session,entry,onSource,pending?'去补全':'查看当前条目')),
    hint([names[row.kind],item.subtype,row.destination&&'去向：'+row.destination].filter(Boolean).join(' · ')),
    slot.batch.source==='local'&&checked==='已核对'&&h(LocalNotes,{facts:item.facts}),
    slot.batch.source==='local'&&checked==='已核对'&&row.inferences?.length>0&&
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
    checked==='已核对'&&h(Fields,{row,choose,editable,ctx,relic}),
    item.generated&&hint('生成牌，仅保存设计，不进卡池。'),
    checked==='已核对'&&!row.fields.length&&item.details&&h('details',null,h('summary',null,'设计详情'),h('pre',null,value(item.details))),
    result.conflicts.length>0&&hint('请先选择：'+result.conflicts.join('、')),
    status==='pending'&&hint(result.missing.length?'待补全：'+result.missing.join('、')+'。补全前不参与生成。':'信息已齐，请前往内容页补全并保存。'),
    status==='keep'?hint('只记录本次决定和提取值，不改内容页。'):status==='pending'?null:
      (result.reason||status===row.originalStatus&&row.reason)&&hint(result.reason||row.reason),
    box('er-row er-result',row.enabled?h('label',null,h('input',{type:'checkbox',checked:row.selected,onChange:e=>choose({checked:e.target.checked})}),' 加入本次导入'):
      status==='keep'?btn('撤销保留',cancel):hint(labels[status]),space(),hint(actions[result.action])))
}

function Footer({summary,slot,onApply,disabled,clearFilters}){
  const {count,keep,pending,outside,decisions}=summary
  const title=keep&&!count?'确认保留 '+keep+' 项':'确认写入内容页'
  return box('er-row er-footer',
    h('b',null,'已选 '+count+' 项'),hint('待补全 '+pending+' 项'),
    keep>0&&h('span',null,(count?'同时记录保留 ':'待确认保留 ')+keep+' 项'),
    outside>0&&btn('筛选外 '+outside+' 项 · 查看全部',clearFilters),space(),
    hint(decisions.length?'关闭或重载面板后，未确认的选择不会保留。':'只更新内容页，不生成代码。'),
    btn(title,()=>onApply('review-apply',{token:slot.token,decisions,confirm:true}),true,disabled||!slot.token||!decisions.length))
}

export function ExtractionReview({ctx,session,onSource,onApply,onRefresh}){
  const [,refresh]=useReducer(n=>n+1,0)
  const slot=session.slots.get(session.active)
  useEffect(()=>{
    if(!ctx.reviewWarnings)return
    const key=JSON.stringify(['review',session.root])
    const unsaved=Array.from(session.slots.values()).some(s=>s.choices.size||reviewSummary(s).decisions.length)
    if(unsaved)ctx.reviewWarnings.add(key)
    else ctx.reviewWarnings.delete(key)
  })
  const busy=!!(ctx.busy||session.loading||session.saving)
  const lock=e=>{
    if(ctx.busy||session.saving){e.preventDefault();e.stopPropagation()}
  }
  const panel=(...children)=>h('fieldset',{className:'er',disabled:!!(ctx.busy||session.saving),
    onClickCapture:lock,onChangeCapture:lock},...children)
  const recover=session.recovery&&box('er-row er-recovery',hint('上次导入未完成。请先恢复，避免重复导入。'),
    btn('恢复上次导入',()=>onApply('review-recover',{confirm:true}),true,busy))
  if(session.log||session.report)return panel(recover,reportView(ctx,session,onSource,refresh))
  const options=batchOptions(session)
  const controls=box('er-row er-top',h('h3',null,'物品预览'),
    options.length>0&&picker('提取批次',session.active||options[0][0],options,batchId=>onRefresh({batchId}),busy),
    slot&&hint('来自 '+slot.batch.docIds.length+' 份文档'),space(),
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
      if(!count&&slot.filter!==key&&['finished','design','blocked','keep','checkEffects'].includes(key))return null
      return h('button',{type:'button',key,'aria-pressed':slot.filter===key,onClick:()=>set({filter:key})},key!=='all'&&h('i',{className:'er-'+key}),label,' ',count)
    }),space(),
    picker('按类别筛选',slot.kind,[['','所有类别'],...Array.from(new Set(rows.map(r=>displayGroup(r.item))),k=>[k,groupName(k)])],kind=>set({kind})),
    h('input',{type:'search','aria-label':'搜索物品',placeholder:'搜索名称或描述',value:slot.query,onChange:e=>set({query:e.target.value})}),
    (slot.query||slot.kind||slot.filter!=='all')&&btn('查看全部',clearFilters))
  return panel(controls,recover,
    slot.batch.historyOnly&&hint('此批次只保留历史记录，不能用于当前写入。请在文档中重新核对识别范围。'),
    !!slot.batch.warnings?.length&&h('details',{className:'er-notes'},h('summary',null,'解析提示 · '+slot.batch.warnings.length),...slot.batch.warnings.map((text,i)=>h('p',{key:i},text))),
    filters,box('er-split',h(RowList,{slot,summary,refresh}),
      h(Detail,{row:focused,session,slot,onRefresh,onSource,ctx,refresh})),
    h(Footer,{slot,summary,onApply,disabled:busy||session.recovery||session.stale,clearFilters}))
}
