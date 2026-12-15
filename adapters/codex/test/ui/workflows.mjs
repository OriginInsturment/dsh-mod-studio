import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'

const reply=(route,body)=>route.fulfill({json:{structuredContent:{status:200,body:{ok:true,...body}}}})
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const text=(scope,value)=>scope.getByText(value,{exact:true}).first().waitFor()
export async function run({frame,page,nav,shot,fixture}){
  async function delayWrite(action,trigger,editWhilePending){
    let hold,seen
    const started=new Promise(resolve=>{seen=resolve})
    const held=new Promise(resolve=>{hold=resolve})
    const handler=async route=>{
      const args=route.request().postDataJSON()?.arguments
      if(args?.action!==action)return route.fallback()
      seen(args.payload)
      await held
      await route.fallback()
    }
    await page.route('**/tool',handler)
    try{
      await trigger()
      const payload=await started
      const finished=page.waitForResponse(r=>r.url().endsWith('/tool')&&r.request().postDataJSON()?.arguments?.action===action)
      try{await editWhilePending(payload)}finally{hold()}
      await finished
    }finally{hold();await page.unroute('**/tool',handler)}
  }
  async function layout(name,scope){
    const previous=page.viewportSize()
    try{
      for(const [width,height] of [[2508,1302],[1440,600],[440,620]]){
        await page.setViewportSize({width,height})
        await scope.evaluate(el=>new Promise(resolve=>el.ownerDocument.defaultView.requestAnimationFrame(()=>resolve())))
        const overflow=await scope.evaluate(el=>{
          const doc=el.ownerDocument.documentElement
          const panel=el.closest('.ms2-page')
          return [doc.scrollWidth-doc.clientWidth,panel.scrollWidth-panel.clientWidth]
        })
        assert.ok(overflow.every(px=>px<=1),name+' '+width+'px overflow '+overflow)
        await shot(name+'-'+width+'x'+height)
      }
      await page.evaluate(()=>window.setStudioTheme('light'))
      await frame.locator('html[data-theme=light]').waitFor({state:'attached'})
      await shot(name+'-light')
    }finally{
      await page.evaluate(()=>window.setStudioTheme('dark'))
      await page.setViewportSize(previous)
    }
  }
  const modal=frame.getByRole('dialog')
  const close=()=>btn(modal,'关闭').last().click()
  const empty=await fixture('empty')
  const verify=frame.locator('.cs-verify')
  let record=null,cancelled,finish,mode='pending',sentId
  const compileRoute=async route=>{
    const {action,payload}=route.request().postDataJSON()?.arguments||{}
    if(action==='compile-record')return reply(route,{record})
    if(action==='cancel-compile'){
      cancelled=payload.compileId
      record={projectRoot:empty.root,compileId:cancelled,error:{code:'mod-studio/compile-cancelled'}}
      finish()
      return reply(route,{})
    }
    if(action!=='compile-project')return route.fallback()
    sentId=payload.compileId
    if(mode==='pending')await new Promise(resolve=>{finish=resolve})
    else record={projectRoot:empty.root,compileId:sentId,at:'2026-12-09T09:10:11Z',passed:mode==='pass',durationMs:92,tail:Array.from({length:55},(_,i)=>'line-'+i),
      warnings:[{file:'Scripts/Hand.cs',line:7,column:2,code:'CS1000',message:'合成警告'}],
      errors:mode==='pass'?[]:[{code:'CS2000',message:'无文件诊断'}]}
    return reply(route,record)
  }
  await page.route('**/tool',compileRoute)
  await nav('verify')
  await text(verify,'还没有编译记录');await verify.locator('.wrap > .hero + #out > .big.idle .ico').first().waitFor();await shot('verify-idle')
  await btn(verify,'编译').click()
  await text(verify,'编译中');await shot('verify-running')
  await btn(verify,'取消编译').click()
  await text(verify,'已取消编译');assert.ok(sentId);assert.equal(cancelled,sentId);await shot('verify-cancelled')
  for(mode of ['pass','fail']){
    await btn(verify,'编译').click()
    await text(verify,mode==='pass'?'编译通过':'编译失败')
    await text(verify,'合成警告')
    assert.match(await verify.locator('.big [role=status] p').innerText(),/2026/)
    assert.ok(await verify.locator('.big').evaluate(el=>el.getBoundingClientRect().top-el.closest('.wrap').querySelector('.hero').getBoundingClientRect().bottom>=10))
    await verify.locator('.dg').getByRole('button',{name:/^(在.+中打开|打开文件)$/}).first().waitFor()
    if(mode==='fail')await text(verify,'无文件诊断')
    const output=await verify.locator('pre').textContent()
    assert.equal(output.split('\n').length,40)
    await shot('verify-'+mode)
  }
  await layout('verify-fail',verify)
  await page.unroute('**/tool',compileRoute)

  const code=await fixture('code')
  await nav('analysis')
  const analysis=frame.locator('.wf-analysis')
  const saveState=frame.locator('.ms2-header .ms2-saveState')
  await analysis.getByLabel('问题',{exact:true}).fill('前哨测试')
  assert.match(await saveState.innerText(),/问题未保存/)
  await btn(analysis,'记录问题').click()
  await analysis.locator('.dd-item').filter({hasText:'前哨测试'}).click()
  assert.equal(await analysis.getByLabel('问题',{exact:true}).inputValue(),'前哨测试')
  assert.equal((await code.call('project-record-read',{kind:'design',name:'issues'})).value?.issues?.length??0,0)
  await analysis.getByLabel('相关内容',{exact:true}).fill('Scout')
  assert.equal(await analysis.getByRole('checkbox',{name:/操作记录/}).isChecked(),false)
  await shot('ai-form');await layout('ai-form',analysis)
  const geometry=await analysis.locator('.ag').evaluate(el=>({
    styles:[...el.children].map(panel=>getComputedStyle(panel).overflowY),
    outer:el.closest('main').scrollHeight-el.closest('main').clientHeight
  }))
  assert.deepEqual(geometry,{styles:['auto','auto'],outer:0})
  await btn(analysis,'交给 AI 分析').click()
  assert.match(await modal.locator('textarea').inputValue(),/设计原文/)
  await close()
  assert.equal(await page.evaluate(()=>window.messages||0),0)
  assert.ok(await page.evaluate(()=>window.canRejectAttachments))
  await analysis.locator('input[type=file]').setInputFiles({name:'fixture.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jY3sAAAAASUVORK5CYII=','base64')})
  await text(analysis,'fixture.png')
  await btn(analysis,'记录问题').click()
  assert.equal(await analysis.getByLabel('问题',{exact:true}).inputValue(),'')
  await analysis.locator('.dd-item').filter({hasText:'前哨测试'}).click({timeout:2000})
  await nav('overview');await nav('analysis')
  await text(analysis,'fixture.png')
  assert.equal(await analysis.getByLabel('问题',{exact:true}).inputValue(),'前哨测试')
  assert.equal(await page.evaluate(()=>window.messages||0),0)
  await page.evaluate(()=>{window.rejectAttachment=true})
  await btn(analysis,'交给 AI 分析').click()
  await btn(modal,'确认发送').click()
  await modal.getByText(/可复制下方内容/).waitFor()
  await text(modal,'fixture.png')
  assert.equal(await page.evaluate(()=>window.messages||0),0)
  assert.equal(await analysis.locator('input[aria-label=问题]').inputValue(),'前哨测试')
  assert.ok(await analysis.locator('textarea').evaluateAll(fields=>fields.length===3&&fields.every(el=>getComputedStyle(el).resize==='none')))
  await page.evaluate(()=>{window.rejectAttachment=false})
  await btn(modal,'确认发送').evaluate(button=>{button.click();button.click()})
  await text(modal,'已发送到宿主聊天。')
  assert.equal(await page.evaluate(()=>window.messages),1)
  assert.match(await page.evaluate(()=>window.lastContext.content[0].text),/CustomCardModel/)
  await close()
  await btn(analysis,'控制台').click();await shot('ai-logs')
  const prompt=analysis.getByLabel('控制台命令')
  await prompt.fill('errors');await prompt.press('Enter')
  assert.equal(await analysis.getByLabel('日志级别').inputValue(),'error')
  await btn(analysis,'问题分析').click()
  assert.equal(await analysis.getByLabel('问题',{exact:true}).inputValue(),'前哨测试')
  const title=analysis.getByLabel('问题',{exact:true})
  await title.fill('正在保存的问题')
  await delayWrite('project-design-save',()=>btn(analysis,'保存，稍后分析').click(),async payload=>{
    assert.ok(await analysis.getByLabel('出现频率').isDisabled())
    assert.equal(typeof payload.expectedRevision,'string')
    await nav('overview');await nav('analysis')
    await title.fill('返回后继续编辑的问题')
  })
  await analysis.locator('button:enabled').filter({hasText:'保存，稍后分析'}).waitFor()
  assert.equal(await title.inputValue(),'返回后继续编辑的问题')
  assert.match(await saveState.innerText(),/问题未保存/)
  await nav('overview');await nav('analysis')
  await btn(analysis,'放弃当前草稿').waitFor()
  assert.equal(await title.inputValue(),'返回后继续编辑的问题')
  await btn(analysis,'放弃当前草稿').click()
  assert.equal(await title.inputValue(),'正在保存的问题')
  const log=name=>analysis.locator('input[type=file]').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.alloc(3*1024*1024,65)})
  await btn(analysis,'记录问题').click()
  await title.fill('总量测试甲')
  await log('a.txt');await text(analysis,'a.txt')
  await btn(analysis,'记录问题').click()
  await title.fill('总量测试乙')
  await log('b.txt')
  await frame.getByText(/全部问题和附件合计超过 6 MiB/).waitFor()
  assert.equal(await analysis.getByText('b.txt',{exact:true}).count(),0)
  await btn(analysis,'放弃当前草稿').click()
  await analysis.locator('.dd-item').filter({hasText:'总量测试甲'}).click()
  await btn(analysis,'放弃当前草稿').click()

  await nav('settings')
  const settings=frame.locator('.wf-settings')
  await settings.locator('.wf-form input:not([readonly])').first().waitFor()
  await settings.locator('.wrap > .sg > .toc > .on').first().waitFor();for(const section of ['manifest','dependencies','languages','game','remove','editor']){
    const target=settings.locator('[data-section="'+section+'"]')
    const name=await target.locator('.sh b').first().textContent()
    await btn(settings.locator('.wf-index'),name).click()
    assert.equal(await target.evaluate(el=>el.ownerDocument.activeElement===el),true)
    await shot('set-'+section)
    if(section==='manifest')await layout('set-manifest',settings)
  }
  const language=settings.locator('[data-section=languages]')
  await btn(language,'补全中文').click()
  await modal.getByLabel('中文内容').fill('晨光行者')
  await btn(modal,'取消').click()
  await btn(language,'补全中文').click()
  const pendingKey=await modal.getByLabel('缺失项').locator('option:checked').innerText()
  await modal.getByLabel('中文内容').fill('晨光行者')
  await btn(modal,'确认补全').click()
  await language.getByText('已补全 '+pendingKey,{exact:true}).waitFor()
  const [file,key]=pendingKey.split(' · ')
  assert.equal(JSON.parse(await readFile(path.join(code.root,'Demo/localization/zhs',file),'utf8'))[key],'晨光行者')
  const manifest=path.join(code.root,'Demo.json')
  const deps=settings.locator('[data-section=dependencies]')
  assert.equal(await deps.locator('.ms2-projectSettings').count(),0)
  await deps.getByLabel('基础库',{exact:true}).selectOption('base')
  await btn(modal,'取消').click()
  assert.equal(await deps.getByLabel('基础库',{exact:true}).inputValue(),'ritsu')
  const dep=deps.getByLabel('外部依赖 ID')
  const beforeAdd=await code.call('studio-settings')
  const changes=[]
  const observeSettings=route=>{
    const {action,payload}=route.request().postDataJSON()?.arguments||{}
    if(action==='project-settings')changes.push(payload)
    return route.fallback()
  }
  await page.route('**/tool',observeSettings)
  await dep.fill('Extra.Mod')
  await btn(deps,'添加依赖').evaluate(b=>{b.click();b.click()})
  const remove=btn(deps,'移除依赖 Extra.Mod')
  await remove.waitFor()
  const ids=async()=>JSON.parse(await readFile(manifest,'utf8')).dependencies.map(x=>x.id)
  assert.deepEqual(await ids(),['STS2-RitsuLib','Extra.Mod'])
  assert.equal(changes.length,1)
  assert.equal(changes[0].manifestRevision,beforeAdd.revision)
  await dep.fill('extra.mod')
  await btn(deps,'添加依赖').click()
  await text(deps,'该依赖已存在。')
  const external={id:'External.Mod',min_version:'2.0'}
  const edited=JSON.parse(await readFile(manifest,'utf8'))
  edited.dependencies.push(external)
  await writeFile(manifest,JSON.stringify(edited))
  await remove.click()
  await btn(deps,'移除依赖 External.Mod').waitFor()
  assert.deepEqual(await ids(),['STS2-RitsuLib','Extra.Mod','External.Mod'])
  await remove.click()
  await remove.waitFor({state:'detached'})
  assert.deepEqual(await ids(),['STS2-RitsuLib','External.Mod'])
  assert.deepEqual(changes.at(-1).externalDependencies,['External.Mod'])
  await page.unroute('**/tool',observeSettings)
  const source=JSON.parse(await readFile(manifest,'utf8'))
  assert.deepEqual(source.dependencies[1],external)
  await settings.locator('.wf-form input').first().fill('待保留名称')
  await settings.getByLabel('作者',{exact:true}).fill('待保留作者')
  assert.match(await saveState.innerText(),/清单未保存/)
  await nav('overview');await nav('settings')
  await settings.locator('.wf-form input:not([readonly])').first().waitFor()
  assert.equal(await settings.getByLabel('作者',{exact:true}).inputValue(),'待保留作者')
  assert.deepEqual(JSON.parse(await readFile(manifest,'utf8')),source)
  await writeFile(manifest,JSON.stringify({...source,author:'外部编辑'}))
  await nav('overview');await nav('settings')
  await btn(settings,'放弃本页编辑并重新载入').waitFor()
  assert.equal(await btn(settings,'保存清单').isDisabled(),true)
  await btn(settings,'放弃本页编辑并重新载入').click()
  await btn(settings,'放弃本页编辑并重新载入').waitFor({state:'detached'})
  await settings.locator('.wf-form input').first().fill('待保留名称')
  await writeFile(manifest,JSON.stringify({...source,author:'第二次外部编辑'}))
  await btn(settings,'保存清单').click()
  await btn(settings,'放弃本页编辑并重新载入').waitFor()
  assert.equal(await settings.locator('.wf-form input').first().inputValue(),'待保留名称')
  await btn(settings,'放弃本页编辑并重新载入').click()
  await btn(settings,'放弃本页编辑并重新载入').waitFor({state:'detached'})
  assert.equal(await settings.getByLabel('作者',{exact:true}).inputValue(),'第二次外部编辑')
  const translated=[]
  const translation=async route=>{
    const {action,payload}=route.request().postDataJSON()?.arguments||{}
    if(action!=='translate-localization')return route.fallback()
    translated.push(payload)
    return reply(route,{translated:1,copied:0,skipped:3,failed:0})
  }
  await page.route('**/tool',translation)
  await btn(settings,'翻译 zhs → en 补全').click()
  await btn(modal,'取消').click()
  assert.equal(translated.length,0)
  await btn(settings,'翻译 zhs → en 补全').click()
  await btn(modal,'确认联网翻译').click()
  await settings.getByText(/已翻译 1/).waitFor()
  assert.deepEqual(translated,[{projectRoot:code.root,overwrite:false,confirmOnline:true,localeRevision:(await code.call('locale-coverage')).localeRevision}])
  await page.unroute('**/tool',translation)
  await nav('analysis')
  await btn(analysis,'记录问题').click()
  await analysis.getByLabel('问题',{exact:true}).fill('读取中')
  await analysis.evaluate(el=>{
    const win=el.ownerDocument.defaultView
    const original=win.File.prototype.text
    win.File.prototype.text=function(){return new Promise(resolve=>{win.completeRead=()=>{win.File.prototype.text=original;resolve('迟到的附件')}})}
  })
  await analysis.locator('input[type=file]').setInputFiles({name:'delayed.log',mimeType:'text/plain',buffer:Buffer.from('log')})
  await nav('overview');await nav('analysis')
  await analysis.getByLabel('问题',{exact:true}).fill('正在编辑新内容')
  await analysis.evaluate(el=>el.ownerDocument.defaultView.completeRead())
  await nav('overview');await nav('analysis')
  assert.equal(await analysis.getByLabel('问题',{exact:true}).inputValue(),'正在编辑新内容')
  await nav('settings')
  const author=settings.getByLabel('作者',{exact:true})
  await author.fill('正在保存的作者')
  await delayWrite('studio-manifest',()=>btn(settings,'保存清单').click(),async()=>{
    await nav('overview');await nav('settings')
    await author.fill('返回后继续编辑的作者')
  })
  await nav('overview');await nav('settings')
  await settings.locator('.wf-form input:not([readonly])').first().waitFor()
  assert.equal(await author.inputValue(),'返回后继续编辑的作者')
  assert.match(await saveState.innerText(),/清单未保存/)
  assert.equal(JSON.parse(await readFile(manifest,'utf8')).author,'正在保存的作者')
  await btn(settings,'保存清单').click()
  await text(settings,'清单已保存。')
  assert.equal(JSON.parse(await readFile(manifest,'utf8')).author,'返回后继续编辑的作者')

  const originalAuthor=await author.inputValue()
  await author.fill('等待落盘的新作者')
  await delayWrite('studio-manifest',()=>btn(settings,'保存清单').click(),async()=>{
    await nav('overview');await nav('settings')
    await author.fill(originalAuthor)
  })
  await nav('overview');await nav('settings')
  await settings.locator('.wf-form input:not([readonly])').first().waitFor()
  assert.equal(await author.inputValue(),originalAuthor)
  assert.match(await saveState.innerText(),/清单未保存/)
  const mixed=await fixture('mixed')
  const manual=path.join(mixed.root,'Scripts/Cards/FileConflict.cs'),original='// authored outside the studio'
  await writeFile(manual,original)
  const drafts=(await mixed.call('state')).drafts
  drafts.cards.push({...drafts.cards[0],uid:'file-conflict',className:'FileConflict',title:'测试冲突'})
  await mixed.call('save-drafts',{drafts})
  const content='关联冲突卡\n打出时，获得一点格挡。'
  await mixed.call('project-design-save',{kind:'design',name:'workspace',value:{version:1,
    docs:[{id:'d',title:'关联冲突卡',category:'设计',content}],
    items:[{id:'conflict',name:'关联冲突卡',kind:'cards',docId:'d',excerpt:content,line:1,files:['Scripts/Cards/FileConflict.cs']}]}})
  await page.reload()
  await page.waitForFunction(()=>window.studioReady)
  await frame.locator('.ms2-nav').waitFor()
  const preview=frame.locator('.wf-preview')
  const open=async()=>{
    await frame.locator('.ms2-headerActions').getByRole('button',{name:/预览并写入/}).click()
    await preview.locator('.wf-files button').first().waitFor()
  }
  await open();await preview.locator('.wrap > .main > .list .f.on').first().waitFor();await shot('preview-before')
  await btn(preview,'取消').click()
  await preview.waitFor({state:'detached'})
  assert.equal(await readFile(manual,'utf8'),original)
  await open()
  const ordinary=preview.locator('.wf-files section:not(.conflict) button').first()
  await ordinary.click()
  await btn(preview,'返回变更列表').click()
  assert.ok(await ordinary.evaluate(b=>document.activeElement===b))
  assert.match(await preview.locator('.foot').innerText(),/将写入 \d+ 个文件 · 跳过 \d+ 个冲突/)
  await preview.locator('.wf-files button').filter({hasText:'Scripts/Scout.cs'}).first().click()
  await preview.locator('.wf-diff').getByText(/class Scout/).waitFor()
  await text(preview,'没有生成版本')
  await preview.locator('.wf-files button').filter({hasText:'Scripts/Cards/FileConflict.cs'}).first().click()
  await preview.locator('.wf-diff').getByText(/authored outside/).waitFor()
  await btn(preview,'查看关联实现').waitFor()
  assert.equal(await preview.locator('.f.on .wf-reason').innerText(),'已有同名文件')
  assert.match(await preview.locator('.foot').innerText(),/诊断 \d+ 条/)
  assert.equal(await preview.locator('.pane .acts button').count(),3)
  assert.ok(await preview.locator('.pane .acts').evaluate(el=>{
    const bottom=el.getBoundingClientRect().bottom
    return bottom<=el.closest('.pane').querySelector('.wf-diff').getBoundingClientRect().top&&bottom<=el.closest('main').querySelector('.foot').getBoundingClientRect().top
  }))
  await shot('preview-conflict');await layout('preview-conflict',preview)
  for(const [width,height] of [[1440,600],[440,620],[1440,1000]]){
    await page.setViewportSize({width,height})
    await preview.locator('.wf-files button').filter({hasText:'Scripts/Cards/FileConflict.cs'}).first().click()
    await preview.locator('.acts').evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    assert.ok(await preview.locator('.acts').evaluate(el=>[...el.querySelectorAll('button')].every(b=>{
      const r=b.getBoundingClientRect()
      return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
    })),'unreachable conflict actions at '+width+'x'+height)
    if(width===440)await shot('conflict-actions-narrow')
  }
  await preview.getByRole('button',{name:/确认写入/}).click()
  await text(preview,'实际写入结果')
  assert.equal(await readFile(manual,'utf8'),original)
  assert.equal((await mixed.call('sync-inspect')).changes.length,0)
  await shot('preview-report')
  await btn(preview,'重新预览').click()
  await preview.locator('.wf-files button').filter({hasText:'Scripts/Cards/FileConflict.cs'}).first().click()
  await btn(preview,'查看关联实现').click()
  await frame.locator('.batch-panel').getByText(/关联冲突卡 · 卡牌/).waitFor()
  await btn(frame.locator('.batch-panel'),'关闭').click()

  const design=await fixture('design')
  const issue={id:'sample',title:'巡林狼测试',steps:'进入战斗',related:'巡林狼',frequency:'偶尔出现',actual:'行动异常',context:{design:true},attachments:[],status:'已分析',analysis:'请复核行动条件。',version:'0.1.0'}
  await design.call('project-design-save',{kind:'design',name:'issues',value:{version:1,issues:[issue]}})
  await nav('analysis')
  await analysis.locator('.dd-item').filter({hasText:issue.title}).click()
  await text(analysis,'标记已解决');await shot('ai-result')
  const externalIssue={...issue,steps:'外部更新后的步骤'}
  const beforeIssue=await design.call('project-record-read',{kind:'design',name:'issues'})
  await design.call('project-design-save',{kind:'design',name:'issues',expectedRevision:beforeIssue.revision,value:{version:1,issues:[externalIssue]}})
  for(let attempt=0;attempt<2;attempt++){
    await btn(analysis,'标记已解决').click()
    await frame.getByText(/该问题已在其他地方修改/).waitFor()
    await btn(analysis,'放弃当前草稿').waitFor()
    assert.deepEqual((await design.call('project-record-read',{kind:'design',name:'issues'})).value.issues,[externalIssue])
  }
  await btn(analysis,'放弃当前草稿').click()
  await text(analysis,externalIssue.steps)
  await btn(analysis,'标记已解决').click()
  await btn(analysis,'记入发布核对记录').click()
  await text(analysis,'已记入核对记录')
  const entries=(await design.call('project-record-read',{kind:'records',name:'resolved-issues'})).value.entries
  assert.deepEqual(entries.map(x=>[x.version,x.id]),[['0.1.0','sample']])

  const release=frame.locator('.rel-page')
  await nav('git');await text(release,'设立仓库');await release.locator('.wrap .two > .opt > .ico2').first().waitFor();await shot('git-none')
  await btn(release,'建立本地仓库').click();await btn(modal,'确认执行').click()
  await text(release,'仅本地仓库');await shot('git-local')
  await release.getByPlaceholder('https://example.com/owner/mod.git').fill('https://example.invalid/isolated/demo.git')
  await btn(release,'关联').click();await btn(modal,'确认执行').click()
  await text(release,'已关联远端');await shot('git-remote');await layout('git-remote',release)
  const marked=release.locator('.fr input:checked')
  const selected=await marked.count()
  assert.ok(selected>0)
  await release.getByLabel('仅看已选').check()
  assert.equal(await release.locator('.fr').count(),selected)
  // The unchecked row immediately leaves the filtered list.
  await marked.first().click()
  assert.equal(await release.locator('.fr').count(),selected-1)
  assert.match(await release.locator('.git-selection').innerText(),new RegExp('已选 '+(selected-1)+' / '))
  await release.getByLabel('仅看已选').uncheck()
  assert.equal(await marked.count(),selected-1)
  let remoteCalls=0
  const mockRemote=async route=>{
    const {action,payload}=route.request().postDataJSON()?.arguments||{}
    if(!['studio-git-check','studio-git-push'].includes(action))return route.fallback()
    remoteCalls++
    return reply(route,{refs:{['refs/heads/'+payload.branch]:'f'.repeat(40)},branch:payload.branch,remote:payload.remote,head:'',notice:'模拟核对'})
  }
  await page.route('**/tool',mockRemote)
  await btn(release,'核对远端').click();await btn(modal,'取消').click()
  assert.equal(remoteCalls,0)
  await btn(release,'核对远端').click();await btn(modal,'确认执行').click()
  await text(release,'远端提交 ffffffff')
  assert.equal(await release.getByText('已推送',{exact:true}).count(),0)
  await page.unroute('**/tool',mockRemote)

  await nav('release');await text(release,issue.title);await release.locator('.wrap .cards4 > .sc > .top > .ico').first().waitFor();await shot('rel-before')
  await design.call('project-record-append',{kind:'records',name:'migrations',entry:{from:'base',to:'ritsu',at:new Date().toISOString()}})
  await btn(release,'刷新').click()
  await release.getByText(/迁移记录 · /).first().waitFor();await shot('rel-after');await layout('rel-after',release)
  assert.equal(await release.locator('.cm3 .rel-status').count(),6)
  assert.ok((await release.locator('.cm3 [data-tone=reference]').allTextContents()).includes('有参考'))
  assert.ok((await release.locator('.cm3 [data-tone=pending]').allTextContents()).includes('未验证'))
  await btn(release,'T072 · 游戏版本迁移').waitFor()
  await btn(release,'T073 · 基础库迁移').waitFor()
  const testNote=release.getByLabel('实测范围与问题记录')
  await release.getByPlaceholder('0.2.0').fill('0.2.0')
  assert.match(await saveState.innerText(),/发布记录未保存/)
  await testNote.fill('未保存的实测记录')
  assert.match(await saveState.innerText(),/发布记录未保存/)
  await btn(release,'前往验证').click()
  await nav('release');await text(release,issue.title)
  assert.equal(await testNote.inputValue(),'未保存的实测记录')
  await release.getByPlaceholder('0.2.0').fill('0.2.0')
  await btn(release,'修改版本号').click();await btn(modal,'确认执行').click()
  await release.getByText(/清单版本为 0\.2\.0/).waitFor()
  assert.equal(await testNote.inputValue(),'')
  assert.match(await saveState.innerText(),/其他版本未保存/)
  await release.getByLabel('配置文件',{exact:true}).selectOption('不支持')
  await release.getByText(/旧档存在不支持项/).waitFor()
  assert.equal(JSON.parse(await readFile(path.join(design.root,'Demo.json'),'utf8')).version,'0.2.0')
  await release.getByLabel('对应标签').fill('v0.2.0')
  await release.getByLabel('发布位置').fill('本地样例')
  await btn(release,'保存核对与发布记录').click();await btn(modal,'确认执行').click()
  await release.getByText(/已保存 0\.2\.0/).waitFor()
  assert.match(await saveState.innerText(),/其他版本未保存/)
  const saved=(await design.call('project-record-read',{kind:'records',name:'releases'})).value.entries[0]
  assert.deepEqual([saved.version,saved.tag,saved.location,saved.saves.length],['0.2.0','v0.2.0','本地样例',3])
  await testNote.fill('我还没保存')
  await btn(release,'前往 Git 仓库打标签').click()
  const disk=await design.call('studio-release-status')
  await design.call('studio-release-save',{entry:{...saved,testNote:'外部更新'},confirm:true,revision:disk.revision})
  await nav('release')
  await btn(release,'放弃草稿并载入最新记录').waitFor()
  assert.equal(await testNote.inputValue(),'我还没保存')
  assert.ok(await btn(release,'保存核对与发布记录').isDisabled())
  await btn(release,'放弃草稿并载入最新记录').click()
  assert.equal(await testNote.inputValue(),'外部更新')
}
