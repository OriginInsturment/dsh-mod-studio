import {scores,defaultsFor} from './group-progress.mjs'
import {StateGraph,StepGraph} from './mechanism-graph.mjs'
import {jsonSlots} from './mapped-json.mjs'
import {percentTarget,resolvedValue} from './mechanism-values.mjs'
import {WorkButton,groupText} from './work-button.mjs'
import {Fragment,useState,useEffect} from 'react'
import {studioElement as h} from '../client-bridge.mjs'

const uid=()=>crypto.randomUUID()
const div=(className,...children)=>h('div',{className},...children)
const row=(...children)=>div('mc-row',...children)
const card=(...children)=>div('mc-box',...children)
const text=t=>div('mc-text',t)
const note=t=>h('small',null,t)
const warn=t=>div('mc-alert',t)
const btn=(title,click,disabled=false)=>h('button',{type:'button',className:'mc-action',disabled,onClick:click},title)
const label=(title,node)=>h('label',{style:{flex:1,minWidth:0}},div('mc-label',title),node)
const input=(title,value,change)=>label(title,h('input',{className:'mc-control',value:value??'',onChange:e=>change(e.target.value)}))
const select=(title,value,opts,fn)=>label(title,h('select',{className:'mc-control',value:value||'',onChange:e=>fn(e.target.value)},opts.map(([value,name])=>h('option',{value,key:value},name))))
const check=(title,value,fn)=>h('label',null,h('input',{checked:!!value,type:'checkbox',onChange:e=>fn(e.target.checked)}),title)
const names=(rows,id)=>rows.find(x=>x.id===id)?.name||'未指定'
const choices=rows=>[['','未指定'],...rows.map(x=>[x.id,x.name])]
const update=(xs,i,d)=>xs.map((x,j)=>i===j?{...x,...d}:x)
const swap=(xs,i,j)=>{const a=xs.slice();a.splice(j,0,...a.splice(i,1));return a}
export function Overview({group,items:all,lib,jump,scope,ctx,revision,history,outputs=[]}){
 const [direct,only]=useState(false),[rounds,setRounds]=useState(null),[error,warnLoad]=useState('')
 const items=direct?all.filter(i=>i.groupIds.includes(scope)):all
 const defaults=defaultsFor(lib.groups,scope)
 useEffect(()=>{
  let live=true
  setRounds(null);warnLoad('')
  ctx.api('b2-round-list',{projectRoot:ctx.state.root}).then(v=>{
   if(!live)return
   if(v.revision===revision)setRounds(v)
   else warnLoad('工程已变更，请刷新机制库。')
  },e=>{if(live)warnLoad(e.message)})
  return ()=>{live=false}
 },[ctx.state.root,revision,ctx.epoch])
 const result=rounds?.revision===revision?scores(items,rounds.history):null
 const [filter,set]=useState('成员')
 const rules=items.flatMap(x=>x.rules),files=x=>[...new Set([...x.rules.flatMap(r=>[r,...r.extraBindings||[]].map(b=>b.file).filter(Boolean)),...outputs.filter(o=>o.itemId===x.id).map(o=>o.file)])]
 const stale=x=>x.needsSourceReview||x.sources.some(s=>s.stale)||x.rules.some(r=>r.invalidBinding||r.state==='待复核'||r.result==='待重验')
 const life=group.lifecycle||{states:[],transitions:[],steps:[]}
 const list=items.filter(x=>filter==='成员'||(filter==='待复核'?stale(x):filter==='直接成员'?x.groupIds.includes(group.id):filter==='源码'?files(x).length:x.sources.length))
 return h(Fragment,null,h('h2',null,group.name),
  row(check('仅直接成员',direct,only),btn('整组实施计划',()=>ctx.openGroup(scope,direct)),btn('机制历史',history),
    h(WorkButton,{ctx,category:'mechanisms',title:'整组机制与细则',label:'分配整组 · '+items.length+' 项',
      note:'按「仅直接成员」选项确定范围，不受下方列表筛选影响。所有成员合并为一个任务。',text:()=>groupText(group,items,direct,lib)})),
  (group.description||group.goal||group.condition||group.original)&&card(
   group.description&&text(group.description),group.goal&&text('目标 · '+group.goal),group.condition&&text('运行条件 · '+group.condition),
   group.original&&h('details',null,h('summary',null,'机制原文'),text(group.original))),
  ...defaults.shared.map(g=>card(note('公共规则 · '+g.name),text(g.text))),
  (defaults.directory||defaults.namespace)&&card(note('新建建议 · 保留已有绑定'),
   defaults.directory&&text(defaults.directory+' · '+defaults.folderFrom),defaults.namespace&&text(defaults.namespace+' · '+defaults.nsFrom)),
  div('mc-card',text(items.length+' 个成员 · '+new Set(items.flatMap(x=>x.sources.map(s=>s.docId))).size+' 篇来源 · '+new Set(items.flatMap(files)).size+' 个文件'),
   !rules.length?note('尚未拆分细则'):!result?note(error||'核对分层证据中…'):h(Fragment,null,
    h('div',{style:{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(98px,1fr))',gap:8,margin:'12px 0'}},
     ...[['已实现','implemented'],['人工报告通过','manual'],['本版本分层通过','verified']].map(([label,k])=>
      h('div',{key:k,className:'mc-box mc-stat mc-stat-'+k},note(label),h('strong',null,result[k]+' / '+result.total),h('span',null,h('i',{style:{width:result[k]*100/result.total+'%'}}))))),
    result.conflict>0&&warn(result.conflict+' 条结论冲突，暂停计入通过。'),
    h('details',null,h('summary',null,'核对细则与分层证据 · '+result.total),
     ...result.details.map(d=>row(btn(d.name,()=>ctx.checkRule(d.item,d.rule)),note(d.status+' · 玩法用例 '+d.casePass+' / '+d.caseTotal)))))),

  !!life.states.length&&h('h3',null,'生命周期 · '+life.states.length+' 个状态'),
  ...life.transitions.map(t=>div('mc-card',names(life.states,t.from)+' → '+names(life.states,t.to),text(t.name),note(t.condition))),
  !!life.steps.length&&h('h3',null,'时序 · '+life.steps.length+' 步'),
  ...life.steps.map((s,i)=>div('mc-card',note((i+1)+'　'+s.order+' · '+names(lib.items,s.actor)),text(s.name),note([s.condition,s.effect,s.exception].filter(Boolean).join(' / ')),s.ruleId&&text('关联细则 · '+names(lib.items.flatMap(x=>x.rules),s.ruleId)))),
  row(...['成员','直接成员','待复核','来源','源码'].map(k=>btn(k,()=>set(k),filter===k))),
  note('当前筛选 · '+filter+' · '+list.length+' 项'),
  ...list.map(x=>div('mc-card',row(btn(x.name+' ↗',()=>jump(x.id,scope)),note(x.primaryGroupId===scope?'主归属':x.sharedGroupIds.includes(scope)?'共享':'下级成员'),stale(x)&&warn('待复核')),filter==='源码'&&files(x).map(f=>btn(f,()=>ctx.openCode(f,'',x.id))),filter==='来源'&&text(x.sources.map(s=>s.name).join('、')))))
}
export function validateLife(life){
 const {states,transitions,steps}=life
 if([...states,...transitions,...steps].some(x=>!x.name?.trim()))return '请填写每个状态、事件及步骤的名称。'
 if(new Set(states.map(s=>s.name.trim())).size!==states.length)return '同一机制中的状态名称不能重复。'
 if(transitions.some(t=>[t.from,t.to].some(k=>!states.some(s=>s.id===k))))return '请为每项转换选择有效的起点与终点。'
 if(steps.some(s=>s.repeat&&!s.stop?.trim()))return '重复执行的步骤须填写终止条件。'
 for(const s of steps){
  const path=[]
  let node=s
  while(node){
   if(path.includes(node.id))return '顺序冲突 · '+[...path,node.id].map(k=>names(steps,k)).join(' → ')
   path.push(node.id);node=steps.find(x=>x.id===node.before)
  }
 }
 if(steps.some((s,i)=>s.before&&!steps.slice(0,i).some(x=>x.id===s.before)))return '前置步骤必须位于当前步骤之前，请调整顺序。'
 return ''
}
export function Lifecycle({value,patch:commit,lib}){
 const [history,remember]=useState([])
 const patch=delta=>{remember([...history.slice(-29),value]);commit(delta)}
 const [tab,change]=useState('状态')
 const [msg,error]=useState('')
 const {states,transitions,steps}=value
 const rules=lib.items.flatMap(x=>x.rules.map(r=>({...r,name:x.name+' / '+r.name})))
 function remove(key,x){
  if(key==='states'&&transitions.some(t=>[t.from,t.to].includes(x.id))||key==='steps'&&steps.some(s=>s.before===x.id))return error('请先解除引用此项的转换或前置步骤。')
  error('');patch({[key]:value[key].filter(y=>y!==x)})
 }
 const add=(k,title,defaults)=>btn('＋ '+title,()=>patch({[k]:[...value[k],{...defaults,id:uid(),name:''}]}))
 const panel=(k,form)=>value[k].map((x,i)=>{
  const field=(name,key)=>input(name,x[key],val=>patch({[k]:update(value[k],i,{[key]:val})}))
  const pick=(name,key,options)=>select(name,x[key],options,val=>patch({[k]:update(value[k],i,{[key]:val})}))
  return h('div',{key:x.id,className:'mc-box'},
   row(note(String(i+1)),field(k==='states'?'状态名称':k==='transitions'?'触发事件':'步骤名称','name'),btn('↑',()=>patch({[k]:swap(value[k],i,i-1)}),!i),btn('↓',()=>patch({[k]:swap(value[k],i,i+1)}),i===value[k].length-1),btn('移除',()=>remove(k,x))),
   ...form(x,field,pick,i))
 })
 const preview=tab==='状态图'||tab==='时序图'
 return h(Fragment,null,row(...['状态','转换','时序','状态图','时序图'].map(t=>btn(t,()=>{change(t);error('')},tab===t)),btn('撤销',()=>{error('');commit(history.at(-1));remember(history.slice(0,-1))},!history.length)),note('作者定义的设计顺序。未确认的步骤可保留为顺序未定，保存不会重排源码。'),msg&&warn(msg),
  preview&&note('设计预览 · 包含当前未保存的修改，未采集游戏实测轨迹。'),
  preview&&h(tab==='状态图'?StateGraph:StepGraph,{key:history.length,life:value,lib}),
  tab==='状态'&&h(Fragment,null,...panel('states',(x,f)=>[f('状态说明','description')]),add('states','状态',{})),
  tab==='转换'&&h(Fragment,null,...panel('transitions',(x,f,p)=>[row(p('起点','from',choices(states)),p('终点','to',choices(states))),f('触发条件','condition'),p('对应细则','ruleId',choices(rules))]),add('transitions','转换',{})),
  tab==='时序'&&h(Fragment,null,...panel('steps',(x,f,p,i)=>[
   row(p('参与对象','actor',choices(lib.items)),p('关联细则','ruleId',choices(rules))),
   row(p('执行方式','order',['顺序未定','依次','并行','分支'].map(n=>[n,n])),p('前置步骤','before',choices(steps.filter(y=>x!==y)))),
   row(f('触发条件','condition'),f('效果','effect')),row(f('例外','exception'),f('原文依据','evidence')),
   row(f('优先级与平局处理','priority'),f('每事件 / 回合限制','limit')),
   row(p('重入策略','reentry',[['','待确认'],['拒绝','拒绝'],['排队','排队'],['限制','限制层数']]),f('重置与清理','cleanup')),
   f('存档字段与读档恢复','persistence'),
   check('重复执行',x.repeat,v=>patch({steps:update(steps,i,{repeat:v})})),x.repeat&&f('终止条件','stop')]),add('steps','步骤',{order:'顺序未定'})))
}
function mappedValue(value,kind){
 if(value===undefined||value===null||value==='')return null
 if(['整数','小数','数字','百分比'].includes(kind))return /^-?(0|[1-9]\d*)(\.\d+)?$/.test(String(value))?String(value):null
 if(kind==='是非')return value==='是'||value===true?'true':value==='否'||value===false?'false':null
 return JSON.stringify(value)
}
export function FieldMapping({ctx,files,field,item,lib,change}){
 const [open,toggle]=useState(false),[result,set]=useState(null)
 const active=item?item.mappingOverrides?.[field.id]:field.mapping
 const mapping=active||field.mapping
 const file=mapping?.file
 const json=/\.json$/i.test(file)
 const meta=ctx.state.designFiles?.find(f=>f.path===file)
 const declarations=meta?.declarations||[]
 const candidates=declarations.filter(c=>c.className===mapping?.className&&c.namespace===mapping?.namespace)
 const klass=candidates.length===1?candidates[0]:null
 const members=klass?.members?.filter(m=>['字段','属性'].includes(m.kind))||[]
 const matches=members.filter(m=>m.name===mapping?.member)
 const stale=!!mapping?.fingerprint&&((json?result?.digest&&result.digest!==mapping.fingerprint:mapping.fingerprint!==meta?.fingerprint)||result?.changed)
 const clash=item&&file&&mapping?.member&&lib.items.some(x=>{
  const type=lib.types.find(t=>t.id===x.kind)
  return type?.fields.some(f=>{
   if(item.id===x.id&&field.id===f.id)return false
   const t=x.mappingOverrides?.[f.id]||f.mapping
   return t?.file===file&&t.className===mapping.className&&t.namespace===mapping.namespace&&t.member===mapping.member
  })
 })
 useEffect(()=>{
  let live=true;set(null)
  if(open&&file&&(json||matches.length===1))ctx.api('project-file-read',{projectRoot:ctx.state.root,path:file}).then(async ({text})=>{
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
   const hash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')
   if(json){
    if(live)set({digest:hash,slots:jsonSlots(text),file})
    return
   }
   const changed=hash!==meta?.fingerprint
   if(live)set({changed,line:text.split(/\r?\n/)[matches[0].line-1]})
  }).catch(e=>{if(live)set({error:e.message})})
  return ()=>{live=false}
 },[open,file,mapping?.className,mapping?.namespace,mapping?.member,ctx.state.root,matches.length,meta?.fingerprint])
 const fragment=result?.line||''
 const value=item?mappedValue(field.kind==='百分比'?percentTarget(field,resolvedValue(field,item)):resolvedValue(field,item),field.kind):null
 const simple=fragment.match(/^(\s*(?:public|internal|private|protected)\s+const\s+(int|bool|string)\s+([A-Za-z_]\w*)\s*=\s*)(-?\d+|true|false|"(?:[^"\\]|\\.)*")(\s*;\s*)$/)
 const preview=!!mapping?.fingerprint&&!clash&&!stale&&simple&&simple[3]===mapping?.member&&value!=null&&simple[2]===({'文本':'string','数字':'int','整数':'int','是非':'bool'})[field.kind]&&(!['整数','数字'].includes(field.kind)||Number.isInteger(Number(value))&&Number(value)>=-2147483648&&Number(value)<=2147483647&&!value.includes('.'))
 const patch=d=>change({...mapping,...d})
 return h('details',{onToggle:e=>toggle(e.currentTarget.open)},
  h('summary',null,'代码映射 · '+(item&&active?'对象覆盖':item&&mapping?'继承类型':mapping?'类型默认':'未绑定')),
  open&&h(Fragment,null,
   select('C# 源码或 JSON 配置',file,[['','请选择'],...uniqueFiles(files,file).map(x=>[x,x])],v=>change(v?{file:v}:item?{file:''}:null)),
   json&&result?.file===file&&h(Fragment,null,
    select('配置键',mapping.member,[['','请选择'],...[...result.slots].map(([key,slot])=>[key,key+' · '+slot.before.slice(0,100)])],v=>patch({member:v,before:result.slots.get(v)?.before,fingerprint:result.digest})),
    stale&&result.slots.has(mapping.member)&&btn('确认新值并更新绑定',()=>patch({fingerprint:result.digest,before:result.slots.get(mapping.member).before}))),
   file&&!json&&select('声明类型',klass?String(declarations.indexOf(klass)):'',[['','请选择'],...declarations.map((c,i)=>[String(i),[c.namespace,c.className].filter(Boolean).join('.')])],i=>{
    const c=declarations[i];patch({className:c?.className||'',namespace:c?.namespace,member:'',fingerprint:meta?.fingerprint})
   }),
   file&&!json&&select('成员',mapping.member,[['','请选择'],...members.map(m=>[m.name,m.kind+' · '+m.name])],v=>patch({member:v,fingerprint:meta?.fingerprint})),
   !file&&note('绑定只记录对应位置。无有效目标时不会根据共享分组推断代码目录。'),
   file&&!meta&&warn('文件未索引，请重扫。原绑定保留。'),
   stale&&warn('文件摘要已变化。请核对当前内容并重新绑定。'),
   clash&&warn('该写点已有其他对象或字段使用，请先核对覆盖关系。'),
   file&&!json&&matches.length!==1&&warn('未唯一定位成员，请重新选择。'),
   result?.error&&warn(result.error),
   fragment&&h('pre',{className:'mc-text'},fragment),
   json&&note('仅绑定已有配置值。保存后从批量写入预览差异。'),
   item&&file&&!json&&(preview?h(Fragment,null,note('仅显示常量差异，保存只写入设计映射。'),h('pre',{className:'mc-text'},'- '+fragment+'\n+ '+simple[1]+value+simple[5])):note('仅作源码参考。未提供值、目标冲突或复杂表达式需另行核对。')),
   active&&btn(item?'恢复继承':'解除映射',()=>change(null))))
}
function uniqueFiles(files,file){return [...new Set([...files,file].filter(Boolean))]}
