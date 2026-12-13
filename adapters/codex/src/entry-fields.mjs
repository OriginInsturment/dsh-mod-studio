import {parseClass} from './entry-csharp.mjs'
import {readLocales,encodeLocale} from './entry-locales.mjs'

const labels={
  StartingHp:'初始生命',StartingGold:'初始金币',MaxEnergy:'最大能量',
  Cost:'费用',Type:'类型',Rarity:'稀有度',Damage:'基础伤害',Block:'基础格挡',
  UpgradeDamage:'升级后伤害（最终值）',UpgradeBlock:'升级后格挡（最终值）',
  MaxStacks:'层数上限',InitialStacks:'初始层数',MaxAmount:'数量上限',InitialAmount:'初始数量',StackType:'叠加方式',
  Usage:'使用时机',Target:'使用目标',BonusDamage:'额外伤害',BonusBlock:'额外格挡',BonusAmount:'附魔加成',
  OptionWeight:'选项权重',MinInitialHp:'初始生命下限',MaxInitialHp:'初始生命上限',NormalHp:'普通生命',AscensionHp:'进阶生命',
  PassiveVal:'被动数值',EvokeVal:'激发数值',DefaultValue:'默认值'
}
const choices={
  cards:{Type:['Attack','Skill','Power'],Rarity:['Basic','Common','Uncommon','Rare','Event','Ancient','Token'],
    Target:['AnyEnemy','AllEnemies','RandomEnemy','AnyAlly','AllAllies','AnyPlayer','Self','None','TargetedNoCreature','Osty']},
  powers:{Type:['Buff','Debuff'],StackType:['Counter','Single']},
  potions:{Usage:['CombatOnly','AnyTime'],Target:['Self','AnyEnemy','AllEnemies','AnyAlly','None']},
  relics:{Rarity:['Starter','Common','Uncommon','Rare','Shop','Event']}
}
function valid(row,value){
  if(row.options)return row.options.includes(value)
  const min=['StartingHp','MinInitialHp','MaxInitialHp','NormalHp','AscensionHp','OptionWeight','MaxAmount','MaxStacks'].includes(row.key)?1:0
  const max=row.key==='Cost'?99:99999
  return Number.isSafeInteger(value)&&value>=min&&value<=max
}
function error(reason){
  return {rows:[],warnings:[reason]}
}
function pathOK(file){
  return typeof file==='string'&&file.split('/').every(part=>part&&!/[\\:\0]|[. ]$/.test(part))
}

function csharpRows(rows,ref){
  const out=new Map()
  for(const r of rows){
    const options=choices[ref.kind]?.[r.key]
    const suffix=r.key.split('.').at(-1)
    const label=r.key.startsWith('Power.')?suffix+' · 基础数值':
      r.key.startsWith('UpgradePower.')?suffix+' · 升级后数值（最终值）':
      labels[r.key]||r.key.replace('.'+suffix,{'Block':' · 获得格挡','GoldCost':' · 金币代价','Heal':' · 回复'}[suffix]||'.'+suffix)
    const row={...r,label,type:options?'select':'number',file:ref.file,...(options?{options:[...options]}:{})}
    if(out.has(r.key))row.reason='同一作用域中有多个候选。'
    else if(!valid(row,r.value))row.reason='共享值、计算表达式、类型不明或超出安全范围。'
    if(row.reason)row.value=null
    out.set(r.key,row)
  }
  for(const key of ['Damage','Block',...[...out.keys()].filter(k=>k.startsWith('Power.'))]){
    const base=out.get(key),up=out.get('Upgrade'+key)
    if(!up)continue
    if(!base||base.reason||up.reason||!valid(up,up.value+base.value)){
      up.value=null
      up.reason='不能证明升级为单一固定增量。'
      if(base)base.reason='不能单独确认升级关系。'
    }else{
      up.base=key
      up.delta=up.value
      up.value+=base.value
      up.label+=' · 当前 +'+up.delta
    }
  }
  return [...out.values()]
}
const bounds=[['MinInitialHp','MaxInitialHp'],['InitialStacks','MaxStacks'],['InitialAmount','MaxAmount']]
async function scan({files,ref,modId}){
  const term=['keywords','tips'].includes(ref?.kind)
  if(!ref||!files||(!term||ref.file)&&(!pathOK(ref.file)||!Object.hasOwn(files,ref.file))||Object.keys(files).some(k=>!pathOK(k)||
    typeof files[k]!=='string'||files[k].length>2**21||files[k].includes('\0')||!files[k].isWellFormed())||
    new Set(Object.keys(files).map(k=>k.toLowerCase())).size!==Object.keys(files).length)
    return error('需要完整、唯一的工程内相对路径和有效源码。')
  const rows=[],warnings=[]
  let result
  if(ref.kind==='mechanism'&&(!Array.isArray(ref.files)||!ref.files.includes(ref.file)))return error('需要明确选择已关联的主实现。')
  if(!term){
    if(!ref.file.endsWith('.cs')||typeof ref.className!=='string'||!ref.className)return error('只能修改类型明确的 C# 源码。')
    const bases=ref.kind==='cards'?ref.baseFiles??[]:[]
    if(!Array.isArray(bases)||bases.some(p=>typeof p!=='string'||p===ref.file||!p.endsWith('.cs')||!Object.hasOwn(files,p))||
      new Set(bases).size!==bases.length)return error('卡牌继承链缺失或存在循环。')
    result=await parseClass(files[ref.file],ref,bases.map(p=>files[p]))
    if(result.error)return error(result.error)
    // A project-local shadow of a framework type may be invisible in the
    // selected syntax tree. The host scan's negative result takes priority.
    if(ref.kind==='cards'&&ref.unverifiedParent)result={rows:[],model:'',ns:result.ns}
    if(result.warning)warnings.push(result.warning)
    rows.push(...csharpRows(result.rows,ref))
  }
  try{
    const local=readLocales({ref,files,modId,model:result?.model,namespace:result?.ns})
    if(term&&(!local.length||ref.file&&!ref.file.endsWith('.cs')&&!local.some(row=>row.file===ref.file)))return error('未确认本 Mod 的唯一词条定义。')
    rows.push(...local)
  }catch{return error('语言文件解析失败、键重复或存在不同来源的同名键。')}
  for(const [low,high] of bounds){
    const a=rows.find(row=>row.key===low),b=rows.find(row=>row.key===high)
    if(a&&b&&(a.reason||b.reason||a.value>b.value))a.reason=b.reason='上下限关系不明确或下限超过上限。'
  }
  if(!rows.length)warnings.push('当前实现没有可安全定位的独立表单字段。请在对应内容的「内嵌源码」中核对公式和回调。')
  if(rows.some(r=>!r.locale)&&rows.some(r=>r.locale))warnings.push('数值与文案独立修改，请核对是否一致。')
  return {rows,warnings}
}
export async function inspectFields(input){
  const {rows,warnings}=await scan(input)
  return {fields:rows.map(({key,label,value,type,options,file,line,reason})=>({
    key,label,value,type,file,line,...(options?{options}:{}),...(reason?{readOnly:true,reason}:{})
  })),warnings}
}

export async function patchFields({ref,files,values,modId}){
  if(!values||![Object.prototype,null].includes(Object.getPrototypeOf(values)))throw Error('请仅提交字段键与新值。')
  const before=await scan({ref,files,modId})
  const rows=new Map(before.rows.map(r=>[r.key,r]))
  for(const key of Object.keys(values)){
    const row=rows.get(key)
    if(!row||row.reason)throw Error(row?.reason||before.warnings[0]||'字段未知或只读。')
    if(!row.locale&&!valid(row,values[key]))throw Error(row.label+'：数值、类型或枚举无效。')
  }
  const changes=new Map(),expected=new Map(),warnings=[]
  for(const row of rows.values()){
    const {file,start,end,key}=row
    let value=Object.hasOwn(values,key)?values[key]:row.value
    let raw=value
    if(row.base){
      const base=Object.hasOwn(values,row.base)?values[row.base]:rows.get(row.base).value
      if(!Object.hasOwn(values,key))value=base+row.delta
      raw=value-base
      if(!valid(row,value)||!valid(row,raw))throw Error('升级最终值或增量超出安全范围。')
      if(value!==row.value||raw!==row.delta)warnings.push(row.label+'：'+row.value+' → '+value+'，增量 +'+row.delta+' → +'+raw)
    }
    expected.set(key,value)
    if(raw===(row.delta??row.value))continue
    const text=row.locale?encodeLocale(row,value):String(raw)+row.suffix
    if(!changes.has(file))changes.set(file,[])
    changes.get(file).push({start,end,text})
  }
  if(!changes.size)throw Error('没有实际变化。')
  const candidate={...files}
  for(const [file,edits] of changes){
    let boundary=files[file].length
    for(const {start,end,text} of edits.sort((a,b)=>b.start-a.start)){
      if(!(0<=start&&start<end&&end<=boundary))throw Error('字段位置重叠或越界。')
      candidate[file]=candidate[file].slice(0,start)+text+candidate[file].slice(end)
      boundary=start
    }
  }
  const after=await scan({ref,files:candidate,modId})
  if(after.rows.length!==rows.size||after.rows.some(row=>{
    const prior=rows.get(row.key)
    return !prior||prior.reason!==row.reason||prior.type!==row.type||prior.file!==row.file||prior.line!==row.line||
      expected.get(row.key)!==row.value
  }))throw Error('候选字段、范围或作用域复验失败。')
  return {files:candidate,warnings}
}
