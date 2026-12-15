// Inserted into the pinned scanner. Never load assemblies or execute project code.
export function maskCSharp(text,keepKeys=false){
  return text.replace(/"{3}[\s\S]*?"{3}|@"(?:""|[^"])*"|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
    part=>keepKeys&&/^"[\w-]+"$/.test(part)?part:part.replace(/[^\r\n]/g,' '))
}

// CalculatedVar.Calculate uses a zero multiplier outside combat. Only bind
// declared results; the multiplier is project code, never an expression to run.
function scanCardVars(block,varKeys){
  const named=/\bnew\s*(?:(?:Cards|Energy)Var\s*)?\(\s*"([\w-]+)"\s*,\s*(-?\d+(?:\.\d+)?)[mM]?\s*\)/g
  if(!/\bCanonicalVars\b/.test(block))return parseDynamicVars(block,varKeys)
  const code=maskCSharp(block,true)
  const declared=cardMember(code,/\bCanonicalVars\s*(?:=>|\{)/)
  if(!declared)return parseDynamicVars(block,varKeys)
  // A factory can construct temporary variables. Its arguments are not declarations.
  let vars='',start=0
  const multiplier=/\.\s*WithMultiplier\s*\(/g
  for(let match;(match=multiplier.exec(declared));){
    vars+=declared.slice(start,match.index)+' '
    start=multiplier.lastIndex
    let depth=1
    while(start<declared.length&&depth){
      const c=declared[start++]
      if(c==='(')depth++
      if(c===')')depth--
    }
    multiplier.lastIndex=start
  }
  // Named native and target-typed constructors use the supplied key, not
  // the default Cards/Energy slot. Restrict this to the card's own list.
  vars=(vars+declared.slice(start)).replace(named,'new DynamicVar("$1", $2)')
    .replace(/\bnew\s+(?:[\w.]+\.)?(\w+Var)\s*\(\s*(?:(?:value|baseValue|amount)\s*:\s*)?/g,'new $1(')
  const upgrade=cardMember(code,/\bOnUpgrade\s*\(\s*\)\s*(?:=>|\{)/)
    .replace(/\s*([.\[\]()<>])\s*/g,'$1').replace(/\[(\w+)Var\.defaultName\]/g,'["$1"]')
    .replace(/\.UpgradeValueBy\((?:value|baseValue|amount)\s*:\s*/g,'.UpgradeValueBy(')
    // The legacy matcher also searches indexed and Power upgrades; never let
    // another card's member access shadow the current card's literal.
    .replace(/(?<!\b(?:this|base))\.DynamicVars\b/g,'.otherVars')
  const dynamic=parseDynamicVars(vars+'\n'+upgrade,varKeys)
  dynamic.declared=true
  const {dynamicVars,varUpgrades}=dynamic
  const known=new Set(dynamicVars.map(v=>v.name))
  const inputs=new Map()
  for(const [,key,literal] of vars.matchAll(/\bnew\s+(?:[\w.]+\.)?(CalculationBase|CalculationExtra|ExtraDamage)Var\s*\(\s*(?:\w+\s*:\s*)?(-?\d+(?:\.\d+)?)[mM]?\s*\)/g)){
    if(known.has(key))continue
    const value=Number(literal)
    if(!Number.isFinite(value))continue
    inputs.set(key,value)
    known.add(key)
    dynamicVars.push({name:key,value,calculation:true})
    delete varUpgrades[key]
  }
  for(const m of upgrade.matchAll(/\bDynamicVars\s*(?:\.\s*(\w+)|\[\s*(?:"(\w+)"|(\w+)Var\.defaultName)\s*\])\s*\.\s*UpgradeValueBy\s*\(\s*(-?\d+(?:\.\d+)?)[mM]?\s*\)/g)){
    const key=m[1]||m[2]||m[3]
    if(inputs.has(key))varUpgrades[key]=(varUpgrades[key]??0)+Number(m[4])
  }
  if(!inputs.has('CalculationBase'))return dynamic
  const keys=new Map()
  let depth=0
  for(const token of code.matchAll(/[{}]|\bconst\s+string\s+(\w+)\s*=\s*"([\w-]+)"\s*;/g)){
    if(token[0]==='{')depth++
    else if(token[0]==='}')depth--
    else if(depth===1)keys.set(token[1],token[2])
  }
  for(const m of vars.matchAll(/\bnew\s+(?:[\w.]+\.)?(?:Calculated(Damage|Block)Var\s*\(|Calculated(HitCount)?Var\s*\(\s*(?:name\s*:\s*)?(?:"([\w-]+)"|(\w+))\s*\))/g)){
    const name=m[1]?'Calculated'+m[1]:m[3]||keys.get(m[4])
    if(!name||known.has(name))continue
    known.add(name)
    const base=inputs.get('CalculationBase')
    const plus=Number((base+(varUpgrades.CalculationBase??0)).toFixed(6))
    const preview=n=>m[1]==='Damage'?Math.max(0,n):m[2]?Math.trunc(n):n
    dynamicVars.push({name,value:preview(base),calculation:true})
    varUpgrades[name]=preview(plus)-preview(base)
  }
  return dynamic
}

function inheritanceList(declaration){
  let depth=0
  for(let i=0;i<declaration.length;i++){
    const c=declaration[i]
    if(c==='('||c==='<'||c==='[')depth++
    if(c===')'||c==='>'||c===']')depth--
    if(c===':'&&!depth)return declaration.slice(i+1).split(/\bwhere\b/)[0].trim()
  }
  return ''
}

function resolveCardTypes(items){
  const byName=new Map()
  for(const item of items){
    const candidates=byName.get(item.className)||[]
    candidates.push(item)
    byName.set(item.className,candidates)
  }
  const parent=item=>{
    const options=byName.get(item.base)||[]
    if(item.qualifiedBase){
      const exact=options.filter(x=>x.namespace+'.'+x.className===item.qualifiedBase)
      return exact.length===1?exact[0]:undefined
    }
    const local=options.filter(x=>x.namespace===item.namespace)
    return local.length===1?local[0]:options.length===1?options[0]:undefined
  }
  // Newly inferred ancestors are for reading only. A generated card calls a specific
  // five-argument base constructor; discovering another subclass does not prove it fits.
  for(const item of items){
    if(item.abstract)item.generatorBase=['card','cardBase'].includes(item.originalKind)?item.originalKind:null
    if(item.base==='CardModel'&&item.kind==='other')item.kind='card'
  }
  const known=new Set(items.filter(x=>x.kind==='card'||x.kind==='cardBase'))
  const done=new Set()
  for(const item of items){
    if(done.has(item))continue
    const chain=new Set()
    let current=item
    while(current&&!known.has(current)&&!chain.has(current)&&!done.has(current)){
      chain.add(current)
      current=parent(current)
    }
    for(const part of chain){
      done.add(part)
      if(known.has(current)){
        part.kind=part.abstract?'cardBase':'card'
        known.add(part)
      }
    }
  }
  for(const item of known)if(item.abstract)item.kind='cardBase'
  const lookup=(name,namespace)=>parent({base:name.split('.').at(-1),qualifiedBase:name.includes('.')?name:null,namespace})
  return {parent,lookup}
}

function bindCardPools(items,sources,{parent,lookup},catalog){
  const cards=items.filter(i=>i.kind==='card'&&!i.abstract)
  const banned=new Map(),exactExclusions=new Map()
  const included=new Map()
  for(const pool of items.filter(i=>i.kind==='pool')){
    const code=pool.block
    const generated=code.match(/\bGenerateAllCards\s*\(\s*\)\s*(?:=>\s*([^;]+);|\{\s*return\s+([^;]+);)/)
    const returnValue=generated?.[1]||generated?.[2]||''
    const rules=[...returnValue.matchAll(/\.Where\s*\(\s*(?:static\s+)?(\w+)\s*=>\s*\1\s+is\s+not\s+([\w.]+)\s*\)/g)].map(m=>m[2])
    const exact=new Set()
    for(const m of returnValue.matchAll(/\.Where\s*\(\s*(?:static\s+)?(\w+)\s*=>\s*\1\.GetType\s*\(\s*\)\s*!=\s*typeof\s*\(\s*([\w.]+)\s*\)\s*\)/g))exact.add(lookup(m[2],pool.namespace))
    if(exact.size)exactExclusions.set(pool.className,exact)
    if(rules.length)banned.set(pool.className,rules.map(name=>lookup(name,pool.namespace)||name))
    const explicit=code.match(/\b(?:CardTypes|GenerateAllCards|Cards)\s*(?:\(\s*\))?\s*=>\s*([^;]+);/)
    const list=(explicit?.[1]||returnValue).trim().match(/^(?:new\s*(?:[\w.]+(?:<\w+>)?)?\s*(?:\[\s*\])?\s*)?[\[{]([\s\S]*)[\]}]$/)
    if(!list)continue
    for(const token of list[1].split(',')){
      const m=/^(?:typeof\s*\(\s*|ModelDb\.Card\s*<\s*)([\w.]+)\s*(?:\)|>\s*\(\s*\))$/.exec(token.trim())
      if(!m)continue
      const target=lookup(m[1],pool.namespace)
      if(!target)continue
      if(!included.has(target))included.set(target,new Set())
      included.get(target).add(pool.className)
    }
  }
  const customTags=new Set()
  for(const type of items)for(const match of type.block.matchAll(/\[CustomEnum(?:\([^)]*\))?\]\s*(?:public|internal)\s+static\s+CardTag\s+(\w+)\s*;/g))
    customTags.add(type.className+'.'+match[1])
  const numericVars=new Map()
  for(const type of items){
    if(!['DamageVar','BlockVar'].includes(type.base))continue
    const direct=[...type.block.matchAll(/\b(\w+)\s*\(\s*(?:decimal|int)\s+(\w+)\s*,\s*(?:[\w.]+\s+)?\w+\s*\)\s*:\s*base\s*\(\s*\2\s*,/g)]
    if(direct.some(m=>m[1]===type.className))numericVars.set(type.className,numericVars.has(type.className)?null:type.base)
  }
  const extra=catalog(items,sources,parent)
  for(const item of cards){
    const vars=item.block.match(/\bCanonicalVars\s*=>\s*([^;]+);/)?.[1]||''
    for(const m of vars.matchAll(/\bnew\s+(\w+)\s*\(\s*(\d+(?:\.\d+)?)[mMfF]?\s*,/g)){
      const type=numericVars.get(m[1])
      if(type==='DamageVar'&&!item.damage){item.damage=Number(m[2]);item.hasAttack=true}
      if(type==='BlockVar'&&!item.blockAmount){item.blockAmount=Number(m[2]);item.hasBlock=true}
    }
    const tags=item.block.match(/\bCanonicalTags\s*=>\s*([^;]+)/)?.[1]||''
    item.customTags=[...new Set([...tags.matchAll(/\b(\w+\.\w+)\b/g)].map(m=>m[1]).filter(name=>customTags.has(name)))]
    const registered=new Set(),ancestors=new Set(),seen=new Set()
    for(let t=item;t&&!seen.has(t);t=parent(t)){
      seen.add(t)
      ancestors.add(t.className);ancestors.add(t.namespace+'.'+t.className)
      for(const name of t.baseNames||[])ancestors.add(name)
      if(!registered.size)for(const attr of t.attributes){
        for(const m of attr.matchAll(/\b(?:Pool|RegisterCard)(?:Attribute)?\s*\(\s*typeof\s*\(\s*(?:global::)?([\w.]+)\s*\)/g))registered.add(m[1].split('.').at(-1))
      }
    }
    if(item.pool)registered.add(item.pool)
    for(const pool of included.get(item)||[])registered.add(pool)
    item.excludedPools=[...registered].filter(p=>exactExclusions.get(p)?.has(item)||banned.get(p)?.some(name=>seen.has(name)||ancestors.has(name)))
    const active=[...registered].filter(p=>!item.excludedPools.includes(p))
    item.pool=active[0]||null
    item.pools=[...new Set([...active,...(extra.members.get(item)||[])])]
  }
  for(const pool of items.filter(x=>x.readOnlyPool)){
    extra.pools.push({className:pool.className,label:pool.className,file:pool.file,readOnly:true,kind:'other',unresolved:false})
  }
  return extra.pools.map(pool=>({...pool,count:cards.filter(card=>card.pools.includes(pool.className)).length}))
}

export function transformCardScan(source,catalog){
  const patch=(a,b)=>{
    if(source.split(a).length!==2)throw Error('Missing card scanner anchor: '+a.slice(0,75))
    source=source.replace(a,()=>b)
  }
  const marker='async function scanProject(root, modId = null) {'
  patch(marker,[maskCSharp,inheritanceList,resolveCardTypes,bindCardPools,catalog].map(f=>f.toString()).join('\n')+'\n'+marker+'\n  const poolSources=[],globalAliases=new Set()')
  const fields='function parseCardFields(block, item, project) {'
  patch('  const dynamic = parseDynamicVars(block, project.varKeys)','')
  patch(fields,scanCardVars.toString()+'\n'+fields+'\n  const dynamic = scanCardVars(block, project.varKeys)')
  const native=['Damage','Block','Cards','Energy']
  const amounts=native.map(name=>String.raw`  const ${name==='Block'?'blockValue':name.toLowerCase()} = firstNumber(block, [/new\s+${name}Var\(\s*(\d+(?:\.\d+)?)/])`)
  patch(amounts.join('\n'),amounts.map((line,i)=>line.replace(' = ',` = dynamic.declared ? dynamic.dynamicVars.find(v=>v.name==='${native[i]}')?.value : `)).join('\n'))
  // Legacy cards can use named keys or signed amounts that firstNumber misses.
  // Restore their public values without changing type inference or widening CanonicalVars.
  const outputs=native.map(k=>`    ${k.toLowerCase()}: ${k==='Block'?'blockValue':k.toLowerCase()} ?? 0,`)
  patch(outputs.join('\n'),outputs.map((line,i)=>line.replace(': ',`: dynamic.dynamicVars.find(v=>v.name==='${native[i]}')?.value ?? `)).join('\n'))
  patch(native.map(k=>`    upgrade${k}: readUpgrade(block, '${k}'),`).join('\n'),
    native.map(k=>`    upgrade${k}: dynamic.varUpgrades.${k} ?? (/\\bCanonicalVars\\b/.test(block)?0:readUpgrade(block, '${k}')),`).join('\n'))
  patch('  const spec = cardSpec(item)\n  const lines = []\n  if (spec.hasAttack) {',`  const spec = cardSpec(item)
  const lines = []
  const calculated = key => !item.dynamicVars?.some(v=>v.name===key) && item.dynamicVars?.some(v=>v.calculation && v.name==='Calculated'+key)
  const damageKey = calculated('Damage') ? 'CalculatedDamage' : 'Damage'
  const blockKey = calculated('Block') ? 'CalculatedBlock' : 'Block'
  if (spec.hasAttack || damageKey==='CalculatedDamage') {`)
  patch('造成{Damage:diff()}点伤害${times}。`)\n  }\n  if (spec.hasBlock) {','造成{${damageKey}:diff()}点伤害${times}。`)\n  }\n  if (spec.hasBlock || blockKey===\'CalculatedBlock\') {')
  patch('lines.push(`${target}{Block:diff()}点[gold]格挡[/gold]。`)','lines.push(`${target}{${blockKey}:diff()}点[gold]格挡[/gold]。`)')
  const inCombat="  text = resolveConditionalText(text, '{InCombat:', 1)"
  patch(inCombat,inCombat+"\n  text = resolveConditionalText(text, '{IsTargeting:', 1)")
  const lookup='  const lookup = (name) => {\n    let variable = variables.get(name)'
  patch(lookup,'  const isCalculation = name => item.dynamicVars?.some(v=>v.name===name && v.calculation)\n'+lookup)
  patch('    return Number(variable) + (upgraded ? increment : 0)',`    const amount = Number((Number(variable) + (upgraded ? increment : 0)).toFixed(6))
    return !Number.isInteger(amount) && isCalculation(name) ? Math.trunc(amount) : amount`)
  patch('    if (/inverseDiff/i.test(modifier)) return paintValue(formatPlainNumber(-value))',String.raw`    if (rich && upgraded && /^(?:inverse)?diff\(\)$/i.test(modifier) && item.varUpgrades?.[name] && isCalculation(name)) {
      return '[green]'+formatPlainNumber(value)+'[/green]'
    }`)
  patch("    const namespace = /namespace\\s+([\\w.]+)/.exec(text)?.[1] ?? ''",
    "    const clean=maskCSharp(text)\n    if(/PoolTag|EquipmentCatalog/.test(clean))poolSources.push({file:relative,text:clean})\n    const namespace = /namespace\\s+([\\w.]+)/.exec(clean)?.[1] ?? ''")
  patch("([^\\n{]*)/g\n    const declarations", "([^{;]*)/g\n    const declarations")
  patch('while ((match = classRe.exec(text)) !== null)', 'while ((match = classRe.exec(clean)) !== null)')
  patch('    const clean=maskCSharp(text)',String.raw`    const clean=maskCSharp(text)
    const sourceDigest=hashOf(text)
    for(const [,name] of clean.matchAll(/\bglobal\s+using\s+@?(\w+)\s*=/g))globalAliases.add(name)`)
  patch('        isGenerated: isGeneratedSource(relative, text, ownership),','        sourceDigest,\n        isGenerated: isGeneratedSource(relative, text, ownership),')
  patch('const varKeyMatch = /const\\s+string\\s+Key\\s*=\\s*"([^"]+)"/.exec(block)',String.raw`const varKeyMatch = /\bconst\s+string\s+Key\s*=\s*"([\w-]+)"\s*;/.exec(maskCSharp(block,true))`)
  patch('const key = /const\\s+string\\s+Key\\s*=\\s*"([^"]+)"/.exec(item.block)?.[1]','const key = item.varKey')
  const before=source.indexOf("      const base = declaration.includes(':')",source.indexOf(marker))
  const after=source.indexOf('      const attributes =',before)
  if(before<0||after<before)throw Error('Missing declaration parser')
  patch(source.slice(before,after),String.raw`      const bases=inheritanceList(declaration)
      const typeName=/^(?:global::)?([\w.]+)/.exec(bases)?.[1]||''
      const base=typeName.split('.').at(-1)
      const baseNames=[base,...[...bases.replace(/\([^()]*\)/g,'').matchAll(/,\s*([\w.]+)/g)].map(m=>m[1])]
`)
  patch("        className,\n        namespace,\n        base,\n        attributes,", "        className,\n        namespace,\n        base,\n        baseNames,qualifiedBase:typeName.includes('.')?typeName:null,\n        attributes,")
  patch('      item.kind = classify(item)',"      item.kind = classify(item)\n      {const header=declaration.split('\\n')[0];const base=header.includes(':')?header.slice(header.indexOf(':')+1).split(/[,<(]/)[0].trim():'';item.originalKind=classify({...item,base});if(item.kind==='pool'&&item.originalKind!=='pool')item.readOnlyPool=true;else if(!['pool','card','cardBase','other'].includes(item.kind)&&item.kind!==item.originalKind){item.kind=item.originalKind;item.base=base}}")
  patch('  const baseKinds = new Map()', '  const parent=resolveCardTypes(items)\n  const baseKinds = new Map()')
  patch("if (item.kind === 'cardBase') baseKinds.set(item.className, 'card')","if (item.kind === 'cardBase') continue")
  patch('    delete item.block',String.raw`    if(typeof item.block==='number')item.blockAmount=item.block
    item.block=maskCSharp(block)
    if(globalAliases.size&&item.kind==='card'&&item.block.match(/\w+/g)?.some(word=>globalAliases.has(word)))item.usesGlobalAlias=true`)
  patch('  const finalCounts = Object.create(null)',"  const extraCardPools=bindCardPools(items,poolSources,parent,equipmentCatalog)\n  for(const item of items){delete item.block;if(item.blockAmount!=null){item.block=item.blockAmount;delete item.blockAmount}delete item.baseNames;delete item.qualifiedBase;delete item.originalKind}\n  const finalCounts = Object.create(null)")
  patch('    counts: finalCounts,','    extraCardPools,\n    counts: finalCounts,')
  patch("    .map((item) => ({ ...item, pool: cardPoolName(item) || project.cardPool || '' }))","    .map((item) => ({ ...item, pool: Array.isArray(item.pools)?item.pool:cardPoolName(item) || project.cardPool || '' }))")
  patch('    cardPools,\n    relicPools,','    cardPools,\n    extraCardPools: scan?.extraCardPools || [],\n    relicPools,')
  patch('    ...cards.map((card) => card.pool).filter(Boolean),','    ...cards.flatMap(card=>card.pools||[card.pool]).filter(name=>name&&!scan?.extraCardPools?.some(p=>p.className===name)),')
  patch("    count: cards.filter((card) => card.pool === name).length,", "    count: cards.filter((card) => card.pools?.includes(name)||card.pool===name).length,")
  patch("const cardPool = items.find((item) => item.kind === 'pool')", "const cardPool = items.find((item) => item.kind === 'pool' && !item.readOnlyPool)")
  patch("...poolItems.filter((item) => item.kind === 'pool').map", "...poolItems.filter((item) => item.kind === 'pool' && !item.readOnlyPool).map")
  const a=source.indexOf("  const cardBase = items.find((item) => item.kind === 'cardBase')")
  const b=source.indexOf('  const cardPool = items.find(',a)
  if(a<0||b<a)throw Error('Missing generator base selection')
  patch(source.slice(a,b),"  const cardBase = items.find(x=>x.generatorBase==='cardBase')?.className ?? contentItems.find(x=>x.generatorBase==='card')?.className ?? null\n")
  return source
}
