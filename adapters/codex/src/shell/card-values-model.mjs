import {effectRows,patchEffect} from './content-model.mjs'
import {baselineChanged,preparePreset} from './content-form.mjs'
import {protectedMembers} from './content-pools.mjs'
import {fileKey} from './model.mjs'

const variableLabels={Damage:'伤害',Block:'格挡',Cards:'抽牌',Energy:'能量',CalculationBase:'计算基数',CalculationExtra:'计算附加值',
  ExtraDamage:'额外伤害',ExtraBlock:'额外格挡',CalculatedDamage:'计算伤害',CalculatedBlock:'计算格挡',HitCount:'次数'}
export const valueLabel=name=>Object.hasOwn(variableLabels,name)?variableLabels[name]+' · '+name:name

// Only the detail pane follows pending edits. The gallery represents the last scan.
export const galleryCard=row=>row.code?.file?row.code:row.item
const modIdentity=state=>state?.project?.modId==null?{}:{modId:state.project.modId}
export function ownsCard(state,file){
  const files=state.manifest?.files||[]
  return (Array.isArray(files)?files:Object.keys(files)).some(path=>fileKey(path)===fileKey(file))
}

export function presetValues(card,generate){
  const rows=effectRows(card).map(({field,label,index,value,after})=>({
    id:field==='power'?'power:'+index:field,name:label,field,index,before:value,after
  }))
  for(const [index,v] of (card.dynamicVars||[]).entries()){
    const before=Number(v.value??0)
    rows.push({id:'var:'+index,name:v.key||v.className,field:'dynamicVars',index,before,after:before+Number(v.upgrade??0)})
  }
  for(const row of rows)if(row.before===row.after)row.linked=row.canSplit=true
  const description=(!card.descriptionManual&&generate?.(card))||card.description||''
  return {rows,revision:JSON.stringify(card),preset:true,description}
}

export function editDescription(data,value){
  if(data.descriptionIssue||typeof data.description!=='string')return data
  return {...data,editedDescription:value}
}

// Keep the original rows and revision together, including while the input is incomplete.
export function editValue(data,id,column,value){
  const row=data.rows.find(r=>r.id===id)
  if(!row||row.readonly||row.derivedFrom||column==='after'&&row.linked&&!row.canSplit)return data
  const edits=new Map(data.edits)
  edits.set(id,{...edits.get(id),[column]:value})
  return {...data,edits}
}

const validNumber=v=>/^-?\d+(?:\.\d{1,6})?$/.test(v)&&Math.abs(Number(v))<=2147483647
export function valueTable(data){
  const changes=[]
  const description=data.editedDescription??data.description
  const textChanged=description!==data.description
  const textError=textChanged&&(data.descriptionIssue||(!description.trim()?'卡牌描述不能为空。':description.length>8192?'卡牌描述不能超过 8192 个字符。':''))
  let issue=textError||''
  const rows=data.rows.map(row=>{
    const edit=data.edits?.get(row.id)
    if(!edit)return row
    const before=edit.before??row.before,after=edit.after??(row.linked?before:row.after)
    let error=''
    if(!validNumber(before)||!validNumber(after))error='请输入 ±2147483647 范围内的数字，最多 6 位小数。'
    else if(data.preset){
      if(!Number.isInteger(+before)||!Number.isInteger(+after))error='预设数值须为整数。'
      else if(+after<+before)error='生成器不支持负的效果升级增量。'
      else if(['draw','energy'].includes(row.field)&&+before===0&&+after>0)error='基础值为 0 时不会生成升级效果，请同时设为 0 或提高基础值。'
      else if(row.field==='power'&&+before<1)error='状态层数至少为 1。'
      else if(row.field!=='dynamicVars'&&+before<0)error='基础效果不能为负数。'
    }
    if(error)issue||=row.name+'：'+error
    else if(+before!==row.before||+after!==row.after)changes.push({id:row.id,before:+before,after:+after})
    return {...row,before,after,error}
  })
  for(const [i,row] of rows.entries()){
    if(!row.derivedFrom||!data.edits?.has(row.derivedFrom))continue
    const base=rows.find(x=>x.id===row.derivedFrom)
    const project=v=>!validNumber(v)?'—':row.derivedKind==='CalculatedDamageVar'?Math.max(0,v):
      row.derivedKind==='CalculatedHitCountVar'?Math.trunc(v):Number(v)
    if(base)rows[i]={...row,before:project(base.before),after:project(base.after)}
  }
  return {rows,changes:issue?[]:changes,description,textChanged,textError,dirty:!!(issue||changes.length||textChanged),issue}
}

export function valuePayload(target,data,preview){
  const {changes,issue,description,textChanged,dirty}=valueTable(data)
  if(issue||!dirty)throw Error(issue||'没有需要保存的变更。')
  if(preview&&(!preview.token||preview.data!==data))throw Error('输入已变更，请重新预览。')
  return {...target,revision:data.revision,changes,...(textChanged?{description}:{}),...(preview?{token:preview.token,confirm:true}:{})}
}

export function presetIssue(ctx,row,revision){
  const {draft}=row
  if(ctx.isCurrentProject?.()===false)return '工程已切换，请重新打开卡牌。'
  const sameName=x=>x.className===draft.className&&!x.isGenerated&&!ownsCard(ctx.state,x.file)
  if(row.code&&sameName(row.code)||ctx.state.project.cards?.some(sameName))return '同名手写卡与预设冲突，不能快捷保存。'
  if(row.conflict)return '文件有冲突，请先核对预览。'
  if(protectedMembers(ctx).has(draft.uid))return '请先完成草稿读取，保存或放弃此卡未完成的草稿。'
  if(baselineChanged(ctx.drafts.cards,draft,revision))return '预设已变更，请撤销修改后重新核对。'
  return ''
}

export function previewPreset(original,data){
  const {changes,description}=valuePayload({},data)
  let card=description===undefined?{...original}:{...original,description,descriptionManual:true}
  for(const {id,before,after} of changes){
    const effect=data.rows.find(x=>x.id===id)
    if(effect.field==='dynamicVars'){
      card={...card,dynamicVars:card.dynamicVars.map((x,i)=>i===effect.index?{...x,value:before,upgrade:after-before}:x)}
    }else card=patchEffect(card,effect,{value:before,after})
  }
  return card
}

export async function saveValues(ctx,row,data){
  const blocked=presetIssue(ctx,row,data.revision)
  if(blocked)throw Error(blocked)
  const card=previewPreset(row.draft,data)
  const {preset,issue}=preparePreset(ctx,card,{valuesOnly:true})
  if(issue)throw Error(issue)
  await ctx.commitReview('card-values-preset',{...modIdentity(ctx.state),baseline:data.revision,preset})
}

export async function renderDetail(ctx,session,card,data){
  const saved=data.preset&&!valueTable(data).dirty
  const current=()=>ctx.isCurrentProject?.()!==false&&(session.working===data||saved&&!session.working)
  if(!current()||!data.preset&&(!card.file||card.uid))return
  const preset=saved?card:data.preset?previewPreset(card,data):null
  const {descriptionRich,descriptionUpgradedRich}=preset?
    await ctx.api('card-values-render-preset',{...modIdentity(ctx.state),preset}):
    await ctx.api('card-values-render',valuePayload(session.target,data))
  if(current())return {...(preset?{...preset,studioPreview:true}:card),descriptionRich,descriptionUpgradedRich}
}

// ctx.view and reviewWarnings live only in the open panel, not in the disk edit buffer.
export function guardValuePreview({state,edits,reviewWarnings},ask){
  const prefix=JSON.stringify(['card-values',state.root,state.project?.modId]).slice(0,-1)+','
  return edits.beforePreview(()=>{
    const count=[...reviewWarnings].filter(key=>key.startsWith(prefix)).length
    return count?ask(count):true
  })
}
export function valueSession(ctx,row){
  const target={projectRoot:ctx.state.root,...modIdentity(ctx.state),file:row.file,className:row.item.className}
  const key=JSON.stringify(['card-values',target.projectRoot,target.modId,...(row.draft?[row.draft.uid]:[target.file,target.className])])
  const notice=ctx.view?.cardValueNotices?.get(key)
  return ctx.view?.cardValues?.get(key)||notice?.undoing||{key,target,...notice}
}
export function pendingValues(ctx,rows){
  const sessions=[...(ctx.view?.cardValues?.values()||[])].filter(s=>s.target.projectRoot===ctx.state.root&&s.target.modId===ctx.state.project?.modId)
  if(!sessions.length)return []
  const byKey=new Map(rows.map(row=>[valueSession(ctx,row).key,row]))
  return sessions.map(session=>({session,row:byKey.get(session.key)}))
}
export function cacheValues(ctx,session,working,dirty=!!working){
  session.working=working
  const {key}=session
  if(dirty){
    if(ctx.view)(ctx.view.cardValues??=new Map()).set(key,session)
    ctx.reviewWarnings?.add(key)
  }else{
    // Record only the result, not the submitted rows, locks or component callbacks.
    if(ctx.view&&!working&&session.message)(ctx.view.cardValueNotices??=new Map()).set(key,{message:session.message,undoToken:session.undoToken})
    ctx.view?.cardValues?.delete(key)
    ctx.reviewWarnings?.delete(key)
  }
  ctx.publishSave?.(key,dirty?'dirty':'idle')
}

export function recordWrite(ctx,session,{backup,backups,undoToken}){
  const paths=backups?.length?backups:[backup]
  session.message='已写回原卡。备份：'+paths.join('、')
  session.undoToken=undoToken
  session.refresh=(session.refresh||0)+1
  cacheValues(ctx,session,null)
}

export async function undoValues(ctx,session,undoToken){
  const {target,key}=session
  const notice=ctx.view?.cardValueNotices?.get(key)
  if(!undoToken||undoToken!==session.undoToken||notice?.undoToken!==undoToken||notice.undoing||session.busy)throw Error('请重新核对上次写入。')
  if(ctx.state.root!==target.projectRoot||ctx.state.project?.modId!==target.modId||ctx.isCurrentProject?.()===false)throw Error('工程已切换。')
  if(ctx.view.cardValues?.has(key))throw Error('请先保存或撤销未提交的修改。')
  notice.undoing=session
  session.busy=true;session.error='';session.notify?.()
  try{
    await ctx.api('card-values-undo',{...target,undoToken,confirm:true})
    session.undoToken=undefined
    session.message='已撤回上次写入。'
    session.refresh=(session.refresh||0)+1
    cacheValues(ctx,session,null)
    if(ctx.isCurrentProject?.()!==false)await ctx.rescan()
  }finally{
    delete notice.undoing
    session.busy=false;session.notify?.()
  }
}
