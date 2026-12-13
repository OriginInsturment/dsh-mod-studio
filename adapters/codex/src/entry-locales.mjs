// Localization is intentionally limited to a flat object of string pairs.
// JSON.parse validates syntax; walk the original tokens as well, since
// JSON.parse alone silently discards duplicate (including escaped) keys.
const tables={
  character:['characters','CHARACTER'],cards:['cards','CARD'],powers:['powers','POWER'],
  relics:['relics','RELIC'],potions:['potions','POTION'],events:['events','EVENT'],
  enchantments:['enchantments','ENCHANTMENT'],ancient:['ancients','ANCIENT'],
  orb:['orbs','ORB'],monster:['monsters','MONSTER'],
  keywords:['card_keywords'],tips:['static_hover_tips'],variables:['static_hover_tips']
}
function pairs(text){
  let pos=Number(text.startsWith('\ufeff'))
  const obj=JSON.parse(text.slice(pos))
  if(!obj||Array.isArray(obj)||typeof obj!=='object')throw Error()
  let line=1
  const skip=()=>{while(pos<text.length && /\s/.test(text[pos])){if(text[pos]==='\n'||text[pos]==='\r'&&text[pos+1]!=='\n')line++;pos++}}
  function token(){
    skip()
    const start=pos
    if(text[pos++]!=='"')throw Error()
    while(pos<text.length){
      const ch=text[pos++]
      if(ch==='"')return {start,end:pos,line,value:JSON.parse(text.slice(start,pos))}
      if(ch==='\\')pos++
    }
    throw Error()
  }
  const seen=new Set(),rows=[]
  skip();pos++;skip()
  while(text[pos]!=='}'){
    const key=token().value
    if(seen.has(key.toLowerCase()))throw Error()
    seen.add(key.toLowerCase())
    skip();pos++
    const row=token()
    if(row.value!==obj[key])throw Error()
    rows.push({key,...row})
    skip()
    if(text[pos]===',')pos++
  }
  return rows
}

// Do not allow a new markup delimiter, a change to an existing one, or
// closing/opening tags or placeholders to be reordered.
function tokens(s){
  const pieces=[]
  const pattern=/\[img(?:=[^\[\]\r\n]+)?\][^\[\]\r\n]*\[\/img\]|\{[^{}\r\n]*\}|\[[^\[\]\r\n]*\]|<[^<>\r\n]*>|%(?:\d+\$)?[sdif]|[{}[\]<>]/gu
  for(const m of s.matchAll(pattern)){
    if(m[0].length===1)throw Error('标签或占位符不完整。')
    pieces.push(m[0])
  }
  return JSON.stringify(pieces)
}
export function encodeLocale(row,value){
  if(typeof value!=='string'||!value.trim()||!value.isWellFormed()||value.length>(row.type==='text'?512:8192)
    ||/[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(value)||row.type==='text'&&/[\r\n]/.test(value))throw Error('文案为空、过长或含非法字符。')
  if(tokens(row.value)!==tokens(value))throw Error('请完整保留原有标签和占位符。')
  return JSON.stringify(value)
}
function suffixAllowed(kind,suffix){
  if(['title','description'].includes(suffix))return true
  if(kind==='events')return /^pages\.[A-Z0-9_]+\.(?:description|options\.[A-Z0-9_]+(?:\.(?:title|description))?)$/.test(suffix)
  if(kind==='ancient')return /^dialogues\.[A-Z0-9_]+\.\d+$/.test(suffix)
  return kind==='enchantments'&&suffix==='extraCardText'
}
function entryPrefix(ref,model,namespace,mod,category){
  const name=ref.className.replace(/([a-z0-9])([A-Z])/g,'$1_$2').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'').toUpperCase()
  const root=(ref.projectNamespace??namespace??'').split('.')[0].toUpperCase().replace(/[^A-Z0-9_]/g,'')||mod
  const base=root+'-'+name
  const ritsu=mod+'_'+category+'_'+name
  // The generated t8 summary always reports localizationPrefixes()[0]
  // (namespace-name), even for Mod*Template. It is not a second write target.
  const framework=model.startsWith('Custom')||model==='PlaceholderCharacterModel'?'base':
    model.startsWith('Mod')&&model.endsWith('Template')?'ritsu':ref.library
  const expected=framework==='base'?base:framework==='ritsu'?ritsu:null
  if(!name||!expected)return null
  // Without a verified framework base, require a matching host key as well.
  if(!model&&ref.localizationKey!==expected)return null
  if(ref.localizationKey&&ref.localizationKey!==expected&&!(framework==='ritsu'&&ref.localizationKey===base))return null
  // The scanner tries all five conventions. Its reported first choice does
  // not disambiguate two different keys when the framework is unverified.
  const rivals=model?[]:[base,mod+'-'+name,ritsu,mod+'_'+name,name].filter(p=>p!==expected)
  return {expected,rivals}
}
export function readLocales({ref,files,modId,model,namespace}){
  if(!Object.hasOwn(tables,ref.kind)||typeof modId!=='string'||!/^[a-z0-9_.-]+$/i.test(modId))return []
  const [table,category]=tables[ref.kind]
  const mod=modId.toUpperCase().replace(/[^A-Z0-9_]/g,'_')
  let prefix,rivals=[],ambiguous=false
  if(category){
    const binding=entryPrefix(ref,model,namespace,mod,category)
    if(!binding)return []
    prefix=binding.expected
    rivals=binding.rivals
  }else{
    const key=ref.key
    if(typeof key!=='string'||!/^[\w-]+$/.test(key))return []
    if(!key.startsWith(mod+'-'))return []
    prefix=key
  }
  const rows=[]
  for(const [file,text] of Object.entries(files)){
    const parts=file.split('/')
    if(parts.length!==4||parts[0]!==modId||parts[1]!=='localization'||parts[3]!==table+'.json'||!/^[\w-]+$/.test(parts[2]))continue
    const lang=parts[2]
    for(const row of pairs(text)){
      if(rivals.some(p=>row.key.toUpperCase().startsWith(p+'.')))ambiguous=true
      if(!row.key.startsWith(prefix+'.'))continue
      const suffix=row.key.slice(prefix.length+1)
      if(!suffixAllowed(ref.kind,suffix))continue
      const short=suffix==='title'||suffix.endsWith('.title')
      const label=suffix==='title'?'名称':suffix==='description'?'说明':suffix
      const item={...row,key:'locale:'+lang+':'+row.key,label:label+'（'+lang+'）',type:short?'text':'textarea',file,locale:true}
      try{tokens(row.value)}catch{item.reason='原有标签或占位符无法安全识别。'}
      rows.push(item)
    }
  }
  if(ambiguous)for(const row of rows)row.reason='多个语言键前缀可能指向该条目，无法确认文案归属。'
  return rows
}
