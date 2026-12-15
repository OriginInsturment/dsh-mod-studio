import {Fragment,useState} from 'react'
import {h,stamp} from './design-ui.mjs'
import {btn,hint} from './content-ui.mjs'
import {names} from './design-model.mjs'
import {ImplementationDiff} from './implementation.mjs'

const alert=text=>h('p',{className:'impl-alert'},text)
const paths=files=>h('ul',{className:'batch-paths'},files.map(file=>h('li',{key:file},h('code',null,file))))
const blocked=files=>files?.length>0&&alert('恢复受阻 · 以下文件未覆盖，请逐一核对。\n'+files.join('\n'))

// A filter only changes what is displayed. Writes always use the original job.
export function linkedItems(plan,id){
  const graph=new Map()
  for(const group of [...plan.groups,...plan.edges]){
    for(const node of group){
      if(!graph.has(node))graph.set(node,new Set())
      graph.get(node).add(group[0])
      graph.get(group[0]).add(node)
    }
  }
  const result=new Set([id])
  for(const node of result)for(const other of graph.get(node)||[])result.add(other)
  return result
}

export function ProposalFiles({job,initialId=null,ctx}){
  const {plan,proposal}=job
  const rows=proposal.coverage||[]
  const absent=initialId&&!rows.some(r=>r.id===initialId)
  const [id,choose]=useState(()=>rows.some(r=>r.id===initialId)?initialId:null)
  const linked=id===null?new Set(plan.groups.flat()):linkedItems(plan,id)
  const items=plan.items.filter(item=>linked.has(item.id))
  const changes=proposal.changes.filter(c=>id===null||items.some(item=>item.files.includes(c.file)))
  const selected=items.find(i=>i.id===id)
  const rules=rows.find(r=>r.id===id)?.rules||[]
  return h(Fragment,null,
    absent&&alert(plan.groups.flat().includes(initialId)?
      '所选条目尚未进入当前阶段。以下展示已有提案。':'所选条目未包含在当前提案中。以下展示原计划的文件。'),
    rows.length>0&&h(Fragment,null,
      h('div',{className:'impl-info'},h('strong',null,'行为与联动'),
        btn('全部文件',()=>choose(null),'tiny',{'aria-pressed':id===null})),
      h('div',{className:'batch-coverage'},h('table',null,
        h('thead',null,h('tr',null,...['条目','行为','隔离编译','游戏实测'].map(text=>h('th',{key:text,scope:'col'},text)))),
        h('tbody',null,rows.map(row=>h('tr',{key:row.id},
          h('th',{scope:'row'},h('small',null,names[row.kind]||row.kind),
            btn('查看联动 · '+row.name,()=>choose(row.id),'tiny',{'aria-pressed':id===row.id})),
          h('td',null,h('strong',null,row.status),row.reason&&hint(row.reason)),
          h('td',null,row.compiled?'通过':proposal.compileStatus==='failed'?'组内失败':'未验证'),
          h('td',null,row.played?'已实测':'未实测')))))),
      selected&&h('section',{className:'batch-section'},
        h('strong',null,selected.name+' · '+changes.length+' 个关联文件'),
        selected.excerpt&&h('p',null,selected.excerpt),
        ...(selected.fields||[]).map(({label,value},i)=>h('p',{key:i},h('b',null,label+'　'),String(value))),
        rules.length>0&&h('details',{className:'impl-material',open:true},
          h('summary',null,'本项行为依据 · '+rules.length+' 条'),h('pre',null,rules.join('\n'))),
        hint('联动条目 · '+items.map(i=>i.name).join('、')),
        hint('仅筛选预览。正式写入包含所有阶段的文件。'))),
    ...changes.map(change=>h('section',{className:'batch-section',key:change.file},
      hint(items.filter(i=>i.files.includes(change.file)).map(i=>i.name).join('、')+' · 仅预览'),
      h('div',{className:'impl-info'},h('strong',null,change.file),
        !change.creating&&ctx?.openFile&&btn('打开原文件',()=>ctx.openFile(change.file),'tiny')),
      h(ImplementationDiff,{proposal:change}))))
}

export function groupRequest({action,job,row}){
  if(action==='apply'&&job?.status==='ready'&&job.proposal.canApply===true&&job.jobId&&job.proposal.digest)
    return {jobId:job.jobId,digest:job.proposal.digest,confirm:true}
  if(action==='undo'&&row?.undoId)return {undoId:row.undoId,confirm:true}
  if(action==='recover'&&row?.groupId)return {groupId:row.groupId,confirm:true}
  throw Error('无法核对联动组，请重新读取。')
}

const nonempty=value=>typeof value==='string'&&!!value.trim()
const validRow=row=>nonempty(row?.groupId)&&Array.isArray(row.files)&&row.files.length&&
  row.files.every(nonempty)&&new Set(row.files).size===row.files.length
export function checkGroupHistory(value){
  const {pending,records}=value||{}
  if(!Array.isArray(records)||records.some(r=>!validRow(r)||!nonempty(r.undoId))||
    new Set(records.map(r=>r.undoId)).size!==records.length||
    pending!==null&&(!validRow(pending)||!Array.isArray(pending.blocked)||pending.blocked.some(f=>!pending.files.includes(f))))
    throw Error('无法核对历史中的联动组，请刷新历史。')
}

export function checkGroupReceipt({action,row,job},result){
  const {status,groupId,changed,blocked}=result||{}
  const files=new Set(row?.files||job.proposal.changes.map(c=>c.file))
  const success={apply:'applied',undo:'undone',recover:'recovered'}[action]
  if(groupId!==(row?.groupId||job.jobId)||![success,'rolled-back','recovery-required'].includes(status)||
    !Array.isArray(changed)||!Array.isArray(blocked)||blocked.length>0&&status!=='recovery-required'||
    [...changed,...blocked].some(file=>!files.delete(file))||
    action!=='recover'&&status===success&&files.size)
    throw Error('无法核对操作结果。')
}

const itemNames=row=>row.items?.length>0&&hint('关联条目 · '+row.items.map(i=>i.name).join('、'))
export function GroupConfirmation({target}){
  const {action,row,job}=target
  if(action!=='apply')return h(Fragment,null,
    h('strong',null,(action==='undo'?'撤销整组':'恢复中断的操作')+' · '+row.groupId),
    itemNames(row),paths(row.files),blocked(row.blocked),
    alert(action==='recover'&&row.direction==='undo'?
      '撤销曾中断。恢复将回到撤销前，可能重新创建本组已移除的文件。外部修改会保留。':
      '将按日志恢复原文件，可能移除本组新建的文件。后续修改会阻止相关文件恢复。'))
  const {plan,proposal}=job
  const names=new Map(plan.items.map(i=>[i.id,i.name]))
  const risks=proposal.coverage?.filter(r=>r.body!=='changed')||[]
  return h(Fragment,null,
    h('strong',null,'正式写入 · '+plan.stages.length+' 个阶段合为一组，共 '+proposal.changes.length+' 个文件'),
    hint('包含条目 · '+plan.groups.flat().map(id=>names.get(id)||id).join('、')),
    plan.repairIssue&&hint('本组写入后，关联的测试反馈将进入待复测。'),
    paths(proposal.changes.map(c=>(c.creating?'新建':'修改')+'　'+c.file)),
    plan.missing.length>0&&alert('未包含的依赖 · '+plan.missing.map(id=>names.get(id)||id).join('、')),
    ...plan.blocked.map(({id,reason})=>alert('跳过 '+(names.get(id)||id)+' · '+reason)),
    ...risks.map(row=>alert(row.name+' · '+row.status+' · '+row.reason)),
    proposal.compileStatus!=='passed'&&alert('未完成隔离编译。'+proposal.diagnostics.join('\n')),
    alert('写入将更改工程源码，撤销按整组执行。游戏表现尚未实测，请在写入后重新编译并验证。'))
}

export function GroupHistory({history,ask,disabled}){
  const {pending,records}=history
  function item(row,recover){
    return h('section',{className:'batch-section',key:row.groupId},
      h('strong',null,(recover?'中断待恢复':'联动组')+' · '+row.groupId),
      row.time&&hint('写入时间 · '+stamp(row.time)),itemNames(row),paths(row.files),blocked(row.blocked),
      btn(recover?'核对恢复':'核对撤销',()=>ask({action:recover?'recover':'undo',row}),'tiny',{disabled}))
  }
  return h(Fragment,null,h('strong',null,'当前工程的写入历史'),
    pending&&item(pending,true),
    pending?hint('请先处理未完成的恢复，再撤销其他联动组。'):
      records.length?records.map(r=>item(r,false)):hint('暂无可撤销的联动组。'))
}

const statuses={applied:'已写入整组',undone:'已撤销整组','rolled-back':'操作失败，已回滚',
  'recovery-required':'需要恢复',recovered:'已恢复'}
export function GroupReceipt({result}){
  return h(Fragment,null,h('strong',{role:'status'},statuses[result.status]+' · '+result.groupId),
    result.changed.length>0&&paths(result.changed),blocked(result.blocked),
    result.retest&&hint('关联问题已转为待复测。请在「验证 → 游戏测试与反馈」完成正常与边界情境。'),
    result.refreshWarning&&alert(result.refreshWarning),
    result.status==='recovery-required'?alert('请进入写入历史核对并恢复。'):
      hint('关闭后会重新扫描工程。请重新编译并验证游戏表现。'))
}
