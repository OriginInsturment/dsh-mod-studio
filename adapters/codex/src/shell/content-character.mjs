import {cloneElement,Fragment,useEffect,useState,useRef} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {characterView,saveBeforeSwitch,initialSelection} from './character-model.mjs'
import {changeStarter} from './content-model.mjs'
import {characterDesign,characterFiles,characterLanguages} from './character-links.mjs'
import {workspace} from './design-model.mjs'
import {ProtoPage,PI} from './prototype.mjs'
import {PendingEntries} from './review-pending.mjs'

const action=(label,onClick,cls='',attrs={})=>h('button',{type:'button',className:'btn sm '+cls,onClick,...attrs},label)
function Starters({ctx,hero,rows,kind,editable}){
 const cards=kind==='cards',pool=cards?'cardPool':'relicPool'
 const options=(ctx.drafts[kind]||[]).filter(x=>x.enabled!==false&&!x.starter&&(!x.pool||x.pool===hero[pool]))
 const update=(id,count)=>ctx.updateDrafts(d=>({...d,[kind]:changeStarter(d[kind],kind,id,count,hero)}))
 return h(Fragment,null,h('h3',{id:'starter-'+kind,tabIndex:-1},(cards?'起始牌组 · ':'初始遗物 · ')+rows.reduce((n,x)=>n+x.count,0)+(cards?' 张':'')),
   h('div',{className:'panel'},!rows.length&&h('div',{className:'dk'},cards?'没有起始牌。':'没有初始遗物。'),
     rows.map(({name,count,draft})=>{
       const code=ctx.state.project[kind]?.find(x=>x.className===name),item=draft||code
       const type=ctx.contentTools.TYPE_LABEL?.[item?.type]||item?.type
       const rarity=ctx.contentTools.RARITY_LABEL?.[item?.rarity]||item?.rarity
       const art=cards?(draft?.image||code?.image||code?.portrait||''):(draft?.icon||code?.icon||draft?.image||code?.image||'')
       const jump=()=>ctx.navigate(cards?'cards':'relics',draft?.uid?{id:draft.uid}:{file:code?.file})
       const visual=art?h('img',{src:ctx.contentTools.assetUrl(art),alt:'',loading:'lazy',decoding:'async',onError:e=>{e.currentTarget.hidden=true}}):h('span',{className:cards?'th':'th r'},cards?type?.slice(0,1)||'牌':'遗')
       return h('div',{className:'dk',key:draft?.uid||name},
         h('button',{type:'button',className:'cs-starterIcon'+(cards?'':' relic'),title:'在'+(cards?'卡牌库':'遗物库')+'中查看',onClick:jump,'aria-label':'查看'+(item?.title||name)},visual),
         h('div',{className:'nm'},h('b',null,item?.title||name),h('small',null,[type,rarity,draft?'预设':'来自代码 · 只读'].filter(Boolean).join(' · '),
           !editable?h('small',null,'先基于该角色创建预设'):!draft&&h('small',null,'先在'+(cards?'卡牌':'遗物')+'库导入为预设'),
           draft&&!code&&h('span',{className:'df'},'新增，未写入'))),
         !editable||!draft?h('span',{className:'cs-starterCount',title:!editable?'先基于该角色创建预设，再调整已导入的起始项':'从内容库导入为预设后可调整'},count+(cards?' 张':' 件')):
         h(Fragment,null,cards&&h('div',{className:'stp'},
           h('button',{type:'button',disabled:count<=1,onClick:()=>update(draft.uid,count-1),'aria-label':'减少'+name},'−'),
           h('span',null,count),h('button',{type:'button',onClick:()=>update(draft.uid,count+1),'aria-label':'增加'+name},'＋')),
           action('移除',()=>update(draft.uid,0),'',{'aria-label':'移除'+name})))
     }),editable&&options.length>0&&h('div',{className:'dk'},h('select',{className:'btn sm',value:'','aria-label':'从角色池添加',onChange:e=>{if(e.target.value)update(e.target.value,1)}},
       h('option',{value:''},cards?'＋ 从角色卡池添加':'＋ 从角色遗物池添加'),options.map(x=>h('option',{key:x.uid,value:x.uid},x.title||x.className))))))
}
function CharacterSheet({ctx,props,view,all,switchTo,update,applyProject,onCreate,expanded,setExpanded,openDelete}){
 const {hero,code,draft,stats,pools,differences}=view
 const [loaded,set]=useState({})
 const {root,project}=ctx.state
 const destination=useRef(null)
 const target=!ctx.focus?.pendingId&&ctx.focus?.id
 const marker=uid=>uid&&uid===target?{ref:destination,tabIndex:-1,'data-character-uid':uid}:{}
 useEffect(()=>{
   destination.current?.focus({preventScroll:true})
   destination.current?.scrollIntoView({block:'nearest'})
 },[target])
 const evidence=loaded.root===root&&loaded.project===project?loaded:{}
 useEffect(()=>{
   let live=true
   set({root,project})
   const put=patch=>{if(live)set(prev=>({...prev,...patch}))}
   if(ctx.api){
     ctx.api('locale-coverage',{projectRoot:root}).then(c=>put({languages:c.languages||[]})).catch(()=>put({localeError:true}))
     ctx.api('project-record-read',{projectRoot:root,kind:'design',name:'workspace'}).then(d=>put({w:workspace(d.value)})).catch(()=>put({designError:true}))
   }
   return ()=>{live=false}
 },[root,project])
 const detect=action('重新检测',props.onRescan,'cs-charDetect')
 const create=action('新建角色',onCreate,'ac')
 const [presetToDelete,setPresetToDelete]=useState(null)
 const [confirmReplace,setConfirmReplace]=useState(false)
 const [pending,setPending]=useState('')
 const [notice,setNotice]=useState('')
 useEffect(()=>{setPresetToDelete(null);setConfirmReplace(false);setPending('');setNotice('')},[root,hero?.className])
 async function runCharacterAction(name,body,success){
   if(pending||ctx.busy||!ctx.isCurrentProject())return
   setPending(name);setNotice('')
   try{
     const result=await ctx.runHostAction(name,{...body,confirm:true,drafts:ctx.drafts})
     if(!result||!ctx.isCurrentProject()||result.project?.root!==root)return
     if(result?.drafts){
       if(ctx.acceptProject&&result.project)ctx.acceptProject(result,result.drafts)
       else ctx.updateDrafts?.(()=>result.drafts)
     }else if(ctx.rescan)ctx.rescan()
     setNotice(typeof success==='function'?success(result):success)
   }catch(error){ctx.setError?.(error.message)}
   finally{setPending('')}
 }
 const removePreset=()=>{
   if(!presetToDelete)return
   return runCharacterAction('delete-character-preset',{className:presetToDelete.className,uid:presetToDelete.uid},result=>{
     setPresetToDelete(null)
     const files=(result?.removed?.files||[]).length
     return '已删除预设，代码保留'+(files?`；已解除 ${files} 个生成文件的归属`:'')
   })
 }
 const replaceCode=()=>runCharacterAction('replace-character',{className:hero.className},result=>{
   setConfirmReplace(false)
   return '已替换 '+(result?.file||hero.className)+'；原文件备份在 '+(result?.backup||'.modstudio/backups')
 })
 const pendingEntries=h(PendingEntries,{ctx:{...ctx,designDocs:evidence.w?.docs??ctx.designDocs},kind:'character'})
 if(!hero)return h(ProtoPage,{page:'character',className:'cs-character'},pendingEntries,h('div',{className:'emp ms2-charEmpty'},
    h('div',{className:'ms2-emptyIcon'},h(PI,{name:'user',size:40})),
    h('h2',null,'这个 Mod 没有自定义角色'),
    h('p',null,'不做角色也可以：给原版角色加内容、做公共卡牌和遗物、只做机制或功能都行。需要时再新建角色。'),
    h('div',{className:'ms2-actionsRow'},create,detect),
    (props.characters||[]).length>0&&h('div',{className:'ms2-actionsRow ms2-charPresetRow'},...props.characters.map(c=>action(c.title||c.className,()=>switchTo(c.className),'',{key:c.uid,...marker(c.uid),tabIndex:0})))))
 // The active preset is edited above; the list only offers the other saved ones.
 const others=(props.characters||[]).filter(c=>!draft||c.uid!==draft.uid)
 const identity={...hero,file:code?.file,localizationKey:code?.localizationKey||hero.localizationKey}
 const charChanged=(ctx.changedItems||[]).some(entry=>entry.kind==='character'&&entry.type!=='remove'&&String(entry.className).toLowerCase()===String(hero.className).toLowerCase())
 const languages=characterLanguages(identity,project,evidence.languages)
 const linked=characterDesign(identity,evidence.w)
 const files=characterFiles(identity,ctx.state.scan?.items)
 const field=(name,label,type='text')=>{
   const attrs={value:hero[name]??'',readOnly:!draft,onChange:e=>update({[name]:type==='number'?Number(e.target.value):e.target.value})}
   return h('label',{className:name==='description'?'full':undefined},label,
    differences.includes(name)&&h('span',{className:'df'},'代码中为 '+code[name]),
    type==='select'?h('select',{...attrs,disabled:!draft},...Object.entries({Neutral:'中性',Masculine:'男',Feminine:'女'}).map(([key,text])=>h('option',{key,value:key},text))):
    type==='area'?h('textarea',{...attrs,rows:2}):h('input',{...attrs,type}))
 }
 const selectors=all.map(name=>h('b',{key:name,role:'button',tabIndex:0,className:name===hero.className?'on':'','aria-pressed':name===hero.className,
   onClick:()=>switchTo(name),onKeyDown:e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();switchTo(name)}}},
   (props.characters||[]).find(x=>x.className===name)?.title||project.characters?.find(x=>x.className===name)?.title||name))
 return h(ProtoPage,{page:'character',className:'cs-character'},
   h('div',{className:'sw ct-switch'},...selectors,action('＋ 新建角色',onCreate,'new-hero')),
   pendingEntries,
   h('section',{className:'chero ms2-charHero',...marker(draft?.uid)},
    h('div',{className:'por ms2-charHeroPortrait'},h(PI,{name:'user'}),code?.image&&h('img',{src:ctx.contentTools.assetUrl(code.image),alt:'',onError:e=>e.currentTarget.hidden=true})),
    h('div',{className:'cb'},h('h2',null,hero.title||hero.className,charChanged&&h('i',{className:'ct-dirty-dot','aria-hidden':true,title:'尚未写入'})),h('code',null,hero.className),
      h('div',{className:'tg3'},h('span',{className:'pill2 rel'},draft&&code?'预设与代码已关联':draft?'仅预设':'仅代码'),
       differences.length>0&&h('span',{className:'pill2 loc'},'预设有 '+differences.length+' 处基础信息差异'))),
    h('div',{className:'stt'},...['最大生命','初始金币','起始牌','初始遗物'].map((k,i)=>h(i<2?'div':'button',{key:k,className:'ms2-charStat',...(i<2?{}:{
      type:'button','aria-label':'定位'+k,'aria-controls':i===2?'starter-cards':'starter-relics',
      onClick:e=>{const target=e.currentTarget.ownerDocument.getElementById(e.currentTarget.getAttribute('aria-controls'));target?.focus({preventScroll:true});target?.scrollIntoView({block:'center'})}
    })},h('b',null,h('strong',null,Object.values(stats)[i])),h('small',null,k))))),
   h('div',{className:'pools2 cs-charPools'},...pools.map(({kind,id,count},i)=>h('button',{key:kind,type:'button',className:'pl2 cs-charPool',style:{'--c':['#8d7bff','#f2b84b','#e0749f'][i]},onClick:()=>ctx.navigate(kind,{pool:id})},
    h('div',{className:'top'},h('span',{className:'ico'},h(PI,{name:['cards','gem','flask'][i]})),['卡牌池','遗物池','药水池'][i]),h('b',null,count??'—'),h('code',null,id||'未识别到资源池'),h('a',null,'到'+['卡牌','遗物','药水'][i]+'页查看 →')))),
   h('div',{className:'cg'},
     h('div',null,h('h3',null,'基本信息'),h('div',{className:'panel'+(draft?' ms2-charPreset':'')},
       h('div',{className:'fm'},field('className','类名'),field('title','名称'),field('maxHp','最大生命','number'),field('startingGold','初始金币','number'),field('gender','性别','select'),field('color','主题色'),field('description','描述','area')),
       draft&&h('details',null,h('summary',null,'资源池与启用状态'),h('div',{className:'fm'},field('cardPool','卡池'),field('relicPool','遗物池'),field('potionPool','药水池'),h('label',null,h('input',{type:'checkbox',checked:hero.enabled!==false,onChange:e=>update({enabled:e.target.checked})}),' 启用')))),
       h(Starters,{ctx,hero,rows:view.cardRows,kind:'cards',editable:!!draft}),
       h(Starters,{ctx,hero,rows:view.relicRows,kind:'relics',editable:!!draft})),
     h('aside',null,h('h3',null,'关联'),h('div',{className:'panel rel'},
       h('div',{className:'ds2 cs-charSource'},h('h5',null,'设计',h('span',{className:'sp'}),linked&&action('在设计文档中打开',()=>ctx.navigate('design',{id:linked.docId,section:linked.id}),'cs-charJump')),
        linked?h(Fragment,null,h('div',{className:'q'},linked.excerpt),h('small',null,'来自 '+linked.title)):
          h('small',null,evidence.designError?'设计读取失败':evidence.w===undefined?'正在读取设计…':'未关联有效设计')),
       linked&&h('div',{className:'ds2'},h('h5',null,'相关机制'),!linked.mechanisms.length&&h('small',null,'未关联有效机制'),
        linked.mechanisms.map(m=>h('div',{key:m.id,className:'lk2 cs-charMechanism'},h(PI,{name:'tag'}),m.name,h('small',null,m.label)))),
       h('div',{className:'ds2'},h('h5',null,'本地化'),
        !languages.length&&h('small',null,evidence.localeError?'本地化读取失败':!evidence.languages?'正在检测…':'暂无可核对的语言键'),
        languages.map(l=>h('div',{key:l.code,className:'lk2 cs-charLocale','data-lang':l.code},l.code,
          h('small',null,...['title','description'].map((k,i)=>h('span',{key:k,className:l[k]?'ok2':'no2'},(i?'描述':'名称')+(l[k]?' ✓':' ✗'))))))),
       h('div',{className:'ds2'},h('h5',null,'代码'),!files.length&&h('small',null,'未找到关联源码'),
        files.map(file=>h('button',{key:file,type:'button',className:'lk2 cs-charFile','data-file':file,title:file,onClick:()=>ctx.navigate('code',{file})},
         h(PI,{name:'file'}),h('span',null,file.split('/').pop()),h('code',null,file.slice(0,file.lastIndexOf('/')+1))))),
       h('div',{className:'ds2 acts3'},
         code?.file&&action(ctx.editor?.label||'打开文件',()=>ctx.openFile(code.file)),
         action('交给 AI',()=>ctx.openAI('请核对角色 '+hero.className+' '+(code?.file||'')))),
       // One button per action: switching presets lives in the tabs above, writing
       // goes through 预览并写入, and deletion sits only in the danger zone.
       h('div',{className:'ds2 cs-charMore',role:'group','aria-label':'角色操作'},
        draft&&action('保存角色预设',props.onSave,'ac'),
        !draft&&code&&action('基于该角色创建预设',applyProject,'ac'),
        draft&&action('预览并写入',()=>ctx.openPreview()),
        draft&&code&&action('从代码重新读取',applyProject),
        draft&&code&&draft.className===code.className&&action('用此预设替换代码…',()=>{setNotice('');setConfirmReplace(true)}),
        draft&&code&&draft.className!==code.className&&h('small',{className:'ms2-hint'},'预设类名与代码角色不同，不能直接替换；先把类名改成 '+code.className+'，或另存为新角色。'),
        code&&action(expanded?'收起详情':'展开详情',()=>setExpanded(!expanded)),
        props.onGenerateFromDesign&&action('从设计生成',()=>props.onGenerateFromDesign('character')),
        detect),
       expanded&&code&&h('div',{className:'ds2 ms2-charCollections'},h('h5',null,'代码中的起始配置'),
        ...['startingCardCounts','startingRelicCounts'].map(k=>h('p',{key:k},(code[k]||[]).map(x=>x.name+' ×'+x.count).join('、')||'—'))),
       others.length>0&&h('div',{className:'ds2 cs-charSaved'},h('h5',null,'其他已保存预设',h('span',{className:'sp'}),h('small',null,others.length)),
        others.map(c=>h('div',{className:'lk2',key:c.uid,...marker(c.uid)},
          h('span',{className:'cs-charSavedName'},c.title||c.className,h('code',null,c.className)),
          // A preset is reachable from the tabs unless another preset took its class name.
          (props.characters||[]).find(x=>x.className===c.className)!==c&&action('载入',()=>props.onLoad(c)),
          action('删除',()=>{setNotice('');setPresetToDelete(c)},'del2',{'aria-label':'删除预设 '+(c.title||c.className)})))),
        presetToDelete&&h('div',{className:'ds2 cs-charConfirm',role:'alertdialog','aria-label':'删除角色预设'},
         h('p',null,'删除预设「'+(presetToDelete.title||presetToDelete.className)+'」？'),
         h('small',null,'只删除创作台预设，不删除代码角色；若代码由创作台生成，会解除归属，之后的同步不会删除它。'),
         h('div',{className:'cs-charConfirmActions'},
          action('取消',()=>setPresetToDelete(null),'',{disabled:!!pending}),
          action(pending?'正在删除…':'确认删除预设',removePreset,'del2',{disabled:!!pending}))),
        confirmReplace&&h('div',{className:'ds2 cs-charConfirm',role:'alertdialog','aria-label':'替换代码角色实现'},
         h('p',null,'用当前预设替换 '+(code?.file||hero.className)+' 的实现？'),
         h('small',null,'只覆盖这个角色类文件，覆盖前备份到 .modstudio/backups/characters/；资源池、起始内容与本地化保持不变。'),
         h('div',{className:'cs-charConfirmActions'},
          action('取消',()=>setConfirmReplace(false),'',{disabled:!!pending}),
          action(pending?'正在替换…':'确认替换',replaceCode,'del2',{disabled:!!pending}))),
        notice&&h('small',{className:'cs-charNotice'},notice),
       (draft||code&&props.onDeleteCharacter)&&h('div',{className:'ds2 cs-charDanger'},h('h5',null,'删除'),
        draft&&action('删除此预设…',()=>{setNotice('');setPresetToDelete(hero)},'del2',{title:'只删除创作台预设，代码保留'}),
        code&&props.onDeleteCharacter&&action('删除角色代码…',openDelete,'del2',{title:'删除角色类、三个资源池及池内内容'})))))
 )
}

export function Character(ctx){
  const original=ctx.legacy(),props=original.props
  const {character,characters,project,onLoad}=props
  const [selected,setSelection]=useState(()=>initialSelection(project.characters||[],ctx.view,ctx.focusFile))
  function choose(name){
    if(ctx.view)ctx.view.selected=name
    setSelection(name)
  }
  const codes=project.characters||[]
  const active=character?.className
  const code=codes.find(x=>x.className===(selected||active))||(!active&&!selected?codes[0]:null)
  const draft=selected&&selected!==active?null:character
  const hero=draft||code
  const all=[...new Set([active,...characters.map(x=>x.className),...codes.map(x=>x.className)].filter(Boolean))]
  const view=characterView(project,ctx.drafts,selected)
  const switching=useRef(false)
  function switchSafely(action){
    if(switching.current)return
    if(!character)return action()
    if(!ctx.flushDrafts)return saveBeforeSwitch(props.onSave,null,action)
    switching.current=true
    ctx.setBusy(true)
    saveBeforeSwitch(props.onSave,ctx.flushDrafts,()=>{if(ctx.isCurrentProject())action()})
      .catch(e=>ctx.setError('切换前保存失败。'+e.message)).finally(()=>{ctx.setBusy(false);switching.current=false})
  }
  const switchTo=name=>{
    const saved=characters.find(x=>x.className===name)
    if(name===active)return choose('')
    switchSafely(()=>{if(saved){onLoad(saved);choose('')}else choose(name)})
  }
  const loadPreset=value=>{
    if(character&&character.uid===value.uid)return choose('')
    return switchSafely(()=>{choose('');onLoad(value)})
  }
  const extra=h(CharacterSheet,{ctx,props:{...props,onLoad:loadPreset},view,all,switchTo})
  return cloneElement(original,{character:draft,project:{...project,characters:code?[code]:[]},contentExtra:extra,
    summary:view, setTab:ctx.navigate||ctx.setTab,
    onCreate:()=>switchSafely(()=>{choose('');props.onCreate()}),
    onChange:value=>{
      const apply=()=>{choose('');props.onChange(value)}
      if(character&&character.uid!==value.uid)return switchSafely(apply)
      apply()
    },onLoad:loadPreset})
}
