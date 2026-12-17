import {useState,useEffect} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {portable,instantiate,inferLayout} from '../template-profile.mjs'
import {structureTemplate,mergeStructure,inspectStructure} from '../structure-profile.mjs'
import {LayoutPicker} from './project-layout.mjs'
import {layoutDefaults,validateLayout,layoutKinds} from '../project-layout.mjs'

export function LayoutSettings({ctx,close}){
 const projectRoot=ctx.state.root,project=ctx.state.project
 const [profiles,store]=useState(null),[name,rename]=useState(''),[discard,ask]=useState('')
 const prefix=project.namespace||project.modId
 const call=async(action,args={})=>{
   setBusy(true);warn('')
   try{store(await ctx.api('b2-template-'+action,{projectRoot,revision:profiles?.revision,...args}));ask('')}
   catch(e){warn(e.message)}finally{setBusy(false)}
 }
 useEffect(()=>{call('list')},[])
 const [base,setBase]=useState(),[layout,setLayout]=useState(),[error,warn]=useState(''),[busy,setBusy]=useState(false)
 useEffect(()=>{ctx.api('layout-read',{projectRoot}).then(x=>{setBase(x);setLayout(x.layout||layoutDefaults())}).catch(e=>warn(e.message))},[])
 const btn=(title,onClick,disabled=false)=>h('button',{type:'button',className:'ms2-btn',disabled:busy||disabled,onClick},title)
 const [concurrent,conflict]=useState(null)
 const save=async()=>{
  setBusy(true);warn('')
  try{
   await ctx.beforeChange?.()
   const disk=await ctx.api('layout-read',{projectRoot})
   if(disk.revision!==base.revision){
    show(false);conflict(disk)
    throw Error('磁盘结构或生成记录已变化，请比较后重新选择。')
   }
   await ctx.api('layout-save',{projectRoot,layout,revision:base.revision})
   await ctx.rescan()
   close()
  }catch(e){warn(e.message)}finally{setBusy(false)}
 }
 const compare=layout&&JSON.stringify(base.layout||layoutDefaults())!==JSON.stringify(layout)
 const [preview,show]=useState(false),[json,fill]=useState('')
 const [scope,setScope]=useState({groups:false,types:false}),[pending,stage]=useState(),[audit,report]=useState()
 const doWork=async fn=>{
  setBusy(true);warn('')
  try{await fn()}catch(e){warn(e.message)}finally{setBusy(false)}
 }
 const library=async()=>ctx.api('mechanism-library-read',{projectRoot})
 const scan=()=>doWork(async()=>{
  const {files}=await ctx.api('project-file-list',{projectRoot})
  const result=inferLayout(files,prefix)
  const x=await library()
  const issues=inspectStructure(files,x.library)
  const assets=await ctx.api('b2-resource-list',{projectRoot})
  for(const f of assets.files)if(f.missing)issues.unshift(['资源缺失',f.path,'在资源页核对绑定'])
  report({issues,result})
 })
 const extract=()=>doWork(async()=>{
  const obj=portable(layout,prefix)
  if(scope.groups||scope.types)obj.structure=structureTemplate((await library()).library,prefix,scope)
  fill(JSON.stringify(obj,null,2));stage(null)
 })
 const inspect=()=>doWork(async()=>{
  const obj=JSON.parse(json)
  if(obj.version!==1)throw Error('仅可导入版本 1 的模板。')
  const state=await library()
  if(state.migration)throw Error('请先在机制页确认升级。')
  const next=mergeStructure(state.library,obj.structure,prefix)
  const groups=next.groups.slice(state.library.groups.length)
  const types=next.types.slice(state.library.types.length)
  if(!groups.length&&!types.length)throw Error('未包含额外分类或类型。')
  stage({revision:state.revision,library:next,groups,types})
 })
 const apply=()=>doWork(async()=>{
  await ctx.beforeChange?.()
  await ctx.api('mechanism-library-save',{projectRoot,revision:pending.revision,library:pending.library})
  stage(null);report(null);warn('新增结构已保存，已有对象与工程目录未改动。')
  await ctx.rescan()
 })
 const scopeToggle=(key,title)=>h('label',null,h('input',{type:'checkbox',disabled:busy,checked:scope[key],onChange:e=>setScope({...scope,[key]:e.target.checked})}),title)
 return h(ctx.Modal,{title:'工程结构 · '+project.modId,onClose:busy?()=>{}:close,wide:true},
  h('div',{className:'ms2-form'},
   h('p',null,'仅设置后续生成位置。预建策略仅在新建工程时执行，已有文件不会自动移动或改名。'),
   layout&&h(LayoutPicker,{form:{modId:project.modId,namespace:project.namespace||'',layout},set:p=>{show(false);setLayout(p.layout)},busy}),
   layout&&h('details',null,h('summary',null,'个人模板 · 从已有工程提取'),
    btn('扫描现有目录与声明',scan),
    audit&&h('div',null,
     h('strong',null,'结构核对 · '+audit.issues.length+' 项提示'),
     h('div',{style:{maxHeight:180,overflow:'auto'}},
      ...audit.result.notes.map(x=>h('p',{key:x.key},x.key+' · 混合或未知声明，请手动选择 '+x.dirs.join('、')+' / '+x.names.map(n=>(n||'未知')+' × '+x.counts[n]).join('、'))),
      ...audit.issues.map((x,i)=>h('p',{key:i},x.join(' · ')))),
     btn('仅将明确匹配的模块填入草稿',()=>{const {value,notes,found}=audit.result;const modules={...layout.modules};for(const key of found)if(!notes.some(x=>x.key===key))modules[key]={...value.modules[key],mode:modules[key].mode};setLayout({...layout,modules});show(false);warn('保留原策略及混合模块，请自行选择模板类型和声明后预览。')})),
    h('div',{className:'ms2-actionsRow'},h('input',{className:'ms2-input',placeholder:'个人模板名称',value:name,onChange:e=>rename(e.target.value)}),
    btn('另存为个人模板',()=>{try{call('save',{name,template:portable(layout,prefix)})}catch(e){warn(e.message)}},!profiles||!name.trim())),
    ...profiles?.list.map(x=>h('div',{key:x.id,className:'ms2-actionsRow'},x.name,
     btn('载入',()=>{setLayout(instantiate(x.template,prefix));show(false)}),
     btn(discard===x.id?'确认移除':'移除',()=>discard===x.id?call('remove',{name:x.name,id:x.id,confirm:true}):ask(x.id))))||[]),
   layout&&h('details',null,h('summary',null,'导入或导出结构模板'),
    h('p',null,'默认仅导出目录与命名空间。以下选项仅用于文本交换，不含业务实现、对象、绑定及文本默认值。'),
    scopeToggle('groups','空机制分类及目录规则'),scopeToggle('types','启用中的对象类型与字段'),
    btn('生成模板文本',extract),
    h('textarea',{className:'ms2-input',rows:5,disabled:busy,value:json,onChange:e=>{stage(null);fill(e.target.value)}}),
    btn('预览导入分类与字段',inspect,!json),
    pending&&h('div',null,h('p',null,'独立写入机制库，不保存目录表单。新建 '+pending.groups.length+' 个分类、'+pending.types.length+' 种类型。请核对以下完整新增项。'),
     h('pre',{style:{maxHeight:220,overflow:'auto'}},JSON.stringify({groups:pending.groups,types:pending.types},null,2)),
     btn('取消导入',()=>stage(null)),btn('确认新增分类与类型',apply)),
    btn('载入到表单',()=>{try{const obj=JSON.parse(json),value=Object.hasOwn(obj,'version')?instantiate(obj,prefix):validateLayout(obj);if(!value)throw Error('模板无效');setLayout(value);show(false);warn('')}catch(e){warn(e.message)}})),
   preview&&h('div',null,h('strong',null,'修改预览 · '+layout.type),
    ...Object.keys(layout.modules).flatMap(k=>{
      const old=(base.layout||layoutDefaults()).modules[k],next=layout.modules[k]
      const describe=m=>[m.dir,m.ns||'沿用默认',({auto:'按需',pre:'预建',off:'停用'})[m.mode]].join(' · ')
      return describe(old)===describe(next)?[]:[h('p',{key:k},describe(old)+' → '+describe(next))]
    })),
   concurrent&&h('div',null,h('strong',null,'并发修改 · 原值 / 磁盘 / 本次草稿'),
    ...['type',...Object.keys(layout.modules)].flatMap(k=>{
     const values=[base.layout||layoutDefaults(),concurrent.layout||layoutDefaults(),layout].map(x=>k==='type'?x.type:JSON.stringify(x.modules[k]))
     return new Set(values).size===1?[]:[h('p',{key:k},(layoutKinds[k]||'模板')+' · '+values.join(' / '))]
    }),
    btn('载入磁盘设置并放弃本次草稿',()=>{setLayout(concurrent.layout||layoutDefaults());setBase(concurrent);conflict(null);warn('');show(false)}),
    btn('保留整份草稿并重新比较',()=>{setBase(concurrent);conflict(null);warn('');show(false)})),
   error&&h('div',{role:'alert'},error),
   h('div',{className:'ms2-actionsRow'},btn('取消',close),btn(preview?'确认保存':'预览修改',preview?save:()=>show(true),!compare||!!concurrent))))
}
