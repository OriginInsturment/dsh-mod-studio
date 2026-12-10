// Use the same class-name spellings accepted by the upstream localization reader.
const kinds={characters:'CHARACTER',cards:'CARD',powers:'POWER',relics:'RELIC',potions:'POTION',events:'EVENT',enchantments:'ENCHANTMENT'}
export function primaryGaps({project,drafts={}},languages,generated,ownership={}){
 const primary=languages.find(x=>x.code==='zhs')
 const filled=new Set(primary?.keys),all=new Set(languages.flatMap(x=>x.declared))
 const mod=String(project.modId).toUpperCase().replace(/[^A-Z0-9_]/g,'_')
 const ns=String(project.namespace||'').split('.')[0].toUpperCase().replace(/[^A-Z0-9_]/g,'')||mod
 const result=new Map()
 function add(file,key,managed=false){
   const id=file+'#'+key
   const owned=ownership[project.modId+'/localization/zhs/'+file]
   managed ||= Array.isArray(owned)?owned.includes(key):Object.hasOwn(owned||{},key)
   if(!filled.has(id)&&!result.has(id))result.set(id,{file,key,managed})
 }
 for(const [file,entries] of generated||[]){
   for(const [key,value] of entries)if(typeof value==='string'&&value.trim())add(file,key,true)
 }
 for(const [kind,category] of Object.entries(kinds)){
   const file=kind+'.json'
   const presets=kind==='characters'?[drafts.character].filter(Boolean):drafts[kind]||[]
   const active=presets.filter(x=>x.enabled!==false)
   const items=new Map([...(project[kind]||[]),...active].map(x=>[x.className,x]))
   for(const [name,x] of items){
     if(!name)continue
     const snake=name.replace(/([a-z0-9])([A-Z])/g,'$1_$2').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'').toUpperCase()
     const standard=project.library==='none'?snake:project.library==='base'?ns+'-'+snake:mod+'_'+category+'_'+snake
     const prefixes=[x.localizationKey,ns+'-'+snake,mod+'-'+snake,mod+'_'+category+'_'+snake,mod+'_'+snake,snake].filter(Boolean)
     const draft=active.includes(x)
     const key=draft?standard:prefixes.find(p=>['title','description'].some(k=>all.has(file+'#'+p+'.'+k)))||standard
     for(const part of ['title','description']){
       if(!draft&&prefixes.some(p=>filled.has(file+'#'+p+'.'+part)))continue
       add(file,key+'.'+part,draft)
     }
   }
 }
 return [...result.values()]
}