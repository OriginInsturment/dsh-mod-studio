import assert from 'node:assert/strict'
import {parseDesignText} from '../../../../design.js'
import {fromRules} from '../../src/shell/design-model.mjs'

const cards=['星火','晨光一击','霞光','回响','破晓','余晖','逐日','光之壁','流星','昼夜交替','初升','长明','烛影','烈阳','踏光','晨露','白昼','天际','晴空','日落']
const card=(name,i)=>'### '+name+'\n类名：Dawn'+i+'\n费用：'+(i===0?'':i%3)+'\n类型：攻击\n效果：造成 '+(i+3)+' 点伤害。'
const content=['## 卡牌',...cards.map(card),'## 遗物','### 流光指环\n类名：GlowRing\n稀有度：普通\n效果：每回合开始抽 1 张牌。','### 明镜\n类名：Mirror\n稀有度：普通\n效果：每回合开始抽 2 张牌。','## 机制','### 余温\n每打出一张带有光芒的卡牌，获得一层余温。'].join('\n\n')

export async function run({frame,page,nav,shot,fixture}){
  const project=await fixture('empty')
  const button=name=>frame.getByRole('button',{name,exact:typeof name==='string'})
  const text=frame.locator('.dd-text')
  const rail=frame.locator('.dd-docs .outline')
  const group=kind=>rail.locator('.dd-ai-toggle').filter({hasText:kind})
  const entry=name=>rail.getByRole('button',{name,exact:true})
  const doc=title=>frame.locator('.dd-docs .di').filter({hasText:title})
  const save=async()=>frame.getByText('已自动保存',{exact:true}).waitFor()
  const stored=async()=>(await project.call('project-record-read',{kind:'design',name:'workspace'})).value
  const messages=()=>page.evaluate(()=>window.messages||0)
  await page.setViewportSize({width:1536,height:960})
  await nav('design')
  await button('新建文档').click()
  await frame.getByLabel('文档标题').fill('遗物构想')
  await text.fill('## 遗物\n### 水晶灯\n效果：不参与本次提取。')
  await entry('水晶灯').waitFor()
  await text.dispatchEvent('compositionstart')
  await text.fill('## 遗物\n### shui')
  await text.evaluate(el=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  assert.equal(await entry('水晶灯').count(),1)
  assert.equal(await entry('shui').count(),0)
  await text.dispatchEvent('compositionend')
  await text.fill('## 遗物\n### 水晶瓶\n效果：不参与本次提取。')
  await entry('水晶瓶').waitFor()
  assert.equal(await entry('水晶灯').count(),0)
  await save()
  await button('引用').click()
  await frame.locator('.dd-external').evaluate((el,body)=>{
    const dt=new DataTransfer()
    dt.items.add(new File([body],'晨光设计稿.md',{type:'text/markdown'}))
    el.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))
  },content)
  await entry('星火').waitFor()
  await save()
  assert.equal(await text.inputValue(),content)
  assert.equal(await rail.locator('.dd-ai-name').count(),23)
  assert.equal(await entry('水晶瓶').count(),0)
  assert.equal(await messages(),0)
  assert.deepEqual((await project.call('review-state')).batches,[])
  assert.doesNotMatch(await rail.innerText(),/造成|类名|第\s*\d+\s*行|###|内容页/)
  await frame.getByLabel('提取 遗物构想',{exact:true}).uncheck()
  assert.ok(await rail.locator('.dd-ai-name').first().evaluate(el=>{
    const bg=getComputedStyle(el).backgroundColor
    return bg==='transparent'||bg==='rgba(0, 0, 0, 0)'
  }),'目录不能带浏览器原生灰底')
  await text.evaluate(el=>{el.scrollTop=0;el.setSelectionRange(0,0)})
  await shot('01-live')
  await group('卡牌').click()
  assert.equal(await entry('星火').count(),0)
  assert.equal(await entry('明镜').count(),1)
  assert.equal(await group('卡牌').getAttribute('aria-expanded'),'false')
  await shot('02-folded')
  await doc('遗物构想').click()
  await entry('水晶瓶').waitFor()
  assert.equal(await group('卡牌').count(),0)
  await doc('晨光设计稿').click()
  assert.equal(await group('卡牌').getAttribute('aria-expanded'),'false')
  await group('卡牌').click()
  await entry('天际').click()
  await text.evaluate(el=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  const selection=await text.evaluate(el=>[el.selectionStart,el.value.slice(el.selectionStart,el.selectionEnd),el.scrollTop])
  assert.equal(selection[0],content.indexOf('### 天际'))
  assert.equal(selection[1],card('天际',17))
  assert.ok(selection[2]>800)
  await shot('03-jump')
  await button('预览').click()
  await entry('晨光一击').click()
  await text.waitFor()
  await text.evaluate(el=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  assert.equal(await text.evaluate(el=>el.selectionStart),content.indexOf('### 晨光一击'))
  await button('AI 提取').click()
  await entry('确认发送').waitFor()
  assert.equal(await frame.getByRole('dialog').count(),0,'不应再弹出通用交接框')
  assert.ok(!(await rail.innerText()).includes('遗物构想'))
  assert.equal(await messages(),0)
  await shot('04-confirm')
  await entry('取消').click()
  assert.equal(await messages(),0)
  await page.evaluate(()=>{window.rejectExtraction=true})
  await button('AI 提取').click()
  await entry('确认发送').click()
  await rail.getByRole('alert').filter({hasText:'模拟拒收提取'}).waitFor()
  assert.equal(await messages(),0)
  await page.evaluate(()=>{window.rejectExtraction=false})

  async function send(){
    const before=await messages()
    await button('AI 提取').click()
    await entry('确认发送').evaluate(b=>{b.click();b.click()})
    await rail.getByText('等待 AI 识别结果',{exact:true}).waitFor()
    assert.equal(await messages(),before+1)
    const prompt=await page.evaluate(()=>window.lastContext.content[0].text)
    assert.doesNotMatch(prompt,/不参与本次提取|水晶瓶/)
    const requestId=/requestId=([0-9a-f-]+)/.exec(prompt)?.[1]
    const designDigest=/designDigest=([0-9a-f]{64})/.exec(prompt)?.[1]
    assert.ok(requestId&&designDigest)
    const [sentDoc]=JSON.parse(prompt.split('\n').at(-1))
    assert.equal(sentDoc.content,content)
    return {requestId,designDigest,sentDoc}
  }
  async function reply({requestId,designDigest,sentDoc},id,empty=false){
    const candidates=parseDesignText(sentDoc.content).candidates
    const items=fromRules(sentDoc,candidates)
    // Only the first two cards, a relic and one narrative mechanism are
    // needed to check the transition. The local index remains independent.
    const select=['星火','晨光一击','流光指环']
    const picked=items.filter(i=>select.includes(i.name))
    assert.equal(picked.length,3)
    picked.push({kind:'mechanism',name:'余温',line:content.slice(0,content.indexOf('### 余温')).split('\n').length,
      excerpt:content.slice(content.indexOf('### 余温')),docId:sentDoc.id,id:'warm',status:'人工实现'})
    const args={action:'ai-result',projectRoot:project.root,batch:{id,requestId,designDigest,items:empty?[]:picked}}
    const proof=await project.client.callTool({name:'mod_studio',arguments:args})
    assert.ok(proof.structuredContent?.data?.token,JSON.stringify(proof.content))
    const write=await project.client.callTool({name:'mod_studio_write',arguments:{...args,write:true,token:proof.structuredContent.data.token}})
    assert.ok(!write.isError,JSON.stringify(write.content))
  }
  // No focus event, manual refresh, or navigation between sending and preview.
  const first=await send()
  await shot('05-waiting')
  await reply(first,'fresh')
  const title=frame.getByRole('heading',{name:'物品预览',exact:true})
  await title.waitFor()
  await frame.locator('.er-footer').getByText('已选 4 项',{exact:true}).waitFor()
  assert.equal(await frame.getByLabel('提取批次').inputValue(),'fresh')
  assert.equal((await stored()).items.length,0)
  assert.equal((await project.call('state')).drafts.cards.length,0)
  assert.equal((await project.call('review-state')).pending.length,0)
  await shot('06-preview')
  await button('文档').click()
  await entry('星火').waitFor()
  assert.equal(await entry('星火').count(),1)
  await page.evaluate(()=>window.setStudioTheme('light'))
  await frame.locator('html[data-theme="light"]').waitFor({state:'attached'})
  for(const sel of ['.dd-docs .di.on','.dd-docs .tbar']){
    const rgb=await frame.locator(sel).evaluate(el=>getComputedStyle(el).backgroundColor)
    assert.doesNotMatch(rgb,/rgb\((35, 39, 72|19, 21, 31)\)/,'浅色主题仍保留深色背景：'+sel)
  }
  const contrast=await frame.locator('.dd-docs .tbar b').first().evaluate(el=>{
    function luminance(color){
      const [r,g,b]=color.match(/\d+/g).slice(0,3).map(Number).map(c=>c/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
      return .2126*r+.7152*g+.0722*b
    }
    return (luminance(getComputedStyle(el.parentNode).backgroundColor)+.05)/(luminance(getComputedStyle(el).color)+.05)
  })
  assert.ok(contrast>=4.5,'浅色写作工具栏对比度不足: '+contrast)
  await shot('07-light')
  const second=await send()
  await doc('遗物构想').click()
  await text.fill('## 遗物\n### 水晶瓶\n效果：继续写作，不参与本次提取。')
  await save()
  await text.focus()
  await reply(second,'after-edit')
  await button('提取完成 · 查看物品预览').waitFor()
  assert.equal(await title.count(),0)
  assert.ok(await text.evaluate(el=>el===el.ownerDocument.activeElement))
  assert.equal(await entry('星火').count(),0)
  await shot('08-still-writing')
  // Keep the writing page visible until the requested preview is actually ready.
  let release,arrived,delayed
  const hold=new Promise(resolve=>release=resolve)
  const entered=new Promise(resolve=>arrived=resolve)
  const delay=async route=>{
    if(route.request().postDataJSON()?.arguments?.action==='review-inspect'){
      delayed=hold.then(()=>route.continue())
      arrived()
      return delayed
    }
    await route.continue()
  }
  await page.route('**/tool',delay)
  try{
    await button('提取完成 · 查看物品预览').click()
    await Promise.race([entered,page.waitForTimeout(5000).then(()=>{throw Error('No preview inspection')})])
    assert.equal(await title.count(),0,'新批次加载中不可显示之前一批')
    assert.ok(await text.isVisible())
  }finally{
    release()
    try{await delayed}finally{await page.unroute('**/tool',delay)}
  }
  await frame.locator('.er-footer').getByText('已选 4 项',{exact:true}).waitFor()
  assert.equal(await frame.getByLabel('提取批次').inputValue(),'after-edit')
  await button('确认写入内容页').click()
  await button('继续复核').waitFor()
  assert.equal((await project.call('state')).drafts.cards.length,1)
  const ledger=await project.call('review-state')
  assert.equal(ledger.pending.length,1)
  assert.equal(ledger.pending[0].name,'星火')
  assert.equal(ledger.pending[0].values.cost,'')
  await button('文档').click()
  await doc('晨光设计稿').click()
  const third=await send()
  await text.dispatchEvent('wheel',{deltaY:180})
  await reply(third,'interrupted')
  await button('提取完成 · 查看物品预览').waitFor()
  const fourth=await send()
  assert.equal(await button('提取完成 · 查看物品预览').count(),0)
  await reply(fourth,'zero',true)
  await rail.getByText(/本次 AI 提取没有识别到物品/).waitFor()
  assert.equal(await title.count(),0)
  assert.equal(await entry('星火').count(),1)
  assert.equal(await button('提取完成 · 查看物品预览').count(),0)
  assert.equal(await messages(),4)
  // Editing after an interrupted result but before cancelling a re-send
  // cannot leave a shortcut locked to the now stale result.
  const last=await send()
  await text.dispatchEvent('wheel',{deltaY:100})
  await reply(last,'before-cancel')
  await button('提取完成 · 查看物品预览').waitFor()
  await button('AI 提取').click()
  await text.fill(content.replace('### 星火','### 星火球'))
  await save()
  await entry('取消').click()
  await entry('星火球').waitFor()
  assert.equal(await entry('星火').count(),0)
  assert.equal(await button('提取完成 · 查看物品预览').count(),0)
  assert.equal(await messages(),5)
  await button(/^提取复核/).click()
  await button('导入记录').waitFor()
  await button('导入记录').click()
  await frame.locator('.er-report').waitFor()

}
