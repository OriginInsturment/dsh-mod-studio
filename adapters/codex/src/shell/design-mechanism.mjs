import {useEffect,useState} from 'react'
import {mechanismTarget,checkMechanismTarget} from '../../../../design.js'
import {box,row,space,hint,btn,input,select} from './design-ui.mjs'
import {studioElement as h} from '../client-bridge.mjs'

const SUBTYPES={system:'系统 / 体系',resource:'资源',pipeline:'结算管线',contract:'接口契约',rule:'判定规则',flow:'流程 / 状态机',type:'类型',section:'设计段落'}
const subtypeLabel=value=>SUBTYPES[value]||value||'机制'
const cloneSymbols=symbols=>({
  types:(symbols?.types||[]).slice(0,24).map(entry=>({kind:entry.kind,name:entry.name})),
  methods:(symbols?.methods||[]).slice(0,40).map(entry=>({name:entry.name,returnType:entry.returnType,parameters:entry.parameters})),
  properties:(symbols?.properties||[]).slice(0,24).map(entry=>({name:entry.name,type:entry.type})),
  fields:(symbols?.fields||[]).slice(0,24).map(entry=>({name:entry.name,type:entry.type})),
  events:(symbols?.events||[]).slice(0,24),
  pseudocode:(symbols?.pseudocode||[]).slice(0,24).map(entry=>({name:entry.name,parameters:entry.parameters})),
  dependencies:(symbols?.dependencies||[]).slice(0,16),
})
export function mechanismItem(doc,mechanism,files=[]){
  const excerpt=String(mechanism.excerpt||'')
  return {
    id:doc.id+'-'+mechanism.id,
    docId:doc.id,
    name:mechanism.name,
    kind:'mechanism',
    line:mechanism.line,
    excerpt:excerpt.length>3000?excerpt.slice(0,3000):excerpt,
    status:'人工实现',
    subtype:mechanism.subtype,
    className:mechanism.className,
    summary:String(mechanism.summary||'').slice(0,300),
    files,
    steps:(mechanism.steps||[]).slice(0,12),
    symbols:cloneSymbols(mechanism.symbols),
  }
}
function symbolLine(mechanism){
  const symbols=mechanism.symbols||{}
  const parts=[]
  if(symbols.types?.length)parts.push(symbols.types.length+' 类型')
  if(symbols.methods?.length)parts.push(symbols.methods.length+' 方法')
  if(symbols.pseudocode?.length)parts.push(symbols.pseudocode.length+' 伪代码')
  if(symbols.properties?.length||symbols.fields?.length)parts.push((symbols.properties?.length||0)+(symbols.fields?.length||0)+' 成员')
  if(!parts.length&&mechanism.steps?.length)parts.push(mechanism.steps.length+' 步骤')
  return parts.join(' · ')||'仅叙述'
}

export function proposedTarget(state,item,overrides={}){
  const edits=typeof overrides==='string'?{className:overrides}:overrides
  const layout=state?.project?.layout?.modules?.mechanisms
  const target=mechanismTarget(item||{},state?.project,state?.designFiles,edits.directory??layout?.dir)
  if(layout?.ns&&target.directory===layout.dir)target.namespace=layout.ns
  return {...target,...edits}
}
export function TargetFields({state,item,changes={},edit,prefix=''}) {
  const target=proposedTarget(state,item,changes)
  const directories=new Set([target.directory,'Scripts/Mechanisms','Scripts'])
  let error=''
  for(const {path} of state?.designFiles||[]){
    const parts=path.split('/')
    if(parts[0]!=='Scripts')continue
    for(let i=2;i<parts.length;i++){
      const directory=parts.slice(0,i).join('/')
      try{checkMechanismTarget({directory,className:'Target',namespace:'Mod'});directories.add(directory)}catch{}
    }
  }
  try{checkMechanismTarget(target)}catch(e){error=e.message}
  const label=(key,text,maxLength)=>h('label',null,text,input(prefix+text,target[key],v=>edit({[key]:v}),{maxLength}))
  return h('div',{className:'mechanism-target'},
    label('className','机制类名',80),label('namespace','命名空间',160),
    h('label',null,'目标目录',select(prefix+'目标目录',target.directory,[...directories],directory=>edit({directory}))),
    h('code',null,target.directory+'/'+target.className+'.cs'),
    error&&h('small',{role:'alert'},error))
}
function Skeleton({ctx,entry,onWritten,onBack,notify}){
  const [changes,edit]=useState({})
  const {className,namespace,directory}=proposedTarget(ctx.state,entry.mechanism,changes)
  const [plan,set]=useState(null),[busy,lock]=useState(false)
  async function preview(){
    if(busy)return
    lock(true)
    try{set(await ctx.api('mechanism-plan',{projectRoot:ctx.state.root,mechanism:entry.mechanism,className,namespace,directory}))}
    catch(error){set(null);notify(error.message)}finally{lock(false)}
  }
  async function write(){
    if(busy||!plan||plan.exists)return
    lock(true)
    try{
      const result=await ctx.api('mechanism-write',{projectRoot:ctx.state.root,mechanism:entry.mechanism,className,namespace,directory,confirm:true})
      await onWritten(entry,result.path||plan.path)
      notify('已写入 '+(result.path||plan.path)+'；这是待补实现的骨架，尚未编译验证。')
      onBack()
    }catch(error){notify(error.message)}finally{lock(false)}
  }
  return box('dd-mech-skeleton',
    h('h3',null,'生成 C# 机制骨架'),
    hint('骨架只包含设计原文写明的类型、方法与事件；方法体抛出 NotImplementedException，不替设计补逻辑。'),
    h('fieldset',{disabled:busy},h(TargetFields,{state:ctx.state,item:entry.mechanism,changes,edit:delta=>{edit({...changes,...delta});set(null)}})),
    row(btn('预览骨架',preview,true,busy),space(),plan&&!plan.exists&&btn('写入工程',write,true,busy),plan&&plan.exists&&btn('换个类名再预览',()=>set(null)),
      plan?.exists&&hint(plan.path+' 已存在：创作台不会覆盖已有文件。')),
    plan&&box('dd-mech-plan',h('code',null,plan.path),...(plan.warnings||[]).map((text,index)=>hint(text))),
    plan&&h('pre',{className:'dd-mech-code'},plan.content),
    !plan&&hint('先预览再写入。目标目录必须是工程内的相对目录；写入的是新文件。'),
    row(btn('返回机制列表',onBack,false,busy)))
}

export function MechanismDialog({ctx,docs,items,onSave,onClose,notify}){
  const [result,set]=useState(null),[selected,setSelected]=useState([]),[saved,setSaved]=useState([])
  const [active,setActive]=useState(null),[open,setOpen]=useState(null),[busy,lock]=useState(false)
  useEffect(()=>{
    let live=true
    ;(async()=>{
      const entries=[],errors=[]
      for(const doc of docs){
        try{
          const parsed=await ctx.api('parse-mechanisms',{projectRoot:ctx.state.root,text:doc.content,title:doc.title})
          for(const mechanism of parsed.mechanisms||[])entries.push({docId:doc.id,docTitle:doc.title,doc,mechanism})
        }catch(error){errors.push(doc.title+'：'+error.message)}
      }
      if(!live)return
      set({entries,errors})
      setSelected(entries.filter(entry=>entry.mechanism.symbols?.types?.length||entry.mechanism.symbols?.methods?.length||entry.mechanism.symbols?.pseudocode?.length).map(entry=>entry.docId+'|'+entry.mechanism.id))
    })()
    return ()=>{live=false}
  },[docs])
  const keyOf=entry=>entry.docId+'|'+entry.mechanism.id
  const existing=new Set(items.filter(item=>item.kind==='mechanism').map(item=>item.docId+'\n'+item.name))
  const entries=result?.entries||[]
  function toggle(key){
    setSelected(list=>list.includes(key)?list.filter(value=>value!==key):[...list,key])
  }
  function saveSelected(){
    const chosen=entries.filter(entry=>selected.includes(keyOf(entry)))
    const created=chosen.filter(entry=>!existing.has(entry.docId+'\n'+entry.mechanism.name)&&!items.some(item=>item.id===entry.doc.id+'-'+entry.mechanism.id))
      .map(entry=>mechanismItem(entry.doc,entry.mechanism))
    if(!created.length){notify('勾选的机制条目都已保存。');return}
    onSave({items:[...items,...created]})
    setSaved(list=>[...list,...created.map(item=>item.docId+'\n'+item.name)])
    notify('已保存 '+created.length+' 个机制条目；可在「代码结构」里关联文件或生成骨架。')
  }
  async function written(entry,file){
    const item=items.find(entryItem=>entryItem.kind==='mechanism'&&entryItem.docId===entry.docId&&entryItem.name===entry.mechanism.name)
    if(item){
      if((item.files||[]).includes(file))return
      onSave({items:items.map(entryItem=>entryItem===item?{...entryItem,files:[...new Set([...(entryItem.files||[]),file])]}:entryItem)})
      return
    }
    onSave({items:[...items,mechanismItem(entry.doc,entry.mechanism,[file])]})
    setSaved(list=>[...list,entry.docId+'\n'+entry.mechanism.name])
  }
  if(active)return h(ctx.Modal,{title:'机制骨架 · '+active.mechanism.name,onClose:()=>setActive(null)},
    h(Skeleton,{ctx,entry:active,onWritten:written,onBack:()=>setActive(null),notify}))
  const tools=box('dd-mech-tools',
    h('div',null,h('b',null,'机制解析'),hint(docs.length+' 个设计文档 · '+(result?(entries.length+' 个机制段落'):'正在解析…')),
      result&&!entries.length&&hint('没有识别到机制段落：请用编号或 Markdown 标题分段，并写明类、方法、字段或伪代码。')),
    space(),btn('全部选择',()=>setSelected(entries.map(keyOf)),false,busy),btn('清除选择',()=>setSelected([]),false,busy))
  return h(ctx.Modal,{title:'机制解析与骨架',onClose:()=>{if(!busy)onClose()}},
    h('div',{className:'dd-mech'},
      tools,
      ...(result?.errors||[]).map((error,index)=>h('p',{key:index,role:'alert',className:'cs-alert'},error)),
      !result&&h('p',{className:'ms2-hint'},'正在读取并解析设计文档…'),
      result&&entries.length>0&&h('div',{className:'dd-mech-list'},entries.map(entry=>{
        const mechanism=entry.mechanism
        const key=keyOf(entry),isSaved=saved.includes(entry.docId+'\n'+mechanism.name)||existing.has(entry.docId+'\n'+mechanism.name)
        return h('div',{key:entry.docId+'-'+mechanism.id,className:'dd-mech-row'+(selected.includes(key)?' on':'')+(open===key?' open':'')},
          h('label',{className:'dd-mech-head'},
            h('input',{type:'checkbox',checked:selected.includes(key),disabled:busy,onChange:()=>toggle(key),'aria-label':'选择机制 '+mechanism.name}),
            h('span',{className:'dd-mech-name'},mechanism.name,h('small',null,subtypeLabel(mechanism.subtype))),
            h('span',{className:'dd-mech-src'},entry.docTitle+' · 第 '+mechanism.line+' 行'),
            h('span',{className:'dd-mech-symbols'},symbolLine(mechanism)),
            isSaved&&h('span',{className:'dd-mech-saved'},'已保存')),
          h('div',{className:'dd-mech-actions'},
            mechanism.title&&mechanism.title!==mechanism.name&&hint(mechanism.title),
            space(),btn(open===key?'收起原文':'查看原文',()=>setOpen(open===key?null:key)),
            btn('生成 C# 骨架…',()=>{setActive(entry)},false,busy)),
          open===key&&h('pre',{className:'dd-mech-excerpt'},mechanism.excerpt))
      })),
      result&&entries.length>0&&h('p',{className:'ms2-hint'},'勾选的机制会作为「机制」条目保存：可在设计文档里定位原文，也可在「代码结构」里关联已有代码文件。'),
      h('div',{className:'cs-row'},h('button',{type:'button',className:'btn',disabled:busy,onClick:()=>{if(!busy)onClose()}},'取消'),space(),
        h('button',{type:'button',className:'btn ac',disabled:busy||!selected.length,onClick:saveSelected},'保存勾选的机制条目（'+selected.length+'）'))))
}
