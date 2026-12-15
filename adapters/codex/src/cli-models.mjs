import {lstat,readFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import path from 'node:path'
import {cliModelLabel,effortLabels} from './shell/recognition-options.mjs'
import {AiRunnerError} from './ai-contract.mjs'

// CLI-owned catalogue only. Never read account configuration, credentials,
// or the independent Desktop model list. Only expose model and effort labels.
export async function cliModels(home=process.env.CODEX_HOME||path.join(homedir(),'.codex')){
  try{
    if(!path.isAbsolute(home))return []
    const file=path.join(home,'models_cache.json'),st=await lstat(file)
    if(!st.isFile()||st.nlink!==1||st.size>16*1024*1024)return []
    const {models}=JSON.parse(await readFile(file,'utf8'))
    const result=new Map()
    for(const m of models){
      const id=m?.slug
      if(m?.visibility!=='list'||m.hidden===true||typeof id!=='string'||
        !/^gpt-[a-z0-9][a-z0-9.-]{0,78}$/.test(id)||!Array.isArray(m.supported_reasoning_levels))continue
      const efforts=Object.keys(effortLabels).filter(k=>k!=='persistent'&&m.supported_reasoning_levels.some(r=>r?.effort===k))
      if(efforts.length)result.set(id,{id,label:cliModelLabel(id),efforts})
    }
    return [...result.values()]
  }catch{return []}
}
export async function checkCliChoice({model,effort},list=cliModels){
  const rows=await list()
  if(!rows.length)return
  const row=rows.find(m=>m.id===model)
  if(!row||!row.efforts.includes(effort)){
    const error=new AiRunnerError(!row?'当前 CLI 模型列表没有所选模型，请刷新并重新选择。':'该 CLI 模型不支持所选强度，请重新选择。')
    error.reason=row?'unsupportedEffort':'modelNotFound'
    throw error
  }
}
