import {useEffect,useMemo,useReducer,useRef} from 'react'

export function createEditSession(ctx,notify=()=>{},auto=true){
  const root=ctx.state?.root,records=new Map(),failed=new Map(),statuses=new Map()
  const stored=new Map()
  let current,preview,previewGuard,queue=Promise.resolve(),loading,error='',loaded=!root,clock=0
  const alive=()=>ctx.isCurrentProject?.()!==false
  const publish=(id,status)=>{
    statuses.set(id,status)
    if(alive()){ctx.publishSave?.('edit:'+id,status);notify()}
  }
  async function call(action,payload){
    const result=await ctx.api('edit-buffer-'+action,{projectRoot:root,...payload})
    if(!result?.ok)throw Error(result?.error||'草稿暂存失败')
    return result
  }
  function load(){
    if(loaded||loading)return loading||Promise.resolve()
    error=''
    loading=call('read',{includeSourceCards:true}).then(({records:items})=>{
      if(!alive())return
      if(!Array.isArray(items))throw Error('草稿读取失败')
      for(const r of items){records.set(r.id,r);stored.set(r.id,r.rev);clock=Math.max(clock,r.rev)}
      loaded=true
    }).catch(e=>{error=e.message}).finally(()=>{loading=null;if(alive())notify()})
    return loading
  }
  function enqueue(record,remove=false){
    const {id,rev}=record
    publish(id,'saving')
    queue=queue.then(async()=>{
      if(records.get(id)!==record)return
      let needPut=!remove||failed.get(id)?.needPut===true
      try{
        if(needPut){
          await call('put',{record,...(record.value?.sourceCard===true?{previousRev:stored.get(id)||0}:{})})
          stored.set(id,rev)
          needPut=false
        }
        if(remove&&records.get(id)===record){await call('remove',{id,rev});stored.delete(id)}
        if(records.get(id)!==record)return
        if(remove)records.delete(id)
        failed.delete(id)
        publish(id,remove?'idle':'saved')
      }catch(e){
        if(records.get(id)===record){failed.set(id,{record,remove,needPut,e});publish(id,'error')}
      }
    })
    return queue.then(()=>!failed.has(id))
  }
  const retry=id=>{
    const failure=failed.get(id)
    return failure?enqueue(failure.record,failure.remove):queue.then(()=>!failed.has(id))
  }
  const session={
    load,get ready(){return loading||Promise.resolve()},get loaded(){return loaded},get error(){return error},
    status:id=>statuses.get(id)||(records.has(id)?'saved':'idle'),
    list:()=>[...records.values()],
    async reloadSource(id,discard=false){
      await queue
      const prior=records.get(id)
      if(!alive()||prior?.value.sourceCard!==true)throw Error('修改稿已变化，请重新打开。')
      const {records:items}=await call('read',{includeSourceCards:true})
      if(!alive()||!Array.isArray(items)||prior!==records.get(id))throw Error('修改稿已变化，请重新打开。')
      const fresh=items.find(item=>item.id===id&&item.value?.sourceCard===true)
      if(!discard){
        if(failed.has(id)||!fresh||fresh.rev!==prior.rev)throw Error('另一窗口修改了此稿。请保留输入，核对并载入最新稿。')
        return
      }
      // Never remove another window's persisted record on a failed local save.
      failed.delete(id)
      if(fresh){
        records.set(id,fresh);stored.set(id,fresh.rev);clock=Math.max(clock,fresh.rev)
      }else{records.delete(id);stored.delete(id)}
      publish(id,fresh?'saved':'idle')
    },
    retry,
    resume(id){const r=records.get(id);if(r&&alive())ctx.navigate(r.kind,{id,section:'resume'})},
    async flush(){
      await session.ready
      if(!loaded)throw Error(error||'草稿尚未读取')
      let pending
      do{pending=queue;await pending}while(pending!==queue)
      if(failed.size)throw Error('有草稿暂存失败，请重试。')
    },
    register(controller){
      const {id,kind}=controller
      current=controller
      return {
        change(value,baseline){
          if(!alive()||!loaded||id!==JSON.stringify([kind,value.uid]))throw Error('草稿身份不匹配或尚未加载')
          const rev=clock=Math.max(Date.now(),clock+1)
          const record={id,kind,title:value.title||value.className||'未命名',rev,value:structuredClone(value),...(baseline!==undefined?{baseline}:{})}
          records.set(id,record);enqueue(record)
          return rev
        },
        retry:()=>retry(id),
        clear(rev){
          const record=records.get(id)
          if(!record||rev!==record.rev)return Promise.resolve(false)
          return enqueue(record,true).then(ok=>ok&&!records.has(id))
        },
        release(){if(current===controller)current=null}
      }
    },
    // Panel-only edits must not displace the full form's register/commit controller.
    beforePreview(check){
      previewGuard=check
      return ()=>{if(previewGuard===check)previewGuard=null}
    },
    requestPreview(focus){
      if(preview)return preview
      const active=current,check=previewGuard
      preview=Promise.resolve().then(async()=>{
        if(check){
          if(!alive()||check!==previewGuard||!await check())return
          if(!alive()||check!==previewGuard||current!==active)return
        }
        if(active?.dirty()){
          const choice=await active.choose()
          if(!alive()||active!==current||!['save','saved'].includes(choice))return
          if(choice==='save'&&!(await active.commit()))return
        }
        if(alive()&&(!current||active===current))ctx.navigate('preview',focus)
      }).finally(()=>{preview=null})
      return preview
    }
  }
  if(auto)load()
  return session
}

export function useEditBuffer(ctx){
  const [,refresh]=useReducer(x=>x+1,0)
  const latest=useRef(ctx)
  latest.current=ctx
  const root=ctx.state?.root
  const session=useMemo(()=>createEditSession({...ctx,
    navigate:(...args)=>latest.current.navigate(...args),
    publishSave:(...args)=>latest.current.publishSave?.(...args)
  },refresh,false),[root,ctx.renderedEpoch])
  useEffect(()=>{
    if(!root)return
    session.load()
    return ctx.beforeProjectChange?.('edit-buffers',session.flush)
  },[session])
  return session
}
