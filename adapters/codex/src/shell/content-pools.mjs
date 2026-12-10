import {useState} from 'react'
import {studioElement as h} from '../client-bridge.mjs'
import {inPool,pools,unknownPool} from './content-catalog.mjs'
import {segment,btn,hint,bar,input,check,select} from './content-ui.mjs'

export function protectedMembers(ctx){
  if(ctx.edits&&!ctx.edits.loaded)return new Set((ctx.drafts[ctx.tab]||[]).map(x=>x.uid))
  return new Set((ctx.edits?.list()||[]).filter(r=>r.kind===ctx.tab).map(r=>r.value.uid))
}

export function moveMembers(items,uids,pool){
  const selected=new Set(uids)
  return items.map(item=>item.uid&&selected.has(item.uid)?{...item,pool}:item)
}

export function PoolPage({ctx,rows,props,focus,showCard,directory:byName}){
  const {tab,state:{project},drafts,contentTools:tools,t}=ctx
  const protectedIds=protectedMembers(ctx)
  const list=project[pools[tab]+'s']||[],items=drafts[tab]||[]
  const names=[...byName.keys()]
  const targets=names.filter(id=>!byName.get(id)?.readOnly)
  const filters=['',...names]
  if(tab==='cards'&&rows.some(x=>inPool(x,unknownPool)))filters.push(unknownPool)
  const label=id=>id===unknownPool?'归属未识别':byName.get(id)?.label||id||'全部'
  const [pool,choose]=useState(focus?.pool||''),[query,search]=useState(''),[uids,mark]=useState([])
  const [to,target]=useState(''),[name,rename]=useState(''),[confirm,ask]=useState(''),[batch,expand]=useState(false)
  const active=byName.get(pool),busy=props.busy||ctx.busy
  const members=rows.filter(x=>inPool(x,pool))
  const shown=members.filter(x=>[x.item.title,x.item.className,...x.poolNames,...x.poolLabels].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const chosen=shown.filter(x=>x.draft&&!protectedIds.has(x.draft.uid)&&uids.includes(x.draft.uid)).map(x=>x.draft.uid)
  const reset=()=>{mark([]);ask('')}
  const disabled=busy||!chosen.length
  const locked=busy||!active||active.inferred||active.readOnly||active.unresolved||active.vanilla||active.count>0||members.length>0||
    [drafts.character,...(drafts.characters||[]),...(project.characters||[])].some(hero=>hero?.[pools[tab]]===pool)
  const apply=value=>{props.onChange(moveMembers(items,chosen,value));reset()}
  return h('div',{className:'ct-stack ct-pools'},
    h('div',{className:'bar3'},input(name,rename,{placeholder:'新池类名','aria-label':'新池类名'}),
      btn('新建池',async()=>{await props.onCreatePool(tab,name.trim());rename('')},'accent',{disabled:busy||!name.trim()}),
      btn(batch?'收起完整批量工具':'完整批量工具',()=>expand(!batch),'',{disabled:!!protectedIds.size})),
    protectedIds.size>0&&hint('含未完成草稿的成员已锁定，请先保存或取消编辑。'),
    batch&&!protectedIds.size&&h(tools.PoolsAndBatchPage,{...props,kind:tab,items,pools:list.filter(x=>!x.readOnly),onChangeItems:props.onChange,defaultPoolLabel:t('pool.default')}),
    h('div',{className:'chips3'},filters.map(id=>{
      const count=rows.filter(x=>inPool(x,id)).length
      const total=byName.get(id)?.unresolved?(count?count+'+':'未识别'):count
      return segment(label(id)+' · '+total,()=>{choose(id);reset();search('')},id===pool,id)
    })),
    pool&&!filters.includes(pool)&&hint('找不到目标池 '+label(pool)+'，请重新选择。'),
    h('section',{className:'panel'},h('div',{className:'dsec'},h('h5',null,pool?label(pool):'全部成员'),
      bar(input(query,v=>{search(v);reset()},{type:'search',placeholder:'搜索成员','aria-label':'搜索成员'}),
        pool&&pool!==unknownPool&&!active?.readOnly&&btn('删除池',()=>ask('pool'),'danger',{disabled:locked})),
      active&&hint(active.readOnly?'代码池 · 只读':active.vanilla?'原版池 · 不可删除':locked?'使用中 · 不可删除':'自定义池'),
      active?.unresolved&&hint(members.length?'部分成员未识别，请核对代码。':'成员未识别，请核对代码。'),
      !active?.readOnly&&bar(select('目标池',to,['',...targets],target,{'':'默认池'}),
        btn('移入',()=>apply(to),'accent',{disabled:disabled||!targets.includes(to)}),
        btn('移出到默认池',()=>apply(''),'',{disabled}),
        btn('删除所选预设',()=>ask('items'),'danger',{disabled})),
      confirm&&bar(h('strong',null,confirm==='pool'?'确认删除池 '+pool+'？':'确认删除所选 '+chosen.length+' 个预设？'),
        btn('取消',()=>ask('')),btn('确认删除',async()=>{
          if(confirm==='pool'){if(locked)return;await props.onDeletePool(tab,pool);choose('')}
          else if(!disabled)props.onChange(items.filter(x=>!chosen.includes(x.uid)))
          reset()
        },'danger',{disabled:confirm==='pool'?locked:disabled})),
      !shown.length&&(!active?.unresolved||members.length>0)&&hint(active&&!members.length?'当前工程未发现成员。':'没有符合条件的成员。')),
      shown.map(({id,item,draft,poolLabels})=>h('div',{className:'dsec ct-member',key:id},
        draft&&protectedIds.has(id)?h('span',null,(item.title||item.className)+' · 草稿未完成'):draft&&!active?.readOnly?check(item.title||item.className,uids.includes(id),on=>{ask('');mark(on?[...uids,id]:uids.filter(x=>x!==id))}):h('span',null,(item.title||item.className)+' · 代码只读'),
        h('code',null,item.className),h('div',null,hint(poolLabels.join('、')||'归属未识别'),
          tab==='cards'&&btn('查看卡牌',()=>showCard(id,pool),'tiny',{'aria-label':'查看卡牌 '+(item.title||item.className)}))))))
}
