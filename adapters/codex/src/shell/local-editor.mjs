import {useEffect,useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'

export function currentEditor(data){
  if(!data?.missing)return data?.editors?.find(x=>x.id===data.selected)
}

export function useLocalEditor(api,root){
  const [value,set]=useState(null)
  useEffect(()=>{
    let active=true
    if(root)api('studio-editors',{projectRoot:root}).then(data=>{if(active)set({...data,root})},e=>{if(active)set({root,error:e.message})})
    return ()=>{active=false}
  },[root])
  const data=value?.root===root?value:null
  const current=currentEditor(data)
  async function choose(id){
    set({...data,root,busy:true})
    try{
      const result=await api(id?'studio-editor-select':'studio-editors',{projectRoot:root,id,refresh:!id})
      set({...result,root})
    }catch(e){set({...data,root,error:e.message})}
  }
  const label=h('span',{className:'ct-editorLabel',title:current?.exe},
    current?.icon?h('img',{width:17,height:17,src:current.icon,alt:''}):h('span',{'aria-hidden':true},'✎'),
    current?.name||'打开文件')
  return {data,current,choose,label}
}

export function LocalEditor({editor}){
  const {data,current,choose,label}=editor
  return h('div',{className:'wf-stack'},
    h('div',{className:'cs-row'},label,
      h('select',{className:'ms2-select','aria-label':'本机编辑器',value:current?.id||'',disabled:!data?.editors?.length||data.busy,onChange:e=>choose(e.target.value)},
        !current&&h('option',{value:'',disabled:true},'请选择编辑器'),
        ...(data?.editors||[]).map(x=>h('option',{key:x.id,value:x.id},x.name+(data.editors.filter(y=>x.name===y.name).length>1?' · '+x.exe:'')))),
      h('button',{type:'button',className:'ms2-btn',disabled:data?.busy,onClick:()=>choose()},'重新检测')),
    current&&h('code',{style:{overflowWrap:'anywhere'}},current.exe),
    h('small',null,data?.error||(data?.missing?'原编辑器不可用，请重新选择。':!data?'正在检测本机编辑器…':!current?'未检测到支持的编辑器。':'选择后自动保存，仅对本机当前工程生效。')))
}
