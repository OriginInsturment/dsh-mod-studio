// Read a block or expression body from masked C# (including nested lambdas).
function cardMember(code,pattern){
  const match=pattern.exec(code)
  if(!match)return ''
  const start=match.index+match[0].length
  const expression=match[0].endsWith('=>')
  let depth=expression?0:1
  for(let i=start;i<code.length;i++){
    if(code[i]==='{')depth++
    if(code[i]==='}'&&--depth===0&&!expression)return code.slice(start,i)
    if(expression&&code[i]===';'&&depth===0)return code.slice(start,i)
  }
  return ''
}

// Never infer a card keyword from a play-time action.
export function studioTermRefs(block){
  const code=block.replace(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"{3}[\s\S]*?"{3}|@"(?:""|[^"])*"|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,' ')
  const declared=cardMember(code,/\bCanonicalKeywords\s*(?:=>|\{)/)
  const upgrade=cardMember(code,/\bOnUpgrade\s*\([^)]*\)\s*(?:=>|\{)/)
  const hover=cardMember(code,/\b(?:Extra|Additional)HoverTips\s*(?:=>|\{)/)
  const unique=refs=>[...new Set(refs)]
  function reference(text){
    const token=text.trim().replace(/\s*\.\s*/g,'.')
    if(!/^(?:[A-Za-z_]\w*\.)+[A-Za-z_]\w*$/.test(token))return null
    const [holder,key]=token.split('.').slice(-2)
    return holder==='CardKeyword'?(key==='None'?null:key):holder+'.'+key
  }
  // Limit recognition to direct collection entries. A comparison inside a
  // filter or a method call is not proof of a keyword on the card.
  const keywords=[]
  for(const match of declared.matchAll(/(?:^|\breturn\s+|\bget\s*=>\s*)\s*(?:new\s*(?:[\w.<>]+)?\s*(?:\[\d*\]|\(\))?\s*)?(?:\[([^\]]*)\]|\{([^{}]*)\})/g)){
    for(const element of (match[1]??match[2]).split(',')){
      const ref=reference(element)
      if(ref)keywords.push(ref)
    }
  }
  for(const match of declared.matchAll(/\byield\s+return\s+([^;]+);/g)){
    const ref=reference(match[1])
    if(ref)keywords.push(ref)
  }
  const added=[],removed=[],tips=[]
  for(const m of upgrade.matchAll(/\b(Add|Remove)Keyword\s*\(([^()]*)\)/g)){
    const prefix=upgrade.slice(0,m.index).trimEnd()
    if(prefix.endsWith('.')&&!/(?:^|[^\w.])this\s*\.$/.test(prefix))continue
    const ref=reference(m[2])
    if(ref)(m[1]==='Add'?added:removed).push(ref)
  }
  for(const m of hover.matchAll(/\bHoverTipFactory\s*\.\s*(?:From(Power|Card)\s*<\s*([\w.]+)\s*>|FromKeyword\s*\(\s*([\w.]+)\s*\)|ForEnergy\s*\(|Static\s*\(\s*StaticHoverTip\.(\w+))/g)){
    if(m[1])tips.push(m[1].toLowerCase()+':'+m[2].split('.').at(-1))
    else if(m[3]){const key=reference(m[3]);if(key)tips.push('keyword:'+key)}
    else if(m[4])tips.push('static:'+m[4])
    else tips.push('energy')
  }
  return {keywords:unique(keywords),upgradeKeywordsAdded:unique(added),upgradeKeywordsRemoved:unique(removed),codeTips:unique(tips)}
}

export function transformTerms(source){
  const insert=(before,after)=>{
    if(source.split(before).length!==2)throw Error('Unsupported term scanner anchor: '+before)
    source=source.replace(before,()=>after)
  }
  insert('function readKeywordRefs(block) {',cardMember.toString()+'\n'+studioTermRefs.toString()+'\n\nfunction readKeywordRefs(block) {')
  insert('  const keywords = readKeywordRefs(beforeUpgrade)','  const {keywords,upgradeKeywordsAdded,upgradeKeywordsRemoved}=studioTermRefs(block)')
  for(const name of ['Added','Removed']){
    const action=name==='Added'?'AddKeyword':'RemoveKeyword'
    insert("  const upgradeKeywords"+name+" = readUpgradeKeywordRefs(upgradeBlock, '"+action+"')",'')
  }
  insert('    delete item.block',"    if (/HoverTips/.test(block)) item.codeTips=studioTermRefs(block).codeTips\n    delete item.block")
  insert("      || def.source === 'mod'\n    const entry = {","    const entry = {")
  return source
}
