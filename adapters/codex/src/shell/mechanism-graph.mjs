import {Fragment,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'

const div=(className,...children)=>h('div',{className},...children)
const note=value=>h('small',null,value)
const name=x=>x?.name?.trim()||'未命名'
const action=(label,onClick,disabled=false)=>h('button',{className:'mc-action',type:'button',onClick,disabled},label)
const fields=rows=>h('dl',{className:'mg-fields'},...rows.filter(([,v])=>v!=null&&v!=='').map(([k,v])=>
 h(Fragment,{key:k},h('dt',null,k),h('dd',null,v))))
const index=rows=>new Map(rows.map(x=>[x.id,x]))
function ruleName(lib){
 const labels=new Map()
 for(const x of lib.items)for(const r of x.rules)labels.set(r.id,labels.has(r.id)?'细则标识重复，待复核':x.name+' / '+r.name)
 return id=>id?labels.get(id)||'关联细则失效':''
}

// Show each edge once. A symmetric link has no implied execution or dependency direction.
export function neighborhood(edges,id){
 const incoming=[],outgoing=[],related=[]
 for(const edge of edges){
  if(edge.from!==id&&edge.to!==id)continue
  if(edge.kind==='关联')related.push({edge,other:edge.from===id?edge.to:edge.from})
  else if(edge.from===id)outgoing.push({edge,other:edge.to})
  else incoming.push({edge,other:edge.from})
 }
 return {incoming,outgoing,related}
}
export function RelationGraph({lib,members,kindName,trail:initial,open}){
 const [trail,set]=useState(initial)
 const items=index(lib.items),current=items.get(trail.at(-1))
 if(!current)return div('mg-empty','此范围暂无条目。添加条目后即可查看关系。')
 const scope=index(members)
 const caption=x=>kindName(x.kind)+(scope.has(x.id)?'':' · 范围外')
 const visit=id=>{if(id!==current.id)set([...trail.slice(-49),id])}
 const {incoming,outgoing,related}=neighborhood(lib.edges,current.id)
 const column=(title,links,side)=>div('mg-links mg-'+side,
  note(title+' · '+links.length),
  ...links.map(({edge,other})=>{
   const node=items.get(other)
   return h('button',{type:'button',className:'mg-node',key:JSON.stringify([edge.kind,other]),onClick:()=>visit(other),disabled:!node},
    side==='out'&&h('span',null,'→ '+edge.kind),
    div('mg-label',h('b',null,node?node.name:'失效条目'),note(node&&caption(node))),
    side==='in'&&h('span',null,edge.kind+' →'),side==='both'&&h('span',null,'↔'))
  }),!links.length&&div('mg-empty','无'))
 return div('mg-map',
  div('mc-row',action('← 上一节点',()=>set(trail.slice(0,-1)),trail.length===1),
   h('label',{className:'mg-picker'},'中心条目',h('select',{className:'mc-control',value:current.id,onChange:e=>visit(e.target.value)},
    ...(!scope.has(current.id)?[current,...members]:members).map(x=>h('option',{key:x.id,value:x.id},x.name+' · '+caption(x))))),
   action('打开条目 ↗',()=>open(current,trail))),
  note('箭头从起点指向目标，沿关系选择节点可继续查看。仅显示已记录的直接关系。'),
  div('mg-network',
   column('指向中心',incoming,'in'),
   h('div',{className:'mg-center','aria-live':'polite'},note(caption(current)),h('strong',null,current.name),note(current.rules.length+' 条细则 · '+current.sources.length+' 个来源')),
   column('中心指向',outgoing,'out')),
  !!related.length&&column('双向关联',related,'both'),
  !incoming.length&&!outgoing.length&&!related.length&&note('尚无关系。可以打开条目，选择「添加关系」。'),
  fields([['当前设计',current.text||'未填写'],['实现细则',current.rules.map(r=>r.name).join('、')]]))
}

const tile=(id,selected,onClick,...children)=>h('button',{type:'button',key:id,'aria-pressed':selected,className:'mg-tile',onClick},...children)
export function StateGraph({life,lib}){
 const {states,transitions}=life
 const [trail,set]=useState([])
 const all=index(states),rule=ruleName(lib)
 const current=all.get(trail.at(-1))
 const visit=id=>{if(id!==current?.id)set([...trail.slice(-49),id])}
 const visible=current?transitions.filter(t=>t.from===current.id||t.to===current.id):transitions
 function endpoint(id){
  const s=all.get(id)
  return h('button',{type:'button',className:'mg-endpoint',onClick:()=>visit(id),disabled:!s,'aria-pressed':!!s&&s===current},s?name(s):'待指定')
 }
 return div('mg-map',
  div('mc-row',action('← 返回',()=>set(trail.slice(0,-1)),!trail.length),action('全部转换',()=>set([]),!current),
   note(states.length+' 个状态 · 显示 '+visible.length+' / '+transitions.length+' 项转换')),
  !states.length&&div('mg-empty','请先在「状态」添加状态，再到「转换」设置触发事件。'),
  div('mg-states',...states.map(s=>tile(s.id,current===s,()=>visit(s.id),name(s)))),
  current&&fields([['状态说明',current.description||'未填写']]),
  !!states.length&&!visible.length&&div('mg-empty','尚未定义关联转换。'),
  ...visible.map(t=>h('div',{key:t.id,className:'mg-transition'},
   endpoint(t.from),div('mg-event',h('b',null,name(t)),
    note(t.condition||'触发条件待补充'),t.ruleId&&note('细则 · '+rule(t.ruleId)),
    h('span',null,t.from&&t.from===t.to?'↻':'→')),endpoint(t.to))))
}
export function StepGraph({life,lib}){
 const [trail,set]=useState([life.steps[0]?.id])
 const steps=life.steps,all=index(steps),actors=index(lib.items),rule=ruleName(lib)
 const step=all.get(trail.at(-1))||steps[0]
 if(!step)return div('mg-empty','在「时序」添加步骤后，可查看执行方式、前置和异常分支。')
 const visit=id=>{if(id!==step.id)set([...trail.slice(-49),id])}
 const back=()=>set(trail.slice(0,-1))
 const actor=s=>s.actor?actors.get(s.actor)?.name||'对象失效':'参与方待确认'
 const link=id=>all.has(id)?action(name(all.get(id)),()=>visit(id)):'前置失效'
 const next=steps.filter(s=>s.before===step.id)
 return div('mg-map',
  div('mc-row',action('← 返回',back,trail.length<2),note('编号仅供定位。顺序以显式前置为准，优先级与平局处理按设计记录展示。')),
  div('mg-time',
   div('mg-rail',...steps.map((s,i)=>tile(s.id,s===step,()=>visit(s.id),
    h('span',null,i+1),div('mg-label',h('b',null,name(s)),note((s.order||'顺序未定')+' · '+actor(s)))))),
   h('div',{className:'mg-detail','aria-live':'polite'},h('strong',null,name(step)),
    fields([['执行方式',step.order||'顺序未定'],['参与对象',actor(step)],['关联细则',rule(step.ruleId)],
     ['显式前置',step.before?link(step.before):'未指定'],['优先级',step.priority||'待确认'],
     ['触发条件',step.condition],['效果',step.effect||'待补充'],['例外',step.exception],
     ['触发限制',step.limit],['重入策略',step.reentry||'待确认'],['重复执行',step.repeat?'终止条件 · '+(step.stop||'待确认'):'否'],
     ['重置清理',step.cleanup],['读档恢复',step.persistence],['原文依据',step.evidence],
     ['后续步骤',next.length?div('mc-row',...next.map(s=>link(s.id))):'未指定']]))))
}
