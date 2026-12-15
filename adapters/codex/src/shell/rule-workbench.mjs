import {BatchImplementation} from './batch-implementation.mjs'
import {Fragment,useEffect,useMemo,useState,useRef} from 'react'
import {h,btn,hint,input,select,check} from './design-ui.mjs'
import {currentDesign,names} from './design-model.mjs'
import {auditRules,rulesForItem} from '../rule-evidence.mjs'
import {impact,dependencyIndex} from '../rule-dependencies.mjs'
import {simulate,scenarios} from './mechanism-rules.mjs'
import {GraphExplorer} from './design-network.mjs'
import {callTool} from '../client-bridge.mjs'
import {answered,canSpecify,hasInsights,linkedRules,validReview} from '../insight-handoff.mjs'
import {InsightEvidence,InsightDecision,InsightDetail,insightGraph,questionGroups} from './insight-workbench.mjs'

const labels={always:'无额外条件',unknown:'条件待核对',bothOnly:'仅明确双方成立的结果',all:'全部成立时触发',any:'任一成立时触发',reviewed:'核准交接',specified:'作者明确条件和结算'}
const reasons={'missing-document':'来源失效','revision-mismatch':'原文已变化','quote-mismatch':'引文不匹配',inferred:'推断',
  'unknown-condition':'条件未定义','description-only':'缺少动作','duplicate-rule':'规则重复',conflict:'同一依据有不同结论',
  uncovered:'可能遗漏','duplicate-name':'同类重名',alias:'别名需核对','upgrade-mismatch':'升级归属待核对'}
const keyOf=(itemId,ruleId)=>JSON.stringify([itemId,ruleId])
const lineText=rule=>rule.actions.join(' → ')||rule.cleanup||'未提取动作'
const verdict=v=>v===true?'触发':v===false?'不触发':'待核对'
export function trialLabel(key, condition){
  if(!/^(?:素材[12]|领域牌|结界牌)$/.test(key))return key
  const shared=/(?:双方|两(?:张|个|份)?素材|二者|两者|领域(?:卡?牌)?(?:与|和|及|、)结界(?:卡?牌)?)(?:都|均|同时)(?:有|拥有|具有|带有?|含有?|具备)消耗/
  return shared.test(condition.text)?key+' 带消耗':key
}
export function buildRuleIndex(w){
  const active=currentDesign(w),docs=new Map(active.docs.map(d=>[d.id,{...d,items:[]}]))
  const groups=active.items.map(item=>{
    const doc=docs.get(item.docId)
    doc.items.push(item)
    return {item,doc,rules:rulesForItem(doc,item)}
  })
  const audit=auditRules([...docs.values()],groups.flatMap(g=>g.rules))
  for(const {item,rules} of groups)if(hasInsights(item)&&!rules.some(r=>r.kind==='insight'))
    audit.push({code:'复杂规则原文已变化，请重新识别',docId:item.docId,itemId:item.id,line:item.line})
  const index=dependencyIndex(groups.map(({item,rules})=>linkedRules(item,rules)))
  return {groups,audit,...index}
}
export function ruleGraph(rule,facts){
  if(rule.kind==='insight')return insightGraph(rule)
  const nodes=[],edges=[],label=labels[rule.condition.op]
  const node=(id,label,kind,description)=>nodes.push({id,label,kind,description,line:rule.source.line})
  const edge=(from,to,label='')=>edges.push({from,to,label})
  node('start',rule.trigger||'触发时机待核对','event','第 '+rule.source.line+' 行')
  let last='start'
  if(rule.condition.op!=='always'){
    node('gate',label,'state',rule.condition.text)
    edge(last,'gate')
    node('other',['unknown','bothOnly'].includes(rule.condition.op)?'此分支待核对':'本条不触发','other','仅用于规则试算')
    edge('gate','other','未成立')
    last='gate'
  }
  const steps=rule.actions.length?rule.actions:rule.cleanup?[]:['动作待核对']
  const append=(id,title,kind,description)=>{
    node(id,title,kind,description);edge(last,id,last==='gate'?'成立':'');last=id
  }
  steps.forEach((action,i)=>append('step'+i,action,'command','动作 '+(i+1)))
  if(rule.cleanup)append('end',rule.cleanup,'state','结束与清理')
  const layers=[]
  for(const n of nodes){
    n.layer=n.id==='other'?'step0':n.id==='end'&&!steps.length?'step0':n.id
    if(!layers.some(l=>l.id===n.layer))layers.push({id:n.layer,label:n.id==='start'?'触发时机':n.id==='gate'?'判定条件':
      n.id==='other'?'分支结果':n.id==='end'?'结束与清理':n.description})
  }
  const value=simulate(rule,facts).value
  if(facts){
    const route=new Set(['start','gate'])
    if(value===false)route.add('other')
    if(value===true)for(const n of nodes)if(n.id!=='other')route.add(n.id)
    for(const n of nodes)n.active=route.has(n.id)
    for(const e of edges)e.active=route.has(e.from)&&route.has(e.to)
  }
  return {nodes,edges,lanes:[],layers}
}
export function changedScenarios(before,after){
  return scenarios(after).filter(s=>simulate(before,s.facts).value!==s.value)
}
export function RuleEvidence({doc,item,onSource}){
  const rules=rulesForItem(doc,item)
  if(!rules.length)return null
  return h('details',{className:'rw-evidence',open:rules.length>1},
    h('summary',null,'行为依据 · '+rules.length+' 条'),
    ...rules.map(r=>r.kind==='insight'?h(InsightEvidence,{rule:r,key:r.id,
      locate:(docId,line,excerpt)=>onSource({docId,name:excerpt,line,excerpt})}):h('div',{key:r.id},
      btn('第 '+r.source.line+' 行',()=>onSource({docId:item.docId,name:r.source.quote,line:r.source.line,excerpt:r.source.quote})),
      h('b',null,r.origin==='inferred'?'推断':'原文提取'),h('span',null,[r.trigger,r.condition.text,lineText(r)].filter(Boolean).join(' → ')),
      r.cleanup&&r.actions.length>0&&hint('结束时 · '+r.cleanup),
      r.dependencies.length>0&&hint('依赖 · '+r.dependencies.join('、')),
      r.assets.length>0&&hint('素材需求 · '+r.assets.join('、')))))
}

function useDecisions(ctx,w,workspaceRevision){
  const projectRoot=ctx.state.root,modId=ctx.state.project.modId
  const [data,set]=useState(null),[busy,lock]=useState(false),[message,say]=useState(''),[reload,retry]=useState(0)
  const seq=useRef(0),writing=useRef(false)
  useEffect(()=>{
    const n=++seq.current
    lock(false);set(null);say('')
    ctx.api('desktop-rules-read',{projectRoot,modId}).then(d=>{
      if(n!==seq.current)return
      if(!d?.revision||d.workspaceRevision!==workspaceRevision)throw Error('已保存设计与当前视图不同，请刷新设计。')
      set(d)
    }).catch(e=>{if(n===seq.current)say(e.message)})
    return()=>{seq.current++}
  },[projectRoot,modId,w,workspaceRevision,reload])
  async function save(changes){
    if(busy||writing.current||!data||ctx.isCurrentProject?.()===false)return false
    writing.current=true
    const n=seq.current
    lock(true);say('')
    try{
      const result=await ctx.api('desktop-rules-save',{projectRoot,modId,changes,revision:data.revision,workspaceRevision})
      if(n!==seq.current||ctx.isCurrentProject?.()===false)return false
      if(result?.workspaceRevision!==workspaceRevision||!result.revision)throw Error('未核实本次保存。')
      set(result);say('已保存 '+changes.length+' 项决定 · 仅保存在本机')
      return true
    }catch(e){if(n===seq.current)say(e.message);return false}
    finally{writing.current=false;if(n===seq.current)lock(false)}
  }
  return {data,busy,message,save,refresh:()=>retry(n=>n+1)}
}

function Material({root,name}){
  const [preview,set]=useState(null)
  useEffect(()=>{
    let live=true
    set(null)
    if(!/\.(?:png|jpe?g|webp)$/i.test(name)||/(^|[\\/])\.\.([\\/]|$)/.test(name))return
    callTool('creation_studio_image',{kind:'asset',projectRoot:root,value:name}).then(
      r=>{if(live)set(r.url||'')},()=>{if(live)set('')})
    return()=>{live=false}
  },[root,name])
  return h('div',null,preview&&h('img',{src:preview,alt:name,width:54,height:54,style:{objectFit:'contain'}}),name,
    hint(preview?'已找到素材':preview===''?'文件缺失或不可读':'素材需求 · 待核对'))
}

function Trial({rule,base,facts,onFacts}){
  const keyLabel=key=>trialLabel(key,rule.condition)
  const keys=rule.condition.keys,result=simulate(rule,facts),rows=scenarios(rule)
  const changes=changedScenarios(base,rule)
  return h('section',{className:'rw-trial'},
    h('h4',null,'情境试算'),hint('仅模拟条件，不执行游戏代码。'),
    ...keys.map(key=>check(keyLabel(key),facts[key]===true,v=>onFacts({...facts,[key]:v}),{key})),
    h('div',{className:'rw-result','data-value':String(result.value),role:'status',title:result.path.join(' → ')},
      h('b',null,verdict(result.value)),h('div',null,result.value===true?lineText(rule):result.value===false?'本条动作不执行':'不能据此判断是否执行')),
    keys.length>0&&rows.length>0&&h('details',{open:true},h('summary',null,'全部 '+rows.length+' 种组合'+(changes.length?' · '+changes.length+' 种变化':'')),
      ...rows.map(({facts:values,value},i)=>{
        const before=simulate(base,values).value
        return h('button',{type:'button',key:i,className:'rw-combination',onClick:()=>onFacts(values),
          'aria-pressed':keys.every(k=>facts[k]===values[k]),title:keys.map(k=>keyLabel(k)+(values[k]?' ✓':' ×')).join('，')},
          h('span',null,keys.map(k=>values[k]?'✓':'×').join('  ')),h('b',null,(before!==value?verdict(before)+' → ':'')+verdict(value)))
      })),
    !rows.length&&hint('超过三个条件时，可逐项勾选试算。'))
}

function Decisions({group,rule,record,draft,edit,busy,onSave,peers}){
  if(rule.kind==='insight')return h(InsightDecision,{group,rule,record,draft,edit,busy,onSave,peers})
  const original=rule.condition.op
  const options=[...new Set([original,...(rule.condition.keys.length?['all','any']:[]),...(rule.condition.keys.length===2?['bothOnly']:[])])]
  if(canSpecify(rule,group.rules))options.push('specified')
  const changed=draft.op!==(record?.op??original)||draft.note!==(record?.note??'')
  return h('section',{className:'rw-decide'},
    h('h4',null,'作者决定',record&&hint('第 '+record.revision+' 版')),
    record?.stale&&h('div',{className:'rw-warning'},'依据已变化，旧决定待重新核对。未沿用时将以当前输入替换。',h('p',null,labels[record.op],' · ',record.note||'无补充'),
      btn('沿用旧决定',()=>edit({op:record.op,note:record.note}),false,busy||!options.includes(record.op))),
    h('fieldset',{disabled:!!busy,className:'rw-form'},
      h('label',null,'条件关系',select('条件关系',draft.op,options,op=>edit({...draft,op}),op=>labels[op])),
      h('label',null,draft.op==='specified'?'明确条件、各分支结果与例外（必填）':'补充规则',input('说明需要补充的行为或例外',draft.note,note=>edit({...draft,note}),{rows:3,maxLength:1000}))),
    changed&&h('div',{className:'rw-note'},h('b',null,'修订预览'),h('p',null,labels[record?.op??original]+' → '+labels[draft.op]),
      draft.note&&h('q',null,draft.note),hint('文字补充不改变试算，保存不会写入代码。')),
    btn(record?.stale?'重新确认决定':'保存决定',()=>onSave([{itemId:group.item.id,ruleId:rule.id,...draft}]),true,busy||!!record&&!changed&&!record.stale||draft.op==='specified'&&!answered(draft.note)))
}

function stateFor(group,rule,records,drafts){
  const key=keyOf(group.item.id,rule.id),record=records.get(key)
  if(rule.kind==='insight'){
    const draft=drafts.get(key)??{op:'reviewed',note:record&&!record.stale?record.note:''}
    const status=rule.topic==='deferred'?'暂缓':drafts.has(key)?'未保存':record?.stale?'需重核':record?'已核对':'待核对'
    return {key,record,base:rule,draft,live:rule,status}
  }
  const base=record&&!record.stale?{...rule,condition:{...rule.condition,op:record.op}}:rule
  const draft=drafts.get(key)??{op:base.condition.op,note:record&&!record.stale?record.note:''}
  const live={...rule,condition:{...rule.condition,op:draft.op}}
  const status=drafts.has(key)?'未保存':record?.stale?'需重核':record?'已核对':'待核对'
  return {key,record,base,draft,live,status}
}

export function RuleWorkbench({ctx,w,workspaceRevision}){
  const index=useMemo(()=>buildRuleIndex(w),[w])
  const {groups,edges,unresolved,audit}=index
  const {data,busy,message,save,refresh}=useDecisions(ctx,w,workspaceRevision)
  const records=useMemo(()=>new Map((data?.records||[]).map(r=>[keyOf(r.itemId,r.ruleId),r])),[data])
  const [query,search]=useState(''),[pending,filter]=useState(false),[graph,toggle]=useState(false)
  const viewKey=JSON.stringify([ctx.state.root,ctx.state.project.modId,workspaceRevision])
  const cache=ctx.view?.ruleEdits?.key===viewKey?ctx.view.ruleEdits:null
  const [choice,pick]=useState(ctx.focus?.ruleItem?{id:ctx.focus.ruleItem}:cache?.choice||{id:ctx.view?.ruleItem})
  const [drafts,update]=useState(cache?.drafts||new Map()),[inputs,setInputs]=useState(cache?.inputs||new Map()),[bulk,preview]=useState(null)
  useEffect(()=>{
    if(ctx.view)ctx.view.ruleEdits={key:viewKey,choice,drafts,inputs}
  },[viewKey,choice,drafts,inputs,ctx.view])
  const [picked,mark]=useState(new Set())
  const byId=new Map(groups.map(g=>[g.item.id,g]))
  const rows=groups.flatMap(group=>group.rules.map(rule=>({group,rule,...stateFor(group,rule,records,drafts)})))
  const questions=questionGroups(rows)
  const openQuestions=questions.filter(s=>s.some(r=>r.status!=='已核对'))
  const visible=rows.filter(r=>(!pending||r.status!=='已核对')&&
    [r.group.item.name,r.rule.trigger,r.rule.source.quote,...(r.rule.insights??[]).map(i=>i.text)].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const noTarget=choice.id&&!byId.get(choice.id)?.rules.length&&!query&&!pending
  const selected=noTarget?null:visible.find(r=>choice.id===r.group.item.id&&(!choice.key||choice.key===r.key))||visible[0]
  const currentKeys=new Set(rows.map(r=>r.key))
  const retired=[...records].filter(([key,r])=>r.stale&&!currentKeys.has(key)).map(([,r])=>r)
  const needsReview=new Set(retired.map(r=>r.itemId))
  const blocked=new Set(audit.map(x=>x.ruleId))
  for(const x of [...unresolved,...audit])needsReview.add(x.itemId||x.id)
  const options=visible.filter(r=>r.status==='待核对'&&r.rule.origin==='explicit'&&
    r.rule.actions?.length&&r.rule.trigger&&['all','any','always'].includes(r.rule.condition.op)&&
    !blocked.has(r.rule.id)&&!needsReview.has(r.group.item.id))
  const chosen=rows.filter(r=>picked.has(r.key))
  const selectedReady=chosen.every(({rule,draft,group})=>rule.kind==='insight'?
    validReview(rule,draft.op,draft.note):['all','any','always'].includes(draft.op)||
      draft.op==='specified'&&answered(draft.note)&&canSpecify(rule,group.rules))
  function choose(id,key){pick({id,key});if(ctx.view)ctx.view.ruleItem=id}
  const locate=(docId,line,quote)=>ctx.navigate('design',{id:docId,line,quote})
  const go=(id,key)=>{search('');filter(false);choose(id,key)}
  const decide=async changes=>{
    if(await save(changes)){
      update(old=>{const next=new Map(old);for(const change of changes)next.delete(keyOf(change.itemId,change.ruleId));return next})
      preview(null);mark(new Set())
    }
  }
  const locked=busy||!data||ctx.busy
  const group=selected?.group,rule=selected?.rule
  const path=group?impact(edges,[group.item.id]):[]
  const upstream=edges.filter(([,to])=>to===group?.item.id).map(([id])=>id)
  const factKeys=rule?.condition?.keys||[]
  const facts=inputs.get(selected?.key)??Object.fromEntries(factKeys.map((k,i)=>[k,!i]))
  const showGraph=useMemo(()=>selected?ruleGraph(selected.live,facts):null,[selected?.key,selected?.draft.op,inputs])
  const jump=id=>{
    const g=byId.get(id)
    if(!g)return null
    return btn(g.item.name,()=>g.rules.length?go(id):ctx.navigate('design',{id:g.item.docId,section:id}),false,false,{key:id})
  }
  const issues=audit.filter(x=>!['inferred','unknown-condition'].includes(x.code))
  const uncertain=rows.filter(r=>r.live.condition?.op==='unknown'||r.live.condition?.op==='bothOnly')
  const stale=rows.filter(r=>r.status==='需重核')
  const problems=issues.length+unresolved.length+stale.length+retired.length+uncertain.length
  const list=visible.map(r=>h('div',{className:'rw-choice',key:r.key},
    h('input',{type:'checkbox',checked:picked.has(r.key),'aria-label':'选择决定 · '+r.group.item.name+' · 第 '+r.rule.source.line+' 行',
      onChange:e=>{const next=new Set(picked);if(e.target.checked)next.add(r.key);else next.delete(r.key);mark(next)}}),
    h('button',{type:'button',className:'rw-row','aria-pressed':selected===r,
    onClick:()=>choose(r.group.item.id,r.key)},
    h('span',null,names[r.group.item.kind]+' · '+r.group.item.name),
    h('strong',null,r.rule.trigger||'时机待核对'),
    h('small',null,r.status+' · 第 '+r.rule.source.line+' 行'))))
  return h('section',{className:'rw','aria-label':'机制规则复核'},
    h('div',{className:'rw-bar'},
      h('h3',null,'机制规则'),hint('已核对 '+rows.filter(r=>r.status==='已核对').length+' / '+rows.length),
      btn('规则清单',()=>toggle(false),!graph,false,{'aria-pressed':!graph}),
      btn('逻辑流程图',()=>toggle(true),graph,false,{'aria-pressed':graph}),
      h('span',{className:'sp'}),message&&(!drafts.size||!message.startsWith('已保存'))&&h('small',{role:'status'},message),
      drafts.size>0&&btn('放弃修改 · '+drafts.size,()=>update(new Map()),false,busy||!!bulk),
      h(BatchImplementation,{ctx,groups,currentId:group?.item.id,autoOpen:ctx.focus?.batch===true,chosenIds:[...new Set(chosen.map(r=>r.group.item.id))],
        disabled:locked||!!bulk||drafts.size>0}),
      btn('刷新决定',refresh,false,busy||drafts.size>0||!!bulk),
      chosen.length?btn('核对所选 · '+chosen.length,()=>preview(chosen),true,locked||!!bulk||!selectedReady,
        {title:selectedReady?'逐条预览决定':'所选项含未决条件、未答复问题或暂缓分支'}):
        btn('批量核对 · '+options.length,()=>preview(options),true,locked||!!bulk||!options.length)),
    bulk&&h('div',{className:'rw-note',role:'dialog','aria-label':'确认规则决定'},
      h('b',null,chosen.length?'将保存以下勾选项（含筛选外的已选项）。请逐条核对当前决定。':'以下明确规则将按原判定保存。只处理当前筛选内的项目。'),
      ...bulk.map(x=>h('section',{key:x.key},h('p',null,x.group.item.name+' · 第 '+x.rule.source.line+' 行 · '+labels[x.draft.op]+' · '+x.rule.source.quote,
        x.record?.stale&&' · 旧决定将被替换',x.draft.note&&' · '+x.draft.note),
        x.rule.kind==='insight'&&h(InsightDetail,{rule:x.rule,locate}))),
      btn('取消',()=>preview(null),false,busy),
      btn('确认保存 '+bulk.length+' 条',()=>decide(bulk.map(r=>({itemId:r.group.item.id,ruleId:r.rule.id,...r.draft}))),true,locked)),
    h('fieldset',{className:'rw-grid',disabled:busy||!!bulk},
      h('div',{className:'rw-list'},input('搜索机制、条目或原句',query,search,{type:'search'}),
        check('只看待核对',pending,filter),
        openQuestions.length>0&&h('details',{className:'rw-issues',open:true},h('summary',null,'玩法问题 · '+openQuestions.length),
          ...openQuestions.map(set=>btn(set.map(x=>x.group.item.name).join('、')+' · '+set[0].rule.insights[0].text,
            ()=>go(set[0].group.item.id,set[0].key),false,false,{key:set[0].key}))),
        h('details',{className:'rw-issues'},h('summary',null,'需检查 · '+problems),
          ...uncertain.map(r=>btn(r.group.item.name+' · 分支未定义',()=>go(r.group.item.id,r.key),false,false,{key:'q'+r.key})),
          ...stale.map(r=>btn(r.group.item.name+' · 决定失效',()=>go(r.group.item.id,r.key),false,false,{key:r.key})),
          ...retired.map(r=>h('p',{key:keyOf(r.itemId,r.ruleId)},'旧依据失效 · ',r.sourceRule.source.quote,' · ',labels[r.op],' · ',r.note,
            byId.has(r.itemId)&&btn('查看当前条目',()=>go(r.itemId)))),
          ...unresolved.map((x,i)=>btn(x.name+' · '+x.reason,()=>go(x.id),false,false,{key:i})),
          ...issues.map((x,i)=>btn((reasons[x.code]||x.code)+' · 第 '+x.line+' 行',()=>{
            const doc=w.docs.find(d=>d.id===x.docId);locate(x.docId,x.line,doc?.content.split(/\r?\n/)[x.line-1])
          },false,false,{key:'i'+i}))),
        ...list,!visible.length&&hint(rows.length?'没有匹配的规则。':'请先在设计文档中复核并导入条目。')),
      !selected?h('div',{className:'rw-main'},h('h3',null,noTarget?'指定条目暂无可核对的规则':'暂无可核对的规则'),
        btn('查看设计文档',()=>ctx.navigate('design',noTarget?{id:byId.get(choice.id)?.item.docId}:{}))):
      h(Fragment,null,h('div',{className:'rw-main'},
        h('div',{className:'rw-bar'},h('h3',null,group.item.name),h('span',{className:'rw-pill'},selected.status),
          hint(rule.origin==='inferred'?'推断 · 请对照原文':'原文提取'),h('span',{className:'sp'}),
          btn('定位原文',()=>locate(rule.source.docId,rule.source.line,rule.source.quote))),
        rule.kind==='insight'?h(InsightDetail,{rule,locate,graph}):
          h('blockquote',null,h('small',null,group.doc.title+' · 第 '+rule.source.line+' 行'),h('p',null,rule.source.quote)),
        graph?h(GraphExplorer,{graph:showGraph,kind:'hierarchy',fit:'width',perRow:2,label:'规则逻辑流程图',hint:'点击节点查看执行关系。'}):
          rule.kind!=='insight'&&h('ol',{className:'rw-steps'},...showGraph.nodes.filter(n=>n.id!=='other').map(n=>h('li',{key:n.id},h('b',null,n.label),hint(n.description),
            n.id==='gate'&&hint('未成立 → '+showGraph.nodes.find(x=>x.id==='other').label),
            showGraph.edges.some(e=>e.to===n.id&&e.from==='gate')&&hint('条件成立时执行')))),
        h('section',{className:'rw-impact'},h('h4',null,'影响范围'),
          upstream.length>0&&h('div',null,hint('依赖项'),...upstream.map(jump)),
          path.flat().length===1&&hint('未发现其他已关联条目。'),
          ...path.map((ids,i)=>h('div',{key:i},hint(ids.length>1?'循环关联 · 一起核对':ids.includes(group.item.id)?'当前条目':'下游 · 修改后需复核'),...ids.map(jump))),
          unresolved.filter(x=>x.id===group.item.id).map((x,i)=>h('p',{key:i,className:'rw-warning'},x.name+' · '+x.reason)),
          ...[...new Set(rule.assets??[])].map(name=>h(Material,{key:name,root:ctx.state.root,name})),
          ...(group.item.files||[]).map(f=>btn(f,()=>ctx.navigate('code',{file:f}),false,false,{key:f})))),
        h('div',{className:'rw-side'},
          h(Decisions,{group,rule,record:selected.record,draft:selected.draft,busy:locked,
            peers:questions.find(set=>set.includes(selected)),
            edit:d=>update(prev=>{
              const next=new Map(prev)
              for(const row of questions.find(set=>set.includes(selected))??[selected]){
                if(d.op===(row.base.condition?.op??'reviewed')&&d.note===(row.record&&!row.record.stale?row.record.note:''))next.delete(row.key)
                else next.set(row.key,d)
              }
              return next
            }),onSave:decide}),
          rule.kind!=='insight'&&selected.draft.op!=='specified'&&h(Trial,{rule:selected.live,base:selected.base,facts,onFacts:f=>setInputs(prev=>new Map(prev).set(selected.key,f))})))))
}
