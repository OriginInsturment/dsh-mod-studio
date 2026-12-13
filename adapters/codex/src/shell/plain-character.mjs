import {declaration,listPrefix} from './plain-card.mjs'

const stat=/^(?:初始\s*(血量|生命值?|金币|能量|FP)|((?:能量|法力)上限|初始\s*费用))(?:\s*[:：])?\s*(\d+(?:\s*\/\s*\d+)?)$/i
const reserved=/^(?:角色|人物|主手|副手|主副手|装备|奖励|属性|补正|异常值|说明|示例|备注|例如|注释?|设计|名称|描述|效果|选项|类型|费用|初始|数值|卡牌|标题|机制|附魔|状态|类名|英文名)$/
const instruction=/示例|备注|注释|^(?:初始\s*(?:血量|生命|金币|能量|FP)|每回合|获得|造成|抽取?|增加|减少|失去|回复|如果|当你|受.+影响|提到|提及)/i
const mechanism=/^([\p{L}·]{1,16}机制(?:与[\p{L}]{1,12})?)\s*[:：]?$/u
const threshold=/^异常值(?:\s*[:：])?\s*\d+(?:\s*[/／]\s*\d+)*(?:\s*\+\s*[（(]\s*\d+(?:\.\d+)?\s*[%％]\s*[)）])?(?:(?:\s*[,，])?\s*每回合.+)?[。.]?$/
const enchantments=/^附魔\s*[:：]?$/

function nameOf(s){
  if(!/^\p{L}[\p{L}\p{M}\p{N}·'’-]{0,31}$/u.test(s)||reserved.test(s)||instruction.test(s)||declaration(s))return
  return s
}

// Only a name followed by both literal stats opens a character section.
// Ignore blank lines, but never bridge an excluded line or an unknown field.
function character(lines,from){
  if(lines[from+1]!==''&&!lines[from+1]?.startsWith('初始'))return
  const name=nameOf(lines[from].replace(/^(?:姓名|角色名|角色名称)\s*[:：]\s*/,''))
  if(!name||mechanism.test(name))return
  const fields={name},notes=[],seen=new Set()
  let to=from
  for(let i=from+1;i<lines.length;i++){
    if(lines[i]==='')continue
    const m=stat.exec(lines[i])
    if(!m)break
    const label=m[1]?.toUpperCase()||m[2].replace(/\s+/g,''),value=m[3]
    const key=label==='金币'?'startingGold':/^(血量|生命)/.test(label)?'maxHp':label
    if(seen.has(key))return
    seen.add(key)
    if(m[2]||key==='能量'||key==='FP')notes.push(label+' '+value)
    else if(!value.includes('/'))fields[key]=value
    to=i
  }
  if(fields.maxHp&&fields.startingGold)return {kind:'character',name,from,to,fields,notes}
}

function boundary(s,next){
  return /^(?:#|\*\*|__|\||【|\[|>|事件链|---)/.test(s)||listPrefix.test(s)||declaration(s)||
    /^(?:初始|基础|普通|常见|罕见|稀有|远古|事件|衍生|状态|诅咒|任务)\s*[,，]/.test(next)
}

function definition(s){
  const m=/^(\p{L}[\p{L}\p{M}\p{N}·'’-]{0,31})(?:\s*[:：]\s*|\s+)(.+)$/u.exec(s)
  if(m&&nameOf(m[1])&&/\p{L}/u.test(m[2]))return {name:m[1],description:m[2]}
}

// Ranges are inclusive physical lines. Match trimmed text, but preserve the
// source layout in multi-line descriptions and leave excerpt slicing to the caller.
export function characterSections(raw){
  const lines=raw.map(s=>s===null?null:s.trim())
  const rows=[]
  let section
  for(let i=0;i<lines.length;i++){
    const s=lines[i]
    if(s===null){section=null;continue}
    if(!s)continue
    const hero=character(lines,i)
    if(hero){
      rows.push(hero)
      i=hero.to
      section='character'
      continue
    }
    if(!section)continue
    if(enchantments.test(s)){section='enchantments';continue}
    if(boundary(s,lines[i+1])){section=null;continue}
    const heading=mechanism.exec(s)
    if(heading&&!instruction.test(s)){
      rows.push({kind:'mechanism',name:heading[1],from:i,to:i})
      section=heading[1].startsWith('异常')?'powers':'mechanism'
      continue
    }
    const last=rows.at(-1)
    if(section==='powers'||section==='enchantments'){
      if(/^(?:作者|版本|设计说明|下一篇|参考|附录|示例)(?:\s|[:：]|$)/.test(s)){section=null;continue}
      const fields=definition(s)
      if(fields&&section==='enchantments'){
        rows.push({kind:section,name:fields.name,from:i,to:i,fields})
        continue
      }
      if(section==='enchantments'&&!lines[i-1]&&!s.startsWith('//')){section=null;continue}
      // A spaced sentence under an anomaly heading is not by itself a status.
      if(fields&&threshold.test(lines[i+1])){
        const from=i++
        if(/^不?受.+影响[。.]?$/.test(lines[i+1]))i++
        fields.description+='\n'+raw.slice(from+1,i+1).join('\n')
        rows.push({kind:section,name:fields.name,from,to:i,fields})
        continue
      }
    }
    if(last.kind==='mechanism'&&section!=='enchantments')last.to=i
  }
  return rows
}
