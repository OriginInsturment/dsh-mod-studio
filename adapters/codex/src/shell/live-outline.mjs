import {clean,declaration,listPrefix,nameKey,plainCards,bandHeading} from './plain-card.mjs'
import {excludedLines} from './recognition-lines.mjs'
import {localCardFacts} from './local-card-facts.mjs'
import {characterSections} from './plain-character.mjs'
import {eventSections,eventChoiceStart} from './plain-events.mjs'
import {noteHeading,noteSections} from './note-sections.mjs'

// Navigation is deliberately separate from the preset parser: no generated
// names, effect parsing, class-name deduplication or AI requests while typing.
export const notes=/^(?:设计|总览|设计总览|设计目标|内容范围|设计约束|验收|说明|备注|备忘|注意|注意事项|参考|废案|其他|附录|示例|notes)$/i
const fields=new Set((
  '描述 效果 作用 升级 升级后 升级效果 费用 费 类型 稀有度 '+
  '类名 英文名 目标 关键词 关键字 卡池 风味 风味文本 触发 时机 数值 数量 章节 幕 故事 选项 生命 最大生命 金币 初始金币 性别 颜色 使用方式 '+
  '状态类型 叠层方式 实例类型 额外文本 显示数值 触发条件 执行时机 规则 影响对象 例外与限制 关联内容 出现条件 出现率与次数 选项池与权重 遗物奖励 '+
  '首次对话 再次对话 角色专属对话 遭遇与章节 生命与进阶 招式与伤害 行动循环 关联规则 被动时机 被动效果与数值 激发效果与数值 集中影响 引导来源 加入随机球池 '+
  'description type rarity cost target class classname effect effects text upgrade keywords pool'
).split(' '))
const isField=value=>fields.has(clean(value).toLowerCase().replaceAll(' ',''))

function titleOf(value){
  // Keep the original spelling as one contiguous slice, even for imported text.
  const part=value.trim().slice(0,256).split(/[:：|，,；;（(]|\s[-—–]\s/,1)[0]
  const first=part.match(/^(?:\*\*|__)(.{1,96}?)(?:\*\*|__)/)
  const name=clean(first?first[1]:part)
  if(name.length>96||!/[\p{L}\p{N}]/u.test(name)||/。|[！？]./.test(name))return ''
  if(nameKey.test(name)||isField(name)||notes.test(name))return ''
  return name
}

export function liveOutline(doc){
  if(!doc?.id||doc.category!=='设计'||doc.referenceOnly||typeof doc.content!=='string')return []
  const text=doc.content.replaceAll('\r\n','\n')
  const lines=text.split('\n')
  const ignored=excludedLines(lines)
  const free=lines.map((s,i)=>ignored[i]?null:s)
  const plain=new Map(plainCards(text,ignored).map(card=>[card.start,card]))
  const word=/^docx$/i.test(doc.format)||/\.docx$/i.test(doc.sourcePath)
  const rows=[]
  let kind,level=0,column=-1,header,entry,offset=0,line=0,gap=false,headingEnd,fieldList
  function finish(){
    fieldList=null
    if(!entry)return
    entry.excerpt=text.slice(entry.start,entry.end)
    rows.push(entry)
    entry=null
  }
  function begin(name,start,end,fromHeading=false){
    finish()
    headingEnd=fromHeading?end:null
    if(kind&&name)entry={id:'live:'+doc.id+':'+line,docId:doc.id,kind,name,line,start,end}
  }
  for(let i=0;i<lines.length;i++){
    const start=offset
    line=i+1
    let end=start+lines[i].length
    // Word inserts a paragraph break before each cell separator. Consume the
    // whole row but count the physical lines and keep the original text.
    if(word&&!ignored[i]){
      while(!ignored[i+1]&&lines[i+1]?.startsWith(' |')){
        end+=1+lines[++i].length
        if(lines[i].trim()==='|')break
      }
    }
    offset=end+1
    const s=text.slice(start,end).trim()
    if(ignored[i]){column=-1;finish();continue}
    if(!s){column=-1;gap=true;continue}
    if(noteHeading(s)){
      finish()
      column=-1
      gap=true
      if(!declaration(s))kind=null
    }

    const card=plain.get(start)
    if(card){
      if(entry?.kind==='cards'&&entry.name===card.name&&entry.end===headingEnd){
        entry.end=card.end
        finish()
      }else{
        finish()
        rows.push({id:'live:'+doc.id+':'+line,docId:doc.id,kind:'cards',name:card.name,line,start,end:card.end,excerpt:card.excerpt})
      }
      const facts=localCardFacts(card)
      const owner=rows.at(-1)
      owner.facts=facts
      const definitions=new Map(facts.mechanisms.map(m=>[m.line,m]))
      while(offset<card.end){
        const start=offset
        offset+=1+lines[++i].length
        const m=definitions.get(i+1)
        if(m)rows.push({...m,id:'live:'+doc.id+':'+m.line,docId:doc.id,kind:'mechanism',owner:owner.id,start,end:offset-1})
      }
      column=-1
      gap=false
      continue
    }

    const heading=/^(#{1,6})(?:\s+|$)/.exec(s)
    if(kind&&!heading&&s.includes('|')){
      const cells=s.replace(/^\||\|$/g,'').split(/(?<!\\)\|/)
      if(column>=0){
        begin(titleOf(cells[column]||''),start,end)
        if(entry&&word&&cells.length===header.length)entry.wordRow={header,cells:cells.map(s=>s.trim())}
        finish()
        continue
      }
      column=cells.findIndex(cell=>nameKey.test(clean(cell)))
      if(column>=0){header=cells.map(clean);finish();continue}
    }else column=-1

    const depth=heading?.[1].length||0
    const body=heading?s.slice(heading[0].length).replace(/\s#+$/,'').trimEnd():s
    const list=listPrefix.exec(body)
    const title=body.slice(list?.[0].length||0)
    const typed=declaration(title)
    if(kind==='cards'&&list&&!fieldList&&/^(?:获得|造成|失去|抽取?|回复|增加|减少)\s*[\d一二三四五六七八九十]/.test(title)){
      finish()
      continue
    }
    const label=title.split(/[:：]/,1)[0]
    const field=isField(label)
    const repeatsHeading=entry&&headingEnd!=null&&!heading&&typed?.named&&(!typed.kind||typed.kind===kind)&&
      (!gap||entry.end===headingEnd)&&titleOf(typed.value)===entry.name
    // An empty field introduces a list of values. A dedent or new list at
    // the same depth returns to item names, regardless of their wording.
    const indent=lines[line-1].search(/\S/)
    if(fieldList&&list&&!heading&&!typed&&!field){
      const ordered=!/^[-+*•]/.test(list[0])
      const first=fieldList.ordered==null
      if(indent>=fieldList.indent&&(first||!gap&&(indent>fieldList.indent||ordered===fieldList.ordered))){
        if(first)fieldList={indent,ordered}
        gap=false
        if(entry)entry.end=end
        continue
      }
    }
    fieldList=field&&/[:：][*_\x60]*\s*$/.test(title)?{indent}:null
    if(gap&&!field&&!repeatsHeading)finish()
    gap=false
    if(field&&!heading){
      if(entry)entry.end=end
    }else if(typed?.kind&&!repeatsHeading){
      kind=typed.kind
      level=depth
      begin(titleOf(typed.value),start,end,true)
    }else if(heading&&(depth<=level||!level&&depth<=2||notes.test(clean(label)))){
      finish()
      kind=null
    }else if(repeatsHeading){
      headingEnd=null
      entry.end=end
    }else if(kind&&(typed||heading||list||/^(?:\*\*|__)/.test(title))){
      const value=typed?typed.value:title
      const name=titleOf(value)
      if(!heading&&entry&&!name)entry.end=end
      else begin(name,start,end,!!heading)
    }else if(entry)entry.end=end
  }
  finish()
  if(/事件链|事件\s*[:：]|第\s*[\d０-９一二三四五六七八九十]+\s*次|分支|选项|初始\s*(?:血量|生命)/.test(text)||lines.some(noteHeading)){
    // Existing structured blocks have priority. Mask lines, never remove
    // them: a paragraph and all its nested jumps share editor coordinates.
    const starts=[0]
    for(const s of lines)starts.push(starts.at(-1)+s.length+1)
    const next=lines.map((_,i)=>i)
    for(let n=lines.length-1;n>=0;n--)if(free[n]!=null&&/^\s*(?:\/\/.*)?$/.test(free[n]))next[n]=next[n+1]
    for(const row of rows){
      const i=row.line-1,after=free[next[i+1]]?.trim()
      const compact=free[i]!=null&&!/^\s*(?:类名|英文名|性别|颜色|事件文本|描述|幕|class(?:name)?|gender|color|description)\s*[:：]/im.test(row.excerpt)
      if(compact&&row.kind==='character'&&/^初始\s*(?:血量|生命|金币|能量|FP)/i.test(after)){
        free[i]=row.name
      }else if(compact&&row.kind==='events'&&eventChoiceStart(free[next[i+1]])){
        free[i]='事件：'+row.name
      }else for(let n=i;starts[n]<row.end;n++)free[n]=null
    }
    function anchor({name,from,to},kind){
      const start=starts[from],end=starts[to+1]-1,line=from+1
      return {kind,name,id:'live:'+doc.id+':'+line,docId:doc.id,line,start,end,excerpt:text.slice(start,end)}
    }
    const eventInput=free.map(s=>noteHeading(s)||bandHeading(s)?null:s)
    for(const row of characterSections(free)){
      if(row.kind==='character')eventInput.fill(null,row.from,row.to+1)
    }
    const events=eventSections(eventInput)
    for(const item of events)free.fill(null,item.from,item.to+1)
    const embeddedCards=new Map()
    for(const c of plain.values())embeddedCards.set(c.line-1,c.line+c.excerpt.split('\n').length-2)
    const definitions=noteSections(free,embeddedCards)
    const roleText=free.map(s=>noteHeading(s)&&!/^附魔\s*[:：]$/.test(s.trim())?null:s)
    for(const section of definitions){
      if(section.kind==='relics'&&/^(?:初始|基础)遗物/.test(free[section.from].trim()))
        roleText.fill('',section.from,section.to+1)
    }
    const characters=characterSections(roleText)
    const occupied=new Set(characters.map(r=>r.from))
    const existing=new Map(rows.map((row,i)=>[row.line,i]))
    for(const section of [...events,...characters,...definitions.filter(r=>!occupied.has(r.from))]){
      const {kind,parts,fields,notes,chain}=section
      const row=anchor(section,kind)
      if(section.subtype)row.subtype=section.subtype
      row.section={fields,notes}
      if(parts){
        row.section.eventParts=parts.map(({from,to,...p})=>({...p,line:from+1}))
        if(chain)row.parts=parts.map(p=>anchor(p,kind))
      }
      if(existing.has(row.line))rows[existing.get(row.line)]=row
      else rows.push(row)
    }
    rows.sort((a,b)=>a.start-b.start)
  }
  return rows
}
