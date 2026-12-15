import {Fragment,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {studioElement as h} from '../client-bridge.mjs'
import {btn,hint} from './content-ui.mjs'
import {names} from './design-model.mjs'
import {ImplementationDiff} from './implementation.mjs'
import {GroupReceipt,checkGroupReceipt} from './proposal-review.mjs'
import {balanceValue} from '../field-sync.mjs'

const tabs={sync:'字段同步',balance:'批量平衡',settings:'同步设置',history:'字段历史'}
const modes={off:'关闭',suggest:'建议',auto:'自动'}
const status={conflict:'冲突',suggest:'建议',draft:'可自动同步',same:'一致',off:'关闭'}
const origins={base:'基线',doc:'设计',form:'内容页',code:'代码'}
const operations={add:'加减',multiply:'乘以',set:'设为'}
const rounding={round:'四舍五入',floor:'向下取整',ceil:'向上取整'}
const compile={passed:'隔离编译通过',skipped:'未隔离编译',failed:'隔离编译失败'}
const note=text=>h('p',{className:'impl-note'},text)
const value=v=>v==null?'—':String(v)
const title=r=>r.name+' · '+r.label
const path=file=>file?.replaceAll('\\','/').replace(/^\.\//,'')
const options=(label,v,list,change,disabled=false)=>h('select',{'aria-label':label,value:v,disabled,onChange:e=>change(e.target.value)},
  Object.entries(list).map(([key,name])=>h('option',{key,value:key},name)))
const label=(name,body)=>h('label',{className:'impl-field'},name,body)
const updateNotes=(text,edit)=>label('更新说明',h('textarea',{'aria-label':'更新说明',value:text??'',maxLength:8000,rows:4,onChange:e=>edit(e.target.value)}))
const edited=(r,c)=>c?.source==='manual'?c.value:Object.hasOwn(origins,c?.source)?r[c.source]:undefined
const off=r=>r.mode==='off'||r.action==='off'
const choice=(r,choices)=>choices[r.id]??{source:off(r)||r.action==='conflict'?'':Object.keys(origins).find(k=>r.value!=null&&r[k]===r.value)||'form'}

export function fieldRequest(kind,rows,choices,opts){
  if(!rows.length)throw Error('请勾选字段。')
  const ids=rows.map(r=>r.id)
  if(kind==='code'){
    const blocked=rows.find(r=>off(r)&&r.codeWritable&&choices[r.id]?.source!=='form')
    if(blocked)throw Error(title(blocked)+' 已关闭同步。要写入代码，请明确选择「内容页」作为来源。')
    return {ids}
  }
  if(kind==='balance'){
    const {operation,amount,rounding}=opts
    if(!String(amount).trim()||!Number.isFinite(Number(amount)))throw Error('请输入有效的调整数值。')
    return {balance:{ids,operation,amount:Number(amount),rounding}}
  }
  return {edits:rows.map(r=>{
    const v=edited(r,choice(r,choices)),n=Number(v)
    if(!r.editable||v==null||!String(v).trim()||!Number.isSafeInteger(n)||n<r.min||n>r.max)
      throw Error(title(r)+' 请选取来源或输入 '+r.min+' 至 '+r.max+' 的整数。')
    return {id:r.id,value:n}
  })}
}

// The displayed file, full source and rendered diff must describe the same edit.
function validDiff(c){
  const normalize=s=>s.replace(/^\uFEFF/,'').replaceAll('\r\n','\n')
  const source=skip=>c.diff.filter(d=>d.kind!==skip).map(d=>d.text).join('\n')
  return c.creating===false&&typeof c.before==='string'&&typeof c.after==='string'&&!!c.after.trim()&&
    typeof c.summary==='string'&&Array.isArray(c.notes)&&c.notes.every(n=>typeof n==='string')&&
    Array.isArray(c.diff)&&c.diff.length&&c.diff.every(d=>['same','add','remove'].includes(d?.kind)&&typeof d.text==='string'&&!/[\r\n]/.test(d.text))&&
    source('add')===normalize(c.before)&&source('remove')===normalize(c.after)
}
export function checkFieldPreview({token,changes,exceptions,compileStatus,diagnostics},rows,request){
  const fail=()=>{throw Error('预览内容与所选字段或文件不符，请重新读取。')}
  const scope=new Map(rows.map(r=>[r.id,r]))
  if(!Array.isArray(changes)||!Array.isArray(exceptions)||changes.length&&(!token||typeof token!=='string'))fail()
  for(const e of exceptions)if(!scope.delete(e.id)||typeof e.reason!=='string')fail()
  if(request.ids){
    if(!Object.hasOwn(compile,compileStatus)||!Array.isArray(diagnostics)||diagnostics.some(d=>typeof d!=='string'))fail()
    if([...scope.values()].some(r=>!r.codeWritable||!r.file))fail()
    const files=new Set([...scope.values()].map(r=>path(r.file)))
    for(const c of changes)if(!files.delete(path(c.file))||!validDiff(c))fail()
    if(files.size)fail()
  }else{
    const edits=new Map(request.edits?.map(e=>[e.id,e.value]))
    for(const c of changes){
      const r=scope.get(c.id)
      if(!r?.editable||r.form!==c.before||!Number.isSafeInteger(c.after)||c.after<r.min||c.after>r.max||
        request.edits&&edits.get(c.id)!==c.after||request.balance&&balanceValue(c.before,request.balance)!==c.after)fail()
      scope.delete(c.id)
    }
    if(scope.size)fail()
  }
}

export function FieldTable({rows,selected,choices,toggle,choose,balance}){
  if(!rows.length)return hint('当前范围没有可显示的字段。')
  return h('div',{className:'fs-table'},h('table',{'aria-label':'字段来源与状态'},
    h('thead',null,h('tr',null,...['选择','条目 / 字段',...Object.values(origins),'状态',balance?'允许范围':'合并到本地稿'].map(k=>h('th',{key:k},k)))),
    h('tbody',null,rows.map(r=>{
      const c=choice(r,choices)
      const sources=Object.fromEntries(Object.entries(origins).filter(([key])=>r[key]!=null))
      return h('tr',{key:r.id,'data-action':r.action},
        h('td',null,h('input',{type:'checkbox','aria-label':'选择 '+title(r),checked:selected.has(r.id),
          disabled:!r.editable&&!r.codeWritable,onChange:e=>toggle(r.id,e.target.checked)})),
        h('th',{scope:'row',title:r.file},title(r),h('small',null,(names[r.kind]||r.kind)+' · '+r.className)),
        ...Object.keys(origins).map(k=>h('td',{key:k},value(r[k]))),
        h('td',null,h('b',null,status[r.action]),h('small',null,r.reason||('模式 · '+modes[r.mode])),
          r.codeWritable&&h('small',null,'可写代码')),
        h('td',null,!r.editable?'只读':balance?r.min+' ～ '+r.max:h(Fragment,null,
          options('采用来源 '+title(r),c.source,{'':'请选择',...sources,manual:'手动合并'},source=>choose(r.id,{source,value:''})),
          c.source==='manual'&&h('input',{type:'number','aria-label':'合并值 '+title(r),value:c.value,min:r.min,max:r.max,step:1,
            onChange:e=>choose(r.id,{...c,value:e.target.value})}))))
    }))))
}

// Newest first. Index history.length denotes the snapshot before the oldest retained entry.
export function versionChanges(history,from,to){
  const snapshot=i=>i===history.length?history.at(-1)?.initial:history[i]?.snapshot
  const first=snapshot(from),last=snapshot(to)
  if(Array.isArray(first)&&Array.isArray(last)){
    const start=new Map(first.map(r=>[r.id,r])),end=new Map(last.map(r=>[r.id,r]))
    const changes=[]
    for(const id of new Set([...start.keys(),...end.keys()])){
      const a=start.get(id),b=end.get(id)
      const {name,label}=b??a
      if(a?.form!==b?.form)changes.push({id,name,label,before:a?.form,after:b?.form})
    }
    return changes
  }
  // Older entries stored individual changes only.
  const merged=new Map()
  for(const row of history.slice(Math.min(from,to),Math.max(from,to)).reverse()){
    for(const c of row.changes){
      const before=merged.get(c.id)?.before??c.before
      merged.set(c.id,{...c,before})
    }
  }
  return [...merged.values()].filter(c=>c.before!==c.after).map(c=>from>to?c:{...c,before:c.after,after:c.before})
}
function changesView(changes){
  if(!changes.length)return hint('没有数值变化。')
  return h('ul',{className:'fs-changes'},changes.map(c=>h('li',{key:c.id},title(c),
    h('strong',null,c.before===undefined?'新增 · '+c.after:c.after===undefined?'移除 · '+c.before:
      value(c.before)+' → '+value(c.after)+(c.before===c.after?' · 确认基线':'')))))
}
const changeNote=c=>c.before===undefined?'新增 '+title(c)+'，数值为 '+c.after+'。':
  c.after===undefined?'移除 '+title(c)+'，原值为 '+c.before+'。':title(c)+' 从 '+c.before+' 调整为 '+c.after+'。'
export function FieldHistory({history,from,to,notes,edit,compare,save,undo}){
  if(!history.length)return hint('暂无本地稿字段历史。')
  const versions=history.map((r,i)=>'#'+(history.length-i)+' · '+r.version+' · '+new Date(r.at).toLocaleString())
  const changes=versionChanges(history,from,to),record=history[to]
  return h(Fragment,null,
    h('div',{className:'impl-controls'},
      label('起始版本',options('起始版本',from,[...versions,'最早记录之前'],v=>compare(+v,to))),
      label('目标版本',options('目标版本',to,versions,v=>compare(from,+v)))),
    hint('两个版本间的净变化 · '+changes.length+' 项'),changesView(changes),
    updateNotes(notes,edit),
    h('div',{className:'fs-tools'},
      btn('生成更新说明',()=>edit(changes.map(changeNote).join('\n')),'tiny',{disabled:!changes.length}),
      btn('保存说明到目标版本',()=>save(record.id,notes),'tiny accent',{disabled:notes===record.notes||notes.length>8000})),
    h('div',{className:'impl-info'},h('b',null,'目标版本的单次记录'),
      btn('撤销这次修改',()=>undo(record),'tiny',{disabled:!record.canUndo})),
    changesView(record.changes),!record.canUndo&&hint('该记录暂不允许撤销。'))
}

export function FieldPreview({preview,notes,edit}){
  const {changes,exceptions=[],kind,request,compileStatus,diagnostics=[]}=preview
  const b=request?.balance
  return h(Fragment,null,
    kind==='code'?h(Fragment,null,
      note('仅将所选字段已保存的内容页值写入正式代码。直接修改生成文件可能触发手写冲突。撤销请前往「AI 实现计划 → 写入历史」。'),
      h('section',{className:compileStatus==='failed'?'impl-alert':'impl-note'},
        h('b',null,compile[compileStatus]),diagnostics.map((d,i)=>h('p',{key:i},d)))):
    kind==='auto'?note('全工程自动同步 · 包含筛选之外符合自动条件的所有字段。只更新以下本地稿。'):
    kind==='undo'?note('将恢复该次修改前的本地值。引用或最新值发生变化时将停止撤销。'):
    note('仅更新本地稿和基线，不写入正式代码。'+(b?' 已选 '+b.ids.length+' 项 · '+operations[b.operation]+' '+b.amount+' · '+rounding[b.rounding]:'')),
    exceptions.length>0&&h('section',{className:'impl-alert'},h('strong',null,'例外 · '+exceptions.length+' 项不处理'),
      exceptions.map(e=>h('p',{key:e.id},title(e)+' · '+e.reason))),
    h('b',null,'本次变更 · '+changes.length+(kind==='code'?' 个文件':' 个字段')),
    kind==='code'?changes.map(c=>h('section',{className:'batch-section',key:c.file},
      h('strong',null,c.file),h(ImplementationDiff,{proposal:c}))):changesView(changes),
    ['sync','balance'].includes(kind)&&changes.length>0&&updateNotes(notes,edit))
}

const identity=ctx=>JSON.stringify([ctx.state.root,ctx.state.project?.modId])
export function FieldSync({ctx,initial='sync',file,uid}){
  const [open,show]=useState(null)
  const key=JSON.stringify([identity(ctx),uid,file])
  const dialog=open===key&&h(FieldDialog,{key,ctx,initial,file,uid,close:()=>show(null)})
  const root=typeof document!=='undefined'&&document.getElementById('studio')
  return h(Fragment,null,
    btn(tabs[initial],()=>show(key),'tiny',{disabled:!!ctx.busy||!ctx.state.project?.modId}),
    dialog&&root?createPortal(dialog,root):dialog)
}

function FieldDialog({ctx,initial,file,uid,close}){
  const projectRoot=ctx.state.root,modId=ctx.state.project.modId
  const panel=useRef(null),active=useRef(false),running=useRef(false),refresh=useRef(false)
  const [data,load]=useState(null),[busy,lock]=useState(false),[error,warn]=useState(''),[message,tell]=useState('')
  const [tab,switchTo]=useState(initial),[filters,filter]=useState({search:'',key:'',kind:'',action:'',uid,file:uid?null:file})
  const [selected,select]=useState(new Set()),[choices,change]=useState({})
  const [balance,adjust]=useState({operation:'add',amount:'',rounding:'round'})
  const [settings,configure]=useState({})
  const [preview,review]=useState(null),[receipt,finish]=useState(null)
  const [range,compare]=useState({from:1,to:0,notes:''}),[notes,edit]=useState('')
  const rows=data?.rows||[],revision=data?.revision
  const visible=rows.filter(r=>(!filters.file||path(r.file)===path(filters.file))&&
    ['key','kind','action','uid'].every(k=>!filters[k]||filters[k]===r[k])&&
    [r.name,r.className,r.file,r.label].join(' ').toLowerCase().includes(filters.search.trim().toLowerCase()))
  const picked=visible.filter(r=>selected.has(r.id))
  const automatic=rows.filter(r=>r.action==='draft'&&r.mode==='auto'&&r.editable&&r.unique&&!r.external)
  const current=()=>active.current&&ctx.isCurrentProject?.()!==false
  const disabled=busy||!!ctx.busy
  const call=(action,body)=>ctx.api('entry-fields-'+action,{projectRoot,modId,...body})
  useLayoutEffect(()=>{
    active.current=true
    const backdrop=panel.current?.closest('.ms2-modalBackdrop')
    const focus=panel.current?.ownerDocument.activeElement
    const siblings=backdrop?[...backdrop.parentElement.children].filter(n=>n!==backdrop&&!n.inert):[]
    for(const n of siblings)n.inert=true
    panel.current?.focus({preventScroll:true})
    return ()=>{
      active.current=false
      for(const n of siblings)n.inert=false
      if(focus?.isConnected)focus.focus({preventScroll:true})
    }
  },[])
  useLayoutEffect(()=>{
    const body=panel.current?.querySelector('.impl-content')
    if(body)body.scrollTop=0
  },[tab,preview,receipt])
  async function run(work){
    if(running.current||!current())return
    running.current=true;lock(true);warn('');tell('')
    try{await work()}
    catch(e){if(current())warn(e.message)}
    finally{running.current=false;if(active.current)lock(false)}
  }
  function reset(result,id){
    const to=Math.max(0,result.history.findIndex(r=>r.id===id))
    compare({from:to+1,to,notes:result.history[to]?.notes??''})
    configure(result.modes)
    load(result);change({});select(new Set());review(null);finish(null)
  }
  function read(){
    return run(async()=>{
      const result=await call('read',{})
      if(current())reset(result)
    })
  }
  useEffect(()=>{
    const timer=setTimeout(read,0)
    return ()=>clearTimeout(timer)
  },[])
  async function prepare(){
    if(ctx.scopedDirty?.length)throw Error('仍有未保存的编辑，请先保存或撤销，再重新读取字段。')
    if(await ctx.beforeChange?.()===false||!current()||await ctx.flushDrafts?.()===false)
      throw Error('无法保存当前草稿，请先核对。')
  }
  function inspect(kind){
    return run(async()=>{
      const request=fieldRequest(kind,picked,choices,balance)
      await prepare()
      if(!current())return
      const result=await call(kind==='code'?'code-preview':'preview',{revision,...request})
      if(!current())return
      checkFieldPreview(result,picked,request)
      edit(result.notes??'')
      review({...result,kind,request})
    })
  }
  function write(action,body){
    return run(async()=>{
      await prepare()
      if(!current())return
      const code=action==='code-apply'
      try{
        const result=await call(action,body)
        if(!current())return
        if(code){
          checkGroupReceipt({action:'apply',job:{jobId:preview.token,proposal:preview}},result)
          refresh.current=true
          review(null);finish(result)
          return
        }
        const state=result.state
        if(state&&(state.project?.root!==projectRoot||state.project.modId!==modId||!state.drafts))
          throw Error('返回的工程或预设不符。')
        reset(result,action==='notes'?body.id:null)
        tell({settings:'已保存同步设置',notes:'已保存更新说明',undo:'已撤销所选记录',apply:'已更新本地稿',auto:'已完成自动同步'}[action])
        if(state){
          ctx.acceptProject(state,state.drafts)
          ctx.refreshPending?.(n=>n+1)
        }
      }catch(e){
        if(current()){
          review(null);load(null)
          if(code)refresh.current=true
          throw Error(e.message+' 请先核对'+(code?'「AI 实现计划 → 写入历史」':'本地稿和字段历史')+'，不会自动重试。')
        }
      }
    })
  }
  function dismiss(){
    if(running.current)return
    const scan=refresh.current&&current()
    close()
    if(scan){
      ctx.refreshPending?.(n=>n+1)
      ctx.rescan?.()
    }
  }
  function confirm(){
    if(preview.kind==='undo')return write('undo',{revision,id:preview.id,confirm:true})
    if(preview.kind==='auto')return write('auto',{revision,confirm:true})
    if(preview.kind==='code'){
      if(['passed','skipped'].includes(preview.compileStatus))return write('code-apply',{token:preview.token,confirm:true})
      return
    }
    return write('apply',{token:preview.token,confirm:true,notes})
  }
  function toggle(id,on){
    const next=new Set(selected)
    if(on)next.add(id)
    else next.delete(id)
    select(next)
  }
  function setFilter(patch){
    filter({...filters,...patch})
    select(new Set())
  }
  const filterBy=(key,text,items)=>options(text,filters[key],{'':text,...items},v=>setFilter({[key]:v}))
  const byField=Object.fromEntries(rows.map(r=>[r.key,r.label]))
  const byKind=Object.fromEntries(rows.map(r=>[r.kind,names[r.kind]||r.kind]))
  const command=(name,fn,accent=false,blocked=false)=>btn(name,fn,accent?'accent':'',{disabled:disabled||blocked})
  const editable=!!data&&!preview&&!receipt
  const balancing=tab==='balance',listing=tab==='sync'||balancing
  const merge=preview?.kind==='balance'||preview?.kind==='sync'
  const actionName={code:'确认写入正式代码',undo:'确认撤销',auto:'确认同步到本地稿'}[preview?.kind]||'确认更新本地稿'
  return h(ctx.Modal,{title:'字段同步与维护 · '+modId+(data?.version?' · '+data.version:''),wide:true,onClose:dismiss},
    h('div',{className:'impl-panel batch-panel fs-panel',ref:panel,tabIndex:-1},
      editable&&h('div',{className:'fs-tabs',role:'group','aria-label':'字段维护'},
        Object.entries(tabs).map(([key,text])=>btn(text,()=>{
          if(key==='sync'&&tab!=='sync')select(new Set(picked.filter(r=>!off(r)).map(r=>r.id)))
          switchTo(key);tell('');warn('')
        },'tiny',
          {key,disabled,'aria-pressed':tab===key}))),
      h('div',{className:'impl-content'},
        receipt?h(Fragment,null,h(GroupReceipt,{result:receipt}),note('查看或撤销代码写入请前往「AI 实现计划 → 写入历史」。')):
        preview?h('fieldset',{disabled},h(FieldPreview,{preview,notes,edit})):
        !data?hint(error?'请核对后重新读取。':'正在读取本地字段…'):
        h('fieldset',{disabled},
          tab==='settings'?h(Fragment,null,
            note('自动模式仅适用于来源唯一、没有冲突的普通数值。点击「同步到本地稿」并确认后生效。外部引用和复杂效果只给建议。'),
            h('div',{className:'fs-settings'},Object.entries(settings).map(([key,mode])=>h('label',{key},
              h('span',null,byField[key]||key,h('small',null,key)),options('同步模式 '+key,mode,modes,v=>configure({...settings,[key]:v})))))):
          tab==='history'?h(FieldHistory,{history:data.history,...range,edit:notes=>compare({...range,notes}),
            compare:(from,to)=>compare({from,to,notes:to===range.to?range.notes:data.history[to].notes??''}),
            save:(id,notes)=>write('notes',{revision,id,notes}),
            undo:r=>review({kind:'undo',id:r.id,changes:r.changes.map(c=>({...c,before:c.after,after:c.before}))})}):
          h(Fragment,null,
            h('div',{className:'fs-tools'},
              h('input',{type:'search','aria-label':'搜索字段',placeholder:'搜索名称、类名或文件',value:filters.search,onChange:e=>setFilter({search:e.target.value})}),
              filterBy('kind','全部类型',byKind),filterBy('key','全部字段',byField),filterBy('action','全部状态',status),
              btn('全选当前范围',()=>select(new Set(visible.filter(r=>(r.editable||r.codeWritable)&&(balancing||!off(r))).map(r=>r.id))),'tiny'),
              btn('清空选择',()=>select(new Set()),'tiny')),
            filters.file&&h('div',{className:'fs-tools'},h('code',null,filters.file),btn('查看所有文件',()=>setFilter({file:null}),'tiny')),
            filters.uid&&h('div',{className:'fs-tools'},'当前条目 · '+(rows.find(r=>r.uid===filters.uid)?.name||filters.uid),
              btn('查看全部条目',()=>setFilter({uid:null}),'tiny')),
            balancing?h('div',{className:'fs-tools'},
              h('strong',null,'按已保存的内容页数值调整'),
              options('调整方式',balance.operation,operations,v=>adjust({...balance,operation:v})),
              h('input',{type:'number',step:'any',value:balance.amount,'aria-label':'调整数值',placeholder:'减法请填负数',onChange:e=>adjust({...balance,amount:e.target.value})}),
              options('取整规则',balance.rounding,rounding,v=>adjust({...balance,rounding:v}))):
            hint('合并时采用所选来源。写入代码只使用已保存的内容页值。更改筛选会清空勾选。'),
            h(FieldTable,{rows:visible,selected,choices,toggle,balance:balancing,
              choose:(id,c)=>{change({...choices,[id]:c});toggle(id,true)}})))),
      error&&h('div',{role:'alert',className:'impl-alert'},error),
      h('div',{className:'impl-footer'},
        h('span',{role:'status'},busy?'正在处理…':message||(editable&&listing?'已选 '+picked.length+' / '+visible.length+' 项':'')),
        btn('关闭',dismiss,'',{disabled:busy}),
        !preview&&!receipt&&command('重新读取',read),
        preview&&command('返回修改',()=>{review(null);warn('')}),
        preview?.changes.length>0&&command(actionName,confirm,true,preview.compileStatus==='failed'||merge&&notes.length>8000),
        editable&&tab==='settings'&&command('保存同步设置',()=>write('settings',{revision,modes:settings}),true),
        editable&&tab==='sync'&&command('同步到本地稿 · 全工程 '+automatic.length,()=>review({kind:'auto',
          changes:automatic.map(r=>({id:r.id,name:r.name,label:r.label,before:r.form,after:r.value}))}),false,!automatic.length),
        editable&&tab==='sync'&&command('预览代码写入',()=>inspect('code'),false,!picked.some(r=>r.codeWritable)),
        editable&&listing&&command(balancing?'预览批量平衡':'预览合并',()=>inspect(tab),true,!picked.some(r=>r.editable)))))
}
