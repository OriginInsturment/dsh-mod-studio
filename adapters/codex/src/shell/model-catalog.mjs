import {useEffect,useState} from 'react'
import {recognitionModels,desktopModels,modelLabel,cliModelLabel,normalizeCliSettings,effortLabels} from './recognition-options.mjs'

// Only the execution host can say which supported models a CLI login sees.
// A refresh never changes a saved choice or sends any material.
export function availableModels(rows,needsReceipt=false){
  if(!Array.isArray(rows))return []
  return recognitionModels.flatMap(m=>{
    const entry=rows.find(row=>row?.id===m.id)
    if(!Array.isArray(entry?.efforts))return []
    const efforts=m.efforts.filter(k=>entry.efforts.includes(k))
    return efforts.length&&(!needsReceipt||efforts.includes('low'))?[{...m,efforts}]:[]
  })
}
// CLI recognition uses the models and efforts offered by the local CLI.
const cliEfforts=Object.keys(effortLabels).filter(k=>k!=='persistent')
export function cliRecognitionCatalog(rows,previous){
  const models=[]
  for(const entry of Array.isArray(rows)?rows:[]){
    const id=entry?.id
    if(id==='dsh-native'||typeof id!=='string'||!id.trim()||models.some(m=>m.id===id)||!Array.isArray(entry.efforts))continue
    const efforts=cliEfforts.filter(k=>entry.efforts.includes(k))
    try{normalizeCliSettings({model:id,effort:efforts[0]})}catch{continue}
    models.push({id,label:typeof entry.label==='string'&&entry.label.trim()||cliModelLabel(id),efforts})
  }
  if(models.length)return {models,cli:true}
  return {models:previous?.length?previous:desktopModels(),cli:true,notice:'暂时无法核对 CLI 模型列表，可手动选择或刷新。'}
}
export function useStudioModels(ctx,needsReceipt=false,{cliRecognition=false,native=false}={}){
  const desktop=!!ctx.desktopAI
  const cli=cliRecognition&&(ctx.dshRecognition===true||desktop&&ctx.cliRecognition===true)
  const enabled=!native&&(cli||!!ctx.implementationEnabled)
  const [version,advance]=useState(0)
  const [data,set]=useState(()=>enabled?{loading:true,models:[]}:{models:recognitionModels})
  useEffect(()=>{
    if(!enabled||desktop&&!cli)return
    let live=true
    async function read(){
      try{
        const {models}=await ctx.api('recognition-models',{})
        if(!live)return
        if(cli)return set(previous=>cliRecognitionCatalog(models,previous.models))
        const available=availableModels(models,needsReceipt)
        set({models:available,warning:available.length?'':'当前 Codex CLI 没有可用的兼容模型，请检查登录。'})
      }catch{
        if(live)set(previous=>cli?cliRecognitionCatalog(null,previous.models):{models:[],warning:'无法读取 Codex CLI 的模型，请核对登录并刷新。'})
      }
    }
    read()
    return ()=>{live=false}
  },[enabled,desktop,cli,version,needsReceipt])
  function refresh(){set(previous=>cli?{...previous,loading:true}:{models:[],loading:true});advance(n=>n+1)}
  if(cli)return {...data,desktop:true,cli:true,refresh}
  return desktop?{models:desktopModels(),desktop:true}:{...data,refresh:enabled?refresh:undefined}
}
export function catalogIssue(catalog,settings){
  if(!catalog)return ''
  if(catalog.loading)return '正在核对本机模型…'
  if(catalog.warning)return catalog.warning
  if(catalog.cli&&catalog.notice)return ''
  const item=catalog.models.find(m=>m.id===settings.model)
  if(!item)return (catalog.cli?cliModelLabel:modelLabel)(settings.model)+' 当前不可用，请切换模型。'
  if(!item.efforts.includes(settings.effort))return '请重新选择推理强度。'
  return ''
}
export function modelChoices(catalog,settings){
  const choices=catalog?.models||recognitionModels
  const current=choices.find(m=>m.id===settings.model)
  const models=[...choices]
  const manual=!!(catalog?.cli&&catalog.notice)
  if(!current)models.unshift({id:settings.model,label:(catalog?.cli?cliModelLabel:modelLabel)(settings.model)+(catalog?.loading||manual?'':'（不可用）'),disabled:!manual})
  const levels=current?.efforts||(manual?cliEfforts:[])
  const efforts=levels.map(id=>({id,label:effortLabels[id]}))
  if(!levels.includes(settings.effort))efforts.unshift({id:settings.effort,label:effortLabels[settings.effort],disabled:!manual})
  return {models,efforts}
}
