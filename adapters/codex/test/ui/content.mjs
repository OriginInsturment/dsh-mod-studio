import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import path from 'node:path'

const kinds=['cards','powers','relics','potions','events','enchantments']
const button=(scope,name)=>scope.getByRole('button',{name,exact:true})
const label=(scope,name)=>scope.getByLabel(name,{exact:true})
const pools={cards:'卡池',relics:'遗物池',potions:'药水池'}
export async function run({frame,page,nav,shot,fixture}){
  const library=frame.locator('.ct-library'),editor=frame.locator('.ct-editor'),detail=library.locator('.ct-evidence')
  const preview=frame.locator('.wf-preview')
  const previewAction=frame.locator('.ms2-headerActions').getByRole('button',{name:/预览并写入/})
  async function discard(){
    await button(editor,'放弃草稿').click()
    await button(editor,'确认放弃').click()
  }
  async function save(confirmTiming=false){
    const submit=editor.locator('.ct-save')
    assert.equal(await submit.isDisabled(),false,await editor.innerText())
    await submit.click()
    if(confirmTiming){
      await editor.getByRole('dialog',{name:'核对触发时机'}).getByText(/未覆盖：战斗开始/).waitFor()
      await button(editor,'确认保存单一时机').click()
    }
    await library.waitFor()
  }
  async function check(id){
    const overflow=await frame.locator('body').evaluate(b=>b.scrollWidth-b.clientWidth)
    assert.ok(overflow<=1,id+' overflow '+overflow)
    await shot(id)
  }
  await page.setViewportSize({width:1440,height:1000})
  const empty=await fixture('empty')
  await button(frame,'直接创建卡牌').click()
  await editor.waitFor({timeout:1800})
  await button(editor,'放弃草稿').click()
  await button(editor,'继续编辑').click()
  await discard()
  for(const kind of kinds){
    await nav(kind)
    await library.locator('.ct-new').waitFor()
    assert.equal(await library.getAttribute('data-proto'),kind==='cards'?'cards':'content')
    assert.equal(await library.locator('.wrap > .hero + .bar3 .seg2').count(),kind==='cards'?2:1)
    assert.equal(await library.locator('.ct-tile').count(),0)
    assert.equal(await library.locator('.hero .diffs').count(),0)
    await check(kind+'-empty')
    await library.locator('.ct-new').click()
    await editor.waitFor()
    await editor.locator('.ms2-presetGrid .ms2-presetMain .ms2-form').waitFor()
    assert.equal(await button(editor,'完整表单').count()+await button(editor,'分区编辑').count(),0)
    await label(editor,'名称').fill('测试-'+kind)
    if(kind==='cards'){
      await label(editor,'费用').fill('2')
      await label(editor,'有攻击').check()
      await label(editor,'伤害').fill('8')
      await check('card-new-full')
    }
    if(kind==='relics'){
      await label(editor,'战斗效果').selectOption('power')
      const state=label(editor,'状态类')
      assert.equal(await state.inputValue(),'')
      assert.equal(await state.locator('option:checked').innerText(),'请选择')
      const saved=(await empty.call('state')).drafts.powers[0]
      await state.selectOption(saved.className)
      assert.equal(await state.inputValue(),saved.className)
      await label(editor,'战斗效果').selectOption('draw')
    }
    if(kind==='potions'){
      await label(editor,'治疗量').fill('5')
      await editor.locator('.ms2-presetSide .ms2-liveText').getByText(/回复/).first().waitFor()
    }
    if(kind==='events'){
      await button(editor,'添加阶段').click()
      const first=editor.locator('.ms2-eventOptionRow select').first()
      await first.selectOption('PAGE_2')
      await editor.locator('.ms2-eventStageHead .danger').first().click()
      await editor.getByText(/将影响 1 个选项/).waitFor({timeout:2500})
      await button(editor,'保留页面').click()
      await editor.locator('.ms2-eventStageHead .danger').first().click()
      await editor.getByText(/将影响 1 个选项/).waitFor()
      await editor.locator('.ct-routes[role=group] .ct-route').click()
      assert.ok(await first.evaluate(el=>el===el.ownerDocument.activeElement))
      await button(editor,'确认删除页面').click()
      assert.equal(await first.inputValue(),'PAGE_2')
      assert.equal(await editor.locator('.ct-save').isDisabled(),true)
      await label(editor,'名称').fill('测试-events')
      assert.equal(await first.inputValue(),'PAGE_2')
      await check('events-invalid')
      await button(editor,'添加阶段').click()
      assert.equal(await first.inputValue(),'PAGE_2')
      assert.equal(await first.locator('option[value="PAGE_3"]').count(),1)
      assert.match(await first.locator('option:checked').innerText(),/失效/)
      await editor.locator('.ms2-eventStageHead .danger').first().click()
      await button(editor,'确认删除页面').click()
      await first.selectOption('END')
    }
    if(kind==='enchantments'){
      await editor.locator('.ct-sampleAmount').waitFor()
      await label(editor,'在卡面上显示数值').uncheck()
      assert.equal(await editor.locator('.ct-sampleAmount').count(),0)
      await label(editor,'额外卡牌文本').fill('数值关闭')
      await editor.locator('.ct-sampleCard').getByText(/数值关闭/).first().waitFor()
      await button(editor,'附魔前').click()
      assert.ok(!(await editor.locator('.ct-sampleCard').innerText()).includes('数值关闭'))
    }
    if(kind==='cards'){
      await label(editor,'出现方式').selectOption('generated')
      assert.equal(await label(editor,'起始卡/遗物').isChecked(),false)
      await button(editor,'← 返回库').click()
      await library.locator('.ct-new').click()
      await label(editor,'名称').fill('另一个未完成条目')
      await button(editor,'← 返回库').click()
      await button(library,'继续编辑 测试-cards').click()
      assert.equal(await label(editor,'出现方式').inputValue(),'generated')
      assert.equal(await label(editor,'名称').inputValue(),'测试-cards')
      await previewAction.click()
      await button(editor,'返回修改').click()
      await frame.locator('.ms2-headerActions').getByRole('button',{name:/预览并写入/}).click()
      await button(editor,'仅预览已保存版本').click()
      await preview.getByText('另一个未完成条目',{exact:true}).waitFor()
      await button(preview,'取消').click()
      await button(library,'继续编辑 测试-cards').click()
      await previewAction.click()
      await button(editor,'保存预设并预览').click()
      await button(preview,'取消').click()
      await page.reload()
      await page.waitForFunction(()=>window.studioReady)
      await nav('cards')
      await detail.getByText('只由其他牌或效果生成',{exact:true}).waitFor()
    }else await save()
    await detail.locator('.ct-edit').click()
    await editor.locator('.ms2-presetMain .ms2-form').waitFor()
    assert.equal(await label(editor,'名称').inputValue(),'测试-'+kind)
    if(kind==='potions'){
      await label(editor,'治疗量').fill('0')
      await label(editor,'抽牌数').fill('2')
      const text=await editor.locator('.ms2-presetSide .ms2-liveText').innerText()
      assert.match(text,/抽/)
      assert.doesNotMatch(text,/回复/)
      await save()
      const actual=(await empty.call('state')).drafts.potions[0]
      assert.match(actual.description,/Cards/)
      assert.doesNotMatch(actual.description,/Heal/)
      await detail.locator('.ct-edit').click()
    }
    if(kind==='cards')assert.equal(await label(editor,'出现方式').inputValue(),'generated')
    await button(editor,'← 返回库').click()
    await button(detail,'以此新建').click()
    await save()
    const saved=(await empty.call('state')).drafts[kind]
    assert.equal(saved.length,2)
    assert.notEqual(saved[0].uid,saved[1].uid)
    assert.notEqual(saved[0].className,saved[1].className)
    if(kind==='cards')assert.ok(saved.every(x=>x.appearance==='generated'&&!x.starter))
    if(kind==='enchantments')assert.deepEqual([saved[0].showAmount,saved[0].extraText],[false,'数值关闭'])
    await check(kind+'-copied')
  }
  await nav('cards')
  await detail.locator('.ct-edit').click()
  await label(editor,'名称').fill('保留输入')
  await button(editor,'← 返回库').click()
  assert.ok(await button(detail,'删除卡牌…').isDisabled())
  assert.match(await button(detail,'删除卡牌…').getAttribute('title'),/未完成的草稿/)
  assert.equal(await detail.getByRole('dialog',{name:'删除卡牌'}).count(),0)
  await button(library,'卡池').click()
  await library.getByText(/草稿未完成/).first().waitFor()
  assert.ok(await button(library,'完整批量工具').isDisabled())
  await button(library,'继续编辑 保留输入').click()
  const rejectRemove=route=>route.request().postDataJSON()?.arguments?.action==='edit-buffer-remove'
    ?route.fulfill({json:{structuredContent:{status:409,body:{ok:false,error:{message:'模拟失败'}}}}})
    :route.fallback()
  await page.route('**/tool',rejectRemove)
  await discard()
  await button(editor,'重试暂存').waitFor()
  await page.unroute('**/tool',rejectRemove)
  await button(editor,'重试暂存').click()
  await library.waitFor()
  assert.ok(!(await empty.call('edit-buffer-read')).records.some(r=>r.title==='保留输入'))
  const code=await fixture('code')
  for(const kind of kinds){
    await nav(kind)
    const file=(await code.call('state')).project[kind][0].file
    const read=()=>readFile(path.resolve(code.root,file),'utf8')
    const before=await read()
    await button(detail,'以此新建').click()
    await editor.getByText(/独立预设草稿/).waitFor()
    if(kind==='cards'){
      assert.equal(await editor.locator('.ct-effect').count(),0)
      await editor.getByText(/不会自动生成效果/).waitFor()
      const cost=editor.locator('.ms2-gameCost b')
      assert.equal(await cost.innerText(),'?')
      assert.ok(await editor.locator('.ct-save').isDisabled())
      await editor.locator('.ms2-presetSide .ms2-cardPreviewWrap').waitFor()
      await editor.locator('.ms2-gameFrame').evaluate(el=>new Promise((resolve,reject)=>{
        const deadline=performance.now()+4500
        function ready(){
          if(el.complete&&el.naturalWidth>1)return resolve()
          if(performance.now()>deadline)return reject(Error('卡框未加载'))
          requestAnimationFrame(ready)
        }
        ready()
      }))
      await check('cards-cost-unknown')
      await label(editor,'费用').fill('0')
      assert.equal(await cost.innerText(),'0')
      await label(editor,'X 费').check()
      assert.equal(await cost.innerText(),'X')
      await label(editor,'X 费').uncheck()
    }
    if(kind==='relics'){
      assert.equal(await label(editor,'触发时机').inputValue(),'')
      await label(editor,'触发时机').selectOption('pickup')
      await label(editor,'战斗效果').selectOption('draw')
      await label(editor,'效果数值').fill('1')
    }
    if(kind==='events'&&await button(editor,'添加选项').count()&&!await editor.locator('.ms2-eventOptionRow').count())await button(editor,'添加选项').first().click()
    assert.equal(await button(editor,'预览并写入').count(),0)
    await editor.evaluate(el=>{el.scrollTop=el.scrollHeight})
    assert.ok(await editor.locator('.ct-editActions .ct-save').evaluate(el=>{
      const r=el.getBoundingClientRect()
      return el.contains(el.ownerDocument.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
    }),kind+' sticky save')
    await editor.evaluate(el=>{el.scrollTop=0})
    await check(kind+'-import')
    await page.setViewportSize({width:440,height:620})
    assert.ok(await editor.locator('.ms2-presetGrid').evaluate(el=>el.firstElementChild.offsetWidth>=el.clientWidth-1),kind+' fields collapsed beside preview')
    await check(kind+'-edit-narrow')
    await page.setViewportSize({width:1440,height:1000})
    await save(kind==='relics')
    assert.equal((await code.call('state')).drafts[kind].length,1)
    assert.equal(await read(),before)
  }
  const gallery=(await code.call('state')).drafts
  gallery.cards.push(...Array.from({length:20},(_,i)=>({...gallery.cards[0],uid:'example-'+i,className:'Example'+i,title:'示例 '+(i+1)})))
  gallery.cards[0].powers=[{name:gallery.powers[0].className,amount:1,upgrade:0,target:'card'}]
  await code.call('save-drafts',{drafts:gallery})
  await page.reload()
  await page.waitForFunction(()=>window.studioReady)
  await nav('cards')
  const corners=library.locator('.ct-cards .ct-cardSource')
  await corners.nth(21).waitFor()
  assert.equal(await corners.filter({hasText:'预设'}).count(),21)
  assert.equal(await corners.filter({hasText:'代码'}).count(),1)
  await check('cards-gallery-22')
  await nav('powers')
  await label(library,'搜索状态').fill(gallery.powers[0].className)
  await button(detail,'卡牌 · '+gallery.cards[0].title).click()
  await library.locator('.ct-cards .ct-tile.on[data-id="'+gallery.cards[0].uid+'"]').waitFor()
  await button(frame,'← 返回上一页').click()
  assert.equal(await label(library,'搜索状态').inputValue(),gallery.powers[0].className)
  const mixed=await fixture('mixed')
  for(const kind of kinds){
    await nav(kind)
    await detail.locator('.ct-edit').waitFor()
    if(kind==='cards'){
      assert.equal(await frame.locator('.ct-cards [aria-pressed=true]').count(),1)
      await library.locator('.ct-cardSource').filter({hasText:'预设 · 代码 · 冲突'}).waitFor()
      await button(library,'升级后').click()
      await button(detail,'查看升级前').waitFor()
      await button(detail,'查看升级前').click()
      assert.equal(await button(library,'升级前').getAttribute('aria-pressed'),'true')
    }
    await library.locator(kind==='events'?'.libg > .evl > .er.on':kind==='cards'?'.libg > .cgrid > .gc.on .ms2-gameCard':'.libg > .cgrid > .tl.on .ic').first().waitFor()
    await detail.locator('.ct-languages').getByText('en · 1/2',{exact:true}).waitFor()
    await detail.getByText(/文件有冲突/).waitFor()
    await button(detail,'预览工程变更').click()
    await button(preview,'取消').click()
    await detail.locator('.ct-edit').waitFor()
    for(const [width,height] of [[1440,1000],[2508,1302],[1440,600],[440,620]]){
      await page.setViewportSize({width,height})
      await library.evaluate(el=>{el.scrollTop=0})
      assert.equal(await library.locator('.libg').evaluate(el=>el.firstElementChild.offsetWidth>=el.clientWidth-1),width===440,kind+' detail breakpoint')
      await check(kind+'-'+width+'x'+height)
    }
    await page.setViewportSize({width:1440,height:1000})
    await page.evaluate(()=>window.setStudioTheme('light'))
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
    await check(kind+'-light')
    await page.evaluate(()=>window.setStudioTheme('dark'))
    if(pools[kind]){
      await button(library,pools[kind]).click()
      const pool=library.locator('.ct-pools')
      await pool.locator('.chips3 [role=button]').first().waitFor()
      const member=pool.locator('.ct-member input[type=checkbox]').first()
      await member.check()
      await button(pool,'删除所选预设').click()
      await button(pool,'取消').click()
      assert.ok(await member.isChecked())
      const dest=label(pool,'目标池')
      const name=await dest.locator('option').nth(1).getAttribute('value')
      await dest.selectOption(name)
      await button(pool,'移入').click()
      await member.check()
      await button(pool,'移出到默认池').click()
      await check(kind+'-pool')
      await nav('overview')
      await nav(kind)
      await detail.locator('.ct-edit').click()
      await frame.getByRole('button',{name:'编辑预设',exact:true}).click()
      assert.equal(await label(editor,kind==='potions'?'药水池':'卡池类').inputValue(),'')
      await button(editor,'← 返回库').click()
    }
  }
  const design=await fixture('design')
  const {value}=await design.call('project-record-read',{kind:'design',name:'workspace'})
  const doc=value.docs.find(x=>x.id==='main'),excerpt='## 前哨'
  doc.content+='\n'+excerpt
  value.items.push({id:'card-origin',docId:'main',name:'前哨',kind:'cards',files:['Scripts/Scout.cs'],excerpt,line:doc.content.split('\n').length})
  await design.call('project-design-save',{kind:'design',name:'workspace',value})
  await nav('cards')
  await button(detail,'查看设计文档').click()
  const text=frame.locator('.dd-text').first()
  await text.waitFor()
  await text.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  assert.equal(await text.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),excerpt)
  await check('cards-design')

  const verify=await fixture('empty')
  const graph=(await verify.call('state')).drafts
  const choices=['ONE','TWO'].map((id,i)=>({id,uid:id,title:id,target:'END',effects:[{action:'gold',amount:i+1}]}))
  graph.events=[{uid:'event',className:'GoldenGate',title:'双门',stages:[
    {id:'INITIAL',title:'入口',options:choices},{id:'END',title:'出口',terminal:true}
  ]}]
  await verify.call('save-drafts',{drafts:graph})
  // The host fills defaults on initial save (e.g. gold targets Self).
  // Compare the remaining option against the actual persisted effect.
  const persisted=(await verify.call('state')).drafts.events[0].stages[0].options
  assert.deepEqual(persisted.map(o=>[o.id,o.effects[0].action,o.effects[0].amount]),[['ONE','gold',1],['TWO','gold',2]])
  await page.reload()
  await page.waitForFunction(()=>window.studioReady)
  await nav('events')
  await detail.locator('.ct-edit').click()
  await button(editor,'删除选项').first().click()
  await button(editor.getByRole('dialog',{name:'删除事件选项'}),'取消').click()
  assert.equal(await editor.locator('.ms2-eventOptionRow').count(),2)
  await button(editor,'删除选项').first().click()
  await button(editor,'确认删除选项').click()
  await save()
  const remaining=(await verify.call('state')).drafts.events[0].stages[0].options
  assert.deepEqual(remaining.map(o=>[o.id,o.effects]),[['TWO',persisted[1].effects]])
}
