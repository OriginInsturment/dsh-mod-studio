import {Fragment,useEffect,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {btn,hint} from './content-ui.mjs'
import {cliModelLabel,defaultOptions,effortLabels} from './recognition-options.mjs'
import {catalogIssue,modelChoices,useStudioModels} from './model-catalog.mjs'
import {DesktopSettings,useDesktopSettings} from './desktop-settings.mjs'

const nativeSettings=Object.freeze({model:'dsh-native',effort:'medium'})
const executionName={dsh:'普通 DSH 原生会话',cli:'本机 Codex CLI'}
export const executorName=plan=>executionName[plan?.executor]||'Codex 桌面聊天（实现区）'
export const implementationTitle=plan=>executorName(plan)+' · '+(plan.executor==='dsh'?
  (plan.nativeSelection?[plan.nativeSelection.provider,plan.nativeSelection.model,plan.nativeSelection.reasoningEffort].join(' · '):'跟随本端默认设置，当前无法核实具体模型和强度'):
  cliModelLabel(plan.model)+' · '+effortLabels[plan.effort])

// The local runner is selected for each new dialog. Changing model or effort
// cannot switch provider, and an unavailable provider is never substituted.
export function useImplementationSettings(ctx,{feedback=false}={}){
  const desktop=useDesktopSettings(ctx)
  const [executor,choose]=useState(feedback?'cli':'dsh')
  const [local,update]=useState(()=>({model:defaultOptions.model,effort:defaultOptions.effort}))
  const native=executor==='dsh'
  const catalog=useStudioModels(ctx,false,{cliRecognition:!ctx.desktopAI,native})
  const [check,checking]=useState(null)
  const projectRoot=ctx.state.root,modId=ctx.state.project?.modId
  useEffect(()=>{
    if(!ctx.dshRecognition)return
    let live=true
    checking(null)
    Promise.resolve().then(()=>ctx.api('entry-impl-capability',{projectRoot,modId,executor})).then(reply=>{
      if(!live)return
      if(reply.executor!==executor)throw Error('执行方不符，请重新核对。')
      checking({executor})
    }).catch(error=>{if(live)checking({executor,error:error.message||'执行方不可用。'})})
    return()=>{live=false}
  },[ctx.dshRecognition,projectRoot,modId,executor])
  if(!ctx.dshRecognition)return desktop
  return {executor,choose:feedback?undefined:choose,settings:native?nativeSettings:local,update,catalog,
    loading:check?.executor!==executor||!native&&catalog.loading,
    error:check?.executor===executor&&check.error||(native?'':catalogIssue(catalog,local))}
}

export function ImplementationSettings({preferences,disabled,label='实现模型设置'}){
  const {executor,settings,choose,catalog,update,loading,error}=preferences
  if(!executor)return h(Fragment,null,
    h(DesktopSettings,{settings,onChange:update,disabled:disabled||loading,label}),
    error&&hint(error))
  const selector=(title,value,rows,change)=>h('label',{className:'ds-setting'},h('span',null,title),
    h('select',{className:'ms2-select','aria-label':title,value,onChange:e=>change(e.target.value)},
      ...rows.map(({id,label,disabled})=>h('option',{key:id,value:id,disabled},label))))
  const {models,efforts}=modelChoices(catalog,settings)
  return h(Fragment,null,
    h('fieldset',{className:'ds-settings','aria-label':label,disabled},
      h('legend',null,label),
      choose?selector('执行方',executor,Object.entries(executionName).map(([id,label])=>({id,label})),choose):hint(executionName.cli),
      executor==='dsh'?hint('跟随普通 DSH 当前模型和推理设置。'):h(Fragment,null,
        selector('模型',settings.model,models,model=>{
          const next=catalog.models.find(m=>m.id===model)
          if(next)update({model,effort:next.efforts.includes(settings.effort)?settings.effort:next.efforts[0]})
        }),
        selector('推理强度',settings.effort,efforts,effort=>update({...settings,effort})),
        !loading&&btn('刷新模型',catalog.refresh,'tiny'))),
    executor==='cli'&&catalog.notice&&hint(catalog.notice),
    error&&hint(error),
    choose&&hint('执行失败时停止，不自动改用其他渠道。'))
}
