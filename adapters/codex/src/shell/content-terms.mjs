import {ProtoPage,PI} from './prototype.mjs'
import {termIndex,termUsage,termGroup} from './term-index.mjs'
import {Fragment,useState,useEffect} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {titles,termRows,termUsers,levelVariable,upsert,libraryRows,identityChanged} from './content-model.mjs'
import {segment,btn,hint,bar,box,input,area,check,select,field,valid} from './content-ui.mjs'

export const termRef=x=>x.fieldName?x.className+'.'+x.fieldName:x.holder&&x.holder!=='CardKeyword'&&x.field?x.holder+'.'+x.field:x.code||x.field
export function referenceTips(ctx){
  const {drafts,state:{project}}=ctx
  const tips=[{label:'角色能量',ref:'energy',source:'game'}]
  for(const {item} of libraryRows('powers',drafts,project))tips.push({ref:'power:'+item.className,label:item.title||item.className,description:item.description})
  for(const x of termRows('keywords',drafts,project))if(termRef(x))tips.push({ref:'keyword:'+termRef(x),label:x.label||termRef(x),description:x.description,source:x.source})
  return tips.map(x=>({...x,id:'ref:'+x.ref,key:x.ref,editable:false}))
}
const explanations={
  机制提示:'解释手写机制，提示文字由你编写。',
  概念提示:'解释描述中的词语，不赋予能力。',
  引用提示:'直接显示状态、关键词、卡牌或能量自带的说明。',
  原版提示:'游戏自带，只读。',
  仅发现代码引用:'代码中有引用，尚未找到对应的提示定义。'
}
function behavior(kind,x){
  if(kind==='keywords')return x.source==='game'?'游戏已实现':x.file?'代码登记':x.behavior==='display'?'只做显示':'行为要手写'
  if(kind==='variables')return x.className||x.key
  if(x.source==='game'||x.source==='unknown')return termGroup(x)
  if(x.ref?.startsWith('static:'))return '静态提示'
  if(x.ref)return '引用提示 · '+(x.ref==='energy'?'能量':x.ref.startsWith('power:')?'状态':x.ref.startsWith('card:')?'卡牌':'关键词')
  return x.mechanism?'机制提示 · '+x.mechanism:'概念提示'
}
function referenced(kind,x,drafts,project,index=termIndex(drafts,project)){
  return index(kind,x,true).length>0||termUsers(kind,x,drafts,project).length>0
}
export function TermEditor({ctx,kind,existing,close,onDone}){
  const {contentTools:tools,drafts,state:{project}}=ctx
  const [x,change]=useState(()=>existing||({keywords:tools.newKeywordDraft,variables:tools.newVariableDraft,tips:tools.newTipDraft,powers:tools.newPower})[kind](project.modId))
  const set=(k,v)=>change({...x,[k]:v})
  const keyword=kind==='keywords',variable=kind==='variables',power=kind==='powers',tip=kind==='tips'
  const [mechanic,setMechanic]=useState(!!x.mechanism)
  const [level,setLevel]=useState(!!x.levelVariableUid)
  const duplicate=(drafts[kind]||[]).some(t=>t.uid!==x.uid&&(power?t.className===x.className:t.key===x.key||(keyword&&termRef(t)===termRef(x))||(variable&&t.className===x.className)))
  const protectedRef=existing&&identityChanged(existing,x)&&referenced(kind,existing,drafts,project)
  const blocked=protectedRef||duplicate||!(power?x.title:x.label)?.trim()||(!tip&&!valid(x.className))||(keyword&&!valid(x.fieldName))||(!power&&!/^[\w-]+$/.test(x.key||''))||(tip&&mechanic&&!x.mechanism?.trim())
  const save=()=>{
    if(blocked)return
    const value={...x}
    delete value.editable;delete value.id
    if(tip&&!mechanic)delete value.mechanism
    const old=drafts.variables?.find(v=>v.uid===x.levelVariableUid)
    const variable=keyword&&level&&!old?levelVariable(value,tools.uid()):null
    if(keyword)value.levelVariableUid=level?(old||variable).uid:null
    ctx.updateDrafts(prev=>({...prev,[kind]:upsert(prev[kind],value),...(variable?{variables:upsert(prev.variables,variable)}:{})}))
    onDone(value)
  }
  const choices=[...new Set([...(ctx.designDocs||drafts.design||[]).map(d=>d.title),...(ctx.state.scan?.items||[]).map(x=>x.className),...(drafts.powers||[]).map(x=>x.title),x.mechanism].filter(Boolean))]
  return h(ctx.Modal,{title:(existing?'编辑':'新建')+titles[kind],onClose:close},
    h('div',{className:'ct-stack'},
      field('名称',input(power?x.title:x.label,v=>set(power?'title':'label',v))),
      !tip&&field('类名',input(x.className,v=>set('className',v))),
      keyword&&field('字段名',input(x.fieldName,v=>set('fieldName',v))),
      !power&&field('键名',input(x.key,v=>set('key',v))),
      keyword&&field('本地化键',input(x.locKey,v=>set('locKey',v))),
      keyword&&field('位置',select('位置',x.position,['before','after'],v=>set('position',v),{before:'描述前',after:'描述后'})),
      keyword&&field('行为',select('行为',x.behavior||'manual',['manual','display'],v=>set('behavior',v),{manual:'行为要手写',display:'只做显示'})),
      keyword&&check('可带等级 · 自动创建动态数值',level,setLevel),
      keyword&&level&&hint('卡牌可选填等级。生成器保存动态数值，游戏内的特殊排版需要手写。'),
      variable&&field('默认数值',input(x.value,v=>set('value',Number(v)),{type:'number'})),
      tip&&field('提示类型',select('提示类型',mechanic?'mechanism':'concept',['concept','mechanism'],v=>setMechanic(v==='mechanism'),{concept:'概念提示 · 解释词义',mechanism:'机制提示 · 解释手写机制'})),
      tip&&mechanic&&field('关联机制',select('关联机制',x.mechanism||'',['',...choices],v=>set('mechanism',v),{'':'选择设计文档或代码类'})),
      field('说明',area(x.description,v=>set('description',v))),
      check('启用',x.enabled!==false,v=>set('enabled',v)),
      blocked&&hint(protectedRef?'此词条仍有引用，请先移除引用再修改标识。':duplicate?'已有相同标识的预设。':'请检查名称、标识符或关联机制。'),
      bar(btn('取消',close),btn('保存',save,'accent',{disabled:blocked}))))
}

export function Terms(ctx){
  const [kind,switchTo]=useState(ctx.focus?.kind||ctx.view?.kind||'keywords'),[query,search]=useState(ctx.focus?.id?'':ctx.view?.query||''),[id,choose]=useState(ctx.focus?.id||ctx.view?.id||''),[editor,edit]=useState(null),[remove,confirm]=useState(false)
  const {drafts,state:{project}}=ctx
  const [origin,filter]=useState(ctx.focus?.id?'':ctx.view?.origin||'')
  useEffect(()=>{if(ctx.view)Object.assign(ctx.view,{kind,id,query,origin})},[kind,id,query,origin])
  const index=termIndex(drafts,project)
  const lists=Object.fromEntries(['keywords','tips','variables'].map(k=>[k,termRows(k,drafts,project)]))
  const refs=new Map(referenceTips(ctx).map(t=>[t.ref,t]))
  const targets=new Map()
  for(const type of ['cards','powers','relics','potions','events','enchantments']){
    for(const row of libraryRows(type,drafts,project)){
      const destination={type,file:row.file,id:row.draft?.uid}
      for(const item of [row.code,row.draft])if(item)targets.set(item,destination)
      for(const ref of [...(row.code?.codeTips||[]),...(row.draft?.hoverTips||[])]){
        if(refs.has(ref))continue
        const [category,name]=ref.split(':')
        if((category==='static'||category==='custom')&&lists.tips.some(x=>x.key===name))continue
        const match=category==='keyword'?lists.keywords.find(k=>termRef(k)===name):
          ['card','power'].includes(category)&&project[category==='card'?'cards':'powers']?.find(k=>k.className===name)
        refs.set(ref,{id:'ref:'+ref,ref,key:ref,label:match?.label||match?.title||name,source:match?.source||(match?'mod':'unknown'),
          description:match?.descriptionPlain||match?.description,file:match?.file,editable:false})
      }
    }
  }
  lists.tips.push(...refs.values())
  const list=lists[kind]||[]
  const items=list.filter(x=>(!origin||(x.source||'mod')===origin)&&[x.label,x.description,x.key,x.code,x.fieldName,x.className,x.locKey,x.holder].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const originLabel=source=>source==='game'?'原版 · 只读':source==='unknown'?'仅发现代码引用':project.modId||'当前工程'
  const groupLabel=x=>kind==='tips'?termGroup(x):originLabel(x.source)
  const groups=kind==='tips'?Object.keys(explanations):[originLabel('mod'),originLabel('game'),originLabel('unknown')]
  const current=items.find(x=>x.id===id)||groups.map(g=>items.find(x=>groupLabel(x)===g)).find(Boolean)
  const users=x=>index(kind,x)
  const by=current?users(current):[]
  const tipOnly=kind==='keywords'&&current?termUsage(drafts,project,current,index).tipOnly:[]
  const inUse=current?.editable&&referenced(kind,current,drafts,project,index)
  function selectItem(id){choose(id);confirm(false)}
  const [languages,coverage]=useState()
  useEffect(()=>{
    let live=true
    ctx.api?.('locale-coverage',{projectRoot:ctx.state.root}).then(r=>{if(live)coverage(r.languages)},()=>{if(live)coverage(null)})
    return ()=>{live=false}
  },[ctx.state.root])
  const keyOf=x=>x.locKey||x.key||termRef(x)||x.className
  const group=label=>{
    const rows=items.filter(x=>groupLabel(x)===label)
    if(!rows.length)return null
    return h('tbody',{key:label},h('tr',{className:'grp'},h('td',{colSpan:3},label+' · '+rows.length,
      kind==='tips'&&h('span',{className:'ct-tipExplanation'},explanations[label]))),
      rows.map(x=>h('tr',{className:'ct-term r'+(x===current?' on':''),key:x.id,onClick:()=>selectItem(x.id),'aria-selected':x===current},
        h('td',null,h('div',{className:'nm3'},h('b',{role:'button',tabIndex:0,onKeyDown:e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectItem(x.id)}}},x.label||keyOf(x)),
          x.levelVariableUid&&h('span',{className:'lvl'},'可带等级')),h('small',null,keyOf(x))),
        h('td',null,h('span',null,users(x).length+' 处使用')),h('td',null,h('span',{className:'bh '+(x.source==='game'?'g':'m')},behavior(kind,x))))))
  }
  function destination(item,i){
    const target=targets.get(item),label=item.title||item.label||item.className
    if(target)return btn(label,()=>ctx.navigate(target.type,target.id?{id:target.id}:{file:target.file}),'tiny',{key:i})
    if(item.levelVariableUid)return btn(label,()=>{switchTo('keywords');filter('');search('');selectItem(item.uid)},'tiny',{key:i})
    return h('span',{key:i},label)
  }
  return h(ProtoPage,{page:'kw',className:'ct-page term-page'},
    h('section',{className:'hero'},h('h2',null,'词条'),h('p',null,'管理 '+project.modId+' 的关键词、提示和动态数值。选择词条查看适用范围和使用处。')),
    h('div',{className:'bar3'},h('div',{className:'seg2'},...['keywords','tips','variables'].map(k=>segment(titles[k]+' '+lists[k].length,()=>{switchTo(k);filter('');search('');selectItem('')},kind===k,k))),
      input(query,v=>{search(v);confirm(false)},{placeholder:'搜索词条、键名或说明','aria-label':'搜索词条',type:'search',style:{flex:'1 1 160px',minWidth:0,maxWidth:'260px'}}),
      select('词条来源',origin,['','mod','game',...(list.some(x=>x.source==='unknown')?['unknown']:[])],v=>{filter(v);selectItem('')},{'':'全部来源',mod:project.modId,game:'原版',unknown:'仅代码引用'}),
      h('span',{className:'sp'}),btn(h(Fragment,null,h(PI,{name:'plus2'}),'新建'+titles[kind]),()=>edit({}),'accent ct-new')),
    h('div',{className:'kl'},h('div',{className:'panel'},
      h('table',{className:'kt'},h('thead',null,h('tr',null,h('th',null,titles[kind]),h('th',null,'使用'),h('th',null,kind==='tips'?'文字来自':'行为'))),
        ...groups.map(group)),!items.length&&hint('暂无匹配词条。')),
      current&&h('aside',{className:'dp'},
        h('div',{className:'tip'},h('b',null,current.label||current.code||current.key),h('span',null,current.description||'暂无说明')),
        h('div',{className:'cap'},[titles[kind],current.levelVariableUid&&'可带等级',behavior(kind,current)].filter(Boolean).join(' · ')),
        kind==='tips'&&hint(explanations[groupLabel(current)]),
        h('div',{className:'dsec'},h('h5',null,'适用范围'),
          hint(kind==='keywords'?'卡牌可直接添加；悬浮提示仅引用说明，不附加关键词行为。':
            kind==='variables'?'卡牌和遗物可添加动态数值；关键词可绑定等级变量。':
            current.source==='unknown'?'仅发现引用，需先核对代码中的定义。':
            current.editable?'卡牌、遗物可直接添加此提示；提示本身不产生效果。':
            '仅可引用已有说明，不修改原定义。可用项以卡牌、遗物的提示列表为准。'),
          hint('状态、药水的自定义提示需手写。')),
        h('div',{className:'dsec'},h('h5',null,'来源 · '+originLabel(current.source)),h('code',null,keyOf(current)),
        current.source!=='game'&&!current.ref&&hint(languageSummary(languages,kind,current,project.modId))),
        h('div',{className:'dsec'},h('h5',null,'被谁使用 · '+by.length),!by.length&&!tipOnly.length&&hint('尚未发现引用'),
        bar(...by.map(destination)),
        !!tipOnly.length&&hint('仅用于悬浮提示 · '+tipOnly.map(i=>i.title||i.className).join('、')),
        !!tipOnly.length&&bar(...tipOnly.map(destination)),
        current.file&&h('code',null,current.file)),
        h('div',{className:'acts4'},current.file&&btn(ctx.editor?.label||'打开文件',()=>ctx.openFile(current.file)),btn('交给 AI',()=>ctx.openAI(['请检查工程词条',current.label,keyOf(current),current.file].filter(Boolean).join('\n')))),
        current.editable&&h('div',{className:'acts4'},btn('编辑词条',()=>edit({existing:current}),'accent'),btn('删除',()=>confirm(true),'danger')),
        remove&&current.editable&&box('删除此词条？',inUse&&hint('请先移除已有引用，包括仅用于悬浮提示的引用。'),bar(btn('取消',()=>confirm(false)),btn('确认删除',()=>{
          if(inUse)return
          ctx.updateDrafts(prev=>({...prev,[kind]:prev[kind].filter(x=>x.uid!==current.uid)}));selectItem('')
        },'danger',{disabled:inUse}))))),
    editor&&h(TermEditor,{ctx,kind,...editor,close:()=>edit(null),onDone:x=>{filter('');search('');selectItem(x.uid);edit(null)}}))
}
export function languageSummary(languages,kind,x,modId){
  if(!languages?.length)return languages===undefined?'正在核对语言…':languages===null?'语言读取失败':'尚无语言文件'
  const prefix=String(modId||'MOD').toUpperCase().replace(/[^A-Z0-9_]/g,'_')+'-'
  const key=String(x.key||x.fieldName||x.className||'')
  const upper=key.toUpperCase()
  const loc=x.locKey?.trim()||(kind==='keywords'?prefix+key.replace(/([a-z0-9])([A-Z])/g,'$1_$2').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'').toUpperCase():
    kind==='variables'||!x.editable?upper:upper.startsWith(prefix)?upper:prefix+upper)
  const base=(kind==='keywords'?'card_keywords.json':'static_hover_tips.json')+'#'+loc
  return '语言 · '+languages.map(({code,keys})=>{
    const missing=['title','description'].filter(k=>!keys.includes(base+'.'+k))
    return code+' '+(!missing.length?'完整':missing.length===2?'未翻译':missing[0]==='title'?'缺标题':'缺说明')
  }).join(' · ')
}
