import {libraryRows} from './content-model.mjs'
import {h,hint,btn} from './design-ui.mjs'
import {entityPage,details,arr,section,pairs,table,evidenceTable,expressions,compared} from './entity-view.mjs'
const actLabel=value=>Array.isArray(value)?value.map(actLabel):
  /^[1-9]$/.test(String(value))?'第'+'一二三四五六七八九'[Number(value)-1]+'幕':value
export function ancientDetail(e,library=[]){
 const d=details(e)
 const groups=new Map()
 const id=e?.className?.replace(/([a-z0-9])([A-Z])/g,'$1_$2').toUpperCase()
 for(const f of arr(e?.files).filter(f=>/(?:^|\/)ancients\.json$/i.test(f.path))){
   let data
   try{data=JSON.parse(f.text)}catch{continue}
   for(const [key,value] of Object.entries(data||{})){
     const [owner,category,...parts]=key.split('.')
     if(!id||!(owner===id||owner.endsWith('-'+id))||!/^dialogues?$/i.test(category)||parts.length<3||!/^\d+$/.test(parts.at(-1))||typeof value!=='string')continue
     const prefix=key.slice(0,key.lastIndexOf('.'))
     const group=f.path+' · '+prefix
     if(!groups.has(group))groups.set(group,{group,character:parts[0],lines:0})
     if(value.trim())groups.get(group).lines++
   }
 }
 return {acts:compared(actLabel(d.acts),expressions(e,'IsValidForAct')),visits:d.visits??null,
   pools:arr(d.pools).map(p=>({name:p?.name,weight:p?.weight,drawRule:p?.drawRule??null,
     relics:arr(p?.relics).map(k=>{
       const found=library.filter(v=>typeof k==='string'&&k.trim()&&(v.className===k||v.title===k))
       return {id:found.length===1?found[0].id:null,name:found.length===1?found[0].title||k:String(k),status:found.length===1?'已定位':'未定位'}
     })})),
   dialogues:[...groups.values(),...arr(d.dialogues).map(x=>({group:x?.group,character:x?.character,lines:Number.isInteger(x?.lines)&&x.lines>=0?x.lines:null}))]}
}
export function AncientsPage(props){
 const {ctx,rows,actions}=props
 const rowsByClass=libraryRows('relics',ctx.drafts||{},ctx.state.project)
 const library=rowsByClass.map(({item,id})=>({...item,id:arr(ctx.state.project.relics).filter(x=>x.className===item.className).length>1?null:id}))
 const d=ancientDetail(actions.evidence,library)
 return entityPage(props,[{name:'先古',rows,icon:'ancient',note:'出现条件、选项池与对话',color:'#d9a36a'}],
 h('div',null,evidenceTable(actions.evidence,/\b(?:IsValidForAct|MakeOptionPools|Relic\s*<|weight\b|\w*OptionPool\b|AncientOption\b|return\s+act\b)[^;{}\n]{0,200}/gi),section('出现条件',pairs({'出现幕':d.acts,'出现次数':d.visits})),
 section('选项池',table(['池','权重','抽取规则','奖励遗物'],d.pools.map(p=>[p.name,p.weight,p.drawRule,
   p.relics.length?h('div',null,...p.relics.map((r,i)=>r.id?btn(r.name,()=>ctx.navigate('relics',{id:r.id}),false,false,{key:i}):h('div',{key:i},r.name+' · 待确认'))):null])),
   hint('选项引用的遗物需要先存在。权重不能直接当作概率。')),
 section('对话',table(['情形','撰写进度'],d.dialogues.map(x=>[[x.group,x.character].filter(Boolean).join(' · '),x.lines===0?'未写':x.lines==null?'未识别':'已写 '+x.lines+' 行'])))))
}
