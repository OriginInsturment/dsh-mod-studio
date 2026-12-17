import assert from 'node:assert/strict'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import path from 'node:path'
import {designDigest} from '../../src/shell/design-model.mjs'

export async function run({frame,page,nav,shot,fixture}){
  const button=name=>frame.getByRole('button',{name,exact:typeof name==='string'})
  const text=value=>frame.getByText(value,{exact:true})
  const work=frame.locator('.dd-work')
  const body=frame.locator('.dd-text')
  const read=async call=>(await call('project-record-read',{kind:'design',name:'workspace'})).value
  const saved=()=>frame.locator('.dd-page').getByText('已自动保存',{exact:true}).waitFor()
  const tabs=[['ancients','先古','Traveler','行商','出现条件'],['monsters','怪物','Wolf','巡林狼','行动循环'],['orbs','充能球','DawnOrb','晨光球','激发']]
  await page.setViewportSize({width:1440,height:1000})
  const empty=await fixture('empty')
  await nav('design')
  await work.locator('.paper').waitFor()
  assert.equal(await frame.locator('[data-proto="doc"] .dl>:is(.lst,.pv,.ol)').count(),3)
  assert.ok(await button('开始识别').isDisabled())
  await shot('doc-empty')
  assert.equal(await work.getByRole('button',{name:'新建文档'}).count(),1)
  assert.equal(await work.getByRole('combobox',{name:'新建文档'}).count(),0)
  await page.setViewportSize({width:440,height:620})
  await work.locator('.dd-switch').getByRole('button',{name:'目录'}).click()
  await button('新建文档').click()
  await frame.getByLabel('插入模板',{exact:true}).selectOption('卡牌')
  await body.evaluate(el=>new Promise(r=>requestAnimationFrame(()=>r())))
  assert.equal(await body.evaluate(el=>el.value.slice(0,el.selectionStart)),'## 卡牌\n### ')
  await body.pressSequentially('Scout')
  await body.press('Control+End')
  await frame.getByLabel('插入模板',{exact:true}).selectOption('怪物')
  await body.evaluate(el=>new Promise(r=>requestAnimationFrame(()=>r())))
  assert.match(await body.inputValue(),/### Scout[\s\S]*费用：[\s\S]*行动循环：/)
  assert.equal(await work.locator('.di').count(),1)
  assert.ok(await work.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await shot('doc-templates-narrow')
  await page.setViewportSize({width:1440,height:1000})
  await shot('doc-templates')
  await body.press('Control+End')
  await body.pressSequentially('End')
  await saved()
  const include=work.locator('.di input[type=checkbox]').first()
  await include.uncheck()
  assert.ok(await button('开始识别').isDisabled())
  await include.check()
  assert.ok(await button('开始识别').isEnabled())
  assert.match((await read(empty.call)).docs[0].content,/卡牌[\s\S]*End$/)
  await nav('code')
  await button('配置与文本').click()
  await frame.getByRole('treeitem',{name:'文件 project.godot'}).click()
  await work.locator('.reader pre').filter({hasText:'config_version=5'}).waitFor()
  await button('源码').click()
  await work.locator('.folder-tree').waitFor()
  assert.equal(await work.getByRole('treeitem',{name:'文件 project.godot'}).count(),0)
  await button('流程图').click()
  await work.getByText(/还没有流程图/).waitFor()
  await shot('flow-empty')
  await button('新建节点').click()
  await frame.getByLabel('节点文字').fill('首个节点')
  await button('保存文字').click()
  await button('新建节点').click()
  await frame.getByLabel('连到节点').selectOption({index:1})
  await button('添加连线').click()
  await saved()
  assert.equal((await read(empty.call)).flow.edges.length,1)
  await button('删除节点').click()
  await saved()
  assert.equal((await read(empty.call)).flow.edges.length,0)
  for(const [tab] of tabs){await nav(tab);await work.locator('.dd-empty').waitFor();await shot(tab+'-empty')}
  await nav('design')
  await body.waitFor()
  assert.match(await body.inputValue(),/End$/)
  const reject=route=>route.request().postDataJSON().arguments?.action==='project-design-save'?
    route.fulfill({json:{structuredContent:{status:400,body:{ok:false,error:{message:'模拟保存中断'}}}}}):route.continue()
  await page.route('**/tool',reject)
  await body.fill('保留末字以便重试')
  await button('重试保存').waitFor()
  await page.unroute('**/tool',reject)
  await button('重试保存').click()
  await saved()
  assert.equal((await read(empty.call)).docs[0].content,'保留末字以便重试')
  await button('概念参考').click()
  await work.getByRole('tab',{name:/概念设计文档/,selected:true}).waitFor()
  await work.getByRole('tab',{name:/逻辑结构设计文档/,selected:false}).waitFor()
  await work.getByText('还没有概念设计文档',{exact:true}).waitFor()
  await shot('doc-concept')

  let fail=true
  const directory=async route=>{
    if(fail&&route.request().postDataJSON().arguments?.action==='project-file-list'){
      return route.fulfill({json:{structuredContent:{status:400,body:{ok:false,error:{message:'模拟目录不可用'}}}}})
    }
    return route.continue()
  }
  await page.route('**/tool',directory)
  await fixture('code')
  await nav('code')
  await text('文件列表读取失败').waitFor()
  fail=false
  await work.getByRole('button',{name:'重试',exact:true}).click()
  await work.locator('#code.view.on > .col.viewer').waitFor()
  await work.locator('.files').getByText('Extra.cs',{exact:true}).click()
  await work.locator('.reader pre').filter({hasText:'Utility without class declarations'}).waitFor()
  await page.unroute('**/tool',directory)
  await shot('code-unclassified')
  await button('流程图').click()
  await button('工程结构').click()
  await work.locator('.reader pre').filter({hasText:'Utility without class declarations'}).waitFor()
  for(const [tab,,name] of tabs){
    await nav(tab)
    await work.locator('.ml .det .dh2 b').filter({hasText:name}).waitFor()
    await text('仅代码').waitFor()
    await button('在代码结构中查看').click()
    await work.locator('.reader pre').filter({hasText:name}).waitFor()
  }

  const mixed=await fixture('mixed')
  const drafts=(await mixed.call('state')).drafts
  drafts.keywords=[{uid:'kw',className:'Terms',fieldName:'Tip',key:'TIP',label:'解释专用',locKey:'DEMO-TIP'}]
  drafts.cards[0].hoverTips.push('keyword:Terms.Tip')
  await mixed.call('save-drafts',{drafts})
  await page.reload()
  await page.waitForFunction(()=>window.studioReady)
  await nav('tips')
  await frame.getByLabel('词条来源').selectOption('mod')
  await frame.getByLabel('搜索词条').fill('解释专用')
  await frame.locator('.ct-term').getByText('0 处使用',{exact:true}).waitFor()
  await button('删除词条…').click()
  await frame.getByText(/请先移除已有引用，包括仅用于悬浮提示的引用/).waitFor()
  assert.ok(await button('确认删除').isDisabled())
  await button('取消').click()
  await button('编辑词条').click()
  await frame.getByText(/原词条标识固定，不改动已有引用/).waitFor()
  for(const name of ['字段名','类名','键名','本地化键']){
    assert.equal(await frame.getByLabel(name,{exact:true}).isEditable(),false)
  }
  assert.equal(await frame.getByLabel('字段名',{exact:true}).inputValue(),'Tip')
  assert.ok(await frame.getByLabel('名称',{exact:true}).isEditable())
  await button('取消').click()
  await shot('kw-protected')
  await frame.locator('.term-page aside').getByRole('button',{name:'前哨',exact:true}).click()
  await frame.locator('.ct-cards').waitFor()
  await nav('tips')
  assert.equal(await frame.getByLabel('搜索词条').inputValue(),'解释专用')
  await button(/^提示 /).click()
  await frame.locator('.ct-term').getByText('光线',{exact:true}).waitFor()
  await shot('kw-tips')
  await button(/^动态数值 /).click()
  await frame.locator('.ct-term').getByText('次数',{exact:true}).waitFor()
  await shot('kw-values')

  const design=await fixture('design')
  await nav('design')
  await body.waitFor()
  await work.getByText('失效来源 · 1',{exact:true}).click()
  await text('已失效').waitFor()
  await shot('doc-writing')
  await frame.getByLabel('AI 结果批次').waitFor()
  assert.deepEqual(await frame.getByLabel('AI 结果批次').locator('option').allTextContents(),['12-10 03:40 · 3 项','批次 2 · 2 项'])
  await frame.getByLabel('AI 结果批次').selectOption('obsolete')
  await button('查看建议').click()
  await work.getByText('历史识别结果 · 只读',{exact:true}).waitFor()
  assert.equal(await work.getByRole('checkbox').count(),0)
  await button('返回').click()
  await frame.getByLabel('AI 结果批次').selectOption('trial')
  await button('查看建议').click()
  await work.getByText(/冰晶球/).first().waitFor()
  assert.equal(await work.getByRole('checkbox').count(),0)
  await button('返回').click()
  // A second panel's local batch is picked up by refresh. The archived
  // suggestions above must never become writable or replace its scope.
  const docIds=['main']
  const {batch}=await design.call('review-inspect',{local:true,docIds,designDigest:await designDigest(await read(design.call),docIds)})
  assert.equal(batch.source,'local')
  await button('刷新批次').click()
  await button(/^提取复核 · 2 项 · 待处理 2$/).click()
  await frame.locator('.er-footer').getByText('已选 1 项',{exact:true}).waitFor()
  assert.equal(await frame.getByLabel('提取批次').inputValue(),batch.id)
  await button('确认写入内容页').waitFor()
  assert.equal(await frame.getByLabel('勾选冰晶球').count(),0)
  assert.ok(await frame.getByLabel('勾选占用类名').isDisabled())
  await shot('doc-review')
  let unlock,entered,delayedRequest
  const enteredRead=new Promise(resolve=>entered=resolve),hold=new Promise(resolve=>unlock=resolve)
  const delayRead=async route=>{
    const a=route.request().postDataJSON()?.arguments
    if(a?.action==='review-apply'){
      delayedRequest=hold.then(()=>route.continue())
      entered()
      return delayedRequest
    }
    return route.continue()
  }
  await page.route('**/tool',delayRead)
  try{
    await button('确认写入内容页').click()
    await Promise.race([enteredRead,page.waitForTimeout(8000).then(()=>{throw Error('Expected review submission')})])
    for(const control of [button('文档'),frame.getByLabel('提取批次'),button('清空'),button('查看原文')])
      assert.ok(await control.isDisabled(),'Submitting a review must lock changes and source navigation')
  }finally{
    unlock()
    try{await delayedRequest}finally{await page.unroute('**/tool',delayRead)}
  }
  await button('继续复核').waitFor()
  assert.equal((await read(design.call)).items.filter(i=>i.kind==='mechanism').length,1)
  assert.equal((await read(design.call)).items.some(i=>i.name==='冰晶球'),false)
  assert.equal((await read(design.call)).items.some(i=>i.name==='占用类名'),false)
  await nav('code')
  await button('流程图').click()
  await work.getByText(/预览 AI 流程图/).click()
  await button('取消预览').click()
  assert.equal((await read(design.call)).flow.nodes.length,0)
  await button('工程结构').click()
  await button('流程图').click()
  await work.getByText(/预览 AI 流程图/).click()
  await button('用此图替换当前流程图').click()
  await work.locator('.dd-graph g').waitFor()
  await saved()
  assert.equal((await read(design.call)).flow.nodes[0].label,'遇到行商')
  await shot('code-flow')
  for(const [tab,title,file,name,detail] of [...tabs,tabs[0]]){
    await nav(tab)
    await frame.locator('.studio-heading').getByRole('heading',{name:title,exact:true}).waitFor()
    await work.locator('.entity-detail').getByText(name,{exact:true}).waitFor()
    await work.locator('.entity-detail').getByText(detail,{exact:true}).waitFor()
    if(tab==='ancients'){
      await work.locator('.entity-detail').getByText('第二幕',{exact:true}).waitFor()
      await button('晨光印记').click()
      await frame.locator('.ct-tile.on').filter({hasText:'晨光印记'}).waitFor()
      await button('← 返回上一页').click()
      await work.locator('.entity-detail').getByText('旅途池',{exact:true}).waitFor()
    }
    await shot('list-'+tab)
    if(tab==='monsters'){
      await work.locator('.entity-detail').getByRole('button',{name:'韧性规则',exact:true}).click()
      await work.locator('.entity-detail').getByText('适用于',{exact:true}).waitFor()
      await shot('list-rule')
      await work.locator('.entity-detail').getByRole('button',{name:'巡林狼',exact:true}).click()
    }
    await work.locator('.dd-links summary').click()
    await button('取消关联').click()
    await button('确认解除关联').click()
    await saved()
    assert.deepEqual((await read(design.call)).items.find(i=>i.name===name).files,[])
    await frame.getByLabel('工程内相对路径').fill('Scripts/'+file+'.cs')
    await button('关联').click()
    await button('确认关联').click()
    await button('取消关联').waitFor()
    await saved()
    assert.deepEqual((await read(design.call)).items.find(i=>i.name===name).files,['Scripts/'+file+'.cs'])
  }
  await button('在设计文档中打开').click()
  await body.waitFor()
  await body.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  assert.match(await body.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),/行商/)
  await projectIsolation({design,page,frame,nav,body,button,work})
  await writingLayout({page,nav,fixture,body,button,work,shot})
  await layouts({page,frame,nav,fixture,shot,button,work})

}

async function projectIsolation({design,page,frame,nav,body,button,work}){
  const root=path.join(path.dirname(design.root),'Other')
  await mkdir(root)
  await writeFile(path.join(root,'project.godot'),'config_version=5\n')
  await writeFile(path.join(root,'Other.csproj'),'<Project><PropertyGroup><RootNamespace>Other</RootNamespace></PropertyGroup></Project>')
  await writeFile(path.join(root,'Other.json'),JSON.stringify({id:'Other',name:'独立样例',dependencies:[{id:'STS2-RitsuLib'}]}))
  const oldText='OLD-FILE-REPLY'
  const gate=()=>{let release;const promise=new Promise(r=>{release=r});return {promise,release}}
  const save=gate(),file=gate(),reading=gate(),saving=gate()
  let switched=false
  const delayed=[]
  const routeTool=async route=>{
    const {action,payload}=route.request().postDataJSON().arguments||{}
    if(action==='set-project')switched=true
    if(payload?.projectRoot===design.root){
      if(action==='project-file-read'&&payload.path==='Scripts/Extra.cs'){
        delayed.push(file.promise.then(()=>route.fulfill({json:{structuredContent:{status:200,body:{ok:true,text:oldText,path:payload.path}}}})))
        reading.release();return delayed.at(-1)
      }
      if(action==='project-design-save'){delayed.push(save.promise.then(()=>route.continue()));saving.release();return delayed.at(-1)}
    }
    return route.continue()
  }
  await page.route('**/tool',routeTool)
  try{
    await nav('code')
    await button('工程结构').click()
    await work.locator('.files').getByRole('button',{name:'源码',exact:true}).click()
    await work.locator('.files').getByText('Extra.cs',{exact:true}).click()
    await Promise.race([reading.promise,page.waitForTimeout(8000).then(()=>{throw Error('Expected delayed file read')})])
    await nav('design')
    await body.fill('快速输入后的末字')
    await Promise.race([saving.promise,page.waitForTimeout(8000).then(()=>{throw Error('Expected delayed design save')})])
    await button('工程 ▾').click()
    await button('切换工程').click()
    await button('Other').waitFor()
    const response=page.waitForResponse(r=>r.url().endsWith('/tool')&&r.request().postDataJSON().arguments?.payload?.path===root)
    await button('Other').click()
    await response
    await button('选择当前目录').click()
    assert.equal(switched,false)
    assert.ok(await body.isVisible())
    const changed=page.waitForResponse(r=>r.url().endsWith('/tool')&&r.request().postDataJSON().arguments?.action==='set-project')
    save.release()
    await changed
    await frame.getByText('独立样例',{exact:true}).first().waitFor()
    file.release()
    await nav('code')
    assert.equal(await frame.getByText(oldText,{exact:true}).count(),0)
    assert.equal(await frame.getByText('保存失败',{exact:true}).count(),0)
    const value=JSON.parse(await readFile(path.join(design.root,'.modstudio/design/workspace.json'),'utf8'))
    assert.equal(value.docs[0].content,'快速输入后的末字')
  }finally{
    save.release();file.release()
    await Promise.allSettled(delayed)
    await page.unroute('**/tool',routeTool)
  }
}

async function layouts({page,frame,nav,fixture,shot,button,work}){
  await fixture('design')
  const panel=frame.locator('.ms2-body>.ms2-page')
  for(const [width,height,theme] of [[2508,1302,'dark'],[1440,600,'dark'],[440,620,'dark'],[1440,1000,'light']]){
    await page.setViewportSize({width,height})
    await page.evaluate(mode=>window.setStudioTheme(mode),theme)
    await frame.locator('html[data-theme="'+theme+'"]').waitFor()
    for(const tab of ['design','code','ancients','monsters','orbs','tips']){
      await nav(tab)
      if(tab==='tips')await frame.locator('.ct-term').first().waitFor()
      else if(tab==='design')await work.locator('.paper').waitFor()
      else if(tab==='code')await work.locator('.files').waitFor()
      else await work.locator('.entity-detail .entity-section').first().waitFor()
      await shot(tab+'-'+width+'x'+height+'-'+theme)
      const dims=await panel.evaluate(el=>[el.scrollWidth,el.clientWidth,el.ownerDocument.documentElement.scrollWidth])
      assert.ok(dims[0]<=dims[1]+1&&dims[2]<=width+1,JSON.stringify({tab,width,height,dims}))
      if(width===440&&tab==='design'){
        assert.ok(await work.locator('.dl').evaluate(el=>el.querySelector('.paper').clientWidth>=el.clientWidth-3),'正文应占满可用宽度')
      }
      if(width===440&&['ancients','monsters','orbs'].includes(tab)){
        assert.ok(await work.locator('.it').evaluateAll(rows=>rows.length>0&&rows.every(el=>el.scrollWidth<=el.clientWidth+1)),'实体标签不得裁切')
      }
      if(width===440&&['design','code'].includes(tab)){
        const options=tab==='design'?['目录','识别栏','正文']:['目录','成员','正文']
        for(const label of options){
          await work.locator('.dd-switch').getByRole('button',{name:label,exact:true}).click()
          const mode=label==='识别栏'?'识别':tab==='code'?({目录:'文件',成员:'机制',正文:'正文'})[label]:label
          assert.equal(await work.locator('.mode-'+mode+'>.dd-panel:visible').count(),1)
        }
      }
    }
  }
}

async function writingLayout({page,nav,fixture,body,button,work,shot}){
  const sample=await fixture('design',true)
  const {value}=await sample.call('project-record-read',{kind:'design',name:'workspace'})
  const doc=value.docs.find(d=>d.id==='main')
  doc.content='软换行正文。'.repeat(850)+'\n定位词。\n'+doc.content
  value.items.push({docId:doc.id,id:'wrap',name:'定位词',excerpt:'定位词。',kind:'mechanism',line:1})
  for(let i=0;i<150;i++){
    const name='段落'+i+'。'
    doc.content+='\n\n'+name
    value.docs.push({...doc,content:name,id:'doc'+i,title:name})
    value.items.push({docId:doc.id,id:'item'+i,kind:'mechanism',name,excerpt:name})
  }
  await sample.call('project-design-save',{kind:'design',name:'workspace',value})
  const docIds=['main']
  const options={modId:'Demo',docIds,designDigest:await designDigest(value,docIds)}
  const {planId}=await sample.call('review-ai-plan',options)
  const task=await sample.call('review-ai-start',{...options,confirm:true,planId})
  await page.waitForTimeout(1100)
  assert.equal((await sample.call('review-ai-read',{jobId:task.jobId})).status,'ready')
  await page.reload()
  await page.waitForFunction(()=>window.studioReady)
  await nav('design')
  await button(/^提取复核/).waitFor()
  const layout=()=>work.evaluate(el=>{
    const rect=s=>el.querySelector(s).getBoundingClientRect()
    const main=el.getBoundingClientRect()
    const long=s=>{const node=el.querySelector(s);return node.scrollHeight>node.clientHeight&&getComputedStyle(node).overflowY==='auto'}
    const result=getComputedStyle(el.querySelector('.outline')).display==='contents'?'.dd-result-pane':'.ol'
    return [el.scrollHeight-el.clientHeight,el.scrollTop,rect('.edf').bottom<=main.bottom,rect('.edh').top>=main.top,...['.ed','.lst',result].map(long)]
  })
  const position=()=>body.evaluate(el=>[el.selectionStart,el.selectionEnd,el.scrollTop])
  for(const [width,height] of [[1440,1000],[1868,990],[1920,1080]]){
    await page.setViewportSize({width,height})
    await work.locator('.oi').filter({hasText:'定位词'}).click()
    const rails=await work.locator('.dd-docs').evaluate(el=>['.list','.paper','.dd-result-pane','.dd-settings-pane'].map(s=>{
      const e=el.querySelector(s),r=e.getBoundingClientRect()
      return {left:r.left,right:r.right,top:r.top,width:r.width,overflow:e.scrollWidth-e.clientWidth}
    }))
    assert.ok(rails.every((r,i)=>r.width>175&&r.overflow<2&&Math.abs(r.top-rails[0].top)<2&&(!i||r.left>=rails[i-1].right)),JSON.stringify(rails))
    assert.ok(rails[1].width>=450&&rails.at(-1).right<=width)
    await body.evaluate(el=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
    const before=await position()
    assert.equal(before[0],doc.content.indexOf('定位词'))
    assert.ok(before[2]>600,'软换行定位必须滚动正文')
    assert.deepEqual(await layout(),[0,0,true,true,true,true,true])
    await shot('writing-long-'+width+'x'+height)
    await button('预览').click()
    assert.deepEqual(await layout(),[0,0,true,true,true,true,true])
    assert.ok(await work.locator('.dd-preview').evaluate(e=>e.scrollTop>0))
    await shot('writing-preview-'+width+'x'+height)
    await button('编辑').click()
    assert.deepEqual(await position(),before)
    await work.locator('.di').filter({hasText:'段落1。'}).click()
    await work.locator('.di').filter({hasText:'晨光机制'}).click()
    assert.deepEqual(await position(),before)
  }
  await button(/^提取复核/).click()
  await work.locator('.er-footer').waitFor()
  await button('文档').click()
  await body.waitFor()
  await work.locator('.oi').first().waitFor()
  assert.deepEqual(await layout(),[0,0,true,true,true,true,true])
  await page.setViewportSize({width:1200,height:1000})
  assert.ok(await body.evaluate(el=>el.clientHeight>=300),'窄面板切换布局时仍需保留可编辑正文')
}
