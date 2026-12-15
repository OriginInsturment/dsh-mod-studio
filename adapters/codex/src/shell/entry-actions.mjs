import {Fragment,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {names} from './design-model.mjs'
import {btn,hint,bar} from './content-ui.mjs'
import {LocalEditor} from './local-editor.mjs'
import {EntryEditor,DesignCopy} from './entry-editor.mjs'
import {EntryReport} from './entry-report.mjs'
import {ImplementationAction} from './implementation.mjs'
import {DispatchDialog} from './collaboration.mjs'

// Only a scanner record or a confirmed implementation may supply a file.
// In particular, library row.file can be the *future* generator destination.
export function entryRef(kind,item,code,design,files,termKey){
  const paths=[...new Set((files||[code?.file]).filter(Boolean))]
  const file=paths.length===1?paths[0]:undefined
  return Object.fromEntries(Object.entries({
    kind,name:item.name||item.title||item.label||item.className||termKey,
    file,files:files?.length?paths:undefined,className:code?.className||code?.holder||item.className,
    namespace:code?.namespace,uid:item.uid,designId:design?.id,docId:design?.docId,
    key:termKey,subtype:design?.subtype
  }).filter(([,v])=>v!=null&&v!==''))
}
const designKinds=new Set(['mechanism','ancient','monster','monsterRule','orb'])
export function EntryActions(props){
  const {ctx,entry:original}=props
  // In the preset libraries and character sheet a design is a late-loaded
  // navigation hint, not the identity of a source edit, draft, or AI job.
  // The host resolves the actual comparison choices from saved evidence.
  const {designId,docId,subtype,...source}=original
  const entry=designKinds.has(original.kind)?original:source
  const key=JSON.stringify([ctx.state.root,ctx.state.project.modId,entry])
  return h(Actions,{...props,entry,key,designLink:docId?{docId,designId}:null})
}
function Actions({ctx,entry,designLink,preset,editSource,editDesign,copy,preview,remove,removeReason,loading,readOnly,excerpt,conflict,localization}){
  const [mode,show]=useState(''),[primary,pick]=useState(entry.file||'')
  const close=()=>show('')
  const type=names[entry.kind]||'词条'
  const files=entry.files||[],multi=files.length>1
  const missing=Array.isArray(entry.missing)?entry.missing.length>0:!!entry.missing
  const hasFile=!missing&&(!!entry.file||multi)
  const hasCSharp=[...files,entry.file].some(file=>/\.cs$/i.test(file))
  const card=entry.kind==='cards'&&(entry.uid||entry.className)?{
    id:entry.uid||entry.className,className:entry.className,name:entry.name
  }:null
  const binding=entry.designId&&entry.docId&&excerpt?
    {kind:entry.kind,designId:entry.designId,docId:entry.docId,excerpt}:null
  const forImplementation=hasCSharp?{mode:'source',file:primary,...(binding?{binding}:{}),...(excerpt?{context:excerpt}:{})}:
    !entry.disableCreation&&!missing&&!hasFile&&entry.kind==='mechanism'&&entry.designId&&entry.docId&&excerpt?
      {...entry.mechanismTarget,mode:'mechanism',mechanism:{id:entry.designId,docId:entry.docId,name:entry.name,excerpt}}:null
  const ref=multi&&primary?{...entry,file:primary,...implementation(ctx,primary)}:entry
  const design=designKinds.has(entry.kind)&&entry.designId&&entry.docId
  const noSource=missing?'原有关联已失效，请先修复关联。':'没有已确认的实现文件。'
  const editable=!readOnly&&!!(preset||hasFile||design||localization)
  const noEdit=readOnly||'没有可核实的本工程定义或设计。'
  const targets=[
    preset&&['编辑预设','保存到当前预设，不写入源码。',()=>{close();preset()}],
    design&&['编辑设计','仅修改设计文档，保存后待重新识别。',()=>{
      if(!editDesign)return show('design')
      close()
      editDesign({...entry,file:undefined})
    }],
    (hasFile||localization)&&['编辑原文件','只改本条目已核实的字段，预览后确认。',()=>{
      if(!editSource)return show('source')
      if(multi&&!primary)return show('choose')
      close()
      editSource(ref)
    }]
  ].filter(Boolean)
  const edit=()=>targets.length>1?show('choose'):targets[0]?.[2]()
  const openFile=()=>{
    if(!primary){show('file');return}
    if(!ctx.editor?.current){show('settings');return}
    close();ctx.openFile(primary)
  }
  const danger=entry.kind==='cards'?'删除卡牌…':type==='词条'?'删除词条…':'删除预设…'
  const editor=ctx.editor?.current
  const openLabel=h('span',{className:'ct-editorLabel'},
    editor?.icon?h('img',{width:17,height:17,src:editor.icon,alt:''}):h('span',{'aria-hidden':true},'↗'),'打开')
  const action=(label,click,title,disabled=false,cls='')=>btn(label,click,cls,{title,disabled:!!disabled})
  const pickFile=multi&&h('label',{className:'entry-primary'},'主实现',
    h('select',{className:'ms2-select',value:primary,onChange:e=>pick(e.target.value)},
      h('option',{value:''},'请选择主实现'),files.map(f=>h('option',{key:f,value:f},f))))
  return h(Fragment,null,
    h('div',{className:'entry-actions',role:'group','aria-label':type+'操作'},
      action('编辑'+type,edit,editable?'修改原条目，不新建副本。':noEdit,loading||!editable,'accent ct-edit'),
      action('以此新建',copy||(()=>show('copy')),'另存独立草稿，不复制手写逻辑或原文件归属。',loading),
      action(openLabel,openFile,!hasFile?noSource:editor?'用 '+editor.name+' 打开源码':'选择本机编辑器后打开源码',!hasFile),
      action('AI 解析',()=>show('ai'),hasFile?'仅在确认后发送所选材料，分析不修改工程。':noSource,!hasFile),
      !readOnly&&!missing&&ctx.implementationEnabled&&forImplementation&&(hasCSharp&&!/\.cs$/i.test(primary)?
        action('AI 写入',()=>show('implementation'),'请选择要处理的 C# 主实现。',loading):
        h(ImplementationAction,{ctx,target:forImplementation,disabled:loading,card})),
      !readOnly&&card&&(!ctx.implementationEnabled||!forImplementation)&&action('AI 协作',()=>show('collab'),'选择协作执行方，核对后派发。',loading),
      preview&&action('预览工程变更',preview,'预览整个工程已保存的变更，确认后写入，冲突跳过。'),
      remove&&action(danger,remove,removeReason||'先核对删除范围和引用，不会删除手写源码。',removeReason||loading,'danger')),
    !editable&&hint(noEdit),
    mode==='collab'&&h(DispatchDialog,{ctx,source:{cards:[card],purpose:hasCSharp?'implement':'design'},
      docs:ctx.designWorkspace?.docs||ctx.designDocs,close}),
    multi&&h('div',{className:'entry-files'},pickFile,hint('辅助文件仅在确认分析范围时单独勾选。')),
    mode==='choose'&&h(ctx.Modal,{title:'编辑'+type+' · '+entry.name,onClose:close},
      h('div',{className:'entry-stack'},hint(conflict?'有手工改动或文件冲突，请分别核对来源。':'请选择修改目标。不同来源的草稿分开保留。'),
        targets.map(([label,note,click])=>h('div',{key:label},btn(label,click,'',{disabled:label==='编辑原文件'&&multi&&!primary}),hint(note))),
        pickFile,bar(btn('取消',close)))),
    mode==='settings'&&h(ctx.Modal,{title:'设置本机编辑器',onClose:close},h(LocalEditor,{editor:ctx.editor}),
      btn('打开源码',openFile,'accent',{disabled:!ctx.editor?.current})),
    (mode==='file'||mode==='implementation'||multi&&!primary&&['source','ai'].includes(mode))&&h(ctx.Modal,{title:'选择主实现 · '+entry.name,onClose:close},pickFile,
      mode==='file'&&btn(openLabel,openFile,'accent',{disabled:!primary}),
      mode==='implementation'&&(/\.cs$/i.test(primary)?h(ImplementationAction,{ctx,target:forImplementation,onChanged:close}):hint('请选择一个 C# 文件。'))),
    (mode==='source'&&(!multi||primary)||mode==='design')&&h(EntryEditor,{ctx,entry:mode==='design'?{...entry,file:undefined}:ref,mode,type,close}),
    mode==='copy'&&h(DesignCopy,{ctx,entry,excerpt,close}),
    mode==='ai'&&(!multi||primary)&&h(EntryReport,{ctx,entry:ref,designLink,close,key:primary}))
}
function implementation(ctx,file){
  const info=ctx.state.designFiles?.find(x=>x.path===file)
  return Object.fromEntries(['className','namespace'].filter(k=>info?.[k]).map(k=>[k,info[k]]))
}
