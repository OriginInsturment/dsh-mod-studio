import {useMemo,useRef,useReducer,useLayoutEffect,useState,useEffect} from 'react'
import {SHELL_NAV_GROUPS} from './model.mjs'
export function makeNavigation(root,initial,redraw=()=>{},changeTab=()=>{},projects=new Map()){
 // In-memory UI state belongs to this open panel. Never persist unsent logs or screenshots to disk.
 if(!projects.has(root))projects.set(root,{views:new Map(),dirty:new Set()})
 const {views,dirty}=projects.get(root)
 const stack=[],saves=new Map(),listeners=new Map()
 let tab=initial,focus={},key=0
 function view(){if(!views.has(tab))views.set(tab,{});return views.get(tab)}
 const remember=()=>{
   if(typeof document==='undefined')return
   const el=document.querySelector('.ms2-body>.ms2-page')
   if(el){
     view().scroll=el.scrollTop
     const left=el.querySelector('.libg > :first-child,.kl > :first-child')
     if(left)view().listTop=left.scrollTop
   }
   const selected=el?.contains(document.activeElement)&&document.activeElement
   if(selected)view().active=selected.id||selected.getAttribute('aria-label')
 }
 const visit=(target,at)=>{
   tab=target;focus=at&&typeof at==='object'&&!at.nativeEvent?at:{};key++
   changeTab(tab);redraw()
 }
 return {root,get tab(){return tab},get key(){return key},get focus(){return focus},get view(){return view()},
   get canReturn(){return stack.length>0&&!!(focus.id||focus.file||focus.section||focus.lang||focus.pool)},
   get dirtyScopes(){return [...dirty]},
   get status(){const a=[...saves.values(),...(dirty.size?['dirty']:[])];return ['error','saving','dirty','saved'].find(s=>a.includes(s))||'idle'},
   publishSave(scope,status){
     if(status==='dirty'){if(dirty.has(scope)&&!saves.has(scope))return;dirty.add(scope);saves.delete(scope);redraw();return}
     const changed=(status==='saved'||status==='idle')&&dirty.delete(scope)
     if(!changed&&saves.get(scope)===status)return
     if(status==='idle')saves.delete(scope);else saves.set(scope,status)
     redraw()
   },
   beforeProjectChange(scope,fn){
     listeners.set(scope,fn)
     return ()=>{if(listeners.get(scope)===fn)listeners.delete(scope)}
   },
   async flush(){for(const fn of [...listeners.values()])await fn()},
   navigate(target,at){
     remember()
     if(target!==tab){
       stack.push({tab,focus});if(stack.length>50)stack.shift()
     }
     visit(target,at)
   },
   back(){remember();const prev=stack.pop();visit(prev?.tab||'overview',prev?.focus)},
   // Restore a remembered page without adding it to the back stack.
   jump(target,at){visit(target,at)},
 }
}
export function useNavigation(root,tab,changeTab){
 const [,refresh]=useReducer(x=>x+1,0)
 const projects=useRef(new Map())
 const nav=useMemo(()=>makeNavigation(root,tab,refresh,changeTab,projects.current),[root])
 useLayoutEffect(()=>{
   const v=nav.view
   const el=document.querySelector('.ms2-body>.ms2-page')
   if(!el)return
   const id=requestAnimationFrame(()=>{
     if(!el.isConnected)return
     if(v.active){
       const target=[...el.querySelectorAll('[id],[aria-label]')].find(x=>x.id===v.active||x.getAttribute('aria-label')===v.active)
       target?.focus({preventScroll:true})
     }
     if(!Object.keys(nav.focus).length){
       if(v.scroll!=null)el.scrollTop=v.scroll
       const left=el.querySelector('.libg > :first-child,.kl > :first-child')
       if(left&&v.listTop!=null)left.scrollTop=v.listTop
     }
   })
   return ()=>cancelAnimationFrame(id)
 },[nav,tab,nav.key])
 return nav
}
// Remember the page a project was left on and restore it the next time the panel
// opens or switches to that project. New projects start on the overview.
const shellTabs=new Set([...SHELL_NAV_GROUPS.flatMap(group=>group.items.map(([kind])=>kind)),'knowledge','migration-guide','preview','console','more','collaboration','mechanisms','media'])
export function useStudioTab(api,state,tab,navigation){
 const opened=useRef(false),skipRestoredSave=useRef(false),seenRoot=useRef(state?.root)
 // state.lastTab comes with the state response, so the jump happens before paint.
 useLayoutEffect(()=>{
   if(!state)return
   // Switching projects in the same panel is a new page: restore that project's
   // remembered tab instead of carrying the previous project's tab over.
   if(seenRoot.current!==state.root){seenRoot.current=state.root;opened.current=false}
   if(opened.current)return
   opened.current=true
   const target=state.lastTab
   if(state.root&&shellTabs.has(target)&&target!=='overview'&&navigation.tab!==target){
     skipRestoredSave.current=true
     navigation.jump(target)
   }
 },[state?.root])
 useEffect(()=>{
   const root=state?.root
   if(!root||!opened.current)return
   // The render that restores a page still carries the overview tab; do not
   // overwrite the remembered page with it.
   if(skipRestoredSave.current){skipRestoredSave.current=false;return}
   api('ui-state',{projectRoot:root,tab}).catch(()=>{})
 },[tab,state?.root])
}
export function useDesignFiles(api,root,scannedAt){ const [seq,retry]=useReducer(n=>n+1,0),[data,set]=useState(null)
 useEffect(()=>{
   if(!root)return
   let live=true
   api('project-file-list',{projectRoot:root}).then(result=>{if(live)set({root,files:result.files})},()=>{if(live)set({root,files:null})})
   return ()=>{live=false}
 },[root,scannedAt,seq])
 return {files:root&&data?.root===root?data.files:undefined,retry}
}
