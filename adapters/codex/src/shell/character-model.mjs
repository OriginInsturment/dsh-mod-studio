import {starterRows,libraryRows} from './content-model.mjs'
export function characterView(project,drafts,selected){
 const codes=project.characters||[]
 const draft=drafts.character&&(!selected||selected===drafts.character.className)?drafts.character:null
 const code=codes.find(x=>x.className===(selected||draft?.className))||(!draft&&!selected?codes[0]:null)
 const hero=draft||code
 if(!hero)return {hero:null}
 const cardRows=starterRows('cards',hero,code,draft?drafts.cards||[]:[])
 const relicRows=starterRows('relics',hero,code,draft?drafts.relics||[]:[])
 const sum=rows=>rows.reduce((n,x)=>n+x.count,0)
 const stats={maxHp:hero.maxHp??'—',startingGold:hero.startingGold??'—',cardCount:sum(cardRows),relicCount:sum(relicRows)}
 const pools=['card','relic','potion'].map(k=>{
  const id=hero[k+'Pool'],kind=k+'s',known=project[k+'Pools']?.find(x=>x.className===id)
  const rows=libraryRows(kind,drafts,project)
  const explicit=rows.filter(x=>(x.item.pool===id||kind==='cards'&&x.code?.pools?.includes(id))&&x.item.enabled!==false)
  const count=!id?null:explicit.length||known?.count||null
  return {kind,id,count:count??(known?0:null)}
 })
 const differences=['title','maxHp','startingGold','gender','description','cardPool','relicPool','potionPool'].filter(k=>draft&&code&&code[k]!=null&&draft[k]!==code[k])
 return {hero,draft,code,cardRows,relicRows,stats,pools,differences}
}
export function saveBeforeSwitch(save,flush,apply){
 save()
 if(!flush)return apply()
 return Promise.resolve().then(flush).then(apply)
}

export function initialSelection(heroes,view,focusFile){
 const target=heroes.find(h=>h.file&&h.file===focusFile)
 if(target)return target.className
 return heroes.some(h=>h.className===view?.selected)?view.selected:''
}
