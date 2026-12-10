import {h,hint,btn} from './design-ui.mjs'
import {entityPage,details,arr,show,section,pairs,table,expressions,snippets,evidenceTable} from './entity-view.mjs'
export function monsterDetail(e){
 const d=details(e),tiers=arr(d.tiers).map(t=>({...t,hp:t?.hp??null,mismatch:t?.damage!=null&&t?.intent!=null&&t.damage!==t.intent}))
 const min=expressions(e,'MinInitialHp'),max=expressions(e,'MaxInitialHp')
 const moves=arr(d.moves).slice(),encounters=arr(d.encounters).slice()
 for(const {source,m} of snippets(e?.files,/\b(\w+)\.FollowUpState\s*=\s*([^;{}]{1,150});/g))
   moves.push({name:m[1]+' · '+source,next:m[2]})
 const id=e?.className
 if(/^[A-Za-z_]\w*$/.test(id||''))for(const {source,m} of snippets(e?.references,new RegExp('\\bMonster\\s*<\\s*'+id+'\\s*>\\s*\\(\\s*\\)(?:\\.ToMutable\\(\\))?','g')))
   encounters.push({act:source,others:m[0]+' · 引用，未确认同场'})
 if(min.length||max.length)tiers.push({name:'代码 · '+[...min,...max].map(v=>v.source).join('、'),hp:show(min.map(v=>v.value).join('、'))+' – '+show(max.map(v=>v.value).join('、'))})
 return {tiers,moves,encounters,ruleIds:arr(e?.design?.rules)}
}
export function ruleDetail(e){
 const d=details(e)
 return {appliesTo:arr(d.appliesTo),values:d.values,mechanismIds:arr(d.mechanismIds||e?.design?.mechanisms)}
}
export function MonstersPage(props){
 const {rows,select,actions}=props,{chosen:x,allRows,evidence}=actions
 const rules=rows.filter(r=>r.kind==='monsterRule'),monsters=rows.filter(r=>r.kind==='monster')
 const r=ruleDetail(evidence),d=monsterDetail(evidence)
 const links=(items,ids=[])=>{
   const missing=ids.filter(id=>id!=='all'&&!items.some(t=>t.id===id))
   return h('div',{className:'dd-relations'},
     ...items.map(t=>h('span',{key:t.id},btn(t.name,()=>select(t.id)),h('code',null,' '+t.id))),
     ...missing.map((id,i)=>h('code',{key:i},show(id)+' · 未定位')),
     !items.length&&!missing.length&&hint('尚无已确认关联'))
 }
 return entityPage(props,[{name:'怪物规则',rows:rules,icon:'scroll',note:'按小怪、精英和 Boss 区分',color:'#ba9fff'},
   {name:'怪物',rows:monsters,icon:'monster',note:'生命、行动和遭遇',color:'#ef8a6a'}],
   x?.kind==='monsterRule'?h('div',null,
    section('适用于',r.appliesTo.includes('all')&&hint('全部怪物'),pairs({'取值':r.values}),links(allRows.filter(m=>m.kind==='monster'&&
      (m.rules?.includes(x.id)||r.appliesTo.includes(m.id)||r.appliesTo.includes('all'))),r.appliesTo)),
    section('相关机制',hint(r.mechanismIds.join('、')||'未识别'))):
   h('div',null,evidenceTable(evidence,/\b(?:\w*Damage|\w*Hits|MoveState|FollowUpState|\w*AttackIntent|DamageCmd\.Attack|AscensionHelper)\b[^;{}\n]{0,200}/g),section('生命与伤害（按进阶）',table(['进阶','生命','伤害','意图'],d.tiers.map(t=>[t.name,t.hp,t.damage==null?null:show(t.damage)+(t.hits?' × '+t.hits:''),t.intent])),
    d.tiers.some(t=>t.mismatch)&&h('strong',{role:'alert'},'意图和伤害数值不一致，请核对。')),
    section('行动循环',table(['行动','后续'],d.moves.map(m=>[m?.name,m?.next]))),
    section('遭遇',table(['出现幕','同场怪物'],d.encounters.map(a=>[a?.act,a?.others]))),
    section('受哪些规则影响',links(allRows.filter(t=>t.kind==='monsterRule'&&(d.ruleIds.includes(t.id)||arr(t.design?.details?.appliesTo).some(v=>v===x?.id||v==='all'))),d.ruleIds))))
}
