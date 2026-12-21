import {checkRefs} from './shell/flow-status.mjs'
import {parseClass} from './entry-csharp.mjs'
import {flowCode,resourcePlayGate} from './shell/flow-code.mjs'
import {methods,flowHost,needsEnemy} from './shell/flow-model.mjs'
import {mechanismLibrary} from './mechanism-library.mjs'
import {revision,stale} from './review-store.mjs'
import {ownership,fingerprint,readExact} from './entry-transaction.mjs'
import {projectPathKey} from '../../../design.js'

const required=(value,message)=>{if(!value)throw Error(message)}
const parameterNames={
 OnPlay:['choiceContext','cardPlay'],AfterCardPlayed:['choiceContext','cardPlay'],
 AfterPlayerTurnStart:['choiceContext','player'],BeforeSideTurnEnd:['choiceContext','side','participants']
}
const keyOf=b=>typeof b.method==='string'?b.method.split('(')[0].replace(/\s/g,'').replace(/^@/,''):''
const isProtected=(manifest,path)=>[manifest.files,manifest.standalone].some(m=>Object.keys(m||{}).some(p=>projectPathKey(p)===projectPathKey(path)))||
 /^scripts\/modstudio\/generated\//i.test(path)

function flowRef(flow){
 const method=methods[flow.trigger]
 return {kind:'flowTarget',className:method,key:flowHost[flow.trigger]==='PowerModel'?'power':flow.steps.some(needsEnemy)?'enemy':'normal'}
}
function lineEnding(text){
 const endings=new Set(text.match(/\r\n?|\n/g)||[])
 required(endings.size<2&&!endings.has('\r'),'存在混合换行或旧式换行，请先在编辑器中统一。')
 return [...endings][0]||'\n'
}
function checkCost(text,flow){
 if(flow.trigger!=='play')return
 const cost=resourcePlayGate(flow)
 const gates=text.split(/\r?\n/).filter(l=>l.includes('/* studio-cost */')).map(l=>l.trim())
 required(gates.length===(cost?1:0)&&(!cost||gates[0]===cost),'首步资源消耗与当前 IsPlayable 不一致，请同步出牌条件后再更新方法，或从未绑定编排新建卡牌。')
}
export async function flowReplacement(text,flow){
 checkCost(text,flow)
 const ref=flowRef(flow),method=ref.className
 const target=await parseClass(text,ref)
 required(!target.error&&target.async&&target.method===method,target.error||'无法核对方法。')
 const {start,end,line,parameters,className,namespace}=target
 required(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&end>start&&end<=text.length,'方法范围无效。')
 const names=parameterNames[method]
 required(names&&parameters.length===names.length&&!parameters.some(p=>['Owner','Amount','currentPower','flowPlayer','flowStacks','flowTarget','global','self','counter','amount','prefs','cards','selected','target','i'].includes(p)),'参数与生成代码冲突。')
 const namesByPosition=new Map(names.map((k,i)=>[k,parameters[i]]))
 const newline=lineEnding(text)
 const indent=text.slice(text.lastIndexOf('\n',start-1)+1,start).match(/^[\t ]*/)[0]
 const lines=flowCode(flow).split('\n').slice(1)
 const body=lines.map((s,i)=>s?(i?indent:'')+s.replace(/(?<![.:])\b(choiceContext|cardPlay|side|participants|player)\b/g,x=>namesByPosition.get(x)??x):'').join(newline)
 const after=text.slice(0,start)+body+text.slice(end)
 required(Buffer.byteLength(after)<=512*1024,'生成后文件超过 512 KiB。')
 const next=await parseClass(after,ref)
 required(!next.error&&next.start===start&&next.end===start+body.length&&next.className===className&&next.namespace===namespace&&next.method===method&&JSON.stringify(next.parameters)===JSON.stringify(parameters),'修改后未通过 C# 语法或方法范围检查。')
 return {after,method,line,start,end,className,namespace,oldBody:text.slice(start,end),body}
}

// invalidBinding is an aggregate flag. Permit only a missing primary method.
function checkInsertionBindings(rule,files){
 required(rule.invalidBinding&&rule.boundLine===0&&rule.method===methods[rule.flow.trigger],
  '新增方法时请仅绑定触发时机对应的方法名，不能填签名或别名。')
 const seen=new Set()
 for(const b of rule.extraBindings||[]){
  const file=files.find(f=>f.path===b.file)
  const signature=typeof b.method==='string'&&b.method.replace(/\s/g,'')
  const matches=file?.declarations?.flatMap(d=>d.members).filter(m=>
   ['方法','构造','运算符','转换','析构'].includes(m.kind)&&(m.name===signature||m.signature.replace(/\s/g,'')===signature))
  required(signature&&matches?.length===1&&!seen.has(matches[0]),'附加绑定失效或重复，请先核对。')
  seen.add(matches[0])
 }
}
async function flowInsertion(text,flow,files){
 checkCost(text,flow)
 const ref=flowRef(flow)
 const target=await parseClass(text,ref,['insert'])
 required(target.insert&&target.method===ref.className,target.error||'找不到安全的插入位置。')
 const {start,method,namespace,className,ownerStart,memberStart}=target
 required(Number.isSafeInteger(start)&&start>ownerStart&&start<text.length,'插入位置无效。')
 const sources=files.filter(f=>/\.cs$/i.test(f.path))
 required(sources.every(f=>!f.parseFailed&&f.declarations),'有未能解析的 C# 文件，无法排除其他声明。')
 const canonical=ns=>ns.replace(/[\s@]/g,'')
 const matches=sources.flatMap(f=>f.declarations).filter(d=>d.className===className&&
  (canonical(d.namespace)===canonical(namespace)||/[\\/]/.test(d.namespace+namespace)))
 required(matches.length===1&&!matches[0].partial,'存在同名类或分部声明，无法安全新增方法。')
 const newline=lineEnding(text)
 const indentAt=i=>text.slice(text.lastIndexOf('\n',i-1)+1,i).match(/^\uFEFF?([\t ]*)/)[1]
 const outer=indentAt(ownerStart),last=memberStart==null?'':indentAt(memberStart)
 const indent=last.startsWith(outer)&&last.length>outer.length?last:outer+'    '
 const inline=text[start-1]!=='\n'
 const prefix=inline?newline:''
 const suffix=newline+(inline?outer:'')
 const code=flowCode(flow).split('\n').map(s=>s?indent+s:'').join(newline)
 const body=prefix+code+suffix
 const after=text.slice(0,start)+body+text.slice(start)
 required(Buffer.byteLength(after)<=512*1024,'生成后文件超过 512 KiB。')
 const next=await parseClass(after,ref)
 required(!next.error&&next.className===className&&next.namespace===namespace&&next.method===method&&
  next.start===start+prefix.length+code.indexOf('{')&&next.end===start+prefix.length+code.length&&
  JSON.stringify(next.parameters)===JSON.stringify(parameterNames[method]),'新增后未通过 C# 语法或方法范围检查。')
 return {after,method,line:next.line-1,start,end:start,className,namespace,oldBody:'',body,insert:true}
}

// Runs under the same project lock and per-file journal as the source editor.
// Reconstruct the whole change from a saved, reviewed rule on every request.
export async function flowWrite({root,modId,args,reads,guard,local,history,journal,writable,record,manifest,disk,stamp}){
 const {path,itemId,ruleId,operation}=args
 required(args.modId===modId&&modId&&typeof itemId==='string'&&typeof ruleId==='string','工程身份或机制标识已变化。')
 required(['preview','apply','undo-preview','undo'].includes(operation),'未知编排操作。')
 required(writable&&!isProtected(manifest,path)&&!record&&!history.pending,'只可修改没有草稿或待恢复操作的手写 Scripts 文件。生成文件请回到对应预设编辑。')
 const applying=operation==='apply'||operation==='undo'
 const undo=operation.startsWith('undo')
 const before=disk.text
 required(!/^[\t \uFEFF]*(?:\/\/|\/\*|\*)\s*<auto[- ]?generated\b/im.test(before)&&!/\.(?:g|generated|designer)\.cs$/i.test(path),'自动生成的文件不可直接替换。')
 const id=JSON.stringify([modId,path])
 const load=async()=>{
  const listing=await reads.fileList()
  const file=listing.files.find(x=>x.path===path)
  required(file&&!file.large&&!file.parseFailed&&file.origin==='手写'&&file.fingerprint===fingerprint(before),'文件已变化或非手写 C#，请刷新机制库。')
  const data=await mechanismLibrary(root,modId,{action:'mechanism-library-read'},{...reads,fileList:async()=>listing},guard)
  if(data.revision!==args.libraryRevision||data.migration)stale('机制库、设计文档或源码已变化，请刷新后重新预览。')
  const item=data.library.items.find(x=>x.id===itemId)
  const rule=item?.rules.find(x=>x.id===ruleId)
  required(rule?.flow&&rule.file===path,'请先保存编排，并绑定正确的主文件。')
  if(!undo)checkRefs(rule.flow,data.catalog,path)
  return {item,rule,data,files:listing.files}
 }
 const {item,rule,data,files}=await load()
 const last=history.history[0]
 const prior=last?.changes?.length===1&&last.changes[0]
 const meta=prior?.flow
 const same=!!(meta&&last.identity===path&&prior.file===path&&meta.itemId===itemId&&meta.ruleId===ruleId&&prior.after===before)
 const targetMethod=undo?meta?.method:methods[rule.flow.trigger]
 required(targetMethod&&keyOf(rule)===targetMethod,'主方法不匹配或本机暂无对应撤销记录，请核对绑定。')
 const competing=data.library.items.some(x=>x.rules.some(r=>[r,...r.extraBindings||[]].some(b=>b!==rule&&projectPathKey(b.file)===projectPathKey(path)&&keyOf(b)===targetMethod)))
 required(!competing,'该方法还绑定了其他细则，请先合并逻辑或解除重复绑定。')
 let after,preview
 if(undo){
  required(same&&meta.method===keyOf(rule)&&rule.boundLine,'本机没有可撤销的对应写入，或文件已再次修改。')
  after=prior.before
  preview={...meta,before:before.slice(meta.start,meta.newEnd),after:after.slice(meta.start,meta.end)}
 }else{
  required(!item.needsSourceReview&&!item.sources.some(s=>s.stale)&&!item.fieldIssue,'请先处理条目来源或字段问题。')
  const insert=!rule.boundLine
  if(insert)checkInsertionBindings(rule,files)
  else required(!rule.invalidBinding,'存在失效的方法绑定，请重新绑定。')
  const e=insert?await flowInsertion(before,rule.flow,files):await flowReplacement(before,rule.flow)
  after=e.after
  preview={itemId,ruleId,method:e.method,className:e.className,namespace:e.namespace,line:e.line,start:e.start,end:e.end,newEnd:e.start+e.body.length,before:e.oldBody,after:e.body,...(insert?{insert:true}:{})}
 }
 const token=revision(root,['flow-method-v1',modId,itemId,ruleId,path,undo,stamp,data.revision,preview,fingerprint(after)])
 if(!applying)return {...preview,path,token,undo,canUndo:same,unchanged:before===after,hadBackup:!!last,ruleName:rule.name}
 if(!undo&&!!preview.insert!==(args.allowInsert===true))stale('请按预览明确确认新增方法或替换方法体。')
 if(args.confirm!==true||args.token!==token||before===after)stale('确认信息或源码已变化，请重新预览。')
 const checkSource=async()=>{
  await guard()
  if(await local.sourceDraft.get(root,id)||revision(root,await ownership(root))!==revision(root,manifest))stale('文件归属或草稿已变化。')
 }
 await load()
 await checkSource()
 if((await readExact(root,path))!==before)stale()
 const {before:oldBody,after:newBody,...identity}=preview
 const change={file:path,before,after,...(!undo?{flow:identity}:{})}
 const result=await journal.commit(history,path,[change],undo?last.id:null,checkSource)
 return {...result,path,method:preview.method,line:preview.line,undo}
}
