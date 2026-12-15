import {DESIGN_KINDS,KIND_LABELS,parseDesignText} from '../../../../design.js'
import {modelSource} from '../ai-document.mjs'
import {capabilities} from './content-fields.mjs'
import {englishClassName} from './english-name.mjs'
import {deriveRelations,upgradeContext,cardOrigin,starterDefinition} from '../recognition-relations.mjs'
import {relatedRuleLines,ruleRevision} from '../rule-evidence.mjs'
import {resolveField} from '../field-sync.mjs'
import {names,sourceRange,sourceStatus} from './design-model.mjs'
import {plainCards,ranked} from './plain-card.mjs'
import {localCardFacts,effectChecks} from './local-card-facts.mjs'
import {reviewEffects,upgradeOnly} from './regex-effects.mjs'
import {KEYWORD_ALIASES} from '../../../../semantic.js'
import {instantItems,localRuleText} from './instant-items.mjs'
import {currentValues,identifier,kindMismatch,materialize,pendingFields,sourceValues} from './review-fields.mjs'
export {pendingFields,resolvePending} from './review-fields.mjs'

const lower=s=>String(s??'').trim().toLowerCase()
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const array=x=>Array.isArray(x)?x:[]
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const present=x=>x!==''&&x!=null
const collection=kind=>kind==='character'?'characters':kind
const designPages={monster:'怪物',monsterRule:'怪物规则',ancient:'先古',orb:'充能球',mechanism:'代码结构 · 机制索引'}
const keyOf=item=>JSON.stringify([item.docId,item.kind,item.name.trim()])
const stableId=item=>'review-'+Array.from(new TextEncoder().encode(keyOf(item)),n=>n.toString(16).padStart(2,'0')).join('')
const block=(row,reason)=>({...row,status:'blocked',reason})
const isHeading=s=>/^\s*#{1,6}\s+.+/.test(s)
// The parser omits later occurrences. Reparse just the skipped entry under
// its category, then pair it with the retained candidate by canonical class.
function duplicateLines(parsed,lines,legacyWarning){
  const warnings=parsed.warnings.filter(w=>w.includes('类名重复'))
  const conflicts=new Map()
  if(legacyWarning&&!warnings.length)conflicts.set(0,'存在无法定位的重复类名。')
  for(const warning of warnings){
    const match=/^第 (\d+) 行：(.+?)“(.*)”与前面的候选类名重复，已跳过。$/.exec(warning)
    const kind=DESIGN_KINDS.find(k=>KIND_LABELS[k]===match?.[2])
    const line=Number(match?.[1]),entry=lines[line-1]
    if(!kind||!entry){conflicts.set(0,warning);continue}
    let block=[entry]
    if(isHeading(entry)){
      for(let i=line;i<lines.length&&!isHeading(lines[i]);i++)block.push(lines[i])
    }else if(entry.trim().startsWith('|')){
      for(let i=line-2;i>=0&&!isHeading(lines[i]);i--)
        if(/^\s*\|.*\|\s*$/.test(lines[i]))block=[lines[i],entry]
    }
    const fragment=['## '+KIND_LABELS[kind],...block].join('\n')
    const [skipped]=parseDesignText(fragment).candidates
    // A parser-generated numeric placeholder depends on the original index.
    const reliable=skipped&&(skipped.fields.className||/[A-Za-z]/.test(skipped.name))
    const kept=reliable&&parsed.candidates.find(c=>c.kind===kind&&lower(c.className)===lower(skipped.className))
    if(!kept||skipped.kind!==kind||skipped.name!==match[3]){conflicts.set(0,warning);continue}
    conflicts.set(line,warning)
    conflicts.set(kept.line,[conflicts.get(kept.line),warning].filter(Boolean).join(' '))
  }
  return conflicts
}
function parseDocument(doc,batch){
  const content=doc.content.replaceAll('\r\n','\n'),lines=content.split('\n')
  const local=batch.source==='local'
  const parsed=parseDesignText(local?localRuleText(content):content)
  const conflicts=duplicateLines(parsed,lines,batch.duplicateDocs?.includes(doc.id))
  const verified=local?new Map(instantItems([doc]).items.map(i=>[i.id,i])):null
  return {content,lines,parsed,conflicts,cards:plainCards(content),verified}
}
function plainSource(item,card,heading,cards,parsed){
  // A free-form card has no heading as an identity anchor. Require the whole
  // paragraph at the reported line, not just a mention or a unique substring.
  const claimed=item.candidate?.fields
  if(item.kind!==card.kind||item.line!==card.line||item.name!==card.name||item.candidate?.name!==card.name||
     item.excerpt.replaceAll('\r\n','\n').trim()!==card.excerpt.trim()||
     !plain(claimed)||Object.hasOwn(claimed,'name')&&claimed.name!==card.name)
    return {error:'请核对纯文本卡牌的名称、起始行和完整原文段落。'}
  const duplicate=c=>c.kind===card.kind&&(lower(c.name)===lower(card.name)||
    card.fields.className&&lower(c.fields.className)===lower(card.fields.className))
  if(cards.some(c=>c!==card&&duplicate(c))||parsed.candidates.some(c=>c.line!==card.line&&duplicate(c)))
    return {error:'文档中有同名或同类名的卡牌，请先明确来源。'}
  // Only use the full parser to veto contradictory declarations. Its generated
  // class, type, effects and defaults are never evidence for plain text.
  if(heading&&parseDesignText(heading+'\n### PlainEntry').candidates.some(c=>c.kind!=='cards'))
    return {error:'纯文本卡牌与文档的类别标题不一致，请核对原文。'}
  // A checked compact header like "费用：1 类型：技能" is not one
  // key/value line. Check only the remaining lines for contradictions.
  const body=card.excerpt.split('\n').filter((_,i)=>i&&!card.headerLines?.includes(i))
    .join('\n').split(/\n\s*(?:选项|选择|二选一)/,1)[0]
  const {candidates}=parseDesignText('## 卡牌\n### PlainEntry\n'+body)
  const fields=candidates[0]?.fields
  if(candidates.length!==1||fields.name!=='PlainEntry'||kindMismatch('cards',fields)||
     ['className','type','cost','rarity'].some(k=>fields[k]&&(k==='rarity'?ranked(fields[k]):fields[k])!==card.fields[k]))
    return {error:'纯文本卡牌存在冲突的类型或字段，请核对原文。'}
  return {source:{fields:card.fields,plainCard:card}}
}
function sourceOf(doc,item,{content,lines,parsed,conflicts,cards,verified},designOnly){
  const location=sourceRange(doc,item)
  const line=content.slice(0,location.start).split('\n').length
  // A quoted field list still belongs to the preceding entry. A mention in a description
  // never changes its owner, even when the excerpt omitted the entry heading itself.
  const heading=lines.findLastIndex((s,i)=>i<line&&isHeading(s))
  const source=parsed.candidates.find(c=>c.line===line)||
    parsed.candidates.find(c=>c.line===heading+1&&c.evidence.includes('heading'))
  const collision=conflicts.get(0)||conflicts.get(line)||conflicts.get(heading+1)
  if(collision)return {error:collision+' 请修正文档后重新提取。'}
  const local=verified?.get(item.id)
  if(verified&&(!local||local.name!==item.name||local.kind!==item.kind||local.line!==item.line||
      local.excerpt!==item.excerpt||!same(local.candidate?.fields,item.candidate?.fields)||
      !same(local.eventParts,item.eventParts)||!same(local.notes,item.notes)))
    return {error:'识别内容与当前原文不符，请重新识别。'}
  if(designOnly)return {}
  const card=cards.find(c=>c.start<=location.start&&location.start<c.end)
  if(card){
    const own=local&&source?.kind==='cards'&&source.line===line&&source.name===card.name
    if(source&&!own)return {error:'纯文本卡牌与原文条目归属冲突，请先核对来源。'}
    return plainSource(item,card,lines[heading],cards,parsed)
  }
  if(local){
    const fields=local.candidate?.fields
    if(!fields||kindMismatch(item.kind,fields))return {error:'条目字段与原文类型不符，请先核对。'}
    return {source:{fields,draftCard:local.draftCard||!!local.eventParts||!fields.className,eventParts:local.eventParts}}
  }
  if(source&&(source.name!==item.name||source.kind!==item.kind))return {error:'来源条目的名称或类型不一致，请核对原文。'}
  const boundaryCard=cards.find(c=>location.start<c.start&&c.start<location.end)
  if(boundaryCard){
    // Markdown rules may have included the following plain card in their quote.
    // Keep the heading's own evidence, never the neighbouring class or values.
    const own=source?.line===line&&parseDesignText(content.slice(0,boundaryCard.start)).candidates
      .find(c=>c.line===line&&c.kind===item.kind&&c.name===item.name)
    if(!own)return {error:'摘录跨越纯文本卡牌，请核对来源范围。'}
    return {source:own}
  }
  if(source){
    // AI may quote only an excerpt of a real entry. A value outside that range is not its evidence.
    // Repeated templates put a category heading between cards. A complete
    // physical block already has a parsed source; parsing the document prefix
    // again for every such entry makes the time grow quadratically.
    if(source.line===line&&source.evidence.includes('heading')){
      let stop=line
      while(stop<lines.length&&!isHeading(lines[stop]))stop++
      if(item.excerpt.replaceAll('\r\n','\n')===lines.slice(line-1,stop).join('\n').trim())return {source}
    }
    const next=parsed.candidates.find(c=>c.line>line)
    if(source.line===line&&item.excerpt.replaceAll('\r\n','\n')===lines.slice(line-1,next?.line-1||lines.length).join('\n').trim())
      return {source}
    const quoted=source.line===line?content.slice(0,location.end):
      lines.slice(0,source.line).join('\n')+'\n'+content.slice(location.start,location.end)
    const partial=parseDesignText(quoted).candidates
      .find(c=>c.line===source.line&&c.kind===item.kind&&c.name===item.name)
    const fields=Object.fromEntries(Object.entries(source.fields).filter(([k,v])=>partial?.fields[k]===v))
    return {source:{className:partial?.className,fields}}
  }
  // Unclassified prose is not an entry. Require a full heading or leading name
  // declaration, never an alias or a name embedded in another item's description.
  const excerpt=content.slice(location.start,location.end)
  const [first,...body]=excerpt.split('\n')
  const title=/^\s*#{1,6}\s+(.+?)\s*$/.exec(first)?.[1]
  const nameLine=/^\s*(?:名称|名字|标题|name|title)\s*[:：]\s*(.+?)\s*$/i
  const startsEntry=s=>/^\s*#{1,6}\s/.test(s)||nameLine.test(s)
  const owner=title||nameLine.exec(first)?.[1]
  if(owner!==item.name||lines[line-1].trim()!==first.trim()||
     content.slice(location.end).split('\n',1)[0].trim()||body.some(startsEntry))
    return {error:'来源缺少唯一且完整的条目标题或名称，请补充后重新提取。'}
  const prefix='## '+names[item.kind]+'\n### '+owner+'\n'
  const parsedEntry=parseDesignText(prefix+body.join('\n')).candidates
  const fallback=parsedEntry[0]
  if(parsedEntry.length!==1||fallback.kind!==item.kind||fallback.name!==owner||fallback.fields.name!==owner)
    return {error:'名称或类型无法唯一定位，请核对原文。'}
  // An excerpt can omit the conflicting category marker. Consult the rest of this
  // entry only to reject contradictions; never import a field outside the excerpt.
  const boundary=lines.findIndex((s,i)=>i>=line&&startsEntry(s))
  const entryBody=lines.slice(line,boundary<0?lines.length:boundary)
  const full=entryBody.length===body.length?fallback:parseDesignText(prefix+entryBody.join('\n')).candidates[0]
  if(!full||kindMismatch(item.kind,full.fields)||kindMismatch(item.kind,fallback.fields))
    return {error:'候选类型与原文明确字段不一致，请核对条目类型。'}
  return {source:{fields:fallback.fields,className:fallback.fields.className}}
}

function inventory(drafts,project,ledger,buffers,scan){
  const presets=[],code=[]
  const generated=new Set(array(scan.manifest?.files).map(file=>lower(file).replaceAll('\\','/')))
  for(const kind of DESIGN_KINDS){
    const key=collection(kind)
    const active=kind==='character'&&drafts.character
    for(const preset of array(drafts[key])){
      if(active&&active.uid&&preset.uid===active.uid&&preset.className===active.className)continue
      presets.push({kind,uid:preset.uid,preset})
    }
    if(active)presets.push({kind,uid:active.uid,preset:active,active:true})
    for(const entry of array(project[key]))code.push({...entry,kind})
  }
  for(const entry of array(ledger.pending))presets.push({kind:entry.kind,uid:entry.id,preset:entry.preset,pending:entry})
  code.push(...array(scan.items))
  return {presets,code,buffers:array(buffers?.records||buffers),generated}
}

function match(row,source,requested,binding,{presets,code,buffers,generated},model){
  const {kind,name}=row
  const explicit=source?.fields.className
  if(explicit&&!identifier(explicit))return block(row,'文档类名不合法，请修正后重新提取。')
  const className=explicit||binding?.className||source?.className||''
  row.className=className
  const byClass=p=>!!className&&lower(p?.className)===lower(className)
  const title=p=>lower(p?.title||p?.name)===lower(name)
  if(binding?.className&&explicit&&binding.className!==explicit)
    return block(row,'原绑定类名已变化，请先核对目标。')
  const candidates=presets.filter(x=>x.kind===kind&&(title(x.preset)||explicit&&byClass(x.preset)))
  const formalModel=model&&binding?.uid&&candidates.some(x=>x.uid===binding.uid&&!x.pending)
  if(source.plainCard||source.draftCard&&!formalModel){
    row.pendingOnly=true
    if(candidates.some(x=>!x.pending))return block(row,'缺少明确绑定，不能覆盖已有正式预设，请在内容页核对。')
  }
  const tentative=candidates.filter(x=>!x.pending&&x.uid&&title(x.preset)&&(!explicit||byClass(x.preset)))
  if(!binding&&candidates.length){
    if(candidates.some(x=>!x.uid))return block(row,'旧预设缺少 UID，请先在内容页核对保存。')
    if(!tentative.length)return block(row,'条目名称、类名或归属不一致，请先在内容页核对。')
    if(tentative.every(x=>x.active))return block(row,'当前角色正在使用，请先切换角色再复核，避免覆盖激活状态。')
    row.targets=tentative.map(({uid,preset})=>({uid,name:preset.title,className:preset.className}))
    if(!requested)return block(row,'首次关联，请明确选择要比较的内容页预设。')
    if(!tentative.some(x=>x.uid===requested))return block(row,'所选目标无效，请重新选择。')
  }else if(requested&&requested!==binding?.uid)return block(row,'目标已变化，请重新选择。')
  const uid=binding?.uid||requested
  if(binding&&!uid)return block(row,'旧绑定缺少 UID，请先在内容页核对保存。')
  if(uid){
    const found=presets.filter(x=>x.uid===uid)
    if(!found.length)return block(row,'原目标已删除，不会自动重建。')
    const target=found[0]
    if(target.active)return block(row,'当前角色正在使用，请先切换角色再复核，避免覆盖激活状态。')
    // A pending plain-text card may not yet have a class. Its existing private
    // binding and original document must still identify precisely this record.
    const entry=target.pending
    if(row.pendingOnly&&(!binding||!entry||entry.designId!==row.designId||entry.name!==name||
       entry.item?.docId!==row.item.docId||entry.item.name!==name||entry.item.kind!==kind||entry.preset?.uid!==uid))
      return block(row,'待补全'+names[kind]+'与原绑定不一致，请先核对来源。')
    const classless=row.pendingOnly&&!binding.className&&!entry.preset.className&&!entry.values.className
    const filledInProgress=row.pendingOnly&&!binding.className&&identifier(entry.values.className)&&
      entry.values.className===entry.preset.className&&(!explicit||explicit===entry.values.className)
    if(found.length!==1||target.kind!==kind||!target.preset||!classless&&!identifier(target.preset.className)||
      binding&&(!classless&&!filledInProgress&&target.preset.className!==binding.className||!title(target.preset)))
      return block(row,'目标已改名或归属不明确，请先核对内容页。')
    row.targetUid=uid
    row.className=target.preset.className||className
    row.previous=target.preset
    if(target.pending){
      row.pending=target.pending.values
      row.pendingId=uid
    }
  }
  const occupied=x=>!!row.className&&lower(x?.className)===lower(row.className)
  if(presets.some(x=>x.uid!==uid&&occupied(x.preset)))return block(row,'类名已被其他预设占用。')
  if(buffers.some(x=>uid&&x.value?.uid===uid||occupied(x.value||x)))return block(row,'内容页尚有未保存编辑，请先处理后重新对比。')
  if(code.some(x=>occupied(x)&&(!uid||row.pending||!generated.has(lower(x.file).replaceAll('\\','/')))))
    return block(row,'类名已被代码占用。手写代码请从内容页显式导入。')
  return row
}

function compare(item,values,current,base,existing,disk,observations){
  return pendingFields(item).map(({key,label,type})=>{
    const saved=observations[key]
    const incoming=values[key]??null,prior=saved?.value??base?.[key]??null,now=current[key]??null
    const provided=present(incoming)
    const numeric=type==='number'||type==='cost'
    const code=numeric&&Number.isSafeInteger(disk?.values?.[key])?disk.values[key]:undefined
    const uncertain=!!disk&&numeric&&code===undefined
    // A user clearing a previously populated form field is an edit. A missing
    // field in a new extraction is never an instruction to clear the form.
    const changedDoc=provided&&(!saved||!same(saved.doc,incoming))
    const comparison=resolveField({base:present(prior)?prior:undefined,doc:changedDoc?incoming:undefined,
      form:present(now)||present(prior)?now:undefined,code:saved&&same(saved.code,code)?undefined:code,unique:!uncertain,auto:false})
    let choice='old'
    const changedCode=code!==undefined&&!same(code,saved?saved.code:prior)
    if(provided&&(comparison.action==='conflict'||changedCode&&!same(code,now)&&
      (!changedDoc||!same(incoming,code))))choice=null
    else if(changedDoc&&!same(incoming,now)&&!same(incoming,prior)){
      choice=existing&&uncertain?null:'new'
    }
    return {key,label,base:prior,current:now,incoming,provided,defaultChoice:choice,conflict:choice===null,
      ...(code!==undefined?{code}:uncertain?{uncertain}:null)}
  })
}

const classKey=name=>lower(name).replace(/_/g,'')
function reserveNames({presets,code,buffers},ledger,batch){
  const keys=new Set()
  for(const entry of [...presets.map(x=>x.preset),...code,...buffers.map(x=>x.value||x),
    ...array(ledger.bindings),...batch.items]){
    for(const name of [entry?.className,entry?.file?.match?.(/(?:^|[\\/])(\w+)\.cs$/i)?.[1],
      entry?.cardPool,entry?.relicPool,entry?.potionPool])if(name)keys.add(classKey(name))
  }
  return keys
}
function proposeClass(item,reserved){
  const base=englishClassName(item.kind,item.name,item.englishName)
  if(!identifier(base))return ''
  let candidate=base
  for(let i=2;reserved.has(classKey(candidate));i++)candidate=base+i
  reserved.add(classKey(candidate))
  return candidate
}
function relationRevision(context,doc){
  return ruleRevision({content:JSON.stringify([context.root,context.modId,doc.content])})
}
function annotate(row,doc,items,context,prior){
  const {item,kind}=row
  const lines=doc.content.replaceAll('\r\n','\n').split('\n')
  const relations=deriveRelations(doc,item,items)
  const merged=context.merged.get(item)
  if(merged){
    row.mergedIds=[merged.piece.id]
    Object.assign(relations,{starter:true,starterCount:merged.count,starterLine:merged.piece.line})
    row.related=[{line:merged.piece.line,text:lines[merged.piece.line-1]}]
  }
  const {starter,starterCount,energyCap,upgradeTo,upgradeFrom,notes}=relations
  const labels=[...notes]
  if(starterCount)labels.push('初始卡组 × '+starterCount+' · 角色归属待确认')
  if(starter&&kind==='relics')labels.push('初始遗物')
  if(upgradeFrom)labels.push('升级自「'+upgradeFrom.name+'」 · 第 '+upgradeFrom.line+' 行')
  if(upgradeTo)labels.push('升级为「'+upgradeTo.name+'」 · 第 '+upgradeTo.line+' 行')
  if(upgradeFrom||upgradeTo){
    const route=upgradeContext(doc,relations,item,items)
    const peer=upgradeFrom||upgradeTo
    const revision=relationRevision(context,doc)
    const key=JSON.stringify([doc.id,revision,...[item,peer].sort((a,b)=>a.line-b.line).map(x=>[x.line,x.name])])
    const accepted=context.workspace.items?.some(x=>x.kind==='relics'&&x.docId===item.docId&&
      x.recognitionRelations?.upgradeEvent?.basis==='convention'&&x.recognitionRelations.upgradeEvent.key===key)
    if(route?.basis==='explicit'){
      relations.upgradeEvent=route
      labels.push('第二幕先古事件 · 第 '+route.line+' 行')
      row.related=[{line:route.line,text:lines[route.line-1]}]
    }else if(route&&accepted){
      relations.upgradeEvent={act:2,source:'ancient',basis:'convention',key}
      labels.push('第二幕先古事件 · 已确认的本组约定')
    }else{
      if(route){
        row.upgradeKey=key
        relations.upgradeCandidate=true
      }
      labels.push(prior?.recognitionRelations?.upgradeEvent?'来源已变化，原升级途径需重新核对':'升级途径需核对')
    }
  }
  if(energyCap!=null)labels.push('能量上限 '+energyCap+' · 设计值')
  if(kind==='cards'){
    const origin=cardOrigin(lines,item,items.filter(x=>x.docId===item.docId))
    const group=item.modelEvidence.fields.find(f=>f.key==='rarity'&&f.line<item.line)
    if(origin){
      relations.originLine=origin.line
      row.related=[{line:origin.line,text:lines[origin.line-1]}]
      if(origin.excluded){
        relations.poolExcluded=true
        labels.push('第 '+origin.line+' 行明确不入池，仅保留设计。')
      }else{
        row.poolKey=JSON.stringify([doc.id,relationRevision(context,doc),item.name,item.line,origin.line])
        if(prior?.recognitionRelations?.poolConfirmation===row.poolKey){
          relations.poolConfirmation=row.poolKey
          labels.push('第 '+origin.line+' 行 · 本稿已确认可入池，保留原绑定。')
        }else labels.push('第 '+origin.line+' 行可能涉及生成、变化或事件奖励，需核对卡池归属。')
      }
      const rank=item.modelEvidence.fields.find(f=>f.key==='rarity'&&f.line>=item.line)
      if(rank)labels.push('明示稀有度 · '+rank.value+' · 第 '+rank.line+' 行')
    }else if(group)labels.push('分组 · '+lines[group.line-1].trim()+' · 第 '+group.line+' 行')
  }
  if(labels.length)row.inferences=labels
  if(Object.keys(relations).length>1)row.relations=relations
  if(kind==='mechanism'||kind==='powers'){
    const end=item.modelEvidence.end
    const refs=relatedRuleLines(item.name,lines,item.line,end)
    // A definition such as “蓄能X” may be cited without its quantity variable.
    // Only use a unique, separate, same-document definition as reading context.
    if(/状态$/.test(item.name)){
      for(const peer of items){
        if(peer.docId!==item.docId||peer.kind!=='mechanism'||!/^.{2,}X$/.test(peer.name)||
          peer.line<=end&&peer.modelEvidence?.end>=item.line||!peer.excerpt||
          !item.excerpt.includes(peer.name.slice(0,-1))||!lines[peer.line-1]?.includes(peer.name)||
          items.some(x=>x!==peer&&x.docId===peer.docId&&x.name===peer.name))continue
        if(lines.slice(peer.line-1,peer.modelEvidence?.end).join('\n')===peer.excerpt)
          refs.push({line:peer.line,text:peer.excerpt})
      }
    }
    if(refs.length)row.related=[...new Map(refs.map(ref=>[ref.line,ref])).values()].sort((a,b)=>a.line-b.line)
  }
  const {omittedBehaviors,omittedFields}=item.modelEvidence
  const checks=[...array(omittedBehaviors),...array(item.modelEvidence.omittedInsights)]
  const labelsByKey=DESIGN_KINDS.includes(kind)?pendingFields(item):[]
  if(omittedFields?.length)checks.push('以下字段未通过原文核对，已留空 · '+omittedFields.map(key=>
    labelsByKey.find(f=>f.key===key)?.label||key).join('、'))
  if(checks.length)row.checks=checks
}

function single(item,context){
  const {workspace,batch,ledger,targets,cache,inventory}=context
  const {id,name,kind,docId}=item
  const row={id,name,kind,item,designId:stableId(item),targetUid:null,targets:[],className:'',status:'new',reason:'',
    destination:designPages[kind]||names[kind]||'提取复核',fields:[]}
  const origin=batch.origins?.[id]
  const done=array(ledger.processed).find(p=>p.batchId===(origin?.batchId||batch.id)&&(p.id===item.id||p.mergedIds?.includes(item.id)))
  const doc=workspace.docs.find(d=>d.id===docId)
  const model=batch.source==='model'
  if(!done&&batch.source==='bridge'&&item.bridgeImported)
    return {...row,status:'finished',reason:'另一端已确认此条目。',designId:item.id}
  if(done){
    const designId=done.designId||row.designId
    const pending=array(ledger.pending).find(p=>p.designId===designId)
    const target=array(ledger.bindings).find(b=>b.designId===designId)
    if(model&&!batch.historyOnly&&item.modelEvidence?.version===2&&sourceStatus(workspace,item)==='已核对'&&
       !modelSource(doc,item,cache,batch.items).error){
      annotate(row,doc,batch.items,context,array(workspace.items).find(i=>i.id===designId))
      if(item.insights?.length)row.insights=item.insights
    }
    return {...row,status:'finished',reason:pending?'已导入，仍待补全。':'本批已处理。',designId,
      targetUid:target?.uid||null,pendingId:pending?.id||null}
  }
  if(!Object.hasOwn(names,kind))return block(row,'未知内容类型，请核对原文。')
  if(!doc||doc.referenceOnly||!batch.docIds?.includes(docId)||sourceStatus(workspace,item)!=='已核对')
    return block(row,'来源已失效或不在所选文档中，请重新提取。')
  const previous=array(workspace.items).filter(x=>keyOf(x)===keyOf(item))
  const bindings=array(ledger.bindings)
  const links=bindings.filter(b=>b.kind===kind&&b.docId===docId&&b.name===name)
  if(previous.length>1||links.length>1)return block(row,'同名设计归属不明确。')
  const binding=links[0]
  row.designId=binding?.designId||previous[0]?.id||row.designId
  if(previous.length&&previous[0].id!==row.designId||
     array(workspace.items).some(x=>x.id===row.designId&&x!==previous[0])||
     bindings.some(b=>b!==binding&&b.designId===row.designId))return block(row,'设计编号归属不明确。')
  const seq=origin?.seq??batch.seq
  if(binding?.seq>seq||array(ledger.processed).some(p=>p.action==='evidence'&&p.designId===row.designId&&p.seq>seq))
    return block(row,'已有更新的复核结果，请重新提取。')
  if(model&&!binding&&(bindings.some(b=>b.kind===kind&&lower(b.name)===lower(name))||
     array(workspace.items).some(i=>i.kind===kind&&lower(i.name)===lower(name)&&i.docId!==docId)))
    return block(row,'已有其他同名设计，请先核对来源，未重复创建。')
  const prior=previous[0]
  if(prior?.generated&&!item.generated||prior?.status==='人工实现'&&item.status!=='人工实现')
    return block(row,'原记录为仅设计条目，本次缺少生成牌或人工实现标记，请先核对来源。')
  const designOnly=!DESIGN_KINDS.includes(kind)||item.generated||item.status==='人工实现'
  if(!model&&!cache.has(doc.id))cache.set(doc.id,parseDocument(doc,batch))
  const {source,error}=model?modelSource(doc,item,cache,batch.items):sourceOf(doc,item,cache.get(doc.id),designOnly)
  if(error)return block(row,error)
  const enhanced=model&&item.modelEvidence.version===2
  if(enhanced){
    annotate(row,doc,batch.items,context,prior)
    if(item.insights?.length)row.insights=item.insights
  }else if(batch.source==='local'&&source?.plainCard?.inherited){
    const lines=cache.get(doc.id).lines
    const origin=cardOrigin(lines,{...item,end:item.line+item.excerpt.split(/\r?\n/).length-1})
    if(origin){
      row.relations={originLine:origin.line}
      row.related=[{line:origin.line,text:lines[origin.line-1]}]
      row.inferences=['第 '+origin.line+' 行可能涉及生成、变化或事件奖励，需核对卡池归属。']
    }
  }
  if(enhanced&&(prior||binding)&&row.checks?.length)return block(row,'部分原文无法核实，未覆盖已有条目。')
  if(enhanced&&item.insights?.length&&prior?.insights?.length){
    const physical=cache.get(doc.id).lines
    const stillApplies=previous=>previous.lines.every(n=>prior.insightSources?.some(s=>s.line===n&&physical[n-1]===s.text))
    const lost=prior.insights.filter(x=>['deferred','question'].includes(x.kind)&&stillApplies(x)&&
      !item.insights.some(i=>i.kind===x.kind&&i.target===x.target&&i.text===x.text))
    if(lost.length){
      row.checks=lost.map(x=>'原设计 · '+x.text)
      return block(row,'新结果缺少仍有原文依据的暂缓或待决定事项，保留原设计。请在机制复核中核对。')
    }
  }
  const behaviorChange=prior&&model&&Array.isArray(item.behaviors)&&
    (!same(item.behaviors,prior.behaviors)||!same(item.behaviorSegments,prior.behaviorSegments)||
      item.excerpt!==prior.excerpt||item.line!==prior.line)
    ?{before:array(prior.behaviors).length,after:item.behaviors.length}:null
  const evidenceChanged=behaviorChange||enhanced&&prior&&(
    item.insights?.length&&(!same(item.insights,prior.insights)||item.line!==prior.line||
      item.excerpt!==prior.excerpt||prior.insightSources?.some(s=>cache.get(doc.id).lines[s.line-1]!==s.text))||
    !same(confirmedRelations(row,false),prior.recognitionRelations))
  if(row.poolKey&&enhanced&&!designOnly&&!binding?.uid&&!binding?.className&&
     (!prior||prior.recognitionRelations?.originLine)&&
     !inventory.presets.some(p=>p.kind==='cards'&&lower(p.preset?.title)===lower(name))){
    // An explicit author decision may create a pending form only. It never
    // supplies a missing rarity, adds a pool or binds the active character.
    row.poolCandidate=true
  }
  const reusePool=!!binding?.uid&&row.poolKey&&row.relations.poolConfirmation===row.poolKey
  if((row.poolCandidate||reusePool)&&!item.modelEvidence.fields.some(f=>f.key==='rarity'&&f.line>=item.line))
    delete source.modelValues.rarity
  if(designOnly||row.relations?.originLine&&!row.poolCandidate&&!reusePool){
    if(binding?.uid)return block(row,'此设计已关联内容页预设，无法改为仅设计条目，请先核对归属。')
    if(!designPages[kind])row.destination='设计文档 · '+(row.relations?.originLine?'来源待核对':item.generated?'生成牌':'人工实现')
    if(evidenceChanged&&binding&&item.subtype===prior.subtype&&item.status===prior.status)
      return {...row,status:'evidence',behaviorChange,reason:evidenceReason}
    return {...row,status:'design',reason:'仅保存设计及来源，不创建正式预设。'}
  }
  if(item.candidate&&(item.candidate.kind!==kind||item.candidate.name&&item.candidate.name!==name))
    return block(row,'候选名称或类型与原文不一致。')
  const requested=Object.hasOwn(targets,id)?targets[id]:null
  // A previous design-only review has no preset identity or field baseline.
  // Reuse its design ID, but compare a newly approved card as a fresh form.
  const matchResult=match(row,source,requested,row.poolCandidate?null:binding,inventory,model)
  if(matchResult.status==='blocked')return matchResult
  if(bindings.some(b=>b!==binding&&(row.targetUid&&b.uid===row.targetUid||row.className&&lower(b.className)===lower(row.className))))
    return block(row,'原目标已关联其他设计，无法确认是否改名，请先核对来源。')
  const current=row.pending||currentValues(kind,row.previous)
  const {values:incoming,issue}=model?{values:source.modelValues}:sourceValues(item,source)
  if(enhanced){
    // This flag is computed after modelSource has revalidated the evidence.
    // Neither the model nor a submitted decision can authorize promotion.
    row.directPreset=true
    if(!row.targetUid&&(!binding||row.poolCandidate)&&!row.className){
      const suggested=proposeClass(item,context.reserved)
      if(suggested){
        incoming.className=row.className=suggested
        row.inferences=[...(row.inferences||[]),suggested.startsWith('Custom')?
          '英文占位名 · 可在内容页修改':'英文类名建议 · 可在内容页修改']
      }
    }
    if(row.relations?.energyCap!=null&&/^能量上限\s*[:：]?\s*\d+\s*点?[。.]*$/.test(incoming.description?.trim()||''))delete incoming.description
    if(row.relations?.starterCount){
      incoming.starterCount=row.relations.starterCount
      source.checks=source.checks.filter(k=>k!=='starterCount')
    }
  }
  if(kind==='events'&&source.eventParts){
    // A numbered floor or letter is not evidence for the option's target.
    // Preserve the graph as a draft until the author supplies each edge.
    incoming.stages=source.eventParts.map(({name,description,choices},index)=>({
      id:index?'STEP_'+(index+1):'INITIAL',title:name,description:index?description:'',terminal:false,
      options:choices.map(({text,detail},i)=>({id:'OPTION_'+(i+1),title:text,description:detail,target:''}))
    }))
  }
  if(batch.source==='local'&&kind==='cards'&&source.fields.rarity==='初始')incoming.rarity='Basic'
  if(row.pendingOnly&&!model){
    // Only this local parser can promote literal text and unambiguous numbers
    // to pending fields. Never trust a saved batch's annotations as input.
    if(batch.source==='local'&&source.plainCard){
      const {fields,inherited}=source.plainCard
      const inferences=[]
      if(!incoming.type&&(fields.type==='打击'||fields.type==='防御')){
        incoming.type=fields.type==='打击'?'Attack':'Skill'
        inferences.push(fields.type+' → '+(incoming.type==='Attack'?'攻击':'技能'))
      }
      if(inherited&&incoming.rarity&&inherited.rarity===fields.rarity)
        inferences.push('分组：'+inherited.label+(inherited.label===fields.rarity?'':' → '+fields.rarity))
      if(inferences.length)row.inferences=inferences
      const audit={}
      const {effect,numeric,keywords,fpCost}=localCardFacts(source.plainCard,audit)
      audit.fpCost=fpCost
      const keys=keywords?.map(k=>KEYWORD_ALIASES[k.toLowerCase()])
      if(keys?.length&&keys.every(Boolean))incoming.keywords=[...new Set(keys)]
      if(effect&&effect.length<=65536)incoming.description=effect
      Object.assign(incoming,numeric)
      let checks=effectChecks(effect,incoming)
      if(audit.priceConflict&&numeric){
        for(const k of ['upgradeDamage','upgradeDraw','upgradeBlock','upgradeEnergy']){
          if(numeric[k]===undefined)continue
          delete incoming[k]
          checks.push('升级前值与费用或 FP 相同，暂不填写升级值。')
        }
      }
      if(!numeric||!['damage','draw','block','energy'].some(k=>numeric[k]!=null)||upgradeOnly(source.plainCard)){
        const extra=reviewEffects(source.plainCard,audit,incoming)
        if(upgradeOnly(source.plainCard))delete row.inferences
        if(extra.evidence?.length)row.evidence=extra.evidence
        if(!extra.checks)checks=[]
        else if(!checks.length||!extra.evidence)checks=extra.checks
      }
      if(checks.length)row.checks=checks
    }
    // The declared class can veto a collision above, but must not reach the
    // preset, design index or binding unless both sources agreed on this field.
    if(item.candidate.fields.className!==source.fields.className)delete incoming.className
    if(item.className&&item.className!==incoming.className)return block(row,'纯文本卡牌类名未经原文和候选共同核实。')
    row.className=binding?.className||row.pending?.className||incoming.className||''
    if(!source.draftCard&&!Object.keys(incoming).length)return block(row,'纯文本卡牌没有能与原文核对的字段，请重新提取。')
  }
  const disk=row.targetUid&&!row.pending&&context.codeByUid.get(row.targetUid)
  if(disk)row.codeSource={file:disk.file,reason:disk.reason,digest:disk.digest}
  const observations=Object.create(null)
  if(binding&&binding.uid===row.targetUid&&!row.pending){
    for(const [key,r] of Object.entries(binding.observations||{}))if(r.file===disk?.file)observations[key]=r
    for(const r of Object.values(ledger.fieldSync?.bases||{})){
      if(r.uid===row.targetUid&&r.seq===binding.seq&&r.className===binding.className&&
        r.designId===binding.designId&&r.file===disk?.file)observations[r.key]=r
    }
    for(const {key} of pendingFields(item)){
      const r=context.written?.get(JSON.stringify([row.targetUid,key]))
      if(r&&r.seq===binding.seq&&r.className===binding.className&&r.designId===binding.designId&&
        r.file===disk?.file&&r.anchor===observations[key]?.anchor)observations[key]=r
    }
  }
  row.fields=compare(item,incoming,current,row.poolCandidate?null:binding?.base,!!row.targetUid,disk,observations)
  if(evidenceChanged&&binding&&row.targetUid&&row.fields.every(f=>!f.conflict&&(!f.provided||same(f.current,f.incoming)))&&
    !(row.directPreset&&row.pending&&resolveRow(row).action==='create')){
    return {...row,status:'evidence',behaviorChange,reason:evidenceReason}
  }
  if(model&&source.checks.length){
    const label=[...new Set(source.checks.map(key=>({effect:'复杂效果',target:'目标范围',starterCount:'起始牌数量',act:'事件幕次',field:'未核实字段',behavior:'未核实行为',insight:'未核实结论'})[key]||'自定义关键词'))].join('、')
    row.checks=[...(row.checks||[]),label+'保留在原文中，请在机制复核中核对。保存预设不会实现这些效果。']
    if(row.targetUid&&!(row.directPreset&&row.pending))return block(row,label+'无法完整映射，未合并至已有条目。请在内容页核对。')
  }
  if(model&&source.timingReview&&present(current.timing))
    return block(row,'原文触发时机无法用单选表示，请在内容页核对补全，未改动已有时机。')
  if(issue)return block(row,issue)
  if(row.poolCandidate&&row.pendingOnly&&!row.targetUid)
    return {...row,status:'design',destination:'设计文档 · 来源待核对',reason:'未确认卡池归属，仅保存设计及来源。'}
  const result=resolveRow(row)
  if(result.conflicts.length)return {...row,status:'conflict',reason:'请先决定：'+result.conflicts.join('、')}
  if(result.action==='skip')return {...row,status:result.missing.length&&!row.pending?'blocked':'same',reason:result.reason}
  if(result.action==='pending')return {...row,status:'pending',reason:result.reason}
  return {...row,status:result.action==='create'?'new':'change'}
}

export function reviewRows({workspace,batch,drafts={},root,project={},ledger={},buffers=[],scan={},targets={},sources=[],codeByUid=new Map(),written}){
  const context={workspace,batch,root,modId:project.modId,ledger,targets,codeByUid,written,cache:new Map(),inventory:inventory(drafts,project,ledger,buffers,scan)}
  context.reserved=reserveNames(context.inventory,ledger,batch)
  context.merged=new Map()
  const absorbed=new Set()
  if(batch.source==='model'&&!batch.historyOnly)for(const item of batch.items){
    if(item.kind!=='cards'||item.modelEvidence?.version!==2)continue
    const doc=workspace.docs.find(d=>d.id===item.docId)
    if(!doc||doc.referenceOnly||!batch.docIds?.includes(doc.id)||sourceStatus(workspace,item)!=='已核对')continue
    const match=starterDefinition(doc,item,batch.items)
    if(!match||sourceStatus(workspace,match.piece)!=='已核对'||
       array(ledger.processed).some(p=>p.id===match.piece.id&&p.batchId===(batch.origins?.[match.piece.id]?.batchId||batch.id))||
       [item,match.piece].some(i=>modelSource(doc,i,context.cache,batch.items).error))continue
    context.merged.set(item,match)
    absorbed.add(match.piece)
  }
  const rows=batch.items.filter(item=>!absorbed.has(item)).map(item=>single(item,context))
  if(batch.historyOnly)return rows.map(row=>row.status==='finished'?row:block(row,'此记录仅供历史复核，请按当前文档重新识别。'))
  const groups=new Map(),owners=new Map()
  for(const row of rows){
    const group=new Set([row])
    for(const key of ['id:'+row.id,'design:'+row.designId,row.targetUid&&'uid:'+row.targetUid,row.className&&'class:'+lower(row.className),
      batch.source==='model'&&'name:'+row.kind+':'+lower(row.name)].filter(Boolean)){
      const found=owners.get(key)
      if(found)for(const other of groups.get(found))group.add(other)
      owners.set(key,row)
    }
    for(const other of group)groups.set(other,group)
  }
  for(const set of new Set(groups.values())){
    if(set.size<2)continue
    const group=[...set].reverse()
    const choices=group.map(({item})=>({id:item.id,label:(workspace.docs.find(d=>d.id===item.docId)?.title||item.docId)+' 第 '+item.line+' 行 · '+item.name}))
    const preferred=group.filter(r=>sources.includes(r.id))
    const chosen=preferred.length===1&&!group.some(r=>r.status==='finished')?preferred[0]:null
    for(const row of group)if(row.status!=='finished'){
      row.sources=choices
      row.sourceId=chosen?.id||null
      if(chosen===row)continue
      row.status='blocked'
      row.reason=chosen?'已选用另一份来源。':'多个来源指向同一目标，请先选择一份来源。'
    }
  }
  return rows
}

const evidenceReason='仅更新设计依据，保留预设和手填内容。'
function confirmedRelations(row,ancient){
  if(!row.relations?.upgradeCandidate)return row.relations
  const {upgradeCandidate,...relations}=row.relations
  if(ancient)relations.upgradeEvent={act:2,source:'ancient',basis:'convention',key:row.upgradeKey}
  return relations
}
function validDecision(row,d){
  return plain(d)&&Object.keys(d).every(k=>['id','targetUid','mode','choices','ancient','poolConfirmed'].includes(k))&&
    (!Object.hasOwn(d,'poolConfirmed')||d.poolConfirmed===true&&row.poolCandidate===true&&row.pendingOnly&&!row.targetUid)&&
    (!Object.hasOwn(d,'ancient')||d.ancient===true&&row.relations?.upgradeCandidate===true&&!!row.upgradeKey)&&
    (d.id===undefined||d.id===row.id)&&(d.targetUid===undefined||d.targetUid===row.targetUid)&&
    (d.mode===undefined||['auto','old','new'].includes(d.mode))&&
    (d.choices===undefined||plain(d.choices)&&Object.entries(d.choices).every(([k,v])=>
      row.fields.some(f=>f.key===k&&f.provided&&(['old','new'].includes(v)||v==='code'&&Number.isSafeInteger(f.code)))))
}
export function resolveRow(row,decision={}){
  const result=resolveFields(row,decision)
  if(result.action==='skip'||!row.relations)return result
  if(decision.poolConfirmed)return {...result,relations:{...row.relations,poolConfirmation:row.poolKey}}
  return {...result,relations:confirmedRelations(row,decision.ancient)}
}
function resolveFields(row,decision){
  const empty={action:'skip',values:{},missing:[],conflicts:[],preset:null,reason:row.reason}
  if(!validDecision(row,decision))return {...empty,reason:'选择无效，请重新对比。'}
  if(['blocked','finished'].includes(row.status))return empty
  if(row.status==='design'&&!decision.poolConfirmed)return {...empty,action:'design'}
  if(row.status==='evidence')return {...empty,action:'evidence',
    values:Object.fromEntries(row.fields.map(f=>[f.key,f.current]))}
  if(!row.targetUid&&(decision.mode==='old'||Object.values(decision.choices||{}).includes('old')))
    return {...empty,reason:'尚无可保留的目标。'}
  const values={},conflicts=[]
  const explicit=decision.mode==='old'||decision.mode==='new'
  let changed=false,keep=false
  for(const f of row.fields){
    const choice=f.provided?(decision.choices?.[f.key]??(explicit?decision.mode:f.defaultChoice)):'old'
    if(!choice)conflicts.push(f.label)
    const value=choice==='code'?f.code:choice==='new'?f.incoming:f.current
    if(!same(value,f.current))changed=true
    else if(f.provided&&(f.conflict||!same(f.incoming,f.current)||f.code!==undefined&&!same(f.code,f.current))&&
      (explicit||decision.choices?.[f.key]))keep=true
    values[f.key]=value??''
  }
  if(!row.pendingOnly&&!row.targetUid&&!values.className)values.className=row.className
  if(values.cost==='X'&&!row.fields.find(f=>f.key==='costUpgrade')?.provided)values.costUpgrade=''
  const result=materialize(row,values,row.pending?null:row.previous)
  if(row.targetUid)result.preset.uid=row.targetUid
  const base={...result,conflicts,reason:''}
  if(conflicts.length)return {...base,action:'skip',reason:'仍有未解决的冲突。'}
  if(row.directPreset&&row.pendingOnly&&(!row.targetUid||row.pending)&&!result.missing.length){
    const issue=capabilities(row.kind,result.preset).issue
    if(issue)return {...base,action:'pending',missing:[issue],reason:issue}
    return {...base,action:'create',reason:'确认导入后直接保存预设，不写入代码。'}
  }
  if(row.targetUid&&!changed&&decision.ancient)return {...base,action:'evidence',reason:evidenceReason}
  if(row.targetUid&&!changed)return {...base,action:keep?'keep':'skip',reason:keep?'保留内容页现值。':'没有需自动更新的字段。'}
  if(row.targetUid&&!row.pending&&result.missing.length)
    return {...base,action:'skip',reason:'合并后不符合编辑器要求：'+result.missing.join('、')}
  if(row.pendingOnly&&!result.missing.length)
    return {...base,action:'pending',reason:row.kind==='cards'?'纯文本卡牌请到卡牌页核对效果及额外消耗后保存。':'请到'+row.destination+'页核对后保存。'}
  if(row.pending||result.missing.length)return {...base,action:'pending',reason:result.missing.length?
    '待补全：'+result.missing.join('、'):'信息已齐，请到'+row.destination+'页补全并保存。'}
  return {...base,action:row.targetUid?'update':'create'}
}
