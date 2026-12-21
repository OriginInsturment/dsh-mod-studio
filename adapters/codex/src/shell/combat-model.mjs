// A deterministic single-target probe. All supported multipliers are dyadic,
// so every intermediate is exact within the integer input bounds below.
export const initialCombat=()=>({
 mode:'attack',damage:9,hits:1,hp:30,maxHp:30,block:3,gain:0,dex:0,frail:false,
 strength:0,weak:false,vulnerable:false,unblockable:false,unpowered:false,
 cap:0,osty:0,buffer:0,intangible:false,fairy:false
})
export const fields={
 damage:['每击基础伤害',0,99999],hits:['连续次数',1,30],hp:['当前生命',1,999999],
 maxHp:['生命上限',1,999999],block:['已有格挡',0,999999],gain:['基础格挡',0,99999],
 dex:['敏捷',-9999,9999],strength:['力量',-9999,9999],cap:['伤害上限',0,99999],
 osty:['奥斯提生命',0,99999],buffer:['缓冲层数',0,99]
}
export function normalizeCombat(input){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('没有可用的试算参数。')
 const result=initialCombat()
 for(const k of Object.keys(result)){
  const v=input[k],field=fields[k]
  if(field){
   const [label,min,max]=field
   const n=typeof v==='string'&&/^-?\d{1,9}$/.test(v)?Number(v):v
   if(!Number.isSafeInteger(n)||n<min||n>max)throw Error(label+'需为 '+min+' 到 '+max+' 之间的整数。')
   result[k]=n
  }else if(k==='mode'){
   if(!['attack','block','loss'].includes(v))throw Error('请选择试算类型。')
   result[k]=v
  }else{
   if(typeof v!=='boolean')throw Error('试算选项无效。')
   result[k]=v
  }
 }
 if(result.hp>result.maxHp)throw Error('当前生命不能超过生命上限。')
 return result
}
export function checkedCases(value){
 if(!Array.isArray(value)||value.length>12)throw Error('每个工程最多保存 12 个战斗样例。')
 const names=new Set()
 return value.map(x=>{
  const name=typeof x?.name==='string'?x.name.trim():''
  if(!name||name.length>32||/[\x00-\x1f\x7f]/.test(name)||names.has(name.toLowerCase()))throw Error('请输入 1–32 字且不重复的样例名。')
  names.add(name.toLowerCase())
  return {name,params:normalizeCombat(x.params)}
 })
}
export const samples=[
 ['普通攻击',{}],
 ['恰好破防',{damage:6,block:6}],
 ['连续攻击',{damage:5,hits:3,block:7,strength:2,weak:true,vulnerable:true}],
 ['奥斯提承伤',{hp:20,block:3,damage:14,osty:6}],
 ['免死后再受击',{damage:10,block:0,hp:5,maxHp:30,fairy:true,hits:2}],
 ['获得格挡',{mode:'block',gain:5,block:0,dex:2,frail:true}],
 ['穿透格挡',{mode:'loss',damage:5,block:12}]
]
export function simulateCombat(input,flowStrength){
 const p=normalizeCombat(input)
 if(flowStrength!==undefined){
  if(!Number.isSafeInteger(flowStrength)||flowStrength<0||flowStrength>999999999)throw Error('编排力量超出有效范围。')
  p.strength=flowStrength
 }
 let {hp,osty,buffer,fairy}=p
 const attack=p.mode==='attack',powered=attack&&!p.unpowered,ignore=p.mode==='loss'||p.unblockable
 const rawBlock=p.mode==='loss'?0:Math.max(0,(p.gain+p.dex)*(p.frail?0.75:1))
 const gain=Math.trunc(rawBlock)
 let block=p.block+gain
 const startBlock=block
 const rows=[]
 const adjusted=p.damage+(powered?p.strength:0)
 const scale=(powered&&p.weak?0.75:1)*(powered&&p.vulnerable?1.5:1)
 const modified=Math.max(0,Math.min(adjusted*scale,p.cap||Infinity,p.intangible?1:Infinity))
 const total=p.mode==='block'?0:p.hits
 for(let i=0;i<total&&hp>0;i++){
  const before={hp,osty,block,buffer}
  const consumed=ignore?0:Math.min(block,modified)
  block-=Math.trunc(consumed)
  const pending=modified-consumed
  const redirect=powered&&osty>0
  const petLost=redirect?Math.min(osty,Math.trunc(pending)):0
  osty-=petLost
  const overflow=redirect?Math.max(0,Math.trunc(pending)-petLost):0
  // ModifyHpLostAfterOsty runs again for the original target on overflow.
  const toOwner=redirect?overflow:pending
  const reduced=p.intangible?Math.min(1,toOwner):toOwner
  const buffered=buffer>0&&Math.trunc(reduced)>0
  if(buffered)buffer--
  const taken=buffered?0:Math.trunc(reduced)
  const lost=Math.min(taken,hp)
  hp-=lost
  const lethal=hp===0
  const restored=lethal&&fairy?Math.max(1,Math.trunc(p.maxHp*3/10)):0
  if(restored){fairy=false;hp=restored}
  // CreatureCmd tests the redirected amount, not the player's overflow.
  const full=!ignore&&(consumed>0||block>0)&&Math.trunc(redirect?pending:taken)===0
  const broken=block===0&&consumed>0
  rows.push({hit:i+1,before,adjusted,scale,modified,blocked:before.block-block,consumed,block,pending,
   redirect,petLost,osty,overflow,buffered,buffer,full,broken,lost,hp,lethal,restored,excess:taken-lost})
 }
 const sum=k=>rows.reduce((n,row)=>n+row[k],0)
 return {rows,rawBlock,gain,startBlock,block,hp,osty,buffer,blocked:sum('blocked'),lost:sum('lost'),
  restored:sum('restored'),petLost:sum('petLost'),excess:sum('excess'),skipped:total-rows.length}
}

// Only copy explicit numeric fields. Never execute code or infer missing hits.
export function combatSeed(card,up=false){
 const out=[]
 const add=(mode,n,inc,hits)=>{
  if(!Number.isInteger(n)||up&&inc!==undefined&&!Number.isInteger(inc))return
  const value=n+(up?(inc??0):0)
  const params={...initialCombat(),mode,...(mode==='block'?{gain:value,block:0}:{damage:value,hits})}
  try{out.push({params:normalizeCombat(params),label:mode==='block'?'格挡':'攻击'})}catch{}
 }
 if(card?.hasAttack===true)add('attack',card.damage,card.upgradeDamage,card.hits)
 if(card?.hasBlock===true)add('block',card.block,card.upgradeBlock)
 return out
}
