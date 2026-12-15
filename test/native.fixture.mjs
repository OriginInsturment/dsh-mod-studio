import assert from 'node:assert/strict'
import {createNative} from '../native.mjs'
export function fixture(t){
  const calls=[],scripts=[],sessions=new Map(),providers=new Map(),parents=[]
  let n=0
  const ctx={
    agentDefaultModel:{currentSelection:()=>({provider:'demo',model:'demo1'})},
    agents:{
      async create(opts){
        const agent={id:opts.sessionId,session:{header:{cwd:opts.meta.cwd}}}
        opts.setup({tools:{restrict:({allow})=>assert.deepEqual(allow,[]),guard:()=>{}}},agent)
        parents.push(agent)
        sessions.set(agent.id,agent)
        return {agent,dispose:async()=>sessions.delete(agent.id)}
      },get:id=>sessions.get(id)
    },
    subagents:{
      registerProvider(p){providers.set(p.name,p);return ()=>providers.delete(p.name)},
      getProvider:key=>providers.get(key),
      async startActivation(opts){
        assert.equal(opts.delivery,'caller')
        assert.equal(sessions.get(opts.parent.id),opts.parent)
        const run=await providers.get(opts.provider).start(opts)
        return {childId:run.id,result:run.result.finally(()=>run.dispose()),dispose:run.dispose}
      }
    },
    workflowEngine:{
      start(spec){
        scripts.push(spec)
        assert.equal(spec.maxTotalAgents,spec.args.length)
        assert.ok(spec.script.includes('parallel('))
        const result=Promise.all(spec.args.map(async text=>{
          const run=await ctx.subagents.startActivation({parent:spec.parent,provider:spec.subagentProvider,
            delivery:'caller',signal:spec.signal,prompt:[{type:'text',text}]})
          const r=await run.result
          return r.stopReason==='completed'?r.output[0].text:null
        })).then(value=>({stopReason:'completed',agentsStarted:spec.args.length,value}))
        return {id:'workflow-'+(++n),result,async dispose(){await result}}
      }
    },
    llm:{prepareCall:async config=>({config,async *stream(input){
      assert.deepEqual(input.tools,[])
      const prompt=input.messages[0].content[0].text
      calls.push(prompt)
      if(prompt==='bad')throw Error('private failure')
      yield {type:'text-delta',index:0,text:'结果 '+prompt}
      yield {type:'finish',reason:{kind:'stop'}}
    }})}
  }
  const native=createNative(ctx)
  t.after(()=>native.close())
  const task=(prompt,engine='subagent')=>({prompt,engine,model:'demo/demo1',signal:new AbortController().signal})
  return {native,ctx,task,calls,scripts,parents,sessions,providers}
}

