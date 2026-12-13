import {encodeLocale} from '../entry-locales.mjs'

// A revision belongs to one source card. Only an explicit entry-read field
// can ever grant permission to patch a file; a scan supplies display values.
const choices={
  Type:['Attack','Skill','Power','Status','Curse','Quest'],
  Rarity:['Basic','Common','Uncommon','Rare','Ancient','Event','Token','Status','Curse','Quest'],
  Target:['AnyEnemy','AllEnemies','RandomEnemy','AnyAlly','AllAllies','AnyPlayer','Self','None','TargetedNoCreature','Osty'],
  Appearance:['pool','starter','generated']
}
const list=v=>Array.isArray(v)?v:[]
const numeric=v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Number.isFinite(Number(v))
const finalValue=(base,delta)=>numeric(base)?Number(base)+Number(delta??0):''
const builtins={Damage:'伤害',Block:'格挡',Cards:'抽牌',Energy:'能量'}
const upgradeGuide='在 OnUpgrade 中核对 UpgradeValueBy，增量为升级后最终值减去基础值。'
const starterGuide='核对角色的 StartingDeck / LocalStartingDeck 或 RegisterCharacterStarterCard，避免重复加入。'
const textGuide='核对 localization 下对应语言的 cards.json，保留与动态变量一致的占位符和标签。'

export function revisionFields(card={},fields=[]){
  const original=new Map()
  for(const f of fields){
    const prior=original.get(f.key)
    original.set(f.key,prior?{...prior,readOnly:true,reason:'多个来源对应同一字段，请核对原始定义。'}:f)
  }
  const out=new Map()
  function add(key,label,type,value,guide){
    const f=original.get(key)
    const manual=!f||!!(f.readOnly||f.manual)
    const row={key,label,type,...f,manual,readOnly:false,guide,
      value:f?.value??value??'',reason:f?.reason||''}
    if(Object.hasOwn(choices,key)){
      row.type='select'
      // The form may offer more choices than the current host can patch.
      // Never turn expanded display options into permissions on a second pass.
      row.writeOptions=manual?[]:[...list(f.writeOptions??f.options)]
      row.options=[...new Set([...choices[key],...list(f?.options),row.value])]
    }
    out.set(key,row)
    return row.value
  }
  add('ClassName','类名','text',card.className,'核对类声明、构造函数、类型引用、注册和语言键，勿只改文件名。')
  const languages=new Map()
  for(const f of fields){
    const m=/^(locale:([^:]+):.+)\.(title|description)$/.exec(f.key)
    if(m)languages.set(m[1],m[2])
  }
  for(const [key,label,type,value] of [['Title','名称','text',card.title],['Description','说明','textarea',card.description??card.descriptionPlain]]){
    const suffix=key.toLowerCase()
    if(!languages.size)add(key,label,type,value,textGuide)
    for(const [prefix,lang] of languages){
      const id=prefix+'.'+suffix
      add(id,label+'（'+lang+'）',type,languages.size===1?value:'',textGuide+' 核对 '+id.slice(id.lastIndexOf(':')+1)+'。')
    }
  }
  add('Cost','费用','number',card.cost,'核对卡牌构造函数的 energyCost 和 HasEnergyCostX。')
  add('Type','类型','select',card.type,'核对构造函数的 CardType 与 OnPlay 行为。')
  add('Rarity','稀有度','select',card.rarity,'核对构造函数的 CardRarity 和奖励候选。')
  add('Target','目标','select',card.target,'核对构造函数的 TargetType 与 OnPlay 中实际选取的目标。')
  add('Pool','卡池类','text',card.pools?.length?card.pools.join('、'):card.pool,'核对 [Pool] / [RegisterCard] 及卡池的收录和排除规则。')
  add('CostX','X 费','checkbox',!!card.costX,'核对 HasEnergyCostX、构造费用和 OnPlay 中 X 的实际消耗。')
  add('CostUpgrade','费用增量','number',card.costUpgrade,'核对 OnUpgrade 中的 EnergyCost.UpgradeBy；这里填写增量。')

  const vars=new Map(list(card.dynamicVars).map(v=>[v.name??v.key,v]))
  const powers=new Map(list(card.powers).map(p=>[p.name,p]))
  for(const f of fields){
    const name=/^(?:Upgrade)?Power\.(.+)$/.exec(f.key)?.[1]
    if(name&&!powers.has(name))powers.set(name,{name})
  }
  function delta(name,fallback){
    return Object.hasOwn(card.varUpgrades??{},name)?card.varUpgrades[name]:vars.get(name)?.upgrade??fallback
  }
  function pair(key,name,label,initial,upgrade,guide){
    const base=add(key,'基础'+label,'number',vars.get(name)?.value??initial,guide)
    add('Upgrade'+key,'升级后'+label+'（最终值）','number',finalValue(base,delta(name,upgrade)),upgradeGuide+' '+name)
  }
  const present=(key,value)=>original.has(key)||original.has('Upgrade'+key)||vars.has(key)||!!value
  add('HasAttack','有攻击','checkbox',present('Damage',(card.hasAttack??card.type==='Attack')||card.damage),'核对 CanonicalVars 的 DamageVar 与 OnPlay 的 DamageCmd.Attack。')
  add('Hits','攻击次数','number',card.hits,'核对 OnPlay 的 WithHitCount 或实际执行攻击的循环。')
  add('HasBlock','有格挡','checkbox',present('Block',card.hasBlock||card.block),'核对 GainsBlock、BlockVar 和 OnPlay 中的格挡结算。')
  for(const [key,label] of Object.entries(builtins)){
    pair(key,key,label,card[key.toLowerCase()]??(key==='Cards'?card.draw:null),card['upgrade'+key]??(key==='Cards'?card.upgradeDraw:null),
      '核对 CanonicalVars 的 '+key+'Var 及 OnPlay 中对 DynamicVars.'+key+' 的使用。')
  }
  add('Powers','施加 / 获得状态','rows',[...powers].map(([name,p])=>({key:'Power.'+name,name,target:p.target??'card'})),
    '核对 CanonicalVars 的 PowerVar、OnPlay 的 PowerCmd.Apply 目标和 OnUpgrade 的层数变化。')
  for(const [name,p] of powers)pair('Power.'+name,name,name+' 层数',p.amount,p.upgrade,
    '核对 CanonicalVars 的 PowerVar<'+name+'> 与 OnPlay 的 PowerCmd.Apply。')
  add('SemanticEffects','语义效果','rows',list(card.semanticEffects).map(e=>({
    action:e.action??'',amount:e.amount??'',target:e.target??'',times:e.times??1,...(e.power?{power:e.power}:{})
  })),'逐项核对 OnPlay 中的条件、执行顺序、目标和次数。')
  add('Keywords','卡牌关键词','list',[...list(card.keywords)],'核对 CanonicalKeywords 和自定义关键词的登记。')
  add('UpgradeKeywordsAdded','升级后追加','list',[...list(card.upgradeKeywordsAdded)],'核对 OnUpgrade 的 AddKeyword。')
  add('UpgradeKeywordsRemoved','升级后移除','list',[...list(card.upgradeKeywordsRemoved)],'核对 OnUpgrade 的 RemoveKeyword。')
  add('DynamicVars','动态变量','rows',[...vars].filter(([name])=>!Object.hasOwn(builtins,name)&&!powers.has(name))
    .map(([name,v])=>({name,className:v.className??'',value:v.value??'',after:finalValue(v.value,delta(name))})),
    '核对 CanonicalVars、OnUpgrade、OnPlay 和描述中的同名占位符；计算变量需检查公式。')
  add('HoverTips','悬浮提示','list',[...list(card.hoverTips)],'核对 ExtraHoverTips / AdditionalHoverTips 和提示词条。')
  add('Portrait','卡图路径','text',card.portrait||card.imageResPath||card.image,'核对 PortraitPath / AssetProfile 以及资源的实际路径。')
  add('Frame','卡框路径','text',card.frame,'核对 FramePath / AssetProfile 或父类的卡框选择逻辑。')
  add('CustomText','额外描述行','textarea',card.customText,textGuide)
  add('Starter','起始牌','checkbox',!!card.starter,starterGuide)
  add('StarterCount','起始数量','number',card.starterCount,starterGuide)
  add('StarterFor','起始角色','text',card.starterFor,starterGuide)
  add('Appearance','出现方式','select',card.appearance??(card.starter?'starter':card.pool||card.pools?.length?'pool':''),
    '核对卡池、奖励过滤、起始牌组或生成该卡的调用位置。')
  for(const f of fields)if(!out.has(f.key))add(f.key,f.label,f.type,f.value,'核对原文件中该字段的声明与实际引用。')
  return [...out.values()]
}

// The form returns strings for individual numeric inputs but numbers for
// collection cells. Compare the actual contents, not "[object Object]".
function same(a,b){
  if(a===b)return true
  if(typeof a==='number'&&typeof b==='string')return numeric(b)&&a===Number(b)
  if(a==null||b==null||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
  return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]))
}
const changed=(f,values)=>Object.hasOwn(values,f.key)&&!same(f.value,values[f.key])

export function revisionDirty(fields,values={}){
  return fields.some(f=>changed(f,values))
}

// Removing a row supersedes its earlier cell edits. Never restore those
// stale numbers when the same name is later added as a fresh row.
export function revisionOmitted(fields,values={}){
  const omitted=new Set()
  if(Array.isArray(values.Powers)){
    const remaining=new Set(values.Powers.map(row=>row.key))
    for(const {key} of list(fields.find(f=>f.key==='Powers')?.value)){
      if(key&&!remaining.has(key)){
        omitted.add(key)
        omitted.add('Upgrade'+key)
      }
    }
  }
  return omitted
}

// Only narrow the host's permission. In particular the ordinary host editor
// cannot write new placeholders, formulas, negative deltas or new members.
function writable(f,input){
  if(f.manual||f.readOnly)return false
  if(f.type==='number'){
    if(!numeric(input))return false
    const n=Number(input)
    return Number.isSafeInteger(n)&&n>=0&&n<=(f.key==='Cost'?99:99999)
  }
  if(f.type==='select')return list(f.writeOptions??f.options).includes(input)
  if(f.key.startsWith('locale:')){
    try{encodeLocale(f,input)}catch{return false}
  }
  return true
}

export function revisionDirectFields(fields,values={}){
  const index=new Map(fields.map(f=>[f.key,f]))
  const current=key=>Object.hasOwn(values,key)?values[key]:index.get(key)?.value
  const touched=key=>index.has(key)&&changed(index.get(key),values)
  const blocked=new Set(fields.filter(f=>!writable(f,current(f.key))).map(f=>f.key))
  if(touched('CostX')||current('CostX'))blocked.add('Cost')
  for(const [key,flag] of [['Damage','HasAttack'],['Block','HasBlock']]){
    if(touched(flag))blocked.add(key)
  }
  const powers=list(current('Powers'))
  for(const p of list(index.get('Powers')?.value)){
    const matches=powers.filter(row=>row.key===p.key||row.name===p.name)
    if(matches.length!==1||!same(p,matches[0]))blocked.add(p.key)
  }
  for(const f of fields){
    const key=f.key,up='Upgrade'+key
    if(f.type!=='number'||!index.has(up))continue
    // If only the base changes the existing delta survives. Merely offering
    // an empty upgrade slot must not downgrade a verified base to manual.
    const fixed=Object.hasOwn(values,up)
    const invalid=fixed?blocked.has(up)||Number(current(up))<Number(current(key)):
      !blocked.has(up)&&Number(current(key))+index.get(up).value-f.value>99999
    if(blocked.has(key)||invalid&&(touched(key)||touched(up))){
      blocked.add(key)
      blocked.add(up)
    }
  }
  return fields.filter(f=>!blocked.has(f.key))
}

function display(value){
  if(typeof value==='boolean')return value?'是':'否'
  if(Array.isArray(value))return value.map(display).join('、')||'无'
  if(value&&typeof value==='object'){
    const labels={name:'名称',target:'目标',action:'效果',amount:'数值',times:'次数',power:'状态',
      value:'基础值',after:'升级后',className:'变量类'}
    return Object.keys(labels).filter(k=>Object.hasOwn(value,k)).map(k=>labels[k]+'：'+display(value[k])).join('，')
  }
  return value==null||value===''?'未填写':String(value)
}

export function manualChanges(card,fields,values={}){
  const direct=new Set(revisionDirectFields(fields,values).map(f=>f.key))
  const index=new Map(fields.map(f=>[f.key,f]))
  const omitted=revisionOmitted(fields,values)
  const changes=[]
  for(const f of fields){
    const {key,label}=f
    if(direct.has(key)||omitted.has(key)||!Object.hasOwn(values,key))continue
    const base=f.type==='number'&&key.startsWith('Upgrade')&&index.get(key.slice(7))
    const preserve=base&&changed(base,values)&&numeric(f.value)&&numeric(values[base.key])&&numeric(base.value)
    if(!changed(f,values)&&!preserve)continue
    const location=[f.file||card?.file,f.line&&'第 '+f.line+' 行'].filter(Boolean).join(' · ')
    const guide=[location,f.guide].filter(Boolean).join('：')
    const withDelta=(v,b)=>display(v)+(preserve&&numeric(v)?'（增量 '+(Number(v)-Number(b))+'）':'')
    changes.push({key,label,before:withDelta(f.value,base?.value),after:withDelta(values[key],values[base?.key]),guide})
  }
  return changes
}
