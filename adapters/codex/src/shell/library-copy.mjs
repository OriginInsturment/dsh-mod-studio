import {entryCall} from './entry-editor.mjs'
import {simpleTrigger} from './content-catalog.mjs'

const keys={Type:'powerType',StackType:'stackType',Rarity:'rarity',Usage:'usage',Target:'target','OnUse.Heal':'heal'}
const localized={title:'title',description:'description',extraCardText:'extraText'}
// The scan is context, not a write target. Ignore cached changes to fields
// that disappeared or became read-only since the last successful read.
export function sourceLibraryModel(source,fields,values,language){
  const draft={...source},index=new Map(),locales=[],effects=[]
  const languages=[...new Set(fields.filter(f=>f.key.startsWith('locale:')).map(f=>f.key.split(':')[1]))]
  const lang=languages.includes(language)?language:languages.includes('zhs')?'zhs':languages[0]
  for(const f of fields){
    const row={...f,value:!f.readOnly&&Object.hasOwn(values,f.key)?values[f.key]:f.value}
    if(f.key.startsWith('locale:')){
      const match=/^locale:([^:]+):[^.]+\.(.+)$/.exec(f.key)
      if(match?.[1]!==lang)continue
      const suffix=match[2]
      locales.push({...row,suffix,primary:Object.hasOwn(localized,suffix)})
      index.set(localized[suffix]||suffix,row)
    }else if(Object.hasOwn(keys,f.key))index.set(keys[f.key],row)
    else effects.push(row)
  }
  for(const key of [...Object.values(keys),...Object.values(localized)]){
    const row=index.get(key)
    if(row?.value!=null)draft[key]=row.value
  }
  if(source.stages)draft.stages=source.stages.map(s=>{
    const page='pages.'+s.id
    return {...s,description:index.get(page+'.description')?.value??s.description,
      options:(s.options||[]).map(o=>{
        const id=page+'.options.'+o.id
        const description=index.get(id+'.description')?.value
        const title=index.get(id+'.title')?.value??index.get(id)?.value??o.title
        return {...o,title,...(description!=null?{description}:{})}
      })}
  })
  return {draft,index,effects,locales,languages,lang}
}

export async function readLibraryCopy(ctx,ref,source){
  const data=await entryCall(ctx,ref,'entry-read',{mode:'source'})
  if(data.recoveryId)throw Error('请先恢复未完成的原文件修改。')
  if(!Array.isArray(data.fields))throw Error('未能核对原文件，请重新扫描后重试。')
  const {draft,index,effects}=sourceLibraryModel(source,data.fields,{})
  const notes=[]
  for(const [key,field] of index){
    if(field.value==null&&Object.hasOwn(keys,field.key))draft[key]=''
  }
  if(ctx.tab==='powers'){
    // The scanner also returns Buff and Counter when declarations are absent.
    if(!index.has('powerType')&&draft.powerType==='Buff')draft.powerType=''
    if(!index.has('stackType')&&draft.stackType==='Counter')draft.stackType=''
  }
  if(ctx.tab==='potions'){
    // Scanning uses zero for absent native variables. A direct literal in
    // OnUse, including a literal zero, is more specific than that summary.
    for(const key of ['heal','energy','cards']){
      if(!index.has(key)&&draft[key]===0&&!source.dynamicVars?.some(v=>(v.name||v.key)?.toLowerCase()===key))draft[key]=''
    }
  }
  const blocks=effects.filter(f=>f.key.endsWith('.Block'))
  let mapped
  if(ctx.tab==='relics'&&draft.value===1){
    // A bare command name without a matching dynamic var produces a synthetic
    // amount of one in the summary. Keep the action but require a real value.
    const k={draw:'cards',heal:'heal',energy:'energy',gold:'gold',maxhp:'maxHp'}[draft.effect]
    if(k&&draft[k]===0||draft.effect==='power'&&!draft.powers?.some(p=>p.name===draft.powerName&&p.amount===1))draft.value=''
  }
  if(ctx.tab==='relics'&&blocks.length&&(!draft.effect||['none','block'].includes(draft.effect))){
    if(blocks.length===1&&blocks[0].key==='AfterPlayerTurnStart.Block'&&blocks[0].value!=null&&
        draft.timing==='turn-start'&&simpleTrigger(draft)){
      mapped=blocks[0]
      draft.effect='block';draft.value=mapped.value
    }else{draft.effect='';draft.value=''}
  }
  for(const f of effects)if(f!==mapped)notes.push((f.label||f.key)+'：'+(f.value??'未识别'))
  if(notes.length)draft.copyNotes='原文件另有以下字段，仅供核对，不写入新预设：'+notes.join('；')+'。'
  return draft
}
