import {maskCSharp} from './card-scan.mjs'

const fields = new Map([
  ['Type',['能力类别','PowerType',{Buff:'增益',Debuff:'减益',None:'无'}]],
  ['StackType',['叠层方式','PowerStackType',{Counter:'计数，显示数值',Single:'单层，不显示数值',None:'不显示数值'}]],
  ['InstanceType',['实例合并','PowerInstanceType',{None:'按同一能力合并',Instanced:'每次独立实例',InstancedPerApplier:'按施加者合并'}]],
  ['AllowNegative',['允许负层数','bool']],
  ['ShouldScaleInMultiplayer',['多人缩放开关','bool']],
  ['IsVisibleInternal',['内部可见开关','bool']],
  ['IsPositive',['临时效果为正','bool']],
  ['DisplayAmount',['计数显示值','int']]
])
const icons = new Map([
  ['PackedIconPath','状态图标'],['BigIconPath','大图标'],
  ['BigBetaIconPath','测试版大图候选'],['MissingIconPath','缺图占位候选']
])
const location = (item,offset) => ({path:item.path,line:item.bodyLine+(item.raw.slice(0,offset).match(/\n/g)?.length||0)})
const compact = text => text.replace(/\s+/g,' ').trim()

// Restrict matches to class members. Nested Data classes, strings and comments
// can all mention callbacks or contain braces that are unrelated to the model.
function* members(item){
  const code=maskCSharp(item.raw,true)
  const pattern=/[{}]|\b(?:public|protected|internal|private)\s+((?:(?:sealed|override|virtual|async|static|abstract)\s+)*)([\w.<>?]+)\s+(\w+)\s*(\([^()]*\)\s*)?(=>|\{)/g
  let depth=0
  for(let m;(m=pattern.exec(code));){
    if(m[0]==='{'){depth++;continue}
    if(m[0]==='}'){depth--;continue}
    const [,flags,type,name,args,start]=m
    const begin=pattern.lastIndex
    if(start==='{')depth++
    if(depth!==(start==='{'?2:1))continue
    let end=begin
    if(start==='=>'){
      end=code.indexOf(';',begin)
      if(end<0)continue
    }else{
      let level=1
      while(level&&end<code.length){
        if(code[end]==='{')level++
        if(code[end]==='}')level--
        end++
      }
      if(level)continue
      depth--
      end--
    }
    pattern.lastIndex=end+1
    yield {name,type,method:!!args,noArgs:args?.replace(/\s/g,'')==='()',override:flags.includes('override'),expr:start==='=>',
      body:code.slice(begin,end),raw:item.raw.slice(begin,end),begin,at:location(item,m.index)}
  }
}

function fieldValue(member,dict){
  const body=compact(member.body)
  const expr=member.expr?body:body.match(/^get\s*\{\s*return ([^;]+);\s*\}$/)?.[1]
  if(dict){
    const token=expr?.match(/^(\w+)\s*\.\s*(\w+)$/)
    if(token?.[1]===member.type&&Object.hasOwn(dict,token[2]))return dict[token[2]]+' ('+token[2]+')'
    const branch=body.match(/^get\s*\{\s*if\s*\(([^{};]+)\)\s*\{\s*return (\w+)\.(\w+);\s*\}\s*return (\w+)\.(\w+);\s*\}$/)
    if(branch&&branch[2]===member.type&&branch[4]===member.type&&branch[1].length<=65)
      return '条件 '+branch[1]+' 时 '+branch[3]+'，否则 '+branch[5]
  }else if(member.type==='bool'){
    if(expr==='true'||expr==='false')return expr==='true'?'是':'否'
  }else if(expr&&expr.length<=100)return expr
  return '条件或计算结果待核对 ('+member.name+')'
}

function conditionBefore(body,index){
  const prefix=compact(body.slice(0,index))
  const guard=prefix.match(/^if\s*\(([^;{}]+)\)\s*\{?\s*(?:await|return)?$/)?.[1]
  return guard&&guard.length<=72&&!/\bif\b/.test(guard)?'条件 '+guard:
    /^(?:await|return)?$/.test(prefix)?'':'触发条件待核对'
}

function addCommands(facts,item,m,overrides){
  for(const call of m.body.matchAll(/\bPowerCmd\s*\.\s*(TickDownDuration|Decrement|Remove)\s*\(\s*this\s*\)/g)){
    const condition=conditionBefore(m.body,call.index)
    const action=call[1]==='TickDownDuration'?'TickDownDuration，受跳过标记 SkipNextDurationTick 影响':call[1]
    facts.push({label:call[1]==='Remove'?'自身移除调用':'自身递减调用',
      value:[m.name,condition,action].filter(Boolean).join(' · '),...location(item,m.begin+call.index)})
    // Some powers delegate to a parameterless helper. Show the actual call
    // site separately so its guard is not conflated with the inner guard.
    if(!m.override&&m.noArgs){
      const invocation=new RegExp('(?<![.\\w])'+m.name+'\\s*\\(\\s*\\)')
      for(const caller of overrides){
        const ref=caller.body.match(invocation)
        if(ref)facts.push({label:'辅助方法调用',value:[caller.name,conditionBefore(caller.body,ref.index),m.name].filter(Boolean).join(' · '),
          ...location(item,caller.begin+ref.index)})
      }
    }
  }
}

function iconPath(m,entry){
  // Accept only the literal ImageHelper patterns in PowerModel. The paths are
  // candidates in the extracted project, not evidence of runtime loading.
  const match=m.raw.match(/^\s*ImageHelper\.GetImagePath\(\s*"([\w/.-]+)"(?:\s*\+\s*Id\.Entry\.ToLowerInvariant\(\)\s*\+\s*"(\.png|\.tres)")?\s*\)\s*$/)
  if(!match||match[1].includes('..')||match[1].startsWith('/'))return
  return 'project/images/'+match[1]+(match[2]?entry+match[2]:'')
}

export function powerProfile({declaration,bases=[],paths=new Set()}){
  const facts=[],assets=[],callbacks=[],seen=new Set()
  const entry=declaration.name.replace(/([A-Za-z0-9])(?=[A-Z])/g,'$1_').toLowerCase()
  for(const item of [declaration,...bases]){
    const list=[...members(item)]
    const overrides=list.filter(m=>m.method&&m.override&&!seen.has(m.name))
    for(const m of list){
      if(seen.has(m.name))continue
      if(m.method){
        if(item.name==='PowerModel')continue
        seen.add(m.name)
        if(m.override)callbacks.push({name:m.name,...m.at})
        addCommands(facts,item,m,overrides)
      }else if(fields.has(m.name)){
        seen.add(m.name)
        const [label,type,dict]=fields.get(m.name)
        if(m.type!==type||compact(m.body)==='get;')continue
        facts.push({label,value:fieldValue(m,dict),...m.at})
      }else if(icons.has(m.name)&&m.type==='string'&&m.expr){
        seen.add(m.name)
        const path=iconPath(m,entry)
        const label=icons.get(m.name)
        if(path)assets.push({label,key:m.name,path,exists:paths.has(path),source:m.at.path,line:m.at.line})
        else facts.push({label,value:'路径待核对',...m.at})
      }else if(m.name==='IsVisible'&&/^get\s*\{if\(Target==null\|\|LocalContext\.IsMe\(Target\)\|\|Target\.IsEnemy\)\{returnIsVisibleInternal;\}returnfalse;\}$/.test(m.body.replace(/\s/g,''))){
        facts.push({label:'可见目标',value:'无指定目标、自己或敌人时使用内部可见开关，其余隐藏',...m.at})
      }
    }
  }
  return {facts,assets,callbacks}
}
