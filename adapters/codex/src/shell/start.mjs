import {ProjectHistory} from './project-history.mjs'
import {useState,useEffect} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {ProtoHeader,PI} from './prototype.mjs'
import {time,hint,warn} from './project-ui.mjs'
export function StartScreen(ctx) {
  const {t,source,api,busy}=ctx
  const [recover,setRecover]=useState(null)
  const [issue,setIssue]=useState(null), [recent,setRecent]=useState([])
  const ready=source?.configured && source?.exists && source?.hasProject
  const [editing,setEditing]=useState(false), [path,setPath]=useState('')
  const [mounting,setMounting]=useState(false), [mountError,setMountError]=useState('')
  const locked=busy||mounting
  const projectLocked=locked||!ready||editing
  const mount=async browse=>{
    if(locked)return
    setMounting(true)
    setMountError('')
    try{
      const value=(browse?await ctx.pickDirectory('source'):path)?.trim()
      if(!value)return
      setPath(value)
      const result=await api('source-configure',{path:value})
      ctx.setSource(result.state)
      setIssue(previous=>previous?.scope==='mount'?null:previous)
      setEditing(false)
      setPath('')
      await ctx.loadState()
    }catch(e){setMountError(e.message)}
    finally{setMounting(false)}
  }
  useEffect(()=>{
    let active=true
    api('startup-issue').then(r=>{if(active)setIssue(r.issue)}).catch(e=>ctx.setError(e.message))
    api('recent-list').then(r=>{if(active)setRecent(r.recent)}).catch(e=>ctx.setError(e.message))
    return ()=>{active=false}
  },[ctx.newProjectOpen])
  const choice=(name,label,info,fn)=>h('button',{type:'button',className:'pick','aria-label':label,disabled:projectLocked,onClick:()=>fn()},
    h('div',{className:'ico'},h(PI,{name})),h('h3',null,label),h('span',null,info))
  return h('section',{className:'ms2-root prototype-shell'},
    h('style',null,ctx.STYLES),h(ProtoHeader,ctx),
    h('div',{className:'cs-start ms2-scroll','data-proto':'start'},
      h('div',{className:'start'},
        h('h2',null,t('shell.start')),h('p',null,'打开已有的 mod 工程继续维护，或新建一个。'),
        issue&&h('div',{className:'cs-startup',role:'status'},issue.message+' '+issue.root),warn(ctx.error),
        ready&&!editing?
          h('div',{className:'src cs-source-bar'},
            h('i',{className:'ready'}),h('span',{title:source.root},'游戏源码区 · '+source.root),
            h('button',{type:'button',className:'pt-link',disabled:locked,onClick:()=>{setPath(source.root);setEditing(true)}},'更改')):
          h('form',{className:'src cs-source-bar','aria-label':'挂载游戏源码',onSubmit:e=>{e.preventDefault();mount(false)}},
            h('button',{type:'button',className:'btn',disabled:locked,onClick:()=>mount(true)},h(PI,{name:'folder'}),t('source.choose')),
            h('input',{className:'in','aria-label':'源码目录路径',value:path,placeholder:'输入源码目录路径',disabled:locked,onChange:e=>setPath(e.target.value)}),
            h('button',{type:'submit',className:'btn ac',disabled:locked||!path.trim()},t('source.save')),
            ready&&h('button',{type:'button',className:'pt-link',disabled:locked,onClick:()=>{setEditing(false);setMountError('');setPath('')}},'取消'),
            warn(mountError)),
        h('div',{className:'two'},
          choice('folder',t('shell.open'),'选择包含 project.godot 或 .csproj 的文件夹',ctx.choose),
          choice('plus',t('shell.new'),'创建 Godot 工程、清单、入口文件和目录，不会覆盖已有文件夹',()=>ctx.setNewProjectOpen(true))),
        h('div',{className:'recent'},h('h4',null,t('shell.recent')),h('div',{className:'list'},
          recent.length?recent.map(item=>h('div',{className:'row',key:item.root},
            h(PI,{name:'folder'}),h('button',{className:'cs-recent',disabled:projectLocked||!item.available,title:time(item.openedAt),onClick:()=>ctx.setProject(item.root)},
              item.name,h('code',null,item.root),!item.available&&h('small',null,'路径不可用')),
            !item.available&&h('button',{type:'button',className:'pt-link',disabled:projectLocked,onClick:()=>setRecover(item)},'恢复访问'),
            h('button',{className:'pt-link',disabled:busy,onClick:async()=>{try{setRecent((await api('recent-forget',{root:item.root})).recent)}catch(e){ctx.setError(e.message)}}},'移除'))):
            h('div',{className:'row'},hint('打开工程后，会在这里保留最近的五个工程。')))))),
    recover&&h(ProjectHistory,{ctx,initial:recover,close:()=>setRecover(null)}),
    ctx.newProjectOpen&&h(ctx.NewProjectModal,{t,pickDirectory:ctx.pickDirectory,openCreated:ctx.setProject,beforeCreate:ctx.beforeChange,onCreated:ctx.handleProjectCreated,onClose:()=>ctx.setNewProjectOpen(false)}))
}
