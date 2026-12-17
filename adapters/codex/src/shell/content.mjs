import {Fragment,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {fileKey} from './model.mjs'
import {titles} from './content-model.mjs'
import {ProtoPage,PI} from './prototype.mjs'
import {segment,btn,hint,bar,input,select} from './content-ui.mjs'
import {DispatchDialog} from './collaboration.mjs'
import {WorkButton,contentText} from './work-button.mjs'
import {Character} from './content-character.mjs'
import {Terms} from './content-terms.mjs'
import {timingChange} from './content-fields.mjs'
import {Editor} from './content-editor.mjs'
import {EntryEditor} from './entry-editor.mjs'
import {SourceLibraryEditor} from './source-library.mjs'
import {StudioPage} from './layout.mjs'
import {designSource,catalog,labels,meta,pools,unknownPool,source,timings} from './content-catalog.mjs'
import {ContentDetail,Badge} from './content-detail.mjs'
import {pendingValues,cacheValues,galleryCard} from './card-values-model.mjs'
import {PoolPage} from './content-pools.mjs'
import {beginForm,commitPreset,baselineChanged,eventFormDraft} from './content-form.mjs'
import {currentDesign} from './design-model.mjs'
import {PendingEntries} from './review-pending.mjs'
import {newPresetNamer} from './class-suggestions.mjs'
import {revisionSource,withDeckOwner} from './card-revision-id.mjs'
import {entryRef} from './entry-actions.mjs'

const bufferId=(kind,x)=>JSON.stringify([kind,x.uid])
// Read-through cache for project-level reads that every tab switch used to repeat.
const sharedReads=new Map()
// Card tiles are heavy (frame, art, fit-text measurement). Mount the real card only
// when it is about to enter the viewport so a large library stays responsive.
// Remember cards that were already shown so returning to the library does not
// flash skeletons over content the browser has already loaded.
const revealedCards=new Set()
function cardKey(card){return [card?.uid,card?.className,card?.file].filter(Boolean).join('|')}
function LazyGameCard({tools,t,card,up,keywordIndex}){
  const id=cardKey(card)
  const ref=useRef(null),[shown,setShown]=useState(()=>revealedCards.has(id))
  useEffect(()=>{
    if(shown)return
    const el=ref.current
    if(!el)return
    if(typeof IntersectionObserver!=='function'){revealedCards.add(id);setShown(true);return}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){revealedCards.add(id);setShown(true);observer.disconnect()}
    },{rootMargin:'480px 0px'})
    observer.observe(el)
    return()=>observer.disconnect()
  },[id,shown])
  return h('div',{ref,className:'ct-cardSlot'},shown
    ?h(tools.GameCard,{t,card,size:'small',upgraded:up,keywordIndex,showStatus:false})
    :h('div',{className:'ct-cardSkeleton','aria-hidden':true}))
}
function Editing({ctx,form,props,keywordIndex,close,copy}){
  const {tab,edits}=ctx
  const [difference,compare]=useState(''),accept=useRef()
  const [draft,display]=useState(()=>tab==='events'&&form.mode==='resume'?eventFormDraft(form.value,ctx.contentTools):form.value)
  const [suggestName]=useState(()=>newPresetNamer(form.mode))
  const [choice,ask]=useState(false),[error,report]=useState('')
  const live=useRef(draft),rev=useRef(form.rev||0),handle=useRef(),answer=useRef(),saving=useRef(false)
  const baseline=useRef(form.baseline===undefined?'unknown':form.baseline)
  const conflict=baselineChanged(ctx.drafts[tab],draft,baseline.current)
  const id=bufferId(tab,draft)
  const editing=!!ctx.drafts[tab]?.some(x=>x.uid===draft.uid)
  const latest=useRef()
  async function save(){
    if(saving.current||conflict)return false
    saving.current=true
    const version=rev.current,value=live.current
    try{
      const change=tab==='relics'&&!editing&&timingChange(value)
      if(change?.changed){
        const approved=await new Promise(resolve=>{accept.current=resolve;compare(change.message)})
        if(!approved||rev.current!==version||!handle.current)return false
      }
      if(!await commitPreset(ctx,value,baseline.current,saved=>{
        baseline.current=saved
        if(handle.current&&rev.current!==version)rev.current=handle.current.change(live.current,saved)
      })){report('预设未保存，请检查表单或稍后重试。');return false}
      if(rev.current!==version||!handle.current)return false
      if(version&&!await handle.current.clear(version)){report('预设已保存，草稿尚未清除。请重试。');return false}
      if(rev.current!==version||ctx.isCurrentProject?.()===false)return false
      close(value.uid)
      return true
    }finally{saving.current=false}
  }
  latest.current=save
  useLayoutEffect(()=>{
    const registration=edits.register({kind:tab,id,dirty:()=>!!rev.current,choose:()=>new Promise(resolve=>{
      answer.current=resolve;ask(true)
    }),commit:()=>latest.current()})
    handle.current=registration
    if(!rev.current&&form.mode!=='edit')rev.current=registration.change(live.current,baseline.current)
    return ()=>{accept.current?.(false);answer.current?.('back');registration.release();handle.current=null}
  },[edits,id,tab])
  const setDraft=next=>{
    if(next===null){close();return}
    const updated=typeof next==='function'?next(live.current):next
    const value=baseline.current===null?suggestName(ctx,live.current,updated):updated
    rev.current=handle.current.change(value,baseline.current)
    live.current=value;display(value);report('')
  }
  async function cancel(){
    if(saving.current)return
    const version=rev.current
    if(version&&!await handle.current.clear(version)){report('无法清除草稿，请重试。');return}
    if(rev.current===version)close()
  }
  async function retry(){
    const version=rev.current
    if(!await handle.current.retry()||!handle.current||version!==rev.current)return
    if(!edits.list().some(r=>r.id===id)){
      rev.current=0
      close(editing?draft.uid:undefined)
    }else report('')
  }
  const confirmTiming=ok=>{compare('');accept.current?.(ok);accept.current=null}
  const decide=action=>{ask(false);answer.current?.(action);answer.current=null}
  return h(Editor,{ctx,props,draft,setDraft,save,keywordIndex,editing,form,error,conflict,cancel,back:()=>close(),
    copy:()=>copy(live.current),status:edits.status(id),retry,
    dialog:difference?h('div',{className:'ct-shade'},h('div',{role:'dialog','aria-modal':true,'aria-label':'核对触发时机',className:'cs-box ct-box'},
      h('h3',null,'仅保存所选触发时机？'),hint(difference),hint('原代码保留。其余触发逻辑不会写入新预设。'),
      btn('返回修改',()=>confirmTiming(false)),btn('确认保存单一时机',()=>confirmTiming(true),'accent'))):choice&&h('div',{className:'ct-shade'},h('div',{role:'dialog','aria-modal':true,'aria-label':'预览前保存',className:'cs-box ct-box'},
      h('h3',null,'当前表单尚未保存为预设'),hint('其他暂存草稿不会进入预览。'),
      btn('保存预设并预览',()=>decide('save'),'accent'),btn('仅预览已保存版本',()=>decide('saved')),btn('返回修改',()=>decide('back'))))})
}

function Library(ctx){
  const {tab,drafts,state:{project,root},contentTools:tools,t,edits,view={},focus={}}=ctx
  const original=ctx.legacy(),props=original.props
  const target=focus.pendingId?null:focus.file||focus.id||focus.designId||ctx.focusFile
  const [filters,filter]=useState(()=>target||focus.pendingId?{}:view.filters||{})
  const catalogData=useMemo(()=>catalog(ctx,filters),[ctx.state,ctx.drafts,ctx.tab,filters,ctx.pending])
  const {rows,visible,counts,groups,typeKey,directory,rarities,rarity}=catalogData
  const ready=!edits||edits.loaded
  const buffers=(edits?.list()||[]).filter(x=>x.kind===tab)
  const [mode,setMode]=useState(focus.pool&&pools[tab]?'pools':'library')
  const [form,open]=useState(null),[problem,notice]=useState('')
  const [panel,setPanel]=useState('')
  const panelTrigger=useRef(null)
  function switchMode(next){setPanel('');setMode(next)}
  function escapePanel(e){
    if(panel&&e.key==='Escape'){e.stopPropagation();setPanel('');panelTrigger.current?.focus()}
  }
  function disclosure(name,label,count){
    const active=panel===name
    return btn(h(Fragment,null,label,!!count&&h('span',{className:'ct-filterCount'},count),
      h('svg',{'aria-hidden':true,width:14,height:14,viewBox:'0 0 16 16'},h('path',{d:active?'M3 10l5-5 5 5':'M3 6l5 5 5-5',fill:'none',stroke:'currentColor',strokeWidth:1.6}))),
      e=>{panelTrigger.current=e.currentTarget;setPanel(active?'':name)},'tiny ct-disclosure',
      {'aria-expanded':active,'aria-controls':'ct-'+name,'aria-label':label,onKeyDown:escapePanel})
  }
  const [id,setId]=useState(()=>target?undefined:view.id)
  const [up,toggle]=useState(!!view.up)
  const [folded,fold]=useState(!target&&!!view.detailFolded)
  function setFolded(value){view.detailFolded=value;fold(value)}
  const [languages,language]=useState([]),[workspace,design]=useState(null)
  const detail=useRef(null),last=useRef(null),loaded=useRef(false)
  const destination=useRef(null)
  const cards=tab==='cards',key=pools[tab],title=titles[tab]
  const [batch,mark]=useState(null),[dispatch,offerDispatch]=useState(null)
  const picked=batch?rows.filter(r=>batch.includes(r.id)):[]
  const pickingDraft=!cards&&picked.some(x=>buffers.some(b=>b.value.uid===x.draft?.uid))
  const distribute=to=>offerDispatch({to,cards:picked.map(({item,draft})=>({
    id:draft?.uid||item.className,name:item.title||item.className,className:item.className
  }))})
  const keywordIndex=tools.keywordLibraryIndex(project,drafts.keywords)
  function resume(record){
    if(record.value?.sourceCard!==true)return open({...record,mode:'resume'})
    const row=revisionSource(project.modId,rows,record)
    if(!row){notice('原卡文件或类名已变化。修改稿已保留，请核对工程后重新扫描。');return}
    const entry=entryRef('cards',row.item,row.code)
    setId(row.id);notice('')
    open({mode:'source',entry,source:row.code})
  }
  const patch=next=>{notice('');filter({...filters,...next})}
  const edit=(value,op=value?'edit':'new')=>{
    if(!ready){notice('请先完成草稿读取。');return}
    const existing=op==='edit'&&buffers.find(r=>r.id===bufferId(tab,value))
    open(existing?{...existing,mode:'resume'}:{...beginForm(ctx,value,op),mode:op})
  }
  useEffect(()=>{view.filters=filters;view.id=id;view.up=up},[filters,id,up,view])
  useEffect(()=>{
    let live=true
    if(ctx.api&&root){
      const localeKey='locale|'+root,designKey='design|'+root
      if(sharedReads.has(localeKey))language(sharedReads.get(localeKey))
      if(sharedReads.has(designKey))design(sharedReads.get(designKey))
      ctx.api('locale-coverage',{projectRoot:root}).then(r=>{
        const languages=r.languages||[]
        sharedReads.set(localeKey,languages)
        if(live)language(languages)
      }).catch(()=>{})
      ctx.api('project-record-read',{projectRoot:root,kind:'design',name:'workspace'}).then(r=>{
        const value=currentDesign(r.value)
        sharedReads.set(designKey,value)
        if(live)design(value)
      }).catch(()=>{})
    }
    return ()=>{live=false}
  },[root,project])
  useLayoutEffect(()=>{
    if(!ready||loaded.current)return
    if(focus.section==='new'){
      loaded.current=true
      if(view.createdFor!==focus){view.createdFor=focus;edit()}
      return
    }
    if(!target||focus.designId&&!workspace)return
    loaded.current=true
    if(focus.section==='resume'){
      const record=buffers.find(r=>r.id===focus.id)
      if(record)resume(record)
      else notice('未找到这份暂存草稿。')
      return
    }
    const match=focus.designId?rows.find(x=>designSource(tab,x,workspace)?.id===focus.designId):focus.id?rows.find(x=>x.id===focus.id):rows.find(x=>fileKey(x.file)===fileKey(target))
    if(!match||focus.section==='edit'&&!match.draft){notice('目标条目不存在或没有可编辑的预设。');return}
    setId(match.id)
    if(focus.section==='edit')edit(match.draft)
  },[ready,target,workspace])
  const selected=problem?null:visible.find(x=>x.id===id)||visible[0]
  const unsaved=cards?pendingValues(ctx,rows).filter(x=>!x.row||x.row!==selected||mode!=='library'):[]
  useEffect(()=>{
    if(cards&&filters.rarity&&!rarity)filter(prev=>({...prev,rarity:''}))
  },[cards,filters.rarity,rarity])
  function flipOrder(){
    if(selected)setId(selected.id)
    patch({descending:!filters.descending})
    requestAnimationFrame(()=>{
      const grid=detail.current?.parentElement?.firstElementChild
      const tile=grid?.querySelector('.ct-tile[aria-pressed="true"]')
      if(tile&&grid&&grid.scrollHeight>grid.clientHeight){
        const a=tile.getBoundingClientRect(),b=grid.getBoundingClientRect()
        if(a.top<b.top||a.bottom>b.bottom)grid.scrollTop+=(a.top-b.top)-(b.height-a.height)/2
      }
    })
  }
  useLayoutEffect(()=>{
    if(form||mode!=='library')return
    const panel=detail.current,grid=panel?.parentElement?.firstElementChild,main=panel?.closest('main')
    if(!panel||!grid||!main)return
    const saved=view.libraryOffset
    if(saved){
      main.scrollTop=saved.main
      grid.scrollTop=saved.list
      if(saved.id===selected?.id)panel.scrollTop=saved.detail
    }
    return()=>{view.libraryOffset={id:selected?.id,main:main.scrollTop,list:grid.scrollTop,detail:panel.scrollTop}}
  },[form,mode,selected?.id])
  useEffect(()=>{
    if(!focus.pendingId&&focus.id&&id===focus.id){
      destination.current?.focus({preventScroll:true})
      destination.current?.scrollIntoView({block:'nearest'})
    }
  },[id,focus.id,focus.pendingId])
  const choose=(row,e)=>{
    if(batch){
      mark(batch.includes(row.id)?batch.filter(id=>id!==row.id):[...batch,row.id])
      return
    }
    setFolded(false)
    last.current=e.currentTarget
    setId(row.id);notice('')
    if(e.currentTarget.closest('.libg').clientWidth<=900)requestAnimationFrame(()=>{
      detail.current?.focus();detail.current?.scrollIntoView({block:'start'})
    })
  }
  const close=uid=>{
    open(null)
    if(!uid)return
    setId(uid)
    if(!visible.some(x=>x.id===uid))filter(cards?{descending:filters.descending}:{})
    notice('')
  }
  const showCard=(id,pool)=>{
    setFolded(false)
    setId(id);filter(cards?{pool,descending:filters.descending}:{pool});notice('');setMode('library')
    requestAnimationFrame(()=>{
      const library=detail.current?.closest('.libg')
      last.current=library?.querySelector('.ct-tile[aria-pressed="true"]')
      detail.current?.focus({preventScroll:true})
      detail.current?.scrollIntoView({block:library?.clientWidth<=900?'start':'nearest'})
    })
  }
  if(form?.mode==='source'){
    const {entry}=form
    const current=rows.find(r=>r.code?.file===entry.file&&r.code.className===entry.className&&
      (r.code.namespace||'')===(entry.namespace||''))
    const back=()=>{
      if(current)close(current.id)
      else{open(null);notice(cards?'原卡已失效，请重新扫描并选择卡牌。':'原条目已失效，请重新扫描并选择'+title+'。')}
    }
    const source=current?.code||form.source
    return h(EntryEditor,{key:JSON.stringify(entry),ctx:{...ctx,designWorkspace:workspace},entry,mode:'source',type:title,close:back,keywordIndex,
      ...(cards?{card:withDeckOwner(source,project)}:{renderPage:page=>h(SourceLibraryEditor,{...page,source,keywordIndex})})})
  }
  if(form)return h(Editing,{key:form.value.uid,ctx,props,form,keywordIndex,close,copy:value=>edit(value,'copy')})
  const protectTools=!ready||buffers.some(r=>drafts[tab]?.some(item=>item.uid===r.value.uid))
  if(mode==='advanced'&&!protectTools)return h(StudioPage,{className:'ct-advanced'},bar(btn('← 返回'+title+'库',()=>setMode('library'))),original)
  const types=[...new Set(rows.flatMap(x=>tab==='relics'?timings(x.item):[x.item[typeKey]]).filter(Boolean))]
  const filterLabel=({relics:'触发时机',potions:'使用时机',events:'出现幕'})[tab]||'类型'
  const {query='',type='',source:from='',group='all'}=filters
  const filterCount=[type,rarity,cards&&filters.pool,from].filter(Boolean).length
  const names=Object.keys(props.presets||{})
  const poolLabels=Object.fromEntries([...directory].map(([id,x])=>[id,x.label||id]))
  return h(ProtoPage,{page:cards?'cards':'content',className:'ct-page ct-library'},
    dispatch&&h(DispatchDialog,{ctx,source:dispatch,docs:workspace?.docs||ctx.designDocs,close:()=>offerDispatch(null),onSent:()=>mark(null)}),
    h('section',{className:'hero ct-libraryTitle'},
      h('h2',null,title),
      h('p',null,[counts.total+(cards?' 张':' 项'),'代码 '+counts.code,'预设 '+counts.draft,counts.conflict?'冲突 '+counts.conflict:'',drafts.character?.title&&'角色 '+drafts.character.title].filter(Boolean).join(' · ')),
      h('div',{className:'ct-headingActions'},
        mode==='library'&&(batch?btn('退出多选',()=>mark(null),'tiny'):disclosure('tools','更多操作')),
        btn(h(Fragment,null,h(PI,{name:'plus2'}),'新建'+title),()=>edit(),'accent ct-new',{disabled:!ready}))),
    h('div',{className:'bar3 ct-primary'},
      h('div',{className:'seg2'},segment(title,()=>switchMode('library'),mode==='library'),
        key&&segment(cards?'卡池':title+'池',()=>switchMode('pools'),mode==='pools')),
      mode==='library'&&h(Fragment,null,
        h('label',{className:'ct-searchBox'},h('svg',{viewBox:'0 0 20 20','aria-hidden':true},h('circle',{cx:8,cy:8,r:5.5}),h('path',{d:'M12 12l5 5'})),
          input(query,v=>patch({query:v}),{placeholder:'搜索名称或类名','aria-label':'搜索'+title,type:'search'})),
        disclosure('filters','筛选',filterCount),
        cards&&h('div',{className:'seg2'},[false,true].map(v=>segment(v?'升级后':'升级前',()=>toggle(v),up===v))),
        selected&&btn(folded?'展开详情':'收起详情',()=>setFolded(!folded),'tiny ct-foldDetails',{'aria-expanded':!folded,'aria-controls':'ct-detail-pane'}))),
    mode==='library'&&h(Fragment,null,
      h('div',{id:'ct-tools',className:'ct-drawer ct-libraryTools',hidden:panel!=='tools',onKeyDown:escapePanel},
        cards&&select('卡牌模板','',['',...names],k=>{if(k){setPanel('');edit(props.presets[k].card,'template')}},{'':'从模板新建',...Object.fromEntries(names.map(k=>[k,props.presets[k].label]))}),
      btn('批量协作',()=>{mark([]);setPanel('')},'tiny',{disabled:!ready}),
      btn('完整工具',()=>{setPanel('');setMode('advanced')},'tiny',{disabled:protectTools,title:protectTools?'请先保存或取消当前类型的预设编辑。':''}),btn('从设计生成',()=>{setPanel('');props.onGenerateFromDesign(tab)},'tiny')),
      h('div',{id:'ct-filters',className:'ct-drawer ct-libraryFilters',hidden:panel!=='filters',onKeyDown:escapePanel},
          (types.length>0||cards)&&select(filterLabel,type,['',...(cards?tools.CARD_TYPES:types)],v=>patch({type:v}),{'':'全部'+filterLabel,...tools.TYPE_LABEL,...labels}),
          (rarities.length>0||cards)&&select('稀有度',rarity,['',...rarities],v=>patch({rarity:v}),{'':'全部稀有度',...tools.RARITY_LABEL}),
          cards&&select('卡池筛选',filters.pool,['',...directory.keys(),unknownPool],pool=>patch({pool,group:'all'}),{'':'全部卡池',[unknownPool]:'归属未识别',...poolLabels}),
          select('来源',from,['','draft','code','conflict'],v=>patch({source:v}),{'':'全部来源',draft:'预设',code:'代码',conflict:'冲突'}),
          btn('清除筛选',()=>patch({type:'',rarity:'',pool:'',source:'',group:'all'}),'tiny',{disabled:!filterCount&&group==='all'})),
      h('div',{className:'ct-browse'},
        h('div',{className:'chips3'},groups.map(x=>segment(x.label+' '+x.count,()=>patch({group:x.id}),group===x.id,x.id))),
        cards&&btn(filters.descending?'稀有度 ↓':'稀有度 ↑',flipOrder,'tiny ct-rank-order',{
          'aria-label':filters.descending?'稀有度降序':'稀有度升序',title:filters.descending?'切换为升序':'切换为降序'}),
        h(PendingEntries,{ctx:{...ctx,designDocs:workspace?.docs??ctx.designDocs},kind:tab,query,compact:true}))),
    mode==='library'&&picked.length>0&&bar(h('strong',null,'已选 '+picked.length+(cards?' 张':' 项')),
      cards?h(Fragment,null,btn(ctx.dshRecognition?'交给 Codex':'交给 DSH',()=>distribute(ctx.dshRecognition?'codex':'dsh'),'tiny accent'),btn('分配任务…',()=>distribute(ctx.dshRecognition?'codex':'dsh'),'tiny')):
        h(WorkButton,{ctx,category:'contents',label:'合并分配为一个任务…',title:title+'批量核对',disabled:!ready||pickingDraft||batch.length!==picked.length,
          note:pickingDraft?'请先处理选中条目的未完成草稿。':'仅包含已选 '+picked.length+' 项的摘要。预设优先，不含源码。',
          text:()=>picked.map(r=>contentText(title,r.item,source(r))).join('\n\n')}),
      btn('清空选择',()=>mark([]),'tiny'),hint(picked.map(r=>r.item.title||r.item.className).join('、'))),
    !ready&&bar(hint(edits.error||'正在读取暂存草稿…'),edits.error&&btn('重试读取',()=>edits.load())),
    buffers.length>0&&bar(h('strong',null,'未完成 · '+buffers.length),buffers.map(r=>btn('继续编辑 '+r.title,()=>resume(r),'tiny',{key:r.id,title:r.value.className}))),
    unsaved.length>0&&bar(h('strong',null,'未保存的描述或数值'),unsaved.map(({session,row})=>row?
      btn('继续编辑 '+(row.item.title||row.item.className),()=>showCard(row.id),'tiny',{key:session.key,title:row.file}):
      btn('卡牌已不在列表 · 撤销 '+session.target.className,()=>cacheValues(ctx,session,null),'tiny',{key:session.key,title:session.target.file,disabled:!!session.busy}))),
    mode==='pools'?h(PoolPage,{ctx,rows,props,focus,directory,showCard}):
    h(Fragment,null,
        problem&&h('p',{role:'alert',className:'ct-warning'},problem),
        !visible.length&&hint(rows.length?'没有符合筛选条件的预设或代码。':'暂无'+title+'预设或代码，可新建预设或从设计生成。'),
        h('div',{className:'libg'+(folded?' ct-folded':'')},
        h('div',{className:(tab==='events'?'panel evl':'cgrid')+' ct-'+tab},visible.map(row=>{
          const x=row.item
          // A yellow dot marks a preset that is new or edited but not written yet.
          const changed=(ctx.changedItems||[]).some(entry=>entry.kind===tab&&entry.type!=='remove'&&String(entry.className).toLowerCase()===String(x.className).toLowerCase())
          const attrs={type:'button',className:'ct-tile '+(cards?'gc '+({Attack:'atk',Skill:'skl',Power:'pow'}[x.type]||'other'):tab==='events'?'er':'tl')+(selected===row?' on':''),key:row.id,'data-id':row.id,'aria-pressed':selected===row,'data-type':x.type,'data-conflict':row.conflict||undefined,onClick:e=>choose(row,e)}
          if(row.id===focus.id)attrs.ref=destination
          if(batch){
            attrs['aria-pressed']=batch.includes(row.id)
            attrs.className=attrs.className.replace(/ on$/,'')+' collab-pick'+(attrs['aria-pressed']?' on':'')
          }
          if(cards)return h('button',{...attrs,'aria-label':[x.title||x.className,meta(ctx,x),source(row)].filter(Boolean).join(' · ')},
            h('span',{className:'ct-cardSource','aria-hidden':true},source(row)),
            changed&&h('i',{className:'ct-dirty-dot','aria-hidden':true,title:'尚未写入'}),
            h(LazyGameCard,{tools,t,card:galleryCard(row),up,keywordIndex}))
          const name=x.title||x.className
          if(tab==='events')return h('button',attrs,h(Badge,{ctx,item:x,variant:'ico'}),
            h('div',null,h('b',null,name),h('small',null,meta(ctx,x))),
            changed&&h('i',{className:'ct-dirty-dot','aria-hidden':true,title:'尚未写入'}),
            h('span',{className:'pill2'+(row.draft?' rel':''),style:{marginLeft:'auto'}},source(row)))
          return h('button',attrs,h('span',{className:'src3'+(row.conflict?' cf':row.draft?'':' cd')},source(row)),
            changed&&h('i',{className:'ct-dirty-dot','aria-hidden':true,title:'尚未写入'}),
            h(Badge,{ctx,item:x,variant:'ic'}),h('b',null,name),h('small',null,meta(ctx,x)))
        })),
      selected&&h(ContentDetail,{key:selected.id,ctx:{...ctx,folded,languages,designWorkspace:workspace,multiSelect:!!batch},row:selected,edit,
        editSource:(entry,source)=>{setId(selected.id);open({mode:'source',entry,source})},keywordIndex,upgraded:up,toggle,detailRef:detail,goBack:()=>last.current?.focus()}))))
}
export function ContentPage(ctx){
  const Page=ctx.tab==='character'?Character:ctx.tab==='tips'?Terms:Library
  return h(Page,{...ctx,key:JSON.stringify([ctx.state.root,ctx.state.project?.modId,ctx.tab,ctx.focusFile,ctx.focus])})
}
