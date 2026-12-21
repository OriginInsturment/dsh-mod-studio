import {lstat} from 'node:fs/promises'
import path from 'node:path'
import {checkedImplementationFile,readableProjectPart,projectPathKey} from '../../../design.js'
import {fingerprint,optionalText,ownership} from './entry-transaction.mjs'
import {revision,stale} from './review-store.mjs'
import {parseClass} from './entry-csharp.mjs'
import {flowHost,methods,needsEnemy} from './shell/flow-model.mjs'
import {checkRefs} from './shell/flow-status.mjs'
import {renderFlowClass} from './flow-class.mjs'
import {validateLayout,layoutDefaults} from './project-layout.mjs'

const requireOk=(condition,message)=>{if(!condition)throw Error(message)}
const kinds={CardModel:['cards','卡牌'],RelicModel:['relics','遗物'],PowerModel:['powers','状态']}
const same=(a,b)=>typeof a==='string'&&projectPathKey(a)===projectPathKey(b)
const exists=async file=>lstat(file).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e})
const reserved=(manifest,file)=>['files','standalone','released','localization'].some(k=>
 Object.keys(manifest[k]||{}).some(p=>same(p,file)))

// A class is handed over to the normal source editor once created. Never
// remove a created file over an unsaved edit or an imported Godot UID.
export async function checkClassTarget(ctx,file){
 const {root,local,modId}=ctx
 const draft=await local.sourceDraft.get(root,JSON.stringify([modId,file]))
 const journal=await local.sourceDraft.get(root,'journal:'+modId+':'+file)
 requireOk(!draft&&!journal?.pending,'请先处理目标文件的草稿或中断保存。')
 requireOk(!await exists(path.join(root,file+'.uid')),'发现同名 Godot UID，请在 Godot 中核对文件和引用。')
 const manifest=await ownership(root)
 requireOk(!reserved(manifest,file),'目标已由生成器管理或保留。')
 return manifest
}

function availableName(name,namespace,listing,drafts,kind,library){
 const model={cards:'Card',relics:'Relic',powers:'Power'}[kind]
 const base=library==='base'
 const attr=model==='Power'&&base?'':base?'Pool':'Register'+model
 const dependencies=new Set([base?'Custom'+model+'Model':'Mod'+model+'Template',...(attr?[attr,attr+'Attribute']:[]),
  ...({cards:['CardType','CardRarity','TargetType'],powers:['PowerType','PowerStackType'],relics:['RelicRarity']})[kind]])
 const parts=namespace.split('.')
 const scopes=Array.from({length:parts.length+1},(_,i)=>parts.slice(0,i).join('.'))
 const shadows=new Set(scopes.flatMap(scope=>[...dependencies].map(k=>[scope,k].filter(Boolean).join('.'))))
 const localKey=v=>String(v??'').replace(/([a-z0-9])([A-Z])/g,'$1_$2').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'').toUpperCase()
 const key=localKey(name)
 requireOk(key,'类名不能全部由下划线组成。')
 const conflict=v=>typeof v==='string'&&(name.toLowerCase()===v.toLowerCase()||localKey(v)===key)
 for(const f of listing.files){
  if(!/\.cs$/i.test(f.path))continue
  requireOk(!f.large&&!f.parseFailed&&Array.isArray(f.declarations),'无法核实脚本声明，请检查 '+f.path)
  for(const d of f.declarations){
   // Class names are also used for content IDs and the power catalog.
   requireOk(!conflict(d.className),'工程内已有同名声明 · '+f.path)
   const ns=(d.namespace||'').replace(/[@\s]/g,'')
   const full=[ns,d.className].filter(Boolean).join('.')
   requireOk(!shadows.has(full)&&!(kind==='powers'&&/^(CustomPowerModel|ModPowerTemplate)$/i.test(d.className))&&
    ![...shadows].some(k=>ns===k||ns.startsWith(k+'.')),
    '已有声明与框架名称冲突 · '+f.path)
   requireOk(![namespace+'.',namespace+'.'+name+'.'].some(n=>n.startsWith(full+'.'))&&
    !((d.namespace||'')+'.').startsWith(namespace+'.'+name+'.'),'类名与既有命名空间冲突 · '+f.path)
  }
 }
 const reservedName=x=>conflict(x?.className)
 requireOk(!Object.values(drafts||{}).some(x=>Array.isArray(x)?x.some(reservedName):reservedName(x)),'已有同名内容预设，请改用其他类名。')
}

export async function planFlowClass(ctx,{raw,record,listing,data,item,directories,libFile}){
 const {root,modId,current,args}=ctx
 const spec=args.flowClass
 requireOk(args.modId===modId&&!!modId,'工程标识已变化，请重新打开。')
 requireOk(spec&&Object.keys(spec).sort().join(',')==='folder,name,namespace,options,ruleIds','请核对新建类的参数。')
 const {name,namespace,folder,ruleIds,options}=spec
 requireOk(item&&!item.fieldIssue&&!item.ownershipReview&&!item.needsSourceReview&&!item.sources.some(s=>s.stale),'请先处理条目来源、字段和归属。')
 requireOk(Array.isArray(ruleIds)&&ruleIds.length>0&&ruleIds.length<=3&&new Set(ruleIds).size===ruleIds.length,'请选择 1–3 条不同的编排。')
 const rules=ruleIds.map(id=>item.rules.find(r=>r.id===id))
 requireOk(rules.every(r=>r?.flow&&!r.file&&!r.invalidBinding&&!r.extraBindings?.length),'只可选择同一条目中尚未绑定的有效编排。')
 const flows=rules.map(r=>r.flow)
 const library=current.project.library
 const text=renderFlowClass({library,namespace,name,flows,options})
 const [kind,label]=kinds[flowHost[flows[0].trigger]]
 return planNewClass(ctx,{raw,record,listing,data,item,directories,libFile},{kind,label,text,namespace,name,folder,rules})
}

export async function planNewClass(ctx,{raw,record,listing,data,item,directories,libFile},{kind,label,text,namespace,name,folder,rules=[],resource}){
 const {root,modId,current}=ctx
 const library=current.project.library
 const layoutRaw=await optionalText(root,'.modstudio/layout.json')
 const layout=layoutRaw===null?layoutDefaults():validateLayout(JSON.parse(layoutRaw.replace(/^\uFEFF/,'')))
 requireOk(layout?.modules[kind].mode!=='off','请在工程设置中启用'+label+'目录。')
 requireOk(typeof folder==='string'&&/^Scripts(?:\/[\p{L}\p{N}_-]+){0,8}$/u.test(folder)&&folder.split('/').every(readableProjectPart)&&
  !/\/(?:ModStudio|Pools|Registries)(?:\/|$)/i.test(folder),'请使用有效的 Scripts 目录，不能写入保留目录。')
 const file=checkedImplementationFile(folder+'/'+name+'.cs')
 requireOk(file.length<=300&&!/Pool\.cs$/i.test(file)&&Buffer.byteLength(text)<=524288,'文件名受保护、路径过长或内容超过 512 KiB。')
 const missing=await directories(root,folder,false)
 const manifest=await checkClassTarget(ctx,file)
 requireOk(!data.objectOutputs.some(o=>same(o.file,file))&&!listing.files.some(f=>same(f.path,file))&&
  !await exists(path.join(root,file)),'同名文件已存在或已被占用，不能覆盖。')
 requireOk(!data.library.items.some(x=>x.rules.some(r=>[r,...r.extraBindings||[]].some(b=>same(b.file,file)))),'该路径已有机制绑定，请更换路径或核对旧绑定。')
 const checkNames=async()=>availableName(name,namespace,listing,await ctx.readFlowDrafts(),kind,library)
 await checkNames()
 const flowBindings=[]
 const savedItem=item&&record.library.items.find(x=>x.id===item.id)
 if(resource){
  const resources=record.resources??=[]
  requireOk(Array.isArray(resources)&&resources.length<64,'战斗资源记录已满或不兼容。')
  requireOk(!data.catalog.some(x=>x.kind==='resource'&&(x.type.toLowerCase()===(namespace+'.'+name).toLowerCase()||same(x.file,file))),'资源类型或路径已经登记，请为新资源另取类名。')
  resources.push({spec:resource,library,hash:fingerprint(text)})
  flowBindings.push({name:'战斗开始',method:'BeforeCombatStart'},{name:'自己回合开始',method:'AfterPlayerTurnStartEarly'},{name:'战斗结束',method:'AfterCombatEnd'})
 }
 for(const rule of rules){
  const flow=rule.flow,method=methods[flow.trigger]
  checkRefs(flow,data.catalog,file)
  const key=kind==='powers'?'power':flow.steps.some(needsEnemy)?'enemy':'normal'
  const check=await parseClass(text,{kind:'flowTarget',className:method,namespace,key})
  requireOk(!check.error&&check.async&&check.method===method&&check.className===name&&check.namespace===namespace,check.error||'无法验证新建类的方法。')
  const saved=savedItem.rules.find(r=>r.id===rule.id)
  requireOk(saved?.flow&&!saved.file,'编排记录已变化，请刷新。')
  Object.assign(saved,{file,method})
  flowBindings.push({name:rule.name,method})
 }
 const after=JSON.stringify(record,null,2)
 requireOk(Buffer.byteLength(after)<=6*1024*1024,'机制库超过可恢复修改的大小。')
 const stamp=revision(root,['flow-class-v1',modId,library,data.revision,layoutRaw,manifest,file,missing,flowBindings,raw===null?null:fingerprint(raw),fingerprint(after),fingerprint(text)])
 const framework=library==='base'?'BaseLib':'RitsuLib'
 const enabled=resource?.hud&&resource.hud.mode!=='off'
 const skipped=[resource?(enabled?'共享池遗物，需实际持有。'+(resource.hud.mode==='switch'?'仅允许单人出牌阶段点击切换。':'游戏表盘仅显示。'):'共享池遗物，需实际持有。游戏显示当前槽数值，配色仅用于创作台。'):kind==='cards'?'无色牌池，默认不可升级。':kind==='relics'?'使用共享遗物池。':'计数叠层，默认合并。']
 const preview={file,stamp,...(resource?{resource}:{}),namespace,name,folder,missing,mode:framework+' · '+label,folderFrom:'新建类设置',nsFrom:'新建类设置',skipped,before:null,text,flowBindings,unchanged:false}
 const resourcePeers=resource?listing.files.filter(f=>/\.cs$/i.test(f.path)).map(f=>[f.path,f.fingerprint]):undefined
 const changes=[{file,before:null,after:text,flowBindings,...(resource?{resourcePeers}:{})},{file:libFile,before:raw,after}]
 const validate=async()=>{
  await ctx.guard()
  await checkClassTarget(ctx,file)
  const scan=await ctx.reads.fileList()
  const source=scan.files.find(f=>f.path===file)
  requireOk(source?.origin==='手写'&&source.fingerprint===fingerprint(text)&&source.declarations?.length===(resource?.hud?.mode==='switch'?3:1)&&
   flowBindings.every(b=>source.declarations.find(d=>d.className===name)?.members.filter(m=>m.kind==='方法'&&m.name===b.method).length===1),'新文件或方法未被工程正确识别，已停止生成。')
  const baseline=files=>files.filter(f=>/\.cs$/i.test(f.path)&&f.path!==file).map(f=>[f.path,f.fingerprint])
  if(revision(root,baseline(scan.files))!==revision(root,baseline(listing.files)))stale('其他脚本已变更，请重新预览。')
 }
 return {preview,changes,validate,checkNames}
}
