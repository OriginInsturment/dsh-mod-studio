import {useLayoutEffect} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {btn,hint} from './content-ui.mjs'

// The host uppercases identifiers, maps START to INITIAL and may suffix a
// duplicate ID. Reject ambiguous links before this lossy normalization.
export function graphIssue(stages){
  const pages=new Set()
  for(const [i,stage] of stages.entries()){
    const id=String(stage.id??'').toUpperCase()
    if(!/^[A-Z_][A-Z0-9_]*$/.test(id)||pages.has(id)||id==='START'||
      (i===0)!==(id==='INITIAL')||id==='END'&&!stage.terminal||i===0&&stage.terminal)
      return '请核对页面标识：首个页面为 INITIAL，结束页保留 END，其余标识须唯一且仅含字母、数字或下划线，不能以数字开头。'
    pages.add(id)
    const keys=new Set()
    for(const option of stage.options||[]){
      const key=String(option.id??'').toUpperCase()
      if(!/^[A-Z0-9_]+$/.test(key)||keys.has(key))return '页面 '+id+' 的选项标识不能为空或重名，仅可使用字母、数字或下划线。'
      keys.add(key)
    }
  }
  return ''
}

export function invalidTargets(stages=[]){
  const ids=new Set(stages.map(s=>s.id))
  return stages.flatMap(s=>(s.options||[]).filter(o=>!ids.has(o.target)).map(o=>({stage:s.id,option:o.id,target:o.target})))
}
function locate(i,j){
  const target=document.getElementById(j==null?'ct-stage-'+i:'ct-option-'+i+'-'+j)
  if(!target)return
  const details=target.closest('details')
  if(details)details.open=true
  target.scrollIntoView({block:'center'})
  target.querySelector(j==null?'input:not(:disabled),textarea':'select')?.focus({preventScroll:true})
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

export function StageRemoval({stages,pending,cancel,confirm}){
  useLayoutEffect(()=>{document.getElementById('ct-delete-stage')?.scrollIntoView({block:'center'})},[pending])
  const stage=stages.find(s=>s.uid===pending.uid&&s.id===pending.id)
  if(!stage||stage.terminal||stage===stages[0])return null
  const affected=routes(stages).filter(r=>stages[r.i]!==stage&&r.target===stage.id)
  const effects=stage.options.reduce((n,o)=>n+(o.effects?.length||0),0)
  return h('div',{className:'ct-routes panel',id:'ct-delete-stage',role:'group','aria-label':'删除页面前检查'},
    hint('删除「'+(stage.title||stage.id)+'」将影响 '+affected.length+' 个选项。点击选项可先改指向。'),
    effects>0&&hint('页面内的 '+effects+' 项选项效果也会随之删除。'),
    ...affected.map(jump),btn('保留页面',cancel,'tiny'),
    btn('确认删除页面',()=>confirm(stages.filter(s=>s!==stage)),'tiny danger'))
}
