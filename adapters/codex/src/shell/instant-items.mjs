import {DESIGN_KINDS,parseDesignText} from '../../../../design.js'
import {fromRules,names} from './design-model.mjs'
import {liveOutline,notes} from './live-outline.mjs'
import {plainCards,listPrefix,clean,declaration} from './plain-card.mjs'
import {excludedLines} from './recognition-lines.mjs'

// An explicit card declaration or a bare name in a card list can be
// reviewed without a fee. A list of instructions is not a card list.
function draftCard(row){
  if(row?.kind!=='cards'||row.facts)return
  if(row.wordRow){
    const {header,cells}=row.wordRow
    if(new Set(header).size!==header.length||cells.some(c=>c.includes('\n')))return
    const fields={name:row.name}
    const labels={费用:'cost',稀有度:'rarity',类型:'type',说明:'description',描述:'description',效果:'effect',目标:'target',升级:'upgrade',类名:'className'}
    for(const [i,label] of header.entries()){
      if(!Object.hasOwn(labels,label)||!cells[i])continue
      const key=labels[label]
      if(Object.hasOwn(fields,key))return
      fields[key]=cells[i]
    }
    return fields
  }
  const [line,...body]=row.excerpt.trim().split('\n')
  const prefix=listPrefix.exec(line)
  const title=line.slice(prefix?.[0].length||0).replace(/^#{1,6}\s+/,'')
  const typed=declaration(title)
  if(!typed&&!prefix&&!/^(?:\*\*|__)/.test(title))return
  const label=clean(typed?typed.value:title)
  if(label!==row.name||/^(?:每回合|回合开始|回合结束|(?:获得|造成|抽取?|失去|回复|增加|减少)\s*[\d一二三四五六七八九十]|如果|当你|例如|说明|备注)/.test(label))return
  if(body.some(s=>s.trim()&&!/^[^:：]{1,12}[:：]/.test(s.trim())))return
  const parsed=parseDesignText('## 卡牌\n### '+label+'\n'+body.join('\n'))
  const [candidate]=parsed.candidates
  if(parsed.candidates.length!==1||candidate.kind!=='cards'||candidate.fields.name!==label)return
  return candidate.fields
}

// The rule parser also sees headings inside Markdown examples. The outline
// normally excludes those, but an explicit rule can have a title (e.g. with
// punctuation) outside the outline's narrower navigation vocabulary.
function* bodyLines(content){
  const blocked=excludedLines(content.split(/\r?\n/))
  for(let i=0;i<blocked.length;i++)if(!blocked[i])yield i+1
}

// Preserve physical line numbers for source jumps and duplicate detection.
// Otherwise the full parser can inherit a field from a fenced example.
export function localRuleText(content){
  const lines=content.replaceAll('\r\n','\n').split('\n')
  const allowed=new Set(bodyLines(content))
  return lines.map((line,i)=>allowed.has(i+1)?line:'').join('\n')
}

function boundedRule(rule,row,nextLine){
  const {candidate,kind,name,line}=rule
  if(notes.test(name))return
  if(!candidate.evidence.includes('heading')){
    if(candidate.evidence.includes('table')&&!candidate.fields.name)return
    return {...rule,excerpt:rule.excerpt.split('\n',1)[0]}
  }
  // A missing navigation heading alone is not evidence for an item:
  // require actual fields, not a note or a paragraph inferred as an effect.
  if(!row&&!Object.keys(candidate.fields).some(k=>k!=='name'&&k!=='effect'))return
  const block=rule.excerpt.split('\n',nextLine?nextLine-line:undefined).join('\n')
    .split(/\n(?=[ \t]*(?:#{1,6}\s|~{3,}|\x60{3,}))/,1)[0].trimEnd()
  const quote=row?.excerpt.trim()
  const excerpt=quote&&block.startsWith(quote)?quote:block

  // An unmarked paragraph (e.g. a neighbouring plain card) is part of the
  // parser's block, but not this entry. Never carry its class or effects.
  const own=parseDesignText('## '+names[kind]+'\n'+excerpt,{path:candidate.sourcePath})
  const [c]=own.candidates
  if(own.candidates.length!==1||c.name!==name||c.kind!==kind)return
  return {...rule,excerpt,status:c.ready&&c.fields.className?'可生成预设':'缺数值',candidate:{...c,id:candidate.id,line}}
}

// Only the document and line together identify a source. Joining by title
// would collapse same-name entries and could borrow the next entry's fields.
export function instantItems(docs){
  const items=[],warnings=[]
  for(const doc of docs){
    if(!doc?.id||doc.category!=='设计'||doc.referenceOnly||!doc.content?.trim())continue
    const rows=liveOutline(doc)
    const outline=new Map(rows.map(row=>[row.line,row]))
    const parsed=parseDesignText(localRuleText(doc.content),{path:doc.title})
    warnings.push(...parsed.warnings.map(w=>(doc.title||doc.id)+'：'+w))
    const rules=new Map(fromRules(doc,parsed.candidates).map(item=>[item.line,item]))
    const cards=rows.some(row=>row.facts)
      ?new Map(plainCards(doc.content).map(card=>[card.line,card])):new Map()
    const owners=new Map(),definitions=new Map()
    let cursor=0
    for(const line of bodyLines(doc.content)){
      while(rows[cursor]?.line<=line)cursor++
      const row=outline.get(line),rule=rules.get(line)
      if(row?.section){
        const {id,docId,kind,name,excerpt}=row
        const {fields,notes,eventParts}=row.section
        const item={id,docId,kind,name,line,excerpt,status:'待确认'}
        if(row.subtype)item.subtype=row.subtype
        if(fields)item.candidate={kind,name,fields,ready:false,preset:{}}
        if(notes?.length)item.notes=notes
        if(eventParts)item.eventParts=eventParts
        items.push(item)
        continue
      }
      if(row?.owner){
        const {id,docId,kind,name,excerpt}=row
        const card=owners.get(row.owner)
        const key=name+'\n'+excerpt.trim()
        const existing=definitions.get(key)
        if(card)card.mechanisms=[...new Set([...(card.mechanisms||[]),existing||id])]
        if(existing)continue
        definitions.set(key,id)
        items.push({id,docId,kind,name,line,excerpt,status:'待确认'})
        continue
      }
      if(rule&&!cards.has(line)&&(!row||rule.kind===row.kind)){
        const item=boundedRule(rule,row,rows[cursor]?.line)
        // The template parser expects “option: outcome”. Preserve bare
        // alternatives instead of silently substituting its default Leave.
        if(item?.kind==='events'&&item.candidate.fields.options){
          const {options,description,story}=item.candidate.fields
          const choices=options.split(/[；;\n]/).map(s=>s.trim()).filter(Boolean)
          if(choices.length>1&&choices.every(s=>!/[：:]/.test(s))){
            item.eventParts=[{name:item.name,line,description:description||story||'',
              choices:choices.map((text,i)=>({key:String(i+1),text,detail:''}))}]
          }
        }
        if(item&&row?.facts){item.facts=row.facts;owners.set(row.id,item)}
        if(item)items.push(item)
        continue
      }
      if(!row)continue
      const {id,docId,kind,name,excerpt}=row
      const item={id,docId,kind,name,line,excerpt,status:'待确认'}
      if(!DESIGN_KINDS.includes(kind)){
        // A generic list of mechanics is navigation, not a declaration.
        if(/^\s*(?:#{1,6}\s+|[【[]|\*\*|__|[\p{L} ]{1,24}[:：|/—–-])/u.test(excerpt))items.push(item)
      }else if(kind==='cards'&&cards.has(line)){
        const {fields}=cards.get(line)
        const card={...item,facts:row.facts,candidate:{kind,name,fields,ready:false,preset:{}}}
        owners.set(id,card)
        items.push(card)
      }else if(kind==='cards'){
        const fields=draftCard(row)
        if(fields)items.push({...item,draftCard:true,candidate:{kind,name,fields,ready:false,preset:{}}})
      }
    }
  }
  if(new Set(items.map(i=>i.id)).size!==items.length)throw Error('提取编号重复，请分别核对文档。')
  return {items,warnings}
}
