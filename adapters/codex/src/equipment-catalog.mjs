// Only recognize an explicit registration pattern; this does not simulate active equipment.
export function equipmentCatalog(items,sources,parent){
  const pools=[],members=new Map()
  const byName=new Map()
  for(const item of items)byName.set(item.className,byName.has(item.className)?null:item)
  const lineage=card=>{
    const seen=new Set()
    for(let t=card;t&&!seen.has(t);t=parent?parent(t):byName.get(t.base))seen.add(t)
    return [...seen]
  }
  const labels={General:'通用',Weapon:'武器',Staff:'法杖',Shield:'盾牌',Seal:'圣印'}
  function registration(text){
    const decl=/\b(?:void|[\w.]+(?:<[^;{}()]+>)?)\s+ResolvePools\s*\([^;{}()]*\)\s*\{/.exec(text)
    if(!decl)return ''
    const start=decl.index+decl[0].length
    let depth=1
    for(let i=start;i<text.length;i++){
      if(text[i]==='{')depth++
      if(text[i]==='}'&&!--depth)return text.slice(start,i)
    }
    return ''
  }
  const catalogs=new Map()
  for(const {text} of sources){
    for(const m of text.matchAll(/\bDictionary\s*<\s*(\w+PoolTag)\s*,\s*HashSet\s*<\s*Type\s*>/g)){
      const body=registration(text)
      if(!body)continue
      const conversion=/\.RequiredEquipmentKind\s*\.\s*(\w+)\s*\(\s*\)/.exec(body)?.[1]
      const supplement=/\bSupplementalEquipmentPools\b/.test(body)
      if(conversion||supplement)catalogs.set(m[1],{conversion,supplement,exclude:/!\s*\w+\.IncludeInEquipmentCatalog\b/.test(text),
        root:/typeof\s*\(\s*(\w+)\s*\)\s*\.IsAssignableFrom/.exec(text)?.[1]})
    }
  }
  for(const [tag,{conversion,supplement,exclude,root}] of catalogs){
    const enums=[],maps=[]
    for(const src of sources){
      const declaration=new RegExp('\\benum\\s+'+tag+'\\s*(?::\\s*\\w+)?\\s*\\{([^}]*)\\}').exec(src.text)
      if(declaration)enums.push({file:src.file,values:declaration[1]})
      if(conversion){
        const method=new RegExp('\\b'+tag+'\\s+'+conversion+'\\s*\\(\\s*this\\s+(\\w+)\\s+\\w+\\s*\\)\\s*(?:=>|\\{\\s*return)\\s*\\w+\\s+switch\\s*\\{([^}]*)\\}').exec(src.text)
        if(method)maps.push(method)
      }
    }
    if(enums.length!==1)continue
    const values=new Set(enums[0].values.split(',').map(t=>/^\s*(\w+)/.exec(t)?.[1]).filter(Boolean))
    const map=new Map()
    if(maps.length===1){
      const [,type,body]=maps[0]
      for(const m of body.matchAll(new RegExp('\\b('+type+'\\.\\w+)\\s*=>\\s*'+tag+'\\.(\\w+)','g')))map.set(m[1],m[2])
    }
    let unresolved=false
    for(const item of items){
      if(item.kind!=='card'||item.abstract)continue
      const chain=lineage(item)
      if(root&&!chain.some(x=>x.className===root))continue
      const property=name=>chain.map(x=>new RegExp('\\b'+name+'\\s*=>\\s*([^;]+);').exec(x.block)?.[1]?.trim()).find(Boolean)
      if(exclude){
        const flag=chain.map(t=>/\bIncludeInEquipmentCatalog\s*(?:\{\s*get\s*)?=>\s*([^;]+);/.exec(t.block)?.[1]?.trim()||
          (/\bbool\s+IncludeInEquipmentCatalog\b/.test(t.block)?'unknown':null)).find(Boolean)
        if(flag==='false')continue
        if(flag&&flag!=='true'){unresolved=true;continue}
      }
      const found=new Set()
      const equipment=chain.find(t=>/\bRequiredEquipmentKind\s*\{/.test(t.block))
      if(conversion&&equipment){
        const parameter=/\bRequiredEquipmentKind\s*\{[^}]*\}\s*=\s*(\w+)/.exec(equipment.block)?.[1]
        const signature=/\bclass\s+\w+\s*\(([^)]*)\)/.exec(equipment.block)?.[1]
        const index=signature?.split(',').findIndex(s=>s.split('=')[0].trim().split(/\s+/).at(-1)===parameter)??-1
        const args=/:\s*base\s*\(([^()]*)\)/.exec(item.block)?.[1]?.split(',').map(s=>s.trim())||[]
        const named=args.find(s=>s.split(':')[0].trim()===parameter&&s.includes(':'))
        const value=property('RequiredEquipmentKind')||named?.split(':')[1].trim()||(chain[1]===equipment?args[index]:null)
        const pool=map.get(value)
        if(pool&&values.has(pool))found.add(pool)
        else unresolved=true
      }
      if(supplement){
        const expr=property('SupplementalEquipmentPools')
        if(expr&&!/^Array\.Empty\s*</.test(expr)){
          const list=/^(?:new\s*[\w<>]*\s*(?:\[\])?\s*)?[\[{]([^{}[\]]*)[\]}]$/.exec(expr)
          if(!list)unresolved=true
          else for(const token of list[1].split(',').map(v=>v.trim()).filter(Boolean)){
            const [type,key,...rest]=token.split('.')
            if(type===tag&&values.has(key)&&!rest.length)found.add(key)
            else unresolved=true
          }
        }
      }
      if(found.size)members.set(item,[...(members.get(item)||[]),...[...found].map(key=>tag+'.'+key)])
    }
    for(const name of values){
      const simple=name.replace(/^OneHand/,'')
      const label='装备 · '+(simple!==name?'单持':'')+(Object.hasOwn(labels,simple)?labels[simple]:simple)
      pools.push({className:tag+'.'+name,label,kind:'other',file:enums[0].file,readOnly:true,unresolved})
    }
  }
  return {pools,members}
}