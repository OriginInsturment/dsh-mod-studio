import {useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {effortLabels} from './recognition-options.mjs'

const hostNames={codex:'Codex',dsh:'DSH'}
const roles={execute:'执行',review:'复核'}
const scopes={project:'工程默认',global:'全局默认',template:'分工模板'}
const starterNames=['文档识别','机制开发','批量制卡','代码排错']
const effortLabel=id=>Object.hasOwn(effortLabels,id)?effortLabels[id]:id
const option=(value,text,disabled=false)=>h('option',{key:value,value,disabled},text)

// Missing means inherit the whole pair. An empty model explicitly bypasses
// an upstream choice. Neither case writes the current catalog into settings.
export function ModelPicker({hosts,host,role,label,value,inherited,onChange,disabled,caption}){
  const endpoint=hosts?.[host]
  const models=endpoint?.modelOptions||[]
  const name=label||hostNames[host]+' '+roles[role]
  const current=value??inherited
  const model=current?.model||''
  const selected=models.find(m=>m.id===model)
  const efforts=selected?.efforts||[]
  const effort=current?.effort||''
  const missingModel=!!model&&!selected
  const missingEffort=!!effort&&!efforts.includes(effort)
  const unavailable=endpoint?.available?'不可用':'未核实'
  const describe=id=>{
    const label=models.find(m=>m.id===id)?.label||id
    return host==='dsh'&&id.includes('/')&&label!==id?label+' · '+id:label
  }
  const hostLabel='跟随宿主'+(endpoint?.defaultModel?' · '+describe(endpoint.defaultModel):'')
  const inheritLabel='继承 · '+(inherited?.model?describe(inherited.model):hostLabel)
  const strength=(!model&&endpoint?.defaultEffort)?effortLabel(endpoint.defaultEffort):'默认强度'
  const issue=missingModel?'模型 '+model+' '+unavailable:missingEffort?'推理强度 '+effortLabel(effort)+' '+unavailable:''
  const locked=disabled||value==null||!selected||(!efforts.length&&!effort)
  function chooseModel(event){
    const id=event.target.value
    onChange(id==='@inherit'?undefined:{model:id,effort:id?value?.effort||'':''})
  }
  return h('div',{className:'ca-model-picker',role:'group','aria-label':name,'data-host':host},
    h('span',null,caption||name),
    h('div',{className:'ca-model-controls'},
      h('select',{'aria-label':name+' 模型',value:value?.model??'@inherit',disabled,onChange:chooseModel,
        title:value==null?inheritLabel:model?describe(model):hostLabel,'aria-invalid':missingModel},
        option('@inherit',inheritLabel),option('',hostLabel),
        missingModel&&value&&option(model,model+'（'+unavailable+'）',true),
        ...models.map(m=>option(m.id,describe(m.id)))),
      h('select',{'aria-label':name+' 推理强度',value:effort,disabled:locked,
        title:'推理强度 · '+(effort?effortLabel(effort):strength),'aria-invalid':missingEffort,
        onChange:e=>onChange({model,effort:e.target.value})},
        option('',strength),missingEffort&&option(effort,effortLabel(effort)+'（'+unavailable+'）',true),
        ...efforts.map(id=>option(id,effortLabel(id))))),
    issue&&h('small',{role:'alert'},issue+'，已保留原选择。'))
}

export function updateModelTemplates(templates,original,{name,profile}){
  name=name.trim()
  if(!name||name.length>40)throw Error('请填写 1 至 40 个字符的模板名称。')
  if(templates.some(t=>t.name===name)){
    if(name!==original)throw Error('已有同名模板，请更换名称或选择原模板编辑。')
    return templates.map(t=>t.name===name?{name,profile}:t)
  }
  if(templates.length>=24)throw Error('已保存 24 个模板，请先删除不再使用的模板。')
  return [...templates,{name,profile}]
}

export function ModelSettings({hosts,settings,save,onUse,disabled}){
  const [scope,setScope]=useState('project')
  const templates=settings?.templates||[]
  const [selection,select]=useState(null)
  const selected=selection??templates[0]?.name??starterNames[0]
  const original=templates.find(t=>t.name===selected)
  const [drafts,setDrafts]=useState({})
  const [saving,setSaving]=useState(false)
  const [deleting,setDeleting]=useState(false)
  const [notice,setNotice]=useState(null)
  const template=scope==='template'
  const title=scopes[scope]
  const key=template?'template:'+selected:scope
  const draft=drafts[key]??(template?original||{name:selected,profile:{}}:{profile:settings?.[scope]||{}})
  const {name,profile}=draft
  const locked=!!disabled||saving
  function resetNotice(){setNotice(null);setDeleting(false)}
  function change(patch){
    resetNotice()
    setDrafts({...drafts,[key]:{...draft,...patch}})
  }
  function discard(){
    const next={...drafts}
    delete next[key]
    setDrafts(next)
    resetNotice()
  }
  async function commit(remove=false){
    setSaving(true)
    try{
      const next={...settings}
      if(!template)next[scope]=profile
      else next.templates=remove?templates.filter(t=>t.name!==selected):updateModelTemplates(templates,original?.name,draft)
      await save(next)
      discard()
      if(template)select(remove?'':name.trim())
      setNotice({role:'status',text:remove?'已删除模板':template?'已保存模板 · '+name.trim():'已保存'+title})
    }catch(error){
      setNotice({role:'alert',text:error.message||'保存失败，请重试。'})
    }finally{setSaving(false)}
  }
  const button=(text,onClick,props={})=>h('button',{type:'button',className:'btn sm',disabled:locked,onClick,...props},text)
  const hint=template?'双端共享，仅保存模型和推理强度。改名后保存为新模板。':
    scope==='project'?'仅用于当前工程。未指定的选项继承全局默认。':'用于所有工程。未指定的选项跟随各自宿主。'
  return h('details',{className:'ca-model-settings'},
    h('summary',null,'模型默认值与分工模板'),
    h('div',{className:'ca-model-body'},
      h('div',{className:'ca-model-tabs',role:'group','aria-label':'设置范围'},
        ...Object.entries(scopes).map(([id,text])=>button(text,()=>{resetNotice();setScope(id)},{key:id,'aria-pressed':scope===id}))),
      template&&h('div',{className:'ca-model-template'},
        h('select',{'aria-label':'选择分工模板',value:selected,disabled:locked,onChange:e=>{resetNotice();select(e.target.value)}},
          option('','新建模板'),...templates.map(t=>option(t.name,t.name)),
          h('optgroup',{label:'常用名称'},...starterNames.filter(n=>!templates.some(t=>t.name===n)).map(n=>option(n,n)))),
        h('input',{type:'text','aria-label':'模板名称',placeholder:'模板名称',maxLength:40,disabled:locked,value:name,
          onChange:e=>change({name:e.target.value})})),
      h('small',null,hint),
      h('div',{className:'ca-model-grid'},...Object.entries(hostNames).map(([host,hostName])=>
        h('div',{key:host,className:'ca-model-host','data-host':host},
          h('strong',null,hostName,!hosts?.[host]?.available&&h('small',null,'离线')),
          ...Object.entries(roles).map(([role,caption])=>{
            const field=role==='review'?host+'Review':host
            const inherited=(template?settings?.project?.[field]:undefined)??(scope==='global'?undefined:settings?.global?.[field])
            return h(ModelPicker,{key:field,hosts,host,role,label:title+' '+hostName+' '+caption,caption,disabled:locked,
              value:profile[field],inherited,onChange:pair=>{
                const next={...profile}
                if(pair===undefined)delete next[field]
                else next[field]=pair
                change({profile:next})
              }})
          })))),
      h('div',{className:'ca-model-actions'},
        deleting?h('strong',null,'删除模板“'+selected+'”？'):
          button(template?'保存模板':'保存'+title,()=>commit(),{'data-primary':true}),
        deleting?button('确认删除',()=>commit(true)):
          template&&onUse&&button('套用到本批',()=>onUse(profile,name.trim())),
        deleting?button('取消',resetNotice):
          drafts[key]&&button('撤销修改',discard),
        !deleting&&template&&original&&button('删除模板',()=>setDeleting(true),{'data-delete':true})),
      notice&&h('small',{role:notice.role},notice.text)))
}
