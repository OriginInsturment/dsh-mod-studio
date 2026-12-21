import {ResourceEditor,resourceDraft} from './resource-editor.mjs'
import {checkedResource} from './resource-model.mjs'
import {FlowDiff} from './flow-diff.mjs'
import {FlowClassEditor,flowClassDraft,eligibleFlows,classIssue} from './flow-class-editor.mjs'
import {FlowEditor,newFlowRule} from './flow-editor.mjs'
import {checkedFlow,checkedScene,describeFlow,methods} from './flow-model.mjs'
import {casesIssue} from './verification-cases.mjs'
import {WorkButton,mechanismText} from './work-button.mjs'
import {schemaIssue,objectIssue,visibleField,modes,isNumberField,percentTarget,enumLabel,blank,enumValues,fieldKinds,fieldProblem,inherits,resolvedValue,displayValue,valueProblem,updateValue} from './mechanism-values.mjs'
import {plannedFields,defaultsFor} from './group-progress.mjs'
import {sourceRows,newSource,sourceBatch,sourceDecision,sourceReview} from './source-review.mjs'
import {Lifecycle,Overview,FieldMapping,validateLife} from './mechanism-details.mjs'
import {RelationGraph} from './mechanism-graph.mjs'
import {Fragment,useEffect,useState,useRef} from 'react'
import {studioElement as h} from '../client-bridge.mjs'

const incomplete=m=>m&&(!m.file||!m.member||(/\.json$/i.test(m.file)?!m.fingerprint||!m.before:!m.className))
const div=(className,...children)=>h('div',{className},...children)
const row=(...children)=>div('mc-row',...children)
const box=(...children)=>div('mc-box',...children)
const small=text=>h('small',null,text)
const text=t=>div('mc-text',t)
const btn=(label,onClick,primary=false,disabled=false)=>h('button',{type:'button',className:'mc-action'+(primary?' mc-primary':''),onClick,disabled},label)
const entry=(name,active,onClick,count,key)=>h('button',{key,type:'button',className:'mc-entry'+(active?' mc-active':''),onClick},name,count!=null&&small(count))
const label=(title,input)=>h('label',{style:{flex:1,minWidth:0}},div('mc-label',title),input)
const input=(title,value,onChange,type='text')=>label(title,h(type==='area'?'textarea':'input',{className:'mc-control',type:type==='area'?undefined:type,value:value??'',onChange:e=>onChange(e.target.value)}))
const select=(title,value,onChange,opts)=>label(title,h('select',{className:'mc-control',value:value??'',onChange:e=>onChange(e.target.value)},opts.map(o=>{
 const [key,caption]=Array.isArray(o)?o:[o,o]
 return h('option',{key,value:key},caption)
})))
function noteValue(f,r,items){
 return small(inherits(f,r)?blank(f.defaultValue)?'未设置默认值':'继承 · '+displayValue(f,f.defaultValue,items):'本对象独立值')
}
function valueEditor(f,v,change,items,caption=f.name){
 const opts=[['','待补充']]
 if(['多选枚举','对象列表','效果列表'].includes(f.kind)){
  const list=Array.isArray(v)?v:[]
  const effect=f.kind==='效果列表'
  const opts=f.kind==='对象列表'?items.map(x=>[x.id,x.name+' · '+x.id.slice(0,8)]):enumValues(f).map(key=>[key,enumLabel(f,key)])
  return box(text(caption),...list.map((x,i)=>{
   const move=j=>{const copy=list.slice();copy.splice(i,1);copy.splice(j,0,x);change(copy)}
   const set=d=>change(list.map((y,k)=>k===i?{...y,...d}:y))
   return box(row(small((i+1)+' · '+(effect?'效果':opts.find(([id])=>id===x)?.[1]||'已失效')),btn('↑',()=>move(i-1),false,!i),btn('↓',()=>move(i+1),false,i===list.length-1),btn('移除',()=>change(list.filter((_,k)=>k!==i)))),
    effect&&h(Fragment,null,row(input('条件',x.condition,v=>set({condition:v})),input('目标',x.target,v=>set({target:v}))),row(input('动作',x.action,v=>set({action:v})),input('参数',x.params,v=>set({params:v})),input('失败处理',x.failure,v=>set({failure:v})))))
  }),effect?btn('追加效果',()=>change([...list,{id:uid()}])):select('追加一项','',id=>id&&change([...list,id]),[['','请选择'],...opts.filter(([id])=>!list.includes(id))]))
 }
 if(f.kind==='是非')return select(caption,typeof v==='boolean'?v?'是':'否':v,change,[...opts,'是','否'])
 if(f.kind==='枚举')return select(caption,v,change,[...opts,...enumValues(f).map(id=>[id,enumLabel(f,id)])])
 if(f.kind==='对象引用')return select(caption,v,change,[...opts,...items.map(x=>[x.id,x.name+' · '+x.id.slice(0,8)])])
 if(f.kind==='百分比')return row(input(caption+' (%)',v,change),small('转换预览 · '+(percentTarget(f,v)||'待填写')))
 if(f.kind==='图片资源')return input(caption+' · 工程相对路径（仅记录）',v,change)
 if(f.kind==='代码引用')return input(caption+' · 文件与成员签名（仅记录）',v,change)
 return input(caption+(f.unit?' · '+f.unit:''),v,change,['多行文本','公式','条件表达式'].includes(f.kind)?'area':'text')
}
function FieldOptions({f,change,items,fields}){
 const [open,toggle]=useState(false)
 return h('details',{onToggle:e=>toggle(e.currentTarget.open)},
  h('summary',null,'默认值与约束 · '+(blank(f.defaultValue)?'未设置':displayValue(f,f.defaultValue,items))),
  open&&h(Fragment,null,
   row(...[['required','生成时必填'],['unique','类型内唯一']].map(([k,name])=>h('label',null,h('input',{type:'checkbox',checked:!!f[k],onChange:e=>change({[k]:e.target.checked})}),name))),
   row(select('显示条件',f.conditionId,id=>change({conditionId:id,conditionValue:''}),[['','始终显示'],...fields.filter(x=>x.id!==f.id&&!['多选枚举','对象列表','效果列表'].includes(x.kind)).map(x=>[x.id,x.name])]),f.conditionId&&input('等于（布尔用是或否）',f.conditionValue,v=>change({conditionValue:v}))),
   isNumberField(f)&&row(input('单位',f.unit,v=>change({unit:v})),input('小数位数',f.precision,v=>change({precision:v})),input('步长',f.step,v=>change({step:v}))),
   f.kind==='百分比'&&select('百分比目标',f.scale,v=>change({scale:v}),[['','待指定'],['1','比例 0–1'],['100','百分数 0–100']]),
   isNumberField(f)&&row(input('下限',f.min,v=>change({min:v})),input('上限',f.max,v=>change({max:v})),h('label',null,h('input',{type:'checkbox',checked:!!f.integer,onChange:e=>change({integer:e.target.checked})}),'仅整数')),
   ['枚举','多选枚举'].includes(f.kind)&&box(input('枚举标识（逗号或换行分隔）',f.options,v=>change({options:v}),'area'),
    ...enumValues(f).map(key=>input('显示名 · '+key,f.labels?.find(x=>x.key===key)?.name||'',name=>change({labels:[...(f.labels||[]).filter(x=>x.key!==key),{key,name}]})))),
   f.kind==='条件表达式'&&small('仅保存设计文本，不执行任意代码。'),
   f.kind==='公式'&&small('公式仅记录表达式，实例只读，不执行或写入源码。'),
   valueEditor(f,f.defaultValue,v=>change({defaultValue:v}),items,f.kind==='公式'?'公式说明':'默认值'),
   !blank(f.defaultValue)&&btn('清除默认值',()=>change({defaultValue:''})),
   fieldProblem(f,items)&&div('mc-alert',fieldProblem(f,items))))
}
const uid=()=>crypto.randomUUID()
const find=(xs,id)=>xs.find(x=>x.id===id)
const verbs=['依赖','引用','触发','消耗','获得','修改','展示','构造','返还','关联']
const states=['未实现','已关联','部分实现','待复核','已实现']
const results=['未验证','静态检查通过','编译通过','游戏验证通过','验证失败','待重验']
const builtins=['规则','卡牌','状态','遗物','资源','界面','机制']
function membership(primary,shares=[]){
 const sharedGroupIds=unique(shares.filter(k=>k!==primary))
 return {primaryGroupId:primary||null,sharedGroupIds,groupIds:unique([primary,...sharedGroupIds])}
}
const unique=xs=>[...new Set(xs.filter(Boolean))]
const invalidate=r=>r.result&&r.result!=='未验证'?{...r,result:'待重验',note:''}:r
function pathTo(groups,id){
 const result=[]
 while(id&&!result.includes(id)){result.unshift(id);id=find(groups,id)?.parentId}
 return result
}
function suggestedGroup(groups,c){
 const matching=groups.filter(x=>[x.name,...(x.aliases||[])].some(n=>n&&(n===c.groupHint||n===c.kind||n===c.name)))
 return matching.length===1?matching[0].id:''
}
function pathsTo(edges,id){
 const paths=new Map([[id,[]]])
 for(const [to,route] of paths)for(const edge of edges){
  if(edge.to===to&&edge.kind!=='关联'&&!paths.has(edge.from))paths.set(edge.from,[edge,...route])
 }
 paths.delete(id)
 return [...paths.values()]
}
function Snippet({ctx,file,method,boundLine}){
 const [body,setBody]=useState('读取中…')
 useEffect(()=>{
  let live=true
  ctx.api('project-file-read',{projectRoot:ctx.state.root,path:file}).then(({text})=>{
   const lines=String(text||'').split(/\r?\n/)
   const symbol=method?.split('(')[0]?.trim()
   const index=boundLine?boundLine-1:-1
   if(live)setBody(index<0?'未匹配该方法，请在完整源码中核对。':lines.slice(Math.max(0,index-2),index+10).map((line,i)=>(Math.max(0,index-2)+1+i)+'  '+line).join('\n'))
  }).catch(e=>{if(live)setBody(e.message)})
  return ()=>{live=false}
 },[ctx.state.root,file,method,boundLine])
 return h('pre',{className:'mc-code'},body)
}
const lastRules=new Map()
function Rule({ctx,item,rule,edit,files,preview,busy}){
 const ref=useRef(null)
 const [open,setOpen]=useState(false)
 useEffect(()=>{
  if(ctx.focusItem===item.id&&(ctx.focus?.ruleId||lastRules.get(ctx.state.root))===rule.id){
   ref.current.open=true
   ref.current.scrollIntoView({block:'nearest'})
   lastRules.delete(ctx.state.root)
  }
 },[ctx.focusItem,item.id,rule.id,ctx.focus?.ruleId])
 const go=b=>{lastRules.set(ctx.state.root,rule.id);ctx.openCode(b.file,b.method,item.id)}
 return h('details',{ref,className:'mc-card',onToggle:e=>setOpen(e.currentTarget.open)},
  h('summary',null,rule.name,small((rule.flow?methods[rule.flow.trigger]+' · '+rule.flow.steps.length+' 步 · ':'')+(rule.syncRequired?'待同步':rule.state)+' · 人工记录 · '+rule.result+(rule.invalidBinding?' · 绑定失效':''))),
  open&&h(Fragment,null,rule.invalidBinding&&div('mc-alert',rule.unresolvedPowers?.length?'状态引用失效 · '+rule.unresolvedPowers.join('、')+'。请刷新或编辑编排。':rule.flow&&!rule.boundLine?'尚未定位主方法。若已选手写文件，可点「预览写入」检查能否新增。':'绑定方法缺失或不唯一，请重新核对后验证。'),small('当前规则'),text(rule.text),small('验收条件'),text(rule.test),rule.note&&text('验证依据 · '+rule.note),
   !!rule.history?.length&&h('details',null,h('summary',null,'以往记录'),...rule.history.map(x=>text([x.at,x.result,x.note].filter(Boolean).join(' · ')))),
   ...(rule.extraBindings||[]).map(b=>box(small(b.file+' · '+b.method),files.includes(b.file)?btn('完整源码 ↗',()=>go(b)):div('mc-alert','绑定失效'))),
   rule.file&&(files.includes(rule.file)?h(Fragment,null,small(rule.file+' · '+rule.method),h(Snippet,{key:rule.evidenceKey,ctx,file:rule.file,method:rule.method,boundLine:rule.boundLine})):div('mc-alert','绑定失效 · '+rule.file)),
   row(rule.file&&files.includes(rule.file)&&btn('完整源码 ↗',()=>go(rule)),rule.flow&&btn('编辑编排',()=>edit('flow',rule),true),rule.flow&&rule.file&&btn('预览写入',()=>preview(rule,false),false,busy),rule.flow&&rule.file&&btn('撤销编排写入',()=>preview(rule,true),false,busy),btn(rule.flow?'绑定与验收':'编辑',()=>edit('rule',rule)),btn('记录验证',()=>edit('check',{...rule,result:'',note:''})),btn('AI 任务预览',()=>edit('preview',rule)))))
}
export function MechanismCenter({ctx}){
 return h(Center,{key:ctx.state.root,ctx})
}
function Center({ctx}){
 const projectRoot=ctx.state.root
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[edit,setEdit]=useState(null)
 const saved=useRef(ctx.focus?.restoreView?ctx.view?.mechanismSelection:null).current
 const [scope,setScope]=useState(saved?.scope||''),[query,setQuery]=useState(saved?.query||''),[current,setCurrent]=useState(ctx.focusItem||''),[fold,setFold]=useState(saved?.fold||[])
 const [notice,notify]=useState('')
 const [overview,setOverview]=useState(false)
 const [graphReturn,rememberGraph]=useState(null)
 const [migrate,setMigrate]=useState(null)
 const [focusOnly,focus]=useState(false)
 useEffect(()=>{
  if(!focusOnly||edit||migrate)return
  const escape=e=>{
   if(e.key==='Escape'&&!e.defaultPrevented&&e.target.closest?.('.mc-center')&&!e.target.closest('input,textarea,select,[role=dialog]'))focus(false)
  }
  document.addEventListener('keydown',escape)
  return ()=>document.removeEventListener('keydown',escape)
 },[focusOnly,edit,migrate])
 async function generate(request,stamp){
  if(pending.current)return
  pending.current=true;setBusy(true);setError('')
  try{
   const result=await ctx.api('b2-object-output',{projectRoot,...request,...(stamp?{confirm:true,stamp}:{})})
   if(!stamp){setEdit({mode:'object-output',record:{request,result}});return}
   try{
    await ctx.rescan()
    setData(await ctx.api('mechanism-library-read',{projectRoot}))
   }catch(e){
    setEdit(null)
    setError('文件已更新，请刷新机制库。'+e.message)
    return
   }
   setEdit(null)
   if(request.resource)notify('已生成资源遗物 '+request.resource.title+'。在可视化编排中选择资源动作即可引用。撤销请用「恢复上次对象生成」。')
   if(request.flowClass)notify('已新建并绑定 '+request.flowClass.ruleIds.length+' 个方法。需要撤销时请使用「恢复上次对象生成」。')
   if(request.undo)notify('已恢复上次对象生成。')
  }catch(e){setError(e.message)}finally{pending.current=false;setBusy(false)}
 }
 async function constant(item,field,path){
  if(pending.current)return
  pending.current=true;setBusy(true);setError('')
  try{
   const request={projectRoot,path,itemId:item.id,fieldId:field.id,libraryRevision:data.revision}
   const result=await ctx.api('source-ops-constant',request)
   setEdit({mode:'constant',record:{request,result}})
  }catch(e){setError(e.message)}finally{pending.current=false;setBusy(false)}
 }
 const pending=useRef(false),dragged=useRef(null)
 async function load(){
  if(pending.current)return
  pending.current=true;setBusy(true);setError('')
  try{setData(await ctx.api('mechanism-library-read',{projectRoot}))}
  catch(e){setError(e.message)}
  finally{pending.current=false;setBusy(false)}
 }
 useEffect(()=>{load()},[])
 useEffect(()=>{
  if(!data||!ctx.focusDesignId||ctx.focusItem)return
  const target=data.library.items.find(x=>x.sources.some(s=>s.designId===ctx.focusDesignId))
  if(target){jump(target.id);return}
  const source=data.candidates.find(c=>c.designId===ctx.focusDesignId)
  setEdit({mode:'inbox',record:{},filter:source?.name||''})
 },[!!data,ctx.focusDesignId,ctx.focusItem])
 useEffect(()=>{
  if(ctx.focusItem&&!saved)jump(ctx.focusItem)
 },[ctx.focusItem])
 useEffect(()=>{
  if(ctx.view&&data)ctx.view.mechanismSelection={scope,query,fold}
 },[scope,query,fold,!!data])
 useEffect(()=>{
  if(data&&saved&&ctx.focusItem&&!selectedItems.some(x=>x.id===ctx.focusItem))jump(ctx.focusItem)
 },[!!data])
 function jump(id,where=''){rememberGraph(null);setOverview(!id&&!!data?.library?.groups?.some(g=>g.id===where));setScope(where);setCurrent(id);setQuery('')}
 const close=()=>{
  if(pending.current)return
  if(['flow','resource'].includes(edit?.mode)&&edit.original!==JSON.stringify(edit.record)&&!edit.discard){
   setEdit({...edit,discard:true});return
  }
  setEdit(null);setError('')
 }
 async function save(library,after,extra={}){
  if(data?.migration&&!extra.migrate){setMigrate(()=>()=>save(library,after,{...extra,migrate:true}));return}
  library={...library,items:library.items.map(x=>({...x,...membership(x.primaryGroupId,x.sharedGroupIds)}))}
  if(pending.current)return
  pending.current=true;setBusy(true);setError('')
  try{
   const result=await ctx.api('mechanism-library-save',{projectRoot,library,revision:data.revision,...extra})
   setData({...data,library,...result})
   setEdit(null)
   after?.()
  }catch(e){setError(e.message)}
  finally{pending.current=false;setBusy(false)}
 }
 if(!data)return div('mc-center',text(error||'正在读取机制库…'),error&&btn('重试',load))
 const {library:lib,files=[],candidates=[]}=data
 const {groups,types,items,edges,ignored=[]}=lib
 const group=find(groups,scope),type=find(types,scope)
 const belongs=(x,id)=>x.groupIds.some(g=>pathTo(groups,g).includes(id))
 const pathName=id=>pathTo(groups,id).map(k=>find(groups,k)?.name).join(' / ')
 const kindName=id=>find(types,id)?.name||id
 const itemName=id=>find(items,id)?.name||'未知条目'
 const staleItems=items.filter(x=>x.needsSourceReview||x.sources.some(s=>s.stale)||x.rules.some(r=>r.invalidBinding||[r,...(r.extraBindings||[])].some(b=>b.file&&!files.includes(b.file))))
 const selectedItems=items.filter(x=>(group?belongs(x,scope):type?x.kind===scope:scope==='unassigned'?!x.primaryGroupId:scope==='stale'?staleItems.includes(x):true)&&[x.name,x.text,kindName(x.kind),...Object.values(x.values||{})].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
 const item=find(selectedItems,current)||selectedItems[0],schema=find(types,item?.kind)
 const waiting=candidates.filter(c=>!c.bound&&!c.ignored)
 const fileList=x=>unique([...x.rules.flatMap(r=>[r.file,...(r.extraBindings||[]).map(b=>b.file)]),...(data.objectOutputs||[]).filter(o=>o.itemId===x.id).map(o=>o.file)].filter(Boolean))
 function modal(mode,record={},extra={}){
  if(!busy){setError('');setEdit({mode,record:structuredClone(record),...(['flow','resource'].includes(mode)?{original:JSON.stringify(record)}:{}),...extra})}
 }
 function dropTarget(id){
  return {
   onDragOver:e=>{
    if(!dragged.current||busy||pathTo(groups,id).includes(dragged.current))return
    e.preventDefault();e.dataTransfer.dropEffect='move';e.currentTarget.classList.add('mc-drop')
   },
   onDragLeave:e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.classList.remove('mc-drop')},
   onDrop:e=>{
    e.preventDefault();e.currentTarget.classList.remove('mc-drop')
    const old=find(groups,dragged.current);dragged.current=null
    if(!old||busy||pathTo(groups,id).includes(old.id))return
    modal('group',{...old,parentId:id},{before:''})
   }
  }
 }
 function tree(parentId,depth=0){
  return groups.filter(x=>(x.parentId||null)===parentId).map(x=>{
   const branch=groups.some(n=>n.parentId===x.id),hidden=fold.includes(x.id)
   return h(Fragment,{key:x.id},h('div',{className:'mc-menu',style:{paddingLeft:Math.min(50,depth*12)},...dropTarget(x.id),
    draggable:!busy,title:'拖到另一个机制下可调整层级，拖到全部条目可提升为顶层',
    onDragStart:e=>{dragged.current=x.id;e.dataTransfer.setData('text/plain',x.name);e.dataTransfer.effectAllowed='move'},
    onDragEnd:()=>{dragged.current=null}},
    branch?h('button',{type:'button',className:'mc-fold',onClick:()=>setFold(hidden?fold.filter(id=>id!==x.id):[...fold,x.id])},hidden?'▸':'▾'):h('span',{style:{width:14}}),
    entry(x.name,x.id===scope,()=>jump('',x.id),items.filter(t=>belongs(t,x.id)).length)),branch&&!hidden&&tree(x.id,depth+1))
  })
 }
 const newItem=()=>modal('item',{id:uid(),name:'',kind:type?.id||'规则',...membership(group?.id),values:{},text:'',sources:[],rules:[]})
 const ruleTemplate=()=>({id:uid(),name:'',text:'',test:'',file:'',method:'',state:'未实现',result:'未验证',note:''})
 const custom=()=>modal('type',{id:uid(),name:'',fields:[]})
 const createGroup=()=>modal('group',{id:uid(),parentId:group?.id||null,name:''})
 const addRelation=()=>modal('edge',{from:item.id,to:items.find(x=>x!==item)?.id||'',kind:'依赖'},{index:-1})
 async function previewFlow(rule,undo){
  if(pending.current)return
  pending.current=true;setBusy(true);setError('');notify('')
  const request={projectRoot,modId:ctx.state.project.modId,itemId:item.id,ruleId:rule.id,path:rule.file,libraryRevision:data.revision}
  try{
   const plan=await ctx.api('source-ops-flow',{...request,operation:undo?'undo-preview':'preview'})
   setEdit({mode:'flow-write',record:{request,plan}})
  }catch(e){setError(e.message)}
  finally{pending.current=false;setBusy(false)}
 }
 async function applyFlow({request,plan}){
  if(pending.current)return
  pending.current=true;setBusy(true);setError('')
  try{
   const result=await ctx.api('source-ops-flow',{...request,operation:plan.undo?'undo':'apply',confirm:true,token:plan.token,allowInsert:!!plan.insert&&!plan.undo})
   setEdit(null)
   try{
    await ctx.rescan()
    setData(await ctx.api('mechanism-library-read',{projectRoot}))
   }catch(e){setError('源码已更新，请刷新机制库。'+e.message)}
   notify((result.undo?'已撤销编排写入':plan.insert?'已新增方法':'已写入方法体')+' · '+result.path+' · '+result.method+'。请在绑定与验收中核对实现状态。')
  }catch(e){setError(e.message)}
  finally{pending.current=false;setBusy(false)}
 }
 const graphButton=()=>btn('关系图',()=>modal('graph',{trail:[item.id]}),false,!item)
 const renderDetails=()=>{
  if(!item)return div('mc-card',text(query?'没有匹配项。':items.length?'此分组暂无条目。':'从设计文档归组，或手动添加第一条设计。'),row(btn('添加条目',newItem,false,busy),btn('文档归组',()=>modal('inbox'),false,busy)))
  const list=edges.map((edge,index)=>({edge,index})).filter(({edge:e})=>[e.from,e.to].includes(item.id))
  return h(Fragment,null,
   graphReturn?.trail.at(-1)===item.id&&btn('← 返回关系图',()=>{
    setScope(graphReturn.scope);setQuery(graphReturn.query);setCurrent(graphReturn.current);setOverview(graphReturn.overview)
    modal('graph',{trail:graphReturn.trail});rememberGraph(null)
   },false,busy),
   div('mc-trail',pathName(item.primaryGroupId)||'待归组',h('span',null,' / '),kindName(item.kind)),
   row(h('h2',null,item.name),btn('编辑条目',()=>modal('item',item))),
   item.sharedGroupIds?.length>0&&text('共享 · '+item.sharedGroupIds.map(pathName).join('、')),
   schema&&['独立类','继承公共基类','混合实现','配置数据'].includes(schema.generation?.mode)&&div('mc-production',
    row(small('生成方式 · '+schema.generation.mode),div('mc-spacer'),btn('预览生成文件',()=>generate({itemId:item.id,libraryRevision:data.revision}),true,busy)),
    ...((data.objectOutputs||[]).filter(o=>o.itemId===item.id).map(o=>btn('打开完整文件 · '+o.file,()=>ctx.openCode(o.file,'',item.id))))),
   schema&&div('mc-card mc-fields',small('对象字段'),...schema.fields.map(f=>{
    const shown=visibleField(f,item,schema.fields)
    if(shown!==true)return small(f.name+(shown===null?' · 条件待确认':' · 已隐藏，保留原值'))
    const target=item.mappingOverrides?.[f.id]||f.mapping
    return h('div',{className:'mc-kv'+(ctx.focus?.fieldId===f.id&&ctx.focusItem===item.id?' mc-current-field':''),key:f.id,
     ref:el=>{if(el&&ctx.focus?.fieldId===f.id&&ctx.focusItem===item.id&&!el.dataset.visited){el.dataset.visited='true';el.scrollIntoView({block:'nearest'})}}},small(f.name),div('',text(displayValue(f,resolvedValue(f,item),items)),inherits(f,item)&&!blank(f.defaultValue)&&small('继承类型默认值'),f.kind==='对象引用'&&find(items,resolvedValue(f,item))&&btn('查看对象 ↗',()=>jump(resolvedValue(f,item))),target?.file&&row(btn('源码 ↗',()=>ctx.openCode(target.file,'',item.id,{...target,fieldId:f.id}),false,!files.includes(target.file)),small(target.member||'未指定成员'),target.member&&!/\.json$/i.test(target.file)&&btn('核对常量',()=>constant(item,f,target.file),false,busy))))
   })),
   item.fieldIssue&&div('mc-alert',item.fieldIssue),
   item.ownershipReview&&div('mc-alert','历史主归属待确认，请编辑条目核对。'),
   item.needsSourceReview&&div('mc-alert','来源失效或已全部归档，请人工复核。'),
   row(btn('关联素材',()=>ctx.navigate('media',{section:'mechanism',itemId:item.id,sourceName:item.name})),ctx.openPlan&&btn('实现计划',()=>ctx.openPlan(item,lib)),ctx.openVerify&&btn('验证记录',()=>ctx.openVerify(item,lib)),
    h(WorkButton,{ctx,category:'mechanisms',title:'机制条目与细则',disabled:busy,text:()=>mechanismText(item,lib)})),
   ...defaultsFor(groups,item.primaryGroupId).shared.map(g=>div('mc-card',small('公共规则 · '+g.name),text(g.text))),
   item.text&&div('mc-card',small('当前设计'),text(item.text)),
   !!item.sources.length&&h('details',null,h('summary',null,'设计来源 · '+item.sources.length),...item.sources.map(s=>div('mc-card',small(s.name),!s.stale&&row(btn('设计原文 ↗',()=>ctx.navigate('design',{id:s.docId,section:s.designId})),['cards','powers','relics','potions','events','enchantments'].includes(s.contentKind)&&btn('查看内容 ↗',()=>ctx.navigate(s.contentKind,{designId:s.designId})),s.file&&files.includes(s.file)&&btn('关联源码 ↗',()=>ctx.openCode(s.file,'',item.id))),s.stale&&div('mc-alert','来源已变化或移除，请从来源复核处理。'),text(s.text)))),
   !!item.sourceHistory?.length&&h('details',null,h('summary',null,'已归档来源 · '+item.sourceHistory.length),...item.sourceHistory.map(s=>box(small(s.name),text(s.text)))),
   row(h('h3',null,'实现细则'),small(item.rules.length?'已实现 '+item.rules.filter(r=>r.state==='已实现'&&!r.syncRequired&&!item.fieldIssue&&!r.invalidBinding&&r.file&&r.method&&!item.needsSourceReview&&!item.sources.some(s=>s.stale)).length+' / '+item.rules.length:'未拆分'),div('mc-spacer'),
    eligibleFlows(item).length>0&&btn('从编排新建类',()=>modal('flow-class',flowClassDraft(item,ctx.state.project)),false,busy),
    btn('可视化编排',()=>modal('flow',newFlowRule(ruleTemplate())),true,busy),btn('＋ 新增细则',()=>modal('rule',ruleTemplate()))),
   item.rules.map(rule=>h(Rule,{key:rule.id,ctx,item,rule,files,edit:modal,preview:previewFlow,busy})),
   row(h('h3',null,'条目关系'),div('mc-spacer'),!group&&graphButton(),btn('＋ 添加关系',addRelation,false,items.length<2),btn('影响范围',()=>modal('impact'))),
   !list.length&&small('暂无已确认关系。至少需要两个条目。'),
   ...list.map(({edge:e,index})=>{
    const other=e.from===item.id?e.to:e.from
    return row(small(e.kind==='关联'?'↔ 关联':e.from===item.id?e.kind+' →':'← '+e.kind),btn(itemName(other)+' ↗',()=>jump(other)),div('mc-spacer'),btn('编辑',()=>modal('edge',e,{index})))
   }))
 }
 async function batch(request,confirm=false){
  if(pending.current)return
  pending.current=true;setBusy(true);setError('')
  try{
   const result=await ctx.api('source-ops-batch',{projectRoot,...request,confirm})
   if(!confirm)return setEdit({mode:'batch-preview',record:{request,result}})
   setEdit(null)
   await ctx.rescan()
   setData(await ctx.api('mechanism-library-read',{projectRoot}))
  }catch(e){setError(e.message)}finally{pending.current=false;setBusy(false)}
 }
 const main=h('main',{className:'ms2-page mc-center','data-proto':'mechanism-center'},
  div('mc-header',h('strong',null,'机制管理'),small(busy?'处理中…':items.length+' 个条目'),div('mc-spacer'),btn(focusOnly?'恢复列表':'专注条目',()=>focus(!focusOnly),focusOnly),btn('原版时序',()=>ctx.navigate('source',{section:'hooks',refGroup:'常用流程',origin:'mechanisms'}),false,busy),ctx.reviewRules&&btn('机制复核',()=>ctx.reviewRules()),sourceReview({data,save,ctx,modal,busy}),btn('刷新',load,false,busy),btn('文档归组与复核 · '+waiting.length,()=>modal('inbox'),true,busy)),
  !edit&&error&&div('mc-alert',error),
  !edit&&notice&&h('div',{className:'fd-done',role:'status'},row(notice,btn('收起提示',()=>notify('')))),
  div('mc-grid'+(focusOnly?' mc-focus':''),
   div('mc-pane mc-tree',h('h4',{title:'拖动机制名称可调整层级'},'机制树'),h('div',{...dropTarget(null)},entry('全部条目',!scope,()=>jump(''),items.length)),tree(null),
    row(btn('＋ 新建机制',createGroup),group&&btn('调整',()=>modal('group',group))),
    entry('待归组',scope==='unassigned',()=>jump('','unassigned'),items.filter(x=>!x.primaryGroupId).length),
    entry('失效关联',scope==='stale',()=>jump('','stale'),staleItems.length),
    div('mc-divider'),row(h('h4',null,'战斗机制'),small((data.catalog||[]).filter(x=>x.kind==='resource').length+' 个资源遗物')),
    btn('战斗资源',()=>modal('resource',resourceDraft(ctx.state.project)),true,busy),
    div('mc-divider'),h('h4',null,'自定义对象类型'),types.map(t=>entry(t.name,scope===t.id,()=>jump('',t.id),items.filter(x=>x.kind===t.id).length,t.id)),
    row(btn('＋ 新建类型',custom),type&&btn('管理字段',()=>modal('type',type))),
    div('mc-divider'),h('h4',null,'写入与恢复'),
    div('mc-tools',btn('批量写入',()=>modal('batch',{selected:[]})),btn('恢复字段批次',()=>batch({operation:'restore'}),false,busy),
    btn('恢复上次对象生成',()=>generate({undo:true}),false,busy))),
   div('mc-pane mc-members',row(h('h3',null,group?.name||type?.name||'条目'),div('mc-spacer'),btn('＋ 添加',newItem,false,busy)),input('搜索当前分组',query,setQuery),
    !selectedItems.length&&small(query?'没有匹配项':'暂无条目'),
    ...unique(selectedItems.map(x=>x.kind)).map(k=>div('',small(kindName(k)),selectedItems.filter(x=>x.kind===k).map(x=>entry(x.name,item===x,()=>{setOverview(false);setCurrent(x.id)},(x.sharedGroupIds?.length?'共享 ':'')+(fileList(x).length?'‹/› '+fileList(x).length:'–'),x.id))))),
   h('div',{key:group&&overview?scope:item?.id,className:'mc-pane mc-detail'},
    group&&row(btn('机制总览',()=>setOverview(true),overview),btn('条目详情',()=>setOverview(false),!overview),graphButton(),btn('生命周期与时序',()=>modal('life',group.lifecycle||{states:[],transitions:[],steps:[]}))),
    group&&overview?h(Overview,{group,ctx,outputs:data.objectOutputs,revision:data.revision,history:()=>modal('group-history',group),items:items.filter(x=>belongs(x,scope)),lib,jump,scope}):renderDetails())))
 if(migrate)return h(Fragment,null,main,h(ctx.Modal,{title:'升级机制库',onClose:()=>setMigrate(null)},text(data.migration.message),row(btn('取消',()=>setMigrate(null)),btn('确认升级并保存',()=>{setMigrate(null);migrate()},true))))
 if(!edit)return main
 const {mode,record:r}=edit
 const patch=delta=>{setError('');setEdit({...edit,discard:false,record:{...r,...delta}})}
 const field=(name,key,type)=>input(name,r[key],v=>patch({[key]:v}),type)
 const pick=(name,key,opts)=>select(name,r[key],v=>patch({[key]:v}),opts)
 const fail=msg=>setError(msg)
 const options=groups.map(x=>[x.id,pathName(x.id)])
 const choices=items.map(x=>[x.id,x.name+' · '+kindName(x.kind)+' / '+(pathName(x.primaryGroupId)||'待归组')])
 const check=(name,value,change)=>h('label',null,h('input',{type:'checkbox',checked:!!value,onChange:e=>change(e.target.checked)}),name)
 const toggle=(arr,id,value)=>value?unique([...arr,id]):arr.filter(x=>x!==id)
 const update=(xs,obj)=>find(xs,obj.id)?xs.map(x=>x.id===obj.id?obj:x):[...xs,obj]
 const storeItem=(obj,extra={},payload={})=>save({...lib,...extra,items:update(items,obj)},()=>jump(obj.id),payload)
 const impact=id=>pathsTo(edges,id).map(p=>box(row(btn(itemName(p[0].from),()=>{close();jump(p[0].from)}),small(p.length===1?'直接关联':'间接关联')),text(p.map(e=>itemName(e.from)+' '+e.kind+' → ').join('')+itemName(id)),small(fileList(find(items,p[0].from)).join('、')||'未绑定源码')))
 let title,body,submit,action='确认保存'
 if(mode==='flow-write'){
  return h(Fragment,null,main,h(ctx.Modal,{title:r.plan.undo?'撤销编排写入 · 核对差异':r.plan.insert?'新增方法 · 核对差异':'编排写入 · 核对差异',onClose:close,wide:true},
   h('fieldset',{className:'mc-dialog',disabled:busy,style:{border:0,minWidth:0}},
    error&&h('div',{role:'alert',className:'mc-alert'},error),
    h(FlowDiff,{plan:r.plan,confirm:()=>applyFlow(r),close,busy}))))
 }
 if(mode==='resource'){
  title='战斗资源 · 自定义资源遗物'
  action='预览资源遗物'
  body=h(ResourceEditor,{project:ctx.state.project,draft:r,patch,catalog:data.catalog||[]})
  submit=()=>{
   try{
    if(r.candidate)return fail('请先载入所选方案或选择保留当前设置。')
    const resource=checkedResource(r.spec)
    if((data.catalog||[]).some(x=>x.kind==='resource'&&x.spec?.name?.toLowerCase()===resource.name.toLowerCase()))return fail('已有同名资源遗物，请修改类名后另存。')
    return generate({resource,modId:ctx.state.project.modId,libraryRevision:data.revision})
   }catch(e){fail(e.message)}
  }
 }else if(mode==='flow'){
  const old=find(item.rules,r.id)
  title='可视化编排 · '+item.name
  action='保存编排'
  body=h(FlowEditor,{record:r,patch,existing:!!old,catalog:data.catalog||[],pending:flag=>setEdit(prev=>({...prev,templatePending:flag}))})
  submit=()=>{
   try{
    const name=r.name.trim(),test=r.test.trim()
    if(!name||name.length>96||item.rules.some(x=>x.id!==r.id&&x.name===name))return fail('请填写不重复的细则名称，最多 96 字。')
    if(!test)return fail('请填写验收条件。')
    const flow=checkedFlow(r.flow),flowScene=checkedScene(r.flowScene)
    if(casesIssue(r.cases))return fail(casesIssue(r.cases))
    const updated={...r,name,flow,flowScene,text:describeFlow(flow),test}
    storeItem({...item,rules:update(item.rules,updated)})
   }catch(e){fail(e.message)}
  }
 }else if(mode==='graph'){
  title='关系图 · '+(group?.name||type?.name||'当前范围')
  body=h(RelationGraph,{lib,members:selectedItems,kindName,trail:r.trail,open:(x,trail)=>{
   close();jump(x.id,selectedItems.includes(x)?scope:'')
   rememberGraph({scope,query,current,overview,trail})
  }})
 }else if(mode==='flow-class'){
  title='从编排新建类 · '+item.name
  action='预览完整类'
  body=h(FlowClassEditor,{item,project:ctx.state.project,draft:r,patch})
  submit=()=>{
   const issue=classIssue(item,r)
   if(issue)return fail(issue)
   return generate({itemId:item.id,modId:ctx.state.project.modId,libraryRevision:data.revision,flowClass:r})
  }
 }else if(mode==='object-output'){
  const {request,result:o}=r
  title=(request.undo?'恢复上次对象生成':request.resource?'资源遗物预览':request.flowClass?'完整类预览':'生成预览')+' · '+o.file
  action=request.undo?'确认恢复文件及绑定':request.resource?'确认生成资源':'确认生成并绑定'
  const block=(caption,value)=>div('mc-diff-block',h('strong',null,caption),h('pre',{tabIndex:0},value??'无文件'))
  body=o.flowBindings?.length?div('fc-preview',
   div('mc-output-meta',
    request.undo?div('mc-alert',o.recovering?'恢复中断操作前的文件和绑定。新建的空目录保留。':'将移除新建文件并恢复下列绑定。新建的空目录保留。'):
     row(h('b',null,o.mode),h('code',null,o.namespace),small(o.skipped.join(' '))),
    !request.undo&&o.missing.length>0&&small('将新建目录 · '+o.missing.join('、')),
    div('fc-bindings',...o.flowBindings.map(b=>row(text(b.name),h('code',null,b.method))))),
   request.undo&&o.recovering?block(o.text===o.before?'文件无需改动':o.text===null?'将移除的完整代码':'将恢复的完整代码',o.text??o.before):
    block(request.undo?'将移除的完整代码':'确认后全文',request.undo?o.before:o.text),
   !request.undo&&small(request.resource?'保存资源定义并生成遗物源码。需将遗物交给玩家，游戏中才会按回合恢复。':'仅生成可编辑的 C# 文件。素材、本地化、编译与游戏效果需另行核对。')
  ):h(Fragment,null,
   request.undo?small('将同时恢复生成时记录的绑定。新建的空目录保留。'):
    div('mc-output-meta',row(h('b',null,o.mode),text(o.before===null?'新建文件':'更新已有文件')),
     row(small('目录'),h('code',null,o.folder),small(o.folderFrom)),
     o.namespace&&row(small('命名空间'),h('code',null,o.namespace),small(o.nsFrom)),
     o.missing.length>0&&small('将新建目录 · '+o.missing.join('、')),
     ...o.skipped.map(v=>div('mc-alert',v)),
     small(o.json?'生成普通配置数据。读取配置和游戏接入需另行实现。':'已做隔离静态检查。注册、特殊行为和实际游戏接入需另行实现。')),
   div('mc-diff-grid',o.before!==null&&block('当前文件',o.before),o.text===null?div('mc-alert','恢复后将移除本次新建的文件'):block('确认后全文',o.text)),
   o.unchanged&&text('文件已与设计一致。'))
  if(!o.unchanged)submit=()=>generate(request,o.stamp)
 }else if(mode==='group-history'){
  title='机制历史 · '+r.name
  const snapshots=(data.groupHistory||[]).filter(x=>x.before.id===r.id)
  const attrs=['name','description','goal','condition','original','commonRule','cascade','directory','namespace','lifecycle']
  const labels=['名称','说明','目标','条件','原文','公共规则','向下应用','建议目录','建议命名空间','生命周期与时序']
  const old=snapshots[edit.index]?.before
  const keys=old?attrs.filter(k=>JSON.stringify(old[k])!==JSON.stringify(r[k])):[]
  body=h(Fragment,null,small('机制库最多保留 50 条定义快照，合计 1 MiB。仅恢复本组定义，保留当前成员、父级、引用和实际文件。'),
   !snapshots.length&&text('尚无本组定义的修改记录。'),
   ...snapshots.map((s,index)=>btn(s.before.name+' · '+new Date(s.at).toLocaleString(),()=>setEdit({...edit,index}),index===edit.index)),
   old&&box(...keys.map(k=>h('pre',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},labels[attrs.indexOf(k)]+'\n− '+JSON.stringify(r[k]??'未设置')+'\n+ '+JSON.stringify(old[k]??'未设置'))),
    keys.length?text('影响范围 · '+items.filter(x=>belongs(x,r.id)).length+' 个组内条目。相关证据将重新核对。'):text('当前定义无差异。')))
  if(keys.length){
   action='确认恢复所选定义'
   submit=()=>{
    const life=old.lifecycle
    if(life){
     const reason=validateLife(life)
     if(reason)return fail(reason)
     const steps=[...life.steps,...life.transitions]
     if(steps.some(s=>s.actor&&!find(items,s.actor)||s.ruleId&&!items.some(x=>find(x.rules,s.ruleId))))return fail('旧时序引用已经失效，请先核对关联。')
    }
    const next={...r}
    for(const k of keys)if(old[k]===undefined)delete next[k];else next[k]=old[k]
    save({...lib,groups:update(groups,next)},()=>jump('',r.id))
   }
  }
 }else if(mode==='life'){
  title='生命周期与时序 · '+group.name
  body=h(Lifecycle,{value:r,patch,lib})
  submit=()=>{
   const reason=validateLife(r)
   if(reason)return fail(reason)
   save({...lib,groups:update(groups,{...group,lifecycle:r})},()=>setOverview(true))
  }
 }else if(mode==='batch'){
  title='批量写入 · 当前筛选范围'
  const targets=selectedItems.flatMap(x=>(find(types,x.kind)?.fields||[]).flatMap(f=>{
   const m=x.mappingOverrides?.[f.id]||f.mapping
   const t=find(types,x.kind)
   return m?.member&&!t.disabled&&t.generation?.mode!=='仅设计'&&visibleField(f,x,t.fields)===true?[{x,f,m}]:[]
  }))
  action='预览 '+r.selected.length+' 个字段'
  body=box(small('手写 C# 常量或 JSON 配置。每批最多 100 项，任一项冲突将停止整批写入。'),
   !targets.length&&text('请先在编辑条目或管理字段中选择代码映射。独立 JSON 配置可放在 Scripts/Config/ 或 Mod ID 对应的 config/ 目录。'),
   ...targets.map(({x,f,m},i)=>row(check(x.name+' / '+f.name+' · '+displayValue(f,resolvedValue(f,x),items),r.selected.includes(i),v=>patch({selected:v?[...r.selected,i]:r.selected.filter(n=>n!==i)})),small(m.file+' · '+m.member))))
  submit=()=>r.selected.length?batch({libraryRevision:data.revision,picks:r.selected.map(i=>({itemId:targets[i].x.id,fieldId:targets[i].f.id}))}):fail('请勾选要写入的字段。')
 }else if(mode==='batch-preview'){
  const {request,result}=r
  title=result.rows?'批量写入 · '+result.count+' 个文件':result.recovering?'恢复中断的字段批次':'撤销最近的字段批次'
  action=result.rows?'确认整批写入':'确认整批恢复'
  body=result.rows?box(small('保留本机最近一批的备份。写入后请重新核对绑定。'),
    ...result.rows.map(d=>box(small(d.name+' · '+d.file+' · '+d.member+' · L'+d.line),h('pre',{className:'mc-text'},'- '+d.before+'\n+ '+d.after)))):
    box(small('本机最近一批 · '+result.at+' · 只恢复文件，保留当前设计值。'),...result.files.map(d=>text(d.file+(d.unchanged?' · 无需恢复':''))))
  submit=()=>batch({...request,stamp:result.stamp},true)
 }else if(mode==='constant'){
  title='常量写入预览 · '+r.request.path
  action='确认只替换此常量'
  body=box(small('L'+r.result.line+' · 保存后需重新扫描和核对绑定。可从文件操作恢复上次修改。'),
   h('pre',null,'- '+r.result.before+'\n+ '+r.result.after))
  submit=async()=>{
    if(pending.current)return
    pending.current=true;setBusy(true)
    try{
      await ctx.api('source-ops-constant',{...r.request,stamp:r.result.stamp,after:r.result.after,confirm:true})
      setEdit(null)
      await ctx.rescan()
      setData(await ctx.api('mechanism-library-read',{projectRoot}))
    }catch(e){setError(e.message)}finally{pending.current=false;setBusy(false)}
  }
 }else if(mode==='group'){
  const old=find(groups,r.id)
  title=old?'调整机制':'新建机制'
  const possible=groups.filter(x=>!pathTo(groups,x.id).includes(r.id))
  const parent=r.parentId||null
  const siblings=groups.filter(x=>x.id!==r.id&&(x.parentId||null)===parent)
  const originalNext=old&&old.parentId===parent?siblings.find(x=>groups.indexOf(x)>groups.indexOf(old))?.id:null
  const before=edit.before??originalNext??''
  body=h(Fragment,null,field('机制名称','name'),select('上级机制',parent,v=>setEdit({...edit,before:'',record:{...r,parentId:v||null}}),[['','顶层机制'],...possible.map(x=>[x.id,pathName(x.id)])]),
   field('机制说明','description','area'),field('设计目标','goal'),field('运行条件','condition'),
   field('机制原文与出处','original','area'),field('公共规则','commonRule','area'),check('公共规则应用到下级',r.cascade,v=>patch({cascade:v})),
   row(field('建议目录 · Scripts/…','directory'),field('建议命名空间','namespace')),
   small('留空沿主归属向上查找。用于生成建议和实施材料，不迁移已有文件。'),
   select('同级位置',before,v=>setEdit({...edit,before:v}),[['','放到末尾'],...siblings.map(x=>[x.id,'在「'+x.name+'」前'])]),
   box(old&&text('原位置 · '+pathName(r.id)),text('新位置 · '+[pathName(parent),r.name].filter(Boolean).join(' / ')),small((groups.filter(x=>pathTo(groups,x.id).includes(r.id)&&x.id!==r.id).length)+' 个下级机制 · '+items.filter(x=>belongs(x,r.id)).length+' 个成员')),
   old&&row(...['合并','拆分','移除分组'].map(op=>btn(op,()=>modal('reassign',{op,target:'',members:[],children:[],name:'',share:false},{source:old})))))
  submit=()=>{
   const name=r.name.trim()
   if(!name||siblings.some(x=>x.name===name))return fail('请填写同级不重复的机制名。')
   const next=groups.filter(x=>x.id!==r.id),index=next.findIndex(x=>x.id===before)
   next.splice(index<0?next.length:index,0,{...r,name,parentId:parent,aliases:unique([...(r.aliases||[]),old&&old.name!==name?old.name:''])})
   save({...lib,groups:next},()=>{setFold(fold.filter(k=>!pathTo(next,r.id).includes(k)));jump('',r.id);setOverview(true)})
  }
 }else if(mode==='reassign'){
  const source=edit.source,split=r.op==='拆分',merge=r.op==='合并',direct=items.filter(x=>x.groupIds.includes(source.id)),children=groups.filter(x=>x.parentId===source.id)
  title=r.op+' · '+source.name;action='确认'+r.op
  const targets=options.filter(([k])=>!pathTo(groups,k).includes(source.id))
  const tick=(key,x)=>check(x.name,r[key].includes(x.id),v=>patch({[key]:toggle(r[key],x.id,v)}))
  body=h(Fragment,null,pick('接收位置','target',[[ '',split?'新建同级机制':merge?'请选择保留机制':'子机制提升到顶层，成员解除本组归属'],...targets]),
   split&&!r.target&&field('新机制名称','name'),
   split&&check('只增加共享，不移动原有归属',r.share,v=>patch({share:v})),
   box(text('直属子机制 · '+children.length),...children.map(x=>split?tick('children',x):text(x.name))),
   box(text('直接成员 · '+direct.length),...direct.map(x=>split?tick('members',x):text(x.name+(x.primaryGroupId===source.id?' · 主要归属':' · 共享')))),
   small('调整只影响分组，设计对象、关系与源码保持不变。子机制同名时请先改名。'))
  submit=()=>{
   if(merge&&!r.target)return fail('请选择保留机制。')
   const hasLife=x=>x?.lifecycle&&['steps','states','transitions'].some(k=>x.lifecycle[k]?.length)
   if(!split&&hasLife(source)&&(!r.target||hasLife(find(groups,r.target))))return fail('保留本组生命周期需要选择一个未定义生命周期的接收机制。')
   if(split&&!r.members.length&&!r.children.length)return fail('请选择要拆分的直接成员或子机制。')
   const target=r.target||(split?uid():null)
   if(split&&!r.target&&!r.name.trim())return fail('请填写新机制名称。')
   const next=groups.filter(x=>split||x.id!==source.id).map(x=>{
    if(x.parentId===source.id&&(!split||r.children.includes(x.id)))return {...x,parentId:target}
    if(!split&&x.id===target&&hasLife(source))x={...x,lifecycle:source.lifecycle}
    if(merge&&x.id===target)return {...x,aliases:unique([...(x.aliases||[]),source.name,...(source.aliases||[])]),redirects:unique([...(x.redirects||[]),source.id,...(source.redirects||[])])}
    return x
   })
   if(split&&!r.target)next.push({id:target,parentId:source.parentId,name:r.name.trim()})
   if(next.some(x=>next.some(y=>y!==x&&x.parentId===y.parentId&&x.name===y.name)))return fail('接收位置有同名机制，请先调整名称。')
   const updated=items.map(x=>{
    if(!x.groupIds.includes(source.id)||(split&&!r.members.includes(x.id)))return x
    if(split&&r.share)return {...x,...membership(x.primaryGroupId,[...x.sharedGroupIds,target])}
    return {...x,...membership(x.primaryGroupId===source.id?target:x.primaryGroupId,x.sharedGroupIds.map(k=>k===source.id?target:k))}
   })
   save({...lib,items:updated,groups:next},()=>jump('',target||''))
  }
 }else if(mode==='type'){
  title='对象类型 · '+(r.name||'新建')
  const setFields=fields=>patch({fields})
  const old=find(types,r.id),instances=items.filter(x=>x.kind===r.id)
  const change=(i,d)=>setFields(r.fields.map((f,j)=>i===j?{...f,...d}:f))
  const move=(i,j)=>{const arr=r.fields.slice();arr.splice(j,0,...arr.splice(i,1));setFields(arr)}
  const conflicts=[],changes=[]
  const generation=r.generation||{mode:'绑定已有代码'}
  const setGen=d=>patch({generation:{...generation,...d}})
  const schemaError=schemaIssue(r)
  if(schemaError)conflicts.push(schemaError)
  for(const obj of instances){
   const problem=objectIssue(r,obj,items)
   if(problem)conflicts.push(obj.name+' · '+problem)
  }
  for(const f of r.fields){
   const previous=old?.fields.find(k=>k.id===f.id)
   const fieldError=fieldProblem(f,items)
   if(fieldError)conflicts.push(f.name+' · '+fieldError)
   for(const x of instances){
    const value=resolvedValue(f,x),error=valueProblem(f,value,items)
    if(error)conflicts.push(x.name+' · '+f.name+' · '+String(value)+' · '+error)
    const oldValue=previous?resolvedValue(previous,x):undefined
    if(value!==oldValue||previous&&previous.kind!==f.kind)changes.push(x.name+' · '+f.name+' · '+(previous?displayValue(previous,oldValue,items):'待补充')+' → '+displayValue(f,value,items)+(inherits(f,x)?'（继承）':''))
   }
  }
  body=h(Fragment,null,field('类型名称','name'),
   box(select('生成策略',generation.mode,mode=>setGen({mode}),modes),
    generation.mode!=='仅设计'&&generation.mode!=='绑定已有代码'&&row(input('建议目录',generation.folder,v=>setGen({folder:v})),input('建议命名空间',generation.namespace,v=>setGen({namespace:v}))),
    generation.mode==='继承公共基类'&&input('公共基类',generation.base,v=>setGen({base:v})),
    generation.mode==='配置数据'&&input('读取配置的类型',generation.reader,v=>setGen({reader:v})),
    small('独立类、继承、混合与配置可在条目详情预览生成。普通字段需有效英文输出名。注册与复杂行为请另行核对。')),
   check('停用此类型，保留已有对象',r.disabled,v=>patch({disabled:v})),
   ...r.fields.map((f,i)=>box(row(input('字段名',f.name,v=>change(i,{name:v})),input('英文输出名',f.outputName,v=>change(i,{outputName:v})),select('数据类型',f.kind,v=>change(i,{kind:v}),fieldKinds),btn('↑',()=>move(i,i-1),false,!i),btn('↓',()=>move(i,i+1),false,i===r.fields.length-1),btn('归档',()=>patch({fields:r.fields.filter(y=>y!==f),archived:[...(r.archived||[]),f]}))),f.kind!=='公式'&&h(FieldMapping,{ctx,files,field:f,change:mapping=>change(i,{mapping})}),h(FieldOptions,{key:f.id,f,items,fields:r.fields,change:d=>change(i,d)}))),
   btn('＋ 新增字段',()=>setFields([...r.fields,{id:uid(),kind:'文本',name:''}])),
   ...(r.archived||[]).map(f=>row(text(f.name||'未命名'),btn('恢复',()=>patch({fields:[...r.fields,f],archived:r.archived.filter(y=>y!==f)})))),
   old&&btn('导出当前字段及旧值',()=>{
    const blob=new Blob([JSON.stringify({type:old,objects:instances.map(x=>({id:x.id,name:x.name,values:x.values}))},null,2)],{type:'application/json'})
    const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='mechanism-fields.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000)
   }),
   box(text('影响 '+instances.length+' 个对象 · 转换失败 '+conflicts.length),...conflicts.map(text),...changes.map(text),...instances.map(x=>text(x.name+'　'+(old?.fields||[]).map(f=>f.name+' · '+(x.values[f.id]??'待补充')).join('，')))))
  submit=()=>{
   const name=r.name.trim(),fields=r.fields.map(f=>({...f,name:f.name.trim()}))
   if(!name||types.some(t=>t.id!==r.id&&t.name===name)||builtins.includes(name))return fail('类型名称为空或已存在。')
   if(fields.some(f=>!f.name)||unique(fields.map(f=>f.name)).length!==fields.length)return fail('请检查字段名是否为空或重复。')
   if(fields.some(f=>incomplete(f.mapping)))return fail('请选择完整代码映射或解除绑定。')
   if(conflicts.length)return fail('存在无法无损转换的值，请先调整。')
   save({...lib,types:update(types,{...r,name,fields})},()=>jump('',r.id))
  }
 }else if(mode==='item'){
  const old=find(items,r.id),t=find(types,r.kind),primary=r.primaryGroupId
  title=old?'编辑条目':'添加条目'
  body=h(Fragment,null,field('名称','name'),old?small('类型 · '+kindName(r.kind)):pick('对象类型','kind',[...builtins,...types.filter(x=>!x.disabled).map(x=>[x.id,x.name])]),
   select('主要归属',primary,v=>patch(membership(v,r.sharedGroupIds)),[['','待归组'],...options]),
   div('mc-checks',small('共享归属'),...options.filter(([k])=>k!==primary).map(([k,n])=>check(n,r.sharedGroupIds.includes(k),v=>patch(membership(primary,toggle(r.sharedGroupIds,k,v)))))),
   field('当前设计','text','area'),
   t&&small('生成策略 · '+(t.generation?.mode||'绑定已有代码')),
   t&&['独立类','继承公共基类','混合实现','配置数据'].includes(t.generation?.mode)&&box(
    input('英文输出标识符',r.output?.name,v=>patch({output:{...r.output,name:v}})),
    row(input('指定目录 · 留空继承',r.output?.folder,v=>patch({output:{...r.output,folder:v}})),
     t.generation.mode!=='配置数据'&&input('指定命名空间 · 留空继承',r.output?.namespace,v=>patch({output:{...r.output,namespace:v}})))),
   t&&box(small('新建位置建议 · 已有文件仍按绑定定位'),
    text(r.output?.folder||defaultsFor(groups,primary).directory||t.generation?.folder||'目录待指定'),
    text(r.output?.namespace||defaultsFor(groups,primary).namespace||t.generation?.namespace||'命名空间待指定')),
   ...(t?.fields||[]).map(f=>{
    const visible=visibleField(f,r,t.fields)
    if(visible===false)return small(f.name+' · 条件不符，保留旧值，不写入')

    const set=v=>patch({values:updateValue(r,f,v)}),v=resolvedValue(f,r)
    return box(visible===null&&div('mc-alert','显示条件尚未确定。'),f.required&&small('生成时必填'),f.kind==='公式'?text(f.name+' · '+displayValue(f,v,items)+'（只读，不执行）'):valueEditor(f,v,set,items),
     f.kind!=='公式'&&row(noteValue(f,r,items),!inherits(f,r)&&btn('恢复继承',()=>patch({values:updateValue(r,f,null,true)})),inherits(f,r)&&!blank(v)&&btn('设为未填写',()=>set(''))),
     valueProblem(f,v,items)&&div('mc-alert',valueProblem(f,v,items)),f.kind!=='公式'&&h(FieldMapping,{ctx,files,field:f,item:r,lib,change:mapping=>patch({mappingOverrides:{...r.mappingOverrides,[f.id]:mapping}})}))
   }),
   t&&h('details',null,h('summary',null,'预览生成范围'),small('按当前表单试算，不写入工程。'),
    text(objectIssue(t,r,items,true)||'实例约束已核对'),
    ...t.fields.map(f=>{
     const m=r.mappingOverrides?.[f.id]||f.mapping,v=resolvedValue(f,r)
     return text(f.name+' · '+displayValue(f,v,items)+' → '+(visibleField(f,r,t.fields)!==true||t.generation?.mode==='仅设计'?'不写入':m?.file?m.file+' · '+m.member:'未绑定'))
    })),
   old&&box(small('保留设计原文 · 受影响细则 '+r.rules.length),text(old.name+' → '+r.name),old.text!==r.text&&text(old.text+' → '+r.text)))
  submit=()=>{
   const name=r.name.trim()
   const issue=objectIssue(t,r,items)
   if(issue)return fail(issue)
   for(const f of t?.fields||[]){
    const problem=valueProblem(f,resolvedValue(f,r),items)
    if(problem)return fail(f.name+' · '+problem)
   }
   if(Object.values(r.mappingOverrides||{}).some(incomplete))return fail('请选择完整映射或明确恢复继承。')
   if(!name||items.some(x=>x.id!==r.id&&x.name===name&&x.kind===r.kind))return fail('条目名称为空或同类型已存在。')
   storeItem({...r,name,ownershipReview:null,rules:old&&(old.text!==r.text||JSON.stringify(old.values)!==JSON.stringify(r.values))?r.rules.map(invalidate):r.rules})
  }
 }
 else if(mode==='edge'){
  title=edit.index<0?'添加关系':'编辑关系'
  const sentence=e=>itemName(e.from)+'　'+e.kind+(e.kind==='关联'?' ↔ ':' → ')+itemName(e.to)
  body=h(Fragment,null,pick('起点','from',choices),row(pick('关联方式','kind',verbs),btn('交换端点',()=>patch({from:r.to,to:r.from}))),pick('目标','to',choices),
   box(edit.index>=0&&text('原关系 · '+sentence(edges[edit.index])),text('当前 · '+sentence(r))),
   edit.index>=0&&check('确认移除原关系，保留两端条目',edit.remove,v=>setEdit({...edit,remove:v})))
  submit=()=>{
   const next=edges.filter((_,i)=>i!==edit.index)
   if(!edit.remove){
    if(!find(items,r.from)||!find(items,r.to)||r.from===r.to)return fail('请选择两个不同条目。')
    if(next.some(e=>e.kind===r.kind&&(e.from===r.from&&e.to===r.to||r.kind==='关联'&&e.from===r.to&&e.to===r.from)))return fail('该关系已存在。')
    next.push({...r,origin:'manual'})
   }
   save({...lib,edges:next})
  }
 }else if(mode==='impact'){
  title='影响范围 · '+item.name
  body=h(Fragment,null,text('按有向关系反向查找，忽略共享和无方向关联。每项展示一条最短路径。此清单只反映设计关系。'),...impact(item.id),!pathsTo(edges,item.id).length&&small('暂无直接或间接依赖。'))
 }else if(mode==='rule'||mode==='check'){
  const old=find(item.rules,r.id),checking=mode==='check',bindings=[r,...(r.extraBindings||[])]
  title=(checking?'记录验证':'实现细则')+' · '+item.name
  if(!checking&&r.state==='已实现')action='确认已同步并保存细则'
  const scenarios=r.cases||[]
  const editCases=cases=>patch({cases})
  const caseFields=()=>box(small('玩法用例 · L1 至 L4 共用，L5 逐项实测'),
   !r.cases&&small('未拆分时以验收条件作为默认用例。新增后逐项重验玩法，保留旧记录。'),
   ...scenarios.map(c=>{
    const change=d=>editCases(scenarios.map(x=>x.id===c.id?{...c,...d}:x))
    const saved=old?.cases?.some(x=>x.id===c.id)
    return box(row(input('用例名称',c.name,v=>change({name:v})),saved?btn(c.excluded?'恢复适用':'排除用例',()=>change({excluded:!c.excluded})):btn('移除草稿',()=>editCases(scenarios.filter(x=>x.id!==c.id)))),
     input('操作步骤',c.steps,v=>change({steps:v}),'area'),row(input('用例输入',c.input,v=>change({input:v})),input('期望结果',c.expected,v=>change({expected:v}))),
     c.excluded&&row(input('排除理由',c.reason,v=>change({reason:v})),input('记录人',c.author,v=>change({author:v}))))
   }),
   btn('＋ 添加玩法用例',()=>editCases([...scenarios,{id:uid(),name:'',input:'',steps:'',expected:''}]),false,scenarios.length>=100),
   r.cases&&!scenarios.length&&small('无适用用例，标记为未覆盖。'))
  const changeBinding=(i,d)=>i?patch({extraBindings:r.extraBindings.map((x,j)=>i===j+1?{...x,...d}:x)}):patch(d)
  body=checking?h(Fragment,null,box(text(r.name),small('旧证据 '+(old.verifiedKey?.slice(0,10)||'无')+' · 当前 '+(old.evidenceKey?.slice(0,10)||'无')),text('验收条件'),text(r.test)),pick('手动验证记录','result',[['','请选择'],...results.slice(1,5)]),field('观察结果与新依据','note','area'),small('仅记录人工核对结果，不自动运行编译或游戏。')):
   h(Fragment,null,box(small('当前设计'),text(item.text)),field('细则名称','name'),r.flow?box(small('当前规则 · 请在可视化编排中修改'),text(r.text)):field('当前规则','text','area'),field('验收条件','test','area'),caseFields(),
    r.flow&&small('选择手写 Scripts 文件会自动填入 '+methods[r.flow.trigger]+'。保存绑定后展开细则，点击「预览写入」。缺少主方法时可预览新增，已有方法只替换方法体。'),
    ...bindings.map((binding,i)=>row(select('源码文件',binding.file,v=>changeBinding(i,{file:v,method:!i&&r.flow&&v?methods[r.flow.trigger]:''}),[['','未绑定'],...unique([...files.filter(f=>/\.cs$/i.test(f)),binding.file])]),input('方法或签名',binding.method,v=>changeBinding(i,{method:v})),i>0&&btn('移除',()=>patch({extraBindings:r.extraBindings.filter((_,j)=>i!==j+1)})))),
    btn('＋ 绑定其他方法',()=>patch({extraBindings:[...(r.extraBindings||[]),{file:'',method:''}]})),pick('实现状态','state',states),small('修改规则、条件或绑定后，原验证记录需重验。'))
  submit=()=>{
   if(!r.name.trim()||!r.text.trim()||!r.test.trim()||item.rules.some(x=>x.id!==r.id&&x.name===r.name.trim()))return fail('填写唯一细则名称、规则和验收条件。')
   if(!checking&&r.flow&&r.file&&r.method.trim().split('(')[0].trim()!==methods[r.flow.trigger])return fail('主方法需与编排时机匹配，请填写 '+methods[r.flow.trigger]+'。')
   if(!checking&&casesIssue(r.cases))return fail(casesIssue(r.cases))
   const valid=(!checking||!r.invalidBinding)&&bindings.every(x=>x.file&&files.includes(x.file)&&x.method.trim())
   if(checking){
    if(!results.slice(1,5).includes(r.result))return fail('请先选择验证结果。')
    if(r.syncRequired&&!['静态检查通过','验证失败'].includes(r.result))return fail('请先编辑本条细则，核对代码后确认已同步。')
    if(!valid||r.state!=='已实现'||item.needsSourceReview)return fail('请先绑定有效方法并核对实现状态。')
    if(!r.note.trim()||[old.note,...(old.history||[]).map(x=>x.note)].includes(r.note.trim()))return fail('请填写本次验证的新依据。')
   }
   if(!checking&&['已实现','已关联','部分实现'].includes(r.state)&&!valid)return fail('请绑定有效文件并填写方法。')
   if(checking)return storeItem(item,{},{verification:{itemId:item.id,ruleId:r.id,evidenceKey:old.evidenceKey,operationId:uid(),note:r.note.trim(),result:r.result}})
   const changed=old&&JSON.stringify(old)!==JSON.stringify(r)
   const updated={...(changed?invalidate(r):r),name:r.name.trim(),history:old?.history||[]}
   if(old&&old.note&&(changed||checking))updated.history=[...updated.history,{note:old.note,result:old.result,at:old.checkedAt||''}]
   storeItem({...item,rules:update(item.rules,updated)},{},r.state==='已实现'?{confirmImplementation:{itemId:item.id,ruleId:r.id}}:{})
  }
 }else if(mode==='preview'){
  title='AI 实现 · 材料预览'
  const target=edit.target||'当前细则'
  const scoped=item.rules.filter(x=>target==='当前细则'?x.id===r.id:target==='未实现项'?x.state!=='已实现':target==='验证失败项'?x.result==='验证失败':true)
  const fields=plannedFields(lib,item)
  const materials=['工程 · '+projectRoot,'基础库 · '+(ctx.state.project?.library||'请核对当前工程'),'所属机制 · '+item.groupIds.map(pathName).join('、'),item.name,item.text,...fields.values,...item.sources.map(s=>s.name+'\n'+s.text),...scoped.map(x=>[x.name,x.text,'验收 · '+x.test,...[x,...(x.extraBindings||[])].map(b=>[b.file,b.method].filter(Boolean).join(' · '))].join('\n')),'涉及 · '+pathsTo(edges,item.id).map(p=>itemName(p[0].from)).join('、'),'先核查已有代码与未决冲突，复用公共逻辑，仅返回建议差异。'].join('\n')
  body=h(Fragment,null,select('预览范围',target,v=>setEdit({...edit,target:v}),['当前细则','未实现项','验证失败项','本条目遗漏分析']),text('本页不提交任务。当前工程还有 '+waiting.length+' 条文档候选待核对。'),fields.error&&div('mc-alert',fields.error),box(text(materials)),ctx.openImplementation&&btn('前往实现区',()=>{close();ctx.openImplementation(item.id,r.id,materials,scoped,item,data.revision)},false,!!fields.error||item.needsSourceReview||!scoped.length||scoped.some(x=>x.invalidBinding)||waiting.some(c=>c.name===item.name&&c.text!==item.text)||item.sources.some(s=>s.stale)))
 }else if(mode==='inbox'){
  title='文档归组与复核'
  const filter=edit.filter||'',category=r.category||'全部'
  const rows=sourceRows(lib,candidates)
  const shown=rows.filter(o=>(category==='全部'||o.type===category)&&[o.c?.name,o.c?.docName,o.x?.name,o.source?.name].join(' ').includes(filter))
  const selected=r.ids||[]
  body=h(Fragment,null,input('筛选候选名称或文档',filter,v=>setEdit({...edit,filter:v})),
   row(...['全部','新增','重复','改动','歧义','删段','已废弃'].map(k=>btn(k+' '+rows.filter(o=>k==='全部'||o.type===k).length,()=>patch({category:k}),category===k))),
   small('同名需逐项决定。批量只创建无冲突的待归组条目，不改写文件。来源续接及忽略可在来源复核中处理。'),
   row(btn('勾选所示新增',()=>patch({ids:shown.filter(o=>o.type==='新增').map(o=>o.id)})),btn('清空选择',()=>patch({ids:[]})),btn('预览采纳 · '+selected.length,()=>modal('adopt',{ids:selected}),true,!selected.length)),
   ...shown.map(({id,type,x,c,source})=>{
    const files=x?fileList(x):[]
    const d=c||source
    return h('div',{className:'mc-box',key:id},
     row(type==='新增'&&check('勾选',selected.includes(id),v=>patch({ids:toggle(selected,id,v)})),h('strong',null,c?.name||x.name),small(type+' · '+(c?.docName||source?.name||'未命名')+' · L'+(d.line||'?')+' · '+(d.revision?.slice(0,10)||'旧修订'))),
     x&&box(small('当前 · '+x.name+' · '+(pathName(x.primaryGroupId)||'待归组')),text(x.text),small('关联细则 '+x.rules.length+' · '+(files.join('、')||'未绑定文件'))),
     small('来源片段'),text(d.text),
     c?btn('核对归属',()=>modal('candidate',{target:type==='歧义'?'':x?.id||'',kind:types.find(t=>!t.disabled&&t.name===c.kind)?.id||c.kind,group:suggestedGroup(groups,c),strategy:x&&type!=='歧义'?'append':'new',name:c.name},{candidate:c})):
     btn(type==='已废弃'?'预览恢复':'预览归档',()=>modal('source-action',{id:x.id,source,action:type==='已废弃'?'恢复':'归档'})))
   }),!shown.length&&small('此分区暂无记录。'))
 }else if(mode==='source-action'){
  const owner=find(items,r.id)
  title=r.action+'来源 · '+owner.name
  action='确认'+r.action
  const rules=r.source.exceptions||owner.rules.filter(k=>k.sourceId===r.source.sourceId)
  body=box(text(r.source.text),text('当前设计 · '+owner.text),small('受影响的特例 · '+(rules.map(k=>k.name).join('、')||'无')),small('保留当前对象和文件。特例恢复后需复核。'))
  submit=()=>{try{save(sourceDecision(lib,r.id,r.source.sourceId,r.action),()=>jump(r.id))}catch(e){fail(e.message)}}
 }else if(mode==='adopt'){
  title='批量采纳 · '+r.ids.length+' 个新增对象'
  body=box(small('归入待归组。只保存设计，不创建代码、发送任务或改变旧条目。'),...waiting.filter(c=>r.ids.includes(c.id)).map(c=>text(c.docName+' · '+c.kind+' / '+c.name)))
  action='确认新增'
  submit=()=>{try{save(sourceBatch(lib,candidates,r.ids),()=>jump('','unassigned'))}catch(e){fail(e.message)}}
 }else if(mode==='candidate'){
  title='确认归组'
  const c=edit.candidate,x=find(items,r.target)
  body=h(Fragment,null,box(small(c.docName+' · '+c.kind),text(c.text)),select('关联已有对象',r.target,v=>patch({target:v,strategy:v?'append':'new'}),[['','建立独立条目'],...choices]),
   x?h(Fragment,null,box(small('原设计 · '+x.name),text(x.text)),pick('冲突处理','strategy',[['append','只追加来源，沿用原规则'],['replace','采用新设计并复核旧实现'],['exception','仅在指定范围生效的特例']]),r.strategy==='exception'&&row(select('适用对象',r.appliesTo,v=>patch({appliesTo:v}),[['','请选择'],...choices]),field('生效条件','range'))):h(Fragment,null,field('新条目名称','name'),pick('对象类型','kind',[...unique([...builtins,c.kind]),...types.filter(t=>!t.disabled).map(t=>[t.id,t.name+' · 自定义'])]),pick('主要归属','group',[['','待归组'],...options])),
   row(btn('返回候选',()=>modal('inbox')),btn('暂缓',close),small('暂不处理可直接关闭。确认后不会自动写入代码。')))
  submit=()=>{
   if(!x&&(!r.name.trim()||items.some(t=>t.kind===r.kind&&t.name===r.name.trim())))return fail('请核对同名对象或另取名称。')
   const source=newSource(c)
   if(!x&&find(types,r.kind)?.disabled)return fail('此类型已停用，请选择其他类型。')
   if(x?.sources.some(y=>y.docId===source.docId&&y.designId===source.designId&&y.text===source.text))return fail('已有相同来源，请在来源复核中续接原修订。')
   const next=x?{...x,sources:[...x.sources,source]}:{id:uid(),kind:r.kind,name:r.name.trim(),...membership(r.group),text:c.text||'',values:{},sources:[source],rules:[]}
   if(x&&r.strategy==='exception'){
    if(!r.range?.trim()||!find(items,r.appliesTo))return fail('请选择适用对象并填写生效条件。')
    if(x.rules.some(k=>k.appliesTo===r.appliesTo&&k.scope===r.range.trim()))return fail('该对象已有同一条件的特例。')
    if(x.rules.some(k=>k.name==='特例 · '+c.name))return fail('请先核对或改名同名特例。')
    next.rules=[...x.rules,{...ruleTemplate(),sourceId:source.sourceId,appliesTo:r.appliesTo,scope:r.range.trim(),name:'特例 · '+c.name,text:itemName(r.appliesTo)+' · '+r.range.trim()+' · '+c.text,test:'只在 '+r.range.trim()+' 时生效，其他情况沿用原规则。',state:'待复核'}]
   }
   if(x&&r.strategy==='replace'&&x.text!==c.text){next.text=c.text||'';next.rules=x.rules.map(rule=>({...invalidate(rule),state:'待复核'}))}
   next.sourceDecisions=[...next.sourceDecisions||[],{at:new Date().toISOString(),action:r.strategy,sourceId:source.sourceId,old:x?.text,next:next.text,appliesTo:r.appliesTo,scope:r.range}]
   storeItem(next)
  }
 }
 return h(Fragment,null,main,h(ctx.Modal,{title,onClose:close,wide:true},
  h('fieldset',{className:'mc-dialog',disabled:busy,style:{border:0,minWidth:0}},body,
   div('mc-actions',error&&div('mc-alert',error),edit.discard&&small(mode==='resource'?'未保存的资源设置将丢失。':'未保存的编排将丢失。'),edit.discard&&btn('继续编辑',()=>setEdit({...edit,discard:false})),
    mode==='object-output'&&r.request.resource&&btn('返回修改',()=>modal('resource',resourceDraft(ctx.state.project,r.request.resource))),
    mode==='object-output'&&r.request.flowClass&&btn('返回修改',()=>modal('flow-class',r.request.flowClass)),
    btn(edit.discard?'放弃修改':submit?'取消':'关闭',close),submit&&btn(busy?'保存中…':action,submit,true,busy||!!edit.templatePending)))))
}
