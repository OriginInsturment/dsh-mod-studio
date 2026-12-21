import {combatSeed} from './combat-model.mjs'
import {FieldSync} from './field-sync.mjs'
import {WorkButton,contentText} from './work-button.mjs'
import {PI} from './prototype.mjs'
import {Fragment,useLayoutEffect,useRef,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {protectedMembers} from './content-pools.mjs'
import {sourceRange} from './design-model.mjs'
import {titles,powerSources,appearances} from './content-model.mjs'
import {EntryActions,entryRef} from './entry-actions.mjs'
import {readLibraryCopy} from './library-copy.mjs'
import {upgradeSwitch,btn,hint,box,bar} from './content-ui.mjs'
import {CardValues} from './card-values.mjs'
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
export function ContentDetail({ctx,row,edit,editSource,keywordIndex,upgraded,toggle,detailRef,goBack}){
  const {item,code,draft,conflict}=row
  const {tab,drafts,state:{project},contentTools:tools,t}=ctx
  const [remove,confirm]=useState(false)
  const [del,setDel]=useState(null),[busy,lock]=useState(false),[message,say]=useState(''),[references,setReferences]=useState([])
  const pendingCopy=useRef(null)
  const [copying,markCopy]=useState(false)
  // A background refresh can return a new JS object for the same source
  // while Roslyn is reading it. Only a different target cancels that click.
  useLayoutEffect(()=>{
    markCopy(false)
    return ()=>{pendingCopy.current=null}
  },[ctx.state.root,project.modId,tab,row.id,code?.file,code?.namespace,code?.className])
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
  const loading=!!ctx.edits&&!ctx.edits.loaded
  const locked=loading||draft&&protectedMembers(ctx).has(draft.uid)
  const preview=()=>ctx.openPreview({file:row.file})
  const owned=ctx.state.manifest?.files||{}
  const codeOwned=!!code?.file&&!conflict&&code.isGenerated!==false&&(Array.isArray(owned)?owned.includes(code.file):Object.hasOwn(owned,code.file))
  const removeReason=locked?'请先保存或取消未完成的草稿。':!draft&&!codeOwned?'没有可删除的预设或归属明确的生成文件。':''
  async function copy(){
    if(draft)return edit(draft,'copy')
    if(tab==='cards')return edit(importSource(ctx,code),'import')
    if(pendingCopy.current)return
    const request=pendingCopy.current={}
    markCopy(true);say('')
    try{
      const seed=await readLibraryCopy(ctx,entryRef(tab,code,code),code)
      if(pendingCopy.current===request)edit(seed,'import')
    }catch(error){if(pendingCopy.current===request)say('无法核对新建内容：'+error.message)}
    finally{if(pendingCopy.current===request){pendingCopy.current=null;markCopy(false)}}
  }
  const actions=h(EntryActions,{ctx,entry:entryRef(tab,item,code,linked),loading:loading||copying,conflict,preview,
    editSource:code?.file&&editSource?entry=>editSource(entry,code):null,
    preset:draft?()=>edit(draft):null,
    copy,
    remove:tab==='cards'?()=>{say('');setReferences([]);setDel({preset:!!draft,code:codeOwned})}:draft?()=>confirm(true):null,
    removeReason})
  async function deleteCard(){
    if(busy||!del)return
    const preset=!!del.preset&&!!draft
    const useCode=!!del.code&&codeOwned
    if(!preset&&!useCode)return
    if(typeof ctx.deleteCard!=='function'){say('创作台客户端尚未更新，请刷新页面后再删除。');return}
    lock(true)
    try{
      const result=await ctx.deleteCard(item.className,{preset,code:useCode})
      if(!result)return
      const removedFiles=result.removed?.files||[]
      const conflicts=result.report?.conflicts?.length||0
      setReferences(result.references||[])
      say('已删除'+(result.removed?.preset?'预设':'')+(result.removed?.preset&&removedFiles.length?'与':'')+(removedFiles.length?removedFiles.length+' 个代码文件':'')+(conflicts?'；'+conflicts+' 个文件有改动，未删除，请在预览中核对':'')+'。')
      setDel(null)
    }catch(error){say(error.message)}finally{lock(false)}
  }
  return h('aside',{id:'ct-detail-pane',hidden:!!ctx.folded,className:'dp ct-evidence',tabIndex:-1,ref:detailRef,'aria-label':'条目详情'},
    btn('↑ 返回列表',goBack,'tiny ct-listBack'),
    h('div',{className:'ct-assets-link'},...(tab==='cards'?combatSeed(draft,upgraded):[]).map(seed=>btn('试算'+seed.label,()=>ctx.navigate('source',{section:'combat',origin:tab,trial:{params:seed.params,name:(draft.title||draft.className)+(upgraded?' · 升级':' · 基础')+' · 仅预设数值'}}),'tiny',{key:seed.label})),btn('原版对照',()=>ctx.navigate('source',{section:'models',refGroup:({cards:'卡牌',powers:'能力',relics:'遗物',potions:'药水',events:'事件',enchantments:'附魔'})[tab]||'',origin:tab}),'tiny'),btn(tab==='cards'?'查看卡面素材':'查看相关素材',()=>ctx.navigate('media',{category:({cards:'cards',powers:'powers',potions:'potions',relics:'relics',events:'backgrounds',enchantments:'icons'})[tab]||'images',file:item.portrait||item.icon||item.backgroundImage||item.image||'',section:'content',sourceName:item.title||item.className,sourceTab:tab,sourceId:row.id}),'tiny')),
    h(Fragment,null,
      tab==='cards'?h(CardValues,{ctx,row,key:draft?.uid||item.className,actions,
        renderCard:card=>h('div',{className:'ct-cardPreview'},h(tools.GameCard,{t,card,size:'large',upgraded,keywordIndex,showStatus:false}),
          upgradeSwitch(upgraded,toggle))}):h(Badge,{ctx,item}),
      tab!=='cards'&&h('div',{className:'dname'},item.title||item.className),
      tab!=='cards'&&actions,
      tab!=='cards'&&!ctx.multiSelect&&h(WorkButton,{ctx,category:'contents',title:titles[tab]+'核对',disabled:!!locked,
        note:locked?'请先处理未完成的预设草稿。':'仅包含本条目摘要。预设优先，不含源码。',text:()=>contentText(titles[tab],item,source(row))}),
      copying&&h('span',{role:'status'},'正在核对原文件…'),
      tab!=='cards'&&h(Fragment,null,
        h('div',{className:'dsub'},meta(ctx,item)),
        h('div',{className:'dtx'},item.descriptionPlain||item.description||item.smartDescription||'暂无说明'))),

    group('来源',sourceInfo(row,tab==='cards'||(item.title&&item.title!==item.className)),
      ctx.fieldSync&&draft?.uid&&h(FieldSync,{ctx,uid:draft.uid}),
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
      btn('关联机制',()=>ctx.navigate('mechanisms',{designId:linked.id}),'tiny'),
      btn('查看设计文档',()=>ctx.navigate('design',{id:linked.docId,...(original?{section:linked.id}:{})}),'tiny'),
      ctx.ruleReview&&original&&btn('核对关联规则',()=>ctx.navigate('code',{section:'rules',ruleItem:linked.id}),'tiny'),
      ctx.ruleReview&&original&&ctx.implementationEnabled&&btn('联动预览',()=>ctx.navigate('code',{section:'rules',ruleItem:linked.id,batch:true}),'tiny')),
    message&&hint(message),
    ...references.map(entry=>hint('仍被引用：'+entry.file+':'+entry.line+' · '+entry.name)),
    del&&tab==='cards'&&h('div',{className:'ct-shade'},h('div',{role:'dialog','aria-modal':true,'aria-label':'删除卡牌',className:'cs-box ct-box'},
      h('h3',null,'删除卡牌 · '+(item.title||item.className)),
      hint('删除预设只从创作台移除这份预设；删除代码会移除创作台生成的 .cs 文件。两层可以一起删，也可以只删其中一层。'),
      h('label',{className:'dd-check'},h('input',{type:'checkbox',checked:!!del.preset,disabled:busy||!draft,onChange:e=>setDel({...del,preset:e.target.checked})}),'删除预设'+(draft?'':'（没有预设）')),
      h('label',{className:'dd-check'},h('input',{type:'checkbox',checked:!!del.code,disabled:busy||!code?.file||!codeOwned,onChange:e=>setDel({...del,code:e.target.checked})}),'删除代码'+(code?.file?' · '+code.file:'（没有代码）')),
      code?.file&&!codeOwned&&hint('这份代码不是创作台生成的，创作台不会删除它；请在编辑器中手工处理。'),
      draft&&locked&&hint('这份预设正在编辑，删除预设前请先保存或取消草稿。'),
      h('div',{className:'cs-row'},h('button',{type:'button',className:'btn sm',disabled:busy,onClick:()=>setDel(null)},'取消'),h('span',{className:'sp'}),
        h('button',{type:'button',className:'btn sm danger',disabled:busy||(!del.preset&&!del.code)||(del.preset&&locked),onClick:deleteCard},busy?'正在删除…':'确认删除'))))
    ,remove&&!locked&&box('确认移除此预设？',hint('写入前请检查预览中的文件变更。'),bar(btn('取消',()=>confirm(false)),btn('确认移除',()=>ctx.updateDrafts(prev=>({...prev,[tab]:prev[tab].filter(x=>x.uid!==draft.uid)})),'danger'))))
}
