import {useEffect,useRef,useState,Fragment} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {btn,hint,bar,field,input,area} from './content-ui.mjs'
import {CardRevision} from './card-revision.mjs'
import {LogicEditor} from './logic-editor.mjs'

export async function entryCall(ctx,ref,action,body={}){
  const current=()=>ctx.isCurrentProject?.()!==false
  if(!current())throw Error('工程已切换。')
  const result=await ctx.api(action,{...body,projectRoot:ctx.state.root,modId:ctx.state.project.modId,ref})
  if(!current())throw Error('工程已切换，未载入旧结果。')
  return result
}
async function commit(ctx,entry,action,body){
  await ctx.beforeChange?.()
  const result=await entryCall(ctx,entry,action,{...body,confirm:true})
  return result
}
async function refresh(ctx,result,design){
  if(design)await ctx.reloadEntryDesign?.()
  if(ctx.isCurrentProject?.()===false)return
  const next=result.state
  // Updating the scan must not activate another character or reload older drafts.
  if(next?.project?.root===ctx.state.root&&next.project.modId===ctx.state.project.modId){
    if(ctx.setState)ctx.setState(next)
    else ctx.acceptProject?.(next,ctx.drafts)
    ctx.refreshPending?.(x=>x+1)
  }else if(!design)await ctx.rescan?.()
}
export function editValues(fields,input){
  const values={}
  for(const f of fields){
    if(f.readOnly||!Object.hasOwn(input,f.key))continue
    let v=input[f.key]
    // A user can deliberately keep the old final value after changing the
    // base. Omitting it would silently preserve the old increment instead.
    const base=f.key.startsWith('Upgrade')&&fields.find(b=>b.key===f.key.slice(7)&&!b.readOnly)
    const explicit=base&&Object.hasOwn(input,base.key)&&Number(input[base.key])!==base.value
    if(!explicit&&String(v)===String(f.value??''))continue
    if(f.type==='number'){
      if(!String(v).trim()||!Number.isFinite(Number(v)))throw Error((f.label||'数值')+'不能为空且必须是有效数字。')
      v=Number(v)
      if(!explicit&&v===f.value)continue
    }
    values[f.key]=v
  }
  return values
}
function control(f,v,change,busy){
  const props={disabled:busy,'aria-label':f.label,className:'ms2-input',value:v??'',onChange:e=>change(e.target.value)}
  return h('div',{key:f.key,className:'entry-field'},
    h('label',null,f.label,
      f.readOnly?h('span',null,(v??'未知')+' · 只读 · '+(f.reason||'无法证明唯一归属')):
      f.type==='select'?h('select',props,(f.options||[]).map(x=>h('option',{key:x,value:x},x))):
      f.type==='textarea'?h('textarea',{...props,rows:7}):h('input',{...props,type:f.type==='number'?'number':'text',step:f.type==='number'?'any':undefined})),
    h('small',null,[f.file,f.line&&'第 '+f.line+' 行',!f.readOnly&&f.reason].filter(Boolean).join(' · ')||'来源未知'))
}
function useBuffer(ctx,entry,mode){
  // Local to this app session; not a preset, project file, or material for AI.
  const [cache]=useState(()=>ctx.view?(ctx.view.entryBuffers??=new Map()):new Map())
  const identity=mode==='source'||mode==='logic'?{...entry,name:undefined}:entry
  const key=JSON.stringify([ctx.state.root,ctx.state.project.modId,identity,mode])
  return {get:()=>cache.get(key),put:data=>cache.set(key,data),clear:()=>cache.delete(key)}
}
export function EntryEditor(props){
  const [code,selectCode]=useState(false)
  const {entry,mode}=props
  const mayEdit=mode==='source'&&!['keywords','tips'].includes(entry.kind)&&entry.file?.toLowerCase().endsWith('.cs')
  const active=mayEdit&&code?'logic':mode
  if(active==='source'&&entry.kind==='cards'&&props.card)
    return h(CardRevision,{...props,key:JSON.stringify([props.ctx.state.root,props.ctx.state.project.modId,entry.file,entry.namespace,entry.className]),
      switchMode:mayEdit?()=>selectCode(true):null,entryCall,commit,refresh,editValues})
  return h(BoundEditor,{...props,key:JSON.stringify([props.ctx.state.root,props.ctx.state.project.modId,entry.kind,entry.file,
    entry.designId,entry.className,entry.key,entry.uid,active]),mode:active,switchMode:mayEdit?()=>selectCode(!code):null})
}
function BoundEditor({ctx,entry,mode,type,close,card,keywordIndex,renderPage,switchMode}){
  const design=mode==='design',scope=design?'设计':entry.kind==='cards'?'本卡':'本条目'
  const [record,set]=useState(null),[values,change]=useState({}),[diff,show]=useState(null)
  const [error,warn]=useState(''),[notice,say]=useState(''),[confirm,ask]=useState('')
  const [busy,lock]=useState(false),[stale,block]=useState(false)
  const live=useRef(false),guard=useRef(false),cache=useBuffer(ctx,entry,mode)
  const call=(name,body)=>entryCall(ctx,entry,name,body)
  const fields=record?.fields||[]
  const unbound=mode==='logic'&&stale?Object.keys(values).filter(k=>!fields.some(f=>f.key===k)):[]
  const editable=fields.some(f=>!f.readOnly)
  const dirty=fields.some(f=>!f.readOnly&&Object.hasOwn(values,f.key)&&String(values[f.key])!==String(f.value??''))
  async function run(work){
    if(guard.current)return
    guard.current=true;lock(true);warn('');ask('')
    try{await work()}catch(e){if(live.current){warn(e.message);show(null)}}
    finally{guard.current=false;if(live.current)lock(false)}
  }
  async function read(message=''){
    const data=await call('entry-read',{mode})
    if(!live.current)return
    const draft=cache.get(),old=!!draft&&draft.revision!==data.revision
    block(old);set(data);change(draft?.values||{});show(null)
    say(message||(old?'原文件已变化，草稿保留。请核对新原值后重新预览。':draft?'已恢复本条目草稿。':''))
  }
  useEffect(()=>{live.current=true;run(()=>read());return()=>{live.current=false}},[])
  function update(key,value){
    const next={...values,[key]:value}
    change(next);show(null);warn('');ask('')
    cache.put({revision:record.revision,values:next})
  }
  function preview(){
    return run(async()=>{
      const delta=editValues(fields,values)
      if(!Object.keys(delta).length)throw Error('没有实际变化。')
      const result=await call('entry-preview',{mode,revision:record.revision,values:delta})
      if(!live.current)return
      if(!result.token||!result.changes?.length)throw Error('未生成可确认的差异。')
      show(result);say('')
    })
  }
  function apply(action,body){
    return run(async()=>{
      show(null)
      const submitted=cache.get()
      const result=await commit(ctx,entry,action,body)
      if(cache.get()===submitted)cache.clear()
      if(!live.current)return refresh(ctx,result,design)
      change({});set(null)
      const text=action==='entry-undo'?'已撤销上次修改。':action==='entry-recover'?'已恢复。':design?'仅修改了设计文档，待重新识别。':'已修改原文件。'
      say(text)
      try{await read(text)}finally{await refresh(ctx,result,design)}
    })
  }
  const recovery=record?.recoveryId,undo=record?.undoId
  const back=()=>{if(!busy)close()}
  const fullCard=mode==='logic'
  const status=h('div',{className:'entry-stack'},
      !fullCard&&!renderPage&&mode!=='logic'&&h('b',null,design?'仅修改设计文档 · 保存后待重新识别':'编辑原文件 · '+(entry.file||entry.key)),
      entry.kind==='monsterRule'&&hint('影响范围：此通用规则适用的全部怪物，不是单个怪物。'),
      mode==='source'&&!record?.warnings?.length&&hint('文案与效果独立保存，请核对显示数值、占位符和实际效果。'),
      mode==='source'&&fields.some(f=>f.key.startsWith('locale:'))&&hint('原文件编辑须保留现有标签和占位符。新增文字样式请在预设中操作。'),
      notice&&h('p',{role:'status'},notice),
      error&&h('p',{role:'alert'},error),
      (record?.warnings||[]).map((w,i)=>h('small',{key:i},w)),
      !record&&!busy&&design&&btn('返回原文手动选择',()=>ctx.navigate('design',{id:entry.docId,section:entry.designId})),
      !record&&busy&&hint('正在核对原文…'),
      !fullCard&&!renderPage&&mode!=='logic'&&!diff&&fields.map(f=>control(f,values[f.key]??f.value,v=>update(f.key,v),busy||!!recovery||stale)),
      stale&&h(Fragment,null,
        fields.filter(f=>Object.hasOwn(values,f.key)).map(f=>h('small',{key:f.key},f.label+' · 当前原值：'+(f.value??'未知'))),
        unbound.length?h(Fragment,null,
          hint('以下代码段已改名或移除，旧稿不会自动套用。请先复制需要保留的内容。'),
          unbound.map(key=>h('section',{key,className:'entry-diff'},h('b',null,key),h('pre',null,values[key]))),
          btn('放弃失去关联的草稿',()=>{
            const next=Object.fromEntries(Object.entries(values).filter(([key])=>!unbound.includes(key)))
            change(next);cache.put({...cache.get(),values:next})
          },'',{disabled:busy})):
          btn('已核对，继续修改',()=>{block(false);cache.put({revision:record.revision,values});say('')},'',{disabled:busy})),
      diff&&h(Fragment,null,
        h('b',null,'核对差异 · '+scope),
        (diff.fieldChanges||[]).filter(d=>!diff.warnings?.some(w=>w.startsWith(d.label+'：'))).map((d,i)=>h('div',{key:i},d.label+'：'+d.before+' → '+d.after)),
        (diff.warnings||[]).map((w,i)=>h('small',{key:i},w)),
        diff.changes.map((d,i)=>h('section',{key:i,className:'entry-diff'},
          h('b',null,[d.label,d.file,d.line&&'第 '+d.line+' 行'].filter(Boolean).join(' · ')),
          h('pre',null,'− '+d.before),h('pre',null,'+ '+d.after)))),
      confirm&&bar(hint(confirm==='undo'?'仅撤销上次修改，不覆盖后续人工改动。':'恢复未完成的写入，先核对当前版本。'),
        btn('取消',()=>ask('')),btn(confirm==='undo'?'确认撤销':'确认恢复',()=>confirm==='undo'?apply('entry-undo',{undoId:undo}):apply('entry-recover',{recoveryId:recovery}),'danger')))
  const actions=h('fieldset',{className:'ct-bar',disabled:busy},
        btn(dirty?'保留草稿并返回':fullCard||renderPage?'← 返回库':'返回',back),
        switchMode&&!diff&&!confirm&&btn(mode==='logic'?'可视化编辑':'内嵌源码',switchMode,'',{disabled:!!recovery,title:dirty?'保留当前草稿，切换时读取已保存版本。':'在表单和 C# 源码间切换'}),
        (dirty||stale)&&btn('放弃修改',()=>{cache.clear();close()}),
        !diff&&error&&btn('重新读取',()=>run(()=>read())),
        !confirm&&!diff&&(recovery?btn('恢复未完成写入',()=>ask('recover')):undo&&!dirty&&btn('撤销上次修改',()=>ask('undo'))),
        diff?bar(btn('返回修改',()=>show(null)),btn(design?'确认保存设计':'确认修改'+scope,()=>apply('entry-apply',{token:diff.token}),'accent')):
          editable&&!recovery&&btn('预览'+scope+'修改',preview,'accent',{disabled:!dirty||stale}))
  const model={ctx,entry,mode,type,fields,values,update,status,actions,diff,disabled:busy||!!recovery||stale||!!confirm||!!diff}
  if(mode==='logic')return h(LogicEditor,model)
  if(renderPage)return renderPage(model)
  return h(ctx.Modal,{title:'编辑'+type+' · '+entry.name,onClose:back,wide:true},
    h('div',{className:'entry-stack'},status,actions))
}
export function DesignCopy({ctx,entry,excerpt,close,renderPage}){
  const cache=useBuffer(ctx,entry,'copy')
  const [value,set]=useState(()=>cache.get()||{title:entry.name+' 副本',content:excerpt||entry.name})
  const [error,warn]=useState(''),[busy,lock]=useState(false)
  const change=patch=>{const next={...value,...patch};cache.put(next);set(next)}
  async function save(){
    if(busy)return
    lock(true)
    try{
      const result=await commit(ctx,entry,'entry-design-copy',value)
      cache.clear()
      await refresh(ctx,result,true)
      if(ctx.isCurrentProject?.()!==false){close();ctx.navigate('design',{id:result.docId})}
    }catch(e){warn(e.message)}finally{lock(false)}
  }
  const status=h('div',{className:'entry-stack'},hint('只带入设计文案，不复制手写逻辑、文件关联或识别状态。'),
    error&&h('p',{role:'alert'},error))
  const actions=bar(btn('放弃新建',()=>{cache.clear();close()},'',{disabled:busy}),
    btn('保存为新设计文档',save,'accent',{disabled:busy||!value.title.trim()||!value.content.trim()}))
  if(renderPage)return renderPage({ctx,entry,value,change,actions,status,disabled:busy})
  return h(ctx.Modal,{title:'以此新建 · 独立设计文档',onClose:()=>{if(!busy)close()}},
    h('fieldset',{disabled:busy,className:'entry-stack'},status,
      field('标题',input(value.title,title=>change({title}))),field('正文',area(value.content,content=>change({content}))),actions))
}
