import {CollaborationChip} from './collaboration-chip.mjs'
import {GodotEditorButton} from './godot-editor.mjs'
import {B2Dialog} from './studio-plans.mjs'
import {LayoutSettings} from './layout-settings.mjs'
import {ProjectHistory} from './project-history.mjs'
import {Fragment,useState,useRef} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {icons,menu} from './prototype-source.mjs'
import {ProjectPalette} from './vanilla-custom.mjs'
import {CardValuePreviewGuard} from './card-values.mjs'
export function PI({name,size,className='',style,...rest}){
 return h('svg',{...rest,'aria-hidden':true,className:'i '+className,viewBox:'0 0 24 24',style:{...(size?{width:size,height:size}:{}),...style}},...(icons[name]||icons.file).map(([type,attrs],key)=>h(type,{key,...attrs})))
}
export function ProtoPage({page,className='',wrap=true,children,...props}){
 return h('main',{...props,'data-proto':page,'data-variant':({doc:'document',code:'code',preview:'preview'})[page]||'standard',className:'ms2-page ms2-scroll '+className},
   wrap?h('div',{className:'wrap'},children):children)
}
const targets={doc:'design',ai:'analysis',pw:'powers',rl:'relics',pt:'potions',ev:'events',en:'enchantments',kw:'tips',src:'source',kb:'knowledge',rel:'release',set:'settings',先古:'ancients',怪物:'monsters',充能球:'orbs'}
const folds=new Map()
export function ProtoNav({ctx,count}){
 const root=ctx.state?.root
 const [settings,set]=useState(()=>({root,folded:folds.get(root)??!!ctx.state?.contentFolded}))
 const folded=settings.root===root?settings.folded:folds.get(root)??!!ctx.state?.contentFolded
 const toggle=()=>{
  set({root,folded:!folded});folds.set(root,!folded)
  if(root&&ctx.api)ctx.api('ui-state',{projectRoot:root,contentFolded:!folded}).catch(()=>{})
 }
 const current=menu[1].items.find(({key,label})=>(targets[key==='list'?label:key]||key)===ctx.tab)
 const pendingCount=Object.values(ctx.pending?.writeCounts||{}).filter(v=>v>0).length
 const media={key:'media',icon:'folder',label:'素材资源'}
 const section=(group,n)=>(n===0?[...group.items.flatMap(i=>i.key==='code'?[{key:'mechanisms',icon:'link',label:'机制管理'},i,media]:[i]),{key:'collaboration',label:'AI 协作',icon:'link'}]:group.items).map(({key,label,icon})=>{
   const tab=targets[key==='list'?label:key]||key
   const active=ctx.tab===tab||(tab==='knowledge'&&ctx.tab==='migration-guide')
   const number=n===1?count(tab):null
   const pending=ctx.pending?.writeCounts?.[tab]
   const marker=pending>0?'有 '+pending+' 个文件待写入':undefined
   return h('a',{'data-k':key,'data-l':label,role:'button',tabIndex:0,key:tab,title:marker?label+' · '+marker:label,'aria-label':label,'aria-description':marker,'aria-current':active?'page':undefined,
     className:'ms2-navItem'+(active?' on is-active':''),onClick:()=>ctx.navigate(tab),
     onKeyDown:e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();ctx.navigate(tab)}}},
     h(PI,{name:icon}),h('span',null,label),number!=null&&number!==0&&h('span',{className:'c'},number),
     marker&&h('i',{className:'nav-write-dot','aria-hidden':true}))
 })
 return h('nav',{className:'ms2-nav','aria-label':'创作台',inert:!!ctx.busy},
   h(ProjectPalette,{ctx,key:JSON.stringify([root,ctx.state?.project?.modId])}),
   h('div',{className:'studio-navScroll'},...menu.slice(0,-1).map((group,i)=>
   i===1?h(Fragment,{key:i},
    h('button',{type:'button',className:'studio-content-toggle'+(folded&&current?' ct-current':''),'aria-expanded':!folded,'aria-controls':'studio-content',
     title:folded?'展开内容':'收起内容',onClick:toggle},
     h('span',{className:'ms2-navGroupLabel'},group.label),folded&&current&&h('small',null,current.label),
     folded&&pendingCount>0&&h('i',{title:'有待写入的内容','aria-label':'有待写入的内容'}),
     h('svg',{width:15,height:15,viewBox:'0 0 16 16','aria-hidden':true},h('path',{d:folded?'M6 3l5 5-5 5':'M3 6l5 5 5-5',fill:'none',stroke:'currentColor',strokeWidth:1.6}))),
    h('div',{id:'studio-content',hidden:folded},...section(group,i))):
   h(Fragment,{key:i},h('h6',{className:'ms2-navGroupLabel'},group.label),...section(group,i)))),
   h('div',{className:'foot'},h('h6',{hidden:true,className:'ms2-navGroupLabel'},menu.at(-1).label),...section(menu.at(-1),menu.length-1)))
}
export function ProtoHeader(ctx){
 const {state,t,busy,compiling,pending}=ctx
 const [timeline,history]=useState(false)
 const [configuring,configure]=useState(false)
 const [historyShown,setHistoryShown]=useState(false)
 const [open,toggle]=useState(false),ref=useRef(null)
 const godot=useRef(null)
 const locked=busy||compiling
 const status=[ctx.scopedSave,ctx.saveState]
 const unsaved=ctx.scopedDirty||[]
 const current={settings:'manifest',release:'release',analysis:'issues'}[ctx.tab]
 const scope=unsaved.includes(current)?current:unsaved[0]
 const label={manifest:'清单',release:'发布记录',releaseOther:'其他版本',issues:'问题'}[scope]||'草稿'
 const message=scope?label+'未保存'+(unsaved.length>1?' · 另有 '+(unsaved.length-1)+' 项':''):null
 const mode=status.includes('error')?'error':status.includes('saving')?'saving':(scope||ctx.dirty)?'dirty':'saved'
 const item=(icon,title,fn)=>h('button',{className:'btn',type:'button',disabled:locked,onClick:()=>{toggle(false);fn()}},h(PI,{name:icon}),title)
 const project=state?.project
 return h(Fragment,null,
  project&&h('div',{hidden:true},h(GodotEditorButton,{ctx,triggerRef:godot,disabled:locked})),
  timeline&&project&&h(B2Dialog,{ctx,mode:'history',close:()=>history(false),key:state.root}),
  configuring&&project&&h(LayoutSettings,{ctx,close:()=>configure(false),key:state.root}),
  historyShown&&h(ProjectHistory,{ctx,close:()=>setHistoryShown(false)}),
  project&&ctx.edits?.beforePreview&&ctx.reviewWarnings&&h(CardValuePreviewGuard,{ctx,key:JSON.stringify([state.root,project.modId,ctx.renderedEpoch])}),
  h('header',{className:'ms2-header ms2-headerActions'},
  h('div',{className:'logo'},h(PI,{name:'cards'})),h('div',{className:'pt-title'},h('h1',null,t('title')),h('small',null,t('subtitle'))),
  project&&h(Fragment,null,ctx.canReturn&&ctx.tab!=='preview'&&h('button',{className:'btn sm',type:'button',disabled:locked,onClick:ctx.back},'← 返回上一页'),h('span',{className:'chip ms2-projectChip',title:state.root},h(PI,{name:'folder',size:14}),h('span',null,project.modName||project.modId),h('code',null,state.root)),
   h('span',{className:'sp'}),
   h(CollaborationChip,{key:JSON.stringify([state.root,project.modId]),ctx,locked}),
   h('span',{className:'chip ms2-saveState '+mode,role:'status'},h('i'),mode==='error'?'保存失败':mode==='dirty'&&message?message:t('sync.'+mode)),
   h('div',{className:'pt-menu',ref,onKeyDown:e=>{if(e.key==='Escape')toggle(false)},onBlur:e=>{if(!ref.current?.contains(e.relatedTarget))toggle(false)}},
    h('button',{type:'button',className:'btn','aria-expanded':open,disabled:locked,onClick:()=>toggle(!open)},'工程 ▾'),
    open&&h('div',{className:'pt-popup'},item('swap','切换工程',ctx.choose),item('file','工程历史',()=>history(true)),item('code','工程结构设置',()=>configure(true)),item('out','在 Godot 中打开',()=>godot.current?.click()),item('folder','最近工程',()=>setHistoryShown(true)),item('plus','新建工程',()=>ctx.setNewProjectOpen(true)),item('refresh','重新扫描',ctx.rescan),item('out','移除当前工程',()=>ctx.setConfirmRemove(true)))),
   item('check',t('shell.compile'),()=>{ctx.navigate('verify');ctx.compileProject()}),
    h('button',{type:'button',className:'btn ac',disabled:locked,onClick:()=>ctx.openPreview()},h(PI,{name:'arrow'}),t('shell.write'),!!pending?.unwritten&&h('small',{className:'n'},pending.unwritten)))))
}
