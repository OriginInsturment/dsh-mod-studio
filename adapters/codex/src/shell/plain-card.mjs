import {names} from './design-model.mjs'
import {excludedLines} from './recognition-lines.mjs'

// One declaration grammar for navigation and source evidence: a new named
// entry must end the previous card before its class or other fields are read.
const kinds=new Map()
for(const [kind,label] of Object.entries(names)){
  for(const key of [label,label+'设计',kind.toLowerCase(),kind.replace(/s$/,'')])kinds.set(key,kind)
}
for(const [label,kind] of Object.entries({
  人物:'character',characters:'character',卡:'cards',能力:'powers',buff:'powers',debuff:'powers',
  enchant:'enchantments',mechanisms:'mechanism',ancients:'ancient',monsters:'monster',orbs:'orb',
  'monster rule':'monsterRule','monster rules':'monsterRule'
}))kinds.set(label,kind)

export const nameKey=/^(?:名称|名字|标题|(卡牌?|角色|状态|遗物|药水|事件|附魔|机制|先古|怪物规则|怪物|充能球)名(?:称)?|name|title)$/i
export const listPrefix=/^(?:[-+*•]\s+|(?:\d+|[一二三四五六七八九十百]+)[.．、)）]\s*|[（(][\d一二三四五六七八九十百]+[）)]\s*)/
export const clean=s=>s.trim().replace(/^(?:\*{1,3}|__|\x60)|(?:\*{1,3}|__|\x60)$/g,'').trim()

export function declaration(text){
  const bracket=/^[【[]([^】\]]{1,24})[】\]]\s*[:：]?\s*/.exec(text)
  const prefix=bracket||/^([^:：|/—–-]{1,24})\s*[:：|/—–-]\s*/.exec(text)
  const key=clean(prefix?prefix[1]:text)
  const field=nameKey.exec(key)
  const kind=kinds.get(field?.[1]||key.toLowerCase())
  if(kind||field)return {kind,named:!!field,value:prefix?text.slice(prefix[0].length):''}
  return null
}

// Compact notes have no Markdown marker. Require a whole sequence of lines
// and keep the literal values: this is source evidence, not a preset.
const rarity=/^(?:初始|基础|普通|常见|罕见|稀有|远古|先古|事件|衍生|状态|诅咒|任务|白卡|蓝卡|金卡)$/
const type=/^(?:攻击牌?|技能牌?|能力牌?|状态牌?|诅咒|任务|打击|防御)$/
const cost=/^(\d+|X)\s*费(?:\s*[,，]?\s*\d+\s*FP)?\s*[,，]?$/i
const note=/^(?:\/\/|[\p{L}\p{N} ·]{0,32}[（(][^()（）]+[)）](?:\s*[:：].+)?$|(?:保留|固有|消耗|虚无|耗尽|易逝)$)/u
const classLine=/^(?:类名|类名\/英文名|英文名|class(?:\s*name)?)\s*[:：]\s*(.*)$/i
const boundary=/^(?:#|\*\*|__|\||【)/
const bodyLabel=/^(?:描述|效果|选项|选择|二选一|升级|升级后|升级效果|说明)\s*[:：]$/
const choice=/^(?:选项|选择|二选一|分支[一二三四五六七八九十\d甲乙丙丁]|或者?|否则|改为|若(?=.{2}|$)|如果|当你|只有|除非)/
const bands=new Map(Object.entries({初始卡:'初始',初始卡组:'初始',初始牌:'初始',白卡:'普通',蓝卡:'罕见',金卡:'稀有',
  普通:'普通',罕见:'罕见',稀有:'稀有',普通卡:'普通',罕见卡:'罕见',稀有卡:'稀有',先古:'远古',远古:'远古',诅咒:'诅咒'}))
const unit=s=>s.replace(/[０-９ＸｘＦＰｆｐ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0)).replaceAll('費','费')
const rankLine=/^(初始|普通|罕见|稀有|先古|远古)(?:\s+(攻击牌?|技能牌?|能力牌?|状态牌?|无法升级|不能升级))?$/
const feeField=/^(?:费用|cost)\s*[:：]\s*(\d+|X)\s*费?$/i
const cardType=token=>type.test(token)&&token!=='打击'&&token!=='防御'
export const typeField=/^(?:类型|type)\s*[:：]\s*(攻击牌?|技能牌?|能力牌?|状态牌?|诅咒|任务)$/i
export const rankField=/^(?:稀有度|rarity)\s*[:：]\s*(\S+)\s*$/i
const newSection=/^(?:变化|基础遗物|初始遗物(?:升级)?|升级遗物|普通遗物|罕见遗物|稀有遗物|特殊事件|普通事件|(?:通用)?词条|初始卡组|装备机制|异常机制|属性机制与补正|第[一二三四五六七八九十\d]+体系机制|.+事件链)\s*[:：]/
export const ranked=s=>bands.get(s)||s
export const bandHeading=s=>typeof s==='string'&&bands.has(s.trim().replace(/[:：]$/,'').trim())

// Parse only a complete metadata line. A number in an effect, a branch
// cost, or a fee range is not a card header.
export function parseCardPrice(text){
  if(!text||text.length>100||/[\r\n]/.test(text))return
  const line=unit(text).replace(/[/／]{2}\s*(?:升级|(?:备注|注释|说明)(?:[:：\s]|$)).*$/,'').trim()
  const base=line.replace(/[（(]\s*[+＋]\s*[:：][^()（）]+[)）]$/,'').trimEnd()
  const fields=/^费用\s*[:：]\s*(\d+|X)\s*费?(?:\s*[,，、/／·]\s*|\s+)类型\s*[:：]\s*(攻击牌?|技能牌?|能力牌?|状态牌?|诅咒|任务)$/i.exec(base)
  if(fields)return {cost:fields[1].toUpperCase(),type:fields[2]}
  // Preserve token order only where it carries meaning: FP must follow
  // the energy price. A stray tag, duplicate or empty token vetoes the line.
  const tokens=base.replace(/[,，]$/,'').trimEnd()
    .replace(/(\d|X)\s+(?=费|FP)/gi,'$1')
    .replace(/(攻击牌?|技能牌?|能力牌?|状态牌?|诅咒|任务)(?=[\dX])/gi,'$1 ')
    .replace(/(费|FP)(?=攻击|技能|能力|状态|诅咒|任务|\d+FP)/gi,'$1 ')
    .split(/\s*[,，、/／·]\s*|\s+/)
  const price={}
  for(const [i,token] of tokens.entries()){
    if(/^(\d+|X)费$/i.test(token)&&!price.cost)price.cost=token.slice(0,-1).toUpperCase()
    else if(/^\d+FP$/i.test(token)&&tokens[i-1]?.endsWith('费'))price.fp=token.slice(0,-2)
    else if(cardType(token)){
      if(price.type)return
      price.type=token
    }else if(rarity.test(token)&&!price.rarity)price.rarity=ranked(token)
    else return
  }
  if(price.cost)return price
}

function compactStart(s,meta,after,group){
  if(/^(?:不能|无法)被?打出$/.test(meta)&&(/^((?:诅咒|加护)[-－])/.test(s)||group?.rarity==='诅咒')){
    const curse=s.startsWith('诅咒')||group?.rarity==='诅咒'&&!s.startsWith('加护')
    return {unplayable:true,fields:curse?{type:'诅咒',rarity:'诅咒'}:{},headerLines:[]}
  }
  const rank=rankLine.exec(meta)
  const explicit=cardType(meta)?meta:null
  const standalone=group&&/^(?:打击|防御)$/.test(meta)
  const split=rank||standalone||explicit
  const price=parseCardPrice(split?after:meta)
  if(!price)return
  const t=price.type
  const rankType=explicit||(cardType(rank?.[2])?rank[2]:null)
  if(t&&rankType&&t!==rankType)return
  if(rank&&price.rarity&&ranked(rank[1])!==price.rarity)return
  const variant=/^[\p{L}·\-]{1,24}[:：][\p{L}·\-]{1,24}$/u.test(s)
  if(!t&&!rankType&&!rank&&!group&&!variant)return
  const label=rank?.[1]||price.rarity||group?.rarity
  const fields={cost:price.cost}
  if(t||rankType)fields.type=t||rankType
  if(label)fields.rarity=ranked(label)
  return {fields,fp:price.fp,headerLines:split?[1,2]:[1],tag:standalone?meta:null,inherited:!rank&&!price.rarity?group:null}
}

function nameOf(line,loose=false){
  if(line.length>128||choice.test(line)||classLine.test(line)||typeField.test(line)||rankField.test(line))return
  if(/[费費]/.test(line)&&parseCardPrice(line))return
  const name=line.replace(/\s*[（(]升级[^()（）]*[）)]$/,'').replace(/\s*[xXｘＸ×*＊]\s*[\d０-９]+$/,'').trim()
  if(!/^\p{L}[\p{L}\p{M}\p{N} ·'’-]{0,95}$/u.test(name)&&
     !(loose&&/^\p{L}[\p{L}\p{M}\p{N} ·'’-]{0,44}[：:，,][\p{L}\p{M}\p{N} ·'’-]{1,44}$/u.test(name)))return
  if(rarity.test(name)||bands.has(name)||/^(?:初始|基础|普通|常见|罕见|稀有|远古|先古|技能|攻击|能力|状态|诅咒|任务)(?:[，, ]|$)/.test(name))return
  if(type.test(name)&&name===line)return
  if(/^(?:阶段[一二三四五六七八九十\d]+|第[一二三四五六七八九十\d]+阶段|当.+时|回合(?:开始|结束)时|战斗(?:开始|结束)时)$/.test(name))return
  if(/^(?:卡牌|类目|名称|卡名|标题|效果|升级|备注|注释|示例|例子|举例|说明|设计|机制|费用|稀有度|类型|描述|选项|分支|类名|奖励|目标|选择|cost|rarity|type|description|effect)\s*(?:$|[:：])/i.test(name))return
  if(/^(?:对(?:一名|一个|所有|随机)?敌人)?(?:造成|获得|失去|抽取?|回复|增加|减少)\s*[\d０-９一二三四五六七八九十]|提到|提及|例如/.test(name))return
  return name
}

function fieldsOf(name,meta,body,declared,packed){
  if(packed?.unplayable)return {name,...packed.fields}
  const [rank,...tags]=meta.split(/[，,]/).map(s=>s.trim())
  const types=new Set(packed?(packed.fields.type?[packed.fields.type]:[]):tags.filter(cardType))
  const labels=new Set(packed?.tag?[packed.tag]:[])
  const classes=new Set(),ranks=new Set()
  let amount=packed?.fields.cost,fpOnly=false
  for(const s of body){
    if(!s)continue
    if(choice.test(s.replace(listPrefix,'')))break
    const explicitType=typeField.exec(s)?.[1]
    if(explicitType){types.add(explicitType);continue}
    const explicit=classLine.exec(s)
    if(explicit){classes.add(explicit[1]);continue}
    const rankValue=rankField.exec(s)?.[1]
    if(rankValue){ranks.add(ranked(rankValue));continue}
    if(packed&&/[费費]|^cost/i.test(s)){
      const header=parseCardPrice(s)
      const extra=feeField.exec(s)?.[1]||header?.cost
      if(extra&&amount!==extra.toUpperCase())return
      if(header?.type&&types.size&&!types.has(header.type))return
      if(header?.fp!=null&&packed.fp!=null&&header.fp!==packed.fp)return
      if(header?.rarity&&packed.fields.rarity&&header.rarity!==packed.fields.rarity)return
    }
    if(/^\d+\s*FP$/i.test(s)&&!amount){fpOnly=true;continue}
    const match=cost.exec(s)
    if(match){
      if(amount&&amount!==match[1])return
      amount=match[1]
      continue
    }
    if(amount||fpOnly)continue
    if(s==='打击'||s==='防御')labels.add(s)
    else if(type.test(s))types.add(s)
    else if(!note.test(s)&&!declared)return
  }
  if(types.size>1)return
  if(!types.size&&labels.size===1)types.add([...labels][0])
  const hasBody=body.some(s=>/\p{L}/u.test(s)&&!cost.test(s)&&!/^\d+\s*FP$/i.test(s)&&!classLine.test(s)&&!s.startsWith('//'))
  if(!declared&&(!amount&&!(fpOnly&&types.size&&hasBody)||!types.size&&!packed&&!hasBody))return
  const fields={name}
  let label=packed?packed.fields.rarity:ranked(rank)
  if(ranks.size>1||label&&!packed?.inherited&&ranks.size&&!ranks.has(label))return
  if(ranks.size===1&&(!label||packed?.inherited)){
    label=[...ranks][0]
    if(packed)packed.inherited=null
  }
  if(label)fields.rarity=label
  if(types.size)fields.type=[...types][0]
  if(amount)fields.cost=amount
  const [className]=classes
  if(classes.size===1&&/^[A-Za-z_]\w*$/.test(className))fields.className=className
  return fields
}

export function plainCards(input,ignored){
  const text=input.replaceAll('\r\n','\n')
  const raw=text.split('\n'),lines=raw.map(s=>s.trim()),cards=[]
  ignored??=excludedLines(lines)
  let offset=0,card,options=false,hasCost=false,group,packed,header,remarkDepth=0
  function finish(index){
    if(!card)return
    const declared=boundary.test(lines[card.line-1])||declaration(lines[card.line-1])?.kind==='cards'
    const fields=fieldsOf(card.name,lines[card.line-1+(header[0]||1)],lines.slice(card.line+(header.at(-1)||0),index).map(unit),declared,packed)
    if(fields)cards.push({...card,excerpt:text.slice(card.start,card.end),fields,
      ...(packed||header[0]!==1?{headerLines:header}:{}),
      ...(packed?.inherited?{inherited:packed.inherited}:{})})
    card=null
    packed=null
    options=false
    hasCost=false
  }
  for(let i=0;i<lines.length;i++){
    const s=lines[i]
    const start=offset,end=start+raw[i].length
    offset=end+1
    if(ignored[i]){finish(i);group=null;continue}
    const heading=/^(#{1,6})\s+(.+)/.exec(s)
    if(heading&&heading[1].length<=remarkDepth)remarkDepth=0
    if(heading&&!remarkDepth&&/^备注(?:$|[:：\s])/.test(heading[2]))remarkDepth=heading[1].length
    if(remarkDepth){finish(i);group=null;continue}
    if(card&&i<card.line+(header.at(-1)||0)){card.end=end;hasCost=!!packed;continue}
    if(!s&&card&&!hasCost&&!ignored[i+1]&&cost.test(unit(lines[i+1]||'')))continue
    const atCardLevel=!options||raw[i].search(/\S/)<=raw[card.line-1].search(/\S/)
    const band=s.replace(/[:：]$/,'').trim()
    if(atCardLevel&&bands.has(band)){finish(i);group={label:band,rarity:bands.get(band),line:i+1};continue}
    const list=listPrefix.exec(s)
    const title=s.slice(list?.[0].length||0)
    const alternative=card&&(choice.test(title)||title.startsWith('当'))
    const label=bodyLabel.test(s)||alternative
    // A bare 能力 or 状态 can be the card's type, but 能力：朝气
    // always opens a separate entry, as does a category after the fee.
    const typeLine=card&&!hasCost&&type.test(s)
    const typed=!typeLine&&declaration(title)
    const declared=typed?.kind==='cards'?typed.value:/^###\s+(.+)$/.exec(s)?.[1]
    if(heading||newSection.test(s)||typed?.kind&&typed.kind!=='cards'||!label&&/[:：]$/.test(s))group=null
    if(newSection.test(s)){finish(i);continue}
    const gap=lines[i+1]===''&&!ignored[i+1]&&(!i||!lines[i-1]||bands.has(lines[i-1].replace(/[:：]$/,'')))?2:1
    const meta=ignored[i+gap]?'':unit(lines[i+gap]||''),comma=meta.search(/[，,]/)
    if(/^(?:初始\s*(?:血量|金币|生命|费用|能量|FP)|选项\s*1\s*[-－—–.．、)）]|分支\s*[1一]\s*[:：])/i.test(meta)&&
       !/^(?:\/\/|选项|效果|描述|初始|获得|造成)/.test(s)){
      finish(i)
      group=null
    }
    // A price on a rank-first line belongs to this header, not to a tag.
    // Keep the old multi-line tag form (including custom tags) separate.
    const hasPrice=/(?:^|[,，])[^,，:：]*(?:\d|X)\s*费/i.test(meta)
    const tagged=comma>0&&rarity.test(meta.slice(0,comma).trim())&&!hasPrice
    const after=ignored[i+gap+1]?'':unit(lines[i+gap+1]||'')
    const candidate=tagged?null:compactStart(s,meta,after,group)
    // A cost within an option is not a new entry. A later unindented
    // title with its own fee AND type can end the preceding effect list.
    // "打击 / 1费 攻击" can itself start the next card. Never promote
    // a previous card's last keyword to a title on this weak signal alone.
    // While the previous price is missing, a loose word before the fee
    // may be a tag. Only a complete, explicitly ranked header can restart.
    const independent=!card||hasCost||declared||candidate?.fields.type&&candidate.fields.rarity&&!candidate.inherited&&!type.test(s)&&!note.test(s)
    const tagAllowed=!card||declared||!candidate?.tag&&!(candidate?.headerLines.length===2&&note.test(s))
    const short=candidate&&independent&&tagAllowed&&atCardLevel&&(!options||candidate.fields.type)?candidate:null
    const basic=short&&(s==='打击'&&/^攻击牌?$/.test(short.fields.type)||s==='防御'&&/^技能牌?$/.test(short.fields.type))
    const optionLabel=options&&/^[甲乙丙丁戊己庚辛壬癸A-HＡ-Ｈa-hａ-ｈ]$/.test(s)
    const name=optionLabel?null:basic?s:(tagged&&atCardLevel||short)&&nameOf(declared||(short?.unplayable?s.replace(/[:：]$/,''):s),true)
    // A partly written title + metadata + field is already a boundary,
    // even though it is not yet safe to create another candidate.
    const partialMeta=type.test(meta)||rankLine.test(meta)||typeField.test(meta)||feeField.test(meta)||hasPrice||
      /^(?:初始|普通|稀有|罕见|远古|先古|白卡|蓝卡|金卡)[·/、／](?:攻击|技能|能力)牌?$/.test(meta)
    if(card&&!name&&!options&&hasCost&&partialMeta&&!note.test(s)&&nameOf(s)&&
       lines.slice(i+gap+1,i+gap+5).some(v=>classLine.test(v)||rankField.test(v)||typeField.test(v)||feeField.test(v))){
      finish(i)
      continue
    }
    if(!s||!(name&&(declared||short?.unplayable))&&(boundary.test(s)||typed||!options&&!alternative&&list||!label&&/[:：]$/.test(s))){
      finish(i)
      continue
    }
    // Split on the signature even while the next card's fee is still being
    // typed. Otherwise its class name could be borrowed by the previous card.
    if(name){
      finish(i)
      packed=short||null
      header=(packed?.headerLines||[1]).map(n=>n+gap-1)
      card={name,kind:'cards',line:i+1,start,end}
    }else if(card){
      card.end=end
      if(cost.test(unit(s))||/^\d+\s*FP$/i.test(unit(s)))hasCost=true
      if(label)options=true
    }
  }
  finish(lines.length)
  return cards
}
