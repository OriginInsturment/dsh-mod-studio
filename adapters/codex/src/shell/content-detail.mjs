import {PI} from './prototype.mjs'
import {Fragment,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {protectedMembers} from './content-pools.mjs'
import {sourceRange} from './design-model.mjs'
import {titles,powerSources,cardEvidence,appearances} from './content-model.mjs'
import {upgradeSwitch,btn,hint,box,bar} from './content-ui.mjs'
import {pools,poolOf,kindOf,triggerText,simpleTrigger,source,meta,itemLanguages,designSource,importSource} from './content-catalog.mjs'
export function Badge({ctx,item,variant='bigic'}){
  const path=item.uid?item.icon||item.image:item.image||item.icon
  const [failed,fail]=useState(null)
  const usable=path&&failed!==path&&(item.imageExists!==false||item.icon&&item.icon!==item.image&&item.uid)
  const [name,color]={powers:['bolt','#45b7d1'],relics:['gem','#f2b84b'],potions:['flask','#e0749f'],events:['cal','#7fc98b'],enchantments:['spark','#b78ce8']}[ctx.tab]
  return h('span',{className:variant,style:{'--c':color}},usable?h('img',{src:ctx.contentTools.assetUrl(path),alt:'',onError:()=>fail(path)}):h(PI,{name}))
}
function sourceInfo(row,showClass){
  const file=row.code?.file||'',name=row.item.className
  const split=Math.max(file.lastIndexOf('/'),file.lastIndexOf('\\'))
  const filename=file.slice(split+1)
  const directory=split<0?'':file.slice(0,split+1)
  return h('div',{className:'ct-sourceInfo'},
    h('span',null,source(row)),
    file&&h('div',{role:'group',title:file,'aria-label':file},
      h('span',{className:'ct-fileName','aria-hidden':true},filename),
      directory&&h('span',{className:'ct-fileDir','aria-hidden':true},directory)),
    showClass&&name&&name!==filename.replace(/\.cs$/i,'')&&h('span',{className:'ct-sourceClass',title:name},'类名：'+name))
}
export function ContentDetail({ctx,row,edit,keywordIndex,upgraded,toggle,detailRef,goBack}){
  const {item,code,draft,conflict}=row
  const {tab,drafts,state:{project},contentTools:tools,t}=ctx
  const [remove,confirm]=useState(false)
  const pool=row.poolNames?row.poolNames[0]:poolOf(ctx,item)
  const excluded=row.excludedLabels?.length?'从 '+row.excludedLabels.join('、')+' 排除':''
  const membership=[row.poolLabels?.join('、')||pool,excluded].filter(Boolean).join('；')
  const heroes=[drafts.character,...(drafts.characters||[]),...(project.characters||[])].filter(Boolean)
  const startKey=tab==='cards'?'startingCardCounts':tab==='relics'?'startingRelicCounts':null
  const starterOwner=!draft&&startKey&&heroes.find(x=>x[startKey]?.some(r=>r.name===item.className))
  const owner=starterOwner||(draft?.starter&&draft.starterFor&&heroes.find(x=>x.className===draft.starterFor))||heroes.find(x=>pool&&x[pools[tab]]===pool)
  const users=tab==='powers'?powerSources(item,drafts,project):[]
  const refs=[...(item.keywords||[]).map(x=>keywordIndex.get(x)?.label||x),...(item.powers||[]).map(x=>x.name),...(item.hoverTips||[]).map(x=>drafts.tips?.find(v=>'custom:'+v.key===x)?.label||x)]
  const starter=starterOwner?.[startKey]?.find(x=>x.name===item.className)
  const recorded=tab==='cards'&&Object.hasOwn(appearances,item.appearance)&&appearances[item.appearance]
  const appearance=item.starter||starter?(tab==='cards'?'起始牌 ×'+(starter?.count||item.starterCount||1):'初始遗物'):
    tab==='cards'&&kindOf(ctx,item)==='derived'?'只由其他效果生成':item.shop===false?'不进商店':'按池规则出现'
  const languages=itemLanguages(tab,row,project,ctx.languages)
  const linked=designSource(tab,row,ctx.designWorkspace)
  const document=linked&&ctx.designWorkspace.docs.find(x=>x.id===linked.docId)
  const excerpt=linked?.excerpt?.trim()
  const original=document&&sourceRange(document,linked)
  const pair=(key,value)=>h('div',{className:'kv2'},h('span',null,key),h('span',null,value))
  const group=(title,...children)=>h('div',{className:'dsec'},h('h5',null,title),...children)
  const locked=draft&&protectedMembers(ctx).has(draft.uid)
  const preview=()=>ctx.openPreview({file:row.file})
  return h('aside',{className:'dp ct-evidence',tabIndex:-1,ref:detailRef,'aria-label':'条目详情'},
    btn('↑ 返回列表',goBack,'tiny ct-listBack'),
    h(Fragment,null,
      tab==='cards'?h('div',{className:'ct-cardPreview'},h(tools.GameCard,{t,card:item,size:'large',upgraded,keywordIndex,showStatus:false}),
        hint(cardEvidence(item,project)),upgradeSwitch(upgraded,toggle)):h(Badge,{ctx,item}),
      tab!=='cards'&&h(Fragment,null,h('div',{className:'dname'},item.title||item.className),
        h('div',{className:'dsub'},meta(ctx,item)),
        h('div',{className:'dtx'},item.descriptionPlain||item.description||item.smartDescription||'暂无说明'))),

    group('来源',sourceInfo(row,tab==='cards'||(item.title&&item.title!==item.className)),
      conflict&&h('div',{className:'ct-warning'},'文件有冲突，写入时将跳过。',btn('查看冲突',preview,'tiny'))),
    pools[tab]&&group('归属与出现',pair('角色',owner?.title||owner?.className||'未识别'),
      pair((tab==='cards'?'卡':titles[tab])+'池',membership||'未识别'),(recorded||pool||starter||item.starter)&&pair(recorded?'出现方式（记录）':'出现方式',recorded||appearance),
      recorded&&pair('起始设置',starter||item.starter?appearance:'非起始牌')),
    tab==='cards'&&code?.customTags?.length>0&&group('代码标签',...code.customTags.map(tag=>h('code',{key:tag,title:tag},tag.split('.').at(-1)))),
    tab==='relics'&&group('触发时机',hint(triggerText(item)),
      item.hooks?.length>0&&h('code',null,item.hooks.join(' · ')),
      code&&!draft&&!simpleTrigger(item)&&hint('此遗物的触发逻辑需要手写。导入后请重新选择可生成的时机，原代码保留。'),
      item.flavor&&h('i',null,item.flavor)),
    tab==='powers'&&group('叠加与施加来源',hint(meta(ctx,item)),hint('被谁施加 · '+(users.length||'扫描范围内未发现')),
      ...users.map(({tab,id,item})=>btn(titles[tab]+' · '+(item.title||item.className),()=>ctx.navigate(tab,{id}),'tiny',{key:tab+id}))),
    tab==='potions'&&group('使用时机与目标',hint(meta(ctx,item))),
    tab==='events'&&(item.stages||[]).map(s=>h('section',{className:'dsec',key:s.id},h('b',null,s.title),hint(s.description),...(s.options||[]).map((o,i)=>{
      const target=item.stages.find(d=>d.id===o.target)
      return h('div',{key:o.uid||i},hint(o.title+' → '+(target?.terminal||o.target==='END'?'结束':target?.title||'失效 · '+o.target)),o.description&&hint(o.description))
    }))),
    tab==='enchantments'&&group('卡面附文',hint(item.extraText||'未填写'),hint('附着限制和首次触发逻辑需要手写。')),
    refs.length>0&&group('词条与机制',...refs.map((label,i)=>h('div',{className:'lk3',key:i},h(PI,{name:'tag'}),label))),
    languages.length>0&&group('语言',h('div',{className:'ct-languages'},languages.map(x=>h('span',{key:x.code},x.code+' · '+(x.total==null?'未识别':x.covered+'/'+x.total))))),
    linked&&group('设计来源',hint(document.title||linked.name),original?h('blockquote',null,excerpt):hint('未定位到当前原文'),
      btn('查看设计文档',()=>ctx.navigate('design',{id:linked.docId,...(original?{section:linked.id}:{})}),'tiny')),
    h('div',{className:'acts4'},
      draft?btn('编辑预设',()=>edit(draft),'accent ct-edit'):btn('导入为预设',()=>edit(importSource(ctx,code),'import'),'accent'),
      draft&&btn('复制',()=>edit(draft,'copy')),
      code?.file&&btn(ctx.editor?.label||'打开文件',()=>ctx.openFile(code.file)),
      btn('交给 AI',()=>ctx.openAI(['请结合当前工程检查并完善',item.title,item.className,code?.file,original&&excerpt].filter(Boolean).join('\n'))),
      btn('预览并写入',preview),draft&&btn('删除预设',()=>confirm(true),'danger',{disabled:locked,title:locked?'请先保存或取消未完成的草稿。':''})),
    remove&&!locked&&box('确认移除此预设？',hint('写入前请检查预览中的文件变更。'),bar(btn('取消',()=>confirm(false)),btn('确认移除',()=>ctx.updateDrafts(prev=>({...prev,[tab]:prev[tab].filter(x=>x.uid!==draft.uid)})),'danger'))))
}
