import {useState,useRef,useLayoutEffect} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {ProtoPage} from './prototype.mjs'
import {ContentPreview} from './content-editor.mjs'
import {labels,poolOf} from './content-catalog.mjs'
import {hint} from './content-ui.mjs'

import {sourceLibraryModel} from './library-copy.mjs'
export {sourceLibraryModel}
function shown(v,names={}){
  if(v==null||v==='')return '未识别'
  if(typeof v==='boolean')return v?'是':'否'
  if(Array.isArray(v))return v.map(x=>shown(x,names)).join('、')||'未识别'
  return Object.hasOwn(names,v)?names[v]:String(v)
}
const icons={powers:'power',relics:'relic',potions:'potion',events:'event',enchantments:'enchant'}
const effectsText={draw:'抽牌',energy:'获得能量',block:'获得格挡',heal:'回复生命',maxhp:'增加生命上限',gold:'获得金币',power:'施加状态',none:'无效果'}
const grid=(...children)=>h('div',{className:'ms2-fields'},...children)
function eventPages(draft,control){
  return h('div',null,hint('页面关系来自扫描。仅能修改已定位的文案与数值，不改跳转或手写效果。'),
    (draft.stages||[]).map((s,i)=>{
      const page='pages.'+s.id
      return h('section',{className:'ms2-eventStage',key:page,id:'ct-stage-'+i},
        h('div',{className:'ms2-eventStageHead'},h('strong',null,s.title||s.id),h('code',null,s.id),
          s.terminal&&h('span',{className:'ms2-pill muted'},'结束页')),
        grid(control(page+'.description','页面正文',{full:true,value:s.description})),
        !!s.options?.length&&h('div',{className:'ms2-eventOptions'},s.options.map((o,j)=>{
          const id=page+'.options.'+o.id
          return h('div',{className:'ms2-fields ct-stageFields',key:id,id:'ct-option-'+i+'-'+j},
            control(id+'.title','选项名称',{value:o.title,alternative:id}),
            control(id+'.target','目标页 · '+o.id,{value:o.target}),
            control(id+'.description','效果说明',{full:true,value:o.description}))
        })))
    }))
}
export function SourceLibraryEditor({ctx,entry,source,keywordIndex,fields,values,update,disabled,status,actions,diff,type}){
  const [language,choose]=useState('')
  const anchor=useRef(null)
  useLayoutEffect(()=>{if(diff)anchor.current?.closest('main')?.scrollTo(0,0)},[diff])
  const {tab,state:{project},Icon}=ctx
  const power=tab==='powers',relic=tab==='relics',potion=tab==='potions',event=tab==='events',enchant=tab==='enchantments'
  const icon=name=>Icon&&h(Icon,{name,size:16})
  const section=(name,title,...children)=>h('div',{className:'ms2-section'},
    h('div',{className:'ms2-sectionTitle'},icon(name),title),...children)
  const {draft,index,effects,locales,languages,lang}=sourceLibraryModel(source,fields,values,language)
  const context={...draft,pool:poolOf(ctx,draft),timing:draft.timings?.length?draft.timings:draft.timing}
  const used=new Set()
  // Match the preset form layout without giving its generator a source draft.
  // Only the exact fields returned by entry-read can carry a change handler.
  function row(f,label,{names={},full,value}={}){
    if(f)used.add(f.key)
    const ro=!f||f.readOnly
    const origin=[f?.file,f?.line&&'第 '+f.line+' 行'].filter(Boolean).join(' · ')
    const props={className:'ms2-input','aria-label':f?.label||label,...ro?
      {readOnly:true,value:shown(f?f.value:value,names)}:
      {'data-entry-field':f.key,value:f.value??'',onChange:e=>update(f.key,e.target.value)}}
    const input=!ro&&f.type==='select'?h('select',props,f.options.map(v=>h('option',{key:v,value:v},shown(v,names)))):
      f?.type==='textarea'||String(props.value).includes('\n')?h('textarea',{...props,className:'ms2-input ms2-textarea',rows:4}):
      h('input',{...props,type:!ro&&f.type==='number'?'number':'text'})
    return h('label',{key:f?.key||label,title:origin,className:'ms2-field ct-field'+(full?' ms2-full':'')},
      h('span',{className:'ms2-label'},label,ro&&' · 只读'),input,
      f?.reason&&h('small',null,f.reason),origin&&h('small',{className:'sl-origin'},origin))
  }
  const control=(key,label,options={})=>row(index.get(key)||index.get(options.alternative),label,{value:context[key],...options})
  const pages=event&&eventPages(draft,control)
  const extra=locales.filter(f=>!f.primary&&!used.has(f.key))
  const basics=grid(
    control('className','类名'),control('title','名称'),
    power&&control('powerType','状态类型',{names:labels}),power&&control('stackType','叠层方式',{names:labels}),
    power&&control('instanceType','实例方式',{names:labels}),
    (relic||potion)&&control('rarity','稀有度',{names:ctx.contentTools.RARITY_LABEL}),
    relic&&control('pool','遗物池'),relic&&control('effect','战斗效果',{names:effectsText}),
    relic&&draft.effect!=='none'&&control('value','效果数值'),
    relic&&control('timing','触发时机',{names:labels}),relic&&draft.effect==='power'&&control('powerName','状态类'),
    potion&&control('usage','使用方式',{names:labels}),potion&&control('target','目标',{names:labels}),
    potion&&control('pool','药水池'),enchant&&control('showAmount','在卡面上显示数值'),
    event&&control('act','出现幕'),event&&control('backgroundMode','背景方式',{names:{scene:'场景',image:'图片'}}),
    event&&control('shared','共享事件'),
    languages.length>1&&h('label',{className:'ms2-field'},h('span',{className:'ms2-label'},'编辑与预览语言'),
      h('select',{className:'ms2-input',value:lang,onChange:e=>choose(e.target.value)},
        languages.map(v=>h('option',{key:v,value:v},v)))))
  const art=event?section('image','事件背景',draft.backgroundMode==='scene'?
    grid(control('backgroundScene','背景场景'),control('layoutScene','布局场景')):control('backgroundImage','背景图片')):
    section('image',potion?'药水图片':enchant?'附魔图标':'图标',grid(
      control('icon',potion?'药水图片':enchant?'附魔图标':'小图标',{value:draft.icon||draft.image}),
      relic&&control('iconOutline','轮廓图标'),potion&&control('outline','轮廓图片'),
      (power||relic)&&control('bigIcon','大图标')))
  const numbers=(potion||effects.length>0)&&section('code',potion?'动态数值':'效果数值',grid(
    potion&&control('cards','抽牌数'),potion&&control('energy','获得能量'),potion&&control('heal','治疗量'),
    ...effects.map(f=>row(f,f.label||f.key))))
  const terms=(relic||power||potion)&&section('eye','悬浮提示与动态数值',grid(
    control('hoverTips','悬浮提示'),control('dynamicVars','动态数值',{value:
      draft.dynamicVars?.map(v=>(v.key||v.name||v.className)+' · '+(v.value??'未识别'))})))
  const text=section(event?'book':'scroll',event?'事件故事':'本地化文本',
    control('description',event?'故事正文':'描述'),
    power&&control('smartDescription','动态描述'),power&&control('remoteDescription','联机描述'),
    relic&&control('flavor','风味文字'),enchant&&control('extraText','额外卡牌文本'),
    ...extra.map(f=>row(f,f.label||f.suffix)),
    hint('请保留标签和占位符。文案数字不会随效果自动改变。'))
  return h(ProtoPage,{page:'content',className:'ct-page ct-editor ct-edit-'+tab+' ct-full ct-sourceLibrary'},
    h('section',{className:'hero'},h('h2',null,type),h('p',null,project.modId)),
    h('div',{className:'bar3 ct-editActions',ref:anchor},
      h('b',{className:'ct-editTitle',title:entry.file},'编辑'+type+' · '+(draft.title||draft.className)),
      h('span',{className:'ct-spacer'}),actions),
    h('div',{className:'ms2-presetGrid'},
      h('div',{className:'ms2-presetMain'},h('div',{className:'panel sl-status'},h('b',null,'编辑原文件 · '+entry.file),status),
        !diff&&h('fieldset',{disabled},
          h('div',{className:'ms2-card ms2-form'},
            h('div',{className:'ms2-cardTitle'},icon(icons[tab]),type+'详情'),
            hint('只读项来自扫描结果。编辑公式或手写效果，请切换到「内嵌源码」。'),
            basics,numbers,
            draft.hooks?.length>0&&hint('触发方法 · '+draft.hooks.join('、')),
            terms,art,text,event&&section('layers','事件阶段',pages),
            relic&&grid(control('starter','初始遗物'),control('shop','可在商店出现'))))),
      h('aside',{className:'ms2-presetSide'},h(ContentPreview,{ctx,draft,keywordIndex},
        ...effects.map(f=>h('div',{key:f.key,className:'sl-number'},(f.label||f.key)+' · '+shown(f.value))),
        tab==='events'&&draft.stages?.map(s=>h('p',{key:s.id},s.description,
          ...s.options.flatMap(o=>o.description?[h('span',{key:o.id},' · '+o.title+'：'+o.description)]:[])))))))
}
