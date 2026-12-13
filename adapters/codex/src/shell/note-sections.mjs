import {declaration,listPrefix} from './plain-card.mjs'

const groups=new Map([
  ['状态','powers'],['附魔','enchantments'],
  ...['词条','通用词条','术式类型','基础咒印','器具基础类型'].map(s=>[s,'词条']),
  ...['器具池','普通器具','进阶器具','特殊魔器','特殊神器','魔剑','神剑','理剑'].map(s=>[s,'器具'])
])
const relic=/^(基础|初始|升级|普通|罕见|稀有)遗物$|^初始遗物升级$/
const system=/^第\s*[一二三四五六七八九十百\d]+\s*体系机制$/
const example=/^(?:示例|样例|范例|示范|例子|例如|代码示例|examples?)\s*(?:[:：]|$)/i
const labels=new Set((
  '版本 作者 日期 来源 参考 说明 设计说明 描述 效果 作用 规则 备注 注 注释 例 例如 示例 附录 下一篇 '+
  '设计 总览 其他 设定 正文 附属 特殊附属 名称 标题 类名 英文名 选项 奖励 类型 稀有度 费用 目标 数值 数量 '+
  '卡池 卡组 类目 卡牌 道具 机制 体系 资源 关键词 关键字 额外文本 状态类型 叠层方式 实例类型 显示数值 '+
  '属性 攻击 攻击力 防御 防御力 技能 伤害 格挡 耐久 生命 金币 颜色 主手 副手 装备 补正 '+
  '初始 基础 普通 常见 罕见 稀有 升级 远古 先古 诅咒 任务 衍生 待定 未定 暂无 '+
  'author version name title class classname description type cost rarity effect target color enabled'
).split(' '))
const instruction=/示例|范例|注释|提到|提及|^(?:例如|这里|注意|备忘|如果|当你|每回合|每次|回合开始|回合结束|获得|失去|抽取?|造成|增加|减少|回复)/
const cardRank=/^(?:初始|基础|普通|常见|罕见|稀有|远古|先古|事件|衍生|状态|诅咒|任务|白|蓝|金)(?:卡牌?|牌|卡组)?(?:\s*[,，]|$)/
const meta=/^(?:初始\s*(?:血量|生命|金币|能量|FP)|(?:攻击|防御|技能|能力)牌$|(?:\d+|X)\s*(?:费(?:\s*[,，]?\s*\d+\s*FP)?|FP)\s*[,，]?$)/i
const caption=s=>s.replace(/(?:^|\s)\/\/.*$/,'').trimEnd()

function reserved(s){
  return labels.has(s.toLowerCase())||relic.test(s)||example.test(s)||cardRank.test(s)||meta.test(s)||declaration(s)||
    /^第.+体系|(?:机制|卡组|事件链)$/.test(s)
}

function validName(s,subtype){
  if(groups.has(s)&&!(subtype==='词条'&&groups.get(s)==='器具'))return false
  // A field label isn't a title, but an ordinary sentence may end with it.
  return /^\p{L}[\p{L}\p{M}\p{N}·'’＆&－-]{0,31}$/u.test(s)&&!reserved(s)&&
    !instruction.test(s)&&!/(?:类型|档位|上限|数量)$/.test(s)
}

function heading(s){
  const match=/^([^:：]{1,24})[:：]\s*(.*)$/.exec(s)
  if(!match)return
  const label=match[1].trimEnd(),name=match[2]
  const rank=relic.exec(label)
  if(rank)return {kind:'relics',name,rarity:rank[1]}
  if(system.test(label))return {kind:'mechanism',name}
  const group=groups.get(label)
  if(group&&!name)return group==='词条'||group==='器具'?{kind:'mechanism',subtype:group}:{kind:group}
}

export function noteHeading(s){
  return typeof s==='string'&&!!heading(caption(s).trimStart())
}

function description(s,next){
  if(!s||listPrefix.test(s)||groups.has(s)||reserved(s))return false
  if(meta.test(next)||cardRank.test(next)&&/[,，]/.test(next))return false
  if(/^(?:#|\*\*|__|\||【|\[|>|---|\/\/|~~~|\x60|示例|例如|备注|说明|作者|版本|下一篇|这里|注意)|^[^:：]{1,24}[:：]|提到|提及/.test(s))return false
  return /\p{L}/u.test(s)
}

// Inline declarations are evidence even without a description. Grouped
// relics must have a complete paragraph; never borrow across a blank or mask.
function relicRow(raw,lines,from,name,rank,inline){
  if(!validName(name))return
  let to=from
  while(description(lines[to+1],lines[to+2]))to++
  if(!inline&&to===from)return
  const fields={name}
  if(['初始','普通','罕见','稀有'].includes(rank))fields.rarity=rank
  if(to>from)fields.description=raw.slice(from+1,to+1).map(caption).join('\n').trim()
  return {kind:'relics',name,from,to,fields}
}

function definition(s,from,{kind,subtype}){
  const m=/^([^:：]{1,32})[:：]\s*(.+)$/.exec(s)
  if(!m)return
  const name=m[1].trimEnd(),description=m[2]
  if(!validName(name,subtype)||!/\p{Script=Han}/u.test(s)||!/\p{L}/u.test(description))return
  if(/^(?:true$|false$|null$|undefined$|\{|\[|\/\/)/i.test(description))return
  const row={kind,name,from,to:from}
  return subtype?{...row,subtype}:{...row,fields:{name,description}}
}

// Coordinates refer to the caller's physical lines, not a filtered copy.
// Repeated names at different offsets are separate evidence for review.
export function noteSections(raw,embeddedCards=new Map()){
  const lines=raw.map(s=>s===null?null:caption(s).trimStart()),rows=[]
  let group,exampleBlock=false
  for(let i=0;i<lines.length;i++){
    const s=lines[i]
    if(s===null){
      // An equipment definition can grant a separately named card. Resume
      // only the equipment list, never a relic description or a code block.
      if(group?.subtype==='器具'&&embeddedCards.has(i)){
        const end=embeddedCards.get(i)
        let next=end+1
        while(lines[next]==='')next++
        if(/^[^:：]{1,32}[:：].*(?:维持|装备|持有|主手|副手|魔器|神器|特剑|[斩刺钝重]具)/.test(lines[next])){
          i=end
          continue
        }
      }
      group=null;exampleBlock=false;continue
    }
    if(!s){exampleBlock=false;continue}
    if(example.test(s)){exampleBlock=true;group=null}
    if(exampleBlock)continue
    const start=heading(s)
    if(start){
      group=null
      if(!start.name){
        if(start.kind!=='mechanism'||start.subtype)group=start
        continue
      }
      if(!validName(start.name))continue
      if(start.kind==='mechanism')rows.push({kind:start.kind,name:start.name,from:i,to:i})
      else{
        const row=relicRow(raw,lines,i,start.name,start.rarity,true)
        rows.push(row)
        i=row.to
      }
      continue
    }
    if(!group)continue
    if(group.subtype==='器具'&&/^(?:攻击力|防御力|耐久|数值|伤害|数量|效果|类型)\s*[:：]/.test(s))continue
    const row=group.kind==='relics'?relicRow(raw,lines,i,s,group.rarity,false):definition(s,i,group)
    if(!row){group=null;continue}
    rows.push(row)
    i=row.to
  }
  return rows
}
