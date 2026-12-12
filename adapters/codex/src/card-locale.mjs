import {isUtf8} from 'node:buffer'
import path from 'node:path'

const limit=4*1024*1024

// JSON.parse has already checked the grammar and the target value's type. It
// discards duplicate keys and source positions, so visit the original tokens
// too. A colon after a string marks a property of the innermost object.
function stringRange(text,key){
  const objects=[]
  let next=false,range
  for(let i=0;i<text.length;i++){
    if(text[i]==='{')objects.push(new Set())
    if(text[i]==='}')objects.pop()
    if(text[i]!=='"')continue
    const start=i++
    while(text[i]!=='"')i+=text[i]==='\\'?2:1
    if(next){
      range=[start,i+1]
      next=false
      continue
    }
    let after=i+1
    while(/\s/.test(text[after]))after++
    if(text[after]!==':')continue
    const name=JSON.parse(text.slice(start,i+1)),seen=objects.at(-1)
    if(seen.has(name))throw Error('卡牌本地化文件有重复键，无法安全修改。')
    seen.add(name)
    next=objects.length===1&&name===key
  }
  if(!range)throw Error('未找到卡牌描述的原文位置。')
  return range
}

function checkOwnership(ownership,file,key){
  if(!ownership?.files||!ownership.localization)throw Error('无法确认创作台的文件归属。')
  const same=name=>path.posix.normalize(name.replaceAll('\\','/')).toLowerCase()===file.toLowerCase()
  if(Object.keys(ownership.recoveryConflicts??{}).some(same))throw Error('卡牌本地化文件有恢复冲突，请先处理。')
  if(Object.keys(ownership.files).some(same))throw Error('卡牌本地化文件由创作台管理。')
  for(const [name,entries] of Object.entries(ownership.localization)){
    if(same(name)&&(Array.isArray(entries)?entries.includes(key):Object.hasOwn(entries,key))){
      throw Error('该描述由创作台管理，请从预设修改。')
    }
  }
}

export async function cardLocale({project,card,reads,ownership,prefixes,localizationPrefixes}){
  if(!project?.cards?.includes(card))throw Error('请重新扫描工程并选择卡牌。')
  const {modId,namespace}=project
  if(typeof modId!=='string'||!modId||/[\\/:\0]|[. ]$/.test(modId))throw Error('工程本地化路径无效。')
  const file=`${modId}/localization/zhs/cards.json`
  let original
  try{original=await reads.bytes(file,limit)}catch(error){
    if(error.code?.startsWith('studio-codex/'))throw error
    throw Error('无法读取工程内的中文卡牌本地化文件。',{cause:error})
  }
  if(original.length>limit)throw Error('卡牌本地化文件超过 4 MiB。')
  if(!isUtf8(original))throw Error('卡牌本地化文件不是有效的 UTF-8。')
  const text=original.toString('utf8')
  let entries
  try{entries=JSON.parse(text.replace(/^\uFEFF/,''))}catch{throw Error('卡牌本地化文件不是有效的 JSON。')}
  if(!entries||typeof entries!=='object'||Array.isArray(entries))throw Error('卡牌本地化文件不是 JSON 键值表。')
  const matches=prefixes.map(prefix=>prefix+'.description').filter(key=>Object.hasOwn(entries,key))
  if(!matches.length)throw Error('未找到已有的中文卡牌描述键。')
  if(matches.length!==1)throw Error('找到多个可能的卡牌描述键，无法安全修改。')
  const [key]=matches,description=entries[key]
  if(typeof description!=='string')throw Error('该卡牌描述不是字符串。')
  for(const other of project.cards){
    if(other===card)continue
    const aliases=localizationPrefixes?.('cards',other.className,modId,namespace)??[]
    if(other.className===card.className||(card.localizationKey&&other.localizationKey===card.localizationKey)||
      aliases.some(prefix=>prefix+'.description'===key))throw Error('多张卡牌共用该描述键，无法单独修改。')
  }
  checkOwnership(ownership,file,key)
  const [start,end]=stringRange(text,key)
  // An empty localized string is displayed as generated fallback text.
  if(description!==(card.localizedDescription??card.description)||(description&&description!==card.description)){
    throw Error('卡牌描述与扫描结果不符，请重新扫描工程。')
  }
  function replace(value){
    if(typeof value!=='string')throw Error('卡牌描述必须是字符串。')
    if(value===description)return Buffer.from(original)
    const output=Buffer.from(text.slice(0,start)+JSON.stringify(value)+text.slice(end))
    if(output.length>limit)throw Error('修改后的卡牌本地化文件超过 4 MiB。')
    return output
  }
  return {file,key,description,original,replace}
}
