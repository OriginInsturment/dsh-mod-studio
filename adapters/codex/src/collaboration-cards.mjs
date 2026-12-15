import {randomUUID} from 'node:crypto'
import {lstat,open,rename,unlink} from 'node:fs/promises'
import {hash,stale} from './review-store.mjs'
import {sourceBuffer} from './shell/card-revision-id.mjs'
import {sourceBinding,protectedField} from './entry-identity.mjs'
import {safe} from './entry-materials.mjs'
import {checkedPath,readExact,fingerprint} from './entry-transaction.mjs'
import {readLocales,encodeLocale} from './entry-locales.mjs'
import {captureImplementation,implementationShape} from './implementation-scope.mjs'
import {proposeChanges,codeDiff} from './implementation-diff.mjs'
import {replace} from './implementation-files.mjs'
import {readRecord,writeRecord} from './project-data.mjs'

const fields=['title','description','className','type','cost','costX','rarity','target','damage','hits','block','draw','energy',
  'upgradeDamage','upgradeBlock','upgradeDraw','upgradeEnergy','costUpgrade','keywords','customText','powers']
const changed=()=>stale('已保存卡牌、依赖或目标文件发生变化，请重新核对。')
const clean=file=>file?.replaceAll('\\','/')
const lower=value=>value?.toLowerCase()
const enabled=to=>['dsh','codex'].includes(to)
function binding(current,id){
  if(typeof id!=='string'||!id.trim())changed()
  const drafts=current.drafts?.cards||[],scan=current.scan?.items||[]
  const byId=drafts.filter(p=>p.uid===id)
  if(byId.length>1)changed()
  const name=byId[0]?.className||id
  if(!/^[A-Za-z_]\w*$/.test(name))changed()
  const same=p=>lower(p.className)===lower(name)
  const presets=drafts.filter(same),rows=scan.filter(same)
  if(rows.length>1||presets.length>1||!rows.length&&!byId.length||byId.length&&id!==name&&scan.some(r=>r.className===id))changed()
  const [source]=rows,[preset]=presets
  if(preset&&id!==preset.uid)stale('存在同名预设，请按已保存的预设编号重新选择。')
  const file=clean(source?.file)
  if(source&&(!file||!['card','cards'].includes(source.kind)||source.abstract||source.className!==name||
      scan.some(r=>r!==source&&lower(clean(r.file))===lower(file))))changed()
  if(preset&&preset.className!==name)changed()
  const code=current.project.cards?.find(r=>r.className===name&&clean(r.file)===file)
  const dirty=[...(current.buffers||[]),...(current.revisions||[])].some(r=>
    r.kind==='cards'&&(r.id===JSON.stringify(['cards',preset?.uid])||source&&r.id===sourceBuffer(current.project.modId,source)||
      lower(r.value?.className)===lower(name)))
  if(dirty)stale('本端有未保存修改，请保存后重新核对。')
  const data=Object.fromEntries(fields.flatMap(key=>{
    const value=preset?.[key]??code?.[key]
    if(value==null)return []
    if(typeof value==='string'&&value.trim())safe(value)
    return [[key,value]]
  }))
  safe(JSON.stringify(data))
  return {cardId:id,className:name,file:file||null,data,preset:hash([preset]),source}
}

async function locales(current,card){
  const {className,file,source}=card
  const {actual,files,manifest}=await sourceBinding(current,{kind:'cards',className,file},current.reads,async x=>x)
  const rows=readLocales({ref:actual,files,modId:current.project.modId,model:source.base||'',namespace:source.namespace})
  return {files,rows:rows.filter(r=>!r.reason&&!protectedField(r,manifest,files,current,actual))}
}

async function cardSnapshot(current,id,purpose){
  const card=binding(current,id)
  const {file,source,...rest}=card
  const snap={...rest,file,purpose}
  if(current.presetOwner&&card.preset!==hash([undefined]))snap.owner=current.presetOwner
  if(!file){
    if(purpose==='implement')snap.purpose='design'
    return snap
  }
  const code=await readExact(current.root,file)
  snap.codeDigest=hash(code)
  if(purpose==='implement'){
    const impl=await captureImplementation(current,{target:{mode:'source',file,context:JSON.stringify(card.data)},
      instruction:'仅实现选中卡牌的特殊机制。'},current)
    if(impl.base!==code)changed()
    snap.base=impl.base
    snap.ownedHash=impl.ownedHash??null
    snap.shape=await implementationShape(code)
    snap.prompt=impl.prompt
  }else if(purpose==='design'){
    const {rows}=await locales(current,card)
    snap.locales=rows.map(({key,value,file})=>({key,value:safe(value),file}))
  }
  return snap
}

export async function planCardWork(current,args,references){
  if(!Array.isArray(args.cards)||!args.cards.length||args.cards.length>100)throw Error('请选择 1–100 张已保存卡牌。')
  const ids=new Map(args.cards.map(c=>[c.id,randomUUID()]))
  if(ids.size!==args.cards.length)throw Error('卡牌重复，请重新选择。')
  const seen=new Set(),children=[]
  for(const entry of args.cards){
    const {id,dependsOn=[],to=args.to}=entry
    if(!enabled(to)||!Array.isArray(dependsOn)||dependsOn.some(dep=>dep===id||!ids.has(dep))||new Set(dependsOn).size!==dependsOn.length)
      throw Error('卡牌执行端或依赖无效。')
    const card=await cardSnapshot(current,id,args.purpose)
    const {prompt,...snapshot}=card
    const targetKey='card:'+lower(card.className)
    if(seen.has(targetKey))throw Error('同一卡牌存在多个选择，请重新核对。')
    seen.add(targetKey)
    const name=card.data.title||card.className
    const title=name+' · '+card.className
    const locale=card.locales?.map(({key,value})=>({key,value}))
    const request=prompt||('仅处理这一张卡牌。'+(card.purpose==='review'?'用中文给出审查意见。':
      '只返回 JSON {"description":"建议的卡牌效果文本"}。无代码时先生成预设建议。'+
      (locale?.length?'仅修改已有文案时也可改为返回 {"locale":{"key":"下列完整键名","value":"新文案"}}，每次一键。':''))+
      '\n'+JSON.stringify({card:card.data,locale}))
    children.push({id:ids.get(id),title,kind:'cards',to,display:args.display,targetKey,request,
      dependsOn:dependsOn.map(dep=>ids.get(dep)),snapshot:{...snapshot,references}})
  }
  for(const child of children){
    child.snapshot.dependencies=child.dependsOn.map(id=>{
      const {cardId,preset,codeDigest,owner,className,file}=children.find(c=>c.id===id).snapshot
      return {cardId,preset,codeDigest:codeDigest??null,owner,className,file}
    })
  }
  return children
}

function approvedName(s){
  if(!/^[0-9a-f]{64}$/.test(s.owner))changed()
  return 'approved-'+s.owner.slice(0,12)+'-'+hash([s.cardId]).slice(0,32)
}
export async function publishPresets(current,children){
  for(const {snapshot:s} of children){
    if(!s.owner)continue
    if(s.owner!==current.presetOwner||binding(current,s.cardId).preset!==s.preset)changed()
    const name=approvedName(s),uidHash=hash([s.cardId])
    const old=await readRecord(current.root,'records',name)
    if(old&&(old.owner!==s.owner||old.uidHash!==uidHash))changed()
    await writeRecord(current.root,'records',name,{owner:s.owner,uidHash,preset:s.preset})
  }
}
async function verifiedBinding(current,s){
  if(!s.owner||s.owner===current.presetOwner)return binding(current,s.cardId)
  const marker=await readRecord(current.root,'records',approvedName(s))
  if(!marker||marker.owner!==s.owner||marker.uidHash!==hash([s.cardId])||marker.preset!==s.preset)changed()
  const local=current.drafts?.cards||[]
  if(local.some(c=>c.uid===s.cardId||lower(c.className)===lower(s.className)))return binding(current,s.cardId)
  const projected={...current,drafts:{...current.drafts,cards:[...local,{...s.data,uid:s.cardId,className:s.className}]}}
  const card=binding(projected,s.cardId)
  if(card.file!==s.file)changed()
  return {...card,preset:s.preset,projected}
}
export async function checkCard(current,snapshot,undo){
  for(const [i,dep] of snapshot.dependencies.entries()){
    const linked=await verifiedBinding(current,dep)
    const receipt=current.appliedParents?.[i]
    let expected=dep.codeDigest
    if(receipt?.kind==='code'){
      if(!linked.file||receipt.file!==linked.file||receipt.beforeHash!==expected)changed()
      expected=receipt.afterHash
    }
    if(linked.preset!==dep.preset||dep.file!==undefined&&dep.file!==linked.file||
      (linked.file?hash(await readExact(current.root,linked.file)):null)!==expected)changed()
  }
  const card=await verifiedBinding(current,snapshot)
  if(card.file!==snapshot.file||card.className!==snapshot.className||card.preset!==snapshot.preset)changed()
  if(card.file){
    const code=await readExact(current.root,card.file)
    if(hash(code)!==(undo?.kind==='code'?undo.afterHash:snapshot.codeDigest))changed()
  }
  return card
}

export async function codeChange(current,card,snapshot,result,undo){
  const {file}=card
  const live=await cardSnapshot(card.projected||current,card.cardId,'implement')
  const proposal=proposeChanges(snapshot.base,result)
  const shape=await implementationShape(proposal.after,snapshot.base)
  if(shape.identity!==snapshot.shape.identity||shape.structure===snapshot.shape.structure||
    live.ownedHash!==snapshot.ownedHash||live.ownedHash===fingerprint(proposal.after))
    throw Error('类型、生成基线有变或仅涉及普通数值，请使用本地编辑。')
  const before=undo?proposal.after:snapshot.base,after=undo?snapshot.base:proposal.after
  if(live.base!==before)changed()
  const rows=codeDiff(before,after).map(r=>({same:'  ',add:'+ ',remove:'- '})[r.kind]+r.text).join('\n')
  return {preview:[file,proposal.summary,...proposal.notes,rows].join('\n'),
    record:{kind:'code',file,beforeHash:snapshot.codeDigest,afterHash:hash(proposal.after)},
    write:()=>replace(current.root,file,before,after,null,!undo)}
}

// Use the current file and just this token, preserving BOM, whitespace,
// key order, and edits to unrelated cards, including during undo.
async function writeLocale(root,file,before,after){
  const target=await checkedPath(root,file)
  const temp=target+'.'+randomUUID()+'.tmp'
  const fd=await open(temp,'wx',(await lstat(target)).mode)
  try{
    try{await fd.writeFile(after);await fd.sync()}finally{await fd.close()}
    if(await readExact(root,file)!==before)changed()
    await rename(temp,target)
    if(await readExact(root,file)!==after)changed()
  }finally{await unlink(temp).catch(()=>{})}
}

export async function localeChange(current,card,snapshot,proposal,undo){
  const saved=snapshot.locales?.filter(x=>x.key===proposal.key)
  if(saved?.length!==1)changed()
  const [{file,key,value}]=saved
  const {files,rows}=await locales(current,card)
  const matches=rows.filter(x=>x.key===key&&x.file===file)
  if(matches.length!==1||matches[0].value!==(undo?proposal.value:value)||proposal.value===value)changed()
  const [row]=matches, text=files[file]
  const next=undo?value:proposal.value
  const token=encodeLocale(row,next)
  const after=text.slice(0,row.start)+token+text.slice(row.end)
  return {preview:file+'\n'+key+'\n- '+JSON.stringify(row.value)+'\n+ '+token,
    record:{kind:'locale',file,key,beforeHash:hash(value),afterHash:hash(proposal.value)},
    write:()=>writeLocale(current.root,file,text,after)}
}
export async function diskCardHash(current,snapshot,record){
  const card=await verifiedBinding(current,snapshot)
  if(record.kind==='code'&&card.file===record.file)return hash(await readExact(current.root,card.file))
  if(record.kind==='locale'){
    const {rows}=await locales(current,card)
    const matches=rows.filter(r=>r.key===record.key&&r.file===record.file)
    if(matches.length===1)return hash(matches[0].value)
  }
  changed()
}
