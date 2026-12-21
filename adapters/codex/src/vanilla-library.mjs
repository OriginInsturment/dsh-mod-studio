import path from 'node:path'
import {lstat,realpath,readdir,open} from 'node:fs/promises'
import {randomUUID,createHash} from 'node:crypto'
import {sourceTrial} from './vanilla-combat-seed.mjs'
import {combatEvidence} from './vanilla-combat-evidence.mjs'
import {attachProfiles} from './vanilla-profiles.mjs'
import {cardValues} from './vanilla-card-values.mjs'
import {indexModels} from './vanilla-models.mjs'
import {indexHooks} from './vanilla-hooks.mjs'
import {indexScenes} from './vanilla-scenes.mjs'

const ext=/\.(?:cs|gd|tscn|tres|gdshader|gdshaderinc|png|webp|jpg|jpeg|svg|atlas|tpsheet|skel|spine-json|spine-binary|ttf|otf|woff2?|ogg|mp3|wav|flac|bank|fnt|font|anim|animation|material|mat|gltf|glb|obj|fbx|mesh|res|scn|theme|shader|exr|bmp|tga|hdr|dds|ico|ktx)$/i
const locale=/^project\/localization\/([a-z]{3})\/([a-z0-9_]+)\.json$/i
const badPart=s=>!s||/[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(s)||/^(?:bin|obj|node_modules|build|dist|output|packages|cache|vendor|con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(s)||/(?:^|[._-])(?:private|credentials?|tokens?|secrets?|client_secret|api_key|password|keystore)(?:[._-]|$)/i.test(s)
const shorten=(s,n=200)=>String(s??'').slice(0,n)
const lower=v=>String(v||'').toLowerCase()
const groups=rows=>{const m=new Map();for(const r of rows)m.set(r.group,(m.get(r.group)||0)+1);return [...m]}
const page=(n,total,per)=>Math.min(Math.max(0,Number.isSafeInteger(n)?n:0),Math.max(0,Math.ceil(total/per)-1))
const unchanged=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs
const decoder=new TextDecoder('utf8',{fatal:true})
async function textFile(file){
 const info=await lstat(file)
 if(!info.isFile()||info.nlink!==1||info.size>1048576||path.relative(file,await realpath(file)))throw Error('参考文件已变化或不可读。')
 const fd=await open(file,'r')
 try{
  if(!unchanged(info,await fd.stat()))throw Error('参考文件已变化。')
  const bytes=Buffer.alloc(info.size)
  let n=0
  while(n<bytes.length){
   const {bytesRead}=await fd.read(bytes,n,bytes.length-n,n)
   if(!bytesRead)throw Error('文件读取中断。')
   n+=bytesRead
  }
  if(!unchanged(info,await fd.stat()))throw Error('参考文件已变化。')
  const text=decoder.decode(bytes)
  if(text.includes('\0'))throw Error('非文本。')
  return text.replace(/\r\n?/g,'\n')
 }finally{await fd.close()}
}
async function safeDir(dir,check){
 check(dir,true)
 const info=await lstat(dir)
 if(!info.isDirectory()||info.isSymbolicLink()||path.relative(dir,await realpath(dir)))throw Error('参考目录不可用。')
}
async function roots(root,check,sibling){
 await safeDir(root,check)
 const marker=path.join(root,'project.godot')
 check(marker)
 const header=await textFile(marker)
 const source={project:root}
 if(sibling&&path.basename(root).toLowerCase()==='project'&&/^project\/assembly_name="sts2"/mi.test(header)){
  const parent=path.dirname(root)
  try{
   const code=path.join(parent,'code')
   await safeDir(code,check)
   const proj=path.join(code,'sts2.csproj'),info=path.join(parent,'release_info.json')
   check(proj);check(info)
   const v=JSON.parse(await textFile(info))
   if(!/<AssemblyName>sts2<\/AssemblyName>/i.test(await textFile(proj))||!/^v?\d+\.\d+\.\d+$/.test(v.version)||!/^[0-9a-f]{6,40}$/i.test(v.commit))return source
   source.code=code
   source.version=v.version+' · '+v.commit
  }catch{/* standalone restored project */}
 }
 return source
}
export async function buildVanilla(root,{check=()=>{},sibling=false,progress=()=>{},cancelled=()=>false}={}){
 const source=await roots(root,check,sibling)
 if(sibling&&!source.code)throw Error('未找到匹配的同级 code 目录或版本标识，请重新核对挂载。')
 source.scope=createHash('sha256').update(JSON.stringify([root,source.version||'project'])).digest('hex')
 const paths=[],work=[],files=[],texts=new Map(),warnings=[],errors=[]
 let visited=0,skipped=0,bytes=0
 const alive=()=>{if(cancelled())throw Error('已取消索引。')}
 const warn=p=>{skipped++;if(errors.length<8)errors.push(shorten(p,155))}
 async function walk(dir,prefix,depth){
  alive()
  if(depth>32){warn(prefix);return}
  let entries
  try{await safeDir(dir,check);entries=await readdir(dir,{withFileTypes:true})}catch{warn(prefix);return}
  for(const e of entries){
   if(++visited>90000)throw Error('目录过大，请仅挂载单份原版工程。')
   if(e.name.startsWith('.')||/\.(?:import|uid|remap|md5)$/i.test(e.name))continue
   const rel=prefix+'/'+e.name
   const vanillaAsset=/^project\/images\/(?:atlases\/card_atlas\.sprites|packed\/card_portraits)\/(?:token|colorless\/secret_(?:technique|weapon)\.(?:png|tres))$/.test(rel)
   if(e.isSymbolicLink()||badPart(e.name)&&!vanillaAsset||rel.length>500){warn(rel);continue}
   const full=path.join(dir,e.name)
   if(e.isDirectory()){await walk(full,rel,depth+1);continue}
   if(!e.isFile())continue
   const cs=/\.cs$/i.test(e.name),code=rel.startsWith('code/')
   const isLocale=locale.test(rel)||rel==='project/localization/completion.json'
   if(code?!cs:!ext.test(rel)&&!isLocale&&!/^project\/animations\/.*\.json$/i.test(rel))continue
   check(full)
   paths.push(rel)
   if(cs&&(code||!sibling)||isLocale||/\.(gd|tscn|tres|gdshader|gdshaderinc|atlas)$/i.test(rel))work.push({path:rel,full})
  }
 }
 progress('清点文件',0,0)
 await walk(root,'project',0)
 if(sibling)await walk(source.code,'code',0)
 work.sort((a,b)=>a.path.localeCompare(b.path,'en'))
 let cursor=0,done=0
 async function read(){
  while(cursor<work.length){
   alive()
   const f=work[cursor++]
   try{
    const text=await textFile(f.full)
    if((bytes+=Buffer.byteLength(text))>96*1048576)throw Error('参考文本总量超过 96 MiB。')
    texts.set(f.path,text)
   }catch(err){if(bytes>96*1048576)throw err;warn(f.path)}
   if(++done%96===0||done===work.length)progress('读取源码与场景',done,work.length)
  }
 }
 await Promise.all(Array.from({length:12},read))
 alive()
 for(const f of work)if(texts.has(f.path))files.push({path:f.path,text:texts.get(f.path)})
 progress('核对模型、Hook 和资源引用',done,work.length)
 const declarationByRow=new Map()
 const models=indexModels(files,declarationByRow),hooks=indexHooks(files.filter(f=>f.path.endsWith('.cs')))
 const scenes=indexScenes(sibling?files:files.map(f=>f.path.endsWith('.cs')?{path:'code/'+f.path,text:f.text}:f),paths)
 if(!sibling){
  for(const r of scenes.rows){
   r.path=r.path.replace(/^code\/project\//,'project/')
   for(const l of r.links)l.path=l.path.replace(/^code\/project\//,'project/')
  }
  warnings.push('仅使用挂载工程内的恢复文本。脚本可能为占位或不完整。')
 }
 if(skipped)warnings.push('跳过 '+skipped+' 处链接、受限、不可读或大文件。'+errors.join('、'))
 for(const x of [models,hooks,scenes])warnings.push(...x.warnings.slice(0,8).map(m=>shorten(m,450)))
 return assemble({files,paths,texts,models,declarationByRow,hooks,scenes,warnings,source,sibling,skipped})
}
function assemble({files,paths,texts,models,declarationByRow,hooks,scenes,warnings,source,sibling,skipped}){
 const byPath=new Map(),byClass=new Map(),locRows=[],codeRows=[],locTables=new Map(),languages=new Map(),palette={},evidence=[],tags=new Map()
 const linesAt=(path,rx,label)=>{const text=texts.get(path)
  if(!text)return null
  const m=text.match(rx)
  if(!m)return null
  return {path,line:text.slice(0,m.index).split('\n').length,label}
 }
 const linkTo=(end,rx,label)=>{const f=files.find(f=>f.path.endsWith(end));const ref=f&&linesAt(f.path,rx,label);if(ref)evidence.push(ref)}
 linkTo('/Entities/Cards/CardKeywordOrder.cs',/CardKeyword\[\] beforeDescription/,'关键词顺序表')
 linkTo('/Entities/Cards/CardKeywordExtensions.cs',/string GetCardText/,'金色与句号')
 linkTo('/Models/CardModel.cs',/Insert\(0,\s*cardKeyword\.GetCardText/,'前置关键词插入首行')
 linkTo('/Models/CardModel.cs',/HoverTipFactory\.FromKeyword\(keyword\)/,'悬停与虚无追加消耗')
 linkTo('/Models/CardModel.cs',/description\.Add\("OnTable"/,'描述上下文')
 linkTo('/RichTextTags/RichTextGold.cs',/charFx.Color == StsColors.green/,'金色保留已有绿色')
 linkTo('/Localization/DynamicVars/DynamicVar.cs',/string ToHighlightedString/,'动态数值比较')
 linkTo('/TextEffects/StsTextUtilities.cs',/string HighlightChangeText/,'变化值颜色')
 linkTo('/Nodes/Cards/NCard.cs',/Model\.GetDescriptionForPile/,'卡面取得描述')
 linkTo('/scenes/cards/card.tscn',/\[node name="DescriptionLabel"/,'Godot 描述节点与字体')
 const color=files.find(f=>f.path.endsWith('/Helpers/StsColors.cs'))
 if(color)for(const m of color.text.matchAll(/Color\s+(gold|green|blue|red|aqua|orange|pink|purple|cream)\s*=\s*new Color\("([0-9A-Fa-f]{6})"\)/g)){
  palette[m[1]]='#'+m[2];evidence.push({path:color.path,line:color.text.slice(0,m.index).split('\n').length,label:m[1]+' · '+palette[m[1]]})
 }
 let localeCount=0,locErrors=0,locKeys=0
 for(const {path:p,text} of files){
  if(/\.cs$/i.test(p))codeRows.push({id:'cs:'+p,name:p.split('/').at(-1),group:p.split('/Core/')[1]?.split('/')[0]||'其他',path:p,line:1,detail:p,links:[]})
  const m=p.match(locale)
  if(!m)continue
  const [,lang,table]=m
  let dict
  try{dict=JSON.parse(text);if(!dict||typeof dict!=='object'||Array.isArray(dict))throw Error()}
  catch{locErrors++;continue}
  const keys=Object.keys(dict)
  locKeys+=keys.length;localeCount++
  if(!locTables.has(table))locTables.set(table,new Map())
  locTables.get(table).set(lang,new Set(keys))
  languages.set(lang,(languages.get(lang)||0)+1)
  if(lang!=='zhs'&&lang!=='eng')continue
  let offset=0,line=1
  const seen=new Set()
  for(const token of text.matchAll(/"(?:\\.|[^"\\])*"\s*:/g)){
   line+=text.slice(offset,token.index).split('\n').length-1;offset=token.index
   let key
   try{key=JSON.parse(token[0].slice(0,-1))}catch{continue}
   if(!Object.hasOwn(dict,key)||typeof dict[key]!=='string'||seen.has(key))continue
   seen.add(key)
   if(lang==='zhs')for(const tag of dict[key].matchAll(/\[([a-zA-Z][\w-]*)\b[^\]\n]*\]/g))tags.set(tag[1],(tags.get(tag[1])||0)+1)
   locRows.push({id:'loc:'+p+':'+key,name:key,group:table,detail:lang+' · '+shorten(dict[key],96),description:dict[key],path:p,line,links:[]})
  }
 }
 const localeAudit=[]
 for(const [table,langs] of locTables){
  const base=langs.get('eng')
  for(const language of languages.keys()){
   const keys=langs.get(language)
   const missing=base?[...base].filter(k=>!keys?.has(k)):[],extra=keys&&base?[...keys].filter(k=>!base.has(k)):[]
   if(!base||!keys||missing.length||extra.length)localeAudit.push({table,language,missing:missing.length,extra:extra.length,example:shorten(missing[0]||extra[0]||'缺表',90)})
  }
 }
 if(locErrors)warnings.push('本地化未解析 '+locErrors+' 张表。')
 if(!color)warnings.push('未找到 StsColors，预览使用已核对版本的配色。')
 const byKey=new Map(),label=(r,t)=>({path:r.path,line:r.line,label:t+' · '+r.name})
 for(const r of models.rows){
  if(r.className&&r.kind==='model'){
   const key=r.group+'/'+r.className
   byClass.set(key,byClass.has(key)?null:r)
  }
  if(r.key)byKey.set(r.group+'/'+r.key,r)
 }
 const cardText=files.find(f=>f.path.endsWith('/scenes/cards/card.tscn'))
 const flow=hooks.rows.find(r=>r.name.includes('CardModel.OnPlayWrapper'))
 for(const row of models.rows){
  if(!row.className)continue
  const declaration=declarationByRow.get(row)
  if(!declaration)continue
  const text=declaration.body
  const hints=[]
  const category={Power:'能力',Card:'卡牌',Relic:'遗物',Potion:'药水',Character:'角色',Enchantment:'附魔',Affliction:'侵蚀',Monster:'怪物',Orb:'充能球',Event:'事件',CardPool:'卡牌池',RelicPool:'遗物池',PotionPool:'药水池',Encounter:'遭遇',AncientEvent:'先古之民'}
  const seen=new Set()
  for(const m of text.matchAll(/\b(?:HoverTipFactory\.FromPower|PowerCmd\.Apply|ModelDb\.(\w+))<(\w+)>/g)){
   const ref=byClass.get(category[m[1]||'Power']+'/'+m[2])
   if(ref&&ref!==row&&!seen.has(ref)){seen.add(ref);hints.push(label(ref,'文件引用候选 · '+m[2]))}
  }
  if(row.group==='卡牌'&&row.kind==='model'){
   const {values,upgrades,powers,block,keywords}=cardValues(declaration.raw)
   row.keywords=keywords
   const tips=new Set(powers.map(k=>byClass.get('能力/'+k)))
   if(block)tips.add(byKey.get('悬浮提示/BLOCK'))
   for(const k of row.keywords)tips.add(byKey.get('关键词/'+k.toUpperCase()))
   if(row.keywords.includes('Ethereal'))tips.add(byKey.get('关键词/EXHAUST'))
   row.preview={values,upgrades,trial:sourceTrial(declaration,values,upgrades),tips:[...tips].filter(Boolean).map(r=>({id:r.id,section:'models',group:r.group,name:r.name,description:shorten(r.description,600)}))}
   for(const k of row.keywords){
    const ref=byKey.get('关键词/'+k.toUpperCase())
    if(ref)hints.push(label(ref,'关键词 · '+k))
   }
   for(const [expression,name] of [[/\boverride\b.*\bOnPlay\(/,'打出'],[/\boverride\b.*\bOnUpgrade\(/,'升级'],[/\boverride\b.*ExtraHoverTips/,'额外提示']]){
    const match=text.match(expression)
    if(match)hints.push({path:row.path,line:declaration.bodyLine+text.slice(0,match.index).split('\n').length-1,label:name})
   }
   if(cardText)hints.push({path:cardText.path,line:1,label:'Godot · 卡面场景'})
   if(flow)hints.push(label(flow,'打牌时序'))
  }
  for(const hint of hints)row.links.push(hint)
 }
 const hookByName=new Map()
 for(const r of hooks.rows.filter(r=>r.group==='Hook 分发')){
  for(const name of r.callbacks||[]){
   if(!hookByName.has(name))hookByName.set(name,[])
   hookByName.get(name).push(r)
  }
 }
 for(const f of files){
  if(!f.path.endsWith('.cs'))continue
  f.text.split('\n').forEach((line,i)=>{
   const name=line.match(/\boverride\s+(?:async\s+)?[\w<>,?.]+\s+(\w+)\s*\(/)?.[1]
   for(const ref of hookByName.get(name)||[])ref.links.push({path:f.path,line:i+1,label:'覆盖候选 · '+f.path.split('/').at(-1)+' · '+name})
  })
 }
 const profiles=attachProfiles({declarationByRow,hookByName,texts,paths,color})
 const definitions=new Map(hooks.rows.filter(r=>r.group==='Hook 分发').map(r=>[r.name,r]))
 for(const r of hooks.rows)for(const link of r.links){
  const target=definitions.get(link.label.match(/\bHook\.\w+$/)?.[0])
  if(target&&r!==target)link.jump={id:target.id,section:'hooks',name:target.name,group:target.group}
 }
 const sections={models:models.rows,hooks:hooks.rows,scenes:scenes.rows,locale:locRows,code:codeRows}
 const ids=new Map(),summary={}
 for(const [section,rows] of Object.entries(sections)){
  summary[section]={total:rows.length,groups:groups(rows)}
  for(const r of rows){
   ids.set(r.id,r)
   if(section==='locale'||section==='code')continue
   if(!byPath.has(r.path))byPath.set(r.path,[])
   byPath.get(r.path).push({row:r,section})
  }
 }
 const report={combat:combatEvidence(texts,hooks.rows),profiles,scope:source.scope,modelGroups:groups(models.rows.filter(r=>r.kind==='model')),enumGroups:groups(models.rows.filter(r=>r.kind==='enum')),version:sibling?source.version:null,source:sibling?'code + project':'project',sections:summary,models:models.stats,hooks:hooks.stats,scenes:scenes.stats,
  locale:{languages:Object.fromEntries(languages),tables:localeCount,keys:locKeys,errors:locErrors,differences:localeAudit.length,compared:locTables.size,tags:Object.fromEntries(tags)},
  warnings:[...new Set(warnings)].slice(0,24),palette,skipped,textFiles:texts.size,files:paths.length}
 const issues=rows=>rows.map(r=>({group:r.group,name:r.name,path:r.path,line:r.line}))
 const audit={locale:localeAudit,unmatched:issues(models.rows.filter(r=>r.detail.includes('未关联文本'))),onlyText:issues(models.rows.filter(r=>r.kind==='locale')),noCardText:issues(models.rows.filter(r=>r.kind==='model'&&r.group==='卡牌'&&!r.description))}
 return {report,sections,ids,texts,byPath,evidence,audit,paths:new Set(paths)}
}


const take=(r)=>({id:r.id,name:shorten(r.name,110),group:r.group,kind:r.kind,detail:shorten(r.detail,160),path:r.path,line:r.line,english:shorten(r.english,100),className:r.className})
function queryIndex(index,args){
 const {report,sections,texts,ids,byPath}=index
 const section=Object.hasOwn(sections,args.section)?args.section:'models'
 if(args.op==='report')return {report,evidence:index.evidence,audit:index.audit}
 if(args.op==='list'){
  const term=lower(shorten(args.term,150)).trim(),input=sections[section],group=args.group
  const rows=input.filter(row=>{
   if(group&&row.group!==group||args.kind&&row.kind!==args.kind)return false
   const p=row.profile
   if(args.trait==='playable'&&!p?.facts.some(f=>f.label==='可游玩'&&f.value==='是'))return false
   if(args.trait==='distinct'&&!p?.distinct)return false
   if(args.trait==='decrement'&&!p?.facts.some(f=>f.label==='自身递减调用'))return false
   if(args.trait==='remove'&&!p?.facts.some(f=>f.label==='自身移除调用'))return false
   if(!term)return true
   if(p&&(p.callbacks?.some(c=>lower(c.name).includes(term))||p.facts.some(f=>lower(f.label).includes(term)||lower(f.value).includes(term))||p.colors?.some(c=>lower(c.value).includes(term))))return true
   return [row.name,row.path,row.className,row.key,row.english,row.detail,row.description].some(v=>lower(v).includes(term))||
    (section==='hooks'||section==='scenes')&&row.links.some(l=>lower(l.label).includes(term))
  })
  const per=60,at=page(args.page,rows.length,per)
  if(term)rows.sort((a,b)=>Number(lower(b.className)===term)-Number(lower(a.className)===term)||Number(lower(b.name)===term)-Number(lower(a.name)===term)||Number(lower(b.name).includes(term))-Number(lower(a.name).includes(term)))
  return {rows:rows.slice(at*per,(at+1)*per).map(take),total:rows.length,page:at,per}
 }
 if(args.op==='detail'){
  const r=ids.get(args.id)
  if(!r)throw Error('找不到此条目，请刷新索引。')
  const q=lower(shorten(args.term,128)).trim()
  const links=!q?r.links:r.links.filter(l=>lower(l.label).includes(q)||lower(l.path).includes(q))
  const per=50,at=page(args.page,links.length,per)
  return {row:{...take(r),description:shorten(r.description,12000),detail:shorten(r.detail,1500),key:r.key,keywords:r.keywords,profile:r.profile,preview:r.preview,cost:r.cost,type:r.type,rarity:r.rarity,target:r.target,stars:r.stars},
   links:links.slice(at*per,(at+1)*per).map(l=>({path:l.path,line:l.line,label:shorten(l.label,250),jump:l.jump})),total:links.length,per,page:at}
 }
 if(args.op==='read'){
  const p=args.path
  if(typeof p!=='string'||!index.paths.has(p))throw Error('引用未纳入本次索引。')
  const related=(byPath.get(p)||[]).map(v=>({section:v.section,...take(v.row)}))
  const selected=related.find(x=>x.line===args.line)
  const info={related:[...(selected?[selected]:[]),...related.filter(x=>x!==selected)].slice(0,30)}
  if(!texts.has(p))return {...info,binary:true}
  const all=texts.get(p).split('\n')
  const term=lower(shorten(args.term,130))
  const matches=[]
  if(term)all.forEach((v,i)=>{if(lower(v).includes(term))matches.push(i+1)})
  const target=matches.length?matches[Math.max(0,Math.min(matches.length-1,Number.isSafeInteger(args.match)?args.match:0))]:args.line
  const line=Number.isSafeInteger(target)?Math.min(Math.max(1,target),all.length):1
  const start=Math.floor((line-1)/120)*120
  return {...info,lines:all.slice(start,start+120),start:start+1,end:Math.min(start+120,all.length),length:all.length,line,totalMatches:matches.length}
 }
 throw Error('未知原版索引操作。')
}
export function vanillaService({mount,check}){
 let active=null
 const clear=()=>{if(active)active.cancel=true;active=null}
 return async args=>{
  if(args.op==='clear'){clear();return {cleared:true}}
  const root=await mount()
  if(!root||args.sourceRoot!==root){if(active?.root!==root)clear();throw Error('游戏源码挂载已变化，请重新打开源码区。')}
  if(active&&active.root!==root)clear()
  const describe=()=>({status:active?.status||'idle',token:active?.token,message:active?.message,progress:active?.progress})
  if(args.op==='status')return {...describe(),canPair:path.basename(root).toLowerCase()==='project'}
  if(args.op==='start'){
   if(active?.status==='building')return describe()
   clear()
   const job=active={root,token:randomUUID(),status:'building'}
   buildVanilla(root,{sibling:args.sibling===true,check,progress:(stage,done,total)=>{job.progress={stage,done,total}},cancelled:()=>job.cancel})
     .then(index=>{if(job===active){job.index=index;job.status='ready'}})
     .catch(err=>{if(job===active){job.status='error';job.message=err.code?'索引失败，请检查挂载目录。':shorten(err.message,200)}})
   return describe()
  }
  if(!active?.index||args.token!==active.token)throw Error('本次索引已失效，请重新读取。')
  return queryIndex(active.index,args)
 }
}
