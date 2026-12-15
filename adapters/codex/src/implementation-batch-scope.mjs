import {canCreateMechanism,implementationPaths,projectPathKey,resolveImplementationPath} from '../../../design.js'
import {safe} from './entry-materials.mjs'
import {findDesign} from './entry-identity.mjs'
import {captureImplementation,designFileOwners} from './implementation-scope.mjs'
import {hash,readWorkspace,revision,stale} from './review-store.mjs'
import {auditRules,rulesForItem} from './rule-evidence.mjs'
import {workspace} from './shell/design-model.mjs'
import {answered,canSpecify,hasInsights,linkedRules,validReview,actionable} from './insight-handoff.mjs'
import {dependencyIndex} from './rule-dependencies.mjs'

const list=value=>Array.isArray(value)?value:[]
const clean=file=>file?.replaceAll('\\','/')
const buckets=['characters','cards','powers','relics','events','potions','enchantments']
const requirePreset=()=>{throw Error('关联预设缺失、重名或与实现不匹配，请核对后重新预览。')}

// The active character may mirror an entry in characters. Count identical
// mirrors once, but never choose between competing presets by display name.
function presetIndex(drafts){
  const rows=buckets.flatMap(kind=>list(drafts?.[kind]))
  const active=drafts?.character
  if(active&&!list(drafts.characters).some(p=>hash(p)===hash(active)))rows.push(active)
  return ({uid,className})=>{
    const matches=rows.filter(p=>uid&&p.uid===uid||className&&p.className===className)
    const [p]=matches
    if(!matches.length&&!uid)return
    if(matches.length!==1||!p.uid||uid&&p.uid!==uid||className&&p.className!==className||
       rows.some(other=>other!==p&&(other.uid===p.uid||other.className===p.className)))requirePreset()
    return p
  }
}

const displayFields={title:'名称',cost:'费用',damage:'伤害',block:'格挡',draw:'抽牌',energy:'能量',
  amount:'层数',value:'数值',rarity:'稀有度',description:'描述',portrait:'卡面',icon:'图标',image:'素材'}
function relatedPresets({current,ledger,drafts},lookup,item,snaps){
  const binding=ledger?.bindings?.find(b=>b.designId===item.id)
  const linked=lookup({uid:binding?.uid,className:binding?.className||item.className||item.candidate?.preset?.className})
  const result=new Map()
  if(linked){
    if(binding&&(binding.kind!==item.kind||binding.docId&&binding.docId!==item.docId))requirePreset()
    const bucket=item.kind==='character'?'characters':item.kind
    if(buckets.includes(bucket)&&!list(drafts[bucket]).includes(linked)&&
       !(bucket==='characters'&&linked===drafts.character))requirePreset()
    result.set(linked.uid,hash(linked))
  }
  for(const {file,ownedHash} of snaps){
    const rows=current.scan.items.filter(r=>clean(r.file)===file)
    if(ownedHash&&!rows.length)requirePreset()
    for(const row of rows){
      const p=lookup({className:row.className})
      if(!p&&(ownedHash||row.isGenerated))requirePreset()
      if(p)result.set(p.uid,hash(p))
    }
  }
  const fields=[]
  const rows=snaps.flatMap(s=>current.scan.items.filter(r=>clean(r.file)===s.file))
  const source=linked??(rows.length===1?rows[0]:null)
  if(source)for(const [key,label] of Object.entries(displayFields)){
    const value=source[key]
    if(typeof value!=='string'&&!Number.isFinite(value)||value==='')continue
    fields.push({label:(linked?'预设 · ':'扫描 · ')+label,value:String(value)})
  }
  return {result,fields}
}

function reviewedRules(item,rules,records,ledger){
  if(ledger?.pending?.some(p=>p.designId===item.id)||item.status==='待补全'||
     item.candidate?.missing?.length||item.status==='缺数值'&&!ledger?.bindings?.some(b=>b.designId===item.id&&b.uid))
    throw Error('请先到内容页补全此条目。')
  if(ledger?.links?.some(link=>link.from===item.id))throw Error('尚有未确认的引用，请先完成关联。')
  const insights=rules.filter(r=>r.kind==='insight'),behaviors=rules.length-insights.length
  if(hasInsights(item)&&!insights.length)throw Error('复杂规则的原文依据已失效，请重新复核。')
  if(insights.some(r=>r.topic==='deferred'))throw Error('含暂缓实现的分支，本项和相关依赖暂不发送。')
  if(!behaviors&&!insights.some(actionable))throw Error('没有可核对的行为规则。普通数值请在本地编辑。')
  if(item.behaviors!==undefined&&behaviors!==item.behaviors.length)throw Error('部分行为已失效，请重新核对。')
  return rules.map(rule=>{
    const rows=records.filter(r=>r.itemId===item.id&&r.ruleId===rule.id)
    const [row]=rows
    if(rows.length!==1||row.stale!==false||!row.sourceRule||hash(row.sourceRule)!==hash(rule))
      throw Error(rule.topic==='question'?'玩法问题待决定，请先答复。':'行为规则尚未确认或决定已失效，请先复核。')
    const {op,note,revision}=row
    if(rule.kind==='insight'||op==='specified'){
      if(rule.kind==='insight'?!validReview(rule,op,note):!canSpecify(rule,rules)||!answered(note))
        throw Error('玩法问题或条件尚未明确，请先复核。')
      if(note)safe(note)
      for(const {text} of rule.evidence??[])safe(text)
      for(const {text,target} of rule.insights??[]){safe(text);if(target)safe(target)}
      const record={...rule,version:1,decision:{op,note,revision}}
      return {kind:'insight',label:'核准交接 · '+(rule.topic==='question'?'玩法答复':op==='specified'?'补全条件':'复杂规则'),
        text:safe(JSON.stringify(record))}
    }
    if(!['all','any','always'].includes(op)||!rule.actions.length&&!rule.cleanup)
      throw Error('尚有未定义的条件分支或动作，请先确认玩法。')
    if(note)safe(note)
    return {label:'第 '+rule.source.line+' 行 · '+(rule.trigger||'已核准规则'),text:safe(JSON.stringify({...rule,decision:{op,note,revision}}))}
  })
}

function batchTarget(value,project){
  const target=typeof value==='string'?{className:value,directory:'Scripts/Mechanisms',namespace:project.namespace||project.modId}:value
  if(!target||typeof target.className!=='string'||!target.className)throw Error('请填写机制类名。')
  return {className:target.className,directory:target.directory,namespace:target.namespace}
}
async function captureFiles(tools,item,classes,instruction,collisions){
  const {current}=tools,{id,name,kind,docId,excerpt}=item
  const bindings=implementationPaths(item)
  const files=bindings.length?(await tools.reads.fileList()).files:[]
  const targets=bindings.map(file=>({mode:'source',file:resolveImplementationPath(files,file),context:excerpt,
    binding:{kind,designId:id,docId,excerpt}}))
  if(targets.some(t=>!t.file))throw Error('关联文件已失效或路径不唯一，请先修复关联。')
  if(new Set(targets.map(t=>t.file.toLowerCase())).size!==targets.length)
    throw Error('一个条目不能重复指定同一文件。')
  if(!targets.length){
    if(!canCreateMechanism(item))throw Error('请先关联实现文件。')
    const target=batchTarget(classes[id],current.project)
    if(collisions.has(target.className.toLowerCase()))throw Error('拟建机制类名重复，请分别命名。')
    targets.push({mode:'mechanism',...target,mechanism:{id,name,docId,excerpt}})
  }
  const snaps=[]
  for(const target of targets){
    if(/\/(?:Registries|Registry|Registrations)\/|(?:Registry|Registration)\.cs$/i.test(target.file??target.directory+'/'+target.className+'.cs'))
      throw Error('注册表由本地管理。')
    snaps.push(await captureImplementation(current,{target,instruction,desktop:true},tools))
  }
  return snaps
}

// The caller owns the design lock. Keep every item in the dependency index,
// but only inspect selected files and publish a complete item or no materials.
export async function captureBatch(tools,value,decisions,{selected,instruction='',classes={}}){
  const {current,ledger}=tools,{root}=current
  const w=workspace(value),version=revision(root,value)
  if(!decisions?.revision||decisions.workspaceRevision!==version)stale('规则与设计版本不同，请重新核对。')
  if(!Array.isArray(selected)||typeof instruction!=='string'||instruction.length>4000||
     !instruction.isWellFormed()||!classes||typeof classes!=='object'||Array.isArray(classes))
    throw Error('实现范围或要求无效。')
  instruction=instruction.trim()
  if(instruction)safe(instruction)
  const chosen=new Set(selected),docs=new Map(w.docs.map(d=>[d.id,d]))
  const evidence=new Map(w.items.map(item=>[item,rulesForItem(docs.get(item.docId),item)]))
  const conflicts=new Set(auditRules(w.docs,[...evidence.values()].flat())
    .filter(x=>x.code==='conflict'||x.code==='duplicate-rule').map(x=>x.ruleId))
  const names=new Set(),collisions=new Set()
  for(const item of w.items){
    const {id}=item
    if(!chosen.has(id)||!canCreateMechanism(item))continue
    const name=typeof classes[id]==='string'?classes[id]:classes[id]?.className
    if(typeof name!=='string')continue
    const key=name.toLowerCase()
    if(names.has(key))collisions.add(key)
    names.add(key)
  }
  // A fresh host file listing scans the whole project, so share it only
  // within this snapshot. The next confirmation must load it again.
  let listing
  const snapshotTools={...tools,reviewedBatch:true,reads:{fileList:()=>listing??=tools.reads.fileList()}}
  const linked=w.items.map(item=>linkedRules(item,evidence.get(item)))
  const issues=new Map(dependencyIndex(linked).unresolved.filter(x=>x.reason.includes('跨稿')).map(x=>[x.id,x]))
  const shared=new Map()
  function peersFor(path){
    const key=path.toLowerCase()
    if(!shared.has(key))shared.set(key,designFileOwners(current,tools,w,path))
    // A local preset binding establishes ownership, not permission to edit.
    // A selected owner must explicitly include this path to join the group.
    return shared.get(key).filter(item=>!chosen.has(item.id)||
      !list(item.files).some(file=>projectPathKey(file)===key))
  }
  const lookup=presetIndex(tools.drafts),presets=new Map(),sources=new Map(),stamps=[],items=[]
  for(const [index,item] of w.items.entries()){
    const {id,name,kind,docId,alias,aliases,mechanisms,rules,details}=item
    const behavior=evidence.get(item)
    const {dependencies,insightDependencies}=linked[index]
    const entry={id,name,kind,docId,alias,aliases,dependencies,insightDependencies,mechanisms,rules,
      details:kind==='monsterRule'?{appliesTo:details?.appliesTo,mechanismIds:details?.mechanismIds}:undefined,
      files:implementationPaths(item).map(clean),materials:[],ruleIds:[]}
    items.push(entry)
    if(!chosen.has(id))continue
    try{
      findDesign(w,{kind,designId:id,docId})
      safe(name)
      if(issues.has(id))throw Error('跨稿依赖待关联 · '+issues.get(id).name)
      const proposed=canCreateMechanism(item)&&classes[id]&&batchTarget(classes[id],current.project)
      const targets=entry.files.length?entry.files:proposed?[proposed.directory+'/'+proposed.className+'.cs']:[]
      const peers=targets.flatMap(peersFor).filter(peer=>peer.id!==id)
      if(peers.length){
        entry.filePeers=[...new Set(peers.map(x=>x.id))]
        throw Error('共用文件还有未选择或未关联文件的条目，请一起核对 · '+peers.map(x=>x.name).join('、'))
      }
      if(behavior.some(r=>conflicts.has(r.id)))throw Error('同一原文的行为重复或有冲突，请先核对。')
      const approved=reviewedRules(item,behavior,decisions.records,ledger)
      const snaps=await captureFiles(snapshotTools,item,classes,instruction,collisions)
      const {result:related,fields}=relatedPresets(tools,lookup,item,snaps)
      for(const {file,before,base} of snaps){
        const old=sources.get(file.toLowerCase())
        if(old&&(old.file!==file||old.before!==before||old.base!==base||before===null))
          throw Error('目标文件冲突，请核对关联与机制类名。')
      }
      for(const {file,before,base,ownedHash,stamp} of snaps){
        sources.set(file.toLowerCase(),{file,before,base,ownedHash})
        stamps.push(stamp)
      }
      for(const [uid,digest] of related)presets.set(uid,digest)
      entry.files=snaps.map(s=>s.file)
      entry.fields=fields
      entry.excerpt=item.excerpt
      // Complex records already contain their checked source lines. A full
      // excerpt can include unrelated examples between those lines.
      const supporting=snaps[0].materials.slice(1).filter(m=>!hasInsights(item)||
        !['本次参考内容','机制设计原文'].includes(m.label))
      entry.materials=[...supporting,...approved]
      entry.ruleIds=behavior.map(r=>r.id)
    }catch(error){
      entry.blocked=error.code&&!error.status?'无法核对实现文件，请重新扫描工程。':error.message
    }
  }
  if(revision(root,await readWorkspace(root))!==version)stale('设计已变化，请重新核对。')
  const presetRevisions=Object.fromEntries(presets)
  const stamp=hash([version,decisions.revision,selected,instruction,classes,stamps,items,presetRevisions])
  return {items,sources:[...sources.values()],stamp,presetRevisions}
}
