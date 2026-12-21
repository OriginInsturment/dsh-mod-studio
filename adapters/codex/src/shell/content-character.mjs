import {cloneElement,Fragment,useEffect,useState,useRef} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {characterView,saveBeforeSwitch,initialSelection} from './character-model.mjs'
import {WorkButton,contentText} from './work-button.mjs'
import {changeStarter} from './content-model.mjs'
import {characterDesign,characterFiles,characterLanguages} from './character-links.mjs'
import {workspace} from './design-model.mjs'
import {ProtoPage,PI} from './prototype.mjs'
import {PendingEntries} from './review-pending.mjs'
import {newPresetNamer} from './class-suggestions.mjs'
import {EntryActions,entryRef} from './entry-actions.mjs'
import {EntryEditor,entryCall} from './entry-editor.mjs'
import {RolePage,RoleSource,roleSection} from './role-page.mjs'
import {valid,input,area,check,select,field,bar,hint} from './content-ui.mjs'

const action=(label,onClick,cls='',attrs={})=>h('button',{type:'button',className:'btn sm '+cls,onClick,...attrs},label)
const characterNames=ctx=>[ctx.drafts.character,...(ctx.drafts.characters||[]),...(ctx.state.project.characters||[]),...(ctx.state.scan?.items||[])].filter(Boolean)
const pools=['cardPool','relicPool','potionPool']
// BaseLib's character code fixes the card pool to the project default.
// Relics and potions may reference existing pools; no new pools are generated.
const shared={cardPool:'ColorlessCardPool',relicPool:'SharedRelicPool',potionPool:'SharedPotionPool'}
const poolOptions=(project,key)=>[...new Set([project[key],...(project[key+'s']||[]).map(x=>x.className),shared[key]].filter(valid))]
function withNewPools(ctx,value){
 const {project}=ctx.state
 if(project.library!=='base')return {...value,...ctx.contentTools.derivedPools(value.className)}
 return {...value,cardPool:project.cardPool||shared.cardPool,
   relicPool:value.relicPool||project.relicPool||shared.relicPool,
   potionPool:value.potionPool||project.potionPool||shared.potionPool}
}
function reservedNames(ctx,except){
 const taken=new Set(characterNames(ctx).filter(x=>!except||x.uid!==except)
   .flatMap(x=>[x.className,...pools.map(k=>x[k])]).filter(Boolean).map(x=>x.toLowerCase()))
 for(const kind of pools)for(const x of ctx.state.project[kind+'s']||[])if(x.className)taken.add(x.className.toLowerCase())
 return taken
}
function takenForNew(ctx){
 const taken=reservedNames(ctx)
 const {project}=ctx.state
 for(const key of pools){
   if(project[key])taken.add(project[key].toLowerCase())
   if(project.library==='base')taken.add(shared[key].toLowerCase())
 }
 for(const key of ['cards','powers','relics','potions','events','enchantments','variables','keywords']){
   for(const item of ctx.drafts[key]||[]){
     if(item.className)taken.add(item.className.toLowerCase())
     if(key==='cards'&&item.starterFor)taken.add(item.starterFor.toLowerCase())
   }
 }
 return taken
}
function newIssue(ctx,value,taken){
 const names=[value.className,...pools.map(k=>value[k])]
 if(names.some(name=>!valid(name)))return '请检查角色类名和资源池。'
 const {project}=ctx.state
 const base=project.library==='base'
 // The generator treats <Class>CardPool as an auto pool, so it cannot
 // satisfy BaseLib's pool check when the project has no default of its own.
 if(base&&!project.cardPool&&value.cardPool===value.className+'CardPool')return '请更换角色类名，避免与默认卡池同名。'
 if((base?[value.className]:names).some(name=>taken.has(name.toLowerCase()))||
   new Set(names.map(name=>name.toLowerCase())).size!==names.length)return '角色类名或资源池已占用，请更换后保存。'
 if(base&&pools.some(key=>!poolOptions(project,key).includes(value[key])))return '请重新选择工程中已有的资源池。'
 return ''
}
function freshIdentity(ctx,hero,copy=false){
 const taken=takenForNew(ctx),base=ctx.state.project.library==='base'
 const start=hero.className||'MyCharacter'
 if(copy)taken.add(start.toLowerCase())
 let className=start,index=2
 // Only retry conflicts that another name can resolve, not a missing project pool.
 while(taken.has(className.toLowerCase())||(!base&&Object.values(ctx.contentTools.derivedPools(className)).some(name=>taken.has(name.toLowerCase())))){
   className=start+index++
 }
 return withNewPools(ctx,{className})
}
export function newCharacterDraft(ctx){
 const hero=ctx.contentTools.newCharacter()
 return {...hero,...freshIdentity(ctx,hero)}
}
export function characterCopy(ctx,hero,source=!hero.uid){
 return {uid:ctx.contentTools.uid(),enabled:false,...freshIdentity(ctx,hero,true),title:(hero.title||hero.className)+' 副本',
   description:hero.description||'',maxHp:source?'':hero.maxHp??'',startingGold:source?'':hero.startingGold??'',
   gender:hero.gender||'Neutral',color:hero.color||'#8d7bff'}
}
export async function readCharacterStats(ctx,hero){
 const data=await entryCall(ctx,entryRef('character',hero,hero),'entry-read',{mode:'source'})
 if(data.recoveryId)throw Error('请先恢复未完成的原文件修改。')
 const verified=(key,min)=>{
   const matches=data.fields.filter(f=>f.key===key)
   const [f]=matches
   return matches.length===1&&!f.readOnly&&Number.isSafeInteger(f.value)&&f.value>=min?f.value:''
 }
 return {maxHp:verified('StartingHp',1),startingGold:verified('StartingGold',0)}
}

// Revert only fields this save changed and which still have the submitted
// value. An independent edit during the write must survive a failed flush.
function undoCharacter(current,before,saved){
 if(current===saved)return before
 if(!before||current?.uid!==saved.uid)return current
 const restored={...current}
 for(const k of new Set([...Object.keys(before),...Object.keys(saved)])){
   if(before[k]===saved[k]||current[k]!==saved[k])continue
   if(Object.hasOwn(before,k))restored[k]=before[k]
   else delete restored[k]
 }
 return restored
}
export async function saveCharacterDraft(ctx,hero,submitted,copy,creation){
 // Mirror saveCharacterPreset in a single, reversible update. Suspend the
 // debounced save while the explicit write is pending.
 if(ctx.isCurrentProject?.()===false)throw Error('工程已切换。')
 let undo
 ctx.setBusy?.(true)
 try{
   ctx.updateDrafts(prev=>{
     const value=creation||copy?withNewPools(ctx,submitted):submitted
     const list=prev.characters||[],prior=list.find(x=>x.uid===value.uid)
     if(!value.uid||(creation||copy?prior||prev.character?.uid===value.uid:prev.character!==hero))return prev
     if(creation&&prev.character!==creation.previous)return prev
     const reserved=(creation||copy)&&takenForNew({...ctx,drafts:prev})
     if(reserved){
       if(copy&&hero.className)reserved.add(hero.className.toLowerCase())
       const issue=newIssue(ctx,value,reserved)
       if(issue)throw Error(issue)
     }
     if(creation){
       // Only commit the switch and the starter cards once the final class is known.
       const archived=ctx.contentTools.saveCharacterPreset(prev)
       const saved={...value,savedAt:new Date().toISOString()}
       const starters=ctx.contentTools.defaultStarterCards(saved,archived.cards||[],[...reserved,saved.className,...pools.map(k=>saved[k])])
       const next={...archived,character:saved,characters:[...(archived.characters||[]),saved],cards:[...(archived.cards||[]),...starters]}
       // Archiving preserves row order and appends only previously unsaved records.
       // Roll back our own rows without replacing unrelated edits made during flush.
       const restore=(key,now)=>{
         const before=prev[key]||[],rows=next[key]
         if(now===rows)return before
         const changed=new Map(rows.map((row,index)=>[row,before[index]]))
         return (now||[]).flatMap(row=>!changed.has(row)?[row]:changed.get(row)?[changed.get(row)]:[])
       }
       undo=now=>now===next?prev:{...now,character:now.character===saved?prev.character:now.character,
         characters:restore('characters',now.characters),cards:restore('cards',now.cards)}
       return next
     }
     const saved=copy?{...value,enabled:false}:
       {...value,savedAt:new Date().toISOString()}
     const characters=prior?list.map(x=>x===prior?saved:x):[...list,saved]
     const changed=new Map()
     // New starters reference the working name even before the first save.
     // Older ones may still reference the previously saved name.
     const aliases=new Set([hero.className,prior?.className].filter(name=>name&&name!==saved.className))
     const cards=!copy&&aliases.size?(prev.cards||[]).map(card=>{
       if(!aliases.has(card.starterFor))return card
       const next={...card,starterFor:saved.className}
       changed.set(next.uid||next,card)
       return next
     }):prev.cards
     undo=now=>{
       const restored=(now.characters||[]).flatMap(x=>{
         if(x.uid!==saved.uid)return [x]
         const original=undoCharacter(x,prior,saved)
         return original?[original]:[]
       })
       const result={...now,characters:restored}
       if(!copy)result.character=undoCharacter(now.character,prev.character,saved)
       if(changed.size)result.cards=(now.cards||[]).map(card=>{
         const original=changed.get(card.uid||card)
         return original&&card.starterFor===saved.className?{...card,starterFor:original.starterFor}:card
       })
       return result
     }
     return copy?{...prev,characters}:{...prev,character:saved,characters,...(changed.size?{cards}:{})}
   })
   if(!undo)throw Error('当前角色已变化，请重新打开预设。')
   if(await ctx.flushDrafts()===false)throw Error('保存失败，请重试。')
 }catch(e){
   if(undo&&ctx.isCurrentProject?.()!==false)ctx.updateDrafts(undo)
   throw e
 }finally{if(ctx.isCurrentProject?.()!==false)ctx.setBusy?.(false)}
}
export function CharacterPage({ctx,hero,copy,close,source=!hero.uid,creation}){
 const fresh=!!(creation||copy),base=ctx.state.project.library==='base'
 const [draft,set]=useState(()=>copy?characterCopy(ctx,hero,source):hero)
 const [suggestName]=useState(()=>newPresetNamer(fresh?'new':'edit'))
 const value=fresh?withNewPools(ctx,draft):draft
 const [reading,wait]=useState(copy&&source)
 const [busy,lock]=useState(false),[error,warn]=useState('')
 useEffect(()=>{
   if(!copy||!source)return
   let live=true
   readCharacterStats(ctx,hero).then(stats=>{
     if(live)set(old=>({...old,...stats}))
   }).catch(()=>{if(live)warn('未能核实原文件，请手动填写生命与金币。')})
     .finally(()=>{if(live)wait(false)})
   return ()=>{live=false}
 },[hero,copy,source])
 const {className,title,maxHp,startingGold}=value
 const taken=fresh?takenForNew(ctx):reservedNames(ctx,value.uid)
 if(copy&&hero.className)taken.add(hero.className.toLowerCase())
 const issue=fresh&&newIssue(ctx,value,taken)
 const invalid=reading||!valid(className)||!title?.trim()||
   (fresh?issue:className!==hero.className&&taken.has(className.toLowerCase()))||
   !Number.isSafeInteger(maxHp)||maxHp<1||!Number.isSafeInteger(startingGold)||startingGold<0
 const change=(k,v)=>{
   const next={...value,[k]:v}
   if(!fresh&&k==='className'){
     const before=ctx.contentTools.derivedPools(className),after=ctx.contentTools.derivedPools(v)
     for(const key of pools)if(!value[key]||value[key]===before[key])next[key]=after[key]
   }
   set(suggestName(ctx,value,next))
 }
 const edit=(k,label,numeric=false)=>field(label,fresh&&base&&['relicPool','potionPool'].includes(k)?
   select(label,value[k],poolOptions(ctx.state.project,k),v=>change(k,v)):
   input(value[k],v=>change(k,numeric&&v!==''?Number(v):v),{type:numeric?'number':'text',readOnly:fresh&&pools.includes(k)}))
 async function save(){
   if(invalid||busy||ctx.busy||ctx.isCurrentProject?.()===false)return
   lock(true)
   try{
     await saveCharacterDraft(ctx,hero,value,copy,creation)
     if(ctx.isCurrentProject?.()!==false)close(true)
   }catch(e){
     warn(e.message)
   }finally{lock(false)}
 }
 return h(RolePage,{ctx,kind:'character',mode:creation?'new':copy?'copy':'preset',value,disabled:busy||reading,
   status:h(Fragment,null,hint(creation?'保存后将保留原角色预设，切换到新角色，并添加打击和防御各 4 张的起始牌预设。取消不会更改当前角色。':
     copy?'另存为未启用预设，不激活或替换当前角色。不复制起始配置、文件或手写逻辑。':'保存到当前角色预设，不改动原文件。起始配置在角色主页调整。'),
     reading?hint('正在核对原文件中的生命与金币…'):copy&&source&&(maxHp===''||startingGold==='')?
       hint('未核实的数值已留空，请补齐后再保存。'):invalid&&hint(issue||'请检查名称、独立类名和资源池、正整数生命与非负整数金币。'),error&&hint(error)),
   actions:bar(action(copy?'放弃新建':'取消',()=>close(),'',{disabled:busy}),action(copy?'保存新角色预设':'保存角色预设',save,'ac',{disabled:invalid||busy||ctx.busy}))},
   roleSection('基本信息',edit('title','名称'),edit('className','类名'),edit('maxHp','最大生命',true),edit('startingGold','初始金币',true),
     field('性别',select('性别',value.gender||'Neutral',['Neutral','Masculine','Feminine'],v=>change('gender',v),{Neutral:'中性',Masculine:'男',Feminine:'女'})),edit('color','主题色')),
   roleSection('资源池',fresh&&hint(base?'BaseLib 使用工程默认卡池，遗物池和药水池从已有池中选择。':'三个资源池随角色类名自动填写，不能单独修改。'),
     edit('cardPool','卡池'),edit('relicPool','遗物池'),edit('potionPool','药水池'),
     !copy&&check('启用',value.enabled!==false,v=>change('enabled',v))),
   roleSection('描述',field('描述',area(value.description,v=>change('description',v)))))
}
function StarterIcon({ctx,draft,code,cards,type}){
 const path=x=>!x||x.imageExists===false?'':cards?x.image||x.portrait:x.icon||x.image
 const art=path(draft)||path(code)
 const src=art&&ctx.contentTools.assetUrl(art)
 // The media bridge resolves asynchronously and may return no URL. Keep a
 // real fallback underneath rather than mounting a broken or sourceless img.
 return h('span',{className:cards?'th':'th r',style:{position:'relative'}},cards?type?.slice(0,1)||'牌':'遗',
   src&&h('span',{'aria-hidden':true,style:{position:'absolute',inset:0,backgroundSize:'cover',
     backgroundPosition:'center',backgroundImage:'url('+JSON.stringify(src)+')'}}))
}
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
       const jump=()=>ctx.navigate(cards?'cards':'relics',draft?.uid?{id:draft.uid}:{file:code?.file})
       const visual=h(StarterIcon,{ctx,draft,code,cards,type})
       return h('div',{className:'dk',key:draft?.uid||name},
         h('button',{type:'button',className:'cs-starterIcon'+(cards?'':' relic'),title:'在'+(cards?'卡牌库':'遗物库')+'中查看',onClick:jump,'aria-label':'查看'+(item?.title||name)},visual),
         h('div',{className:'nm'},h('b',null,item?.title||name),h('small',null,[type,rarity,draft?'预设':'来自代码 · 只读'].filter(Boolean).join(' · '),
           !editable?h('small',null,'需先选择可编辑的角色预设'):!draft&&h('small',null,'先在'+(cards?'卡牌':'遗物')+'库使用「以此新建」'),
           draft&&!code&&h('span',{className:'df'},'新增，未写入'))),
         !editable||!draft?h('span',{className:'cs-starterCount',title:!editable?'需先选择可编辑的角色预设，再调整已导入的起始项':'从内容库使用「以此新建」后可调整'},count+(cards?' 张':' 件')):
         h(Fragment,null,cards&&h('div',{className:'stp'},
           h('button',{type:'button',disabled:count<=1,onClick:()=>update(draft.uid,count-1),'aria-label':'减少'+name},'−'),
           h('span',null,count),h('button',{type:'button',onClick:()=>update(draft.uid,count+1),'aria-label':'增加'+name},'＋')),
           action('移除',()=>update(draft.uid,0),'',{'aria-label':'移除'+name})))
     }),editable&&options.length>0&&h('div',{className:'dk'},h('select',{className:'btn sm',value:'','aria-label':'从角色池添加',onChange:e=>{const item=options.find(x=>x.uid===e.target.value);if(item)update(item.uid,quantity(item))}},
       h('option',{value:''},cards?'＋ 从角色卡池添加':'＋ 从角色遗物池添加'),options.map(x=>h('option',{key:x.uid,value:x.uid},(x.title||x.className)+(quantity(x)>1?' ×'+quantity(x):'')))))))
 function quantity(x){return cards&&Number.isSafeInteger(x.starterCount)&&x.starterCount>0?x.starterCount:1}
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
 const [editor,edit]=useState(null)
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
 if(editor?.entry)return h(EntryEditor,{ctx,entry:editor.entry,mode:'source',type:'角色',close:()=>edit(null),
   renderPage:props=>h(RoleSource,{...props,source:code?.file===editor.entry.file?code:editor.source})})
 if(editor)return h(CharacterPage,{ctx,hero:editor.hero,copy:editor.copy,source:editor.source,close:saved=>{
   edit(null)
   if(saved)setNotice(editor.copy?'已保存新角色预设，当前角色不变。':'已保存角色预设。')
 }})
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
    h('div',{className:'por ms2-charHeroPortrait'},h(PI,{name:'user'}),code?.image&&code.imageExists!==false&&h('img',{src:ctx.contentTools.assetUrl(code.image),alt:'',onError:e=>e.currentTarget.hidden=true})),
    h('div',{className:'cb'},h('h2',null,hero.title||hero.className,charChanged&&h('i',{className:'ct-dirty-dot','aria-hidden':true,title:'尚未写入'})),h('code',null,hero.className),
      action('原版角色对照',()=>ctx.navigate('source',{section:'models',refGroup:'角色',origin:'character'})),
      action('查看角色立绘',()=>ctx.navigate('media',{section:'content',category:'portraits',file:hero.portrait||code?.backgroundImage||hero.backgroundImage||(code?.imageExists!==false&&code?.image)||hero.image||'',sourceName:hero.title||hero.className,sourceTab:'character'})),
      h(WorkButton,{ctx,category:'contents',title:'角色核对',choices:()=>all.map(name=>{
        const preset=name===props.character?.className?props.character:props.characters.find(x=>x.className===name)
        const selected=name===hero.className
        const x=selected?hero:preset||project.characters.find(x=>x.className===name)
        return {name:[x.title,name].filter(Boolean).join(' · '),selected,text:contentText('角色',x,(selected?draft:preset)?'预设':'代码索引')}
      })}),
      h(EntryActions,{ctx,entry:entryRef('character',hero,code,linked),preset:draft?()=>edit({hero,copy:false}):null,
        editSource:entry=>edit({entry,source:code}),copy:()=>edit({hero,copy:true,source:!draft}),preview:draft?()=>ctx.openPreview({file:code?.file}):null}),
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
       // One button per action: switching presets lives in the tabs above, writing
       // goes through 预览并写入, and deletion sits only in the danger zone.
       h('div',{className:'ds2 cs-charMore',role:'group','aria-label':'角色操作'},
        draft&&action('保存角色预设',props.onSave,'ac'),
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
  const [selected,setSelection]=useState(()=>initialSelection(project.characters||[],ctx.view,ctx.focus?.file||ctx.focusFile))
  const [creation,create]=useState(null)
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
  if(creation)return h(CharacterPage,{ctx,hero:creation.hero,creation,close:saved=>{
    if(saved)choose('')
    create(null)
  }})
  const extra=h(CharacterSheet,{ctx,props:{...props,onLoad:loadPreset},view,all,switchTo})
  return cloneElement(original,{character:draft,project:{...project,characters:code?[code]:[]},contentExtra:extra,
    summary:view, setTab:ctx.navigate||ctx.setTab,
    onCreate:()=>{if(!switching.current&&!ctx.busy)create({hero:newCharacterDraft(ctx),previous:character})},
    onChange:value=>{
      const apply=()=>{choose('');props.onChange(value)}
      if(character&&character.uid!==value.uid)return switchSafely(apply)
      apply()
    },onLoad:loadPreset})
}
