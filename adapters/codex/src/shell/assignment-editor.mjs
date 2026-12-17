import {studioElement as h} from '../client-bridge.mjs'

export const other=to=>to==='dsh'?'codex':'dsh'
const names={codex:'Codex',dsh:'DSH'}
export const strategies={smart:'智能分工',manual:'手动分工',parallel:'分工并行',audit:'主从复核',compare:'独立对照'}
export const how={
 smart:'按正文长度在本机均衡两端工作量。可以拖动调整，核对前不会调用模型。',
 manual:'拖动条目到另一端，或用执行方下拉框分配。先列出的任务优先排队。',
 parallel:'按当前顺序轮流分给两端，每篇独立处理。实际并发数由服务控制。',
 audit:'一端执行整批任务，完成后将原文和提案一并交给另一端复核。',
 compare:'每篇各发给两端一次，分别提取。复核时按同一文档对照依据。'
}
export function distribute(rows,to,strategy){
 const items=rows.map((r,i)=>({id:r.id,i,weight:r.content?.length||1}))
 if(strategy==='smart')items.sort((a,b)=>b.weight-a.weight||a.i-b.i)
 const loads={[to]:0,[other(to)]:0}
 return Object.fromEntries(items.map(({id,i,weight})=>{
   const host=strategy==='smart'?(loads[to]<=loads[other(to)]?to:other(to)):strategy==='parallel'&&i%2?other(to):to
   loads[host]+=weight
   return [id,host]
 }))
}
export function setStrategy(rows,to,strategy){
 return {strategy,to,compare:strategy==='compare',assign:distribute(rows,to,strategy),display:'background',
   reviewer:strategy==='audit'?other(to):''}
}
export function ordered(rows,order){
 if(!order)return rows
 const map=new Map(rows.map(r=>[r.id,r]))
 if(order.length!==map.size||new Set(order).size!==map.size||order.some(id=>!map.has(id)))throw Error('任务范围已变化，请重新选择。')
 return order.map(id=>map.get(id))
}
export function AssignmentEditor({items,options,patch,hosts}){
 const {assign,to,order}=options
 const target=id=>Object.hasOwn(assign,id)&&assign[id]||to
 const change=delta=>patch({...delta,strategy:'manual'})
 const reassign=(id,host)=>change({assign:{...assign,[id]:host}})
 const move=(i,dir)=>{
   const next=[...order]
   next.splice(i+dir,0,...next.splice(i,1))
   change({order:next})
 }
 const type='application/x-studio-task'
 return h('div',{className:'ca-assign'},
   h('div',{className:'ca-lanes'},...Object.entries(names).map(([host,label])=>{
     const rows=items.filter(x=>target(x.id)===host)
     return h('section',{key:host,'data-destination':host,onDragOver:e=>{if(e.dataTransfer.types.includes(type))e.preventDefault()},
       onDrop:e=>{e.preventDefault();const id=e.dataTransfer.getData(type);if(items.some(x=>x.id===id))reassign(id,host)}},
       h('strong',null,label+' · '+rows.length),h('small',null,hosts?.[host]?.available?'在线':'离线'),
       h('div',null,...rows.map(item=>h('span',{key:item.id,draggable:true,title:item.name,
         onDragStart:e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData(type,item.id)}},'⠿ '+item.name))),
       !rows.length&&h('small',null,'拖到此处分配'))
   })),
   h('div',{className:'ca-worklist'},...items.map(({id,name,content},i)=>h('div',{key:id},
     h('small',null,i+1),h('span',{title:name},name),content!=null&&h('small',null,content.length+' 字'),
     h('select',{'aria-label':name+' 执行方',value:target(id),onChange:e=>reassign(id,e.target.value)},
        ...Object.entries(names).map(([key,label])=>h('option',{key,value:key},label))),
     ...[-1,1].map(dir=>h('button',{type:'button',className:'btn sm',key:dir,'aria-label':(dir===-1?'上移 ':'下移 ')+name,
       disabled:i+dir<0||i+dir>=items.length,onClick:()=>move(i,dir)},dir===-1?'↑':'↓'))))))
}
