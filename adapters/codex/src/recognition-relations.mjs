import {excludedLines} from './shell/recognition-lines.mjs'
import {clean,listPrefix} from './shell/plain-card.mjs'

const none=()=>({notes:[]})
const label=text=>clean(text.trim().replace(/^#{1,6}\s+/,'').replace(listPrefix,''))
const deck=/^初始卡组(?:\s*[:：]\s*(.*))?$/
const quantity=/^(\p{L}[\p{L}\p{M}· -]{0,48}?)\s*[xX×*]\s*([1-9]\d{0,2})$/u

// A mention of a generated card is evidence for checking its origin, never
// a declaration of rarity or an assertion that it cannot enter a reward pool.
const branch=/^(?:变化|变身|衍生牌?|生成牌?|变化牌|事件奖励|奖励卡牌?)[:：]?$/
const creates=/(?:生成|创造|变化为|变成|变为|转化为|变身为|事件奖励|加入手牌|向手牌中?加入|往手牌中?加入)[:：]?(?:[一二三四五六七八九十两\d]+张)?[「『【《“"]?$/
const receives=/^(?:[」』】》”"])?(?:加入|置入|放入|添加到|加入到)(?:(?:你|自己|我方|队友|目标玩家)的?)?手牌/
const boundary=/^[」』】》”"，。、；：\s,.:;（(]|^(?:到|至|并|于|加入|置入|放入)/
const denied=/^(?:不(?:会|可|能|允许)?|禁止|无法|永不)(?:被|再)?(?:加入|进入|出现(?:在)?|放入|添入|添加到|进|入)(?:(?:奖励|普通|稀有)?卡?牌?池|奖励)|^(?:只能|仅能|仅可)(?:由|通过)[^，。]*?(?:生成|获得)/
// In “生成一张碎片（不入池）” the parenthesis describes the target. Only
// accept a standalone prohibition, or one attached directly to this name.
function excludesPool(text){
  const clause=text.replace(receives,'').replace(/^[」』】》”"）)（(，,：:]*(?:本卡牌?|本牌|此牌|该牌|此卡牌?|该卡牌?|卡池|来源)?[：:，,（(]*/,'')
  return denied.test(clause)
}
export function cardOrigin(lines,item,items=[]){
  if(item.kind!=='cards'||typeof item.name!=='string'||!item.name.trim())return
  const skip=excludedLines(lines)
  const name=item.name.replace(/\s/g,'')
  if(!name)return
  let end=Math.min(item.end??item.modelEvidence?.end??item.line,lines.length)
  for(const other of items)if(other.line>item.line)end=Math.min(end,other.line-1)
  const homonym=items.some(i=>i.kind!=='cards'&&i.name===item.name)
  let previous,origin
  for(const [index,raw] of lines.entries()){
    if(skip[index]){previous=undefined;continue}
    const line=index+1
    if(line===item.line&&previous&&branch.test(previous.text))origin??=previous
    const text=label(raw).replace(/\s/g,'')
    if(!text)continue
    previous={line,text}
    const owned=line>=item.line&&line<=end
    if(owned&&excludesPool(text))return {line,text:raw,excluded:true}
    for(const clause of text.split(/[。；;！？]/)){
      for(let at=clause.indexOf(name);at>=0;at=clause.indexOf(name,at+name.length)){
        const before=clause.slice(0,at),after=clause.slice(at+name.length)
        const cardText=/张|卡牌|手牌|抽牌堆|弃牌堆/.test(before+after)
        const ambiguous=homonym||owned||/状态|伤害|敌人|层数|效果转/.test(before)
        const direct=(!ambiguous||cardText)&&creates.test(before)&&(!after||boundary.test(after))
        const added=receives.test(after.replace(/^([」』】》”"]?)并/,'$1'))&&
          /(?:[把将]|获得|^)(?:[一二三四五六七八九十两\d]+张)?[「『【《“"]?$/.test(before)
        const passive=/^[「『【《“"]?$/.test(before)&&/^[」』】》”"]?由.{1,40}生成/.test(after)&&(!homonym||cardText||after.includes('卡'))
        const self=line===item.line&&/^(?:[（(【]?(?:生成牌|衍生牌|变化牌|事件奖励)|[（(]由.+生成)/.test(after)
        if((direct||added||owned||!before)&&excludesPool(after))return {line,text:raw,excluded:true}
        if(direct||added||self||passive)origin??={line,text:raw}
      }
    }
  }
  if(origin)return origin
  for(let n=item.line+1;n<=end;n++){
    if(skip[n-1])break
    if(/^(?:来源[:：]\s*)?(?:由.{1,40}生成|事件奖励|生成牌|衍生牌|变化牌)[。.]*$/.test(label(lines[n-1])))
      return {line:n,text:lines[n-1]}
  }
}

// The scope ends on the first line that isn't a pure list of quantities.
// Never treat an occurrence in body text as a count on the card it mentions.
function starterCards(lines,item){
  const entries=[]
  let inside=false
  for(const [index,text] of lines.entries()){
    if(text===null){inside=false;continue}
    if(!text)continue
    const header=deck.exec(text)
    if(header)inside=true
    if(!inside)continue
    const row=header?header[1]:text
    if(!row)continue
    const tokens=row.split(/[,，、;；]/).map(token=>quantity.exec(token.trim()))
    if(tokens.some(match=>!match)){inside=false;continue}
    for(const [,name,count] of tokens)if(name===item.name)entries.push({line:index+1,count:Number(count)})
  }
  if(!entries.some(x=>x.line===item.line))return none()
  if(entries.length!==1)return {notes:['初始卡组内有多个同名数量，请核对起始牌数量。']}
  return {starter:true,starterCount:entries[0].count,notes:[]}
}

const relicHeading=/^(基础|初始)(升级)?遗物(?:\s*[:：]\s*(.*))?$/

// Only a complete affirmative statement is evidence. Even a mention of
// the expected event in a denial or a conditional must suspend a prior choice.
export function upgradeContext(doc,relations,item,items){
  if(!relations.upgradeFrom&&!relations.upgradeTo)return
  const peer=relations.upgradeFrom||relations.upgradeTo
  const lines=doc.content.split(/\r?\n/)
  const local=items.filter(x=>x.docId===item.docId)
  const skip=excludedLines(lines)
  // General rules can precede the first relic. A model-created mechanism
  // boundary cannot turn a local denial into an allowed upgrade route.
  let seenRelic=false
  for(const [i,raw] of lines.entries()){
    if(skip[i])continue
    const text=label(raw).replace(/\s/g,'')
    if(relicHeading.test(text))seenRelic=true
    if(!seenRelic&&/升级(?:途径|条件|方式)[:：]/.test(text)&&
       !/^升级(?:途径|条件|方式)[:：]第[二2]幕先古事件[。.]?$/.test(text))return
    if(!/先古/.test(text)||!/(?:不|无|非|否|禁止|取消|改为|替代|[?？])/.test(text))continue
    if(/^(?:本模组|本作|本工程|本设计|全局|总则|所有遗物|本mod)/i.test(text)||
       text.includes(item.name)||text.includes(peer.name)||
       !seenRelic&&/升级/.test(text))return
  }
  let explicit
  for(const line of [item.line,peer.line]){
    const next=local.filter(x=>x.line>line&&(x.kind!=='mechanism'||
      !/升级|先古|第[一二三四五六\d]幕|商店|篝火|精英/.test(lines[x.line-1]))).reduce((n,x)=>Math.min(n,x.line),lines.length+1)
    for(let i=line;i<next-1;i++){
      if(skip[i])continue
      const text=label(lines[i]).replace(/\s/g,'')
      if(relicHeading.test(text)||/^(?:特殊UI|角色基础|基础属性|卡牌|机制|词条|状态|升级遗物)[:：]?$/i.test(text))break
      if(!/(?:第[一二三四五六\d]幕|精英|篝火|商店|先古|升级|进阶|替换)/.test(text))continue
      if(!/^(?:升级(?:途径|方式|条件)?[:：]第[二2]幕先古事件|(?:在|通过)?第[二2]幕先古事件(?:中)?升级)[。.]?$/.test(text))return
      if(!explicit||i+1<explicit.line)explicit={act:2,source:'ancient',basis:'explicit',line:i+1}
    }
  }
  return explicit||{basis:'candidate'}
}

// A quantity-only row may complement exactly one checked definition. Keep
// both candidates visible when either carries additional independent evidence.
const roleBoundary=/^(?:【|\[)?(?:角色(?:名(?:称)?)?|人物|姓名)[一二三四五六七八九十甲乙丙丁A-Za-z\d]*(?:[】\]:：\s]|$)/
export function starterDefinition(doc,item,items){
  if(item.kind!=='cards'||item.modelEvidence?.version!==2)return
  const same=items.filter(i=>i.docId===item.docId&&i.kind==='cards'&&i.name===item.name)
  if(same.length!==2)return
  const piece=same.find(i=>i!==item)
  const evidence=piece?.modelEvidence
  if(evidence?.version!==2||evidence.end!==piece.line||evidence.fields?.length||
     evidence.omittedFields||evidence.omittedBehaviors||evidence.omittedInsights||
     piece.behaviors?.length||piece.insights?.length||piece.line===item.line)return
  const count=deriveRelations(doc,piece,items).starterCount
  if(!count||deriveRelations(doc,item,items).starterCount)return
  const lines=doc.content.split(/\r?\n/),skip=excludedLines(lines)
  const first=Math.min(item.line,piece.line),last=Math.max(item.line,piece.line)
  const local=items.filter(i=>i.docId===item.docId)
  if(cardOrigin(lines,item,local)||local.some(i=>i.kind==='character'&&i.line>first&&i.line<last))return
  for(const [index,text] of lines.entries()){
    if(skip[index])continue
    const line=index+1,title=label(text)
    if(line>first&&line<last&&roleBoundary.test(title))return
    if(line!==item.line&&title===item.name)return
  }
  if(!item.modelEvidence.fields?.some(f=>f?.line>=item.line)&&
     !(item.modelEvidence.end>item.line&&lines.slice(item.line,item.modelEvidence.end).some(s=>s.trim())))return
  return {piece,count}
}

function relics(lines,item,items){
  const groups=[]
  for(const [index,text] of lines.entries()){
    const match=text&&relicHeading.exec(text)
    if(!match)continue
    const [,group,upgrade,title]=match
    let at=index
    if(!title){
      at++
      while(lines[at]==='')at++
      if(relicHeading.test(lines[at]||'')||/^升级遗物[：:]?$/.test(lines[at]||''))continue
    }
    // Count every explicit heading, even if the model omitted a definition.
    const name=title?clean(title):lines[at]
    groups.push({group,upgrade:!!upgrade,name,line:at+1,heading:index+1})
  }
  const here=groups.find(x=>x.line===item.line&&x.name===item.name)
  if(!here)return none()
  const result=here.upgrade?none():{starter:true,notes:[]}
  const family=groups.filter(x=>x.group===here.group)
  if(family.length===1&&!here.upgrade)return result
  const other=family.find(x=>x.upgrade!==here.upgrade)
  function verified(x){
    const matches=items.filter(entry=>entry.kind==='relics'&&entry.name===x.name)
    if(matches.length!==1||matches[0].line!==x.line)return false
    if(x.heading===x.line)return true
    // A standalone heading can introduce several independent definitions.
    const next=groups.find(g=>g.heading>x.heading)?.heading??lines.length+1
    return !items.some(entry=>entry.kind==='relics'&&entry.line>x.line&&entry.line<next&&
      lines[entry.line-1]===entry.name)
  }
  const split=other&&(items.some(entry=>entry.kind==='character'&&entry.line>Math.min(here.line,other.line)&&
    entry.line<Math.max(here.line,other.line))||
    lines.slice(Math.min(here.line,other.line),Math.max(here.line,other.line)-1).some(s=>s&&roleBoundary.test(s)))
  if(family.length!==2||!other||split||other.name===here.name||!verified(here)||!verified(other)){
    result.notes.push('遗物与升级遗物的对应关系不唯一或缺少原文依据，请核对。')
  }else result[here.upgrade?'upgradeFrom':'upgradeTo']={name:other.name,line:other.line}
  return result
}

const characterTitle=/^(?:(?:角色(?:名(?:称)?)?|姓名|人物|名称)\s*[:：]\s*|【角色】\s*)/
const stat=/^(?:初始\s*(?:生命值?|血量|金币|能量|费用|FP)|FP上限|生命上限|最大生命值?)\s*[:：]?\s*\d+(?:\/\d+)?$/i
const cap=/^能量上限\s*[:：]?\s*(\d{1,3})\s*点?[。.]?$/
const statField=s=>stat.test(s)||s.startsWith('能量上限')
function character(lines,item,items){
  const title=lines[item.line-1].replace(characterTitle,'')
  const [name,...fields]=title.split(/[,，;；]/).map(s=>s.trim())
  if(clean(name)!==item.name||!fields.every(statField))return none()
  let end=item.modelEvidence?.end??item.end??lines.length
  if(!Number.isSafeInteger(end)||end<item.line||end>lines.length)return none()
  for(const entry of items)if(entry.line>item.line)end=Math.min(end,entry.line-1)
  for(let index=item.line;index<end;index++){
    const text=lines[index]
    if(text===null)break
    if(!text)continue
    if(/^(?:角色基础|基础属性|角色属性)[:：]?$/.test(text))continue
    const parts=text.split(/[,，;；]/).map(s=>s.trim())
    if(!parts.every(statField))break
    fields.push(...parts)
  }
  const caps=fields.filter(s=>s.startsWith('能量上限'))
  if(!caps.length)return none()
  const match=cap.exec(caps[0])
  if(caps.length!==1||!match)return {notes:['请核对角色的能量上限。']}
  return {energyCap:Number(match[1]),notes:[]}
}

// Derive only document-local facts. In particular, a starter count does
// not identify the owner of the deck, even in a single-character document.
export function deriveRelations(doc,item,items=[item]){
  if(typeof doc?.content!=='string'||!Number.isSafeInteger(item?.line)||item.line<1||
    typeof item.name!=='string'||!item.name.trim()||!Array.isArray(items)||
    !['cards','relics','character'].includes(item.kind))return none()
  const docId=doc.id??item.docId
  if(item.docId!=null&&item.docId!==docId)return none()
  const raw=doc.content.replaceAll('\r\n','\n').split('\n')
  if(item.line>raw.length)return none()
  const skip=excludedLines(raw),lines=raw.map((text,i)=>skip[i]?null:label(text))
  if(!lines[item.line-1]?.includes(item.name))return none()
  if(item.kind==='cards')return starterCards(lines,item)
  const local=items.filter(x=>x&&(x.docId==null||x.docId===docId))
  return item.kind==='relics'?relics(lines,item,local):character(lines,item,local)
}
