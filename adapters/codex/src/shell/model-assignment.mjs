import {studioElement as h} from '../client-bridge.mjs'
import {ModelPicker,ModelSettings} from './model-picker.mjs'

const names={codex:'Codex',dsh:'DSH'}
const prop=(host,role)=>host+(role==='review'?'Review':'')
const read=(obj,key)=>Object.hasOwn(obj||{},key)?obj[key]:undefined
const defaults={model:'',effort:''}
const reviewHost=(options,id)=>read(options.reviewers,id)??options.reviewer
const isSeparate=options=>options.perReview===true&&options.strategy!=='audit'&&options.purpose!=='suggest'&&options.purpose!=='review'&&!options.compare
export function tasksFor(source,options,units){
  const suggest=options.purpose==='suggest'
  const work=units.length&&!suggest?units:[{id:'single',name:source.brief?.title||source.title||(suggest?'分工建议':'选区')}]
  const tasks=[]
  const role=options.purpose==='review'?'review':'execute'
  for(const [i,row] of work.entries()){
    const host=suggest?options.to:read(options.assign,row.id)||options.to
    const add=(to,role,slot)=>tasks.push({index:i,id:row.id,name:row.name,to,role,slot,key:JSON.stringify([row.id,to,role,slot])})
    add(host,role,'main')
    if(options.compare)add(host==='dsh'?'codex':'dsh',role,'peer')
    if(isSeparate(options)&&reviewHost(options,row.id))add(reviewHost(options,row.id),'review','audit')
  }
  if(!isSeparate(options)&&options.reviewer&&role!=='review'&&!options.compare&&!suggest){
    const to=options.reviewer
    tasks.push({name:'整批',role:'review',to,slot:'audit',key:'audit-'+to,index:-1})
  }
  return tasks
}
export function inherited(settings,host,role){
  const key=prop(host,role)
  return settings?.project?.[key]??settings?.global?.[key]??defaults
}
export function resolveChoice(settings,options,task){
  return options.overrides?.[task.key]??options.batch?.[prop(task.to,task.role)]??inherited(settings,task.to,task.role)
}
export function buildRouting(status,options,tasks){
  if(status?.modelRouting!==1){
    throw Error('请更新并启动 AI Bridge 0.2.1 或更新版本，再核对模型。')
  }
  if(!status.settings?.revision)throw Error('请刷新模型设置。')
  if(tasks.length>48)throw Error('本批请求超过 48 次。')
  const choices=tasks.map(t=>{
    const host=status.hosts[t.to]
    const choice=resolveChoice(status.settings,options,t)
    const model=host?.modelOptions?.find(m=>m.id===choice.model)
    if(!host?.available||choice.model&&!model||choice.effort&&!model?.efforts?.includes(choice.effort))
      throw Error(t.name+' · '+names[t.to]+' 的模型或强度不可用。请刷新连接或更改选择。')
    return {index:t.index,slot:t.slot,to:t.to,choice}
  })
  return {routing:{choices,perReview:!!isSeparate(options),revision:status.settings.revision}}
}
export function SavedModels({ctx,bridge,onUse}){
  const {status}=bridge
  if(!status?.bound||!status.online)return null
  if(status.modelRouting!==1)return h('small',null,'当前服务不支持逐项模型，已暂停派发。请更新并重启 AI Bridge。')
  return h(ModelSettings,{key:JSON.stringify([ctx.state.root,ctx.state.project.modId]),settings:status.settings,hosts:status.hosts,
    save:bridge.saveModels,disabled:bridge.busy,onUse})
}
export function BatchModels({ctx,bridge,source,units,tasks,options,patch}){
  const {status}=bridge
  if(status?.modelRouting!==1)return h(SavedModels,{ctx,bridge})
  const {settings,hosts}=status
  const per=isSeparate(options)
  const separate=units.length>1&&options.strategy!=='audit'&&!options.compare&&!['suggest','review'].includes(options.purpose)
  const picks=new Map(tasks.map(t=>[prop(t.to,t.role),t]))
  const change=(which,key,value)=>patch({[which]:{...options[which],[key]:value},template:''})
  return h('div',{className:'mt-models'},
    h('div',{className:'mt-caption'},h('strong',null,'本批模型'),h('small',null,options.template?'已套用 · '+options.template:'单项优先于本批、工程与全局默认')),
    h('div',{className:'mt-grid'},...Array.from(picks,([key,t])=>h(ModelPicker,{key,hosts,host:t.to,role:t.role,
      label:'本批 '+names[t.to]+(t.role==='review'?' 复核':' 执行'),value:options.batch?.[key],
      inherited:inherited(settings,t.to,t.role),onChange:v=>change('batch',key,v)}))),
    (units.length>1||options.compare)&&options.purpose!=='suggest'&&h('details',{className:'mt-items'},
      h('summary',null,'逐项设置模型与复核 · '+tasks.filter(t=>options.overrides?.[t.key]).length+' 项覆盖'),
      separate&&h('label',null,h('input',{type:'checkbox',checked:!!per,onChange:e=>patch({perReview:e.target.checked})}),'逐项复核，取代整批复核。每项可指定不同的复核方。'),
      h('div',{className:'mt-scroll'},...(units.length?units:[{id:'single',name:source.title}]).map((item,index)=>
        h('section',{key:item.id},h('div',{className:'mt-caption'},h('strong',null,(index+1)+' · '+item.name),
          per&&h('label',null,'复核方',h('select',{'aria-label':item.name+' 复核方',value:read(options.reviewers,item.id)??'auto',
            onChange:e=>change('reviewers',item.id,e.target.value==='auto'?undefined:e.target.value)},
            h('option',{value:'auto'},'沿用本批'),h('option',{value:''},'不追加'),h('option',{value:'codex'},'Codex'),h('option',{value:'dsh'},'DSH')))),
          h('div',{className:'mt-grid'},...tasks.filter(t=>t.index===index).map(t=>h(ModelPicker,{key:t.key,hosts,host:t.to,role:t.role,
            label:item.name+' '+names[t.to]+(t.role==='review'?' 复核':' 执行'),caption:names[t.to]+(t.role==='review'?' 复核':' 执行'),
            value:options.overrides?.[t.key],inherited:options.batch?.[prop(t.to,t.role)]??inherited(settings,t.to,t.role),
            onChange:v=>change('overrides',t.key,v)}))))))),
    h(SavedModels,{ctx,bridge,onUse:(profile,name)=>patch({batch:profile,template:name||'自定义模板'})}))
}
export function RoutePreview({routes}){
  if(!routes?.length)return null
  return h('div',{className:'mt-preview'},
    ...routes.map((r,i)=>h('div',{key:i},h('span',null,r.title),h('b',null,names[r.to]+(r.role==='review'?' · 复核':'')),h('span',null,r.model||'跟随宿主'),h('span',null,r.effort||'默认强度'))),
    h('small',null,'预计 '+routes.length+' 次请求，当前材料共 '+routes.reduce((n,x)=>n+x.characters,0).toLocaleString()+' 字符。后续复核和依赖材料另计，实际用量以服务回执为准。'))
}
