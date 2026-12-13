import {h} from './design-ui.mjs'
import {recognitionModels,effortLabels} from './recognition-options.mjs'

const stroke={fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinejoin:'round',strokeLinecap:'round','aria-hidden':true}

export function CompactTitle(){
  return h('div',{className:'lh dd-compact-title'},
    h('svg',{...stroke,width:17,height:17,viewBox:'0 0 20 20'},
      h('path',{d:'M8.5 3.5c.9 5.4 1.8 6.3 7.2 7.2-5.4.9-6.3 1.8-7.2 7.2-.9-5.4-1.8-6.3-7.2-7.2 5.4-.9 6.3-1.8 7.2-7.2Z'}),
      h('path',{d:'M15.5 1.4v5.2m-2.6-2.6h5.2'})),
    h('b',null,'AI 识别'))
}

export function CompactControls({settings,onSettings,start,cancel,busy=false,frozen=false,disabled=false,confirming=false,chat=false}){
  const {model,effort,instruction}=settings
  const efforts=recognitionModels.find(item=>item.id===model)?.efforts||[]
  const changeModel=id=>{
    const next=recognitionModels.find(item=>item.id===id)
    if(next)onSettings({...settings,model:id,effort:next.efforts.includes(effort)?effort:'low'})
  }
  const dropdown=(label,value,choices,change)=>h('label',null,label,
    h('span',{className:'dd-compact-select'},
      h('select',{'aria-label':label,value,disabled:busy||frozen,onChange:e=>change(e.target.value)},...choices),
      h('svg',{...stroke,viewBox:'0 0 16 16'},h('path',{d:'m4 6 4 4 4-4'}))))
  return h('div',{className:'dd-compact-controls'},
    dropdown('模型',model,recognitionModels.map(({id,label})=>h('option',{key:id,value:id},label)),changeModel),
    dropdown('推理强度',effort,efforts.map(id=>h('option',{key:id,value:id},effortLabels[id])),
      value=>onSettings({...settings,effort:value})),
    h('label',null,h('span',null,'本次识别要求',h('span',{className:'dd-compact-optional'},'选填')),
      h('textarea',{'aria-label':'本次识别要求',value:instruction,disabled:busy||frozen,spellCheck:false,maxLength:4000,
        placeholder:busy?'':'例如：只识别卡牌，升级效果并入原卡。',
        onKeyDown:e=>{if(e.key==='Enter')e.stopPropagation()},
        onChange:e=>onSettings({...settings,instruction:e.target.value})})),
    (busy||!confirming)&&h('div',{className:'dd-compact-actions'},
      busy&&h('span',{role:'status'},h('i',{'aria-hidden':true}),'识别中…'),
      busy?h('button',{type:'button',onClick:()=>cancel()},chat?'停止等待':'取消'):
        h('button',{type:'button',className:'dd-compact-start',disabled:disabled||!efforts.includes(effort),onClick:()=>start()},'开始识别')))
}
