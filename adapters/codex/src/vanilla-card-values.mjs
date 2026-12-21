// Only direct literals from the decompiled CardModel members. The names below
// follow Localization/DynamicVars/DynamicVarSet.cs and the constructors there.
const scalar = new Set(['Block','CalculationBase','CalculationExtra','Cards','Damage','Energy',
  'ExtraDamage','Forge','Gold','Heal','HpLoss','MaxHp','OstyDamage','Repeat','Stars','Summon'])
const aliases = new Set(['Dexterity','Doom','Poison','Strength','Vulnerable','Weak'])
const collections = new Map([['CanonicalVars','DynamicVar'],['CanonicalKeywords','CardKeyword'],['ExtraHoverTips','IHoverTip']])
const literal = /^-?\d+(?:\.\d+)?[mM]?$/
const keyPattern = /^"([a-zA-Z_][\w-]*)"$/

function tokensOf(text) {
  const pattern = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"""[\s\S]*?(?:"""|$)|@"(?:[^"]|"")*"|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\d+(?:\.\d+)?[mM]?|\w+|=>|[^\s]/g
  return Array.from(text.matchAll(pattern),m=>m[0]).filter(t=>!t.startsWith('//')&&!t.startsWith('/*'))
}

// Split only between complete top-level expressions, never inside conditional
// calls, lambda bodies, or nested constructor arguments.
function split(tokens, separator) {
  const parts=[], ends=[]
  let start=0
  for(let i=0;i<tokens.length;i++){
    const t=tokens[i]
    if(t==='(' || t==='[' || t==='{')ends.push(t==='('?')':t==='['?']':'}')
    else if(t===')' || t===']' || t==='}'){
      if(ends.pop()!==t)return []
    }else if(!ends.length && t===separator){
      parts.push(tokens.slice(start,i))
      start=i+1
    }
  }
  if(ends.length)return []
  if(start<tokens.length)parts.push(tokens.slice(start))
  return parts
}

function body(tokens,start,close){
  let depth=0
  for(let i=start;i<tokens.length;i++){
    const t=tokens[i]
    if(!depth && t===close)return tokens.slice(start,i)
    if(t==='{' || t==='[' || t==='(')depth++
    if(t==='}' || t===']' || t===')')depth--
    if(depth<0)break
  }
  return []
}

function entries(tokens,type){
  if(tokens[0]==='new' && /^_003C_003Ez__ReadOnly(?:SingleElementList|Array)$/.test(tokens[1]) &&
    tokens[2]==='<' && tokens[3]===type && tokens[4]==='>' && tokens[5]==='(' && tokens.at(-1)===')'){
    tokens=tokens.slice(6,-1)
  }
  if(tokens[0]==='[' && tokens.at(-1)===']')return split(tokens.slice(1,-1),',')
  const brace=tokens.indexOf('{')
  const collection=tokens.slice(0,brace).join('')
  const sized=brace===5 && /^\d+$/.test(tokens[3]) && collection==='new'+type+'['+tokens[3]+']'
  if(brace>0 && tokens.at(-1)==='}' && (sized || ['new[]','new'+type+'[]','newList<'+type+'>'].includes(collection))){
    return split(tokens.slice(brace+1,-1),',')
  }
  return [tokens]
}

function number(text){
  if(!literal.test(text))return
  const value=Number(text.replace(/[mM]$/,''))
  if(Math.abs(value)<=Number.MAX_SAFE_INTEGER)return value
}

function variable(tokens){
  if(tokens[0]!=='new'||tokens.at(-1)!==')')return
  // ExtraDamageVar.FromOsty only selects a source and returns this.
  if(tokens[1]==='ExtraDamageVar' && tokens.slice(-4).join('')==='.FromOsty()')tokens=tokens.slice(0,-4)
  const open=tokens.indexOf('(')
  const ctor=tokens.slice(1,open).join('')
  const power=/^PowerVar<([A-Za-z_]\w*)>$/.exec(ctor)?.[1]
  const type=/^(\w+)Var$/.exec(ctor)?.[1]
  if(!power && !scalar.has(type) && type!=='Int' && type!=='Dynamic')return
  const args=split(tokens.slice(open+1,-1),',').map(a=>a.join(''))
  const named=keyPattern.exec(args[0])?.[1]
  if(named)args.shift()
  if(!named && !power && !scalar.has(type))return
  if(args.length!==1 && !(args.length===2 && ['Block','Damage','OstyDamage'].includes(type) && /^ValueProp\.\w+(?:\|ValueProp\.\w+)*$/.test(args[1])))return
  const value=number(args[0])
  if(value!==undefined)return [named || power || type,value]
}

function upgradesFor(tokens,values){
  const result=new Map()
  for(const statement of split(tokens,';')){
    const text=statement.join('')
    if(/^(?:(?:Add|Remove)Keyword\(CardKeyword\.\w+\)|EnergyCost\.UpgradeBy\(-?\d+\))$/.test(text))continue
    const m=/^(?:this\.)?DynamicVars(?:\.(\w+)|\["([a-zA-Z_][\w-]*)"\])\.UpgradeValueBy\((-?\d+(?:\.\d+)?[mM]?)\)$/.exec(text)
    if(!m)return {}
    const key=m[2] || (aliases.has(m[1])?m[1]+'Power':scalar.has(m[1])?m[1]:null)
    const delta=number(m[3])
    if(!values.has(key) || delta===undefined)continue
    const sum=(result.get(key)??values.get(key))+delta
    if(!Number.isFinite(sum) || Math.abs(sum)>Number.MAX_SAFE_INTEGER)return {}
    result.set(key,sum)
  }
  return Object.fromEntries(result)
}

export function cardValues(text){
  const tokens=tokensOf(String(text??''))
  const values=new Map(), duplicates=new Set(), powers=new Set(), keywords=new Set()
  let block=false,upgrade=[]
  for(let i=0;i<tokens.length;i++){
    const name=tokens[i]
    if(name==='GainsBlock' && tokens[i+1]==='=>' && tokens[i+2]==='true' && tokens[i+3]===';')block=true
    if(name==='OnUpgrade' && tokens[i-1]==='void' && tokens[i+1]==='(' && tokens[i+2]===')'){
      if(tokens[i+3]==='{')upgrade=body(tokens,i+4,'}')
      if(tokens[i+3]==='=>')upgrade=body(tokens,i+4,';')
    }
    const type=collections.get(name)
    if(!type || tokens[i+1]!=='=>')continue
    for(const item of entries(body(tokens,i+2,';'),type)){
      if(type==='DynamicVar'){
        const pair=variable(item)
        if(!pair)continue
        if(values.has(pair[0]))duplicates.add(pair[0])
        values.set(...pair)
      }else if(type==='CardKeyword'){
        // CardModel.Keywords starts with a union of CanonicalKeywords.
        // A FromKeyword hover tip or an OnUpgrade change is not a base keyword.
        const keyword=/^CardKeyword\.([A-Za-z_]\w*)$/.exec(item.join(''))?.[1]
        if(keyword)keywords.add(keyword)
      }else{
        const tip=item.join('')
        // CardModel.HoverTips combines ExtraHoverTips with GainsBlock. A
        // Block tip (e.g. BodySlam) does not imply that the card grants block.
        if(tip==='HoverTipFactory.Static(StaticHoverTip.Block)')block=true
        const power=/^HoverTipFactory\.FromPower<([A-Za-z_]\w*)>\(\)$/.exec(tip)?.[1]
        if(power)powers.add(power)
      }
    }
  }
  for(const key of duplicates)values.delete(key)
  return {values:Object.fromEntries(values),upgrades:upgradesFor(upgrade,values),powers:[...powers],block,keywords:[...keywords]}
}
