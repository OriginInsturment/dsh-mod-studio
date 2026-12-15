import {Fragment,useLayoutEffect,useRef,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {btn,hint,bar} from './content-ui.mjs'
import {sourceUid,sourceBuffer} from './card-revision-id.mjs'
import {manualChanges,revisionFields,revisionDirectFields,revisionDirty,revisionOmitted} from './card-revision-model.mjs'
import {SourceCardEditor} from './source-card.mjs'
import {mergeEvidence} from './card-merge-evidence.mjs'
import {ImplementationAction} from './implementation.mjs'
import {FieldSync} from './field-sync.mjs'

const own=(obj,key)=>Object.hasOwn(obj,key)
const pretty=v=>v==null||v===''?'（空）':typeof v==='object'?JSON.stringify(v,null,2):String(v)
const changedKeys=(fields,values)=>Object.keys(values).filter(k=>{
  const field=fields.find(f=>f.key===k)
  return !field||revisionDirty([field],{[k]:values[k]})
})
export function planRevision(card,fields,values,editValues){
  const manual=manualChanges(card,fields,values)
  const eligible=revisionDirectFields(fields,values)
  const direct=editValues(eligible.filter(f=>!f.manual&&!manual.some(m=>m.key===f.key)),values)
  const omitted=revisionOmitted(fields,values)
  const keep=Object.fromEntries(manual.map(m=>[m.key,values[m.key]]))
  for(const key of changedKeys(fields,values)){
    if(own(direct,key)||omitted.has(key))continue
    keep[key]=values[key]
    if(!manual.some(m=>m.key===key)){
      const field=fields.find(f=>f.key===key)
      manual.push({key,label:field?.label||key,before:field?.value,after:values[key],guide:field?.guide||'原绑定已变化，请核对原文件与相关引用。'})
    }
  }
  return {direct,manual,keep}
}
export function CardRevision({ctx,entry,card,close,switchMode,type,keywordIndex,entryCall,commit,refresh,editValues}){
  const {edits,state:{project}}=ctx
  const uid=sourceUid(project.modId,entry),id=sourceBuffer(project.modId,entry)
  const record=()=>edits?.list().find(r=>r.id===id)
  const [read,setRead]=useState(null),[values,setValues]=useState({}),[preview,show]=useState(null)
  const [busy,lock]=useState(true),[notice,say]=useState(''),[problem,warn]=useState('')
  const [confirm,ask]=useState(''),[stale,block]=useState(false)
  const live=useRef(false),guard=useRef(false),writer=useRef()
  const current=()=>live.current&&ctx.isCurrentProject?.()!==false
  const fields=revisionFields(card,read?.fields||[])
  const hasValues=Object.keys(values).length>0
  const dirty=read&&hasValues&&!!changedKeys(fields,values).length
  const inFlight=edits?.status(id)
  const call=(action,body)=>entryCall(ctx,entry,action,{mode:'source',...body})
  async function load(message=''){
    let data
    try{data=await call('entry-read',{})}
    catch(e){
      if(!current())return
      data={fields:[],revision:null,warnings:['未能定位独立字段，本次仅保存修改稿。'+e.message]}
    }
    if(!current())return
    const draft=record(),old=!!draft&&draft.baseline!==data.revision
    setRead(data);setValues(draft?.value.values||{});block(old);show(null)
    say(message||(old?'原件有变化。请对照当前值后再预览。':draft?'已恢复原卡修改稿。':''))
  }
  async function run(work){
    if(guard.current)return
    guard.current=true;lock(true);warn('');ask('')
    try{await work()}catch(e){if(current()){warn(e.message);show(null)}}
    finally{guard.current=false;if(current())lock(false)}
  }
  useLayoutEffect(()=>{
    live.current=true
    writer.current=edits?.register({id,kind:'cards',dirty:()=>false})
    run(()=>load())
    return ()=>{live.current=false;writer.current?.release()}
  },[])
  function store(next,base){
    if(!current()||!writer.current)throw Error('暂存服务未就绪，请重新打开卡牌。')
    writer.current.change({uid,sourceCard:true,values:next,
      title:'原卡 · '+(card.title||entry.name||entry.className)},base)
  }
  function update(key,value){
    if(!read||busy||preview||stale||!current())return
    const next={...values,[key]:value}
    warn('');say('');setValues(next)
    try{store(next,read.revision)}catch(e){warn(e.message)}
  }
  async function ensureSaved(){
    if(!record())store(values,read.revision)
    if(edits.status(id)==='error'&&!await edits.retry(id))throw Error('保存修改稿失败，请核对是否有其他窗口修改。')
    await edits.flush()
    await edits.reloadSource(id)
  }
  async function clear(row){
    if(row&&!await writer.current.clear(row.rev))throw Error('修改稿有更新或未能清除，请核对后重试。')
  }
  async function review(){
    await ensureSaved()
    if(!current())return
    const plan=planRevision(card,fields,values,editValues)
    const direct=Object.keys(plan.direct)
    let result={changes:[],warnings:[]}
    if(direct.length){
      result=await call('entry-preview',{revision:read.revision,values:plan.direct})
      if(!result.token||!result.changes?.length)throw Error('未生成可确认的原文件差异。')
    }else if(!plan.manual.length)throw Error('没有需要保存的变化。')
    if(current()&&plan.manual.length&&entry.file){
      try{
        const {text}=await ctx.api('project-file-read',{projectRoot:ctx.state.root,path:entry.file})
        if(typeof text==='string')plan.manual=mergeEvidence(entry.file,text,fields,plan.manual)
      }catch{plan.unavailable=true}
    }
    if(current()){show({...plan,...result});say('')}
  }
  async function apply(action,body){
    await edits.flush()
    if(record())await edits.reloadSource(id)
    if(!current())return
    const row=record()
    const remaining=action==='entry-apply'?preview.keep:values
    const result=await commit(ctx,entry,action,body)
    if(!current())return refresh(ctx,result,false)
    show(null)
    const keep=Object.keys(remaining).length>0
    const text=action==='entry-undo'?'已撤销上次修改。':action==='entry-recover'?'已恢复。':'已修改原文件。'
    say(text);setValues(remaining)
    try{
      if(record()!==row)throw Error('文件已更新，修改稿已变化，请重新打开核对。')
      const updated=await call('entry-read',{})
      if(!current())return
      setRead(updated)
      if(keep){
        store(remaining,updated.revision)
        await edits.flush()
        if(current())say(text+' 需手动合并的修改仍保留在本卡修改稿。')
      }else await clear(row)
    }catch(e){
      if(current()){block(true);warn(text+' 请重新加载并核对修改稿：'+e.message)}
    }finally{await refresh(ctx,result,false)}
  }
  const undo=read?.undoId,recovery=read?.recoveryId
  const back=()=>{if(!busy)close()}
  const canWrite=!!preview?.token
  const orphan=Object.keys(values).filter(key=>!fields.some(f=>f.key===key))
  const actions=h('fieldset',{className:'ct-bar',disabled:busy},
    btn(hasValues?'保留草稿并返回':'← 返回库',back),
    !confirm&&!preview&&switchMode&&btn('内嵌源码',switchMode,'',{disabled:!!recovery,title:'保留修改稿，打开已保存的实现文件'}),
    !preview&&!confirm&&!recovery&&(read||problem)&&btn('重新读取',()=>run(()=>load()),'tiny',{title:'重新核对原文件'}),
    !preview&&!confirm&&(recovery?btn('恢复未完成写入',()=>ask('recover')):undo&&btn('撤销上次修改',()=>ask('undo'))),
    !confirm&&!preview&&hasValues&&btn('放弃修改稿',()=>ask('discard'),'danger'),
    preview?bar(btn('返回修改',()=>show(null)),canWrite&&
      btn(preview.manual.length?'确认写回可直接修改项':'确认修改本卡',()=>run(()=>apply('entry-apply',{token:preview.token})),'accent')):
    !confirm&&!recovery&&read&&bar(
      btn('保存修改稿',()=>run(async()=>{
        await ensureSaved()
        if(current())say('修改稿已保存在本机。没有更改原文件或新增预设。')
      }),'',{disabled:!hasValues||stale}),
      btn('预览本卡修改',()=>run(review),'accent',{disabled:!dirty||stale})))
  const status=h('div',{className:'entry-stack'},
    !preview&&!notice&&hint('修改自动存为本卡修改稿。标有“手动合并”的字段不会直接写入原文件。'),
    notice&&h('p',{role:'status'},notice),
    problem&&h('p',{role:'alert'},problem),
    inFlight==='saving'&&hint('正在保存修改稿…'),
    inFlight==='error'&&h('p',{role:'alert'},'暂存失败。请保留此页，核对其他窗口后重试。'),
    !preview&&!notice&&inFlight==='saved'&&hasValues&&hint('本卡修改稿已暂存'),
    !read&&busy&&hint('正在核对原卡…'),
    (read?.warnings||[]).map((w,i)=>h('small',{key:i},w.replaceAll('原文件只读','可保存修改稿，但暂不能直接写回'))),
    !busy&&hasValues&&(inFlight==='error'||problem)&&!confirm&&btn('载入最新稿',()=>ask('reload'),'tiny'),
    confirm==='reload'&&bar(hint('放弃本窗口未保存的输入，并载入最新稿？不会删除磁盘上的修改稿。'),
      btn('取消',()=>ask('')),btn('放弃本窗口输入并载入',()=>run(async()=>{
        await edits.reloadSource(id,true);await load('已载入本机最新记录。')
      }),'danger')),
    stale&&h(Fragment,null,
      ...fields.filter(f=>own(values,f.key)).map(f=>h('small',{key:f.key},f.label+' · 当前原值：'+pretty(f.value))),
      ...orphan.map(k=>h('pre',{key:k},k+' · 原绑定已变化：'+pretty(values[k]))),
      btn('已核对，继续修改',()=>run(async()=>{
        store(values,read.revision);await edits.flush();block(false);say('')
      }),'',{disabled:busy||!!recovery})),
    confirm&&confirm!=='reload'&&bar(hint(confirm==='discard'?'仅清除此卡的修改稿，不更改原文件。':confirm==='undo'?'撤销最近一次原文件写入，保留当前修改稿。':'核对并恢复未完成的写入。'),
      btn('取消',()=>ask('')),
      btn(confirm==='discard'?'确认放弃修改稿':confirm==='undo'?'确认撤销':'确认恢复',()=>run(async()=>{
        if(confirm==='discard'){await clear(record());if(current())close()}
        else if(confirm==='undo')await apply('entry-undo',{undoId:undo})
        else await apply('entry-recover',{recoveryId:recovery})
      }),'danger')),
    preview&&h(RevisionPreview,{ctx,entry,preview,busy,onChanged:()=>run(()=>load())}))
  return h(SourceCardEditor,{ctx,entry,type,card,keywordIndex,fields:read&&!recovery?fields:[],values,update,
    disabled:busy||!read||!!recovery||stale||!!confirm||!!preview,status,actions,diff:preview})
}
function RevisionPreview({ctx,entry,preview,busy,onChanged}){
  const related=ctx.designWorkspace?.items?.filter(i=>i.files?.some(f=>f.replaceAll('\\','/')===entry.file?.replaceAll('\\','/')))
  return h('div',{className:'cr-plan'},
    h('h3',null,'可直接写回 · '+Object.keys(preview.direct).length+' 项'),
    !preview.token&&hint('没有可直接写入的改动，本次只保留修改稿。'),
    ...preview.warnings.map((text,i)=>h('small',{key:i},text)),
    ...(preview.fieldChanges||[]).filter(d=>!preview.warnings.some(w=>w.startsWith(d.label+'：'))).map((d,i)=>h('div',{key:'change'+i},d.label+'：'+pretty(d.before)+' → '+pretty(d.after))),
    ...preview.changes.map((d,i)=>h('section',{key:'direct'+i,className:'entry-diff'},
      h('b',null,d.file+' · 第 '+d.line+' 行'),h('pre',null,'− '+d.before),h('pre',null,'+ '+d.after))),
    h('h3',null,'需手动合并 · '+preview.manual.length+' 项'),
    ctx.implementationEnabled&&h(FieldSync,{ctx,file:entry.file}),
    ctx.desktopAI&&ctx.implementationEnabled&&related?.length===1&&bar(
      btn('查看联动预览',()=>ctx.navigate('code',{section:'rules',ruleItem:related[0].id,batch:true}),'tiny',{disabled:busy}),
      hint('使用已保存的规则和文件，当前修改稿不会随提案写入。')),
    preview.manual.length>0&&hint('以下改动不会自动写入。可以在「内嵌源码」或工程编辑器中合并。'),
    preview.manual.length>0&&ctx.implementationEnabled&&/\.cs$/i.test(entry.file)&&
      bar(h(ImplementationAction,{ctx,disabled:busy,onChanged,target:{
        mode:'source',file:entry.file,context:preview.manual.map(d=>d.label+'：'+pretty(d.before)+' → '+pretty(d.after)).join('\n')}}),
        hint('仅参考手动项和已保存的源码。若还要改普通数值，请先确认写回可直接修改项。')),
    ...preview.manual.map(d=>h('section',{key:d.key,className:'entry-diff'},
      h('b',null,d.label),h('pre',null,'− '+pretty(d.before)),h('pre',null,'+ '+pretty(d.after)),hint(d.guide),
      d.evidence&&h('details',null,h('summary',null,'查看原卡相关代码'),h('code',null,d.evidence)))),
    preview.unavailable&&hint('暂时无法读取原卡代码片段，请按上面的文件位置核对。'))
}
