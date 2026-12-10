import {useState,useEffect} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {btn,hint,input,select,field,area} from './content-ui.mjs'

export function invalidTargets(stages=[]){
  const ids=new Set(stages.map(s=>s.id))
  return stages.flatMap(s=>(s.options||[]).filter(o=>!ids.has(o.target)).map(o=>({stage:s.id,option:o.id,target:o.target})))
}
function fresh(prefix,items){
  let i=1
  while(items.some(x=>x.id===prefix+i))i++
  return prefix+i
}
function locate(i,j){
  const target=document.getElementById(j==null?'ct-stage-'+i:'ct-option-'+i+'-'+j)
  if(!target)return
  target.closest('details').open=true
  target.scrollIntoView({block:'center'})
  target.querySelector(j==null?'input':'select')?.focus({preventScroll:true})
}
function routes(stages){
  return stages.flatMap((s,i)=>(s.options||[]).map((o,j)=>{
    const end=stages.find(t=>t.id===o.target)
    return {i,j,target:o.target,text:(s.title||s.id)+' → '+(o.title||o.id)+' → '+(end?.title||end?.id||'失效：'+(o.target||'未指定'))}
  }))
}
const jump=({i,j,text})=>btn(text,()=>locate(i,j),'tiny ct-route',{key:i+'-'+j})
export function EventSummary({stages=[]}){
  const links=routes(stages)
  return h('div',{className:'ct-routes'},h('b',null,'页面 → 选项 → 目标页'),
    stages.map((s,i)=>h('div',{key:i},btn(s.title||s.id,()=>locate(i),'tiny'),...links.filter(r=>r.i===i).map(jump))),
    hint('选项效果仅为文字说明。'))
}
export function EventFields({draft,setDraft,pendingPage}){
  const [pending,remove]=useState(pendingPage)
  useEffect(()=>{if(pending)document.getElementById('ct-delete-stage')?.scrollIntoView({block:'center'})},[pending])
  const stages=draft.stages||[],ids=stages.map(s=>s.id)
  const end=stages.find(s=>s.terminal)?.id||'END'
  const save=stages=>setDraft({...draft,stages})
  const changes=invalidTargets(stages)
  function add(){
    const blocked=changes.map(x=>({id:x.target}))
    const id=fresh('PAGE_',[...stages,...blocked])
    save([...stages.filter(s=>!s.terminal),{id,uid:id,title:'新页面',description:'',options:[{id:'LEAVE',title:'离开',description:'',target:end}]},...stages.filter(s=>s.terminal)])
  }
  return h('div',{className:'tree'},
    hint('选项效果仅保存为文字说明。删除页面前可先改指向。'),
    stages.map((s,i)=>{
      const set=patch=>save(stages.map((v,j)=>i===j?{...v,...patch}:v))
      const options=s.options||[]
      const affected=pending===s.id?routes(stages).filter(r=>r.i!==i&&r.target===s.id):[]
      return h('section',{className:'pg',id:'ct-stage-'+i,key:s.uid||s.id},
        h('div',{className:'ph3'},h('b',null,s.terminal?'结束页':i===0?'初始页':'事件页'),h('code',null,s.id),
          i>0&&!s.terminal&&btn('删除页面',()=>remove(s.id),'tiny danger')),
        pending===s.id&&h('div',{className:'ct-routes',id:'ct-delete-stage',role:'group','aria-label':'删除页面前检查'},
          hint('删除「'+(s.title||s.id)+'」将影响 '+affected.length+' 个选项。点击选项可先改指向。'),
          ...affected.map(jump),btn('保留页面',()=>remove(null),'tiny'),
          btn('确认删除页面',()=>{remove(null);save(stages.filter((_,j)=>j!==i))},'tiny danger')),
        h('div',{className:'ct-stageFields'},field('页面标题',input(s.title,title=>set({title}))),
        field('页面正文',area(s.description,description=>set({description})))),
        !s.terminal&&options.map((o,j)=>{
          const patch=p=>set({options:options.map((v,k)=>k===j?{...v,...p}:v)})
          const broken=!ids.includes(o.target)
          return h('div',{className:'op ct-option',id:'ct-option-'+i+'-'+j,key:o.uid||o.id},h('span',null,j<26?String.fromCharCode(65+j):j+1),
            field('选项名称',input(o.title,title=>patch({title}))),
            field('效果说明',input(o.description,description=>patch({description}))),
            field('目标页',select('目标页',o.target,[...ids,...(broken?[o.target||'']:[])],target=>patch({target}),
              {...Object.fromEntries(stages.map(v=>[v.id,(v.terminal?'结束':'转到')+' · '+v.title])),...(broken?{[o.target||'']:'失效 · '+(o.target||'未指定')}:{})})),
            btn('×',()=>set({options:options.filter((_,k)=>j!==k)}),'tiny danger',{'aria-label':'删除选项'}),
            broken&&h('strong',{role:'alert',className:'ct-warning'},'目标页已失效，请重新选择。'))
        }),
        !s.terminal&&btn('＋ 添加选项',()=>set({options:[...options,{id:fresh('OPTION_',options),title:'新选项',description:'',target:end}]}),'tiny'))
    }),btn('＋ 添加页面',add))
}
