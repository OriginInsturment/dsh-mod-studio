export function termIndex(drafts,project){
  const references=new Map(),canonical=new Map()
  const add=(ref,id,item)=>{
    if(!references.has(ref))references.set(ref,new Map())
    references.get(ref).set(id,item)
  }
  for(const kind of ['cards','relics','powers','potions','events','enchantments']){
    for(const item of [...(project[kind]||[]),...(drafts[kind]||[])]){
      const id=kind+':'+(item.className||item.uid)
      canonical.set(id,item)
      for(const field of ['keywords','upgradeKeywordsAdded','upgradeKeywordsRemoved'])
        for(const value of item[field]||[])add('kw:'+value,id,item)
      for(const ref of [...(item.codeTips||[]),...(item.hoverTips||[])])add('tip:'+ref,id,item)
      for(const variable of item.dynamicVars||[]){
        for(const value of [variable.key,variable.className,variable.name])if(value)add('var:'+value,id,item)
      }
    }
  }
  for(const keyword of drafts.keywords||[])if(keyword.levelVariableUid)add('level:'+keyword.levelVariableUid,'kw:'+keyword.uid,keyword)
  return (kind,t,dependencies=false)=>{
    const field=t.fieldName||t.field||t.code, holder=t.className||t.holder
    const key=t.key||t.locKey
    const refs=kind==='keywords'?['kw:'+(holder&&holder!=='CardKeyword'?holder+'.':'')+field]:
      kind==='variables'?['var:'+key,'var:'+t.className,'level:'+t.uid]:
      t.ref?['tip:'+t.ref]:['tip:custom:'+key,'tip:static:'+key]
    if(dependencies&&kind==='keywords')refs.push('tip:keyword:'+refs[0].slice(3))
    return [...new Map(refs.flatMap(r=>[...(references.get(r)||[])])).entries()].map(([id,item])=>canonical.get(id)||item)
  }
}
export function termGroup(tip){
  if(tip.source==='unknown')return '仅发现代码引用'
  if(tip.source==='game')return '原版提示'
  if(tip.ref)return '引用提示'
  return tip.mechanism?'机制提示':'概念提示'
}

export function termUsage(drafts,project,keyword,index=termIndex(drafts,project)){
  const actual=index('keywords',keyword)
  const tipOnly=index('keywords',keyword,true).filter(x=>!actual.includes(x))
  return {actual,tipOnly}
}
