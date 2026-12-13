import {unknownCost,cardIssue,libraryRows,upsert,importPreset,termRows,effectRows} from './content-model.mjs'
import {poolOf,simpleTrigger} from './content-catalog.mjs'
import {capabilities} from './content-fields.mjs'
import {valid} from './content-ui.mjs'
import {libraryNameIssue,keepEventEffects} from './copy-guard.mjs'

const kinds=['cards','relics','powers','potions','events','enchantments']
const others=(tab,drafts,project)=>[drafts.character,...(drafts.characters||[]),...(project.characters||[]),
  ...kinds.filter(k=>k!==tab).flatMap(k=>[...(drafts[k]||[]),...(project[k]||[])])].filter(Boolean)

export const upgradeValue=(before,after)=>Number(after)-Number(before||0)
export function eventFormDraft(draft,t){
  const value=structuredClone(draft)
  if(!value.stages?.length)value.stages=t.newSimple('events').stages
  for(const stage of value.stages){
    stage.uid??=t.uid()
    stage.options??=[]
    for(const [idx,option] of stage.options.entries()){
      option.uid??=t.uid()
      option.id??='OPTION_'+(idx+1)
    }
  }
  return value
}
export function beginForm(ctx,row,mode='new'){
  const {tab,contentTools:t,drafts,state:{project}}=ctx
  const fresh=()=>tab==='cards'?t.newCard():tab==='powers'?t.newPower():tab==='relics'?t.newRelic():t.newSimple(tab)
  const original=row?.item||row
  let value=structuredClone(original||fresh())
  const recognized=[]
  if(mode==='import'){
    // Only a genuinely new preset starts with example effects, rarity and
    // template text. A source import carries identified values, even false/0.
    value=importPreset(tab,value,tab==='cards'?fresh():{},termRows('variables',drafts,project))
    delete value.copyNotes
    if(tab==='potions')value.pool=poolOf(ctx,original)
    if(tab==='relics'){
      value.timings=value.timings??(value.timing?[value.timing]:[])
      if(!simpleTrigger(original))value.timing=''
      if(!original.rarity)value.rarity=''
      if(!original.effect||original.effect==='none')value.effect=''
      if(!value.effect||original.value==null)value.value=''
    }
    for(const [k,label] of Object.entries({title:'名称',type:'类型',rarity:'稀有度',description:'描述',powerType:'状态类型',timings:'触发时机',timing:'时机',stages:'事件页',usage:'使用时机',target:'目标',showAmount:'显示数值',extraText:'附加文字',pool:'池',icon:'图标'})){
      if(original[k]!=null&&original[k]!==''&&(!Array.isArray(original[k])||original[k].length))recognized.push(label)
    }
    if(tab==='cards')recognized.push(...effectRows(value).map(r=>r.label))
  }
  if(mode!=='edit'){
    const existing=[...libraryRows(tab,drafts,project).map(x=>x.item),...others(tab,drafts,project)]
    const pending=ctx.edits?.list().map(r=>r.value)||[]
    value.uid=t.uid()
    value.className=t.uniqueClassName(value.className+(mode==='import'?'Draft':''),[...existing,...pending,...(original?[original]:[])])
    for(const key of ['pools','excludedPools','customTags','generatorBase','file','files','sourceFile','sourcePath','path','localizationKey','namespace','sourceHash','sourceDigest','usesGlobalAlias','localizedDescription','hash','generatedFile','relativePath','isGenerated','designId','docId','line','sourceId','ownership'])delete value[key]
    if(tab!=='cards'&&['copy','import'].includes(mode)){
      // Scanner paths may only be a guess. Once the scan flags are removed,
      // a missing path would otherwise look like an explicit preset image.
      if(original.imageExists===false){
        const assetKey=s=>String(s??'').replaceAll('\\','/').replace(/^res:\/\//i,'').replace(/^\/+/,'')
        if(assetKey(value.icon)===assetKey(original.image))value.icon=''
        delete value.image
      }
      for(const key of ['attributes','localizations','source','sourceCode','code','base','category','kind','imageResPath','imageExists'])delete value[key]
      if(tab==='events')for(const stage of value.stages||[]){
        stage.uid=t.uid()
        for(const option of stage.options||[])option.uid=t.uid()
      }
    }
    if(['copy','import'].includes(mode)){
      delete value.starterFor;delete value.starterCount;delete value.starter
      if(value.appearance==='starter')delete value.appearance
    }
  }
  if(tab==='cards')value=t.normalizeCard(value)
  if(tab==='events'&&mode==='import'&&(!value.stages?.length||value.stages[0].terminal)){
    // Do not infer a playable route from an isolated terminal page.
    const initial={uid:t.uid(),id:'INITIAL',title:'初始页',description:value.description||'',options:[]}
    value.stages=[initial,...(value.stages?.length?value.stages:[{uid:t.uid(),id:'END',title:'结束页',terminal:true,options:[]}])]
  }else if(tab==='events'&&!value.stages?.length)value={...value,stages:fresh().stages}
  if(tab==='events')value=eventFormDraft(value,t)
  return {value,baseline:mode==='edit'?JSON.stringify(original):null,recognized,manual:capabilities(tab,value,project).manual,
    ...(mode==='import'&&original.copyNotes?{copyNotes:original.copyNotes}:{})}
}
export function described(ctx,value){
  const t=ctx.contentTools
  const generate={cards:t.generateCardDescription,relics:t.generateRelicDescription,potions:t.generatePotionDescription}[ctx.tab]
  if(!generate||value.descriptionManual)return value
  return {...value,description:generate(value)||(ctx.tab==='potions'?value.description:'')}
}
export function preparePreset(ctx,value,{valuesOnly=false}={}){
  const {tab,drafts,state:{project},contentTools:t}=ctx
  let issue=''
  if(!value.uid||!valid(value.className))issue='请输入有效的类名。'
  else if(!value.title?.trim())issue='请输入名称。'
  else issue=libraryNameIssue(tab,value,drafts,project,others(tab,drafts,project))||capabilities(tab,value,project).issue
  if(!issue&&tab==='cards'){
    issue=unknownCost(value)?'费用未识别，请填写费用或选择 X 费。':cardIssue(value)
    if(!issue&&(value.cost<0||Number(value.cost)+Number(value.costUpgrade||0)<0||['damage','draw','energy','block'].some(k=>value[k]<0)))issue='费用和基础效果不能为负数。'
    const index=t.keywordLibraryIndex?.(project,drafts.keywords)
    const missing=[...(value.keywords||[]),...(value.upgradeKeywordsAdded||[]),...(value.upgradeKeywordsRemoved||[])].find(k=>index&&!index.has(k)&&!t.KEYWORD_LABELS?.[k])
    if(!issue&&missing)issue='找不到关键词 '+missing
  }
  const tip=value.hoverTips?.find(k=>k.startsWith('custom:')&&!drafts.tips?.some(x=>'custom:'+x.key===k))
  if(!issue&&tip)issue='找不到悬浮提示 '+tip
  if(issue)return {preset:null,issue}
  const preset=valuesOnly&&tab==='cards'?value:described(ctx,value)
  return tab==='events'?keepEventEffects(preset,t.normalizeEventDraft(preset)):{preset,issue:''}
}

export function baselineChanged(items,value,baseline){
  const saved=items?.find(x=>x.uid===value.uid)
  return baseline!==(saved?JSON.stringify(saved):null)
}
export async function commitPreset(ctx,value,baseline=JSON.stringify(ctx.drafts[ctx.tab]?.find(x=>x.uid===value.uid))??null,onSaved){
  const {tab}=ctx
  const current=()=>ctx.isCurrentProject?.()!==false
  if(!current())return false
  const {preset,issue}=preparePreset(ctx,value)
  if(issue){ctx.setError?.(issue);return false}
  let applied=false,old
  try{
    ctx.updateDrafts(prev=>{
      const list=prev[tab]||[]
      old=list.find(x=>x.uid===preset.uid)
      if(!current()||baselineChanged(list,value,baseline)||libraryNameIssue(tab,preset,prev,ctx.state.project,others(tab,prev,ctx.state.project)))return prev
      applied=true
      return {...prev,[tab]:upsert(list,preset)}
    })
    if(!applied)return false
    if(await ctx.flushDrafts()===false)throw Error('预设保存失败')
    if(!current())return false
    onSaved?.(JSON.stringify(preset))
    return true
  }catch(e){
    if(current()&&applied)ctx.updateDrafts(prev=>{
      const list=prev[tab]||[]
      if(!list.includes(preset))return prev
      return {...prev,[tab]:old?upsert(list,old):list.filter(x=>x!==preset)}
    })
    if(current())ctx.setError?.(e.message)
    return false
  }
}
