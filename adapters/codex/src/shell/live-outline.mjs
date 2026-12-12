import {names} from './design-model.mjs'

// Navigation is deliberately separate from the preset parser: no generated
// names, effect parsing, class-name deduplication or AI requests while typing.
const kinds=new Map()
for(const [kind,label] of Object.entries(names)){
  for(const key of [label,label+'设计',kind.toLowerCase(),kind.replace(/s$/,'')])kinds.set(key,kind)
}
for(const [label,kind] of Object.entries({
  人物:'character',characters:'character',卡:'cards',能力:'powers',buff:'powers',debuff:'powers',
  enchant:'enchantments',mechanisms:'mechanism',ancients:'ancient',monsters:'monster',orbs:'orb',
  'monster rule':'monsterRule','monster rules':'monsterRule'
}))kinds.set(label,kind)

const nameKey=/^(?:名称|名字|标题|卡名|(?:卡牌|角色|状态|遗物|药水|事件|附魔|机制|先古|怪物|充能球)名(?:称)?|name|title)$/i
const notes=/^(?:设计|总览|设计总览|设计目标|内容范围|设计约束|验收|说明|备注|备忘|注意|注意事项|参考|废案|其他|附录|示例|notes)$/i
const fields=new Set((
  '描述 效果 作用 升级 升级后 升级效果 费用 费 类型 稀有度 '+
  '类名 英文名 目标 关键词 关键字 卡池 风味 风味文本 触发 时机 数值 数量 章节 幕 故事 选项 生命 最大生命 金币 初始金币 性别 颜色 使用方式 '+
  '状态类型 叠层方式 实例类型 额外文本 显示数值 触发条件 执行时机 规则 影响对象 例外与限制 关联内容 出现条件 出现率与次数 选项池与权重 遗物奖励 '+
  '首次对话 再次对话 角色专属对话 遭遇与章节 生命与进阶 招式与伤害 行动循环 关联规则 被动时机 被动效果与数值 激发效果与数值 集中影响 引导来源 加入随机球池 '+
  'description type rarity cost target class classname effect effects text upgrade keywords pool'
).split(' '))
const isField=value=>fields.has(clean(value).toLowerCase().replaceAll(' ',''))
const listPrefix=/^(?:[-+*•]\s+|(?:\d+|[一二三四五六七八九十百]+)[.．、)）]\s*|[（(][\d一二三四五六七八九十百]+[）)]\s*)/
const clean=s=>s.trim().replace(/^(?:\*{1,3}|__|\x60)|(?:\*{1,3}|__|\x60)$/g,'').trim()
const kindOf=label=>kinds.get(clean(label).toLowerCase())

function titleOf(value){
  // Keep the original spelling as one contiguous slice, even for imported text.
  const part=value.trim().slice(0,256).split(/[:：|，,；;（(]|\s[-—–]\s/,1)[0]
  const first=part.match(/^(?:\*\*|__)(.{1,96}?)(?:\*\*|__)/)
  const name=clean(first?first[1]:part)
  if(name.length>96||!/[\p{L}\p{N}]/u.test(name)||/[。！？]/.test(name))return ''
  if(nameKey.test(name)||isField(name)||notes.test(name))return ''
  return name
}

function declaration(text){
  const bracket=/^[【[]([^】\]]{1,24})[】\]]\s*[:：]?\s*/.exec(text)
  const prefix=bracket||/^([^:：|/—–-]{1,24})\s*[:：|/—–-]\s*/.exec(text)
  const key=prefix?prefix[1]:text
  const kind=kindOf(key)
  if(kind||nameKey.test(clean(key)))return {kind,value:prefix?text.slice(prefix[0].length):''}
  return null
}

export function liveOutline(doc){
  if(!doc?.id||doc.category!=='设计'||doc.referenceOnly||typeof doc.content!=='string')return []
  const text=doc.content.replaceAll('\r\n','\n')
  const lines=text.split('\n')
  const word=/^docx$/i.test(doc.format)||/\.docx$/i.test(doc.sourcePath)
  const rows=[]
  let kind,level=0,fence,column=-1,entry,offset=0,line=0,gap=false,headingEnd,fieldList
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
    if(word&&!fence){
      while(lines[i+1]?.startsWith(' |')){
        end+=1+lines[++i].length
        if(lines[i].trim()==='|')break
      }
    }
    offset=end+1
    const s=text.slice(start,end).trim()
    if(fence){
      if(s.startsWith(fence)&&!s.replace(fence[0]==='~'?/^~+/:/^\x60+/,'').trim())fence=null
      continue
    }
    fence=/^(?:\x60{3,}|~{3,})/.exec(s)?.[0]
    if(fence){column=-1;finish();continue}
    if(!s){column=-1;gap=true;continue}

    const heading=/^(#{1,6})(?:\s+|$)/.exec(s)
    if(kind&&!heading&&s.includes('|')){
      const cells=s.replace(/^\||\|$/g,'').split(/(?<!\\)\|/)
      if(column>=0){
        begin(titleOf(cells[column]||''),start,end)
        finish()
        continue
      }
      column=cells.findIndex(cell=>nameKey.test(clean(cell)))
      if(column>=0){finish();continue}
    }else column=-1

    const depth=heading?.[1].length||0
    const body=heading?s.slice(heading[0].length).replace(/\s#+$/,'').trimEnd():s
    const list=listPrefix.exec(body)
    const title=body.slice(list?.[0].length||0)
    const typed=declaration(title)
    const label=title.split(/[:：]/,1)[0]
    const field=isField(label)
    const repeatsHeading=entry&&headingEnd!=null&&!heading&&typed&&!typed.kind&&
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
    }else if(typed?.kind){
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
  return rows
}
