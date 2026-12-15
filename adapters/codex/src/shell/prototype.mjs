import {Fragment,useState,useRef} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {icons,menu} from './prototype-source.mjs'
import {CardValuePreviewGuard} from './card-values.mjs'
export function PI({name,size,className='',style,...rest}){
 return h('svg',{...rest,'aria-hidden':true,className:'i '+className,viewBox:'0 0 24 24',style:{...(size?{width:size,height:size}:{}),...style}},...(icons[name]||icons.file).map(([type,attrs],key)=>h(type,{key,...attrs})))
}
export function ProtoPage({page,className='',wrap=true,children,...props}){
 return h('main',{...props,'data-proto':page,'data-variant':({doc:'document',code:'code',preview:'preview'})[page]||'standard',className:'ms2-page ms2-scroll '+className},
   wrap?h('div',{className:'wrap'},children):children)
}
const targets={doc:'design',ai:'analysis',pw:'powers',rl:'relics',pt:'potions',ev:'events',en:'enchantments',kw:'tips',src:'source',kb:'knowledge',rel:'release',set:'settings',先古:'ancients',怪物:'monsters',充能球:'orbs'}
export function ProtoNav({ctx,count}){
 const section=(group,n)=>(n===0?[...group.items,{key:'collaboration',label:'AI 协作',icon:'link'}]:group.items).map(({key,label,icon})=>{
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
 return h('nav',{className:'ms2-nav','aria-label':'创作台',inert:!!ctx.busy},...menu.map((group,i)=>i===menu.length-1?
   h(Fragment,{key:i},h('div',{className:'grow'}),h('div',{className:'foot'},h('h6',{hidden:true,className:'ms2-navGroupLabel'},group.label),...section(group,i))):
   h(Fragment,{key:i},h('h6',{className:'ms2-navGroupLabel'},group.label),...section(group,i))))
}
export function ProtoHeader(ctx){
 const {state,t,busy,compiling,pending}=ctx
 const [open,toggle]=useState(false),ref=useRef(null)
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
  project&&ctx.edits?.beforePreview&&ctx.reviewWarnings&&h(CardValuePreviewGuard,{ctx,key:JSON.stringify([state.root,project.modId,ctx.renderedEpoch])}),
  h('header',{className:'ms2-header ms2-headerActions'},
  h('div',{className:'logo'},h(PI,{name:'cards'})),h('div',{className:'pt-title'},h('h1',null,t('title')),h('small',null,t('subtitle'))),
  project&&h(Fragment,null,ctx.canReturn&&ctx.tab!=='preview'&&h('button',{className:'btn sm',type:'button',disabled:locked,onClick:ctx.back},'← 返回上一页'),h('span',{className:'chip ms2-projectChip',title:state.root},h(PI,{name:'folder',size:14}),h('span',null,project.modName||project.modId),h('code',null,state.root)),
   h('span',{className:'sp'}),
   h('span',{className:'chip ms2-saveState '+mode,role:'status'},h('i'),mode==='error'?'保存失败':mode==='dirty'&&message?message:t('sync.'+mode)),
   h('div',{className:'pt-menu',ref,onKeyDown:e=>{if(e.key==='Escape')toggle(false)},onBlur:e=>{if(!ref.current?.contains(e.relatedTarget))toggle(false)}},
    h('button',{type:'button',className:'btn','aria-expanded':open,disabled:locked,onClick:()=>toggle(!open)},'工程 ▾'),
    open&&h('div',{className:'pt-popup'},item('swap','切换工程',ctx.choose),item('plus','新建工程',()=>ctx.setNewProjectOpen(true)),item('refresh','重新扫描',ctx.rescan),item('out','移除当前工程',()=>ctx.setConfirmRemove(true)))),
   item('check',t('shell.compile'),()=>{ctx.navigate('verify');ctx.compileProject()}),
    h('button',{type:'button',className:'btn ac',disabled:locked,onClick:()=>ctx.openPreview()},h(PI,{name:'arrow'}),t('shell.write'),!!pending?.unwritten&&h('small',{className:'n'},pending.unwritten)))))
}
