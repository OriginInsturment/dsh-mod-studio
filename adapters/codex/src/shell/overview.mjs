import {useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'

import {time} from './project-ui.mjs'
import {ProtoPage,PI} from './prototype.mjs'
import {Settings} from './workflows.mjs'
import {overviewCounts,pendingItems,libraryImpact} from './model.mjs'
const libName = {none:'无基础库',base:'BaseLib',ritsu:'RitsuLib'}
const colors=['#6fa8ff','#8d7bff','#45b7d1','#f2b84b','#e0749f','#7fc98b','#b78ce8','#d9a36a','#ef8a6a','#5fc4c9']
export function ProjectPage(ctx) {
  const {state,drafts,t,api,pending}=ctx
  const {project,root}=state
  const library=project.library || 'none'
  const character=(project.characters||[]).find(item=>item.className===project.characterClass)
    || (project.characters||[]).find(item=>item.background)
    || (project.characters||[])[0]
  const background=character?.background ? ctx.contentTools?.assetUrl?.(character.background) : ''
  const heroStyle=background?{
    backgroundImage:`linear-gradient(180deg,rgba(8,10,18,.28) 0%,rgba(8,10,18,.55) 55%,rgba(8,10,18,.86) 100%),url("${background}")`,
    backgroundSize:'cover',
    backgroundPosition:'center 30%',
    backgroundRepeat:'no-repeat',
  }:undefined
  const heroText=background?{color:'#fff',textShadow:'0 2px 12px rgba(0,0,0,.65)'}:undefined
  const [next,setNext]=useState(null), [record,setRecord]=useState(true)
  const [saving,setSaving]=useState(false)
  const impact=libraryImpact(state), counts=overviewCounts(state,drafts,ctx.designStats)
  const hasPresets=Boolean(ctx.designStats?.docs?.length || drafts.character || counts.some(x=>x.preset) || ['keywords','tips','variables','design'].some(k=>drafts[k]?.length))
  const empty=!hasPresets && !counts.some(x=>x.code)
  const items=pendingItems(pending)
  const status=!pending?'checking':pending.error!=null?'error':items.length?'items':'empty'
  const save=async settings=>{
    const result=await api('project-settings',{...settings,projectRoot:root})
    if(ctx.projectRoot.current===root) ctx.setState(result)
  }
  async function change(to,log) {
    setSaving(true);ctx.setBusy(true);ctx.setError(null)
    try {
      await ctx.flushDrafts()
      await save({library:to})
      setNext(null)
      if(log) {
        const entry={at:new Date().toISOString(),from:library,to,items:{id:'pending',registration:'pending',assets:'pending',saves:'pending'}}
        try {await api('project-record-append',{projectRoot:root,kind:'records',name:'migrations',entry})}
        catch(e){ctx.setError('基础库已切换，但迁移记录保存失败。'+e.message)}
      }
    } catch(e) {ctx.setError(e.message);setNext(null)}
    finally {setSaving(false);ctx.setBusy(false)}
  }
  const select=to=>{
    if(to===library)return
    if(impact.generated+impact.handwritten>0 || !empty){setRecord(true);setNext(to)}
    else change(to,false)
  }
  const dialog=next&&h(MigrationDialog,{Modal:ctx.Modal,library,next,impact,record,setRecord,saving,
    onClose:()=>{if(!saving)setNext(null)},onConfirm:()=>change(next,record),onGuide:()=>ctx.navigate('migration-guide')})
  if(ctx.tab==='settings')return h(Settings,{...ctx,dialog,onSave:save,onLibraryChange:select})
  const go=(label,onClick)=>h('button',{type:'button',className:'pt-link',onClick},label)
  return h(ProtoPage,{page:'overview',className:'cs-overview'},
    h('div',{id:empty?'new':'keep'},
    h('section',{className:'hero cs-hero'+(background?' has-character-bg':''),style:heroStyle},
      h('label',{className:'lib'},'基础库',h('select',{'aria-label':'基础库',disabled:saving||ctx.busy||ctx.compiling,value:library,onChange:e=>select(e.target.value)},
        Object.entries(libName).map(([value,name])=>h('option',{key:value,value},name)))),
      h('h2',{style:heroText},project.modName||project.modId),
      h('p',{style:heroText},libName[library]+' · '+(state.scan?.filesScanned||0)+' 个文件'+(empty?'':' · 上次写入 '+time(state.lastSync?.at)))),
    empty ? h('section',null,h('h3',null,t('shell.start')),
      h('div',{className:'list'},h('ol',{className:'steps'},
        h('li',{className:'cs-step'},'确认基础库与依赖',h('span',{className:'go'},go('工程设置',()=>ctx.navigate('settings',{section:'dependencies'})),' / ',go('原版图鉴',()=>ctx.navigate('source',{section:'overview',origin:'overview'})))),
        h('li',{className:'cs-step'},'写设计文档，或直接新建第一个内容',h('span',{className:'go'},go('写设计文档',()=>ctx.navigate('design')),' / ',go('直接创建卡牌',()=>ctx.navigate('cards',{section:'new'})))),
        h('li',{className:'cs-step'},'预览并写入，再编译',h('span',{className:'go'},go('预览并写入',()=>ctx.openPreview())))))) :
    h('section',null,h('h3',null,'内容'),
      h('div',{className:'grid cs-counts'},counts.map(({kind,code,preset,total},i)=>
        h('button',{key:kind,type:'button',className:'stat cs-tile',style:{'--c':colors[i]},onClick:()=>ctx.navigate(kind)},
          h('div',{className:'top'},h('span',{className:'ico'},h(PI,{name:['user','cards','bolt','gem','flask','cal','spark','ancient','monster','orb'][i]})),t('tab.'+kind)),
          h('strong',null,total??'—'),h('small',null,ctx.designStats?.[kind]?'设计 '+preset+' · 代码 '+(code??'—'):'代码 '+code+' · 预设 '+preset))))),
    h('section',{className:'cs-pending','data-state':status},h('h3',null,'待处理'),
      h('div',{className:'list','aria-live':'polite'},
        status==='error'?h('p',null,'检测失败：'+(pending.error||'无法读取待处理事项。')):
        status!=='items'?h('p',null,status==='empty'&&h('span',{'aria-hidden':true,className:'cs-clear'},'✓'),status==='checking'?'检测中…':'暂无待处理事项'):
        items.map(item=>{
          const language=item.key==='localization',conflict=item.key==='conflict'
          const file=conflict?pending.conflicts[0]:null
          return h('button',{type:'button',key:item.key+(item.lang||''),title:conflict?pending.conflicts.join('、'):undefined,className:'row st-pending '+item.tone,
            onClick:()=>language?ctx.navigate('settings',{section:'languages',lang:item.lang}):ctx.openPreview(file?{file}:undefined)},
            h('span',{className:'ico'},h(PI,{name:conflict?'alert':language?'trans':'edit'})),
            h('span',null,item.lang==='zhs'&&pending.noPrimary?'缺少主语言文件 · ':'',item.count+' 个'+(item.lang?' '+item.lang+' ':''),h('span',null,t('shell.'+item.key)),file?' · '+file+(item.count>1?' 等':''):''),
            h('span',{className:'go'},language?(item.lang==='zhs'?(pending.noPrimary?'检查主语言':'补全'):item.lang==='en'?'翻译':'查看语言'):conflict?'查看冲突':'预览并写入',h(PI,{name:'arrow',size:14})))
        })))),dialog)
}

// The shared Modal supplies the only frame, title bar, close button and Escape handler.
function labelMigration(node) {
  const dialog=node?.closest('[role="dialog"]')
  if(!dialog)return
  dialog.setAttribute('aria-label','基础库迁移')
  dialog.querySelector('.ms2-modalHead .ms2-iconBtn')?.setAttribute('aria-label','关闭')
}

export function MigrationDialog({Modal,library,next,impact,record,setRecord,saving,onClose,onGuide,onConfirm}) {
  return h(Modal,{title:'把基础库从 '+libName[library]+' 换成 '+libName[next]+'？',onClose},
    h('div',{'data-proto':'overview',className:'pt-migration',ref:labelMigration},
      h('p',null,'确认后将更新清单依赖和之后的生成方式。已有代码保留，手写部分需要自行迁移。'),
      h('div',{className:'mb'},h('div',{className:'nums'},h('div',null,h('b',null,impact.generated),'创作台生成的文件，下次写入时按新基础库重新生成'),h('div',null,h('b',null,impact.handwritten),'手写或已有代码文件，需要你或 AI 迁移')),
        ...[['内容 ID','对照本地化键、事件引用、控制台命令和存档中的旧 ID。'],['注册方式','逐项检查角色、卡牌、遗物、药水和事件的注册方式。'],['资源路径','检查场景节点、贴图和导出资源。'],['旧档','使用旧档副本回读并重新保存后复查。']].map(([name,body],i)=>h('div',{className:'ck',key:name},h('span',{className:'n2'},i+1),h('div',null,name,h('small',null,body)))),
        h('label',null,h('input',{type:'checkbox',checked:record,disabled:saving,onChange:e=>setRecord(e.target.checked)}),' 在发布页新建迁移记录')),
      h('div',{className:'mf'},h('button',{className:'pt-link',disabled:saving,onClick:onGuide},'知识库 · 基础库迁移'),h('span',{className:'sp'}),
        h('button',{className:'btn',disabled:saving,onClick:onClose},'取消'),h('button',{className:'btn ac',disabled:saving,onClick:onConfirm},'确认切换'))))
}
