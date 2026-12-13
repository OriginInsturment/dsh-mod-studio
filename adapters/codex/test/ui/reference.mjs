import {readFile,mkdir,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {referenceCases,matrixCompleteness,sizes} from './matrix.mjs'
export {referenceCases} from './matrix.mjs'
export const viewport=size=>{const [width,height]=size.split('x').map(Number);return {width,height}}
export async function measure(scope){
 // StudioMedia mounts an img without src until the MCP image reply arrives.
 await scope.getByText(/^(?:正在读取(?:暂存草稿|工程记录|文件列表)?|核对文件中|读取中|加载中)…$/).first().waitFor({state:'hidden'})
 await scope.locator('.prototype-shell img:is(:not([src]),[src=""]):visible, .prototype-shell [aria-busy=true]:visible').first().waitFor({state:'detached'})
 return scope.locator('body').evaluate(async body=>{
  const doc=body.ownerDocument,w=doc.defaultView
  await doc.fonts.ready
  const failed=[]
  await Promise.all([...doc.images].filter(i=>i.getClientRects().length).map(async i=>{
   try{await i.decode();if(i.naturalWidth>0)return}catch{}
   failed.push(i.alt||i.className||i.parentElement.className||'无说明')
  }))
  function sample(){
   const box=selector=>{const b=doc.querySelector(selector)?.getBoundingClientRect();return b&&[b.x,b.y,b.width,b.height]}
   const wrap=box('main > .wrap')
   const panel=doc.querySelector('.ms2-page')||doc.querySelector('main')
   const css=panel&&w.getComputedStyle(panel)
   const contentWidth=wrap?wrap[2]:panel&&panel.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)
   return {contentWidth,header:box('.ms2-header,header'),nav:box('.ms2-nav,nav'),main:box('.ms2-page')||box('main'),title:box('.studio-heading,h2'),overflow:body.scrollWidth-w.innerWidth,scroll:[...doc.querySelectorAll('*')].filter(e=>e.scrollTop||e.scrollLeft).slice(0,8).map(e=>[e.tagName,e.scrollLeft,e.scrollTop])}
  }
  let before=sample()
  for(let i=0;i<12;i++){
   await new Promise(r=>w.requestAnimationFrame(r))
   const after=sample()
   if(i&&JSON.stringify(before)===JSON.stringify(after))return {...after,stable:true,failed,text:body.innerText.trim().slice(0,110)}
   before=after
  }
  throw Error('布局未稳定')
 })
}
export function targets(rows){
 const seen=new Set()
 return rows.flatMap(row=>{
  const all=!seen.has(row.tab)||row.referenceMode==='t7'
  seen.add(row.tab)
  return (all?sizes:sizes.slice(0,1)).map(size=>({row,size,id:row.id+'-'+size}))
 })
}
export async function references(browser,output){
 const file='docs/superpowers/specs/2026-12-09-integrated-prototype.html'
 const html=await readFile(new URL('../../../../../../'+file,import.meta.url),'utf8').catch(err=>{
   if(err.code!=='ENOENT')throw err
   return readFile(new URL('../../../../../../../'+file,import.meta.url),'utf8')
 })
 const rows=referenceCases()
 assert.equal(createHash('sha256').update(html).digest('hex'),'4fa0664c22c1b6b36cfa718683949ad86e526d7f6e7a5845e7f6728be6d08288')
 matrixCompleteness(rows)
 const pages=JSON.parse(html.split('id="pages">')[1].split('</script>')[0])
 assert.deepEqual(Object.keys(pages).sort(),[...new Set(rows.map(r=>r.key))].sort())
 const context=await browser.newContext({deviceScaleFactor:1,serviceWorkers:'block'})
 await context.route('**/*',r=>r.abort())
 const page=await context.newPage(),errors=[],meta={}
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(3500)
 await mkdir(output,{recursive:true})
 try{
  await page.setContent(html)
  const frame=page.frameLocator('#fr')
  for(const {row:r,size,id} of targets(rows)){
   if(r.referenceMode==='t7')continue
   await page.setViewportSize(viewport(size))
   console.log(id)
   if(r.key!=='list')await page.evaluate(()=>document.querySelector('#fr').dataset.k='')
   const key=r.key==='content'?r.sub:r.key
   const link=page.locator('nav a[data-l="'+r.label+'"]')
   if(await link.count())await link.evaluate(a=>a.click())
   else await page.evaluate(([k,l])=>go(k,l),[key,r.label])
   await page.waitForFunction(k=>{const f=document.querySelector('#fr');return f.contentDocument?.readyState==='complete'&&f.contentDocument?.body?.innerText.trim()&&f.contentDocument?.title===new DOMParser().parseFromString(PAGES[k],'text/html').title},r.key)
   const c=r.control
   if(r.key==='list'){
    assert.equal(await frame.locator('#hT').innerText(),r.label)
    const det=frame.locator('#det')
    assert(await det.evaluate(el=>{const d=el.ownerDocument.createElement('div');d.innerHTML=el.ownerDocument.defaultView.eval('DET[TY[document.getElementById("hT").textContent].first]');return el.innerHTML===d.innerHTML}))
    await frame.locator('.it[onclick*="'+c+'"]').evaluate(el=>el.click())
    assert(await det.evaluate((el,c)=>{const d=el.ownerDocument.createElement('div');d.innerHTML=el.ownerDocument.defaultView.eval('DET["'+c+'"]');return el.innerHTML===d.innerHTML},c))
   }else if(r.key==='overview'&&!['keep','new'].includes(c)){
    await frame.locator('#libK').selectOption('RitsuLib')
    await frame.locator('#libOv').waitFor()
    if(c!=='open'){
     await frame.locator('#libOv button').filter({hasText:c==='cancel'?'取消':'确认切换'}).evaluate(el=>el.click())
     await frame.locator('#libOv').waitFor({state:'hidden'})
     if(c==='return'){await page.evaluate(()=>go('character','角色'));await frame.locator('[data-m=has]').waitFor({state:'attached'});await page.evaluate(()=>go('overview','概览'));await frame.locator('#libK').waitFor()}
    }
   }else if(c){
    await frame.locator('[onclick*="(\''+c+'\'"]').first().evaluate(el=>el.click())
   }
   if(r.key==='content')assert((await frame.locator('#hT').innerText()).includes(r.label))
   const offset=await frame.locator('body').evaluate(b=>{
    const bar=b.querySelector('.tog')||b.querySelector('[onclick^="show("]')?.parentElement
    if(!bar||bar===b)return 0
    const h=bar.getBoundingClientRect().height
    bar.style.display='none'
    return h
   })
   await page.evaluate(()=>document.querySelector('#note').style.display='none')
   const inner=await measure(frame),outer=await measure(page)
   assert(inner.text,id)
   assert.deepEqual(errors,[])
   meta[id]={...outer,inner,offset,viewport:viewport(size)}
   await page.screenshot({path:path.join(output,id+'.png'),animations:'disabled'})
   if(r.key==='overview'&&c==='open')await frame.locator('#libOv button').first().evaluate(el=>el.click())
  }
  await writeFile(path.join(output,'geometry.json'),JSON.stringify(meta,null,2))
  return meta
 }finally{await context.close()}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE))
 const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars']})
 try{await references(browser,path.resolve('.test-artifacts/integrated-evidence',process.env.STUDIO_RUN_ID||'latest','reference'))}finally{await browser.close()}
}
