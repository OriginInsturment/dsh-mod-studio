import {randomUUID} from 'node:crypto'
import {readWorkspace,withWorkspaceLock,hash,stale} from './review-store.mjs'
import {collectFields,editFields,patchSelected,fieldSnapshot} from './field-sources.mjs'
import {resolveField,balanceValue} from './field-sync.mjs'
import {prepareProposal} from './proposal-workspace.mjs'
import {applyGroup,writtenFields} from './proposal-transaction.mjs'
import {codeDiff} from './implementation-diff.mjs'
import {optionalText} from './entry-transaction.mjs'

const invalid=()=>stale('字段、引用或工程已经变化，请重新读取并预览。')
const bucket=kind=>kind==='character'?'characters':kind
const rowName=({id,name,label})=>({id,name,label})
const notes=text=>{
  if(typeof text!=='string'||text.length>8000||!text.isWellFormed()||text.includes('\0'))throw Error('更新说明须为 8000 字以内的文本。')
  return text
}
function readBook(ledger,modId){
  const saved=ledger.fieldSync
  if(!saved)return {modId,modes:{},bases:{},history:[]}
  const {checksum,...book}=saved
  if(checksum!==hash(book)||book.modId!==modId||!Array.isArray(book.history))stale('字段历史与当前工程不符，未覆盖。')
  return structuredClone(book)
}
const saveBook=(ledger,book)=>({...ledger,fieldSync:{...book,checksum:hash(book)}})
const sourceKey=r=>hash([r.kind,r.className,r.uid,r.designId,r.file])
function describe(row,book,written){
  const mode=book.modes[row.key]??'suggest'
  const saved=book.bases[row.id]
  let known=saved?.source===sourceKey(row)&&saved.seq===row.seq?saved:row.observation
  const last=written.get(JSON.stringify([row.uid,row.key]))
  if(last?.source===sourceKey(row)&&last.seq===row.seq&&last.anchor===known?.anchor)known=last
  const base=known?.value??row.baseline
  // A confirmed choice can deliberately leave the document and disk alone.
  // Compare each of them to the observation at that confirmation.
  const observed=key=>known&&known[key]===row[key]?base:row[key]
  let {action,value}=resolveField({base,doc:observed('doc'),code:observed('code'),form:row.form,
    unique:row.unique&&row.editable,external:row.external,auto:mode==='auto'})
  const conflict=action==='conflict'
  if(mode==='off'&&!conflict){action='off';value=undefined}
  const differs=[row.doc,row.code].some(v=>v!==undefined&&v!==row.form)
  const reason=row.reason||(action==='same'&&differs?'已确认保留不同来源的值。':base===undefined?'未确认基线，请手动核对。':undefined)
  return {...row,mode,base,value,action,reason,anchor:known?.anchor,codeWritable:row.writable===true&&row.form!==row.code&&!conflict}
}

function qualify(rows){
  const names=new Map()
  for(const r of rows){
    if(!names.has(r.name))names.set(r.name,new Set())
    names.get(r.name).add(r.className)
  }
  return rows.map(r=>names.get(r.name).size>1?{...r,name:r.name+' ('+r.className+')'}:r)
}
const compact=drafts=>qualify(fieldSnapshot(drafts)).map(r=>({...rowName(r),form:r.form}))

function selectRows(rows,ids){
  const index=new Map(rows.map(r=>[r.id,r]))
  if(!Array.isArray(ids)||!ids.length||ids.length>rows.length||new Set(ids).size!==ids.length||
    !ids.every(id=>index.has(id)))throw Error('请核对所选字段，不允许重复或未知条目。')
  return ids.map(id=>index.get(id))
}

function proposeLocal(snap,args){
  const {rows,drafts}=snap,edits=[],exceptions=[]
  const balance=args.balance
  if(!!balance===!!args.edits||!balance&&!Array.isArray(args.edits))invalid()
  const source=selectRows(rows,balance?balance.ids:args.edits.map(e=>e?.id))
  const skip=(row,reason)=>exceptions.push({...rowName(row),reason})
  const groups=new Map()
  for(const [i,row] of source.entries()){
    if(!row.editable||row.external){skip(row,row.reason||'此项只读。');continue}
    if(balance&&(row.action==='conflict'||!row.unique)){
      skip(row,'来源存在冲突或不明确，请先逐项合并。');continue
    }
    const value=balance?balanceValue(row.form,balance):args.edits[i].value
    if(!Number.isSafeInteger(value)||value<row.min||value>row.max){
      if(!balance)throw Error(row.label+'超出允许范围。')
      skip(row,'调整后超出 '+row.min+' 至 '+row.max+'，已跳过。');continue
    }
    if(balance&&value===row.form){skip(row,'取整后数值未变化。');continue}
    if(!groups.has(row.uid))groups.set(row.uid,[])
    groups.get(row.uid).push({row,value})
  }
  for(const group of groups.values()){
    const patch=group.map(({row,value})=>({id:row.id,value}))
    if(balance){
      try{editFields(drafts,rows,patch)}
      catch(e){for(const {row} of group)skip(row,e.message);continue}
    }
    edits.push(...patch)
  }
  const changes=selectChanges(rows,edits)
  const next=edits.length?editFields(drafts,rows,edits):drafts
  return {drafts:next,changes,exceptions,notes:changes.map(c=>c.name+' · '+c.label+' '+c.before+' → '+c.after).join('\n').slice(0,8000)}
}
function selectChanges(rows,edits){
  const index=new Map(rows.map(r=>[r.id,r]))
  return edits.map(({id,value})=>{
    const row=index.get(id)
    return {...rowName(row),before:row.form,after:value}
  })
}

// Persist only the affected presets. The version check also covers references,
// the rest of the library, source files and unsaved edits.
function capturePresets(drafts,selected){
  return [...new Map(selected.map(r=>[r.uid,r])).values()].map(({kind,uid})=>{
    const key=bucket(kind),preset=drafts[key].find(p=>p.uid===uid)
    if(!preset)invalid()
    return {key,uid,preset}
  })
}
function restore(snap,entry){
  const next=structuredClone(snap.drafts)
  for(const {key,uid,preset} of entry.originals){
    const index=next[key].findIndex(p=>p.uid===uid)
    if(index<0||next[key][index].className!==preset.className)invalid()
    next[key][index]=structuredClone(preset)
    if(key==='characters'&&next.character?.uid===uid)next.character=structuredClone(preset)
  }
  return next
}

export function createFieldSync({local,reviews,buffers,revisions,scanCurrent,verify,guard,checkpoint}){
  const plans=new Map()
  function keep(snap,token,plan){
    while(plans.size>=24)plans.delete(plans.keys().next().value)
    plans.set(token,{...plan,revision:snap.revision,expires:Date.now()+600000})
  }
  async function snapshot(identity,writing){
    const {root,modId}=identity
    await verify(identity)
    const fresh=await scanCurrent(root,modId)
    if(!writing)await guard(fresh)
    const drafts=await reviews.readDrafts(fresh),ledger=await reviews.unlocked(root)
    const workspace=await readWorkspace(root)
    const edits=await buffers.read(root),cards=await revisions.read(root)
    const current={...fresh,workspace,buffers:[...edits,...cards]}
    const book=readBook(ledger,modId)
    const material={current,drafts,workspace,ledger}
    const raw=await collectFields(material)
    const written=await writtenFields(identity,local.implementationGroups,writing)
    const rows=qualify(raw.map(r=>describe(r,book,written)))
    const version=String(current.project.version||'未设版本')
    const definition=current.project.modJsonFile?await optionalText(root,current.project.modJsonFile):null
    const references=hash([root,modId,current.project.library,current.project.namespace,workspace,ledger.bindings,
      ledger.pending,ledger.links,ledger.undo?.map(r=>[r.undoId,r.revertedAt]),current.manifest,
      current.scan.items.map(r=>[r.file,r.className,r.sourceDigest]),current.buffers.map(b=>[b.id,b.rev])])
    const stateHash=hash([references,drafts])
    const revision=hash([stateHash,version,definition,rows,book,ledger.epoch])
    const modes=Object.fromEntries(rows.map(r=>[r.key,r.mode]))
    const canUndo=r=>!r.undoOf&&!r.revertedAt&&r.after===stateHash&&r.id===book.history.find(x=>!x.revertedAt&&!x.undoOf)?.id
    const history=book.history.map(r=>({id:r.id,at:r.at,version:r.version,changes:r.changes,notes:r.notes,canUndo:canUndo(r),
      snapshot:r.snapshot,initial:r.initial}))
    return {...material,raw,rows,book,edits,revision,references,version,view:{revision,version,rows,modes,history}}
  }
  async function save(identity,snap,plan,undo){
    const {book,ledger,rows,current,workspace,version,references}=snap
    const {drafts,changes}=plan
    const selected=changes.map(c=>rows.find(r=>r.id===c.id)).filter(Boolean)
    const entry={id:randomUUID(),at:new Date().toISOString(),version,changes,notes:notes(plan.notes),
      after:hash([references,drafts]),snapshot:compact(drafts),...(!book.history.length?{initial:compact(snap.drafts)}:{})}
    if(undo){
      undo.revertedAt=entry.at
      entry.undoOf=undo.id
      for(const [id,base] of Object.entries(undo.previous)){
        if(base)book.bases[id]=base
        else delete book.bases[id]
      }
    }else{
      entry.originals=capturePresets(snap.drafts,selected)
      entry.previous={}
      for(const [i,r] of selected.entries()){
        entry.previous[r.id]=book.bases[r.id]??null
        book.bases[r.id]={anchor:entry.id,uid:r.uid,key:r.key,source:sourceKey(r),className:r.className,designId:r.designId,
          value:changes[i].after,doc:r.doc,code:r.code,file:r.file,seq:r.seq}
      }
    }
    book.history.unshift(entry)
    await verify(identity)
    const next=saveBook(ledger,book)
    const saved=await reviews.commit({...current,buffers:snap.edits},ledger,{drafts,design:workspace,next,fieldsOnly:true})
    const result=await snapshot(identity)
    const {buffers:ignored,workspace:unused,...state}=result.current
    return {...result.view,state:{...state,drafts:saved.drafts,reviewEpoch:saved.reviewEpoch}}
  }
  async function codePlan(identity,snap,ids){
    const selected=selectRows(snap.rows,ids)
    const allowed=selected.filter(r=>r.codeWritable)
    const {changes,exceptions}=allowed.length?await patchSelected(snap,snap.raw,allowed.map(r=>r.id)):{changes:[],exceptions:[]}
    for(const r of selected)if(!r.codeWritable)exceptions.push({...rowName(r),reason:r.action==='conflict'?'请先解决同步冲突。':r.reason||'没有需要修改的可写数值。'})
    if(!changes.length)return {changes:[],exceptions,compileStatus:'skipped',diagnostics:[]}
    const token=randomUUID()
    const items=capturePresets(snap.drafts,selected.filter(r=>changes.some(c=>c.file===r.file)))
    const scope={...identity,groupId:token,revision:snap.revision,approvedFiles:changes.map(c=>c.file),
      fields:allowed.filter(r=>!exceptions.some(e=>e.id===r.id)&&changes.some(c=>c.file===r.file))
        .map(r=>({uid:r.uid,key:r.key,file:r.file,className:r.className,designId:r.designId,source:sourceKey(r),
          anchor:r.anchor,seq:r.seq,value:r.form,code:r.form,doc:r.doc})),
      presetRevisions:Object.fromEntries(items.map(x=>[x.uid,hash(x.preset)])),
      items:items.map(x=>({id:x.uid,name:x.preset.title||x.preset.className,kind:x.key,
        files:[...new Set(selected.filter(r=>r.uid===x.uid).map(r=>r.file))]}))}
    const receipt=await prepareProposal(scope,changes)
    const {compileStatus,diagnostics}=receipt
    if(compileStatus!=='failed')keep(snap,token,{receipt})
    const diff=changes.map(c=>({...c,creating:false,diff:codeDiff(c.before,c.after),notes:[],
      summary:selected.filter(r=>r.file===c.file&&!exceptions.some(e=>e.id===r.id)).map(r=>r.label+' '+r.code+' → '+r.form).join('，')}))
    return {token,changes:diff,exceptions,compileStatus,diagnostics}
  }
  async function writeCode(identity,snap,token,receipt){
    const {root,modId}=identity
    const busy=await local.implementation.get(root,modId)
    if(busy?.jobId&&busy.until>Date.now())throw Error('请先结束正在运行的实现任务。')
    const store=local.implementationGroups
    let invalidated=false
    const result=await applyGroup(receipt,{confirm:true,groupId:token,digest:receipt.digest},{
      store:{...store,save:async(path,data)=>{
        if(!invalidated){await local.compile.save(root,null);invalidated=true}
        await store.save(path,data)
      }},checkpoint,
      verify:async full=>{
        if(full){if((await snapshot(identity,token)).revision!==snap.revision)invalid()}
        else await verify(identity)
      },
      consume:()=>{if(!plans.delete(token))invalid()}
    })
    try{await scanCurrent(root,modId)}catch{result.refreshWarning='操作已记录，请重新扫描工程。'}
    return result
  }
  async function dispatch(identity,args){
    const action=args.action.slice('entry-fields-'.length)
    const snap=await snapshot(identity)
    const {book,ledger,view,revision,rows}=snap
    if(action==='read')return view
    if(action==='apply'||action==='code-apply'){
      const plan=plans.get(args.token)
      if(args.confirm!==true||!plan||plan.expires<=Date.now()||plan.revision!==revision||
        !!plan.receipt!==(action==='code-apply')||Object.keys(args).some(k=>
          !['action','projectRoot','modId','confirm','token'].includes(k)&&!(action==='apply'&&k==='notes')))invalid()
      if(plan.receipt)return writeCode(identity,snap,args.token,plan.receipt)
      plans.delete(args.token)
      return save(identity,snap,{...plan,notes:args.notes??plan.notes})
    }
    if(args.revision!==revision)invalid()
    if(action==='preview'){
      const {changes,exceptions,notes,drafts}=proposeLocal(snap,args)
      const token=randomUUID()
      if(changes.length)keep(snap,token,{drafts,changes,notes})
      return {token,changes,exceptions,notes}
    }
    if(action==='code-preview')return codePlan(identity,snap,args.ids)
    if(action==='auto'&&args.confirm===true){
      const edits=rows.filter(r=>r.action==='draft').map(r=>({id:r.id,value:r.value}))
      if(!edits.length)throw Error('没有可自动同步的字段。')
      return save(identity,snap,proposeLocal(snap,{edits}))
    }
    if(action==='undo'&&args.confirm===true){
      if(!view.history.some(r=>r.id===args.id&&r.canUndo))invalid()
      const record=book.history.find(r=>r.id===args.id)
      const changes=record.changes.map(c=>({...c,before:c.after,after:c.before}))
      return save(identity,snap,{drafts:restore(snap,record),changes,notes:'撤销 '+record.at},record)
    }
    if(action==='settings'){
      if(!args.modes||typeof args.modes!=='object'||Array.isArray(args.modes)||Object.entries(args.modes)
        .some(([key,mode])=>!Object.hasOwn(view.modes,key)||!['auto','suggest','off'].includes(mode)))invalid()
      Object.assign(book.modes,args.modes)
    }else if(action==='notes'){
      const entry=book.history.find(r=>r.id===args.id)
      if(!entry)invalid()
      entry.notes=notes(args.notes)
    }else invalid()
    await verify(identity)
    await local.review.save(identity.root,saveBook(ledger,book))
    return (await snapshot(identity)).view
  }
  return {
    async run(current,args){
      const identity={root:current.root,modId:current.project.modId}
      await verify(identity)
      return withWorkspaceLock(identity.root,()=>dispatch(identity,args))
    },
    reset:()=>plans.clear()
  }
}
