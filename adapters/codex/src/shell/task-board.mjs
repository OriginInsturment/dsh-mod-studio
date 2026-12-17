import {useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {PI} from './prototype.mjs'
import {btn} from './content-ui.mjs'
import {engines,hostNames,purposes,row,warning} from './collaboration.mjs'

export const labels={waiting:'等待依赖',queued:'排队中',running:'执行中',review:'待复核',applied:'已应用',
  cancelling:'取消中',cancelled:'已取消',failed:'失败',unknown:'待核实',stale:'版本已变化',blocked:'依赖变更，需重新授权',
  undone:'已撤销',closed:'已结束',applying:'写入中'}
const active=['waiting','queued','running','blocked']
export const changed=['stale','blocked']
const terminal=['applied','undone','cancelled','failed','stale','review','closed']
export const dependency=t=>t.status==='blocked'&&t.awaitingDependency===true
const statusName=t=>dependency(t)?'依赖待批准':labels[t.status]||t.status
const lanes={codex:'Codex',dsh:'DSH',review:'待复核',issue:'异常'}
const views={board:'任务看板',assign:'任务分配',graph:'依赖关系图',review:'结果复核',history:'历史记录'}
const timestamp=t=>t.updatedAt??t.createdAt

export function taskLane(t){
  if(t.purged||['applied','undone','cancelled','closed'].includes(t.status))return 'history'
  if(t.status==='review'||dependency(t))return 'review'
  if(['queued','waiting','running','cancelling','applying'].includes(t.status)&&Object.hasOwn(hostNames,t.to))return t.to
  return 'issue'
}

export function ModelReceipt({task}){
  const {model,reportedModel,usage,durationMs,effort,defaultEffort}=task
  if(task.purged)return null
  const parts=[
    model?'请求 '+model:'跟随宿主模型',
    effort?'强度 '+effort:defaultEffort?'默认强度 '+defaultEffort:'默认强度',
    reportedModel?'回报 '+reportedModel:durationMs!=null?'未回报实际模型':'',
    Number.isFinite(durationMs)?'耗时 '+(durationMs/1000).toFixed(1)+' 秒':'',
    usage?'输入 '+usage.inputTokens+' · 输出 '+usage.outputTokens+(usage.cachedInputTokens!=null?' · 缓存读取 '+usage.cachedInputTokens:'')+' tokens':
      durationMs!=null?'未回报用量':''
  ]
  return h('div',{className:'mt-receipt'},...parts.filter(Boolean).map((text,i)=>h('small',{key:i},text)))
}
export function TaskList({tasks,names=new Map(tasks.map(t=>[t.id,t.title])),open,busy,batchId}){
  return h('div',{className:'collab-list'},...tasks.map(task=>{
    const {id,status,title,dependsOn,kind,to,session,error}=task
    const pending=dependency(task)
    const recovery=['unknown','applying'].includes(status)&&!!task.operation
    const review=recovery||['review','applied',...changed].includes(status)||status!=='unknown'&&task.result
    const label=pending?'核对依赖':recovery?'核对写入状态':status==='applied'?'查看记录':changed.includes(status)?'重新核对':'查看结果'
    const time=timestamp(task)
    return h('article',{key:id,'data-task-id':id,'data-highlight':!!batchId&&batchId===task.batchId},
      h('div',null,
        row(h('strong',null,title||id),h('span',{'data-status':status},statusName(task))),
        h('small',null,[hostNames[to],engines[task.engine],purposes[task.purpose||kind],task.reportedModel||task.model?.label||task.model?.id||typeof task.model==='string'&&task.model,task.effort,
          Number.isFinite(time)&&(task.updatedAt?'更新 ':'创建 ')+new Date(time).toLocaleString('zh-CN',{hour12:false})].filter(Boolean).join(' · ')),
        dependsOn?.length>0&&h('p',null,'依赖 '+dependsOn.map(ref=>names.get(ref)||ref).join('、')),
        task.waitFor&&h('p',null,'待定机制 · '+task.waitFor),
        warning(error?.message||typeof error==='string'&&error),
        h('details',null,h('summary',null,'任务信息'),h(ModelReceipt,{task}),
          h('small',null,[task.batchId&&'批次 '+task.batchId,'任务 '+id,task.docId&&'文档 '+task.docId,
            typeof session==='string'&&session&&'会话 '+session].filter(Boolean).join(' · ')))),
      task.purged?h('small',null,'正文已清除'):row(active.includes(status)&&btn('取消任务',()=>open(task,'cancel'),'tiny',{disabled:busy}),
        status==='failed'&&(!['audit','suggest','brief'].includes(kind)?btn('重试',()=>open(task,'retry'),'tiny',{disabled:busy}):h('small',null,'请从来源页重新核对')),
        status==='unknown'&&!task.operation&&btn('结束记录',()=>open(task,'resolve'),'tiny',{disabled:busy}),
        review&&btn(label,()=>open(task,'review'),'tiny tb-primary',{disabled:busy}),
        terminal.includes(status)&&btn('清除正文',()=>open(task,'purge'),'tiny',{disabled:busy})))
  }))
}

export function Assignment({navigate}){
  const sources=[
    ['design','doc','设计文档','选择一篇、多篇文档或正文选区，分配识别或审查任务。'],
    ['cards','cards','卡牌','选择卡牌后分配执行方，设置前置任务和待定机制。'],
    ['mechanisms','link','机制管理','审查机制与接口。'],
    ['code','code','代码结构','审查工程代码。'],
    ['media','folder','素材资源','审查素材信息。'],
    ['verify','check','验证','审查验证结果。'],
    ['analysis','aiscan','AI 分析','审查分析材料。'],
    ['relics','gem','遗物','审查遗物，也可从其他内容页发起只读审查。']
  ]
  return h('div',null,
    h('p',null,'在来源页编辑未派发任务，选择 Codex 或 DSH。核对材料并确认后才会派发。'),
    h('div',{className:'tb-sources'},...sources.map(([key,icon,title,detail])=>
      h('button',{key,type:'button',onClick:()=>navigate(key)},
        h(PI,{name:icon,size:21}),h('span',null,h('strong',null,title),h('small',null,detail)),h(PI,{name:'arrow',size:16})))))
}

export function Dependencies({tasks,list}){
  const [selected,select]=useState('')
  const lookup=new Map(tasks.map(t=>[t.id,t]))
  const links=tasks.filter(t=>t.dependsOn?.length||t.waitFor)
  if(!links.length)return h('p',{className:'tb-empty'},'这些任务没有前置任务或待定机制。')
  const node=id=>{
    const t=lookup.get(id)
    if(!t)return h('span',{key:id,className:'tb-missing'},'未找到前置任务 · '+id)
    return h('button',{key:id,type:'button','aria-pressed':selected===id,title:id,onClick:()=>select(id)},
      h('strong',null,t.title||id),h('small',null,[hostNames[t.to],statusName(t),t.purged&&'正文已清除'].filter(Boolean).join(' · ')))
  }
  return h('div',null,
    h('p',null,'前置任务或机制 → 后续任务。选择节点查看任务信息。'),
    lookup.has(selected)&&list([lookup.get(selected)]),
    h('div',{className:'tb-graph'},...links.map(t=>h('div',{key:t.id,className:'tb-edge'},
      h('div',null,...(t.dependsOn||[]).map(node),t.waitFor&&h('span',{className:'tb-mechanism'},'待定机制 · '+t.waitFor)),
      h('span',{className:'tb-arrow','aria-hidden':true},'→'),node(t.id)))))
}

export function TaskBoard({tasks,initialView,batchId,busy,open,navigate,connected,issue,refresh}){
  const [view,switchView]=useState(initialView==='assign'?'assign':'board')
  const [batch,filter]=useState(batchId||'')
  const sorted=[...(tasks||[])].sort((a,b)=>(timestamp(b)||0)-(timestamp(a)||0))
  const batches=new Set(sorted.map(t=>t.batchId).filter(Boolean))
  if(batch)batches.add(batch)
  const shown=batch?sorted.filter(t=>t.batchId===batch):sorted
  const names=new Map(shown.map(t=>[t.id,t.title]))
  const groups={codex:[],dsh:[],review:[],issue:[],history:[]}
  for(const task of shown)groups[taskLane(task)].push(task)
  const list=items=>h(TaskList,{tasks:items,names,open,busy:busy||!!issue,batchId:batch})
  const history=groups.history
  const empty=text=>h('p',{className:'tb-empty'},text)
  const body=()=>{
    if(view==='assign')return h(Assignment,{navigate})
    if(!connected)return empty('连接并绑定当前工程后可查看协作任务。')
    if(!tasks)return !issue&&empty('正在读取任务…')
    if(batch&&!shown.length)return empty('列表中暂未找到这个批次，请刷新或选择全部批次。')
    if(view==='graph')return h(Dependencies,{tasks:shown,list})
    if(view==='review')return groups.review.length?list(groups.review):empty('暂无待复核结果或待批准依赖。')
    if(view==='history')return history.length?list(history):empty('暂无已结束任务。')
    return h('div',null,
      h('div',{className:'tb-lanes'},...Object.entries(lanes).map(([key,title])=>
        h('section',{key,'data-lane':key},
          h('h4',null,title,h('span',null,groups[key].length)),
          groups[key].length?list(groups[key]):empty('暂无任务')))),
      history.length>0&&row(btn('查看历史记录 · '+history.length,()=>switchView('history'),'tiny')),
      batch&&history.length>0&&list(history),
      !tasks.length&&row(h('span',null,'还没有协作任务。'),btn('选择任务来源',()=>switchView('assign'),'tiny tb-primary')))
  }
  return h('section',{className:'tb-center'},
    h('div',{className:'tb-head'},h('h3',null,'工程任务'),
      connected&&view!=='assign'&&batches.size>0&&h('select',{'aria-label':'筛选批次',value:batch,title:batch||'全部批次',onChange:e=>filter(e.target.value)},
        h('option',{value:''},'全部批次'),...Array.from(batches,id=>h('option',{key:id,value:id},'批次 '+id))),
      connected&&btn('刷新进度',refresh,'tiny',{disabled:busy})),
    h('div',{className:'tb-views',role:'group','aria-label':'任务视图'},...Object.entries(views).map(([key,title])=>
      btn(title,()=>switchView(key),'tiny',{key,'aria-pressed':view===key}))),
    connected&&warning(issue&&('读取失败，以下任务状态可能已过期。'+issue)),
    body())
}
