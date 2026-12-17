import {RecognitionContext} from './recognition-context.mjs'
import {h} from './design-ui.mjs'
import {recognitionModels} from './recognition-options.mjs'
import {catalogIssue,modelChoices} from './model-catalog.mjs'
import {useEffect,useState} from 'react'

const stroke={fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinejoin:'round',strokeLinecap:'round','aria-hidden':true}

export function CompactTitle(){
  return h('div',{className:'lh dd-compact-title'},
    h('svg',{...stroke,width:17,height:17,viewBox:'0 0 20 20'},
      h('path',{d:'M8.5 3.5c.9 5.4 1.8 6.3 7.2 7.2-5.4.9-6.3 1.8-7.2 7.2-.9-5.4-1.8-6.3-7.2-7.2 5.4-.9 6.3-1.8 7.2-7.2Z'}),
      h('path',{d:'M15.5 1.4v5.2m-2.6-2.6h5.2'})),
    h('b',null,'AI 识别'))
}

export async function readCliUsage(ctx,timeout=8000){
  let timer
  try{
    const result=await Promise.race([ctx.api('recognition-usage',{}),
      new Promise(resolve=>{timer=setTimeout(resolve,timeout)})])
    const usage=result?.usage
    if(result?.ok===true&&usage?.available===true&&typeof usage.exhausted==='boolean'&&Array.isArray(usage.windows)){
      const windows=usage.windows.filter(w=>Number.isFinite(w?.usedPercent)&&w.usedPercent>=0)
      if(windows.length)return {available:true,exhausted:usage.exhausted,windows}
    }
  }catch{/* Model availability and cache checks do not depend on this read. */}
  finally{clearTimeout(timer)}
  return {available:false,exhausted:false}
}

export function useCliUsage(ctx,enabled,interruption){
  const [version,advance]=useState(0)
  const [usage,set]=useState({loading:true})
  useEffect(()=>{
    if(!enabled){set({loading:true});return}
    let live=true
    set({loading:true})
    readCliUsage(ctx).then(result=>{if(live)set(result)})
    return ()=>{live=false}
  },[enabled,version,ctx.state.root,ctx.state.project?.modId,interruption])
  return enabled?{...usage,refresh:()=>{set({loading:true});advance(n=>n+1)}}:null
}

function resetTime(seconds){
  const time=new Date(seconds*1000)
  if(!Number.isFinite(seconds)||seconds<=0||!Number.isFinite(time.getTime()))return ''
  return time.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false,
    month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})
}
function CliUsage({usage}){
  const rows=(usage.windows||[]).map(({minutes,usedPercent,resetsAt})=>{
    const label=minutes===10080?'周':!minutes?'':minutes%60===0?minutes/60+'小时':minutes+'分'
    const remaining=Math.max(0,Math.round((100-usedPercent)*10)/10)
    const text=label+' '+(usedPercent<100&&!remaining?'<0.1':remaining)+'%'
    return {text,time:resetTime(resetsAt),usedPercent,resetsAt}
  })
  const reset=rows.filter(w=>w.usedPercent>=100&&w.time).sort((a,b)=>b.resetsAt-a.resetsAt)[0]?.time
  const summary=usage.loading?'CLI 额度查询中…':!usage.available?'CLI 额度暂不可用':
    usage.exhausted?'CLI 已达上限'+(reset?' '+reset+' 重置':''):'CLI 剩余 '+rows.map(w=>w.text).join(' · ')
  const title=usage.available?'CLI 剩余额度（上海时间）\n'+rows.map(w=>w.text+(w.time?'，'+w.time+' 重置':'')).join('\n'):summary
  return h('div',{className:'dd-cli-usage','data-exhausted':usage.exhausted},
    h('span',{role:'status',title,'aria-label':title},summary),
    h('button',{type:'button','aria-label':'刷新 CLI 额度',title:'刷新 CLI 额度',disabled:usage.loading,onClick:usage.refresh},
      h('svg',{...stroke,viewBox:'0 0 16 16',width:14,height:14},h('path',{d:'M13.5 6a5.8 5.8 0 1 0 0 4M10 6h3.5V2.5'}))))
}

export function RecognitionTransport({dsh=false,transport,onTransport,disabled,usage}){
  return h('div',{className:'dd-recognition-transport'},
    h('div',{role:'group','aria-label':'识别渠道'},
      ...(dsh?[['dsh','DSH 会话'],['cli','Codex CLI']]:[['cli','后台 CLI'],['chat','聊天识别']]).map(([key,label])=>
        h('button',{type:'button',key,'data-transport':key,'aria-pressed':transport===key,disabled,
          onClick:()=>onTransport(key)},label))),
    transport==='cli'&&usage&&h(CliUsage,{usage}))
}

const targetNames={codex:'Codex',dsh:'DSH',dual:'双端协作'}
export function RecognitionTarget({target,onTarget,disabled}){
  return h('div',{className:'dd-recognition-target',role:'group','aria-label':'识别执行方'},
    ...Object.entries(targetNames).map(([key,name])=>h('button',{type:'button',key,
      'data-recognition-target':key,'aria-pressed':key===target,disabled,onClick:()=>onTarget(key)},name)))
}

export function DispatchDocuments({host,target,docs,disabled,onDispatch}){
  const dual=target==='dual'
  const to=dual?(host==='dsh'?'codex':'dsh'):target
  const blocked=disabled||!docs.length
  return h('div',{className:'dd-compact-controls dd-dispatch-docs'},
    h('div',null,h('strong',null,dual?'Codex 与 DSH 分工':'交给 '+targetNames[to]+' 识别'),
      h('small',{className:'dd-hint'},'通过 AI Bridge 核对执行方和材料，确认后才发送。')),
    h('div',null,h('strong',null,'已选全文 · '+docs.length+' 篇'),
      docs.length?h('ol',{'aria-label':'已选设计文档'},...docs.map(d=>h('li',{key:d.id},d.title?.trim()||'未命名文档'))):
        h('small',{className:'dd-hint'},'请在目录勾选有正文的设计文档。')),
    h('div',{className:'dd-compact-actions'},h('button',{type:'button',className:'dd-compact-start',
      disabled:blocked,'aria-haspopup':'dialog',onClick:()=>{if(!blocked)onDispatch({documents:docs,to,dual})}},'查看任务分配')))
}

export function CompactControls({ctx,settings,onSettings,mode='deep',onMode,parallel='off',onParallel,docCount=0,start,cancel,busy=false,frozen=false,disabled=false,confirming=false,chat=false,catalog,pause,togglePause,progress,usage}){
  const {model,effort,instruction}=settings
  const held=pause?.paused||pause?.recoverable
  const cli=pause?.transport==='cli'
  const stepCount=pause?.progress?.completedSteps
  const label=cli&&pause.transition?(pause.transition==='resume'?'正在恢复…':'正在暂停…'):progress?.label||'识别中…'
  const {models,efforts}=modelChoices(catalog,settings)
  const issue=catalogIssue(catalog,settings)
  // An old selection can still open a local result. Planning never sends a draft.
  const checkCache=catalog?.cli&&!catalog.loading&&(!!issue||usage?.exhausted)
  const choice=({id,label,disabled})=>h('option',{key:id,value:id,disabled},label)
  const changeModel=id=>{
    const next=(catalog?.models||recognitionModels).find(item=>item.id===id)
    if(next)onSettings({...settings,model:id,effort:next.efforts.includes(effort)?effort:next.efforts[0]})
  }
  const dropdown=(label,value,choices,change)=>h('label',null,label,
    h('span',{className:'dd-compact-select'},
      h('select',{'aria-label':label,value,disabled:busy||frozen||!!catalog?.loading,onChange:e=>change(e.target.value)},...choices),
      h('svg',{...stroke,viewBox:'0 0 16 16'},h('path',{d:'m4 6 4 4 4-4'}))))
  return h('div',{className:'dd-compact-controls'},
    catalog?.native?h('small',null,'模型和推理强度跟随 DSH 默认设置'):dropdown('模型',model,models.map(choice),changeModel),
    !busy&&!confirming&&catalog?.refresh&&h('div',{className:'ct-bar'},
      issue&&h('small',{role:'status'},issue),
      !catalog.loading&&h('button',{className:'btn tiny',type:'button',disabled:frozen,onClick:catalog.refresh},'刷新模型')),
    !catalog?.native&&dropdown('推理强度',effort,efforts.map(choice),
      value=>onSettings({...settings,effort:value})),
    catalog?.desktop&&dropdown('识别模式',mode,[
      {id:'quick',label:'快速识别'},
      {id:'deep',label:'深度识别'},
      ...(mode==='team'?[{id:'team',label:'多 AI 分工'}]:[])
    ].map(choice),onMode),
    catalog?.desktop&&mode!=='team'&&h('label',{className:'dd-parallel-check'},
      h('input',{type:'checkbox',checked:parallel!=='off',disabled:busy||frozen||!onParallel,
        onChange:e=>onParallel(e.target.checked?'category':'off')}),'并行识别'),
    catalog?.desktop&&mode!=='team'&&parallel!=='off'&&dropdown('并行方式',parallel,[
      {id:'category',label:'按类别'},{id:'document',label:'按文档',disabled:docCount<2}
    ].map(choice),onParallel),
    catalog?.desktop&&parallel!=='off'&&docCount<2&&!busy&&h('small',null,'按文档并行至少选择两篇设计稿。'),
    ctx?.state?.root&&h(RecognitionContext,{ctx,settings,onSettings,disabled:busy||frozen||confirming}),
    h('label',null,h('span',null,'本次识别要求',h('span',{className:'dd-compact-optional'},'选填')),
      h('textarea',{'aria-label':'本次识别要求',value:instruction,disabled:busy||frozen,spellCheck:false,maxLength:4000,
        placeholder:busy||cli&&pause.resumable?(pause?.settings?.instructionHash?'沿用原任务的识别要求，本窗口不显示原文。':''):'例如：只识别卡牌，升级效果并入原卡。',
        onKeyDown:e=>{if(e.key==='Enter')e.stopPropagation()},
        onChange:e=>onSettings({...settings,instruction:e.target.value})})),
    (busy||!confirming)&&h('div',{className:'dd-compact-actions'+(busy&&pause?' dd-pause-actions':'')},
      busy&&h('span',{role:'status'},!held&&!progress&&h('i',{'aria-hidden':true}),label,
        cli&&held&&pause.progress?.label&&h('small',null,pause.progress.label),
        cli&&Number.isSafeInteger(stepCount)&&stepCount>0&&h('small',null,'已完成 '+stepCount+' 步')),
      busy&&pause&&h('button',{type:'button',disabled:!!pause.transition||frozen||!!(cli&&held&&(usage?.loading||usage?.exhausted)),onClick:togglePause},
        pause.recoverable?(cli?'从断点继续':'确认接续'):held?'继续识别':'暂停'),
      busy?h('button',{type:'button',onClick:()=>cancel()},chat?'停止等待':'取消'):
        h('button',{type:'button',className:'dd-compact-start',
          disabled:disabled||parallel==='document'&&docCount<2||!checkCache&&(!!issue||!efforts.some(e=>e.id===effort&&!e.disabled)),onClick:()=>start()},checkCache?'核对缓存':'开始识别')))
}
