import {useEffect,useRef,useState} from 'react'
import {h} from './design-ui.mjs'
import {desktopModels,effortLabels,modelLabel,normalizeCliSettings,normalizeDesktopSettings} from './recognition-options.mjs'

const identityFor=(ctx,cli)=>JSON.stringify([ctx.state.root,ctx.state.project?.modId,cli])

// Settings are persisted per project/Mod in the plugin's private local store,
// rather than localStorage shared by unrelated projects or chat views.
export function useDesktopSettings(ctx,cli=false){
  const root=ctx.state.root,modId=ctx.state.project?.modId,identity=identityFor(ctx,cli)
  const normalize=cli?normalizeCliSettings:normalizeDesktopSettings
  const scope={projectRoot:root,modId,...(cli?{cli:true}:{})}
  const [state,set]=useState(()=>({identity,settings:normalize(),loading:!!ctx.desktopAI,saving:false,error:''}))
  const generation=useRef(0),saveSequence=useRef(0),saveQueue=useRef(Promise.resolve())
  useEffect(()=>{
    const generationId=++generation.current
    let live=true
    if(!ctx.desktopAI){
      set({identity,settings:normalize(),loading:false,saving:false,error:''})
      return()=>{live=false}
    }
    set({identity,settings:normalize(),loading:true,saving:false,error:''})
    Promise.resolve().then(()=>ctx.api('desktop-ai-settings-read',scope)).then(result=>{
      if(!live||generation.current!==generationId)return
      if(!result?.settings||result.ok===false)throw Error('无法读取模型设置。')
      set({identity,settings:normalize(result.settings),loading:false,saving:false,error:''})
    }).catch(error=>{
      if(live&&generation.current===generationId)
        set({identity,settings:normalize(),loading:false,saving:false,error:'无法读取偏好，请核对本次选择。'})
    })
    return()=>{live=false}
  },[identity,ctx.desktopAI])

  function update(value){
    const settings=normalize(value)
    if(!ctx.desktopAI)return Promise.resolve(settings)
    const sequence=++saveSequence.current,generationId=generation.current
    set(current=>current.identity===identity?{...current,settings:{...settings},saving:true,error:''}:current)
    const save=saveQueue.current.catch(()=>{}).then(()=>ctx.api('desktop-ai-settings-save',{...scope,settings}))
    saveQueue.current=save
    return save.then(result=>{
      if(result?.ok===false)throw Error(result.error?.message||'无法保存模型设置。')
      const saved=normalize(result?.settings)
      if(!result?.settings||saved.model!==settings.model||saved.effort!==settings.effort)throw Error('偏好保存回执不匹配。')
      if(generation.current===generationId&&saveSequence.current===sequence)
        set({identity,settings:saved,loading:false,saving:false,error:''})
      return saved
    }).catch(error=>{
      if(generation.current===generationId&&saveSequence.current===sequence)
        set(current=>current.identity===identity?{...current,saving:false,error:'未能记住偏好，本次选择仍有效。'}:current)
      return settings
    })
  }
  const current=state.identity===identity
  return {settings:current?state.settings:normalize(),loading:!!ctx.desktopAI&&(!current||state.loading),
    saving:current&&state.saving,error:current?state.error:'',update}
}

export function DesktopSettings({settings,onChange,disabled=false,label='AI 设置'}){
  const models=desktopModels(),model=models.find(x=>x.id===settings.model)||models[0]
  const select=(title,value,options,change)=>h('label',{className:'ds-setting'},h('span',null,title),
    h('select',{className:'ms2-select','aria-label':title,value,disabled,onChange:e=>change(e.target.value)},
      ...options.map(([id,name])=>h('option',{key:id,value:id},name))))
  return h('fieldset',{className:'ds-settings','aria-label':label,disabled},
    h('legend',null,label),
    select('模型',settings.model,models.map(x=>[x.id,x.label]),id=>{
      const next=models.find(x=>x.id===id)
      onChange({...settings,model:id,effort:next.efforts.includes(settings.effort)?settings.effort:next.efforts[0]})
    }),
    select('推理强度',settings.effort,model.efforts.map(e=>[e,effortLabels[e]]),effort=>onChange({...settings,effort})))
}
export function settingsTitle(settings){return modelLabel(settings.model)+' · '+effortLabels[settings.effort]}
