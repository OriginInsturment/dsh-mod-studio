import {Fragment} from 'react'
import {h,btn,hint,input} from './design-ui.mjs'
import {answered,insightNames,questionKey} from '../insight-handoff.mjs'
import {Formula} from './insight-review.mjs'

export function questionGroups(rows){
  const groups=new Map()
  for(const row of rows){
    if(row.rule.topic!=='question')continue
    const key=questionKey(row.group.item,row.rule)??row.key
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(row)
  }
  return [...groups.values()]
}

export function InsightEvidence({rule,locate}){
  const lines=new Map(rule.evidence.map(s=>[s.line,s.text]))
  return h('ol',{className:'rw-steps'},...rule.insights.map(({kind,text,lines:refs,origin,target},i)=>
    h('li',{key:i},h('b',null,insightNames[kind]+(target?' · '+target:'')),h('p',null,text),
      kind==='formula'&&h(Formula,{key:rule.id+text,text}),
      hint(origin==='explicit'?'原文明示':'AI 推断'),
      ...refs.map(n=>btn('第 '+n+' 行',()=>locate(rule.source.docId,n,lines.get(n)),false,false,{key:n,title:lines.get(n)})))))
}

export function insightGraph(rule){
  const nodes=[{id:'start',layer:'start',label:rule.topic==='design'?'复杂规则':insightNames[rule.topic],
    kind:'state',description:'各项独立核对，连线不表示执行顺序。'}]
  const edges=[]
  for(const [index,{kind,text,lines,target}] of rule.insights.entries()){
    const id='insight'+index
    nodes.push({id,layer:'details',label:text,description:insightNames[kind]+' · 第 '+lines.join('、')+' 行',
      kind:kind==='question'?'other':'data',line:lines[0]})
    edges.push({from:'start',to:id,label:insightNames[kind]+(target?' · '+target:'')})
  }
  return {nodes,edges,lanes:[],layers:[{id:'start',label:'核对范围'},{id:'details',label:'设计结论'}]}
}

export function InsightDecision({group,rule,record,draft,edit,busy,onSave,peers}){
  const question=rule.topic==='question'
  if(rule.topic==='deferred')return h('p',{className:'rw-warning'},'此分支已暂缓。修改原稿并重新复核前，本项和依赖它的内容暂不发送。')
  const targets=peers??[{rule,group,record}]
  const unchanged=targets.every(x=>x.record&&!x.record.stale&&x.record.note===draft.note)
  const save=()=>onSave(targets.map(x=>({itemId:x.group.item.id,ruleId:x.rule.id,op:'reviewed',note:draft.note})))
  return h('section',{className:'rw-decide'},h('h4',null,question?'答复玩法问题':'作者决定'),
    question&&h('p',null,rule.insights[0].text),
    targets.length>1&&h('p',null,'本次统一答复 · '+targets.map(t=>t.group.item.name).join('、')),
    ...targets.filter(x=>x.record).map(x=>h('p',{key:x.rule.id,className:x.record.stale?'rw-warning':'rw-note'},
      x.group.item.name+' · 第 '+x.record.revision+' 版'+(x.record.stale?' · 依据已变化，请重新核对':''),
      x.record.note&&h('q',null,x.record.note))),
    input(question?'明确本条件下的结果，留空则暂不决定':'补充适用范围或例外（选填）',draft.note,note=>edit({...draft,note}),
      {rows:3,maxLength:1000,disabled:busy}),
    hint(question?'请填写具体结果。未答复前，本项及其依赖方暂停实现。':'请核对所有结论及来源。仅保存到本机，在实现预览中另行确认发送。'),
    btn(question?'确认答复':'核准复杂规则',save,true,busy||unchanged||question&&!answered(draft.note)))
}

export function InsightDetail({rule,locate,graph}){
  return h(Fragment,null,!graph&&h(InsightEvidence,{rule,locate}),
    h('details',null,h('summary',null,'逐句来源 · '+rule.evidence.length+' 行'),
      ...rule.evidence.map(({line,text})=>h('blockquote',{key:line},btn('第 '+line+' 行',()=>locate(rule.source.docId,line,text)),h('p',null,text)))))
}
