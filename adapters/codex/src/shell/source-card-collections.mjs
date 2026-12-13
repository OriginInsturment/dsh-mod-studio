import {studioElement as h} from '../client-bridge.mjs'
import {EFFECT_ACTIONS,EFFECT_ACTION_LABELS,EFFECT_TARGETS} from '../../../../semantic.js'
import {btn,hint} from './content-ui.mjs'

// A manual edit is saved with this card, but isn't a safe literal replacement.
const mark=manual=>manual&&h('small',{className:'sc-note'},'手动合并')
export function sourceField(f,value,update,label=f?.label,names={},attrs={}){
  if(!f)return null
  const origin=[f.file,f.line&&'第 '+f.line+' 行'].filter(Boolean).join(' · ')
  const props={'aria-label':f.label||label,'data-entry-field':f.key,onChange:e=>update(f.key,
    f.type==='checkbox'?e.target.checked:e.target.value),...attrs}
  if(f.type==='checkbox')return h('label',{className:'ms2-check'},
    h('input',{...props,type:'checkbox',checked:!!value}),h('span',null,label),mark(f.manual))
  const options=f.options||[]
  const current=value??''
  const control={...props,className:'ms2-input',value:current}
  const input=f.type==='select'?h('select',control,
    [...new Set(options.includes(current)?options:[current,...options])].map(k=>
      h('option',{key:k,value:k},Object.hasOwn(names,k)&&names[k]||k||'请选择'))):
    f.type==='textarea'?h('textarea',{...control,className:'ms2-input ms2-textarea ms2-descText',rows:5}):
      h('input',{...control,...(f.type==='number'?{type:'number',step:'any'}:{type:'text'})})
  const inline=f.key==='CostUpgrade'
  return h('label',{key:f.key,className:inline?'ms2-inlineNumber':'ms2-field',title:origin},
    h('span',{className:'ms2-label'},label,mark(f.manual)),input,
    f.reason&&h('small',null,f.reason),origin&&h('small',{className:'sc-origin'},origin))
}

export const fieldRow=(...children)=>h('div',{className:'ms2-fields ms2-inlineFields'},...children)
function suggestions(id,entries){
  return h('datalist',{id},[...new Map(entries)].filter(([key])=>key).map(([key,label])=>
    h('option',{key,value:key},label)))
}

// Each edit replaces one collection. A bound power keeps its original field
// keys across moves and renames; only genuinely new rows own their amounts.
export function cardCollections({ctx,keywordIndex,index,value,update,basic,targets}){
  const {contentTools:tools,state:{project},drafts={}}=ctx
  const powers=[...(tools.COMMON_POWERS||[]).map(name=>[name]),
    ...[...(project.powers||[]),...(drafts.powers||[])].map(p=>[p.className,p.title])]
  const keywords=[...Object.entries(tools.KEYWORD_LABELS||{}),
    ...[...(keywordIndex?.values?.()||[])].map(k=>[
      k.holder&&k.holder!=='CardKeyword'&&k.field?k.holder+'.'+k.field:k.code||k.field,k.label])]
  const tips=[...(tools.HOVER_TIP_OPTIONS||[]),
    ...(drafts.tips||[]).filter(t=>t.key).map(t=>['custom:'+t.key,t.label]),
    ...powers.map(([k,label])=>['power:'+k,label]),...keywords.map(([k,label])=>['keyword:'+k,label])]
  const variables=[...(project.keywordLibrary?.variables||[]),...(drafts.variables||[])]
  const lists=[
    suggestions('sc-powers',powers),suggestions('sc-keywords',keywords),suggestions('sc-tips',tips),
    suggestions('sc-variables',variables.map(v=>[v.className,v.label||v.key])),
    suggestions('sc-images',(ctx.images||[]).slice(0,500).map(k=>[k])),
    suggestions('sc-heroes',[...(project.characters||[]),...(drafts.characters||[])].map(c=>[c.className,c.title]))]
  function collection(key,label,empty,render){
    const rows=value(key,[])
    const remove=i=>update(key,rows.filter((_,n)=>n!==i))
    return h('div',{className:'sc-collection','data-entry-collection':key},
      rows.map((row,i)=>{
        const replace=item=>update(key,rows.map((x,n)=>n===i?item:x))
        const cell=(prop,title,type='text',options,names={},extra={})=>{
          const field={key:key+'.'+i+(prop?'.'+prop:''),type,options,label:title+' '+(i+1)}
          return sourceField(field,prop?row[prop]:row,(_,raw)=>{
            const next=type==='number'&&raw!==''?Number(raw):raw
            if(!prop)return replace(next)
            const item={...row,[prop]:next}
            if(prop==='action'&&next!=='power')delete item.power
            replace(item)
          },title,names,extra)
        }
        return h('div',{className:'sc-collectionRow',key:row.key||i},
          h('div',{className:'sc-collectionFields'},render(row,cell)),
          btn('移除',()=>remove(i),'tiny danger',{'aria-label':'移除'+label+' '+(i+1)}))
      }),
      h('div',{className:'ms2-actionsRow'},btn('添加'+label,()=>update(key,[...rows,empty]),'tiny'),mark(index.get(key)?.manual)))
  }
  const refs=(key,label,list)=>collection(key,label,'',(ref,cell)=>{
    const meta=list==='sc-keywords'?keywordIndex?.get(ref)?.label:tips.find(([k])=>k===ref)?.[1]
    return h('div',{className:'sc-ref'},cell('',label,'text',undefined,{},{list}),meta&&hint(meta))
  })
  return {
    lists,
    powers:collection('Powers','状态',{key:'',name:'',amount:1,after:1,target:'card'},(p,cell)=>{
      const matches=(project.powers||[]).filter(v=>v.className===p.name)
      return h('div',{className:'ms2-powerEffect'},
        fieldRow(cell('name','状态类','text',undefined,{},{list:'sc-powers'}),
          p.key?basic(p.key,'基础层数'):cell('amount','基础层数','number'),
          p.key?basic('Upgrade'+p.key,'升级后层数'):cell('after','升级后层数','number'),
          cell('target','施加给','select',['card',...EFFECT_TARGETS],{...targets,card:'跟随卡牌',self:'自己',enemy:'敌人'})),
        matches.length===1&&matches[0].title&&hint(matches[0].title))
    }),
    semantic:collection('SemanticEffects','语义效果',{action:'damage',amount:1,target:'AnyEnemy',times:1},(effect,cell)=>
      fieldRow(cell('action','效果','select',EFFECT_ACTIONS,EFFECT_ACTION_LABELS),cell('amount','数值','number'),
        cell('target','目标','select',EFFECT_TARGETS,targets),cell('times','次数','number'),
        effect.action==='power'&&cell('power','状态类','text',undefined,{},{list:'sc-powers'}))),
    variables:collection('DynamicVars','动态变量',{name:'',className:'',value:0,after:0},(_,cell)=>
      fieldRow(cell('className','变量类','text',undefined,{},{list:'sc-variables'}),cell('name','变量名'),
        cell('value','基础值','number'),cell('after','升级后数值','number'))),
    refs:(key,label)=>refs(key,label,key==='HoverTips'?'sc-tips':'sc-keywords')
  }
}
