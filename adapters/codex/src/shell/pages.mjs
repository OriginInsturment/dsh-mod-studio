import {VanillaPage} from './vanilla-page.mjs'
import {ResourcePage} from './resource-page.mjs'
import {MechanismPage} from './mechanism-page.mjs'
import {StudioIcon} from './studio-icons.mjs'
import {CollaborationPage} from './collaboration-page.mjs'
import {ContentPage} from './content.mjs'
import {DesignPage} from './design.mjs'
import {designCounts,shellDocs} from './design-model.mjs'
import {ReleasePage} from './release.mjs'
import {VerifyPage} from './verify.mjs'
import {Preview} from './workflows.mjs'
export {Transfer} from './workflows.mjs'

const designCountCache=new Map()
export function useDesignCounts(api,state,tab){
  const root=state?.root
  const [data,set]=useState(null)
  useEffect(()=>{
    let live=true
    if(!root)return
    // Show the last known counts immediately; refresh in the background.
    if(designCountCache.has(root))set({root,value:designCountCache.get(root)})
    api('project-record-read',{projectRoot:root,kind:'design',name:'workspace'}).then(
      r=>{designCountCache.set(root,r.value);if(live)set({root,value:r.value})},
      ()=>{if(live&&!designCountCache.has(root))set(null)})
    return ()=>{live=false}
  },[root])
  const workspace=data?.root===root?data?.value:null
  try{return {...designCounts(state,workspace),docs:shellDocs(workspace)}}catch{return {...designCounts(state,null),docs:[]}}
}
import { useState, useEffect } from 'react'
import { studioElement as h } from '../client-bridge.mjs'
import {overviewCounts} from './model.mjs'

export const shellLabels = {
  'tab.media':'素材资源','tab.mechanisms':'机制管理','tab.collaboration':'AI 协作',
  'tab.analysis':'AI 分析','tab.git':'Git 仓库','tab.release':'发布','tab.ancients':'先古','tab.monsters':'怪物','tab.orbs':'充能球','tab.relics':'遗物','tab.preview':'预览并写入',
  'console.action.pending-summary':'检查待写入文件','console.action.compile-record':'读取编译记录',
  'console.action.startup-issue':'检查上次工程','console.action.recent-list':'读取最近工程','console.action.recent-forget':'移除最近记录',
  'console.action.project-record-append':'保存工程记录','console.action.cancel-compile':'取消编译',
  'tab.verify':'验证', 'tab.settings':'工程设置', 'tab.tips':'词条', 'tab.cards':'卡牌',
  'nav.mechanics':'机制', 'nav.project':'工程', 'shell.open':'打开已有工程', 'shell.new':'新建工程',
  'shell.start':'开始制作', 'shell.recent':'最近打开', 'shell.compile':'编译', 'shell.write':'预览并写入',
  'shell.conflict':'写入冲突', 'shell.unwritten':'待写入文件', 'shell.localization':'缺失的本地化条目',
}
import {ProjectPage} from './overview.mjs'
export {StartScreen} from './start.mjs'
export const shellCount = (state,drafts,key,design) => {
  const item = overviewCounts(state,drafts,design).find(x=>x.kind===key)
  return item.total??'—'
}
export function usePending(api,root,scan,sync,dirty,saveState,drafts,library,inspectionRevision) {
  const [value,set] = useState(null)
  useEffect(()=>{
    let live=true
    // Unsaved edits cannot change the last confirmed preview for this project.
    set(previous=>root&&previous?.root===root?previous:null)
    if (!root || dirty) return
    // Ask right away: the host answers from its cached inspection when nothing changed.
    api('pending-summary',{projectRoot:root}).then(
      summary=>{ if(live)set({root,...summary}) },
      error=>{ if(live)set({root,error:error.message}) })
    return ()=>{live=false}
  },[api,root,scan,sync,dirty,saveState,drafts,library,inspectionRevision])
  return value?.root===root ? value : null
}

export function renderShellPage(tab,ctx){
  if(tab==='source')return h(VanillaPage,{ctx,key:JSON.stringify([ctx.state.root,ctx.source?.root,ctx.focus?.section,ctx.focus?.refGroup])})
  if(tab==='media')return h('main',{className:'ms2-page media-host','data-proto':'media'},h(ResourcePage,{ctx,standalone:true,key:JSON.stringify([ctx.state.root,ctx.state.project.modId,ctx.focus])}))
  if(tab==='mechanisms')return h(MechanismPage,{ctx,key:JSON.stringify([ctx.state.root,ctx.state.project.modId])})
  if(tab==='collaboration')return h(CollaborationPage,{ctx,key:JSON.stringify([ctx.state.root,ctx.state.project.modId])})
  const props={...ctx,key:ctx.state?.root+tab}
  if(tab==='overview'||tab==='settings')return h(ProjectPage,props)
  if(tab==='preview')return h(Preview,props)
  if(['git','release'].includes(tab))return h(ReleasePage,props)
  if(['design','code','analysis','ancients','monsters','orbs'].includes(tab))return h(DesignPage,props)
  if(['character','cards','powers','relics','potions','events','enchantments','tips'].includes(tab))return h(ContentPage,props)
  if(tab==='verify')return h(VerifyPage,props)
  return null
}
