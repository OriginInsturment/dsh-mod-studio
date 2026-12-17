import {casesOf,matchesCase} from './verification-cases.mjs'
import {groupScope,scores,defaultsFor,plannedFields} from './group-progress.mjs'
import {useEffect,useState,Fragment} from 'react'
import {h,row,btn,hint,input,select} from './design-ui.mjs'

export function linkedPlan(lib,id){
 const byId=new Map(lib.items.map(x=>[x.id,x]))
 const stages=[],seen=new Set(),stack=new Set(),cycles=new Set()
 function visit(key){
  if(stack.has(key)){cycles.add(key);return}
  if(seen.has(key)||!byId.has(key))return
  stack.add(key)
  const deps=lib.edges.filter(e=>e.from===key&&e.kind==='依赖').map(e=>e.to)
  for(const next of deps)visit(next)
  stack.delete(key);seen.add(key)
  const x=byId.get(key)
  const files=[...new Set(x.rules.flatMap(r=>[r,...r.extraBindings||[]]).map(b=>b.file).filter(Boolean))]
  stages.push({x,files,deps})
 }
 const group=id?.groupId
 const scope=group?groupScope(lib,group,!!id.direct):[]
 if(group)for(const {x} of scope)visit(x.id)
 else visit(id)
 if(group){
  const writable=new Set(scope.filter(s=>!s.readonly).map(s=>s.x.id))
  for(const stage of stages)stage.readonly=!writable.has(stage.x.id)
 }
 return {stages,cycles}
}
const levels=['设计完整性','声明与绑定','隔离编译','游戏加载','玩法行为']
const time=at=>at?new Date(at).toLocaleString('zh-CN',{hour12:false}):'暂无时间'
function VerifyBody({ctx,data,reload,act,initial,busy,close}){
 const [target,choose]=useState(initial?.itemId||initial),[rid,ruleId]=useState(initial?.ruleId||''),[level,layer]=useState('1'),[result,outcome]=useState('通过'),[text,note]=useState('')
 const [proof,update]=useState({game:'',dll:'',log:'',confirm:false})
 const [selectedCase,chooseCase]=useState('')
 const [reason,review]=useState('')
 const [origin,pin]=useState(data.token)
 useEffect(()=>{if(!reason&&!text&&!proof.game&&!proof.dll&&!proof.log&&!proof.confirm)pin(data.token)},[data.token])
 const reset=()=>{pin(data.token);note('');review('');update({game:'',dll:'',log:'',confirm:false})}
 const item=data.items.find(x=>x.id===target)||data.items[0]
 const rule=item?.rules.find(x=>x.id===rid)||item?.rules[0]
 if(origin!==data.token&&(reason||text||proof.log||proof.game||proof.dll||proof.confirm))return h(Fragment,null,
  h('p',{role:'alert'},'验证目标或依据已变化，旧输入未提交。请先复制所需记录，再重新核对。'),
  h('pre',null,[text,reason,proof.game,proof.dll,proof.log].join('\n')),btn('清空旧输入并重新核对',reset))
 if(!item)return hint('当前没有机制对象。请先创建对象及细则。')
 const events=data.history.filter(x=>x.ruleId===rule?.id&&x.itemId===item.id)
 const cases=casesOf(rule)
 const scenario=cases.find(c=>c.id===selectedCase)||cases[0]
 const latest=n=>events.find(x=>x.layer===n&&(n!==5||scenario&&matchesCase(x,scenario)))
 const conflictRun=level==='5'&&latest(5)?.disagreement&&!latest(5).stale?latest(5):null
 function summary(n){
   const run=latest(n)
   if(!run)return '未执行'
   const invalid=events.slice(0,events.indexOf(run)).some(x=>x.layer<n)
   return run.stale||invalid?'待重验':run.disagreement?'结论冲突':run.outcome
 }
 const names=data.items.map(x=>x.id)
 const controls=row(select('机制条目',item.id,names,v=>{choose(v);ruleId('');reset()},v=>data.items.find(x=>x.id===v).name),rule&&select('细则',rule.id,item.rules.map(x=>x.id),v=>{ruleId(v);reset()},v=>item.rules.find(x=>x.id===v).name))
 if(!rule)return h(Fragment,null,controls,hint('未拆分细则，无用例覆盖。'))
 const checks=[item.needsSourceReview||item.sources.some(s=>s.stale)?'来源待核对':rule.text&&rule.test?'规则及验收条件已填写':'缺少验收条件',!rule.file?'未绑定':rule.invalidBinding?'绑定失效':'已定位 '+rule.file,
 data.compile?.passed?'编译产物已核对 · '+time(data.compile.at):data.compile?.reason||'未执行',
 data.compile?.loadReason||'需导入当前版本的加载成功行','核对输入、实际效果与触发次数']
 const previous=levels.slice(0,+level-1).some((_,i)=>summary(i+1)!=='通过')
 const block=conflictRun&&(!reason.trim()||!['通过','失败'].includes(result))?'请核对冲突记录，输入复核理由，选择重测通过或失败。':level==='5'&&!scenario?'请先在实现细则中设置适用用例。':result!=='通过'?'':item.fieldIssue||rule.syncRequired?'请先在机制管理中处理字段问题，核对代码并确认细则已同步。':previous?'前置层未通过或已过期，请先复验。':+level>=3&&!data.compile?.passed?checks[2]:+level>=4&&data.compile?.loadReason?data.compile.loadReason:''
 const manual=level==='4'&&result==='通过'
 const complete=proof.confirm&&proof.dll===data.compile?.dll&&proof.game.trim()&&proof.log.trim()
 const summaryRow=scores([{...item,rules:[rule]}],data.history).details[0]
 return h(Fragment,null,controls,
  h('div',{className:'b2-note'},'当前细则 · '+summaryRow.status+'　人工报告 · '+(rule.result||'未验证')+'　分层通过 · '+(summaryRow.verified?'是':'否'),
   rule.note&&h('p',null,'人工依据 · '+rule.note),
   summaryRow.conflict&&h('p',{role:'alert'},'存在相反结论，暂停计入通过。请查看历史，复核冲突用例或纠正人工报告。')),
  h('div',{className:'b2-note'},rule.text,h('p',null,'验收 · '+rule.test)),
  h('div',{className:'b2-note'},'玩法用例通过 · '+summaryRow.casePass+' / '+summaryRow.caseTotal,
   scenario?.id&&select('当前玩法用例',scenario.id,cases.map(c=>c.id),v=>{chooseCase(v);reset()},v=>cases.find(c=>c.id===v).name),
   scenario?.id&&h('p',null,'步骤 · '+scenario.steps+'　输入 · '+scenario.input+'　期望 · '+scenario.expected),
   ...rule.cases?.filter(c=>c.excluded).map(c=>h('p',{key:c.id},c.name+' · 已排除 · '+c.reason+' · '+c.author))||[]),
  h('table',null,h('tbody',null,...levels.map((l,i)=>h('tr',{key:l},
   h('td',null,btn('L'+(i+1)+' '+l,()=>{layer(String(i+1));reset()},level===String(i+1))),h('td',null,checks[i]),h('td',null,summary(i+1)))))),
  hint('左侧为检查层，中央为实时索引或参考信息，右侧只记录当前轮人工结果。记录不会自动编译、部署或启动游戏。'),
  +level>=3&&data.compile?.dll&&h('p',{style:{overflowWrap:'anywhere'}},data.compile.modId+' · '+data.compile.version+' · DLL SHA-256 '+data.compile.dll),
  conflictRun&&h(Fragment,null,hint('待复核 · '+conflictRun.note+' / '+events.find(e=>e.operationId===conflictRun.disagreement)?.note),input('复核理由',reason,review,{rows:2,maxLength:2000})),
  block&&hint(block),
  manual&&!block&&h(Fragment,null,
    hint('人工核对。请从实际测试包取得 DLL SHA-256，粘贴同时含 Mod ID、版本与加载成功标记的原始日志行。不满足条件时请记录阻塞。'),
    input('实测游戏版本',proof.game,game=>update({...proof,game}),{maxLength:100}),
    input('实测 DLL SHA-256',proof.dll,dll=>update({...proof,dll:dll.trim().toLowerCase()})),
    input('本次加载日志',proof.log,log=>update({...proof,log}),{rows:3,maxLength:8000}),
    h('label',null,h('input',{type:'checkbox',checked:proof.confirm,onChange:e=>update({...proof,confirm:e.target.checked})}),' 已核实日志来自本次测试包')),
  row(select('本次人工观察 · L'+level,result,['通过','失败','阻塞','取消'],outcome),
   btn('保存本层记录',()=>act(async()=>{
     await ctx.api('b2-round-write',{projectRoot:ctx.state.root,itemId:item.id,ruleId:rule.id,token:data.token,operationId:crypto.randomUUID(),layer:+level,...(conflictRun?{review:{operationId:conflictRun.operationId,reason}}:{}),...(level==='5'?{caseId:scenario.id}:{}),note:text,outcome:result,...(manual?{loading:proof}:{})})
     reset();await reload()
   }),true,busy||!text.trim()||!!block||manual&&!complete),btn('工程编译与实测入口',()=>{close();ctx.navigate('verify')})),
  input('输入、观察值、日志位置及版本',text,note,{rows:3,maxLength:4000}),
  h('h3',null,'本细则历史 · '+events.length),...events.map(e=>h('details',{key:e.operationId},h('summary',null,'L'+e.layer+' · '+(e.scenario?.name?e.scenario.name+' · ':'')+e.outcome+' · '+time(e.at)+(e.stale?' · 旧版本':'')),h('p',null,e.note),e.review&&h('p',null,'复核理由 · '+e.review.reason),e.scenario?.id&&h('p',null,[e.scenario.steps,e.scenario.input,e.scenario.expected].join(' · ')),hint(e.operationId),e.dll&&h('p',{style:{overflowWrap:'anywhere'}},'DLL · '+e.dll),e.loading&&h('pre',null,'游戏版本 '+e.loading.game+'\n'+e.loading.log))))
}

function PlanBody({ctx,data,initial,act,busy,close}){
 const {stages,cycles}=linkedPlan(data.library,initial)
 const [omit,skip]=useState([]),[instructions,edit]=useState('')
 const [initialRevision,reset]=useState(data.revision)
 if(initialRevision!==data.revision)return h(Fragment,null,h('p',{role:'alert'},'设计或代码已改变，先核对原输入。'),h('pre',null,instructions),btn('重建计划',()=>{skip([]);edit('');reset(data.revision)}))
 const chosen=stages.filter(x=>!x.readonly&&!omit.includes(x.x.id))
 const group=initial?.groupId&&data.library.groups.find(g=>g.id===initial.groupId)
 const refs=stages.filter(x=>x.readonly)
 const shared=(key,values)=>values.some(v=>refs.some(ref=>ref[key].includes(v)))
 const disallowed=new Set(refs.flatMap(({x})=>x.sources.map(s=>s.designId).filter(Boolean)))
 const selected=[...new Set(chosen.flatMap(({x})=>x.sources.map(s=>s.designId).filter(Boolean)))]
 const fields=new Map(stages.map(({x})=>[x.id,plannedFields(data.library,x)]))
 const unresolved=chosen.filter(({x,deps})=>fields.get(x.id).error||deps.some(k=>omit.includes(k))||x.needsSourceReview||x.sources.some(s=>s.stale)||x.rules.some(r=>r.invalidBinding)||!x.sources.some(s=>s.designId))
 const files=[...new Set(chosen.flatMap(x=>x.files))]
 const blockers=chosen.filter(({x})=>data.candidates.some(c=>!c.bound&&!c.ignored&&c.name===x.name&&c.text!==x.text))
 const overlap=shared('files',files)||selected.some(k=>disallowed.has(k))
 const missing=overlap||!chosen.length||(!group&&!chosen.some(y=>y.x.id===initial))||unresolved.length||blockers.length
 const describe=x=>{
  const d=defaultsFor(data.library.groups||[],x.primaryGroupId)
  return [d.directory&&'建议目录 '+d.directory,d.namespace&&'建议声明 '+d.namespace,...d.shared.map(g=>g.name+' · '+g.text)].filter(Boolean)
 }
 const requirements=chosen.map(({x})=>[x.name,x.text,...describe(x),...fields.get(x.id).values,...x.rules.map(r=>r.name+' · '+r.text+' · '+r.test)].join('\n')).join('\n\n')+'\n'+instructions
 return h(Fragment,null,
  group&&h('h3',null,group.name+' · '+(initial.direct?'直接成员':'含下级')+' · 可写候选 '+chosen.length+' / 只读 '+refs.length),
  overlap&&h('p',{role:'alert'},'与只读依赖共用文件或来源，不能整组提交。请先拆分核对。'),
  hint('沿已确认的“依赖”关系列出先决条目。仅预览，确认材料后才会启动实现任务。'),
  ...stages.map(({x,files,deps,readonly},i)=>h('div',{className:'b2-note',key:x.id},
    row(h('label',null,h('input',{type:'checkbox',disabled:!!readonly,checked:!readonly&&!omit.includes(x.id),onChange:e=>skip(e.target.checked?omit.filter(k=>k!==x.id):[...omit,x.id])}),' '+(i+1)+' · '+x.name+(readonly?' · 只读参考':'')),
     hint(x.rules.length+' 条细则 · '+x.sources.length+' 个来源'),btn('查看机制',()=>{close();ctx.navigate('mechanisms',{id:x.id})})),
    deps.length>0&&hint('前置项 · '+deps.map(d=>stages.find(k=>k.x.id===d)?.x.name).join('、')),
    row(...files.map(f=>btn(f,()=>ctx.navigate('code',{file:f,returnTo:'mechanisms',returnId:x.id}),false,false,{key:f}))),
    unresolved.some(y=>y.x===x)&&h('p',{role:'alert'},fields.get(x.id).error||'请补齐依赖、有效绑定和已采纳设计来源。'),
    blockers.some(y=>y.x===x)&&h('p',{role:'alert'},'同名资料有差异，需先复核。'))),
  !!cycles.size&&hint('存在循环依赖，保留整组核对，不据此推断游戏执行先后。'),
  input('补充实现要求',instructions,edit,{rows:2}),
  h('details',null,h('summary',null,'核对建议范围 · '+selected.length+' 个设计条目 / '+files.length+' 个绑定文件'),h('pre',null,requirements)),
  requirements.length>4000&&hint('材料超过 4000 字，请先缩小范围。'),
  row(btn('进入多文件审查',()=>act(async()=>{
    const now=await ctx.api('mechanism-library-read',{projectRoot:ctx.state.root})
    if(now.revision!==data.revision)throw Error('工程已变化，请重新生成计划。')
    ctx.navigate('code',{section:'rules',ruleItem:selected[0],batch:true,mechanismPlan:{selected,instruction:requirements,revision:data.revision}})
   }),true,!!missing||busy||requirements.length>4000),
   btn('补齐依赖',()=>skip([]),false,!omit.length)),
  hint('批次使用已采纳设计的归属与可写文件。手写且未关联的文件请在具体细则中单独核对。'))
}

export function B2Dialog({ctx,mode,initial,close}){
 const [data,set]=useState(),[busy,wait]=useState(false),[error,warn]=useState(''),[filter,search]=useState('')
 const action=mode==='verify'?'b2-round-list':mode==='history'?'b2-history':'mechanism-library-read'
 async function load(){set(await ctx.api(action,{projectRoot:ctx.state.root}))}
 async function act(fn){if(busy)return;wait(true);warn('');try{await fn()}catch(e){warn(e.message)}finally{wait(false)}}
 useEffect(()=>{act(load)},[])
 return h(ctx.Modal,{title:({verify:'机制用例 · 分层验证',plan:'实现计划 · 依赖与文件',history:'工程历史 · 本机与验证'})[mode],onClose:busy?()=>{}:close,wide:true},
  h('div',{className:'b2-panel'},
   row(hint(ctx.state.root),btn('刷新',()=>act(load),false,busy)),
   error&&h('div',{role:'alert'},error),
   data&&(mode==='plan'?h(PlanBody,{ctx,data,initial,act,busy,close}):mode==='verify'?h(VerifyBody,{ctx,data,reload:load,act,initial,busy,close}):
    h(Fragment,null,input('筛选操作、文件、时间',filter,search),
     hint('显示本机可见的源码草稿、源码恢复点、最近编译和工程内验证记录。源码撤销须在文件操作中另行确认。'),
     !data.entries.length&&hint('暂无记录。'),
     ...data.entries.filter(e=>[e.name,e.type,time(e.at)].join(' ').toLowerCase().includes(filter.toLowerCase())).map((e,i)=>h('div',{key:i,className:'b2-note'},row(h('b',null,e.type),hint(time(e.at)),e.path?btn(e.name,()=>{close();ctx.navigate('code',{file:e.path})}):e.item?btn(e.name,()=>{close();ctx.navigate('mechanisms',{id:e.item})}):e.name),hint(e.ref))),
     btn('查看 Git 提交与工作区',()=>{close();ctx.navigate('git')})))))
}
