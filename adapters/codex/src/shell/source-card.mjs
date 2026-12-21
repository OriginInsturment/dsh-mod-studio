import {useState,useLayoutEffect,useRef} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {ProtoPage} from './prototype.mjs'
import {hint,select} from './content-ui.mjs'
import {appearances} from './content-model.mjs'
import {revisionDirectFields} from './card-revision-model.mjs'
import {cardCollections,fieldRow as row,sourceField} from './source-card-collections.mjs'

const numeric=v=>v!=null&&v!==''&&Number.isFinite(Number(v))
const increment=(before,after)=>numeric(before)&&numeric(after)?Number(after)-Number(before):0

// Use the same expanded field set as the save/preview path. Scanned data
// supplies identity and artwork, never a second preset or a second draft.
export function sourceCardModel(source,fields,input={},language){
  const index=new Map(fields.map(f=>[f.key,f]))
  // A resumed draft can still reference a power since removed from source.
  // Keep its numbers editable, never adding them to the verified field set.
  if(Array.isArray(input.Powers))for(const row of input.Powers){
    if(!row?.key?.startsWith('Power.')||index.has(row.key))continue
    for(const [key,label] of [[row.key,'基础层数'],['Upgrade'+row.key,'升级后层数']]){
      index.set(key,{key,label,type:'number',manual:true,reason:'原状态已变更，请核对。'})
    }
  }
  const locales=fields.filter(f=>f.key.startsWith('locale:'))
  const languages=[...new Set(locales.map(f=>f.key.split(':')[1]))]
  const lang=languages.includes(language)?language:languages.includes('zhs')?'zhs':languages[0]
  const local=suffix=>locales.find(f=>f.key.startsWith('locale:'+lang+':')&&f.key.endsWith('.'+suffix))
  function value(key,fallback){
    const f=index.get(key)
    if(!f)return fallback
    if(Object.hasOwn(input,key))return input[key]
    // Preserve the old increment unless the user explicitly sets a final
    // value. UpgradeKeywordsAdded/Removed are lists, not numeric upgrades.
    if(f.type==='number'&&key.startsWith('Upgrade')){
      const base=index.get(key.slice(7))
      if(base&&Object.hasOwn(input,base.key)){
        const next=input[base.key]
        return numeric(next)?Number(next)+increment(base.value,f.value):''
      }
    }
    return f.value??fallback
  }
  const title=local('title')||index.get('Title'),description=local('description')||index.get('Description')
  const card={...source,title:value(title?.key,source.title),
    description:value(description?.key,source.description||source.descriptionPlain||''),descriptionManual:true}
  for(const key of ['ClassName','Pool','Type','Rarity','Target','Cost','CostX','CostUpgrade','Hits','HasAttack','HasBlock',
    'Keywords','UpgradeKeywordsAdded','UpgradeKeywordsRemoved','HoverTips','SemanticEffects','Portrait','Frame',
    'Starter','StarterCount','StarterFor','Appearance','CustomText']){
    const prop=key[0].toLowerCase()+key.slice(1)
    card[prop]=value(key,source[prop])
  }
  if(index.has('Portrait')&&card.portrait!==(source.portrait||source.imageResPath||source.image||'')){
    card.image=card.portrait
    delete card.imageExists
  }
  // The live renderer checks cached rich strings and dynamic variables
  // first. Rebuild both from the draft so deleted/renamed rows disappear.
  delete card.descriptionRich
  delete card.descriptionUpgradedRich
  if(!fields.length)return {card,index,effects:[],value,locales,languages,lang,title,description}
  const effects=[]
  card.dynamicVars=[]
  card.powers=[]
  function variable(name,base,after,className){
    if(!(name||className)||!numeric(base))return
    card.dynamicVars.push({name,className,value:Number(base),upgrade:increment(base,after)})
  }
  for(const [key,prop,label,enabled] of [
    ['Damage','damage','造成伤害',card.hasAttack],['Block','block','获得格挡',card.hasBlock],
    ['Cards','draw','抽牌',true],['Energy','energy','获得能量',true]
  ]){
    const base=value(key),after=value('Upgrade'+key)
    if(enabled&&(numeric(base)||numeric(after)))effects.push({key,label,base,after})
    if(enabled)variable(key,base,after)
    card[prop]=enabled&&numeric(base)?Number(base):0
    card['upgrade'+prop[0].toUpperCase()+prop.slice(1)]=enabled?increment(base,after):0
  }
  for(const [i,p] of value('Powers',[]).entries()){
    const base=p.key?value(p.key):p.amount,after=p.key?value('Upgrade'+p.key):p.after
    if(!p.name)continue
    effects.push({key:p.key||'Powers.'+i,label:p.name,name:p.name,base,after})
    variable(p.name,base,after)
    card.powers.push({name:p.name,target:p.target,amount:Number(base)||0,upgrade:increment(base,after)})
  }
  for(const v of value('DynamicVars',[]))variable(v.name,v.value,v.after,v.className)
  return {card,index,effects,value,locales,languages,lang,title,description}
}

export function SourceCardEditor({ctx,entry,card:source,keywordIndex,fields,values,update,disabled,status,actions,diff}){
  const [up,toggle]=useState(false),[language,choose]=useState('')
  const {contentTools:tools,t,state:{project}}=ctx
  const {card,index,effects,value,locales,languages,lang,title,description}=sourceCardModel(source,fields,values,language)
  const anchor=useRef(null)
  useLayoutEffect(()=>{if(diff)anchor.current?.closest('main')?.scrollTo(0,0)},[diff])
  const direct=new Set(revisionDirectFields(fields,values).map(f=>f.key))
  const editable=f=>f&&!direct.has(f.key)?{...f,manual:true}:f
  const basic=(key,label,names,attrs)=>sourceField(editable(index.get(key)),value(key),update,label,names,attrs)
  const icon=(name,size=15)=>ctx.Icon&&h(ctx.Icon,{name,size})
  const section=(name,title,...content)=>h('div',{className:'ms2-section'},
    h('div',{className:'ms2-sectionTitle'},icon(name),title),...content)
  const targets=Object.fromEntries((index.get('Target')?.options||[]).filter(Boolean).map(k=>[k,t?.(tools.TARGET_LABEL_KEY?.[k]||k)||k]))
  const others=locales.filter(f=>f!==title&&f!==description)
  const pair=(key,name,middle=null)=>[basic(key,name),middle,basic('Upgrade'+key,'升级后'+name)]
  const upgradedCost=card.costX?'X':numeric(card.cost)?Math.max(0,Number(card.cost)+(Number(card.costUpgrade)||0)):null
  const groups=!diff&&fields.length?cardCollections({ctx,keywordIndex,index,value,update,basic,targets}):null
  const form=groups&&h('div',{className:'ms2-card ms2-form'},
    h('div',{className:'ms2-cardTitle'},icon('edit',16),'卡牌 · 本卡修改稿'),
    h('div',{className:'ms2-fields'},
      basic('ClassName','类名'),sourceField(editable(title),card.title,update,languages.length>1?'名称（'+lang+'）':'名称'),
      basic('Cost','费用'),basic('Type','类型',tools.TYPE_LABEL),
      basic('Rarity','稀有度',tools.RARITY_LABEL),basic('Target','目标',targets),basic('Pool','卡池类')),
    h('div',{className:'ms2-actionsRow'},
      basic('CostX','X 费'),basic('CostUpgrade','费用 +'),
      upgradedCost!=null&&h('span',{className:'ms2-hint'},'升级后费用：'+upgradedCost)),
    hint('“费用 +”填写增减量。“升级后”填写最终值。原卡伤害、格挡、抽牌、能量和状态只改基础值时保留原增量。'),
    section('sword','攻击',basic('HasAttack','有攻击'),
      card.hasAttack&&row(...pair('Damage','伤害',basic('Hits','攻击次数')))),
    section('shield','格挡',basic('HasBlock','有格挡'),card.hasBlock&&row(...pair('Block','格挡'))),
    section('cards','抽牌与能量',row(...pair('Cards','抽牌'),...pair('Energy','能量'))),
    section('power','施加 / 获得状态',groups.powers),
    section('wand','语义效果',groups.semantic),
    section('scroll','卡牌关键词',groups.refs('Keywords','关键词'),
      groups.refs('UpgradeKeywordsAdded','升级后追加关键词'),groups.refs('UpgradeKeywordsRemoved','升级后移除关键词')),
    section('code','动态变量',groups.variables),
    section('eye','悬浮提示（ExtraHoverTips）',groups.refs('HoverTips','悬浮提示')),
    section('image','卡图与卡框',basic('Portrait','卡图路径',{},{list:'sc-images'}),
      basic('Frame','卡框路径',{},{list:'sc-images'})),
    section('scroll','描述',sourceField(editable(description),card.description,update),
      ...others.map(f=>sourceField(editable(f),value(f.key),update)),
      hint('请保留原有标签和占位符。新增文字样式请在预设中操作。固定数字不会随效果自动更新。'),basic('CustomText','附加文本')),
    h('div',{className:'ms2-actionsRow'},basic('Starter','起始牌')),
    row(card.starter&&basic('StarterCount','起始数量'),
      card.starter&&basic('StarterFor','起始角色',{},{list:'sc-heroes'}),basic('Appearance','出现方式',appearances)),
    hint('出现方式仅作记录，不会更改卡池或起始牌设置。'),
    ...groups.lists)
  return h(ProtoPage,{page:'cards',className:'ct-page ct-editor ct-edit-cards ct-sourceCard ct-full'},
    h('section',{className:'hero'},h('h2',null,'卡牌'),h('p',null,project.modId)),
    h('div',{className:'bar3 ct-editActions',ref:anchor},
      h('b',{className:'ct-editTitle',title:entry.file},'编辑卡牌 · '+(card.title||card.className)),
      h('span',{className:'ct-spacer'}),actions),
    h('div',{className:'ms2-presetGrid'},
      h('div',{className:'ms2-presetMain'},
        h('div',{className:'panel sc-status'},h('b',null,'编辑本卡 · '+entry.file),status),
        form&&h('fieldset',{disabled,className:'sc-fields'},form)),
      h('aside',{className:'ms2-presetSide'},
        h('div',{className:'ms2-cardPreviewWrap'},
          h(tools.GameCard,{t,card,size:'large',upgraded:up,keywordIndex,showStatus:false}),
          h('span',{className:'ms2-previewLabel'},'实时预览')),
        h('label',{className:'ms2-check'},h('input',{type:'checkbox',checked:up,onChange:e=>toggle(e.target.checked)}),'显示升级后预览'),
        languages.length>1&&h('label',{className:'ms2-field'},h('span',{className:'ms2-label'},'预览语言'),
          select('预览语言',lang,languages,choose)),
        ...effects.map(e=>{
          const matches=e.name?(project.powers||[]).filter(p=>p.className===e.name):[]
          const label=matches.length===1&&matches[0].title||e.label
          return h('span',{className:'ms2-hint',key:e.key},label+' · '+((up?e.after:e.base)??'未识别'))
        }))))
}
