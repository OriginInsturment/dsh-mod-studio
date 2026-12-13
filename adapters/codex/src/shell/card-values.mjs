import {Fragment,useEffect,useLayoutEffect,useMemo,useReducer,useRef,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {btn,hint,bar,input} from './content-ui.mjs'
import {ownsCard,presetValues,presetIssue,editValue,editDescription,valueTable,valuePayload,saveValues,valueSession,cacheValues,
  valueLabel,guardValuePreview,renderDetail,recordWrite,undoValues} from './card-values-model.mjs'

export function CardValuePreviewGuard({ctx}){
  const answer=useRef(null),[count,show]=useState(0)
  useLayoutEffect(()=>{
    const release=guardValuePreview(ctx,n=>new Promise(resolve=>{answer.current=resolve;show(n)}))
    return ()=>{release();answer.current?.(false)}
  },[ctx.edits,ctx.reviewWarnings,ctx.state.root,ctx.state.project?.modId])
  const decide=allow=>{answer.current?.(allow);answer.current=null;show(0)}
  if(!count)return null
  return h(ctx.Modal,{title:count+' 张卡的描述或数值尚未保存',onClose:()=>decide(false)},
    hint('本次预览不包含这些修改，也不会写回手写卡。要包含修改，请先在卡牌详情保存预设或预览并确认写回原卡。'),
    bar(btn('返回修改',()=>decide(false),'accent'),btn('仅预览已保存版本',()=>decide(true))))
}

const columns={before:'升级前',after:'升级后'}
function valueGrid(rows,disabled,change){
  return h('table',{className:'ct-valueGrid','aria-label':'动态变量'},
    h('thead',null,h('tr',null,h('th',{scope:'col'},'变量名'),h('th',{scope:'col'},columns.before),h('th',{scope:'col'},columns.after))),
    h('tbody',null,rows.map(row=>{
      const readonly=row.readonly||(row.derivedFrom?'随基数变化':'')
      const follows=row.linked&&!row.canSplit
      const note=readonly||(follows?'升级后跟随，无法安全新增升级语句。':'')
      const cell=key=>h('td',null,readonly||key==='after'&&follows?row[key]??'—':
        input(row[key],v=>change(row.id,key,v),{inputMode:'decimal',disabled,'aria-label':row.name+' · '+columns[key],'aria-invalid':!!row.error}))
      return h(Fragment,{key:row.id},h('tr',null,h('th',{scope:'row',title:row.name},valueLabel(row.name)),cell('before'),cell('after')),
        note&&h('tr',null,h('td',{colSpan:3},hint(note))))
    })))
}

function difference(file,data,{changes,textChanged,description},additions){
  return h('div',{className:'ct-valueDiff'},h('strong',null,'确认写回原卡？'),
    textChanged&&h(Fragment,null,h('code',null,data.localeFile),h('code',null,data.localeKey),
      h('strong',null,'原描述'),h('code',null,data.description),h('strong',null,'新描述'),h('code',null,description)),
    changes.length>0&&h('code',null,file),
    changes.map(c=>{
      const row=data.rows.find(x=>x.id===c.id)
      return h('div',{key:c.id},valueLabel(row.name)+' · '+Object.keys(columns).filter(k=>row[k]!==c[k]).map(k=>columns[k]+' '+row[k]+' → '+c[k]).join('，'))
    }),additions?.length>0&&h(Fragment,null,h('strong',null,'新增升级语句'),...additions.map((text,i)=>h('code',{key:i},text))))
}

function useDetailPreview(ctx,session,item,data,enabled){
  const [rendered,setRendered]=useState(null)
  useEffect(()=>{
    if(!enabled)return
    let live=true
    const timer=setTimeout(async()=>{
      try{
        const card=await renderDetail(ctx,session,item,data)
        if(live&&card)setRendered({data,card})
      }catch(error){if(live)setRendered({data,error:error.message})}
    },session.working?240:0)
    return ()=>{live=false;clearTimeout(timer)}
  },[session,item,data,enabled])
  if(!enabled)return {card:item}
  return rendered?.data===data?rendered:{pending:true}
}

export function CardValues({ctx,row,renderCard,actions}){
  const {draft,code,file}=row
  const [session]=useState(()=>valueSession(ctx,row))
  const [,redraw]=useReducer(n=>n+1,0)
  const [source,loaded]=useState(null),[readError,fail]=useState(''),[preview,review]=useState(null)
  const [undoChoice,askUndo]=useState(null)
  const generated=!draft&&(code?.isGenerated||ownsCard(ctx.state,file))
  const {target,working,busy,refresh}=session
  const [expanded,expand]=useState(!!working)
  const active=expanded||!!working
  // A save can outlive this selection. Notify only the mounted editor for this card.
  useLayoutEffect(()=>{session.notify=redraw;return ()=>{delete session.notify}},[session])
  useEffect(()=>{
    if(draft||generated||!active)return
    let live=true
    loaded(null);fail('');review(null);askUndo(null)
    ctx.api('card-values-read',target).then(result=>{
      if(live&&ctx.isCurrentProject?.()!==false)loaded(result)
    }).catch(error=>{if(live)fail(error.message)})
    return ()=>{live=false}
  },[target,!!draft,generated,refresh,ctx.state.scan?.scannedAt,active])

  const current=useMemo(()=>draft?presetValues(draft,ctx.contentTools.generateCardDescription):source,
    [draft,source,ctx.contentTools.generateCardDescription])
  const data=working||current
  const table=data?valueTable(data):{rows:[],dirty:false}
  const {rows,description,dirty,issue}=table
  const blocked=draft?presetIssue(ctx,row,data.revision):generated?'这是创作台生成的文件，请先恢复对应预设。':
    readError||(!current?'正在读取原卡…':data.revision!==current.revision?'原文件已变更，请撤销修改后重新核对。':'')
  const disabled=!!(busy||blocked||ctx.busy||undoChoice)
  const ready=dirty&&!issue&&!blocked
  const detail=useDetailPreview(ctx,session,draft||row.item,data,ready||!!draft&&!dirty)
  const editable=!blocked&&rows.some(r=>!r.readonly&&!r.derivedFrom)
  const canDescribe=typeof description==='string'&&!data.descriptionIssue
  function change(next){
    if(disabled)return
    cacheValues(ctx,session,next,valueTable(next).dirty)
    session.error='';review(null);redraw()
  }
  function reset(){
    cacheValues(ctx,session,null)
    session.error='';session.refresh=(refresh||0)+1
    review(null);redraw()
  }
  async function undo(){
    askUndo(null)
    try{await undoValues(ctx,session,undoChoice)}
    catch(error){session.error=error.message;session.notify?.()}
  }
  async function submit(){
    if(disabled||session.busy||!ready||ctx.isCurrentProject?.()===false)return
    session.busy=true;session.error='';redraw()
    try{
      if(draft){
        await saveValues(ctx,row,data)
        session.message='已保存本卡预设。请通过「预览并写入」更新代码。'
        cacheValues(ctx,session,null)
      }else if(!preview){
        const {token,additions}=await ctx.api('card-values-preview',valuePayload(target,data))
        if(ctx.isCurrentProject?.()!==false&&session.working===data)review({data,token,additions})
        return
      }else{
        const result=await ctx.api('card-values-apply',valuePayload(target,data,preview))
        recordWrite(ctx,session,result)
        review(null)
        if(ctx.isCurrentProject?.()!==false)await ctx.rescan()
      }
    }catch(error){session.error=error.message;review(null)}
    finally{session.busy=false;session.notify?.()}
  }
  return h(Fragment,null,renderCard(detail.card||row.item),actions,
    h('details',{className:'dsec ct-values',open:expanded,onToggle:e=>expand(e.currentTarget.open)},
    h('summary',null,'描述与动态变量',dirty&&h('small',null,' · 未保存')),
    expanded&&h('div',{className:'ct-valuesBody'},
    !dirty&&detail.error&&hint('卡图预览失败：'+detail.error),
    dirty&&h('div',{role:'status'},detail.pending?'正在更新详情卡图…':detail.error?'卡图预览失败：'+detail.error:
      ready?'修改仅在详情卡图中预览，尚未保存。':'详情卡图暂时显示已保存版本。'),
    blocked&&hint(blocked),readError&&btn('重新读取',()=>{session.refresh=(refresh||0)+1;redraw()},'tiny',{disabled:!!busy}),
    data&&h(Fragment,null,
      h('label',{className:'ct-description'},h('span',null,'卡牌描述'),
        h('textarea',{className:'ms2-input ms2-textarea',rows:4,value:description??row.item.description??'',
          disabled,readOnly:!canDescribe,'aria-invalid':!!table.textError,onChange:e=>change(editDescription(data,e.target.value))})),
      data.descriptionIssue?hint('描述只读：'+data.descriptionIssue):canDescribe&&hint(draft?
        '修改描述后将使用手填文本。保存预设后，再通过「预览并写入」同步。':'可保留 {Damage:diff()} 等占位符，与数值一起预览。确认写回后才更新卡牌库。'),
      h('h5',null,'动态变量')),
    !rows.length&&!blocked&&hint('本卡未声明动态数值。费用、关键词和写在代码里的常量不在此表中。'),
    rows.length>0&&valueGrid(rows,disabled,(...args)=>change(editValue(data,...args))),
    !draft&&rows.some(r=>r.readonly||r.derivedFrom||r.linked&&!r.canSplit)&&hint('需要改公式或条件分支？请用「编辑卡牌」→「内嵌源码」。'),
    !draft&&editable&&hint('只改声明和升级值，战斗中的额外计算不变。'),
    rows.some(r=>r.linked&&r.canSplit&&!r.readonly)&&hint('共用值默认联动，单独修改右列可拆分。'),
    (issue||session.error)&&h('div',{className:'ct-warning',role:'alert'},issue||session.error),
    !dirty&&session.message&&h('div',{role:'status'},session.message),
    preview&&!blocked&&difference(file,data,table,preview.additions),
    (working||editable||canDescribe)&&bar(
      btn('撤销修改',reset,'tiny',{disabled:!working||!!busy}),
      preview&&btn('取消预览',()=>review(null),'tiny',{disabled:!!busy}),
      btn(busy?'处理中…':draft?'保存本卡预设':preview?'确认写回原卡':'预览本卡修改',submit,'tiny accent',{disabled:disabled||!ready})),
    dirty&&hint('刷新页面会丢失未保存的描述和数值。'),
    !draft&&session.undoToken&&!dirty&&(undoChoice?h('div',{className:'ct-valueDiff'},
      h('strong',null,'撤回上次写入？'),hint('将恢复本卡上次写入前的文件。若文件已有其他修改，撤回将被拒绝。'),
      bar(btn('取消',()=>askUndo(null),'tiny'),btn('确认撤回',undo,'tiny danger',{disabled:!!(busy||ctx.busy)}))):
      bar(btn('撤回上次写入',()=>askUndo(session.undoToken),'tiny',{disabled:!!(busy||ctx.busy)}))))))
}
