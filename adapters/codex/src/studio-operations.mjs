import {casesOf,matchesCase} from './shell/verification-cases.mjs'
import {mkdir,readdir} from 'node:fs/promises'
import path from 'node:path'
import {readableProjectPart} from '../../../design.js'
import {randomUUID} from 'node:crypto'
import {withWorkspaceLock,revision,stale,hash} from './review-store.mjs'
import {readRecord,writeRecord} from './project-data.mjs'
import {resources} from './resource-index.mjs'
import {portable,instantiate} from './template-profile.mjs'
import {mechanismLibrary} from './mechanism-library.mjs'

export function layerState(item,rule){
 const bindings=rule?[rule,...rule.extraBindings||[]].filter(x=>x.file&&x.method):[]
 return [
   !item||!rule?'无覆盖':item.needsSourceReview||item.sources?.some(x=>x.stale)||!rule.test?.trim()||!rule.text?.trim()?'待核对':'规则完整',
   !bindings.length?'未绑定':rule.invalidBinding?'失效':'已定位'
 ]
}
async function rounds(ctx){
 const {root,modId,local,args,reads,guard,current}=ctx
 const {observeBuild,inspectExport}=await import('./test-artifacts.mjs')
 const readLib=()=>mechanismLibrary(root,modId,{action:'mechanism-library-read'},reads,guard)
 const readHistory=()=>readRecord(root,'records','verification-rounds',{version:1,modId,entries:[]})
 const lib=await readLib(),history=await readHistory()
 if(history.version!==1||history.modId!==modId||!Array.isArray(history.entries))throw Error('验证记录不兼容。')
 const environment=hash([modId,current.project.library,current.project.version,current.project.namespace,current.project.dependencies])
 async function inspect(){
  const compile=await local.compile.get(root)
  const snap=await observeBuild(current)
  const stamp=hash([compile,snap])
  const summary={at:compile?.at,passed:false,id:compile?.compileId,modId,version:snap.version,stamp}
  const fail=reason=>({...summary,reason})
  if(!compile?.compileId||compile.passed!==true||compile.projectRoot!==root||compile.exitCode!==0||compile.errors?.length)
   return fail('缺少当前工程成功编译记录，请先隔离编译。')
  if(snap.reason)return fail(snap.reason)
  const {beforeBuild:before,afterBuild:after}=compile
  if(!before?.outputs||!after?.outputs||hash(after)!==hash(snap)||before.root!==root||before.modId!==modId||before.revision!==snap.revision||before.version!==snap.version)
   return fail('编译前后版本或当前源码、产物已变化，请重新编译。')
  const outputs=Object.entries(snap.outputs).filter(([p,v])=>v?.managed&&Object.hasOwn(before.outputs,p)&&v.hash!==before.outputs[p]?.hash)
  if(outputs.length!==1)return fail('无法确认本次新增或更新的唯一 DLL，请清理编译输出后重新编译。')
  const dll=outputs[0][1].hash
  const exported=snap.pck?await inspectExport(current,compile):null
  const loadReason=exported&&!exported.artifactCurrent?exported.reason:''
  const packageKey=hash([stamp,exported?.files])
  return {...summary,passed:true,dll,loadReason,packageKey}
 }
 const compile=await inspect()
 const token=revision(root,[lib.revision,history,environment,compile])
 const items=lib.library.items
 const seen=new Map(),played=new Set()
 const caseKey=c=>c.id===null?null:hash([c.id,c.input,c.steps,c.expected])
 const annotated=history.entries.map(e=>{
  const key=JSON.stringify([e.itemId,e.ruleId])
  const priorLayer=seen.get(key)??6
  if(e.layer<5)seen.set(key,Math.min(priorLayer,e.layer))
  const playedKey=JSON.stringify([key,e.caseId??null])
  const owner=items.find(i=>i.id===e.itemId)
  const rule=owner?.rules.find(r=>r.id===e.ruleId)
  const scenario=e.layer===5&&casesOf(rule).find(c=>matchesCase(e,c))
  const obsolete=e.layer===5&&(!scenario||played.has(playedKey)||caseKey(scenario)!==(e.caseKey??null))||priorLayer<=e.layer||!!owner?.needsSourceReview||!!rule?.invalidBinding||e.environment!==environment||!rule||rule.evidenceKey!==e.evidenceKey||
   e.layer>=3&&e.buildStamp!==compile.stamp||e.layer>=4&&e.packageKey!==compile.packageKey||
   e.outcome==='通过'&&(e.layer>=3&&!compile.passed||e.layer>=4&&!!compile.loadReason||e.layer===4&&!e.loading?.log)
  if(e.layer===5&&['通过','失败'].includes(e.outcome))played.add(playedKey)
  return {...e,stale:obsolete}
 })
 if(args.action==='b2-round-list')return {items,token,revision:lib.revision,history:annotated,compile}
 const {itemId,ruleId,layer,note,outcome,operationId}=args
 if(typeof operationId!=='string'||!/^[a-z0-9-]{8,80}$/i.test(operationId))throw Error('无效的轮次编号。')
 const prev=history.entries.find(e=>e.operationId===operationId)
 if(prev){
  if(hash([prev.review])!==hash([args.review])||(prev.caseId??null)!==(args.caseId??null)||prev.itemId!==itemId||prev.ruleId!==ruleId||prev.layer!==layer||prev.note!==note||prev.outcome!==outcome||hash([prev.loading])!==hash([args.loading]))stale()
  return {entry:prev}
 }
 if(args.token!==token)stale('规则、代码、环境或验证历史已经变化。保留输入，重新核对后提交。')
 const item=items.find(x=>x.id===itemId),rule=item?.rules.find(x=>x.id===ruleId)
 if(!rule||![1,2,3,4,5].includes(layer)||!['通过','失败','阻塞','取消'].includes(outcome)||typeof note!=='string'||!note.trim()||note.length>4000)throw Error('请核对细则、验证层级及观察依据。')
 const scenario=layer===5&&casesOf(rule).find(c=>c.id===(args.caseId??null))
 if(layer===5&&!scenario||layer!==5&&args.caseId!=null)throw Error('请选择当前细则中适用的玩法用例。')
 const checks=layerState(item,rule)
 let loading
 const previous=annotated.filter(x=>x.ruleId===ruleId&&x.itemId===itemId)
 const final=['通过','失败']
 const priorRun=scenario&&previous.find(x=>x.layer===5&&matchesCase(x,scenario)&&!x.stale&&final.includes(x.outcome))
 let disagreement
 if(priorRun?.disagreement){
  const review=args.review
  if(!final.includes(outcome)||review?.operationId!==priorRun.operationId||typeof review.reason!=='string'||!review.reason.trim()||review.reason.length>2000)
   throw Error('本用例有相反结论，请填写复核理由和本次重测结果。')
 }else if(args.review!=null)throw Error('用例复核依据已变化。')
 else if(priorRun&&final.includes(priorRun.outcome)&&final.includes(outcome)&&outcome!==priorRun.outcome)disagreement=priorRun.operationId
 if(outcome==='通过'){
  if(item.fieldIssue||rule.syncRequired||checks[0]!=='规则完整'||layer>=2&&checks[1]!=='已定位'||layer>=3&&rule.state!=='已实现')throw Error('规则、绑定或实现状态不满足通过条件。')
  if(layer>=3&&!compile.passed)throw Error(compile.reason)
  if(layer>=4&&compile.loadReason)throw Error(compile.loadReason)
  for(let n=1;n<layer;n++){
   const prior=previous.find(x=>x.layer===n)
   if(!prior||prior.stale||prior.outcome!=='通过')throw Error('请先完成本轮前置层验证。')
  }
  if(previous.some(x=>x.note.trim()===note.trim()&&(x.layer!==5||!scenario||matchesCase(x,scenario))))throw Error('请记录本轮独立的验证依据。')
  if(layer===4){
   const proof=args.loading
   if(!proof||proof.confirm!==true||proof.dll!==compile.dll||typeof proof.game!=='string'||!proof.game.trim()||proof.game.length>100||
      typeof proof.log!=='string'||!proof.log.trim()||proof.log.length>8000)throw Error('请核对测试 DLL 摘要、游戏版本与本次加载日志。')
   const exact=(line,value)=>new RegExp('(?:^|[^a-zA-Z0-9_.])'+value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?=$|[^a-zA-Z0-9_.])','i').test(line)
   const matched=proof.log.split(/\r?\n/).some(line=>exact(line,modId)&&exact(line,compile.version)&&
      /\bloaded\b|加载成功|成功加载|已加载/i.test(line)&&!/\b(?:fail\w*|error|not|never|unsuccessful)\b|失败|未加载|未成功|错误/i.test(line))
   if(!matched||previous.some(e=>e.loading?.log?.trim()===proof.log.trim()))throw Error('请提供本次加载成功的原始日志行，需同时包含 Mod ID 和版本。')
   loading={game:proof.game,dll:proof.dll,log:proof.log,confirm:true}
  }
 }
 const entry={operationId,at:new Date().toISOString(),itemId,ruleId,name:item.name+' / '+rule.name,layer,note,outcome,environment,revision:lib.revision,checks,origin:'人工',evidenceKey:rule.evidenceKey,
  ...(scenario?{caseId:scenario.id,caseKey:caseKey(scenario),scenario,disagreement,review:args.review}:{}),
  ...(layer>=3?{buildStamp:compile.stamp,compileId:compile.id,dll:compile.dll}:{}),...(layer>=4?{packageKey:compile.packageKey}:{}),...(loading?{loading}:{})}
 await guard()
 if(revision(root,[(await readLib()).revision,await readHistory(),environment,await inspect()])!==token)stale('记录前证据已变化，请重新核对。')
 history.entries.unshift(entry)
 await writeRecord(root,'records','verification-rounds',history)
 return {entry}
}

export async function studioOperations(ctx){
 const {root,modId,local,args,guard,reads}=ctx
 const action=args.action
 if(action==='b2-folders'||action==='b2-new-folder'){
  const list=async()=>{
   const dirs=[]
   async function visit(rel){
    const folder=await reads.resolve(rel,true)
    dirs.push(rel)
    for(const d of await readdir(folder,{withFileTypes:true})){
     if(d.isDirectory()&&!d.isSymbolicLink()&&readableProjectPart(d.name))await visit(rel+'/'+d.name)
    }
   }
   try{await visit('Scripts')}catch(e){if(e.code!=='ENOENT')throw e}
   return {dirs,revision:revision(root,[modId,dirs])}
  }
  if(action==='b2-folders')return list()
  return withWorkspaceLock(root,async()=>{
   const {name,parent,confirm}=args
   const state=await list()
   if(!confirm||state.revision!==args.revision||parent&&!state.dirs.includes(parent))stale()
   if(!parent&&name!=='Scripts'||typeof name!=='string'||!/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(name)||!readableProjectPart(name)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name))throw Error('请填写单层目录名，以英文字母或下划线开头。')
   await guard()
   await mkdir(path.join(parent?await reads.resolve(parent,true):root,name))
   return list()
  })
 }
 if(action.startsWith('b2-resource-'))return resources(ctx)
 if(action==='b2-round-list')return rounds(ctx)
 if(action==='b2-round-write')return withWorkspaceLock(root,()=>rounds(ctx))
 if(action==='b2-history'){
  const lib=await readRecord(root,'design','mechanism-library')
  const records=await readRecord(root,'records','verification-rounds')
  const files=(await reads.fileList()).files
  const entries=[]
  for(const f of files.filter(f=>f.path.endsWith('.cs'))){
   const journal=await local.sourceDraft.get(root,'journal:'+modId+':'+f.path)
   const draft=await local.sourceDraft.get(root,JSON.stringify([modId,f.path]))
   if(draft)entries.push({name:f.path,at:draft.at,type:'草稿',path:f.path})
   if(journal?.pending)entries.push({name:f.path,type:'等待恢复',path:f.path})
   for(const x of journal?.history||[])entries.push({name:f.path,type:'源码保存',path:f.path,at:x.at,ref:x.id})
  }
  for(const x of lib?.modId===modId?lib.groupHistory||[]:[])entries.push({name:x.before.name,at:x.at,type:'机制定义',ref:x.ref})
  for(const x of lib?.modId===modId?lib.events||[]:[])entries.push({name:x.result,type:'规则复验',at:x.at,item:x.itemId,ref:x.operationId})
  for(const x of records?.modId===modId?records.entries:[])entries.push({name:x.name,type:'L'+x.layer+' · '+x.outcome,at:x.at,item:x.itemId,ref:x.operationId})
  const compile=await local.compile.get(root)
  if(compile)entries.push({name:compile.passed?'通过':'未通过',type:'编译',at:compile.at})
  return {entries:entries.sort((a,b)=>String(b.at||'').localeCompare(String(a.at||'')))}
 }
 if(['b2-template-list','b2-template-save','b2-template-remove'].includes(action)){
  const apply=async()=>{
  const list=await local.personalTemplates.get()
  if(!Array.isArray(list))throw Error('个人模板格式不兼容。')
  if(action==='b2-template-list')return {list,revision:hash(list)}
  if(args.revision!==hash(list))stale()
  const name=args.name?.trim()
  if(!name||name.length>60||/[\\/:]/.test(name))throw Error('请输入不含路径的模板名。')
  const next=list.filter(x=>x.name!==name)
  if(action==='b2-template-save'){
   if(next.length!==list.length)throw Error('已有同名模板，请另取名称。')
   next.push({id:randomUUID(),name,template:portable(instantiate(args.template,'StudioBase'),'StudioBase')})
  }else if(!args.confirm||!list.some(x=>x.name===name&&x.id===args.id))stale()
  await guard()
  if(hash(await local.personalTemplates.get())!==args.revision)stale()
  await local.personalTemplates.save(next)
  return {list:next,revision:hash(next)}
  }
  return action==='b2-template-list'?apply():local.personalTemplates.exclusive(apply)
 }
 throw Error('未知操作。')
}
