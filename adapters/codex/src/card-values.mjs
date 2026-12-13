// A small, deliberately closed C# grammar. Group delimiters before looking for
// members so declarations in lambdas, other methods and strings never qualify.
const pairs=new Map([['(',')'],['[',']'],['{','}']])
function tokens(text){
  const root={items:[]},stack=[root]
  const lex=/\s+|\/\/[^\r\n\u0085\u2028\u2029]*|\/\*[\s\S]*?\*\/|@"(?:""|[^"])*"|\$?"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])'|\w+(?:\.\d+[mM]?)?|=>|[\s\S]/g
  for(const match of text.matchAll(lex)){
    const [v]=match,start=match.index,end=start+v.length
    if(/^\s|^\/\/|^\/\*/.test(v))continue
    // No preprocessing, raw strings, escaped identifiers or complex interpolation.
    if(['#','"',"'",'@','$','\\'].includes(v)||text.startsWith('"""',start)||text.startsWith('/*',start)&&v==='/'||
      v.startsWith('$"')&&/[{}]/.test(v.replace(/\{[^{}]*\}/g,'')))return null
    const parent=stack.at(-1)
    if([')',']','}'].includes(v)){
      if(pairs.get(parent.v)!==v)return null
      parent.end=end
      stack.pop()
    }else{
      const token={v,start,end}
      parent.items.push(token)
      if(pairs.has(v)){
        token.items=[]
        stack.push(token)
      }
    }
  }
  return stack.length===1?root.items:null
}

function split(items,delimiter){
  const groups=[]
  let start=0
  for(let i=0;i<items.length;i++)if(items[i].v===delimiter){
    groups.push(items.slice(start,i))
    start=i+1
  }
  if(start<items.length)groups.push(items.slice(start))
  return groups
}
const signature=items=>items.map(t=>t.v).join('')
const simpleKey=/^[A-Za-z_][\w-]*$/
const native=/^(Damage|Block|Cards|Energy|Heal|HpLoss|MaxHp|Gold|CalculationBase|CalculationExtra|ExtraDamage)Var$/
const limit=2147483647
const scale=1e6

// Exact fixed point for amounts and deltas: 0.3 - 0.1 must emit 0.2m.
function units(value){
  if(!Number.isFinite(value)||Math.abs(value)>limit||Number(value.toFixed(6))!==value)
    throw Error('数值须在 ±2147483647 内，最多六位小数')
  return Number(value.toFixed(6).replace('.',''))
}
function literal(args){
  if(args[1]?.v===':'&&/^(value|baseValue|amount)$/.test(args[0].v))args=args.slice(2)
  const raw=signature(args)
  if(!/^-?\d+(?:\.\d{1,6}[mM]|[mM]?)$/.test(raw)||args.length!==(raw.startsWith('-')?2:1))return null
  const suffix=raw.match(/[mM]$/)?.[0]||''
  const value=Number(raw.replace(/[mM]$/,''))
  if(Math.abs(value)>limit||args.at(-1).end-args[0].start!==raw.length)return null
  return {start:args[0].start,end:args.at(-1).end,value,suffix}
}

function variableKeys(variables){
  const keys=new Map()
  for(const {className,key,varKey} of variables){
    const name=varKey??key
    if(className)keys.set(className,!keys.has(className)&&typeof name==='string'&&simpleKey.test(name)?name:null)
  }
  return keys
}

function keyName(arg,keys){
  const key=signature(arg)
  const quoted=/^"([A-Za-z_][\w-]*)"$/.exec(key)
  if(quoted)return quoted[1]
  const ref=/^(\w+Var)\.(Key|defaultName)$/.exec(key)
  if(ref){
    if(ref[2]==='Key')return keys.get(ref[1])
    if(!keys.has(ref[1]))return native.exec(ref[1])?.[1]
  }
  if(key==='typeof(.Name')return /^([\w.]+)$/.exec(signature(arg[1].items))?.[1].split('.').at(-1)
}

function declaration(entry,keys){
  if(entry[0]?.v!=='new')return null
  const open=entry.findIndex(t=>t.v==='(')
  if(open<1)return null
  const type=open===1?'DynamicVar':signature(entry.slice(1,open)).replace(/^(?:\w+\.)+/,'')
  const args=split(entry[open].items,',')
  const power=/^PowerVar<([\w.]+)>$/.exec(type)?.[1]
  const standard=native.exec(type)?.[1]
  if((standard||type==='DynamicVar'||type.startsWith('Calculated')||power)&&keys.has(power?'PowerVar':type))return null
  if(/^Calculated(Damage|Block|HitCount)?Var$/.test(type)){
    if(!/^(?:\.(?:FromOsty|WithMultiplier)\()*$/.test(signature(entry.slice(open+1))))return null
    const name=/^Calculated(Damage|Block)Var$/.test(type)?type.slice(0,-3):keyName(args[0]||[],keys)
    if(!name)return null
    return {name,derived:type}
  }
  if(open!==entry.length-1)return null
  let name
  if(type==='DynamicVar'||(['Cards','Energy'].includes(standard)&&args.length===2)){
    name=keyName(args.shift()||[],keys)
  }else name=standard??power?.split('.').at(-1)??keys.get(type)
  if(!name||!simpleKey.test(name))return null
  if(args.length!==1&&!(args.length===2&&['Damage','Block'].includes(standard)))return null
  const base=literal(args[0])
  return base?{name,base,power,standard}:null
}

function upgrades(body,entries,keys){
  if(!body)return true
  if(body.items.length&&body.items.at(-1).v!==';')return false
  for(const stmt of split(body.items,';')){
    const code=signature(stmt)
    if(code==='base.OnUpgrade('&&!stmt.at(-1).items.length)continue
    if(code==='EnergyCost.UpgradeBy('&&literal(stmt.at(-1).items))continue
    if(/^(Add|Remove)Keyword\($/.test(code)&&/^\w+\.\w+$/.test(signature(stmt.at(-1).items)))continue
    if(!/^(?:(?:this|base)\.)?DynamicVars(?:\[|\.\w+|\.Power<[\w.]+>\()\.UpgradeValueBy\($/.test(code))return false
    const access=code.replace(/^(?:(?:this|base)\.)?DynamicVars/,'').replace(/\.UpgradeValueBy\($/,'')
    const arg=stmt.at(-4)
    if(access.endsWith('(')&&arg.items.length)return false
    const power=/^\.Power<([\w.]+)>\($/.exec(access)?.[1]
    const name=access==='['?keyName(arg.items,keys):power?.split('.').at(-1)??access.slice(1)
    const target=entries.find(e=>e.name===name)
    if(power&&target?.power&&power!==target.power)return false
    if(access!=='['&&!power&&target?.standard!==name)return false
    const delta=literal(stmt.at(-1).items)
    if(!delta||!target||target.delta||target.derived)return false
    target.delta=delta
  }
  return true
}

function typeScope(text){
  const root=tokens(text)
  if(!root||root.filter(t=>t.v==='namespace').length>1)return null
  const space=root.findIndex(t=>t.v==='namespace')
  const scope=space<0?null:root.slice(space).find(t=>t.v==='{'||t.v===';')
  const top=scope?.items??root
  if(scope?.items&&(root.some(t=>t.v==='class')||top.some(t=>t.v==='namespace')))return null
  // Namespace-level '=' can introduce a type alias. typeof(Alias).Name and
  // PowerVar<Alias> use the runtime name, not the spelling in this file.
  if(root.some(t=>t.v==='=')||top.some(t=>t.v==='='||t.v==='partial'))return null
  return top
}

const starts=(items,index,...words)=>words.every((word,n)=>items[index+n]?.v===word)

// Scanning a Key string alone doesn't prove new FooVar(n) stores n. Accept
// only a direct pass-through class, optionally with the common tooltip setup.
export function verifiedVariableKey(text,className){
  const top=typeScope(text)
  if(!top||top.filter(t=>t.v==='class').length!==1)return null
  const index=top.findIndex(t=>t.v==='class')
  if(!starts(top,index,'class',className,':','DynamicVar','{'))return null
  const members=top[index+4].items
  let key=null,ctor=false,tooltip=false,locKey=false
  for(let i=0;i<members.length;){
    if(/^(public|private|internal|protected)$/.test(members[i].v))i++
    if(starts(members,i,'const','string','Key','=')){
      if(key||members[i+5]?.v!==';')return null
      key=/^"([A-Za-z_][\w-]*)"$/.exec(members[i+4].v)?.[1]
      if(!key)return null
      i+=6
    }else if(starts(members,i,className,'(',':','base','(','{')){
      const params=members[i+1].items,args=members[i+4].items,body=members[i+5].items
      if(ctor||params.length!==2||!['int','decimal'].includes(params[0].v))return null
      const name=params[1].v
      if(!/^[A-Za-z_]\w*$/.test(name)||name==='Key'||args.length!==3||!starts(args,0,'Key',',',name))return null
      ctor=true
      if(body.length){
        if(body.length!==5||!starts(body,0,'this','.','WithTooltip','(',';')||
          body[3].items.length!==1||body[3].items[0].v!=='LocKey')return null
        tooltip=true
      }
      i+=6
    }else if(starts(members,i,'static','readonly','string','LocKey','=','Key','.','ToUpperInvariant','(',';')){
      if(locKey||members[i+8].items.length)return null
      locKey=true
      i+=10
    }else return null
  }
  return ctor&&(!tooltip||locKey)?key:null
}

function locate(text,card,variables){
  if(card.usesGlobalAlias)return null
  const top=typeScope(text)
  if(!top)return null
  const index=top.findIndex((t,i)=>t.v==='class'&&top[i+1]?.v===card.className)
  if(index<0)return null
  const members=top.slice(index).find(t=>t.v==='{')?.items
  if(!members)return null
  // Only the top-level selected card owns these members. Sibling and nested
  // power bodies have their own token arrays and are never traversed here.
  for(const group of [top,members])for(const [i,t] of group.entries()){
    if(/^(record|struct|interface)$/.test(t.v)||t.v==='namespace'&&group===members)return null
    if(t.v!=='class'||group===top&&i===index)continue
    if(group[i+1]?.v===card.className||!/^\w+Power:(?:Custom)?PowerModel$/.test(signature(group.slice(i+1,i+4))))return null
  }
  const vars=members.findIndex(t=>t.v==='CanonicalVars')
  if(vars<0||members.filter(t=>t.v==='CanonicalVars').length!==1||members[vars+1]?.v!=='=>')return null
  if(!starts(members,vars-5,'override','IEnumerable','<','DynamicVar','>'))return null
  const collection=members[vars+2]
  if(collection?.v!=='['||members[vars+3]?.v!==';')return null
  const keys=variableKeys(variables)
  // CanonicalVars itself depends on the framework DynamicVar type.
  if(keys.has('DynamicVar'))return null
  let keyless=false
  const entries=[]
  for(const entry of split(collection.items,',')){
    // A scanned, parameterless marker has no numeric source span. It does
    // not prove what key it owns; never infer a new upgrade in its presence.
    if(!keyless&&entry.length===3&&entry[0].v==='new'&&/^\w+Var$/.test(entry[1].v)&&
      entry[2].v==='('&&!entry[2].items.length&&!native.test(entry[1].v)){
      const matches=variables.filter(v=>v.className===entry[1].v)
      if(matches.length===1&&matches[0].varKey===null&&matches[0].key==null&&matches[0].isDynamicVar!==false){
        keyless=true
        continue
      }
    }
    entries.push(declaration(entry,keys))
  }
  if(entries.some(e=>!e)||new Set(entries.map(e=>e.name)).size!==entries.length)return null
  const up=members.findIndex(t=>t.v==='OnUpgrade')
  let body
  if(up>=0){
    if(members.filter(t=>t.v==='OnUpgrade').length!==1||members[up-1]?.v!=='void'||members[up-2]?.v!=='override'||
      members[up+1]?.v!=='('||members[up+1].items.length||members[up+2]?.v!=='{')return null
    body=members[up+2]
  }
  if(!upgrades(body,entries,keys))return null
  const base=entries.find(e=>e.name==='CalculationBase'&&e.base)
  for(const entry of entries){
    const input=entry.derived?base:entry
    if(!input)return null
    const preview=n=>entry.derived==='CalculatedDamageVar'?Math.max(0,n):entry.derived==='CalculatedHitCountVar'?Math.trunc(n):n
    const before=input.base.value,after=(units(before)+units(input.delta?.value??0))/scale
    if(Math.abs(after)>limit)return null
    entry.row={id:'var:'+entry.name,name:entry.name,before:preview(before),after:preview(after),
      linked:!entry.delta,canSplit:!!body&&!entry.delta&&!entry.derived&&!keyless}
    if(keyless&&!entry.delta)entry.row.readonly='包含键名未知的变量，只能修改已有独立升级的数值'
    if(entry.derived)Object.assign(entry.row,{derivedFrom:'var:'+base.name,derivedKind:entry.derived,readonly:'计算结果随基数变化'})
  }
  return {entries,body}
}

function insertion(text,body,additions){
  const end=body.end-1
  const newline=text.includes('\r\n')?'\r\n':'\n'
  const indent=text.slice(text.lastIndexOf('\n',end)+1,end)
  if(!/^[ \t]*$/.test(indent))return {start:end,end,code:' '+additions.join(' ')+' '}
  const match=/\n([ \t]+)\S/.exec(text.slice(body.start,end))
  const padding=match?.[1]??indent+(indent.includes('\t')?'\t':'    ')
  const start=end-indent.length
  return {start,end:start,code:additions.map(s=>padding+s+newline).join('')}
}

function replace(patches,token,value){
  if(value===token.value)return
  if(!token.suffix&&!Number.isInteger(value))throw Error('原整数字面量不能写入小数')
  patches.push({...token,code:String(value)+token.suffix})
}

export function cardValues(text,card,variables=[],changes=[]){
  if(!Array.isArray(changes))throw Error('无效的修改列表')
  const found=locate(text,card,variables)
  if(!found){
    if(changes.length)throw Error('无法安全定位此卡的动态变量或升级语句')
    const rows=(card.dynamicVars||[]).filter(v=>Number.isFinite(v.value)).map(({name,value})=>{
      const delta=card.varUpgrades?.[name]
      return {id:'var:'+name,name,before:value,after:value+(Number.isFinite(delta)?delta:0),linked:!Number.isFinite(delta),
        canSplit:false,readonly:'声明或升级逻辑复杂，无法安全定位'}
    })
    return {rows,text,additions:[]}
  }
  const {entries,body}=found
  const targets=new Map(entries.map(e=>[e.row.id,e]))
  const additions=[],patches=[]
  for(const item of changes){
    const entry=targets.get(item?.id)
    if(!entry||entry.row.readonly||Object.keys(item).sort().join(',')!=='after,before,id')throw Error('无效、重复或只读的变量目标')
    targets.delete(item.id)
    const delta=(units(item.after)-units(item.before))/scale
    units(delta)
    replace(patches,entry.base,item.before)
    if(entry.delta)replace(patches,entry.delta,delta)
    else if(delta){
      if(!entry.row.canSplit)throw Error('不能安全新增升级语句')
      if(!entry.base.suffix&&!Number.isInteger(delta))throw Error('原整数字面量不能写入小数')
      additions.push(`DynamicVars["${entry.name}"].UpgradeValueBy(${delta}${entry.base.suffix});`)
    }
  }
  if(additions.length)patches.push(insertion(text,body,additions))
  for(const {start,end,code} of patches.sort((a,b)=>b.start-a.start))text=text.slice(0,start)+code+text.slice(end)
  const rows=(patches.length?locate(text,card,variables):found)?.entries.map(e=>e.row)
  if(!rows||changes.some(c=>!rows.some(r=>r.id===c.id&&r.before===c.before&&r.after===c.after)))throw Error('修改后数值校验失败')
  return {rows,text,additions}
}
