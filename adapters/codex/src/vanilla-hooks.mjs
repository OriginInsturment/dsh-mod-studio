// Titles select entry points only. Every step and link comes from the supplied source.
const common=new Map(Object.entries({
  'CardModel.OnPlayWrapper':'打牌',
  'CardModel.GeneratePlayCount':'出牌次数',
  'CardModel.CanPlay':'出牌判定',
  'AttackCommand.Execute':'攻击',
  'CreatureCmd.Damage':'伤害结算',
  'CreatureCmd.GainBlock':'获得格挡',
  'CombatManager.StartCombatInternal':'战斗开始',
  'CombatManager.StartTurn':'回合开始',
  'CombatManager.SetupPlayerTurn':'玩家回合准备',
  'CombatManager.RunAutoPrePlayPhase':'出牌前阶段',
  'CombatManager.EndPlayerTurnPhaseOneInternal':'玩家回合结束第一阶段',
  'CombatManager.EndPlayerTurnPhaseTwoInternal':'玩家回合结束第二阶段',
  'CombatManager.EndEnemyTurnInternal':'敌方回合结束',
  'CombatManager.EndCombatInternal':'战斗结束',
  'CardPileCmd.DrawInternal':'抽牌',
  'CardPileCmd.Shuffle':'洗牌'
}))
const intermediate=new Map([
  ['CardModel.OnPlayWrapper',['GeneratePlayCount','OnPlay','Enchantment.OnPlay','affliction.OnPlay']],
  ['AttackCommand.Execute',['CreatureCmd.Damage']],
  ['CombatManager.StartTurn',['SetupPlayerTurn','RunAutoPrePlayPhase']],
  ['CombatManager.SetupPlayerTurn',['CardPileCmd.Draw']]
])

// A lightweight scanner for decompiled C#. Keep the original 1-based line numbers.
// Comments and quoted text are consumed before punctuation is interpreted.
function lex(source){
  const tokens=[],lines=[]
  const pattern=/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"""[\s\S]*?(?:"""|$)|@"(?:[^"]|"")*"|"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'|\w+|=>|&&|\|\||\?\?|\?\.|[^\s]/g
  let line=1,next=source.indexOf('\n')
  for(const match of source.matchAll(pattern)){
    while(next!==-1 && next<match.index){
      line++
      next=source.indexOf('\n',next+1)
    }
    const word=match[0]
    if(word.startsWith('//') || word.startsWith('/*'))continue
    tokens.push(/^[@'"]/.test(word)?'#':word)
    lines.push(line)
  }
  return {tokens,lines}
}

function declaration(header){
  // Skip attribute arguments and tuple return types before the parameter list.
  const first=header.findIndex(t=>/^(public|internal|protected|private)$/.test(t))
  if(first<0)return
  header=header.slice(first)
  if(header.some(t=>/^(class|interface|enum|struct|record)$/.test(t)))return
  const open=header.findIndex((t,i)=>t==='(' && /^(?:\w+|>)$/.test(header[i-1]) && !/^(public|internal|protected|private|static|async|override|virtual)$/.test(header[i-1]))
  if(header.slice(0,open<0?header.length:open).includes('='))return
  let end=open<0?header.length:open
  if(header[end-1]==='>'){
    let depth=1
    for(end--;end>0 && depth;){
      const t=header[--end]
      if(t==='<')depth--
      if(t==='>')depth++
    }
  }
  const name=header[end-1]
  if(name && /^\w+$/.test(name))return {name,method:open>=0,exposed:header.includes('public') && header.includes('static'),async:header.includes('async') || header.includes('Task')}
}

function scan({path,text}){
  const owner=path.split('/').at(-1).replace(/\.cs$/i,'')
  const {tokens:t,lines}=lex(text)
  const members=[],stack=[]
  let start=0,member=null,conditional=false,loop=false,arrow=false,parens=0
  for(let i=0;i<t.length;i++){
    const word=t[i]
    if(word==='(')parens++
    if(word===')')parens--
    if(word==='{' || (word==='=>' && !member && !parens)){
      if(word==='{')stack.push({member,conditional,loop})
      const decl=!member && declaration(t.slice(start,i))
      if(decl){
        member={...decl,owner,path,line:lines[start],key:owner+'.'+decl.name,events:[]}
        members.push(member)
        arrow=word==='=>'
      }else{
        const header=t.slice(start,i)
        conditional ||= header.some(x=>/^(if|else|switch|catch)$/.test(x))
        loop ||= header.some(x=>/^(for|foreach|while|do)$/.test(x))
      }
      start=i+1
      continue
    }
    if(word==='}' || (word===';' && !parens)){
      if(word==='}'){
        const scope=stack.pop()
        if(scope)({member,conditional,loop}=scope)
      }else if(arrow){
        member=null
        arrow=false
      }
      start=i+1
      continue
    }
    if(member?.name==='IterateCombatHookListeners' && word==='IsOverOrEnding'){
      member.events.push({kind:'listener',path,line:lines[i],label:'检查 · IsOverOrEnding'})
    }
    if(t[i+1]!=='(' || !/^\w+$/.test(word))continue
    const receiver=t[i-1]==='.' || t[i-1]==='?.'?t[i-2]:''
    const target=receiver?receiver+'.'+word:word
    let kind=''
    if(receiver==='Hook')kind='call'
    else if(!member)continue
    else if(owner==='Hook'){
      if(!receiver && word!==member.name && /^(?:Modify|Should|Before|After|TryModify)/.test(word))kind='helper'
      else if(receiver && /^(?:Before|After|Should|Modify|TryModify|Enchant)[A-Z]/.test(word))kind='dispatch'
      else if(word==='IterateCombatHookListeners' || word==='IterateHookListeners')kind='iterator'
      else if(target==='Task.WhenAll' || word==='AssignTaskAndWaitForPauseOrCompletion')kind='wait'
    }else if(member.name==='IterateHookListeners' && /^(Add|AddRange|IterateAllRunStateSubscribers|IterateHookListeners|Contains)$/.test(word)){
      kind='listener'
    }else if(intermediate.get(member.key)?.includes(target))kind='step'
    if(!kind)continue
    const prefix=t.slice(Math.max(start,i-96),i)
    const flags=[]
    if(conditional || prefix.some(v=>/^(if|else|switch|case|&&|\|\||\?|\?\?)$/.test(v)))flags.push('条件')
    if(loop || prefix.some(v=>/^(foreach|for|while)$/.test(v)))flags.push('循环')
    if(t[i-(receiver?3:1)]==='await')flags.push('await')
    else if(prefix.includes('Task'))flags.push('Task')
    const args=t.slice(i+2,i+66)
    const phase=args.findIndex(x=>x==='HpLossHookPhase' || x==='ModifyDamageHookType')
    const end=args.findIndex(x=>x===';' || x==='{')
    if(phase>=0 && (end<0 || phase<end))flags.push(args.slice(phase,phase+3).join(''))
    let label=target
    if(kind==='listener' && /^Add/.test(word)){
      const close=args.findIndex(x=>x===')' || x==='(')
      label='加入 '+args.slice(0,close<0?1:close).join('').replace(/\.Where$/,'').slice(0,64)
    }
    const event={kind,name:word,path,line:lines[i],label:[...flags,label].join(' · ')}
    if(member)member.events.push(event)
    else members.push({owner,path,line:lines[i],key:owner+'（未定位成员）',events:[event]})
  }
  return members
}

function link({path,line},label){
  return {path,line,label}
}
function row(member,group,name,detail,links){
  const {path,line,key}=member
  return {id:group+'/'+path+'#'+line+'/'+key,name,group,detail,path,line,links}
}
function stage(name){
  if(name.startsWith('Before'))return '前置'
  if(name.startsWith('After'))return '后置'
  if(name.startsWith('Should'))return '判定'
  return '修正'
}

export function indexHooks(files){
  const rows=[],warnings=['静态源码顺序。条件、循环、提前返回及异步等待会改变实际触发次数与完成顺序。仅识别显式调用，未解析别名、反射或 Mod 补丁。']
  const stats={definitions:0,calls:0,flows:0,dispatches:0,listeners:0,unresolved:0}
  const members=files.filter(f=>/\.cs$/i.test(f.path) &&
    (/\bHook\b/.test(f.text) || /(?:^|\/)(?:AbstractModel|CombatState|RunState)\.cs$/.test(f.path)))
    .sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0).flatMap(scan)
  const hooks=members.filter(m=>m.owner==='Hook' && m.method)
  const byName=new Map(hooks.map(m=>[m.name,m]))
  const model=new Map(members.filter(m=>m.owner==='AbstractModel' && m.method).map(m=>[m.name,m]))
  const callers=new Map(),flows=[],listeners=new Map()
  for(const member of members){
    const steps=member.events.filter(e=>e.kind==='call' || e.kind==='step')
    const calls=steps.filter(e=>e.kind==='call')
    if(calls.length){
      stats.calls+=calls.length
      for(const e of calls){
        if(!byName.has(e.name))stats.unresolved++
        if(!callers.has(e.name))callers.set(e.name,[])
        callers.get(e.name).push(link(e,'调用 · '+member.key+' · '+e.label))
      }
      const title=common.get(member.key)
      flows.push(row(member,title?'常用流程':'调用流程',title?title+' · '+member.key:member.key,
        '源码顺序 · '+calls.length+' 处 Hook 调用'+(member.async?' · 异步方法':''),
        steps.map((e,i)=>link(e,(i+1)+' · '+e.label))))
    }
    if(member.method && (member.name==='IterateHookListeners' || member.name==='IterateCombatHookListeners')){
      const points=member.events.filter(e=>e.kind==='listener' || e.kind==='iterator')
      listeners.set(member.owner,member)
      rows.push(row(member,'监听器顺序',member.key,'按源码列出监听器收集与筛选位置，实际对象取决于局内状态。',points.map(e=>link(e,e.label))))
    }
  }
  stats.listeners=listeners.size
  stats.flows=flows.length
  const priority=[...common.values()]
  const rank=r=>r.group==='常用流程'?priority.indexOf(r.name.split(' · ')[0]):priority.length
  rows.unshift(...flows.sort((a,b)=>rank(a)-rank(b)))
  for(const hook of hooks.filter(m=>m.exposed)){
    stats.definitions++
    const callbacks=new Set(),links=[],references=new Map(),sites=callers.get(hook.name)??[]
    let count=0
    function append(member){
      for(const e of member.events){
        if(e.kind==='iterator'){
          const owner=e.name==='IterateCombatHookListeners'?'Hook':/runState\./.test(e.label)?'RunState':'CombatState'
          if(listeners.has(owner))references.set(owner,link(listeners.get(owner),'监听器 · '+listeners.get(owner).key))
          if(owner==='Hook' && listeners.has('CombatState'))references.set('CombatState',link(listeners.get('CombatState'),'监听器 · CombatState.IterateHookListeners'))
        }else if(e.kind==='dispatch'){
          callbacks.add(e.name)
          count++
          links.push(link(e,'分发 · '+e.label))
          if(model.has(e.name))references.set(e.name,link(model.get(e.name),'回调 · AbstractModel.'+e.name))
        }else if(e.kind==='wait')links.push(link(e,'等待 · '+e.label))
        else if(e.kind==='helper')links.push(link(e,'转调 · '+e.label))
      }
    }
    append(hook)
    const helpers=new Set(hook.events.filter(e=>e.kind==='helper').map(e=>byName.get(e.name)))
    for(const helper of helpers)if(helper && !helper.exposed)append(helper)
    stats.dispatches+=count
    rows.push({...row(hook,'Hook 分发',hook.key,stage(hook.name)+(hook.async?' · 异步':'')+' · '+count+' 处分发 · '+sites.length+' 处显式调用',
      [...links,...references.values(),...sites]),callbacks:[...callbacks]})
  }
  if(!stats.definitions || stats.unresolved)warnings.push('未匹配到 Hook 定义的调用有 '+stats.unresolved+' 处，请核对 Hook.cs 和源码范围。')
  return {rows,stats,warnings}
}
