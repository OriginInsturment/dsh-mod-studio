import {useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {btn,hint} from './content-ui.mjs'

// v0.111.1 DevConsole: Card, Relic, ApplyPower and FightConsoleCmd. Never infer
// the registered Id.Entry from a design name, class name or linked source file.
const types={
  fight:{name:'构造场景',id:'遭遇 ID',note:'在局内跳转到指定遭遇。等新战斗加载后再操作，记录实际敌人和站位。',expected:'进入指定遭遇'},
  card:{name:'获取卡牌',id:'卡牌 ID',note:'战斗中须有空余手牌位。另测正常获取途径，生成成功不能证明已入池。',expected:'指定卡牌进入手牌'},
  relic:{name:'获取遗物',id:'遗物 ID',note:'局内需有玩家。遗物支持模糊匹配，请填完整 ID 并核对实际获得的遗物。',expected:'玩家获得指定遗物'},
  power:{name:'施加状态',id:'状态 ID',note:'战斗中按当前生物列表从 0 编号，先核对目标。已有状态可能改变叠加结果。',expected:'指定目标按设计结算状态层数'}
}
const validId=id=>typeof id==='string'&&id.length<=128&&/^\w+(?:[:-]\w+)*$/.test(id)
const integer=value=>typeof value==='string'&&/^\d{1,10}$/.test(value)&&Number(value)<=2147483647
export function scenarioCommand({kind,id,amount,target}){
  if(!validId(id))return null
  switch(kind){
    case 'fight':return 'fight '+id
    case 'card':return 'card '+id+' Hand'
    case 'relic':return 'relic add '+id
    case 'power':return integer(amount)&&Number(amount)>0&&integer(target)?'power '+id+' '+amount+' '+target:null
    default:return null
  }
}
export function moveStep(steps,index,offset){
  const next=index+offset
  if(next<0||next>=steps.length)return steps
  const result=steps.slice()
  result.splice(next,0,...result.splice(index,1))
  return result
}
export function scenarioFeedback(data,{steps,designId}){
  const entry=designId&&data.entries.find(item=>item.id===designId)
  const commands=steps.map(scenarioCommand)
  if(!commands.length||commands.includes(null)||designId&&!entry)return null
  const subject=entry?.name||steps[0].id
  const expected=[...new Set(steps.map(step=>types[step.kind].expected))].join('。')+'。'
  const lines=['单人独立测试局，核对游戏版本和已加载的 Mod，按顺序手动操作。',
    ...commands.map((command,i)=>(i+1)+'. '+command)]
  const text=lines.join('\n')
  if(text.length>4000)return null
  return {title:('手动复现 · '+subject).slice(0,120).toWellFormed(),steps:text,expected,related:subject.slice(0,200).toWellFormed(),attachments:[],
    ...(entry?{designId}:{}),
    ...(entry?.files?.length===1&&data.files?.includes(entry.files[0])?{file:entry.files[0]}:{})}
}

export const scenarioKey=(ctx,data)=>JSON.stringify([ctx.state.root,ctx.state.project?.modId,data.version,data.revision])
export function DebugScenario({ctx,data,onFeedback,blocked=false}){
  const scope=scenarioKey(ctx,data)
  return h(ScenarioEditor,{key:scope,scope,ctx,data,onFeedback,blocked})
}

function ScenarioEditor({scope,ctx,data,onFeedback,blocked}){
  const [draft,write]=useState(()=>ctx.view?.debugScenarios?.get(scope)??{designId:'',steps:[]})
  const {designId,steps}=draft
  const debug=data.debug||{}
  const feedback=scenarioFeedback(data,draft)
  function update(patch){
    const next={...draft,...patch}
    if(ctx.view)(ctx.view.debugScenarios??=new Map()).set(scope,next)
    write(next)
  }
  function add(kind){
    const key=steps.reduce((n,step)=>Math.max(n,step.key+1),0)
    const step={kind,key,id:'',...(kind==='power'?{amount:'1',target:''}:{})}
    update({steps:[...steps,step]})
  }
  const stale=designId&&!data.entries.some(entry=>entry.id===designId)
  return h('section',{className:'debug-scenario'},
    h('div',{className:'tw-row'},h('b',null,'辅助模式 · 手动复现'),
      hint('目标版本 '+(debug.targetVersion||'待核对')+' · 最低版本 '+(debug.minimumVersion||'待核对')+
        ' · '+(debug.library||'基础库待核对')+' · 命令参考 '+(debug.referenceVersion||'0.111.1'))),
    h('p',{className:'impl-note'},debug.reason||'当前没有经过验证的自动运行接口。',' 这里只生成步骤，不执行命令。'),
    h('p',null,'仅用于单人独立测试局和隔离存档。命令可能留下历史或遗物发现记录。先核对游戏和基础库版本，用 help 查看参数，用 Tab 核对完整 Id.Entry。'),
    h('div',{className:'tw-row'},
      h('label',{className:'impl-field debug-link'},'关联设计',
        h('select',{'aria-label':'关联设计',value:designId,onChange:e=>update({designId:e.target.value})},
          h('option',{value:''},'不关联'),stale&&h('option',{value:designId},'原关联已失效，请重新选择'),
          data.entries.map(item=>h('option',{key:item.id,value:item.id},item.name+' · '+item.id)))),
      h('b',null,'添加步骤'),Object.entries(types).map(([kind,type])=>btn(type.name,()=>add(kind),'tiny',{key:kind}))),
    steps.map((step,index)=>h(ScenarioStep,{key:step.key,step,index,total:steps.length,
      edit:patch=>update({steps:steps.map(s=>s===step?{...s,...patch}:s)}),
      move:offset=>update({steps:moveStep(steps,index,offset)}),
      remove:()=>update({steps:steps.filter(s=>s!==step)})})),
    h('div',{className:'debug-advice'},
      h('span',null,h('b',null,'正常情境　'),'用最少步骤触发一次，核对目标、数值与触发次数。'),
      h('span',null,h('b',null,'边界情境　'),'只改一个条件，如手牌已满、状态已存在或目标变化。')),
    h('div',{className:'tw-row'},
      btn('生成反馈草稿',()=>!blocked&&feedback&&onFeedback(feedback),'tiny accent',{disabled:blocked||!feedback}),
      hint(blocked?'旧修订的草稿仍保留，请先到「手动反馈」核对并移至当前修订。':
        feedback?'仅预填手动反馈。请补充实测结果并核对预期。':!steps.length?'先添加步骤，草稿只保留在当前会话。':
        stale?'请重新选择关联设计。':steps.some(s=>!scenarioCommand(s))?'请补全并核对每一步的参数。':'复现步骤超过 4000 字，请拆分反馈。')))
}

function ScenarioStep({step,index,total,edit,move,remove}){
  const type=types[step.kind],prefix='第'+(index+1)+'步 '
  const command=scenarioCommand(step)
  const field=(name,key,label=name)=>h('label',{className:'impl-field debug-'+key},label,
    h('input',{'aria-label':prefix+name,value:step[key],onChange:e=>edit({[key]:e.target.value}),
      spellCheck:false,autoComplete:'off',inputMode:key==='id'?'text':'numeric',placeholder:key==='id'?'Id.Entry':key==='amount'?'正整数':'从 0 起'}))
  const action=(name,fn,disabled=false)=>btn(name,fn,'tiny',{disabled,'aria-label':prefix+name})
  return h('section',{className:'debug-step'},
    h('div',{className:'tw-row'},
      h('b',null,(index+1)+'. '+type.name),field('ID','id',type.id),
      step.kind==='power'&&field('层数','amount'),step.kind==='power'&&field('目标索引','target'),
      action('上移',()=>move(-1),index===0),action('下移',()=>move(1),index===total-1),action('删除',remove)),
    hint(type.note),
    command?h(CopyCommand,{key:command,command,prefix,step}):
      step.id&&!validId(step.id)?h('span',{className:'debug-error'},'ID 最多 128 位，可用英文字母、数字、下划线，段间可用短横线或英文冒号。'):
      step.id&&h('span',{className:'debug-error'},'层数须为正整数，目标索引须为非负整数，最大均为 2147483647。'))
}

export async function copyStep(step,clipboard){
  const command=scenarioCommand(step)
  if(!command)return '请先核对本步参数。'
  try{await clipboard.writeText(command);return '已复制'}
  catch{return '无法访问剪贴板，请选中命令手动复制。'}
}

function CopyCommand({command,prefix,step}){
  const [status,tell]=useState('')
  const copy=async()=>tell(await copyStep(step,navigator.clipboard))
  return h('div',{className:'tw-row debug-command'},
    h('code',null,command),btn('复制命令',copy,'tiny',{'aria-label':prefix+'复制命令'}),
    status&&h('span',{role:'status'},status))
}
