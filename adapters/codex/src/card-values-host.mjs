import {createHash,randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {lstat,readFile} from 'node:fs/promises'
import path from 'node:path'
import {revision,stale} from './review-store.mjs'
import {cardValues,verifiedVariableKey} from './card-values.mjs'
import {maskCSharp} from './card-scan.mjs'
import {cardLocale} from './card-locale.mjs'
import {writeCardFiles} from './card-transaction.mjs'

const limit=512*1024
const fileKey=name=>path.posix.normalize(name.replaceAll('\\','/')).toLowerCase()
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
function description(value){
  if(typeof value!=='string'||!value.trim()||value.length>8192||!value.isWellFormed()||value.includes('\0'))throw Error('卡牌描述须为 1 至 8192 个字符的有效文本。')
  return value
}

// Use the same rich-text parser and keyword rules as the scanned gallery.
function renderCard(engine,project,card,plan,raw){
  const vars=new Map(card.dynamicVars.map(v=>[v.name,v]))
  const varUpgrades=Object.assign(Object.create(null),card.varUpgrades)
  for(const row of plan.rows){
    if(row.readonly&&!row.derivedFrom)continue
    vars.set(row.name,{...vars.get(row.name),name:row.name,value:row.before})
    varUpgrades[row.name]=Number((row.after-row.before).toFixed(6))
  }
  const item={...card,dynamicVars:[...vars.values()],varUpgrades,amount:Number(card.amount)>0?card.amount:1,
    starIconPath:project.starIconPath,energyIconPath:project.energyIconPath}
  if(!raw){
    for(const name of ['Damage','Block','Energy','Cards'])if(vars.has(name))item[name.toLowerCase()]=vars.get(name).value
    raw=engine.fallbackCardText(item)
  }
  const keywords=engine.buildKeywordMap(project.keywordLibrary)
  const rich=up=>engine.appendCardKeywords(engine.resolveGameText(raw,item,up,true),item,up,true,keywords)
  return {descriptionRich:rich(false),descriptionUpgradedRich:rich(true)}
}

function renderPreset(engine,project,preset){
  const spec=engine.cardSpec(preset)
  const varUpgrades=Object.assign(Object.create(null),{Damage:spec.upgradeDamage,Block:spec.upgradeBlock,
    Cards:spec.upgradeDraw,Energy:spec.upgradeEnergy})
  for(const power of spec.powers)varUpgrades[power.name]=power.upgrade
  const dynamicVars=spec.dynamicVars.map(({key,value,upgrade})=>{
    varUpgrades[key]=upgrade
    return {name:key,value}
  })
  const raw=preset.descriptionManual?description(preset.description):engine.fallbackCardText(preset)||preset.description
  return renderCard(engine,project,{...spec,varUpgrades,dynamicVars},{rows:[]},raw)
}

const scanIdentity=scan=>scan.items.map(x=>[x.file,x.className,x.sourceDigest,!!x.usesGlobalAlias]).sort((a,b)=>a[0].localeCompare(b[0]))

// Replace a single, still-current preset in the latest disk snapshot, never a
// library supplied by a panel. Only numbers and explicit manual text can change.
export function updateCardPreset(current,drafts,{baseline,preset}){
  const matches=drafts.cards.filter(x=>x.uid&&x.uid===preset?.uid)
  if(matches.length!==1||JSON.stringify(matches[0])!==baseline)stale('原预设已变化，请重新核对。')
  const old=matches[0],name=old.className
  if(!name||drafts.cards.some(c=>c!==old&&c.className===name)||current.project.cards.some(c=>c.className===name&&!c.isGenerated&&!current.manifest.files.includes(c.file)))stale('存在同名预设或手写卡。')
  function numeric(row,next,pairs){
    const item={...row}
    for(const [field,upgrade] of pairs){
      if(next?.[field]===row[field]&&next?.[upgrade]===row[upgrade])continue
      const base=next?.[field]??0,delta=next?.[upgrade]??0
      if(!Number.isInteger(base)||!Number.isInteger(delta)||delta<0||delta>2147483647||base+delta>2147483647||
        base<(field==='value'?-2147483647:field==='amount'?1:0)||(!base&&delta&&['draw','energy'].includes(field)))
        throw Error('不支持的预设数值。')
      for(const key of [field,upgrade])if(next?.[key]!==row[key]){
        if(!Number.isInteger(next?.[key]))throw Error('不支持的预设数值。')
        item[key]=next[key]
      }
    }
    return item
  }
  const updated=numeric(old,preset,[['damage','upgradeDamage'],['block','upgradeBlock'],['draw','upgradeDraw'],['energy','upgradeEnergy']])
  for(const [key,value] of [['powers','amount'],['dynamicVars','value']])if(Array.isArray(old[key])){
    updated[key]=old[key].map((row,i)=>numeric(row,preset[key]?.[i],[[value,'upgrade']]))
  }
  if(preset.descriptionManual===true&&(old.description!==preset.description||!old.descriptionManual)){
    updated.description=description(preset.description)
    updated.descriptionManual=true
  }
  if(!isDeepStrictEqual(updated,preset))throw Error('只能修改本卡已有的动态数值和描述。')
  return {...drafts,cards:drafts.cards.map(c=>c===old?updated:c)}
}

async function scannedSource(reads,item){
  const raw=await reads.bytes(item.file,limit)
  if(createHash('sha256').update(raw).digest('hex')!==item.sourceDigest)stale('卡牌或变量定义已变化，请重新扫描工程。')
  const text=raw.toString('utf8')
  if(text.includes('\0')||!Buffer.from(text).equals(raw))throw Error('仅支持 UTF-8 卡牌源码。')
  return text
}

// This explicit confirmation is panel-only. Neither raw source nor offsets are
// accepted from the client: re-plan the same operation on the same bytes.
export function createCardValueEditor({engine,dataRoot,guardData,readStudioOwnership,checkProject,checkDrafts,scanCurrent}){
  const previews=new Map()
  const history=new Map()
  async function edit(current,reads,args){
    const {root,project,scan,manifest,drafts}=current
    const {action,file,className,changes}=args
    if(action==='card-values-render-preset')return renderPreset(engine,project,args.preset)
    const undo=action==='card-values-undo'
    if(!undo&&!['card-values-read','card-values-render','card-values-preview','card-values-apply'].includes(action))throw Error('未知的单卡操作。')
    const cards=project?.cards?.filter(x=>x.file===file && x.className===className)
    if(cards?.length!==1 || !/^Scripts\/.+\.cs$/i.test(file) || cards[0].abstract ||
      scan.items.filter(x=>x.className===className).length!==1)throw Error('找不到唯一的卡牌源码，请重新扫描。')
    const card=cards[0], key=fileKey(file)
    if(drafts.cards.some(x=>x.className===className))throw Error('存在同名预设，请先核对预设和代码的归属。')
    async function check(){
      await checkProject(root)
      if(action==='card-values-apply'||undo)await checkDrafts(current)
      const owned=await readStudioOwnership(root)
      if(card.isGenerated || [...manifest.files,...Object.keys(owned.files),...Object.keys(owned.recoveryConflicts||{})].some(x=>fileKey(x)===key)){
        throw Error('该文件由创作台管理或有恢复冲突，请从预设或写入预览处理。')
      }
      return owned
    }
    const owned=await check()
    const text=await scannedSource(reads,card),original=Buffer.from(text)
    if(/^\s*\/\/\s*<auto-generated/i.test(text))throw Error('生成文件不可直接修改。')
    const lookup=ownership=>cardLocale({project,card,reads,ownership,localizationPrefixes:engine.localizationPrefixes,
      prefixes:engine.localizationPrefixes('cards',className,project.modId,project.namespace)})
    let locale,descriptionIssue
    try{locale=await lookup(owned)}catch(error){descriptionIssue=error.message}
    const identity=revision(root,[project.modId,project.namespace,project.library,file,className])
    const dependencies=[],variables=[]
    async function commit(files){
      const {backups}=await writeCardFiles({dataRoot,guardData,reads,className,files,check:async()=>{
        // A new class or alias may now share the key, even if neither the
        // selected card nor the localized file has changed on disk.
        const latest=await scanCurrent(root,project.modId)
        if(latest.project.namespace!==project.namespace||latest.project.library!==project.library||
          !isDeepStrictEqual(scanIdentity(latest.scan),scanIdentity(scan)))stale('工程源码已变化，请重新扫描后核对卡牌和本地化归属。')
        const fresh=await check()
        await scannedSource(reads,card)
        for(const dep of dependencies)await scannedSource(reads,dep)
        if(locale){
          const latest=await lookup(fresh)
          if(latest.key!==locale.key||!latest.original.equals(locale.original))stale('本地化已改变，请重新预览。')
        }
      }})
      return {backups,backup:backups[0]}
    }
    if(undo){
      const record=history.get(identity)
      if(!record||args.confirm!==true||record.token!==args.undoToken)stale('请确认撤回本次会话中该卡最近一次写入。')
      if(record.source!==card.sourceDigest)stale('卡牌源码已改变，不能撤回。')
      const files=[]
      for(const saved of record.files){
        const before=saved.file===file?original:locale?.file===saved.file&&locale.key===saved.key?locale.original:null
        if(!before||digest(before)!==saved.after)stale('文件在写入后发生变化，已停止撤回。')
        const backup=await guardData(saved.backup)
        const info=await lstat(backup)
        if(!info.isFile()||info.nlink!==1||info.size!==saved.size)stale('原备份已改变。')
        const after=await readFile(backup)
        if(digest(after)!==saved.before)stale('原备份内容已改变。')
        files.push({file:saved.file,before,after})
      }
      const result=await commit(files)
      history.delete(identity)
      return result
    }
    const code=maskCSharp(text)
    for(const item of scan.items.filter(x=>(x.isDynamicVar||x.className?.endsWith('Var'))&&code.includes(x.className))){
      // The scanner only flags direct DynamicVar subclasses. Other local
      // declarations still shadow native names, but cannot prove a key.
      if(!item.isDynamicVar){
        variables.push({className:item.className,varKey:''})
        continue
      }
      const def=await scannedSource(reads,item)
      dependencies.push(item)
      const verified=verifiedVariableKey(def,item.className)
      variables.push({...item,varKey:verified&&verified===item.varKey?verified:item.varKey===null?null:''})
    }
    // A parent's OnUpgrade may add another delta. Do not promise absolute
    // upgraded values on an unverified inherited path.
    let inherited=false
    if(!/\boverride\s+void\s+OnUpgrade\s*\(/.test(code)||/\bbase\s*\.\s*OnUpgrade\b/.test(code)){
      let base=card.base
      while(true){
        const parents=scan.items.filter(x=>x.className===base)
        // Short framework names are safe endpoints only when the project
        // does not declare a type with the same name (see cardAncestors).
        if(['CustomCardModel','CardModel'].includes(base)){
          inherited=parents.length>0
          break
        }
        if(parents.length!==1||dependencies.includes(parents[0])||/\b(?:OnUpgrade|partial)\b/.test(maskCSharp(await scannedSource(reads,parents[0])))){
          inherited=true
          break
        }
        dependencies.push(parents[0]);base=parents[0].base
      }
    }
    const version=revision(root,[identity,card.sourceDigest,dependencies.map(x=>[x.file,x.sourceDigest]),inherited,
      locale&&[locale.file,locale.key,locale.description]])
    if(action==='card-values-read'){
      const {rows}=cardValues(text,card,variables)
      if(inherited)for(const row of rows){
        row.readonly='不能确定继承的升级效果，仅支持预览。'
        row.canSplit=false
      }
      return {revision:version,rows,description:locale?.description??card.description,descriptionIssue,localeFile:locale?.file,localeKey:locale?.key}
    }
    if(args.revision!==version)stale('卡牌或本地化已变化，请重新读取。')
    if(!Array.isArray(changes)||changes.length>128||inherited&&changes.length)throw Error('请选择有效的变量修改。')
    const manual=Object.hasOwn(args,'description')
    if(manual&&!locale)throw Error(descriptionIssue)
    const raw=manual?description(args.description):card.localizedDescription??card.description
    const plan=cardValues(text,card,variables,changes)
    if(action==='card-values-render')return renderCard(engine,project,card,plan,raw)
    const files=[]
    if(plan.text!==text)files.push({file,before:original,after:Buffer.from(plan.text)})
    if(manual&&raw!==locale.description)files.push({file:locale.file,before:locale.original,after:locale.replace(raw)})
    if(!files.length||Buffer.byteLength(plan.text)>limit)throw Error('没有有效修改或文件过大。')
    const edits=files.map(f=>({file:f.file,before:digest(f.before),after:digest(f.after),size:f.before.length}))
    const fingerprint=revision(version,edits)
    if(action==='card-values-preview'){
      const token=randomUUID()
      if(previews.size>=50)previews.delete(previews.keys().next().value)
      previews.set(token,{fingerprint,until:Date.now()+600000})
      return {token,additions:plan.additions}
    }
    const preview=previews.get(args.token)
    if(args.confirm!==true||preview?.fingerprint!==fingerprint||preview.until<Date.now())stale('请重新预览并确认本卡修改。')
    previews.delete(args.token)

    const saved=await commit(files),undoToken=randomUUID()
    history.delete(identity)
    if(history.size>=256)history.delete(history.keys().next().value)
    history.set(identity,{token:undoToken,source:digest(plan.text),files:edits.map((entry,i)=>({...entry,key:locale?.key,backup:saved.backups[i]}))})
    return {...saved,undoToken}
  }
  return {edit,reset:()=>{previews.clear();history.clear()}}
}
