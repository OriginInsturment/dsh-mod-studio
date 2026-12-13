// The first pass handles simple actions. This second pass is only for
// pending plain cards. It never executes document expressions or creates
// custom effects. Unknown clauses preserve the entire authored description.
const narrow=s=>s.replace(/[！-～]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0))
const amount=n=>Number.isSafeInteger(+n)&&+n>=0&&+n<=2147483647
const tag=/^(?:加速|穿刺|霸体|术式|追加攻击|(?:厚重|冲击|锋利)\s*(?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|I{1,3}|IV|V|VI{1,3}|IX|X|\d+))$/
const fork=/^(?:选项|选择|二选一|任选|或者|否则|或|改为|分支|[A-Za-z][.、:])/
const condition=/^(?:若|当|如果|除非|只有|受到|每当|每次|本回合|每回合|下回合|回合|战斗|打出时|使用时|触发|额外|重复|在.+时)/
const targeted=/^对\s*(所有敌人|全体敌人|一名敌人|一个敌人|敌人)\s*(?=造成)/
const simple={damage:'伤害',block:'格挡',draw:'抽牌',energy:'能量'}
const upgrade=/^(\d+)\s*(?:[-=]>|→|⇒)\s*(\d+)(点|张)?$/

function split(line){
  // Only split at top level. A comma in an upgrade or formula is not a
  // clause separator. Unbalanced/truncated text is not a closed statement.
  if(line.length>1024||/[,;、]$|并且?$/.test(line))return []
  let depth=0,from=0
  const list=[]
  for(let i=0;i<line.length;i++){
    if(line[i]==='(')depth++
    if(line[i]===')'&&--depth<0)return []
    if(depth)continue
    const sep=/[,;、。]/.test(line[i])?1:line[i]==='并'?(line[i+1]==='且'?2:1):
      line[i]==='和'&&/^(?:抽|获得|造成|\d+点削韧)/.test(line.slice(i+1))?1:0
    if(sep){
      const part=line.slice(from,i).trim()
      if(!part&&line[i]==='并'&&from>0&&/[,;、]/.test(line[from-1])){
        i+=sep-1
        from=i+1
        continue
      }
      if(!part)return []
      list.push(part)
      i+=sep-1
      from=i+1
    }
  }
  if(depth)return []
  if(line.slice(from).trim())list.push(line.slice(from).trim())
  else if(!line.endsWith('。'))return []
  return list
}

function readPart(part){
  if(tag.test(part))return {label:'标签 · '+part}
  if(fork.test(part))return {hint:'选项或替代效果'}
  if(condition.test(part))return {hint:'触发条件或时机'}
  const suffix=/\(\s*\+\s*:\s*(\d+)\s*(?:[-=]>|→|⇒)\s*(\d+)\s*\)$/.exec(part)
  const base=suffix?part.slice(0,suffix.index).trimEnd():part
  const state=/^(?:给予|施加|获得)\s*(\d+)\s*(?:层\s*-?\s*|-\s*)([\p{L}·-]{1,24})$/u.exec(base)
  if(state&&amount(state[1])&&!/格挡|能量/.test(state[2]))
    return {hint:'状态 · '+state[2]+' × '+state[1]+'（按原文核对对象）'}
  if(/^\d+\s*点削韧$/.test(base))return {hint:'削韧 · '+base}
  const resource=/^(?:引力|耗力|聚量)\s*(\d+)$/.exec(base)
  if(resource&&amount(resource[1])&&(!suffix||suffix[1]===resource[1]&&amount(suffix[2])))
    return {label:'资源标记 · '+base+(suffix?' → '+suffix[2]:''),quantity:+resource[1]}
  const scope=targeted.exec(base)
  const body=scope?base.slice(scope[0].length):base
  const target=scope?(/所有|全体/.test(scope[1])?'AllEnemies':'AnyEnemy'):null
  const hit=/^造成\s*(\d+)\s*(?:[x×]\s*(\d+)\s*)?点?\s*伤害(?:\s*(\d+)\s*次)?$/i.exec(body)
  const guard=/^获得\s*(\d+)\s*(?:点\s*-?\s*)?格挡$/.exec(body)
  const draw=/^抽(?:取)?\s*(\d+)\s*张\s*(?:卡牌?|牌)$/.exec(body)
  const energy=/^获得\s*(\d+)\s*点?\s*能量$/.exec(body)
  const n=(hit||guard||draw||energy)?.[1]
  if(n===undefined||!amount(n))return {hint:'保留原文'}
  const key=hit?'damage':guard?'block':draw?'draw':'energy'
  const fields={[key]:+n}
  if(hit){
    if(hit[2]&&hit[3])return {hint:'次数需核对'}
    const times=hit[2]||hit[3]
    if(times){
      if(!amount(times)||+times<1)return {hint:'次数需核对'}
      fields.hits=+times
    }
  }
  if(suffix){
    if(+suffix[1]!==+n||fields.hits===+n||!amount(suffix[2]))return {hint:'升级对象需核对'}
    fields['upgrade'+key[0].toUpperCase()+key.slice(1)]=+suffix[2]
  }
  const label=(target==='AllEnemies'?'全体敌人 · ':target?'单个敌人 · ':'')+
    simple[key]+' '+n+(draw?' 张':' 点')+(fields.hits?' × '+fields.hits+' 次':'')+(suffix?' → '+suffix[2]:'')
  return {fields,label,target}
}

export const upgradeOnly=card=>/[（(]\s*升级(?:(?:后|时|版|效果|才)[^()（）]*)?\s*[）)]/.test(card.excerpt.split('\n',1)[0])

export function reviewEffects(card,audit,values){
  const raw=card.excerpt.split('\n')
  if(upgradeOnly(card)){
    for(const k of Object.keys(values))if(!['description','className'].includes(k))delete values[k]
    return {checks:['标题指向升级后的版本，未将其数值当作基础值。']}
  }
  const evidence=[],proposed={},modifiers=new Set()
  const standalone=audit.loose.length===1&&audit.loose[0]&&upgrade.exec(narrow(audit.loose[0]))
  let appliedLine
  let safe=true,subject,choice=false
  if(audit.noUpgrade&&audit.lines.some(e=>/[（(]\s*[+＋]/.test(e.raw)))safe=false
  for(const {raw:line,line:index,comment} of audit.lines){
    let text=narrow(line).trim()
    if(!text)continue
    if(text==='//')continue
    if(text.startsWith('//')){safe=false;continue}
    if(comment||text.includes('//'))safe=false
    text=text.split('//',1)[0].trim().replace(/^(?:效果|描述)\s*:\s*/,'')
    if(!text)continue
    if(fork.test(text))choice=true
    if(standalone&&index===audit.lines.at(-1).line)text=text.replace(/,$/,'')
    const parts=split(text)
    if(!parts.length)safe=false
    const labels=[]
    for(const part of parts){
      const {hint,label,fields,target,quantity}=readPart(part)
      if(hint||choice)safe=false
      labels.push(choice?'备选效果':hint||label)
      if(!fields&&label){
        if(quantity!=null)modifiers.add(quantity)
        else{
          for(const n of part.matchAll(/\d+/g))modifiers.add(+n[0])
          const roman=/(?:厚重|冲击|锋利)\s*([IVX]+)$/.exec(part.normalize('NFKC'))
          if(roman)modifiers.add(['','I','II','III','IV','V','VI','VII','VIII','IX','X'].indexOf(roman[1]))
        }
      }
      if(!fields)continue
      if(Object.keys(fields).some(k=>Object.hasOwn(proposed,k)))safe=false
      Object.assign(proposed,fields)
      if(target)subject=target
    }
    evidence.push({line:card.line+index,excerpt:raw[index],summary:[...new Set(labels)].join(' · ')||'保留原文'})
  }
  const hasAction=Object.keys(simple).some(k=>Object.hasOwn(proposed,k))
  if(audit.loose.length){
    // A standalone upgrade is scoped to the entire card. Equal amounts
    // on other fields (including hit counts) make its meaning ambiguous.
    if(!standalone||audit.noUpgrade||Object.keys(proposed).some(k=>k.startsWith('upgrade')))safe=false
    else{
      const [,from,to,unit]=standalone
      const matches=Object.keys(proposed).filter(k=>proposed[k]===+from)
      const [key]=matches
      if(matches.length!==1||!Object.hasOwn(simple,key)||modifiers.has(+from)||!amount(to)||
         !unit&&[values.cost,audit.fpCost].some(x=>Number(x)===+from)||
         unit&&unit!==(key==='draw'?'张':'点'))safe=false
      else{
        proposed['upgrade'+key[0].toUpperCase()+key.slice(1)]=+to
        const i=raw.findIndex(s=>/^[／/]{2}\s*升级/.test(s.trim()))
        if(i>0)appliedLine={line:card.line+i,excerpt:raw[i],summary:simple[key]+'升级 · '+from+' → '+to}
      }
    }
  }
  const canUse=safe&&hasAction&&
    (proposed.damage===undefined||subject||values.type==='Attack')
  if(canUse){
    if(subject)proposed.target=subject
    Object.assign(values,proposed)
    if(appliedLine)evidence.push(appliedLine)
    return {evidence}
  }
  return {evidence,checks:hasAction||choice?['仅拆分原句，存在条件、分支或未确认的数值关系，不自动填入。']:[]}
}
