// A display name or an edited class name is never the binding. The store
// keys projects separately; use the original qualified type in that project.
export function sourceUid(modId,source){
  return 'source-card:'+JSON.stringify([modId,source.file,source.namespace||'',source.className])
}
export function sourceBuffer(modId,source){
  return JSON.stringify(['cards',sourceUid(modId,source)])
}
export function revisionSource(modId,rows,record){
  const matches=rows.filter(r=>r.code&&sourceBuffer(modId,r.code)===record.id)
  return matches.length===1?matches[0]:null
}
export function withDeckOwner(card,project){
  const entries=(project.characters||[]).flatMap(hero=>(hero.startingCardCounts||[])
    .filter(row=>row.name===card.className).map(row=>({hero:hero.className,count:row.count})))
  if(entries.length!==1||card.starterFor&&card.starterFor!==entries[0].hero)return card
  const [{hero,count}]=entries
  return {...card,starter:true,starterCount:count??card.starterCount,starterFor:hero||card.starterFor}
}
