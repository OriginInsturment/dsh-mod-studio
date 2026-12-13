import {DESIGN_KINDS,KIND_LABELS,parseDesignText} from '../../../../design.js'
import {modelSource} from '../ai-document.mjs'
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

function compare(item,values,current,base,existing){
  return pendingFields(item).map(({key,label})=>{
    const incoming=values[key]??null,prior=base?.[key]??null,now=current[key]??null
    const provided=present(incoming)
    let choice='old'
    if(provided&&!same(incoming,now)){
      if(!existing||!present(now)&&!present(prior))choice='new'
      else if(same(incoming,prior))choice='old'
      else if(same(now,prior))choice='new'
      else choice=null
    }
    return {key,label,base:prior,current:now,incoming,provided,defaultChoice:choice,conflict:choice===null}
  })
}

function single(item,context){
  const {workspace,batch,ledger,targets,cache,inventory}=context
  const {id,name,kind,docId}=item
  const row={id,name,kind,item,designId:stableId(item),targetUid:null,targets:[],className:'',status:'new',reason:'',
    destination:designPages[kind]||names[kind]||'提取复核',fields:[]}
  const origin=batch.origins?.[id]
  const done=array(ledger.processed).find(p=>p.batchId===(origin?.batchId||batch.id)&&p.id===item.id)
  if(done){
    const designId=done.designId||row.designId
    const pending=array(ledger.pending).find(p=>p.designId===designId)
    const target=array(ledger.bindings).find(b=>b.designId===designId)
    return {...row,status:'finished',reason:pending?'已导入，仍待补全。':'本批已处理。',designId,
      targetUid:target?.uid||null,pendingId:pending?.id||null}
  }
  if(!Object.hasOwn(names,kind))return block(row,'未知内容类型，请核对原文。')
  const doc=workspace.docs.find(d=>d.id===docId)
  const model=batch.source==='model'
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
  if(binding?.seq>(origin?.seq??batch.seq))return block(row,'已有更新的复核结果，请重新提取。')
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
  if(designOnly){
    if(binding?.uid)return block(row,'此设计已关联内容页预设，无法改为仅设计条目，请先核对归属。')
    if(!designPages[kind])row.destination='设计文档 · '+(item.generated?'生成牌':'人工实现')
    return {...row,status:'design',reason:'仅保存设计及来源，不创建正式预设。'}
  }
  if(item.candidate&&(item.candidate.kind!==kind||item.candidate.name&&item.candidate.name!==name))
    return block(row,'候选名称或类型与原文不一致。')
  const requested=Object.hasOwn(targets,id)?targets[id]:null
  const matchResult=match(row,source,requested,binding,inventory,model)
  if(matchResult.status==='blocked')return matchResult
  if(bindings.some(b=>b!==binding&&(row.targetUid&&b.uid===row.targetUid||row.className&&lower(b.className)===lower(row.className))))
    return block(row,'原目标已关联其他设计，无法确认是否改名，请先核对来源。')
  const current=row.pending||currentValues(kind,row.previous)
  const {values:incoming,issue}=model?{values:source.modelValues}:sourceValues(item,source)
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
  row.fields=compare(item,incoming,current,binding?.base,!!row.targetUid)
  if(model&&source.checks.length){
    const label=[...new Set(source.checks.map(key=>({effect:'复杂效果',target:'目标范围',starterCount:'起始牌数量',act:'事件幕次'})[key]||'自定义关键词'))].join('、')
    row.checks=[label+'保留在原文中，请在内容页手动核对并补全。']
    if(row.targetUid)return block(row,label+'无法完整映射，未合并至已有条目。请在内容页核对。')
  }
  if(model&&source.timingReview&&present(current.timing))
    return block(row,'原文触发时机无法用单选表示，请在内容页核对补全，未改动已有时机。')
  if(issue)return block(row,issue)
  const result=resolveRow(row)
  if(result.conflicts.length)return {...row,status:'conflict',reason:'请先决定：'+result.conflicts.join('、')}
  if(result.action==='skip')return {...row,status:result.missing.length&&!row.pending?'blocked':'same',reason:result.reason}
  if(result.action==='pending')return {...row,status:'pending',reason:result.reason}
  return {...row,status:row.targetUid?'change':'new'}
}

export function reviewRows({workspace,batch,drafts={},project={},ledger={},buffers=[],scan={},targets={},sources=[]}){
  const context={workspace,batch,ledger,targets,cache:new Map(),inventory:inventory(drafts,project,ledger,buffers,scan)}
  const rows=batch.items.map(item=>single(item,context))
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

function validDecision(row,d){
  return plain(d)&&Object.keys(d).every(k=>['id','targetUid','mode','choices'].includes(k))&&
    (d.id===undefined||d.id===row.id)&&(d.targetUid===undefined||d.targetUid===row.targetUid)&&
    (d.mode===undefined||['auto','old','new'].includes(d.mode))&&
    (d.choices===undefined||plain(d.choices)&&Object.entries(d.choices).every(([k,v])=>
      row.fields.some(f=>f.key===k&&f.provided)&&['old','new'].includes(v)))
}
export function resolveRow(row,decision={}){
  const empty={action:'skip',values:{},missing:[],conflicts:[],preset:null,reason:row.reason}
  if(!validDecision(row,decision))return {...empty,reason:'选择无效，请重新对比。'}
  if(['blocked','finished'].includes(row.status))return empty
  if(row.status==='design')return {...empty,action:'design'}
  if(!row.targetUid&&(decision.mode==='old'||Object.values(decision.choices||{}).includes('old')))
    return {...empty,reason:'尚无可保留的目标。'}
  const values={},conflicts=[]
  const explicit=decision.mode==='old'||decision.mode==='new'
  let changed=false,keep=false
  for(const f of row.fields){
    const choice=f.provided?(decision.choices?.[f.key]??(explicit?decision.mode:f.defaultChoice)):'old'
    if(!choice)conflicts.push(f.label)
    if(f.provided&&!same(f.incoming,f.current)){
      if(choice==='new')changed=true
      if(choice==='old'&&(explicit||decision.choices?.[f.key]))keep=true
    }
    values[f.key]=(choice==='new'?f.incoming:f.current)??''
  }
  if(!row.pendingOnly&&!row.targetUid&&!values.className)values.className=row.className
  if(values.cost==='X'&&!row.fields.find(f=>f.key==='costUpgrade')?.provided)values.costUpgrade=''
  const result=materialize(row,values,row.pending?null:row.previous)
  if(row.targetUid)result.preset.uid=row.targetUid
  const base={...result,conflicts,reason:''}
  if(conflicts.length)return {...base,action:'skip',reason:'仍有未解决的冲突。'}
  if(row.targetUid&&!changed)return {...base,action:keep?'keep':'skip',reason:keep?'保留内容页现值。':'没有需自动更新的字段。'}
  if(row.targetUid&&!row.pending&&result.missing.length)
    return {...base,action:'skip',reason:'合并后不符合编辑器要求：'+result.missing.join('、')}
  if(row.pendingOnly&&!result.missing.length)
    return {...base,action:'pending',reason:row.kind==='cards'?'纯文本卡牌请到卡牌页核对效果及额外消耗后保存。':'请到'+row.destination+'页核对后保存。'}
  if(row.pending||result.missing.length)return {...base,action:'pending',reason:result.missing.length?
    '待补全：'+result.missing.join('、'):'信息已齐，请到'+row.destination+'页补全并保存。'}
  return {...base,action:row.targetUid?'update':'create'}
}
