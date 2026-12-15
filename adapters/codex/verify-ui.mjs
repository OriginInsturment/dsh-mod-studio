import { createServer } from 'node:http'
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import os from 'node:os'
import { build } from 'esbuild'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const here = fileURLToPath(new URL('./', import.meta.url))
const playwrightPath = process.env.PLAYWRIGHT_MODULE
if (!playwrightPath) throw new Error('Set PLAYWRIGHT_MODULE to an installed playwright index.mjs.')
const { chromium } = await import(pathToFileURL(playwrightPath))
const fixtureHome = await mkdtemp(path.join(os.tmpdir(), 'studio-ui-'))
const workspace = path.join(fixtureHome, 'workspace')
await mkdir(workspace)
const externalProject = path.join(fixtureHome, 'ExampleProject')
await mkdir(externalProject)
await writeFile(path.join(externalProject, 'project.godot'), 'config_version=5\n')
await writeFile(path.join(externalProject, 'ExampleProject.csproj'), '<Project><PropertyGroup><RootNamespace>ExampleProject</RootNamespace></PropertyGroup></Project>')
await writeFile(path.join(externalProject, 'ExampleProject.json'), '{"id":"ExampleProject","name":"Example Project","dependencies":[{"id":"STS2-RitsuLib"}]}')
const externalSource = path.join(fixtureHome, 'ExternalGameSource')
await mkdir(externalSource)
await writeFile(path.join(externalSource, 'project.godot'), 'config_version=5\n')
for (const name of ['.agents', 'node_modules']) await mkdir(path.join(externalSource, name))
const client = new Client({ name: 'studio-ui-test', version: '1.0.0' })
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(process.env.STUDIO_VERIFY_DIST || path.join(here, 'dist'), 'plugin/server.mjs'), '--workspace', workspace], stderr: 'pipe' }))
const openTool = (await client.listTools()).tools.find(tool => tool.name === 'open_creation_studio')
const uiResource = process.env.STUDIO_VERIFY_UI_URI || openTool._meta.ui.resourceUri
const html = (await client.readResource({ uri: uiResource })).contents[0].text
const token = crypto.randomUUID()
const hostSource = [
  "import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge'",
  "const frame = document.getElementById('app')",
  "const bridge = new AppBridge(null, {name:'Studio verification host',version:'1.0.0'}, {serverTools:{},updateModelContext:{},message:{},openLinks:{}}, {hostContext:{locale:'zh-CN',theme:'dark',displayMode:'fullscreen'}})",
  "bridge.onopenlink=async ({url})=>{(window.testLinks??=[]).push(url);return {isError:!!window.rejectLinks}}",
  "bridge.oncalltool = async params => { const response = await fetch('/tool', {method:'POST',headers:{'content-type':'application/json','x-studio-test':" + JSON.stringify(token) + "},body:JSON.stringify(params)}); return response.json() }",
  "window.canRejectAttachments=true;bridge.onupdatemodelcontext = async params => {window.recognitionContexts?.push(params);if(window.rejectAttachment&&params.content?.some(x=>x.type==='image'))throw Error('模拟拒收附件');window.lastContext=params;return {}}",
  // The SDK passes request metadata through the handler's second argument.
  "bridge.onmessage = async (params,extra) => {window.messages=(window.messages||0)+1;window.testMessages?.push({...params,_meta:extra._meta});return window.testMessageResult??{}}",
  "bridge.oninitialized = () => { window.studioReady=true; bridge.sendToolInput({arguments:{}}); bridge.sendToolResult({content:[],structuredContent:{ready:true}}) }",
  "await bridge.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow))",
  "window.setStudioTheme = theme => bridge.setHostContext({theme})",
  "frame.src='/panel'",
].join('\n')
const bundle = await build({ stdin: { contents: hostSource, resolveDir: here }, write: false, bundle: true, format: 'esm', platform: 'browser' })
let serving=client
const server = createServer(async (request, response) => {
  try {
    if (request.url === '/') { response.setHeader('content-type', 'text/html'); response.end('<!doctype html><html><body style="margin:0"><iframe id="app" style="display:block;width:100%;height:100vh;border:0"></iframe><script type="module" src="/host.js"></script></body></html>'); return }
    if (request.url === '/host.js') { response.setHeader('content-type', 'text/javascript'); response.end(bundle.outputFiles[0].text); return }
    if (request.url === '/panel') { response.setHeader('content-type', 'text/html'); response.end(html); return }
    if (request.url === '/tool' && request.method === 'POST' && request.headers['x-studio-test'] === token) {
      let body = ''
      for await (const chunk of request) { body += chunk; if (body.length > 10 * 1024 * 1024) throw new Error('Request too large') }
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify(await serving.callTool(JSON.parse(body))))
      return
    }
    response.writeHead(404).end()
  } catch (error) { response.writeHead(500).end(error.message) }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
// Keep desktop scrollbar gutters visible so a document scrollbar can move the header.
const browser = await chromium.launch({ channel: 'msedge', headless: true, ignoreDefaultArgs: ['--hide-scrollbars'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultTimeout(10000)
const errors = []
page.on('pageerror', error => errors.push(error.message))
const artifacts = path.join(here, '.test-artifacts')
await mkdir(artifacts, { recursive: true })
try {
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.waitForFunction(() => window.studioReady === true)
  const frame = page.frameLocator('#app')
  if(process.argv.includes('--suite')){
    const {runSuite}=await import('./test/ui/harness.mjs')
    await runSuite({page,frame,suite:process.argv[process.argv.indexOf('--suite')+1],artifacts,errors,dist:process.env.STUDIO_VERIFY_DIST||path.join(here,'dist'),use:c=>{serving=c}})
  }else{
  await frame.getByText(`杀戮尖塔 2 mod 工作区 · v${client.getServerVersion().version}`, { exact: true }).waitFor()
  const startPage=frame.locator('.cs-start')
  const sourceBar=startPage.locator('.cs-source-bar')
  await startPage.getByRole('heading',{name:'开始制作',exact:true}).waitFor()
  if(!await sourceBar.count()||await startPage.getByText('游戏源码区',{exact:true}).count())throw Error('Expected compact source bar, not a nested source page')
  for(const width of [440,1440]){
    await page.setViewportSize({width,height:width===440?620:1000})
    const ok=await startPage.evaluate(el=>{
      const bar=el.querySelector('.cs-source-bar').getBoundingClientRect()
      return el.scrollWidth<=el.clientWidth+1&&bar.bottom<=el.querySelector('.pick').getBoundingClientRect().top+1&&bar.height<(innerWidth<600?190:100)
    })
    if(!ok)throw Error('Source bar overflows or appears after project choices: '+width)
    await page.screenshot({path:path.join(artifacts,'t10-source-'+width+'.png'),animations:'disabled'})
  }
  await frame.getByRole('button', { name: '选择源码目录', exact: true }).click()
  // Wait until the initial listing has committed before editing its path field.
  await frame.getByRole('button', { name: 'studio-data', exact: true }).waitFor()
  await frame.getByRole('textbox', { name: '目录路径', exact: true }).fill(externalSource)
  const sourceListingReply = page.waitForResponse(response => response.url().endsWith('/tool') && response.request().postDataJSON()?.arguments?.action === 'directory-list' && response.request().postDataJSON()?.arguments?.payload?.path === externalSource)
  await frame.getByRole('button', { name: '前往', exact: true }).click()
  const sourceListingResponse = await sourceListingReply
  if (sourceListingResponse.request().postDataJSON().arguments.payload.purpose !== 'source') throw new Error('Source picker did not request source browsing.')
  const sourceListing = await sourceListingResponse.json()
  if (sourceListing.isError || sourceListing.structuredContent.body.path !== externalSource) throw new Error('External source directory could not be listed.')
  await frame.getByRole('button', { name: '.agents', exact: true }).waitFor()
  await frame.getByRole('button', { name: 'node_modules', exact: true }).waitFor()
  await frame.getByRole('button', { name: '选择当前目录', exact: true }).waitFor({ state: 'visible' })
  await page.screenshot({ path: path.join(artifacts, 'studio-source-picker.png'), fullPage: true })
  await frame.getByRole('button', { name: '选择当前目录', exact: true }).click()
  const btn=name=>frame.getByRole('button',{name,exact:true})
  const shot=name=>page.screenshot({path:path.join(artifacts,'studio-'+name+'.png'),animations:'disabled'})
  await btn('新建工程').waitFor()
  await btn('打开已有工程').waitFor()
  await shot('start')
  await page.setViewportSize({width:440,height:400})
  await frame.locator('.cs-start').evaluate(el=>{
    el.scrollTop=el.scrollHeight
    if(el.scrollTop===0||el.getBoundingClientRect().bottom>innerHeight+1)throw Error('Start screen cannot scroll in short host')
  })
  await page.setViewportSize({width:1440,height:1000})
  await page.screenshot({ path: path.join(artifacts, 'studio-wide.png'), fullPage: true })
  await frame.locator('.cs-start').getByText('游戏源码区 · '+externalSource,{exact:true}).waitFor()
  await sourceBar.getByRole('button',{name:'更改'}).click()
  await sourceBar.getByRole('textbox').fill('  ')
  if(!await sourceBar.getByRole('button',{name:'挂载'}).isDisabled())throw Error('Blank source path enabled')
  await sourceBar.getByRole('button',{name:'取消'}).click()
  await sourceBar.getByText('游戏源码区 · '+externalSource,{exact:true}).waitFor()
  await sourceBar.getByRole('button',{name:'更改'}).click()
  await sourceBar.getByRole('textbox').fill(externalSource)
  await sourceBar.getByRole('button',{name:'挂载'}).click()
  await sourceBar.getByText('游戏源码区 · '+externalSource,{exact:true}).waitFor()
  await btn('打开已有工程').click()
  await frame.getByRole('button', { name: 'studio-data', exact: true }).waitFor()
  if (await frame.getByRole('navigation', { name: '磁盘', exact: true }).getByRole('button').count() === 0) throw new Error('Project picker has no drive shortcuts.')
  await frame.getByRole('textbox', { name: '目录路径', exact: true }).fill(externalProject)
  const projectListingReply = page.waitForResponse(response => response.url().endsWith('/tool') && response.request().postDataJSON()?.arguments?.action === 'directory-list' && response.request().postDataJSON()?.arguments?.payload?.path === externalProject)
  await frame.getByRole('button', { name: '前往', exact: true }).click()
  const projectListingResponse = await projectListingReply
  if (projectListingResponse.request().postDataJSON().arguments.payload.purpose !== 'project') throw new Error('Project picker did not request project browsing.')
  const projectListing = await projectListingResponse.json()
  if (projectListing.isError || projectListing.structuredContent.body.path !== externalProject) throw new Error('External project directory could not be listed.')
  await page.screenshot({ path: path.join(artifacts, 'studio-project-picker.png'), fullPage: true })
  await frame.getByRole('button', { name: '选择当前目录', exact: true }).click()
  await btn('验证').waitFor()
  if(await btn('更多').count()) throw Error('Obsolete menu')
  await frame.locator('.cs-step').first().waitFor()
  await shot('empty')
  await btn('角色').click()
  await frame.locator('.cs-character .ms2-charEmpty').waitFor()
  await shot('character-empty')
  await mkdir(path.join(externalProject,'Scripts','Characters'),{recursive:true})
  await writeFile(path.join(externalProject,'Scripts','Characters','EmberKnight.cs'),[
    'namespace ExampleProject;',
    'public sealed class EmberKnight : ModCharacterTemplate<EmberCardPool, EmberRelicPool, EmberPotionPool> {',
    'public override int StartingHp => 70;',
    'public override int StartingGold => 99;',
    'public override CardModel[] StartingDeck => new CardModel[] { ModelDb.Card<TestStrike>(), ModelDb.Card<TestStrike>() };',
    'public override RelicModel[] StartingRelics => new RelicModel[] { ModelDb.Relic<TestRelic>() };',
    '}',
  ].join('\n'))
  const langDir=path.join(externalProject,'ExampleProject','localization','zhs')
  await mkdir(langDir,{recursive:true})
  await writeFile(path.join(langDir,'card_keywords.json'),JSON.stringify({'EXAMPLEPROJECT-TRACE.title':'追迹','EXAMPLEPROJECT-TRACE.description':'标记下一次行动。'}))
  await writeFile(path.join(langDir,'static_hover_tips.json'),JSON.stringify({'WIND.title':'风向','WIND.description':'决定移动方向。'}))
  await writeFile(path.join(externalProject,'Scripts','ExampleKeyword.cs'),'public class ExampleKeyword { [CustomEnum("Trace")] public static CardKeyword Trace; }')
  await writeFile(path.join(externalProject,'Scripts','Scout.cs'),'public class Scout : CustomCardModel { public override IEnumerable<CardKeyword> CanonicalKeywords => [CardKeyword.Exhaust]; protected override IEnumerable<IHoverTip> ExtraHoverTips => [HoverTipFactory.FromKeyword(ExampleKeyword.Trace),HoverTipFactory.FromPower<SwiftPower>()]; }')
  await writeFile(path.join(langDir,'relics.json'),JSON.stringify({'TEST_RELIC.title':'旅途徽记','TEST_RELIC.description':'战斗开始时获得护甲。','TEST_RELIC.flavor':'来自旅途的纪念。'}))
  for(const [kind,model,body] of [
    ['TestRelic','CustomRelicModel','public override RelicRarity Rarity => RelicRarity.Starter; public override Task BeforeCombatStart() => Task.CompletedTask; public override Task AfterTurnEnd() => Task.CompletedTask;'],
    ['OddRelic','CustomRelicModel','public override Task ModifyChoice() => Task.CompletedTask;'],
    ['SwiftPower','CustomPowerModel','public override PowerType Type => PowerType.Buff;'],
    ['PocketPotion','CustomPotionModel','public override PotionUsage Usage => PotionUsage.AnyTime; public override TargetType Target => TargetType.AnyEnemy;'],
    ['ForestEvent','CustomEventModel','public override Act Act => Act.Glory;'],
    ['Shine','CustomEnchantmentModel','public override bool ShowAmount => true;']
  ])await writeFile(path.join(externalProject,'Scripts',kind+'.cs'),'public class '+kind+' : '+model+' { '+body+' }')
  await frame.locator('.cs-charDetect').click()
  await frame.locator('.ms2-charHero').waitFor()
  if(await frame.locator('.cs-charPool').count()!==3 || await frame.locator('.ms2-charPreset').count())throw Error('Character page sections')
  const counts=await frame.locator('.ms2-charStat strong').allTextContents()
  if(counts.join(',')!=='70,99,2,1')throw Error('Wrong starting equipment counts: '+counts)
  const seed=await client.callTool({name:'mod_studio_write',arguments:{action:'import',write:true,text:'## 卡牌\n### CodexStrike\n- 类名：CodexStrike\n- 类型：攻击\n- 费用：1\n- 目标：任意敌人\n- 效果：造成 9 点伤害。'}})
  if(seed.isError)throw Error(JSON.stringify(seed.structuredContent))
  // Populate the disposable browser origin before the panel reads its log cache.
  await page.evaluate(projectRoot => {
    const logs = Array.from({ length: 100 }, (_, i) => ({
      projectRoot, id: 'viewport-' + i, at: '2026-01-01T00:00:00Z', action: 'scan', level: 'success', data: {},
    }))
    localStorage.setItem('mod-studio.console.v1', JSON.stringify(logs))
  },externalProject)
  await page.reload()
  await page.waitForFunction(()=>window.studioReady===true)
  // Reload restores the last tab (the character page), not always overview.
  await btn('概览').click()
  await frame.locator('.cs-tile').nth(9).waitFor()
  const groups=await frame.locator('.ms2-navGroupLabel').allTextContents()
  if(groups.join('/')!=='工作区/内容/机制/参考/工程' || await frame.locator('.cs-tile').count()!==10)throw Error('Wrong navigation or card count: '+groups)
  await frame.locator('.cs-tile').filter({hasText:'预设 1'}).first().waitFor()
  await frame.locator('.cs-overview').getByText('待写入文件',{exact:true}).waitFor()
  await shot('overview')
  await btn('角色').click()
  await btn('展开详情').click()
  const details=await frame.locator('.ms2-charCollections').innerText()
  if(!details.includes('TestStrike ×2')||!details.includes('TestRelic')&&!details.includes('旅途徽记'))throw Error('Summary and details disagree: '+details)
  await btn('概览').click()
  await page.setViewportSize({ width:2508,height:1302 })
  await btn('设计文档').click()
  const editorWidth=await frame.locator('[data-proto="doc"] .dl').evaluate(el=>el.getBoundingClientRect().width)
  if(editorWidth<1700||editorWidth>1749)throw Error('Incorrect four-column workspace width: '+editorWidth)
  await btn('新建文档').click()
  await frame.locator('.dd-text').first().fill('## 卡牌\n### CodexStrike\n费用：1\n效果：造成 9 点伤害。')
  await frame.getByText('已自动保存',{exact:true}).waitFor()
  await shot('design-wide')
  const messages=await page.evaluate(()=>window.messages||0)
  for(let i=0;i<2;i++){
    await btn('开始识别').evaluate(b=>{b.click();b.click()})
    await frame.getByRole('button',{name:'确认发送',exact:true}).waitFor()
    if(await frame.getByRole('dialog').count())throw Error('AI recognition opened a handoff dialog')
    await frame.locator('.dd-ai-task').getByRole('button',{name:'取消',exact:true}).click()
  }
  if(await page.evaluate(()=>window.messages||0)!==messages)throw Error('AI recognition sent a chat message')
  const nav=name=>frame.locator('.ms2-nav').getByRole('button',{name,exact:true}).click()
  const smallChecks=[]
  async function checkSmall(key){
    await page.setViewportSize({width:440,height:620})
    const metrics=await frame.locator('.ms2-body>.ms2-page').first().evaluate(el=>({
      width:el.clientWidth,scroll:el.scrollWidth,document:document.documentElement.scrollWidth,
      wide:[...el.querySelectorAll('*')].filter(x=>x.getBoundingClientRect().right>el.getBoundingClientRect().right+3).slice(0,4).map(x=>x.className)
    }))
    smallChecks.push({key,...metrics})
    if(metrics.scroll>metrics.width+1||metrics.document>440)await shot(key+'-overflow')
    await page.setViewportSize({width:2508,height:1302})
  }
  await checkSmall('design')
  for(const [name,key] of Object.entries({'代码结构':'code','AI 分析':'analysis','先古':'ancients','怪物':'monsters','充能球':'orbs','Git 仓库':'git','发布':'release','词条':'terms','状态':'powers','遗物':'relics','药水':'potions','事件':'events','附魔':'enchantments','卡牌':'cards'})){
    await nav(name)
    const library=['cards','powers','relics','potions','events','enchantments'].includes(key)
    await frame.locator(['git','release'].includes(key)?'.rel-page':library||key==='terms'?'.ct-new':'.dd-work').waitFor()
    if(key==='release')await frame.locator('.rel-page').getByText('当前版本',{exact:true}).waitFor()
    if(key==='git')await frame.locator('.rel-page').getByText(/初始化|设立|创建|建立/).first().waitFor()
    if(key==='terms'){
      const terms=frame.locator('.term-page')
      const trace=terms.locator('.ct-term').filter({hasText:'追迹'})
      await terms.getByLabel('词条来源').selectOption('mod')
      await trace.getByText('0 处使用').waitFor()
      await terms.getByText('仅用于悬浮提示 · Scout',{exact:true}).waitFor()
      await terms.getByRole('button',{name:/^提示 /}).click()
      await trace.getByText('1 处使用').waitFor()
      await trace.click()
      await terms.locator('aside').getByRole('button',{name:'Scout',exact:true}).waitFor()
      await terms.locator('.ct-term').filter({hasText:'风向'}).waitFor()
    }
    if(key==='cards'){
      const cards=frame.locator('.ct-cards .ct-tile')
      // Both fixture cards lazy-load into slots; the unwritten preset can
      // also have a floating dirty dot, but never a second caption.
      await cards.locator('.ct-cardSlot > .ms2-gameCard').nth(1).waitFor()
      if(!await cards.evaluateAll(nodes=>nodes.every(n=>{
        const face=n.querySelector(':scope > .ct-cardSlot:last-child > .ms2-gameCard:only-child')
        const dot=n.querySelector(':scope > .ct-dirty-dot')
        return face&&n.children.length===(dot?3:2)&&(!dot||getComputedStyle(dot).position==='absolute')&&
          n.firstElementChild.matches('.ct-cardSource')&&getComputedStyle(n.firstElementChild).position==='absolute'&&
          n.getAttribute('aria-label')&&n.getBoundingClientRect().bottom-face.getBoundingClientRect().bottom<16
      })))throw Error('Redundant gallery caption or whitespace')
      await frame.locator('.ct-evidence').getByText("来源",{exact:true}).waitFor()
    }else if(library){
      await frame.locator('.ct-tile b').first().waitFor()
      if(key==='relics'){
        await frame.getByLabel('触发时机',{exact:true}).selectOption('turn-end')
        if(await frame.locator('.ct-relics .ct-tile').count()!==1)throw Error('Relic multi-trigger filter')
        const info=await frame.locator('.ct-evidence').innerText()
        for(const value of ['旅途徽记','来自旅途的纪念','初始遗物','战斗开始','回合结束'])if(!info.includes(value))throw Error('Missing relic detail '+value+' '+info)
        await frame.getByLabel('触发时机',{exact:true}).selectOption('')
        await frame.locator('.ct-relics .ct-tile').filter({hasText:'旅途徽记'}).click()
      }
      if(key==='potions')await frame.locator('.ct-evidence').getByText(/任意敌人/).first().waitFor()
      if(key==='enchantments')await frame.locator('.ct-evidence').getByText(/显示数值/).first().waitFor()
    }
    await shot(key)
    await checkSmall(key)
    if(key==='relics'){
      await frame.locator('.ct-evidence').getByRole('button',{name:'以此新建'}).click()
      const form=frame.locator('.ct-edit-relics')
      await form.getByText(/请先选择稀有度和触发时机/).waitFor()
      const timing=form.locator('select').filter({has:frame.locator('option[value="turn-start"]')})
      const save=form.locator('.ct-save').last()
      if(await timing.inputValue()!==''||!await save.isDisabled())throw Error('Unsupported relic silently became a turn-start relic')
      await timing.selectOption('pickup')
      if(await save.isDisabled())throw Error('Relic timing selection did not enable save')
      await form.getByRole('button',{name:'← 返回库'}).click()
    }
    if(library){
      await frame.locator('.ct-new').click()
      await frame.locator('.ct-editor').waitFor()
      await checkSmall(key+'-edit')
      if(key==='cards'){
        await frame.locator('.ct-effects').waitFor()
        await shot('card-editor')
        await frame.locator('.ct-save').click()
        await frame.locator('.ct-tile').nth(1).waitFor()
      }
    }
  }
  await nav('设计文档')
  await frame.locator('.dd-text').first().waitFor()
  if(!(await frame.locator('.dd-text').first().inputValue()).includes('CodexStrike'))throw Error('Design persistence')
  await frame.locator('.ms2-headerActions').getByRole('button',{name:/预览并写入/}).click()
  await frame.locator('.wf-files button').first().waitFor()
  await shot('preview')
  await checkSmall('preview')
  const overflowing=smallChecks.filter(x=>x.scroll>x.width+1||x.document>440)
  if(overflowing.length)throw Error('Narrow overflow '+JSON.stringify(overflowing))
  await frame.locator('.wf-preview').getByRole('button',{name:'交给 AI'}).click()
  await frame.getByRole('dialog').getByText('确认发送').waitFor()
  await frame.getByRole('dialog').getByRole('button',{name:'关闭',exact:true}).last().click()
  await frame.getByRole('button',{name:/确认写入 \d+ 个文件/}).click()
  await frame.locator('.wf-preview').getByText('实际写入结果',{exact:true}).waitFor()
  await shot('write-report')
  const viewportChecks = []
  for (const size of [{ width: 2508, height: 1302 }, { width: 1440, height: 600 }]) {
    await page.setViewportSize(size)
    let baseline
    for (const [name, key, selector] of [
      ['角色', 'character', '.cs-character .ms2-charHero'],
      ['AI 分析', 'console', '.ai-console [role=log]'],
      ['概览', 'overview', '.cs-overview'],
    ]) {
      await frame.locator('.ms2-nav').getByRole('button', { name, exact: true }).click()
      if(key==='console')await btn('控制台').click()
      await frame.locator(selector).waitFor()
      if(key==='character'){
        const layout=await frame.locator('.cs-character').evaluate(el=>{
          const hero=el.querySelector('.ms2-charHero').getBoundingClientRect()
          const pools=el.querySelector('.cs-charPools').getBoundingClientRect()
          const img=el.querySelector('.ms2-charHeroPortrait img:not([src])')
          return {gap:pools.top-hero.bottom,width:hero.width,missing:img && getComputedStyle(img).display!=='none'}
        })
        if(layout.gap<12||layout.width>1041||layout.missing)throw Error('Character layout: '+JSON.stringify(layout))
      }
      await shot(key + '-' + size.width + 'x' + size.height)
      const metrics = await frame.locator('.ms2-root').evaluate(root => {
        const rect = selector => root.querySelector(selector).getBoundingClientRect()
        const bounds = root.getBoundingClientRect()
        const header = rect('.ms2-header')
        const doc = document.documentElement
        const log = root.querySelector('.ai-console [role=log]')
        let logScrolled = false
        if (log && /auto|scroll/.test(getComputedStyle(log).overflowY)) {
          log.scrollTop = log.scrollHeight
          logScrolled = log.scrollTop > 0 && log.lastElementChild.getBoundingClientRect().bottom <= log.getBoundingClientRect().bottom + 1
          log.scrollTop = 0
        }
        return {
          root: [bounds.x, bounds.y, bounds.width, bounds.height],
          document: [doc.scrollWidth, doc.scrollHeight],
          navBottom: rect('.ms2-nav').bottom,
          header: [header.x, header.y, header.width, header.height, rect('.ms2-headerActions').right],
          logScrolled,
        }
      })
      baseline ??= metrics.header
      const matches = (values, expected) => values.every((v, i) => Math.abs(v - expected[i]) <= 1)
      const passed = matches(metrics.root, [0, 0, size.width, size.height]) &&
        matches(metrics.document, [size.width, size.height]) && Math.abs(metrics.navBottom - size.height) <= 1 &&
        matches(metrics.header, baseline) && (key !== 'console' || metrics.logScrolled)
      viewportChecks.push({ size, name, ...metrics, passed })
    }
  }
  if (viewportChecks.some(check => !check.passed)) throw Error('Panel viewport regression: ' + JSON.stringify(viewportChecks))
  await page.setViewportSize({ width: 1440, height: 1000 })
  const library=frame.locator('.cs-hero select')
  const initial=await library.inputValue()
  await library.selectOption('base')
  await frame.getByRole('dialog').getByText(/把基础库从/).first().waitFor()
  await shot('library-switch')
  await btn('取消').click()
  if(await library.inputValue()!==initial)throw Error('Cancelled migration persisted')
  await btn('验证').click()
  await frame.getByText('还没有编译记录',{exact:true}).waitFor()
  await shot('verify')
  await btn('角色').click()
  await frame.locator('.cs-charPool').first().click()
  await frame.locator('.ms2-navItem.is-active[aria-label="卡牌"]').waitFor()
  await btn('角色').click()
  await page.setViewportSize({width:440,height:620})
  await frame.locator('.cs-character .ms2-charHero').waitFor()
  await shot('character-narrow')
  if(await frame.locator('.cs-character').evaluate(el=>el.scrollWidth>el.clientWidth+1))throw Error('Narrow character overflow')
  await page.setViewportSize({width:1440,height:1000})
  await btn('验证').click()
  await page.route('**/tool',async route=>{
    const action=route.request().postDataJSON()?.arguments?.action
    if(action==='compile-project')return route.fulfill({json:{structuredContent:{status:400,body:{ok:false,error:{message:'测试编译预检失败'}}}}})
    if(action==='compile-record')return route.fulfill({json:{structuredContent:{status:200,body:{ok:true,record:{compileId:'old',passed:true}}}}})
    return route.continue()
  })
  await frame.locator('.cs-verify').getByRole('button',{name:'编译',exact:true}).click()
  await frame.getByText(/本次编译没有保存新记录/).waitFor()
  if(await frame.getByText('编译通过',{exact:true}).count())throw Error('Stale compile result')
  await page.unroute('**/tool')
  await btn('工程设置').click()
  const shared = await client.callTool({ name: 'mod_studio', arguments: { action: 'status' } })
  if (shared.structuredContent.data.project.root !== externalProject) throw new Error('Model and UI do not share the selected external project.')
  const nameField=frame.locator('.wf-form input').first()
  await frame.locator('.wf-form input').first().evaluate(el=>el.scrollIntoView())
  await page.frames().find(f=>f.url().endsWith('/panel')).waitForFunction(()=>document.querySelector('.wf-form input')?.value==='Example Project')
  await nameField.fill('Edited locally')
  const manifestFile=path.join(externalProject,'ExampleProject.json')
  await writeFile(manifestFile,JSON.stringify({...JSON.parse(await readFile(manifestFile,'utf8')),author:'External edit'}))
  await nameField.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await btn('放弃本页编辑并重新载入').waitFor()
  if(!await btn('保存清单').isDisabled()||await nameField.inputValue()!=='Edited locally')throw Error('External change silently accepted')
  await btn('放弃本页编辑并重新载入').click()
  await page.frames().find(f=>f.url().endsWith('/panel')).waitForFunction(()=>document.querySelectorAll('.wf-form input')[1].value==='External edit')
  const settingsReply = page.waitForResponse(response => response.url().endsWith('/tool') && response.request().postDataJSON()?.arguments?.action === 'project-settings')
  await frame.locator('.wf-settings [data-section=dependencies] select').first().selectOption('base')
  const appendReply=page.waitForResponse(r=>r.url().endsWith('/tool') && r.request().postDataJSON()?.arguments?.action==='project-record-append')
  await btn('确认切换').click()
  if((await (await appendReply).json()).structuredContent.body.ok!==true)throw Error('Migration record missing')
  const savedSettings = await (await settingsReply).json()
  if (savedSettings.isError) throw new Error('Rendered project settings did not save: ' + JSON.stringify(savedSettings.structuredContent))
  await page.screenshot({ path: path.join(artifacts, 'studio-project.png'), fullPage: true })
  const darkBackground = await frame.locator('.wf-settings [data-section=dependencies]').evaluate(element => getComputedStyle(element).backgroundColor)
  if (darkBackground === 'rgba(0, 0, 0, 0)') throw new Error('Settings dependency section background missing')
  await page.evaluate(() => window.setStudioTheme('light'))
  const panelFrame = page.frames().find(frame => frame.url().endsWith('/panel'))
  await panelFrame.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  const lightBackground = await frame.locator('.wf-settings [data-section=dependencies]').evaluate(element => getComputedStyle(element).backgroundColor)
  if (lightBackground === darkBackground || lightBackground === 'rgba(0, 0, 0, 0)') throw new Error('Host theme change did not update the settings section background')
  await page.screenshot({ path: path.join(artifacts, 'studio-project-light.png'), fullPage: true, animations: 'disabled' })
  await page.evaluate(() => window.setStudioTheme('dark'))
  await panelFrame.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await page.setViewportSize({ width: 440, height: 900 })
  const narrowLayout = await panelFrame.evaluate(() => ({headerHeight: document.querySelector('.ms2-header').getBoundingClientRect().height, width: document.documentElement.scrollWidth, viewport: innerWidth}))
  if (narrowLayout.headerHeight > 180 || narrowLayout.width > narrowLayout.viewport) throw new Error('Narrow layout overflow: ' + JSON.stringify(narrowLayout))
  await page.screenshot({ path: path.join(artifacts, 'studio-narrow.png'), fullPage: true, animations:'disabled' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await frame.getByRole('button', { name: '知识库', exact: true }).click()
  await frame.getByRole('link', { name: /^T072 / }).click()
  await frame.getByRole('heading', { name: '游戏版本迁移（按正文版本区间）', exact: true }).waitFor()
  await frame.getByRole('link', { name: 'BaseLib 至 RitsuLib', exact: true }).click()
  await frame.getByRole('heading', { name: 'BaseLib 至 RitsuLib', exact: true }).waitFor()
  await frame.getByRole('button', { name: '新手导读与速查', exact: true }).click()
  await frame.getByRole('heading', { name: '常用词解释', exact: true }).waitFor()
  const linkContrast = () => frame.locator('.ms2-knowledgeBody a').first().evaluate(link => {
    const luminance = color => {
      const [r, g, b] = color.match(/\d+/g).slice(0, 3).map(x => Number(x) / 255)
        .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
      return .2126 * r + .7152 * g + .0722 * b
    }
    const fg = luminance(getComputedStyle(link).color)
    const bg = luminance(getComputedStyle(link.closest('.ms2-knowledgeBody')).backgroundColor)
    return (Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05)
  })
  const darkRatio = await linkContrast()
  if (darkRatio < 4.5) throw Error('Low dark knowledge link contrast: ' + darkRatio)
  await page.screenshot({ path: path.join(artifacts, 'studio-knowledge.png') })
  await page.evaluate(() => window.setStudioTheme('light'))
  await panelFrame.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  const lightRatio = await linkContrast()
  if (lightRatio < 4.5) throw Error('Low light knowledge link contrast: ' + lightRatio)
  console.log({ darkRatio, lightRatio })
  await btn('工程 ▾').click()
  await btn('新建工程').click()
  await frame.getByRole('dialog').waitFor()
  await shot('new')
  // Delay only this simulated failure. Never run a real create or build command.
  let release
  const blocked=new Promise(resolve=>{release=resolve})
  await page.route('**/tool',async route=>{
    if(route.request().postDataJSON()?.arguments?.action!=='create-project')return route.continue()
    await blocked
    await route.fulfill({json:{structuredContent:{status:400,body:{ok:false,error:{message:'测试创建失败'}}}}})
  })
  const modal=frame.getByRole('dialog')
  await modal.locator('select').first().selectOption('none')
  const submitted=page.waitForRequest(r=>r.url().endsWith('/tool') && r.postDataJSON()?.arguments?.action==='create-project')
  await modal.locator('button.accent').last().click()
  await submitted
  await page.keyboard.press('Escape')
  await modal.locator('button[title="ESC"]').click({timeout:1500})
  await frame.locator('.ms2-modalBackdrop').click({position:{x:5,y:5}})
  if(!await modal.isVisible() || !await frame.locator('.ms2-nav').evaluate(el=>!!el.closest('[inert]')))throw Error('Project creation left the old project editable')
  release()
  await modal.getByText('测试创建失败').waitFor()
  await frame.getByRole('dialog').locator('button[title="ESC"]').click()
  await btn('工程 ▾').click()
  await btn('移除当前工程').click()
  await frame.locator('.ms2-confirm .danger').click()
  await frame.locator('.cs-recent').filter({hasText:externalProject}).waitFor()
  await shot('recent')
  if (errors.length) throw new Error(errors.join('\n'))
  const report = { passed: true, bridge: 'official AppBridge + real stdio MCP', uiResource, smallChecks,checks: ['manual relic timing requires explicit selection','card faces without duplicate captions','relic startup, multi-trigger filter and flavor','non-card library labels, targets and amount','keyword versus tooltip-only references and source filter','inline confirmation and cancellation without chat or a model call','manifest re-scan with unsaved edits','design edit and reload','six content libraries and editors','AI transfer cancellation','preview and confirmed temporary write','Git setup and release status','design-only types and terms','22 narrow layouts','short start scroll','wide design canvas','character pools and equipment details','narrow character page','start choices','empty project checklist','ten content tiles and grouped navigation','migration cancellation and settings record','empty verification state','simulated stale compile and delayed creation guards','recent after clear','knowledge links and contrast','external source directory navigation and mount', 'source picker purpose reaches real MCP', 'external project directory picker with drives', 'external project and model share state', 'new project dialog', 'host dark/light theme changes', 'resolved DSH card backgrounds', '440px header size and document overflow', 'wide/narrow render'], errors }
  report.viewportChecks = viewportChecks
  await writeFile(path.join(artifacts, 'ui-report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report))
  }
} catch (error) {
  await page.screenshot({ path: path.join(artifacts, 'studio-failure.png'), fullPage: true })
  console.error(JSON.stringify({ errors, frames: await Promise.all(page.frames().map(async frame => ({ url: frame.url(), text: (await frame.locator('body').innerText().catch(() => '')).slice(0, 1800) }))) }))
  throw error
} finally {
  await browser.close()
  await new Promise(resolve => server.close(resolve))
  await client.close()
}

