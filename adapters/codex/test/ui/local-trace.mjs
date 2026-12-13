import assert from 'node:assert/strict'

// Observe the real bridge, including transient model-context updates. A
// lastContext-only check could miss a prompt overwritten by routine UI state.
export async function traceLocalRecognition(page){
  const before=await page.evaluate(()=>{window.recognitionContexts=[];return window.messages||0})
  const actions=[]
  function record(request){
    if(!request.url().endsWith('/tool')||request.method()!=='POST')return
    const {action,payload}=request.postDataJSON().arguments||{}
    if(action?.startsWith('review-')||action==='ai-result')actions.push({action,payload})
  }
  page.on('request',record)
  return {
    async check(count){
      const [messages,contexts]=await page.evaluate(()=>[window.messages||0,window.recognitionContexts])
      assert.equal(messages,before,'本地识别不得发送模型消息')
      assert.deepEqual(contexts.map(context=>{
        try{return JSON.parse(context.content[0].text).action||'非状态上下文'}catch{return '非状态上下文'}
      }),[],'不允许识别流程更新模型上下文')
      const forbidden=actions.filter(({action})=>!['review-state','review-inspect'].includes(action))
      assert.deepEqual(forbidden.map(x=>x.action),[],'确认前只允许查看本地复核结果')
      const created=actions.filter(({action,payload})=>action==='review-inspect'&&!payload?.batchId)
      assert.equal(created.length,count,'一次识别只能提交一个批次')
      for(const {payload} of created){
        assert.equal(payload.local,true)
        assert.ok(Array.isArray(payload.docIds)&&payload.docIds.length)
        assert.match(payload.designDigest,/^[a-f0-9]{64}$/)
      }
      return created.at(-1)?.payload
    },
    async stop(){
      page.off('request',record)
      await page.evaluate(()=>{delete window.recognitionContexts})
    }
  }
}
