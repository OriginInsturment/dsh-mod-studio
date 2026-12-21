import {checkedScene,describeFlow,flowCase,integer,runFlow} from './flow-model.mjs'
import {distinctStatus,keyOfStatus,linkedField,statusTitle} from './flow-status.mjs'

// Keep the scene schema, not the execution context. Local counters, skipped
// steps and “stop” belong to one callback and never cross that boundary.
function nextScene({start,state}){
 const scene=Object.fromEntries(Object.keys(start).map(k=>[k,state[k]]))
 scene.initialPowers={...state.levels}
 scene.skipTicks=Object.fromEntries([...state.skip].map(key=>[key,true]))
 for(const [key,amount] of Object.entries(state.levels)){
  const attr=linkedField(key)
  if(attr)scene[attr]=typeof scene[attr]==='boolean'?amount>0:amount
 }
 return checkedScene(scene)
}

export function replayFlow(flow,scene,catalog=[],count=1){
 const total=integer(count,1,10,'连续触发次数')
 const runs=[]
 let reason='',input=scene
 while(runs.length<total){
  const run=runFlow(flow,input,catalog,runs.at(-1)?.state.resources)
  runs.push(run)
  if(runs.length===total)break
  if(run.ending){
   reason='最后一个主敌死亡，停止后续触发。'
   break
  }
  try{input=nextScene(run)}
  catch(error){
   reason='第 '+(runs.length+1)+' 次触发的输入超出试算范围。'+error.message
   break
  }
 }
 return {runs,reason}
}

export function replayCase(flow,scene,id,name,catalog=[],count=1){
 const total=integer(count,1,10,'连续触发次数')
 const original=flowCase(flow,scene,id,name,catalog)
 if(total===1)return original
 const {runs,reason}=replayFlow(flow,scene,catalog,total)
 const last=runs.at(-1)
 const {expected}=flowCase(flow,last.start,id,name,catalog,last.initialResources)
 const pending=distinctStatus(flow).filter(s=>last.state.skip.has(keyOfStatus(s))).map(statusTitle)
 const skips=pending.length?'，下次递减将跳过 '+pending.join('、'):''
 return {...original,
  steps:describeFlow(flow)+'\n按初始输入连续触发 '+total+' 次，沿用上次结算结果，每次重置临时计数。保持同一目标，不自动推进回合、洗牌或模拟触发间的其他行为。仅根据试算创建，需游戏验证。',
  expected:'试算触发 '+runs.length+' 次。末次结果为'+expected+'，可抽牌数 '+last.state.deck+skips+'。'+reason}
}
