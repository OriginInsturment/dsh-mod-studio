import {isDeepStrictEqual} from 'node:util'
import {inspectFields,patchFields} from './entry-fields.mjs'
import {parseClass} from './entry-csharp.mjs'
import {fingerprint} from './entry-transaction.mjs'
import {currentCode} from './implementation-files.mjs'
import {cardValues} from './card-values.mjs'
import {maskCSharp} from './card-scan.mjs'
import {findDesign} from './entry-identity.mjs'
import {assertCurrent} from './shell/design-model.mjs'
import {actions,cardIssue} from './shell/content-model.mjs'
import {hash,stale} from './review-store.mjs'

const list=v=>Array.isArray(v)?v:[]
const lower=s=>String(s??'').trim().toLowerCase()
const clean=s=>String(s??'').replaceAll('\\','/')
const external=p=>!!(p?.external||p?.referenceOnly||p?.isExternal||['external','game'].includes(p?.source))
const types={cards:'card',relics:'relic',powers:'power',potions:'potion',character:'character',enchantments:'enchantment'}
const bucket=k=>k==='character'?'characters':k
const props={
  cards:{cost:'Cost',hits:'Hits'},
  character:{maxHp:'StartingHp',startingGold:'StartingGold',maxEnergy:'MaxEnergy'},
  powers:{initialAmount:'InitialAmount',maxAmount:'MaxAmount',initialStacks:'InitialStacks',maxStacks:'MaxStacks'},
  enchantments:{bonusAmount:'BonusAmount',bonusDamage:'BonusDamage',bonusBlock:'BonusBlock'}
}
const labels={cost:'费用',costUpgrade:'升级后费用',hits:'攻击次数',value:'效果数值',cards:'抽牌',heal:'回复生命',
  maxHp:'最大生命',startingGold:'初始金币',maxEnergy:'最大能量',initialAmount:'初始数量',maxAmount:'数量上限',
  initialStacks:'初始层数',maxStacks:'层数上限',bonusAmount:'附魔加成',bonusDamage:'额外伤害',bonusBlock:'额外格挡',
  damage:'伤害',block:'格挡',draw:'抽牌',energy:'能量'}
const upgrades={cost:'costUpgrade',...Object.fromEntries(Object.entries(actions).map(([key,[,up]])=>[key,up]))}
const cardVars={damage:'Damage',block:'Block',draw:'Cards',energy:'Energy'}
const relicVars={draw:'Cards',energy:'Energy',block:'Block',heal:'Heal',maxhp:'MaxHp',gold:'Gold'}
const valid=(value,{min,max})=>Number.isSafeInteger(value)&&min<=value&&value<=max
const limits=key=>({min:['hits','maxHp','maxStacks','maxAmount','value'].includes(key)?1:0,
  max:['cost','costUpgrade'].includes(key)?99:99999})
const idOf=(kind,uid,key)=>hash([kind,uid,key])

// Only persisted scalar slots are evidence. Neither inactive effects nor
// generator defaults imply a zero. Upgrades in this view are final values.
function scalars(kind,p){
  const fields=[]
  const add=(key,form=p[key],label=labels[key])=>{
    if(!Number.isSafeInteger(form))return
    fields.push({key,label,form,...limits(key)})
  }
  if(kind==='cards'){
    if(!p.costX)add('cost')
    for(const [key,[,,flag]] of Object.entries(actions)){
      if(flag&&(p[flag]===false||p[flag]===undefined&&p[key]===0))continue
      add(key)
      if(key==='damage')add('hits')
    }
    for(const {key,form,label} of [...fields]){
      const up=upgrades[key]
      if(up&&Number.isSafeInteger(p[up])&&p[up]!==0)add(up,form+p[up],'升级后'+label)
    }
  }else if(kind==='relics'){
    if(Object.hasOwn(relicVars,p.effect)||p.effect==='power')add('value')
  }else if(kind==='potions'){
    for(const key of ['cards','energy','heal'])add(key)
  }else for(const key of Object.keys(props[kind]||{}))add(key)
  return fields
}

function checkPreset(kind,p){
  if(scalars(kind,p).some(f=>!valid(f.form,f)))return '基础数值或升级后的数值越界。'
  if(kind==='cards'){
    for(const [key,up] of Object.entries(upgrades)){
      if(p[up]===undefined||p[up]===0)continue
      if(!Number.isSafeInteger(p[up])||!Number.isSafeInteger(p[key])||
         key==='cost'&&p.costX||['draw','energy'].includes(key)&&!p[key]||
         actions[key]?.[2]&&p[actions[key][2]]===false)return '升级值缺少有效的基础效果。'
    }
    return cardIssue(p)
  }
  if(kind==='potions'&&!['heal','cards','energy'].some(k=>p[k]>0)&&!p.semanticEffects?.length)return '药水至少保留一种效果。'
  if(kind==='powers'&&(p.initialAmount>p.maxAmount||p.initialStacks>p.maxStacks))return '初始值不得高于上限。'
}

// The project scanner resolves identity, never values. Verify the actual
// declaration, reject shadows and aliases, then locate native literals only.
const parsedFiles=new Map()
async function readCode(current,kind,p){
  const items=list(current.scan?.items)
  const found=items.filter(x=>lower(x.className)===lower(p.className))
  const empty={values:{}}
  if(!found.length)return empty
  const [item]=found,file=clean(item.file)
  const ambiguous={...empty,reason:'实现类、类别或文件归属不唯一。'}
  if(found.length!==1||item.className!==p.className||![kind,types[kind]].includes(item.kind)||item.abstract||
     items.filter(x=>lower(clean(x.file))===lower(file)).length!==1)return ambiguous
  if(external(item))return {...empty,external:true,reason:'外部实现仅供参考。'}
  if(item.usesGlobalAlias||item.base&&items.some(x=>x.className===item.base))return {...empty,reason:'别名或工程自定义基类需手动核对。'}
  const owned=current.manifest?.files
  if(item.isGenerated&&!(Array.isArray(owned)?owned.includes(file):owned?.[file]))return {...empty,reason:'生成文件没有可核对的归属。'}
  try{
    const text=await currentCode(current.root,file)
    if(text===null||text.length>2**21)return {...empty,reason:'源码缺失或过大，请重新核对。'}
    const digest=fingerprint(text)
    if(item.sourceDigest&&digest!==item.sourceDigest)return {...empty,reason:'文件已变化，请重新扫描。'}
    const ref={kind,file,className:item.className,namespace:item.namespace}
    // A new scan still reads the file. Only reuse successful syntax results
    // for identical bytes, identity, effect mapping and shadowing classes.
    const key=hash([current.root,ref,digest,p.effect,p.timing,items.map(i=>i.className).filter(n=>n?.endsWith('Var'))])
    const parsed=parsedFiles.get(key)??await parseCode(ref,p,text,items)
    if(!parsed.reason&&!parsed.cost&&!parsedFiles.has(key)){
      if(parsedFiles.size>=256)parsedFiles.delete(parsedFiles.keys().next().value)
      parsedFiles.set(key,parsed)
    }
    return {...parsed,ref,file,text}
  }catch{return {...empty,reason:'无法安全读取或核对工程内的 C# 实现。'}}
}

// The card editor deliberately locks costs if EnergyCost is referenced.
// Isolate just the generator's one standalone, literal upgrade statement.
// Leave all other cost logic to the source editor. Parse the original as
// well as the isolated form, then restore the exact original statement.
const marker='/* studio numeric cost */'
function separateCost(text){
  if(text.includes(marker)||text.includes('"""'))return
  const masked=maskCSharp(text)
  if((masked.match(/\bEnergyCost\b/g)||[]).length!==1||
     (masked.match(/\b(?:class|record|struct|interface)\b/g)||[]).length!==1)return
  const body=/\boverride\s+void\s+OnUpgrade\s*\(\s*\)\s*\{([^{}]*)\}/d.exec(masked)
  if(!body)return
  const line=/(?:^|;)\s*((?:base\.)?EnergyCost\.UpgradeBy\((-?\d{1,2})\);)/d.exec(body[1])
  if(!line)return
  const at=body.indices[1][0]+line.indices[1][0],end=at+line[1].length
  if(text.slice(at,end)!==line[1])return
  return {projected:text.slice(0,at)+marker+text.slice(end),statement:line[1],delta:Number(line[2])}
}

async function parseCode(ref,p,original,items){
  const {file,kind}=ref
  const cost=kind==='cards'&&separateCost(original)
  if(cost){
    const parsed=await parseClass(original,ref)
    if(!parsed.model)return {values:{},reason:'升级费用与卡牌实现无法核对。'}
  }
  const text=cost?cost.projected:original
  const {fields,warnings}=await inspectFields({ref,files:{[file]:text}})
  const values={},direct={},vars={}
  const usable=f=>f?.type==='number'&&!f.readOnly
  const bind=(key,f)=>{
    if(!usable(f)||!valid(f.value,limits(key)))return
    direct[key]=f.key
    values[key]=f.value
  }
  for(const [key,cs] of Object.entries(props[kind]||{}))bind(key,fields.find(f=>f.key===cs))
  if(cost){
    const final=values.cost+cost.delta
    if(valid(final,limits('costUpgrade')))values.costUpgrade=final
    else {delete values.cost;delete direct.cost}
  }
  const masked=maskCSharp(text)
  // A simple native declaration must also have the matching native key.
  // An arbitrary DynamicVar("Cards", n) is not proof of an ordinary draw.
  const names=kind==='cards'?cardVars:kind==='potions'?{cards:'Cards',energy:'Energy',heal:'Heal'}:
    kind==='relics'&&Object.hasOwn(relicVars,p.effect)?{value:relicVars[p.effect]}:{}
  const declaration=/\bCanonicalVars\s*=>\s*\[([^\[\]]*)\]\s*;/.exec(masked)?.[1]
  if(Object.keys(names).length&&declaration&&(!warnings.length||!fields.length&&(await parseClass(text,ref)).model)&&!items.some(i=>i.className==='DynamicVar')&&
      !/\b(?:DynamicVar|PowerVar)\s*\(|\bnew\s*\(/.test(declaration)){
    const rows=cardValues(text,ref).rows
    const simple=(masked.match(/\bUpgradeValueBy\b/g)||[]).length===rows.filter(r=>!r.linked).length
    for(const [key,name] of Object.entries(names)){
      if(!simple)break
      const row=rows.find(r=>r.name===name)
      if(!row||row.readonly||!valid(row.before,limits(key))||!valid(row.after,limits(key))||
         items.some(i=>i.className===name+'Var')||!new RegExp('\\bnew\\s+'+name+'Var\\s*\\(\\s*\\d').test(declaration))continue
      if(!row.linked&&(kind!=='cards'||row.after<row.before))continue
      if(kind==='cards'&&['damage','block'].includes(key)){
        const actual=fields.find(f=>f.key===name)
        if(!usable(actual)||actual.value!==row.before)continue
      }
      vars[key]=row
      values[key]=row.before
      if(kind==='cards'&&!row.linked&&row.after>=row.before)values[upgrades[key]]=row.after
    }
  }
  if(kind==='relics'&&p.effect==='block'||kind==='potions'){
    const k=kind==='relics'?'value':'heal'
    const directEffects=fields.filter(f=>f.key.endsWith(kind==='relics'?'.Block':'.Heal'))
    if(directEffects.length){
      const hook={'turn-start':'AfterPlayerTurnStart','combat-victory':'AfterCombatVictory'}[p.timing]
      if(!vars[k]&&directEffects.length===1&&(kind==='potions'||directEffects[0].key===hook+'.Block'))bind(k,directEffects[0])
      else {delete vars[k];delete values[k]}
    }
  }
  return {values,direct,vars,cost,...(!Object.keys(values).length?{reason:warnings[0]||'未找到唯一的普通数字声明。'}:{})}
}

export async function inspectCode(current,kind,preset){
  const {values,file,reason}=await readCode(current,kind,preset)
  return {values:{...values},...(file?{file}:{}),...(reason?{reason}:{})}
}

async function designSource({current,workspace,ledger},kind,p,checked){
  if(ledger?.root&&ledger.root!==current.root||ledger?.journal)return {reason:'复核记录归属不符或尚未恢复。'}
  const matches=list(ledger?.bindings).filter(b=>b.uid===p.uid||p.className&&lower(b.className)===lower(p.className))
  if(!matches.length)return {}
  const [b]=matches
  if(matches.length!==1||b.uid!==p.uid||b.kind!==kind||b.className!==p.className||
     ledger.bindings.filter(x=>x.designId===b.designId).length!==1)return {reason:'设计绑定不唯一或目标已经变化。'}
  const doc=list(workspace?.docs).find(d=>d.id===b.docId)
  if(external(doc)||external(b))return {external:true,reason:'外部设计引用仅供核对。'}
  try{
    const {item}=findDesign(workspace,b)
    const req=list(ledger.requests).find(r=>r.seq===b.seq)
    if(item.name!==b.name||item.className&&item.className!==p.className||external(item)||item.generated||
       !req?.docIds?.includes(b.docId)||req.modId&&req.modId!==current.project.modId)throw Error()
    if(!checked.has(req))checked.set(req,assertCurrent(workspace,req))
    await checked.get(req)
    // The binding can retain older values when a later review omits them.
    // Only the fields supplied in that review may represent the current doc.
    const done=list(ledger.processed).find(r=>r.designId===b.designId&&r.batchId===req.batchId)
    const record=list(ledger.undo).findLast(r=>r.uid===p.uid&&r.designId===b.designId&&!r.revertedAt&&r.originalBatch===req.batchId)
    if(record){
      const {signature,...body}=record
      if(signature!==hash(body)||record.modId!==current.project.modId)throw Error()
    }
    const after=record?.changes?.find(c=>c.group==='drafts.'+bucket(kind)&&c.id===p.uid)?.after
    const prior=after&&Object.fromEntries(scalars(kind,after).map(f=>[f.key,f.form]))
    return {binding:b,prior,kept:done?.action==='keep'}
  }catch{return {reason:'设计来源缺失或已过期，请重新复核。'}}
}

function inventory(drafts){
  return [...Object.keys(types),'events','keywords','tips','variables'].flatMap(kind=>
    list(drafts[bucket(kind)]).map(p=>({kind,p})))
}

function conflict({current,drafts,ledger},kind,p,all){
  const same=x=>x&&(x.uid===p.uid||x.className&&lower(x.className)===lower(p.className))
  if(typeof p.uid!=='string'||!p.uid.trim()||!/^[A-Za-z_]\w*$/.test(p.className)||all.filter(x=>same(x.p)).length!==1||
      same(drafts.character)&&!isDeepStrictEqual(drafts.character,p))return '预设编号或类名不唯一。'
  if(list(ledger?.pending).some(x=>x.id===p.uid||same(x.preset)))return '关联预设尚未补全。'
  if(list(current.buffers?.records??current.buffers).some(b=>same(b)||same(b.value)))return '此项有未保存的编辑。'
  if(p.enabled===false)return '此预设已停用。'
  if(list(p.semanticEffects).length||list(p.dynamicVars).length||p.effect==='power')return '包含复合效果、动态变量或状态引用，请在内容页核对。'
  return checkPreset(kind,p)
}

async function collect(ctx,cache=new Map()){
  const {current,drafts}=ctx,all=inventory(drafts)
  const rows=[],checked=new Map(),seen=new Set()
  for(const {kind,p} of all){
    if(!Object.hasOwn(types,kind)||!p)continue
    const slots=scalars(kind,p)
    if(!slots.length)continue
    const issue=conflict(ctx,kind,p,all)
    const design=await designSource(ctx,kind,p,checked)
    const code=await readCode(current,kind,p)
    const outside=!!(external(p)||design.external||code.external)
    const b=design.binding
    for(const field of slots){
      const {key}=field,id=idOf(kind,p.uid,key)
      if(seen.has(id))continue
      seen.add(id)
      const bad=issue||design.reason||code.reason||outside&&'外部引用仅供核对。'
      const actual=code.values[key]
      const provided=!b?.providedKeys||list(b.providedKeys).includes(key)
      const doc=provided&&valid(b?.base?.[key],field)?b.base[key]:undefined
      const retained=design.kept||['old','code'].includes(b?.choices?.choices?.[key]??b?.choices?.mode)
      const confirmed=!retained&&(!design.prior||design.prior[key]===doc)
      const editable=!issue&&!outside&&!design.reason&&(!code.reason||!!code.file)
      const writable=editable&&actual!==undefined
      const reason=bad||code.file&&actual===undefined&&'源码没有可独立核对的数字。'||retained&&!b?.observations?.[key]&&'上次复核保留了原值，需手动确认。'
      const row={id,uid:p.uid,kind,name:p.title||p.name||p.className,className:p.className,...field,
        unique:!reason,external:outside,editable,writable,
        ...(b?{designId:b.designId,seq:b.seq}:{}),...(doc!==undefined?{doc,...(confirmed?{baseline:doc}:{})}:{}),
        ...(provided&&b?.observations?.[key]?.file===code.file&&Number.isSafeInteger(b?.observations?.[key]?.value)?
          {observation:b.observations[key]}:{}),
        ...(code.file?{file:code.file}:{}),...(actual!==undefined?{code:actual}:{}),...(reason?{reason}:{})}
      rows.push(row)
      cache.set(id,{code,p})
    }
  }
  return rows
}
export async function collectFields(ctx){return collect(ctx)}

export function fieldSnapshot(drafts){
  const result=[]
  for(const {kind,p} of inventory(drafts)){
    if(!Object.hasOwn(types,kind)||!p?.uid)continue
    for(const {key,label,form} of scalars(kind,p))
      result.push({id:idOf(kind,p.uid,key),name:p.title||p.name||p.className,className:p.className,label,form})
  }
  return result
}

// Apply the complete selection at once. An unselected independent final
// value stays fixed. A linked (zero-delta) value follows the base as usual.
export function editFields(drafts,rows,edits){
  if(!Array.isArray(edits)||!edits.length)throw Error('请选择要调整的预设数值。')
  const copy=structuredClone(drafts),byId=new Map(rows.map(r=>[r.id,r])),groups=new Map(),seen=new Set()
  if(byId.size!==rows.length)stale()
  const all=inventory(copy)
  for(const edit of edits){
    const row=byId.get(edit?.id)
    if(row?.editable!==true||row.external||seen.has(edit.id)||Object.keys(edit).sort().join(',')!=='id,value')throw Error('包含未知、只读或重复字段。')
    seen.add(edit.id)
    const {uid,key,kind}=row
    const found=all.filter(x=>x.p.uid===uid)
    const p=found[0]?.p
    if(!p||external(p)||found.length!==1||found[0].kind!==kind||!Object.hasOwn(types,kind)||row.className!==p.className||
       row.id!==idOf(kind,uid,key)||conflict({current:{},drafts:copy},kind,p,all))stale()
    const slots=scalars(kind,p)
    const field=slots.find(f=>f.key===key)
    if(!field||field.form!==row.form||slots.some(f=>{
      const previous=byId.get(idOf(kind,uid,f.key))
      return previous&&previous.form!==f.form
    }))stale()
    if(!valid(edit.value,field))throw Error(field.label+'超出允许的整数范围。')
    if(!groups.has(p))groups.set(p,{kind,changes:new Map()})
    groups.get(p).changes.set(key,edit.value)
  }
  for(const [p,{kind,changes}] of groups){
    const original={...p}
    for(const [key,value] of changes)p[key]=value
    if(kind==='cards')for(const [key,up] of Object.entries(upgrades)){
      if(!changes.has(key)&&!changes.has(up))continue
      if(!changes.has(up)&&!original[up])continue
      const final=changes.get(up)??(original[key]+original[up])
      p[up]=final-p[key]
    }
    const error=checkPreset(kind,p)
    if(error)throw Error(error)
    if(kind==='character'&&copy.character?.uid===p.uid)copy.character=structuredClone(p)
  }
  return copy
}


// Reacquire the file and exact spans from the host. This function produces
// only before/after material for P4b and never modifies the project itself.
export async function patchSelected(ctx,rows,ids){
  const prior=new Map(rows.map(r=>[r.id,r]))
  if(!Array.isArray(ids)||!ids.length||ids.some(id=>!prior.has(id))||new Set(ids).size!==ids.length)
    throw Error('请选择不重复的本地字段。')
  const cache=new Map(),fresh=await collect(ctx,cache)
  const now=new Map(fresh.map(r=>[r.id,r])),groups=new Map(),changes=[],exceptions=[]
  const skip=({id,name,label},reason)=>exceptions.push({id,name,label,reason})
  for(const id of ids){
    const row=now.get(id)
    if(!row||['uid','kind','className','key','form','file','code','writable','doc','designId','baseline'].some(k=>row[k]!==prior.get(id)[k]))stale()
    if(!row.writable){skip(row,row.reason||'没有可唯一核对的源文件。');continue}
    if(row.code===row.form){skip(row,'代码已经一致。');continue}
    if(!groups.has(row.file))groups.set(row.file,[])
    groups.get(row.file).push(row)
  }
  for(const [file,group] of groups){
    const {code,p}=cache.get(group[0].id)
    const {text:before,ref,vars,direct,values,cost}=code
    const target={...values},fields={},updates=[]
    for(const r of group){
      target[r.key]=r.form
      if(direct[r.key])fields[direct[r.key]]=r.form
    }
    try{
      for(const [key,row] of Object.entries(vars)){
        const first=target[key],last=row.linked?first:target[upgrades[key]]
        if(first===row.before&&last===row.after)continue
        if(!valid(last,limits(key))||last<first)throw Error('请同时核对基础值与升级后最终值。')
        updates.push({id:row.id,before:first,after:last})
      }
      let after=cost?cost.projected:before
      if(Object.keys(fields).length)after=(await patchFields({ref,files:{[file]:after},values:fields})).files[file]
      if(updates.length)after=cardValues(after,ref,[],updates).text
      if(cost){
        const delta=target.costUpgrade-target.cost
        const restored=Number.isSafeInteger(delta)&&delta!==cost.delta?cost.statement.replace(/-?\d+/,String(delta)):cost.statement
        after=after.replace(marker,restored)
      }
      const parsed=await parseCode(ref,p,after,ctx.current.scan.items)
      if(before===after||!isDeepStrictEqual(parsed.values,target))throw Error('修改后字段范围或数值复验失败。')
      changes.push({file,before,after,ruleIds:[]})
    }catch(error){for(const r of group)skip(r,error.message)}
  }
  return {changes,exceptions}
}
