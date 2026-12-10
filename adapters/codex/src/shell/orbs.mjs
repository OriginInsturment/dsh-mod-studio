import {h,hint} from './design-ui.mjs'
import {entityPage,details,arr,section,pairs,table,snippets,expressions,compared,evidenceTable} from './entity-view.mjs'
const flag=v=>typeof v==='boolean'?v:null
export function orbDetail(e){
 const d=details(e)
 const id=e?.className,channels=arr(d.channels).slice()
 if(/^[A-Za-z_]\w*$/.test(id||'')){
   const calls=new RegExp('\\bOrbCmd\\s*\\.\\s*Channel\\s*(?:<\\s*'+id+'\\s*>\\s*\\(|\\([^;{}]{0,160}?(?:new\\s+'+id+'\\s*\\(|Orb\\s*<\\s*'+id+'\\s*>\\s*\\())','g')
   for(const {source} of snippets([...arr(e?.references),...arr(e?.files)],calls))
     channels.push({name:source,kind:'代码 · 明确引导'})
 }
 const effect=(x,name)=>({timing:x?.timing,effect:x?.effect,value:compared(x?.value,expressions(e,name)),focus:flag(x?.focus)})
 return {passive:effect(d.passive,'PassiveVal'),evoke:effect(d.evoke,'EvokeVal'),channels,
   randomPool:compared(flag(d.randomPool),expressions(e,'IncludeInRandomPool'))}
}
export function OrbsPage(props){
 const d=orbDetail(props.actions.evidence)
 const effect=(title,v)=>[h('h5',null,title),v.timing,v.effect,v.value,v.focus]
 return entityPage(props,[{name:'充能球',rows:props.rows,note:'被动、激发与引导来源',icon:'orb',color:'#5fc4c9'}],
  h('div',null,evidenceTable(props.actions.evidence,/\b(?:PassiveVal|EvokeVal|ModifyOrbValue|IncludeInRandomPool|AfterTurnEnd|AfterTurnStart|BeforeTurnEnd|BeforeTurnStart|Passive\s*\()[^;{}\n]{0,200}/g),h('section',{className:'ds entity-section dd-orb-effect'},table(['类型','触发时机','效果','数值','受集中影响'],[effect('被动',d.passive),effect('激发',d.evoke)])),
    section('引导来源',table(['来源','类型','数量'],d.channels.map(c=>typeof c==='string'?[c,null,null]:[c?.name,c?.kind,c?.count]))),
    section('是否进入随机球池',pairs({'随机获得':d.randomPool}),hint('不参与随机，仍可能由卡牌或遗物引导。'))))
}
